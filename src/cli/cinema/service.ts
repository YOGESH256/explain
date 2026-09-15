import { mkdir, writeFile, readFile, rename, realpath, rm } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { Canvas, loadImage } from 'skia-canvas'
import { localImageEngine, type LocalImageEngine } from './local.js'
import { renderCinema } from './render.js'
import { LOOKS, MOTIONS, type CinemaProject, type CinemaJob, type MediaAsset, type ShotRequest } from './types.js'

export class CinemaError extends Error { constructor(public status: number, message: string) { super(message) } }
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const object = (v: unknown): Record<string, unknown> => { if (!v || typeof v !== 'object' || Array.isArray(v)) throw new CinemaError(400, 'Expected an object.'); return v as Record<string, unknown> }
function text(v: unknown, name: string, max: number, empty = false): string {
  if (typeof v !== 'string' || v.length > max || (!empty && !v.trim())) throw new CinemaError(400, `${name} must be ${empty ? '' : 'nonempty '}text of at most ${max} characters.`)
  return v.trim()
}
function choice<T extends string>(v: unknown, values: readonly T[], name: string): T { if (!values.includes(v as T)) throw new CinemaError(400, `Invalid ${name}.`); return v as T }
function idFrom(v: unknown) { if (typeof v !== 'string' || !uuid.test(v)) throw new CinemaError(400, 'Invalid identifier.'); return v }
export function validateProject(value: unknown): CinemaProject {
  const p = object(value)
  if (p.version !== 1 || !Array.isArray(p.shots) || p.shots.length < 1 || p.shots.length > 12) throw new CinemaError(400, 'A cinema project needs 1–12 shots and version 1.')
  if (typeof p.music !== 'boolean') throw new CinemaError(400, 'Music must be a boolean.')
  const ids = new Set<string>()
  return { version: 1, title: text(p.title, 'Title', 120), aspect: choice(p.aspect, ['16:9', '9:16', '2.39:1'], 'format'), look: choice(p.look, Object.keys(LOOKS) as CinemaProject['look'][], 'look'), continuity: text(p.continuity, 'Visual identity', 2000, true), music: p.music,
    shots: p.shots.map((value) => {
      const s = object(value), id = idFrom(s.id)
      if (ids.has(id)) throw new CinemaError(400, 'Shot identifiers must be unique.'); ids.add(id)
      if (![4, 6, 8].includes(s.duration as number)) throw new CinemaError(400, 'Shots must last 4, 6, or 8 seconds.')
      return { id, title: text(s.title, 'Shot title', 120), prompt: text(s.prompt, 'Shot description', 4000, true), duration: s.duration as 4 | 6 | 8, motion: choice(s.motion, Object.keys(MOTIONS) as CinemaProject['shots'][number]['motion'][], 'camera'), ...(s.image ? { image: { id: idFrom(object(s.image).id), url: '', origin: 'upload' as const } } : {}) }
    }) }
}

export interface CinemaServices { engine?: LocalImageEngine; render?: typeof renderCinema }
export function createCinemaService(root: string, services: CinemaServices = {}) {
  const engine = services.engine ?? localImageEngine(), render = services.render ?? renderCinema
  const jobs = new Map<string, { hash: string; job: CinemaJob }>()
  const journal = path.join(root, '.cinema-jobs'), builds = path.join(root, 'builds')
  let busy = false, uploading = 0
  const directory = (id: string) => path.join(builds, `cinema-${id}`)
  const assetUrl = (id: string) => `/out/builds/cinema-${id}/image.png`
  async function persist(id: string, value: unknown) {
    await mkdir(journal, { recursive: true }); await writeFile(path.join(journal, `${id}.tmp`), JSON.stringify(value)); await rename(path.join(journal, `${id}.tmp`), path.join(journal, `${id}.json`))
  }
  async function canonicalAsset(id: string): Promise<MediaAsset> {
    const dir = directory(id), file = await realpath(path.join(dir, 'image.png')).catch(() => '')
    if (file !== path.join(dir, 'image.png')) throw new CinemaError(400, 'A shot image is missing. Import it again.')
    const asset = JSON.parse(await readFile(path.join(dir, 'asset.json'), 'utf8')) as MediaAsset
    return { ...asset, id, url: assetUrl(id) }
  }
  async function saveImage(bytes: Buffer, id: string, staging: string, origin: MediaAsset['origin'], prompt?: string) {
    const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
    const webp = bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
    if (!png && !jpeg && !webp) throw new CinemaError(400, 'Choose a PNG, JPEG, or WebP image.')
    let image
    try { image = await loadImage(bytes) } catch { throw new CinemaError(400, 'This file could not be read as an image.') }
    if (!image.width || !image.height || image.width * image.height > 32_000_000) throw new CinemaError(400, 'Use an image of at most 32 megapixels.')
    const scale = Math.min(1, 2048 / Math.max(image.width, image.height)), canvas = new Canvas(Math.round(image.width * scale), Math.round(image.height * scale))
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    const asset: MediaAsset = { id, url: assetUrl(id), origin, ...(prompt ? { prompt } : {}) }
    await writeFile(path.join(staging, 'image.png'), await canvas.toBuffer('png'))
    await writeFile(path.join(staging, 'asset.json'), JSON.stringify(asset))
    return asset
  }
  return {
    async handle(route: string, body?: Record<string, unknown>): Promise<{ status: number; body: unknown }> {
      if (route === '/api/cinema/meta') return { status: 200, body: await engine.status() }
      if (route.startsWith('/api/cinema/job/')) {
        const id = idFrom(route.slice('/api/cinema/job/'.length))
        let record = jobs.get(id)
        if (!record) {
          record = await readFile(path.join(journal, `${id}.json`), 'utf8').then((s) => JSON.parse(s), () => undefined)
          if (record?.job.state === 'working') record.job = { ...record.job, state: 'error', error: 'Studio restarted before this job finished. Try again.', message: 'Job interrupted' }
        }
        if (!record) throw new CinemaError(404, 'Cinema job not found.')
        return { status: 200, body: record.job }
      }
      if (route === '/api/cinema/upload' || route === '/api/cinema/sample') {
        if (uploading >= 2) throw new CinemaError(429, 'Image import is busy. Try again shortly.')
        uploading++
        const id = randomUUID(), staging = directory(id) + '.building'
        try {
          let bytes: Buffer
          if (route.endsWith('/sample')) bytes = await readFile(fileURLToPath(new URL('./sample.jpg', import.meta.url)))
          else {
            const data = text(body?.data, 'Image', 11_000_000), match = /^data:image\/(?:png|jpeg|webp);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(data)
            if (!match) throw new CinemaError(400, 'Choose a PNG, JPEG, or WebP image.')
            bytes = Buffer.from(match[1], 'base64')
          }
          await mkdir(staging, { recursive: true })
          const asset = await saveImage(bytes, id, staging, route.endsWith('/sample') ? 'sample' : 'upload')
          await rename(staging, directory(id)); return { status: 201, body: asset }
        } finally { uploading--; await rm(staging, { recursive: true, force: true }) }
      }
      if (route !== '/api/cinema/generate' && route !== '/api/cinema/export') throw new CinemaError(404, 'Cinema route not found.')
      const data = object(body), id = idFrom(data.id), hash = createHash('sha256').update(JSON.stringify(data)).digest('hex')
      const existing = jobs.get(id) ?? await readFile(path.join(journal, `${id}.json`), 'utf8').then((s) => JSON.parse(s) as { hash: string; job: CinemaJob }, () => undefined)
      if (existing) { if (existing.hash !== hash) throw new CinemaError(409, 'This request identifier belongs to a different job.'); return { status: 202, body: { id } } }
      // Recheck after journal I/O: admission is acquired before any further await.
      if (busy) throw new CinemaError(409, 'Another cinematic job is running. You can keep editing while it finishes.')
      busy = true
      let project: CinemaProject | undefined, request: ShotRequest | undefined
      try {
        if (route.endsWith('/export')) {
          project = validateProject(data.project)
          for (const shot of project.shots) {
            if (!shot.image) throw new CinemaError(400, `Add an image to “${shot.title}” before exporting.`)
            shot.image = await canonicalAsset(shot.image.id)
          }
        } else {
          request = { prompt: text(data.prompt, 'Prompt', 4000), continuity: text(data.continuity, 'Visual identity', 2000, true), look: choice(data.look, Object.keys(LOOKS) as ShotRequest['look'][], 'look'), aspect: choice(data.aspect, ['16:9', '9:16', '2.39:1'], 'format'), seed: Number(data.seed) }
          if (typeof data.seed !== 'number' || !Number.isSafeInteger(request.seed) || request.seed < 0 || request.seed > 2147483647) throw new CinemaError(400, 'Seed must be an integer between 0 and 2147483647.')
          const meta = await engine.status(); if (!meta.image) throw new CinemaError(503, meta.message)
        }
        const job: CinemaJob = { id, kind: project ? 'export' : 'image', state: 'working', message: project ? 'Preparing your film…' : 'Generating on this computer…', started: Date.now() }, record = { hash, job }
        await persist(id, record); jobs.set(id, record)
        for (const [key, value] of jobs) { if (jobs.size <= 40) break; if (value.job.state !== 'working') jobs.delete(key) }
        const snapshot = project, shotRequest = request
        void (async () => {
          const staging = directory(id) + '.building'
          let completed: CinemaJob
          try {
            await mkdir(staging, { recursive: true })
            if (snapshot) {
              await render(snapshot, snapshot.shots.map((s) => path.join(directory(s.image!.id), 'image.png')), staging, (message) => { job.message = message })
              job.files = [{ label: 'Download film', url: `/out/builds/cinema-${id}/film.mp4` }, { label: 'Project file', url: `/out/builds/cinema-${id}/project.cinema.json` }]
            } else job.asset = await saveImage(await engine.generate(shotRequest!, staging), id, staging, 'local-model', shotRequest!.prompt)
            await rename(staging, directory(id)); completed = { ...job, state: 'ready', message: snapshot ? 'Your film is ready.' : 'Your image is ready.' }
          } catch (e) { completed = { ...job, state: 'error', error: (e as Error).message, message: 'Could not finish this job.' }; delete completed.files; delete completed.asset }
          await rm(staging, { recursive: true, force: true }).catch(() => {})
          await persist(id, { hash, job: completed }).catch(() => {})
          // A terminal response means cleanup is finished and the next job can be admitted.
          record.job = completed; busy = false
        })()
        return { status: 202, body: { id } }
      } catch (e) { busy = false; throw e }
    },
  }
}
