// Local Studio: immutable source snapshots, bounded work, and a testable HTTP boundary.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createReadStream } from 'node:fs'
import { readFile, writeFile, mkdir, readdir, stat, realpath, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { build as bundle } from 'esbuild'
import { Canvas } from 'skia-canvas'
import { compile } from './compile.js'
import { build, BUILD_STAGES } from './build.js'
import { loadConfig, type Config } from './config.js'
import { Progress } from './progress.js'
import { generate } from '../llm/generate.js'
import { clientFromEnv } from '../llm/client.js'
import { ACCENTS, STYLES } from '../core/types.js'
import { drawScene, imageSources } from '../core/draw.js'
import { fontFaceCss } from '../core/fonts-node.js'
import { totalDuration } from '../core/timeline.js'
import type { StudioJob, PreviewResult, StudioMeta } from './studio/types.js'
import { createCinemaService, CinemaError, type CinemaServices } from './cinema/service.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.gif': 'image/gif', '.json': 'application/json', '.pdf': 'application/pdf', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.md': 'text/plain; charset=utf-8', '.srt': 'text/plain; charset=utf-8', '.vtt': 'text/vtt', '.explain': 'text/plain; charset=utf-8' }
const BODY_LIMIT = 2_000_000
class HttpError extends Error { constructor(public status: number, message: string) { super(message) } }
const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}
function readBody(req: IncomingMessage, limit = BODY_LIMIT): Promise<Record<string, unknown>> {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') throw new HttpError(415, 'Send application/json.')
  return new Promise((resolve, reject) => {
    let bytes = 0, tooLarge = false
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes > limit) { if (!tooLarge) { tooLarge = true; chunks.length = 0; reject(new HttpError(413, `Request is too large (maximum ${limit / 1_000_000} MB).`)) } return }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (tooLarge) return
      try {
        const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error()
        resolve(body as Record<string, unknown>)
      } catch { reject(new HttpError(400, 'Expected a JSON object.')) }
    })
    req.on('error', reject)
    req.on('aborted', () => reject(new HttpError(400, 'Request interrupted.')))
  })
}
function sourceFrom(body: Record<string, unknown>): string {
  if (typeof body.source !== 'string' || !body.source.trim()) throw new HttpError(400, 'Add a script before previewing or exporting.')
  return body.source
}
function booleanFrom(body: Record<string, unknown>, key: string, fallback: boolean): boolean {
  if (body[key] === undefined) return fallback
  if (typeof body[key] !== 'boolean') throw new HttpError(400, `${key} must be a boolean.`)
  return body[key]
}
function textFrom(body: Record<string, unknown>, key: string, max: number): string | undefined {
  if (body[key] === undefined || body[key] === '') return undefined
  if (typeof body[key] !== 'string' || body[key].length > max) throw new HttpError(400, `${key} must be text of at most ${max} characters.`)
  return body[key].trim()
}
const within = (root: string, file: string) => file.startsWith(root + path.sep)

/** Stream video with bounded memory and proper closed, open-ended, and suffix byte ranges. */
async function serveOutput(req: IncomingMessage, res: ServerResponse, root: string, pathname: string) {
  let decoded: string
  try { decoded = decodeURIComponent(pathname) } catch { throw new HttpError(400, 'Invalid path.') }
  const requested = path.resolve(root, '.' + path.posix.normalize('/' + decoded))
  const file = await realpath(requested).catch(() => '')
  // Only completed-build artifacts are public, including after resolving symlinks.
  if (!within(path.join(root, 'builds'), file)) throw new HttpError(404, 'File not found.')
  const buildDirectory = path.relative(path.join(root, 'builds'), file).split(path.sep)[0]
  if (buildDirectory.startsWith('.') || buildDirectory.endsWith('.building')) throw new HttpError(404, 'File not found.')
  const info = await stat(file)
  if (!info.isFile()) throw new HttpError(404, 'File not found.')
  const headers: Record<string, string | number> = { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-cache' }
  let start = 0, end = info.size - 1, status = 200
  if (req.headers.range && req.method !== 'HEAD') {
    const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range)
    if (match && (match[1] || match[2])) {
      start = match[1] ? Number(match[1]) : Math.max(0, info.size - Number(match[2]))
      end = match[1] && match[2] ? Math.min(Number(match[2]), info.size - 1) : info.size - 1
    }
    if (!match || (!match[1] && !match[2]) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= info.size) {
      res.writeHead(416, { ...headers, 'content-range': `bytes */${info.size}` }); res.end(); return
    }
    status = 206; headers['content-range'] = `bytes ${start}-${end}/${info.size}`
  }
  headers['content-length'] = Math.max(0, end - start + 1)
  res.writeHead(status, headers)
  if (req.method === 'HEAD' || info.size === 0) { res.end(); return }
  const stream = createReadStream(file, { start, end })
  stream.on('error', () => res.destroy())
  res.on('close', () => stream.destroy())
  stream.pipe(res)
}

async function previewResult(r: Exclude<Awaited<ReturnType<typeof compile>>, { error: string }>): Promise<PreviewResult> {
  const slides: string[] = []
  const surfaces = new Map<string, Canvas>()
  for (const scene of r.scenes) {
    const { w, h } = scene.size ?? { w: 1920, h: 1080 }, scale = 400 / Math.max(w, h)
    const key = `${w}x${h}`
    if (!surfaces.has(key)) surfaces.set(key, new Canvas(w, h))
    const surface = surfaces.get(key)!
    drawScene(surface.getContext('2d'), scene, scene.dur, 1)
    const canvas = new Canvas(Math.round(w * scale), Math.round(h * scale)), ctx = canvas.getContext('2d')
    // drawScene resets transforms internally. Downsample its full scene, not its drawing context.
    ctx.drawImage(surface, 0, 0, canvas.width, canvas.height)
    slides.push(`data:image/jpeg;base64,${(await canvas.toBuffer('jpeg', { quality: 0.85 })).toString('base64')}`)
  }
  const assets: Record<string, string> = {}
  for (const src of imageSources(r.scenes)) {
    if (/^(data:|https?:)/.test(src)) continue
    try { assets[src] = `data:${MIME[path.extname(src)] ?? 'image/png'};base64,${(await readFile(src)).toString('base64')}` } catch {}
  }
  return { slides, layout: r.scenes, assets, scenes: r.doc.scenes.map((s, i) => {
    const fields = s as unknown as Record<string, unknown>
    const title = ['title', 'text', 'label', 'expr'].map((k) => fields[k]).find((v) => typeof v === 'string' && v) as string | undefined
    return { kind: s.kind, title: title ?? s.kind, dur: r.scenes[i].dur, line: s.line ?? 1 }
  }), warnings: r.warnings, frames: r.check.frames, total: totalDuration(r.scenes) }
}
export interface StudioServices { compile?: typeof compile; build?: typeof build; examplesDir?: string; cinema?: CinemaServices }

/** Construct without listening, allowing real HTTP regression tests. */
export async function createStudioServer(cfg: Config, services: StudioServices = {}) {
  await mkdir(path.resolve(cfg.out), { recursive: true })
  const root = await realpath(path.resolve(cfg.out))
  const examples = await realpath(services.examplesDir ?? path.join(here, '../../examples')).catch(() => '')
  const compileSource = services.compile ?? compile, buildSource = services.build ?? build
  const [page, css, script, cinemaPage, cinemaCss, cinemaScript, cinemaSample, cinemaGuide] = await Promise.all([
    readFile(path.join(here, 'studio/index.html'), 'utf8'),
    readFile(path.join(here, 'studio/style.css'), 'utf8'),
    bundle({ entryPoints: [path.join(here, 'studio/client.ts')], bundle: true, write: false, format: 'iife', minify: true, target: 'es2022', platform: 'browser' }),
    readFile(path.join(here, 'cinema/index.html'), 'utf8'),
    readFile(path.join(here, 'cinema/style.css'), 'utf8'),
    bundle({ entryPoints: [path.join(here, 'cinema/client.ts')], bundle: true, write: false, format: 'iife', minify: true, target: 'es2022', platform: 'browser' }),
    readFile(path.join(here, 'cinema/sample.jpg')),
    readFile(path.join(here, 'cinema/GUIDE.md'), 'utf8'),
  ])
  const assets = new Map<string, { type: string; body: string | Buffer }>([['/', { type: 'text/html', body: page }], ['/studio.css', { type: 'text/css', body: fontFaceCss() + css }], ['/studio.js', { type: 'text/javascript', body: script.outputFiles[0].text }],
    ['/cinema', { type: 'text/html', body: cinemaPage }], ['/cinema.css', { type: 'text/css', body: fontFaceCss() + cinemaCss }], ['/cinema.js', { type: 'text/javascript', body: cinemaScript.outputFiles[0].text }], ['/cinema/sample.jpg', { type: 'image/jpeg', body: cinemaSample }], ['/cinema/guide', { type: 'text/plain', body: cinemaGuide }]])
  const cinema = createCinemaService(root, services.cinema)
  const jobs = new Map<string, StudioJob>()
  let building = false, generating = false, previewing = 0
  const snapshot = async (source: string) => { const file = path.join(root, `.studio-${randomUUID()}.explain`); await writeFile(file, source); return file }
  const server = createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('referrer-policy', 'no-referrer')
    try {
      const host = req.headers.host, port = req.socket.localPort
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) throw new HttpError(403, 'Studio is available on localhost only.')
      if ((req.headers.origin && req.headers.origin !== `http://${host}`) || req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, 'Open Studio directly on localhost.')
      const url = new URL(req.url ?? '/', `http://${host}`)
      const mutation = ['/api/preview', '/api/gen', '/api/build', '/api/cinema/upload', '/api/cinema/sample', '/api/cinema/generate', '/api/cinema/export'].includes(url.pathname)
      if (mutation ? req.method !== 'POST' : !['GET', 'HEAD'].includes(req.method ?? '')) { res.setHeader('allow', mutation ? 'POST' : 'GET, HEAD'); throw new HttpError(405, 'Method not allowed.') }
      const asset = assets.get(url.pathname)
      if (asset) { res.writeHead(200, { 'content-type': asset.type.startsWith('text/') ? `${asset.type}; charset=utf-8` : asset.type, 'cache-control': 'no-cache' }); res.end(req.method === 'HEAD' ? undefined : asset.body); return }
      if (url.pathname.startsWith('/api/cinema/')) {
        const result = await cinema.handle(url.pathname, mutation ? await readBody(req, url.pathname === '/api/cinema/upload' ? 12_000_000 : BODY_LIMIT) : undefined)
        return json(res, result.status, result.body)
      }
      if (url.pathname === '/api/meta') {
        const files = examples ? (await readdir(examples, { recursive: true })).filter((f) => f.endsWith('.explain')).sort() : []
        const meta: StudioMeta = { examples: files, accents: Object.entries(ACCENTS).map(([name, colors]) => ({ name, color: colors.dark[0] })), styles: Object.keys(STYLES), hasKey: !!(process.env.OPENROUTER_API_KEY || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) }
        return json(res, 200, meta)
      }
      if (url.pathname === '/api/example') {
        const name = url.searchParams.get('name') ?? '', file = await realpath(path.resolve(examples, name)).catch(() => '')
        if (!examples || !within(examples, file) || !file.endsWith('.explain')) throw new HttpError(404, 'Example not found.')
        let text = await readFile(file, 'utf8')
        text = text.replace(/^(image:\s*)(.+)$/gm, (_, key: string, value: string) => {
          const src = value.trim().replace(/^(["'])(.*)\1$/, '$2')
          return /^(https?:|data:|\/)/.test(src) ? `${key}${value}` : `${key}${path.resolve(path.dirname(file), src)}`
        })
        return json(res, 200, { text })
      }
      if (url.pathname === '/api/preview') {
        const source = sourceFrom(await readBody(req))
        if (previewing >= 2) throw new HttpError(429, 'Preview is busy. Try again in a moment.')
        previewing++
        let file: string | undefined
        let payload: PreviewResult | { error: string }
        try {
          file = await snapshot(source)
          const r = await compileSource(file, cfg.fps)
          payload = 'error' in r ? { error: r.error.replaceAll(file, 'script.explain') } : !r.scenes.length ? { error: 'Add a scene to your script, for example: title: Your next idea' } : await previewResult(r)
        } finally { previewing--; if (file) await rm(file, { force: true }) }
        return json(res, 200, payload)
      }
      if (url.pathname === '/api/gen') {
        const body = await readBody(req), topic = textFrom(body, 'topic', 4000)
        if (!topic) throw new HttpError(400, 'Enter a topic first.')
        const seconds = body.seconds ?? 60
        if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 15 || seconds > 600) throw new HttpError(400, 'Duration must be between 15 and 600 seconds.')
        const lang = textFrom(body, 'lang', 20) ?? 'en', tone = textFrom(body, 'tone', 300), audience = textFrom(body, 'audience', 300)
        if (generating) throw new HttpError(409, 'A script is already being generated.')
        let client
        try { client = clientFromEnv() } catch (e) { throw new HttpError(400, (e as Error).message) }
        generating = true
        try { const r = await generate({ topic, seconds, lang, tone, audience, client }); return json(res, 200, { source: r.source, attempts: r.attempts }) }
        finally { generating = false }
      }
      if (url.pathname === '/api/build') {
        const body = await readBody(req), source = sourceFrom(body)
        const preview = booleanFrom(body, 'preview', cfg.preview), audio = booleanFrom(body, 'audio', cfg.audio), video = booleanFrom(body, 'video', cfg.video)
        if (building) throw new HttpError(409, 'An export is already running. Your current draft is still editable.')
        building = true // acquire before the first await, including snapshot/config setup
        const id = randomUUID(), job: StudioJob = { id, lines: [], done: false }
        jobs.set(id, job)
        for (const [key, value] of jobs) { if (jobs.size <= 30) break; if (value.done) jobs.delete(key) }
        void (async () => {
          let file: string | undefined
          const out = path.join(root, 'builds', id)
          try {
            file = await snapshot(source)
            const c = await loadConfig(file, [])
            const sink = { write: (s: string) => { for (const line of s.split('\n')) { const text = line.replace(/\x1b\[[0-9;]*[A-Za-z]|\r/g, '').trim(); if (text) job.lines.push(text) } job.lines = job.lines.slice(-160); return true }, isTTY: false } as unknown as NodeJS.WriteStream
            const code = await buildSource(file, { ...c, out, fps: cfg.fps, voice: cfg.voice ?? c.voice, preview, audio, video, web: true }, new Progress(BUILD_STAGES, sink, true))
            job.ok = code === 0
            if (job.ok) {
              await writeFile(path.join(out, 'source.explain'), source)
              job.out = `/out/builds/${id}`
              job.files = (await readdir(out)).filter((f) => ['video.mp4', 'index.html', 'report.html', 'slides.pdf', 'slides.pptx', 'slides.md', 'captions.srt', 'captions.vtt', 'source.explain'].includes(f))
            } else job.error = job.lines.at(-1) ?? 'Export failed. Review your script and try again.'
          } catch (e) { job.ok = false; job.error = (e as Error).message }
          finally {
            if (file) await rm(file, { force: true }).catch(() => {})
            if (!job.ok) await rm(`${out}.building`, { recursive: true, force: true }).catch(() => {})
            job.done = true; building = false
          }
        })()
        return json(res, 202, { id })
      }
      if (url.pathname.startsWith('/api/job/')) {
        const job = jobs.get(url.pathname.slice('/api/job/'.length))
        if (!job) throw new HttpError(404, 'Export not found. It may belong to an earlier Studio session.')
        return json(res, 200, job)
      }
      if (url.pathname.startsWith('/out/builds/')) return await serveOutput(req, res, root, url.pathname.slice(4))
      throw new HttpError(404, 'Not found.')
    } catch (e) {
      if (res.headersSent) { res.destroy(); return }
      json(res, e instanceof HttpError || e instanceof CinemaError ? e.status : 500, { error: (e as Error).message })
    }
  })
  return server
}
export async function studio(cfg: Config) {
  const server = await createStudioServer(cfg)
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(cfg.port, '127.0.0.1', () => { server.off('error', reject); resolve() }) })
  console.log(`explain studio → http://127.0.0.1:${(server.address() as { port: number }).port}/\nworking folder: ${path.resolve(cfg.out)}`)
  return server
}
