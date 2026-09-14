// `explain studio`: a local GUI on top of compile / generate / build. One process, no dependencies, one build at a time.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFile, writeFile, mkdir, readdir, stat, realpath } from 'node:fs/promises'
import path from 'node:path'
import { compile } from './compile.js'
import { build, BUILD_STAGES } from './build.js'
import { loadConfig, type Config } from './config.js'
import { Progress } from './progress.js'
import { renderSlides } from '../targets/slides.js'
import { generate } from '../llm/generate.js'
import { clientFromEnv } from '../llm/client.js'
import { ACCENTS, STYLES } from '../core/types.js'

const MIME: Record<string, string> = { '.html': 'text/html', '.png': 'image/png', '.json': 'application/json', '.pdf': 'application/pdf', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.md': 'text/markdown', '.srt': 'text/plain', '.vtt': 'text/vtt', '.explain': 'text/plain' }

interface Job { id: string; lines: string[]; done: boolean; ok?: boolean; out?: string; error?: string }

export async function studio(cfg: Config) {
  const root = path.resolve(cfg.out)
  await mkdir(root, { recursive: true })
  const jobs = new Map<string, Job>()
  let building = false

  const json = (res: ServerResponse, code: number, body: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
  const readBody = (req: IncomingMessage) => new Promise<any>((resolve, reject) => { let b = ''; req.on('data', (c) => { b += c; if (b.length > 2e6) reject(new Error('body too large')) }); req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}) } catch (e) { reject(e) } }) })

  /** Write the editor's text to a working file so image paths and errors have a real location. */
  const sourceFile = async (source: string) => { const f = path.join(root, 'current.explain'); await writeFile(f, source); return f }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x')
    try {
      if (url.pathname === '/' ) { res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGE); return }
      if (url.pathname === '/api/meta') {
        const files = (await readdir('examples', { recursive: true })).filter((f) => f.endsWith('.explain')).sort()
        return json(res, 200, { examples: files, accents: Object.keys(ACCENTS), styles: Object.keys(STYLES), hasKey: !!(process.env.OPENROUTER_API_KEY || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) })
      }
      if (url.pathname === '/api/example') {
        const name = url.searchParams.get('name') ?? ''
        const f = path.resolve('examples', name)
        if (!f.startsWith(path.resolve('examples') + path.sep)) return json(res, 400, { error: 'bad name' })
        let text = await readFile(f, 'utf8')
        // relative image paths are relative to the example file; the studio works from its own folder
        text = text.replace(/^(image:\s*)(?!https?:|data:|\/)(\S+)/gm, (_, k, p) => `${k}${path.resolve(path.dirname(f), p)}`)
        return json(res, 200, { text })
      }
      if (url.pathname === '/api/preview' && req.method === 'POST') {
        const { source } = await readBody(req)
        const f = await sourceFile(source)
        const r = await compile(f, 30)
        if ('error' in r) return json(res, 200, { error: r.error })
        const dir = path.join(root, 'preview')
        const files = await renderSlides(r.scenes, dir)
        const slides = await Promise.all(files.map(async (p) => `data:image/png;base64,${(await readFile(p)).toString('base64')}`))
        return json(res, 200, { slides, scenes: r.scenes.map((s) => ({ kind: s.kind, dur: +s.dur.toFixed(1), transition: s.transition?.kind })), warnings: r.warnings, frames: r.check.frames, total: +r.scenes.reduce((a, s) => a + s.dur + (s.transition?.duration ?? 0), 0).toFixed(1) })
      }
      if (url.pathname === '/api/gen' && req.method === 'POST') {
        const { topic, lang, seconds, tone, audience } = await readBody(req)
        let client
        try { client = clientFromEnv() } catch (e) { return json(res, 400, { error: (e as Error).message }) }
        const lines: string[] = []
        try {
          const r = await generate({ topic, lang: lang || 'en', seconds: +seconds || 60, tone: tone || undefined, audience: audience || undefined, client, log: (m) => lines.push(m) })
          return json(res, 200, { source: r.source, attempts: r.attempts })
        } catch (e) { return json(res, 500, { error: (e as Error).message, log: lines }) }
      }
      if (url.pathname === '/api/build' && req.method === 'POST') {
        if (building) return json(res, 409, { error: 'a build is already running' })
        const { source, preview } = await readBody(req)
        const f = await sourceFile(source)
        const id = Date.now().toString(36), job: Job = { id, lines: [], done: false }
        jobs.set(id, job); building = true
        const out = path.join(root, 'builds', id)
        const sink = { write: (s: string) => { for (const l of s.split('\n')) { const t = l.replace(/\x1b\[\dK|\r/g, '').trim(); if (t) job.lines.push(t) } return true }, isTTY: false } as any
        const p = new Progress(BUILD_STAGES, sink, false)
        const c = await loadConfig(f, [])
        void build(f, { ...c, out, voice: cfg.voice, preview: !!preview }, p).then((code) => { job.ok = code === 0; job.out = out }).catch((e) => { job.error = (e as Error).message }).finally(() => { job.done = true; building = false })
        return json(res, 200, { id })
      }
      if (url.pathname.startsWith('/api/job/')) {
        const job = jobs.get(url.pathname.slice('/api/job/'.length))
        if (!job) return json(res, 404, { error: 'no such job' })
        return json(res, 200, { ...job, out: job.out ? `/out/builds/${job.id}` : undefined })
      }
      if (url.pathname.startsWith('/out/')) {
        let f: string
        try { f = path.resolve(root, '.' + path.posix.normalize('/' + decodeURIComponent(url.pathname.slice(4)))) } catch { res.writeHead(400); res.end('bad path'); return }
        const real = await realpath(f).catch(() => '')
        if (!real || (real !== root && !real.startsWith(root + path.sep) && !real.startsWith((await realpath(root)) + path.sep))) { res.writeHead(404); res.end('not found'); return }
        if (!(await stat(real)).isFile()) { res.writeHead(404); res.end('not found'); return }
        const data = await readFile(real), type = MIME[path.extname(real)] ?? 'application/octet-stream'
        // range requests so <video> can seek
        const range = req.headers.range?.match(/bytes=(\d+)-(\d*)/)
        if (range) { const s = +range[1], e = range[2] ? +range[2] : data.length - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${s}-${e}/${data.length}`, 'accept-ranges': 'bytes', 'content-length': e - s + 1 }); res.end(data.subarray(s, e + 1)); return }
        res.writeHead(200, { 'content-type': type, 'content-length': data.length, 'accept-ranges': 'bytes', 'cache-control': 'no-cache' }); res.end(data); return
      }
      res.writeHead(404); res.end('not found')
    } catch (e) { json(res, 500, { error: (e as Error).message }) }
  })
  server.listen(cfg.port, '127.0.0.1', () => console.log(`explain studio → http://127.0.0.1:${cfg.port}/\nworking folder: ${root}`))
}

const PAGE = String.raw`<!doctype html><meta charset="utf-8"><title>explain studio</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{--bg:#0f1012;--bg2:#1a1b1f;--text:#f3f2ef;--muted:#9a9ca4;--accent:#ffb454;--line:#2b2c32}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.45 Inter,system-ui,sans-serif;height:100vh;display:grid;grid-template-rows:auto 1fr;overflow:hidden}
header{display:flex;gap:10px;align-items:center;padding:10px 14px;border-bottom:1px solid var(--line);flex-wrap:wrap}
header b{font-size:15px;margin-right:6px}header .sp{flex:1}
input,select,textarea,button{font:inherit;color:var(--text);background:var(--bg2);border:1px solid var(--line);border-radius:8px;padding:7px 10px}
input{min-width:260px}button{cursor:pointer}button.primary{background:var(--accent);color:#1a1000;border-color:transparent;font-weight:600}button:disabled{opacity:.5;cursor:default}
main{display:grid;grid-template-columns:minmax(360px,44%) 1fr;min-height:0}
#left{display:flex;flex-direction:column;border-right:1px solid var(--line);min-height:0}
#left .bar{display:flex;gap:8px;padding:8px 12px;border-bottom:1px solid var(--line);flex-wrap:wrap;align-items:center}
textarea{flex:1;resize:none;border:0;border-radius:0;background:#0c0d0f;color:var(--text);font:13px/1.5 "JetBrains Mono",Menlo,monospace;padding:14px;outline:none;white-space:pre;overflow:auto}
#right{display:flex;flex-direction:column;min-height:0;overflow:auto;padding:14px;gap:14px}
#status{color:var(--muted);font-size:13px;min-height:18px}#status.err{color:#ff7a59;white-space:pre-wrap;font-family:"JetBrains Mono",Menlo,monospace}
#slides{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px}
#slides figure{margin:0;background:var(--bg2);border-radius:10px;overflow:hidden}#slides img{display:block;width:100%;aspect-ratio:16/9;object-fit:contain;background:#000}
#slides figcaption{padding:6px 9px;color:var(--muted);font-size:12px}
#progress{display:none;flex-direction:column;gap:6px;background:var(--bg2);border-radius:10px;padding:12px;font-family:"JetBrains Mono",Menlo,monospace;font-size:12.5px}
#result{display:none;flex-direction:column;gap:8px}video{width:100%;max-height:52vh;background:#000;border-radius:10px}
#result nav a{color:var(--accent);margin-right:14px}
.warn{color:#ffb454}label{color:var(--muted);font-size:12px}label select{margin-left:4px}
@media (max-width:900px){main{grid-template-columns:1fr;grid-template-rows:45% 1fr}#left{border-right:0;border-bottom:1px solid var(--line)}}
</style>
<header>
  <b>explain studio</b>
  <input id="topic" placeholder="Topic, e.g. how vaccines train the immune system">
  <select id="lang"><option value="en">English</option><option value="hi">Hindi</option><option value="es">Spanish</option></select>
  <select id="secs"><option>45</option><option selected>60</option><option>90</option><option>120</option></select>
  <input id="tone" placeholder="tone (optional)" style="min-width:150px">
  <button id="gen" class="primary">Write it</button>
  <span class="sp"></span>
  <label>example <select id="examples"><option value="">—</option></select></label>
</header>
<main>
  <section id="left">
    <div class="bar">
      <label>style <select id="style"><option value="">default</option></select></label>
      <label>accent <select id="accent"><option value="">amber</option></select></label>
      <label>theme <select id="theme"><option value="">dark</option><option>light</option></select></label>
      <label>aspect <select id="aspect"><option value="">16:9</option><option>9:16</option><option>1:1</option><option>2.39:1</option></select></label>
      <label>camera <select id="camera"><option value="">static</option><option>push</option><option>pull</option><option>breathe</option></select></label>
      <label>music <select id="music"><option value="">none</option><option>calm</option><option>warm</option><option>tense</option><option>epic</option></select></label>
      <label>transitions <select id="transitions"><option value="">cut</option><option>morph</option><option>pan</option></select></label>
      <label>voice <select id="voice"><option value="">auto</option><option>kokoro:af_heart</option><option>kokoro:am_michael</option><option>kokoro:bm_george</option><option>kokoro:hf_alpha</option><option>say:Samantha</option></select></label>
      <span class="sp"></span>
      <button id="build" class="primary">Build video</button>
      <label><input type="checkbox" id="fast" style="min-width:0"> 720p</label>
    </div>
    <textarea id="src" spellcheck="false">title: Hello
  sub: type on the left, watch the right
  say: Type on the left. The slides on the right re-solve as you type.

list: Try
  - Change the dropdowns above
  - Or type a topic and press Write it
  - Then press Build video
</textarea>
  </section>
  <section id="right">
    <div id="status">ready</div>
    <div id="progress"></div>
    <div id="result"><video id="video" controls></video><nav id="links"></nav></div>
    <div id="slides"></div>
  </section>
</main>
<script>
const $=(s)=>document.querySelector(s), src=$('#src'), status=$('#status'), slides=$('#slides')
const HEADERS=['style','accent','theme','aspect','camera','music','transitions','voice']
let timer, lastPreview=''
async function api(p,body){const r=await fetch(p,body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:undefined);return r.json()}
function setHeader(key,val){
  let lines=src.value.split('\n'); const i=lines.findIndex(l=>l.startsWith(key+':'))
  if(!val){ if(i>=0) lines.splice(i,1) } else if(i>=0) lines[i]=key+': '+val; else { const first=lines.findIndex(l=>/^[a-z]+:/.test(l)&&!HEADERS.includes(l.split(':')[0])&&!['lang','font','param','background','icons','look','focus','sfx','voices','composition'].includes(l.split(':')[0])); lines.splice(Math.max(0,first<0?0:first),0,key+': '+val) }
  src.value=lines.join('\n'); schedule()
}
function readHeaders(){ for(const k of HEADERS){ const m=src.value.match(new RegExp('^'+k+':\\s*(.+)$','m')); const el=$('#'+k); if(el){ el.value=m?m[1].trim():''; if(el.value!==(m?m[1].trim():'')) el.value='' } } }
for(const k of HEADERS) $('#'+k).onchange=(e)=>setHeader(k,e.target.value)
function schedule(){ clearTimeout(timer); timer=setTimeout(preview,500) }
src.oninput=()=>{ readHeaders(); schedule() }
async function preview(){
  const text=src.value; if(text===lastPreview) return; lastPreview=text
  status.className=''; status.textContent='solving…'
  const r=await api('/api/preview',{source:text})
  if(r.error){ status.className='err'; status.textContent=r.error; return }
  status.textContent=r.scenes.length+' scenes · '+r.total+' s · '+r.frames+' frames verified, 0 overlaps'+(r.warnings.length?'  ·  '+r.warnings.length+' warning(s)':'')
  slides.innerHTML=r.slides.map((s,i)=>'<figure><img src="'+s+'"><figcaption>'+(i+1)+'. '+r.scenes[i].kind+' · '+r.scenes[i].dur+' s'+(r.scenes[i].transition?' · → '+r.scenes[i].transition:'')+'</figcaption></figure>').join('')
  if(r.warnings.length) status.innerHTML+=r.warnings.map(w=>'<div class="warn">scene '+w.scene+': '+w.message+'</div>').join('')
}
$('#gen').onclick=async()=>{
  const topic=$('#topic').value.trim(); if(!topic) return $('#topic').focus()
  $('#gen').disabled=true; status.className=''; status.textContent='writing the script…'
  const r=await api('/api/gen',{topic,lang:$('#lang').value,seconds:$('#secs').value,tone:$('#tone').value})
  $('#gen').disabled=false
  if(r.error){ status.className='err'; status.textContent=r.error; return }
  // keep the current look settings
  const keep=HEADERS.map(k=>[k,$('#'+k).value]).filter(([,v])=>v)
  src.value=r.source; for(const [k,v] of keep) setHeader(k,v); readHeaders(); preview()
}
$('#build').onclick=async()=>{
  $('#build').disabled=true; $('#result').style.display='none'
  const prog=$('#progress'); prog.style.display='flex'; prog.textContent='starting…'
  const r=await api('/api/build',{source:src.value,preview:$('#fast').checked})
  if(r.error){ prog.textContent=r.error; $('#build').disabled=false; return }
  const poll=setInterval(async()=>{
    const j=await api('/api/job/'+r.id)
    prog.innerHTML=j.lines.map(l=>'<div>'+l.replace(/</g,'&lt;')+'</div>').join('')
    if(j.done){ clearInterval(poll); $('#build').disabled=false
      if(j.ok){ const v=$('#video'); v.src=j.out+'/video.mp4'; $('#result').style.display='flex'
        $('#links').innerHTML=[['web player','index.html'],['report','report.html'],['pptx','slides.pptx'],['pdf','slides.pdf'],['captions','captions.srt'],['script','current.explain']].map(([n,f])=>'<a target="_blank" href="'+(f==='current.explain'?'/out/current.explain':j.out+'/'+f)+'">'+n+'</a>').join('')
        v.play().catch(()=>{}) } else prog.innerHTML+='<div style="color:#ff7a59">'+(j.error||'build failed')+'</div>' }
  },800)
}
async function init(){
  const m=await api('/api/meta')
  $('#examples').innerHTML='<option value="">—</option>'+m.examples.map(e=>'<option>'+e+'</option>').join('')
  $('#style').innerHTML='<option value="">default</option>'+m.styles.map(s=>'<option>'+s+'</option>').join('')
  $('#accent').innerHTML='<option value="">amber</option>'+m.accents.filter(a=>a!=='amber').map(a=>'<option>'+a+'</option>').join('')
  if(!m.hasKey){ $('#gen').title='no OPENROUTER_API_KEY in .env'; $('#gen').disabled=true }
  $('#examples').onchange=async(e)=>{ if(!e.target.value) return; const r=await api('/api/example?name='+encodeURIComponent(e.target.value)); src.value=r.text; readHeaders(); preview() }
  preview()
}
init()
</script>`
