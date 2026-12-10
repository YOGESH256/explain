import { watch as fsWatch } from 'node:fs'
import { readFile, stat, realpath } from 'node:fs/promises'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { compile } from './compile.js'
import { renderSlides } from '../targets/slides.js'
import { renderWeb } from '../targets/web.js'
import type { Config } from './config.js'

const MIME: Record<string, string> = { '.html': 'text/html', '.png': 'image/png', '.json': 'application/json', '.pdf': 'application/pdf', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4' }

/** Rebuild slides + web player on save, serve the output dir, live-reload the wrapper page. Resolves once it is listening. */
export async function watch(file: string, cfg: Config): Promise<{ port: number; close(): Promise<void> }> {
  const clients = new Set<ServerResponse>()
  const push = (type: string, data = '') => { for (const c of clients) c.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`) }
  let lastError = ''
  const build = async () => {
    const t0 = Date.now()
    const r = await compile(file)
    if ('error' in r) { lastError = r.error; console.error(r.error); push('error', r.error); return }
    lastError = ''
    await renderSlides(r.scenes, path.join(cfg.out, 'slides'))
    await renderWeb(r.scenes, path.join(cfg.out, 'index.html'), path.basename(file, '.explain'), { source: r.source })
    console.log(`rebuilt in ${Date.now() - t0} ms (${r.scenes.length} scenes, ${r.check.frames} frames checked)`)
    push('reload')
  }
  await build()
  let timer: NodeJS.Timeout | undefined
  const watcher = fsWatch(file, () => { clearTimeout(timer); timer = setTimeout(build, 150) })

  const server = createServer(async (req, res) => {
    // Answer only our own page. The Host check stops DNS rebinding (another site resolving its name to 127.0.0.1 to read
    // the output folder); the Origin and Sec-Fetch-Site checks stop other sites from fetching files through the browser.
    const host = req.headers.host, own = req.socket.localPort
    if ((host !== `127.0.0.1:${own}` && host !== `localhost:${own}`) || (req.headers.origin && req.headers.origin !== `http://${host}`) || req.headers['sec-fetch-site'] === 'cross-site') {
      res.writeHead(403); res.end('explain watch is available on localhost only'); return
    }
    const url = new URL(req.url ?? '/', 'http://x')
    if (url.pathname === '/__events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
      clients.add(res); req.on('close', () => clients.delete(res))
      if (lastError) res.write(`event: error\ndata: ${JSON.stringify(lastError)}\n\n`)
      return
    }
    if (url.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); res.end(WRAPPER); return }
    let f: string
    try { f = path.resolve(cfg.out, '.' + path.posix.normalize('/' + decodeURIComponent(url.pathname))) } catch { res.writeHead(400); res.end('bad path'); return }
    const root = path.resolve(cfg.out)
    try {
      // Contain to the output dir even through symlinks: compare real paths.
      const real = await realpath(f)
      if (real !== root && !real.startsWith(root + path.sep) && !real.startsWith((await realpath(root)) + path.sep)) throw new Error()
      if (!(await stat(real)).isFile()) throw new Error()
      f = real
      res.writeHead(200, { 'content-type': MIME[path.extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-cache' })
      res.end(await readFile(f))
    } catch { res.writeHead(404); res.end('not found') }
  })
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(cfg.port, '127.0.0.1', resolve) })
  const port = (server.address() as AddressInfo).port
  console.log(`watching ${file}\nopen http://127.0.0.1:${port}/`)
  return {
    port,
    async close() {
      watcher.close(); clearTimeout(timer)
      for (const c of clients) c.end()
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

const WRAPPER = `<!doctype html><meta charset="utf-8"><title>explain watch</title>
<style>html,body{margin:0;height:100%;background:#0f1117}iframe{border:0;width:100%;height:100%}
#err{position:fixed;left:0;right:0;bottom:0;background:#3b1d1d;color:#ffd9d9;font:13px/1.5 Menlo,monospace;padding:12px 16px;white-space:pre-wrap;display:none}</style>
<iframe id="f" src="/index.html"></iframe><pre id="err"></pre>
<script>
const es=new EventSource('/__events'),err=document.getElementById('err'),f=document.getElementById('f')
es.addEventListener('reload',()=>{err.style.display='none';f.src='/index.html?'+Date.now()})
es.addEventListener('error',e=>{if(e.data){err.textContent=JSON.parse(e.data);err.style.display='block'}})
</script>`
