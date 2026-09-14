import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ResolvedScene } from '../core/types.js'
import { fontFaceCss } from '../core/fonts-node.js'
import { THEMES } from '../core/types.js'
const run = promisify(execFile)
const here = path.dirname(fileURLToPath(import.meta.url))

export { extractParams, applyParams, type ParamDef } from './params.js'
import { extractParams, type ParamDef } from './params.js'

// ---------- target ----------

export interface WebOptions {
  /** original .explain source: enables explorable mode (sliders re-solve the layout in the page) */
  source?: string
  /** override the params found in `source` */
  params?: ParamDef[]
  /** inline narration as base64 mp3 (default true when scenes carry audio) */
  audio?: boolean
}

const json = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c')

/** Single self-contained HTML: player code + layout data + narration as base64 mp3. Works from file:// and http. */
export async function renderWeb(scenes: ResolvedScene[], out: string, title: string, opts: WebOptions = {}) {
  const bundle = await build({ entryPoints: [path.join(here, 'player.ts')], bundle: true, write: false, format: 'iife', minify: true, target: 'es2020', platform: 'browser' })
  const mime: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' }
  const inlined = new Map<string, string>()
  scenes = await Promise.all(scenes.map(async (s) => ({ ...s, elems: await Promise.all(s.elems.map(async (e) => {
    if (e.type !== 'image' || /^(data:|https?:)/.test(e.src)) return e
    if (!inlined.has(e.src)) inlined.set(e.src, `data:${mime[path.extname(e.src).toLowerCase()] ?? 'application/octet-stream'};base64,${(await readFile(e.src)).toString('base64')}`)
    return { ...e, src: inlined.get(e.src)! }
  })) })))
  const withAudio = await Promise.all(scenes.map(async (s) => {
    if (!s.audio || opts.audio === false) return s
    const mp3 = s.audio.file.replace(/\.\w+$/, '.mp3')
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', s.audio.file, '-c:a', 'libmp3lame', '-b:a', '96k', mp3])
    return { ...s, audioSrc: `data:audio/mpeg;base64,${(await readFile(mp3)).toString('base64')}` }
  }))
  const params = opts.params ?? (opts.source ? extractParams(opts.source) : [])
  const theme = THEMES[scenes[0]?.theme ?? 'dark']
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${esc(title)}</title>
<style>
${fontFaceCss()}
:root{--bg:${theme.bg};--fg:${theme.text};--muted:${theme.muted};--accent:${theme.accent};--card:${theme.card};--stroke:${theme.cardStroke}}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:14px system-ui,-apple-system,"Segoe UI",sans-serif;display:flex;flex-direction:column;align-items:center;gap:10px;padding:16px;padding-bottom:max(16px,env(safe-area-inset-bottom))}
#stage{position:relative;line-height:0;max-width:100%}
canvas#c{display:block;border-radius:8px;box-shadow:0 8px 40px #0008;max-width:100%;height:auto;touch-action:manipulation}
#cap{position:absolute;left:4%;right:4%;bottom:5%;text-align:center;line-height:1.35;font-size:clamp(12px,2.2vw,26px);pointer-events:none}
#cap span{display:inline;background:#000c;color:#fff;padding:.15em .5em;border-radius:6px;box-decoration-break:clone;-webkit-box-decoration-break:clone}
#cap[hidden]{display:none}
#ctl{display:flex;gap:10px;align-items:center;width:min(100%,960px);flex-wrap:wrap}
button{background:var(--accent);color:#fff;border:0;border-radius:6px;padding:8px 14px;font-size:14px;cursor:pointer;min-height:36px}
button.ghost{background:var(--card);color:var(--fg);border:1px solid var(--stroke)}
button[aria-pressed=true]{outline:2px solid var(--accent)}
#bar{flex:1 1 160px;min-width:120px;accent-color:var(--accent)}
#clock{font-variant-numeric:tabular-nums;color:var(--muted);min-width:9ch;text-align:right}
#scenes{display:flex;gap:8px;flex-wrap:wrap;list-style:none;margin:0;padding:0;width:min(100%,960px);justify-content:center}
#scenes li{cursor:pointer;color:var(--muted);text-align:center;font-size:12px;border-radius:8px;padding:4px;border:1px solid transparent}
#scenes li canvas{display:block;border-radius:4px;width:128px;height:auto;border:1px solid var(--stroke)}
#scenes li.on{color:var(--fg);border-color:var(--accent)}
#params{display:none;flex-direction:column;gap:8px;width:min(100%,960px);background:var(--card);border:1px solid var(--stroke);border-radius:8px;padding:12px}
#params.on{display:flex}
#params label{display:grid;grid-template-columns:8ch 1fr 6ch;gap:10px;align-items:center}
#params input{accent-color:var(--accent);width:100%}
#params output{text-align:right;font-variant-numeric:tabular-nums}
#params .msg{color:#ff8a80;font-size:12px}
#help{position:fixed;inset:0;background:#000a;display:none;align-items:center;justify-content:center;padding:16px}
#help.on{display:flex}
#help div{background:var(--card);border:1px solid var(--stroke);border-radius:12px;padding:20px 24px;max-width:520px;width:100%;line-height:1.6}
#help kbd{background:var(--bg);border:1px solid var(--stroke);border-radius:4px;padding:0 6px;font-family:ui-monospace,monospace}
#help pre{background:var(--bg);padding:8px;border-radius:6px;overflow:auto;font-size:12px;user-select:all}
@media (max-width:640px),(pointer:coarse){
  body{padding:8px;gap:8px}
  button{min-height:44px;padding:10px 16px;font-size:16px}
  #bar{flex-basis:100%;order:-1;height:28px}
  #ctl{gap:8px}
  #clock{flex:1;text-align:left}
  #scenes li canvas{width:88px}
  #cap{font-size:clamp(11px,3.4vw,18px);bottom:3%}
}
:fullscreen body,body:fullscreen{padding:0}
</style>
<div id="stage"><canvas id="c" aria-label="${esc(title)}"></canvas><div id="cap" hidden><span></span></div></div>
<div id="ctl">
  <button id="play" aria-label="Play">Play</button>
  <input id="bar" type="range" min="0" value="0" aria-label="Position">
  <span id="clock"></span>
  <button id="cc" class="ghost" aria-pressed="false" title="Captions (c)">CC</button>
  <button id="fs" class="ghost" title="Fullscreen (f)">⛶</button>
  <button id="hb" class="ghost" title="Help (?)">?</button>
</div>
<ul id="scenes"></ul>
<div id="params"></div>
<div id="help" role="dialog"><div>
  <b>Keys</b><br><kbd>space</kbd> play/pause &nbsp; <kbd>←</kbd>/<kbd>→</kbd> 5 s &nbsp; <kbd>,</kbd>/<kbd>.</kbd> scene &nbsp; <kbd>home</kbd>/<kbd>end</kbd> &nbsp; <kbd>c</kbd> captions &nbsp; <kbd>f</kbd> fullscreen &nbsp; <kbd>?</kbd> help<br>
  <b>Embed</b><pre>&lt;iframe src="index.html" width="960" height="600" allow="fullscreen; autoplay" style="border:0"&gt;&lt;/iframe&gt;</pre>
  <span style="color:var(--muted)">Script API: <code>window.explain</code> — seek(t), setPlaying(p), setParam(name, v), time, scenes</span>
</div></div>
<script>const SCENES=${json(withAudio)};const SOURCE=${json(opts.source ?? null)};const PARAMS=${json(params)};</script>
<script>${bundle.outputFiles[0].text}</script>`
  await writeFile(out, html)
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
