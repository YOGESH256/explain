import { dimensions, drawFrame } from './frame.js'
import type { CinemaProject, CinemaShot, CinemaAspect, CinemaLook, CameraMotion, MediaAsset, CinemaMeta, CinemaJob } from './types.js'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const input = (id: string) => $<HTMLInputElement>(id)
const select = (id: string) => $<HTMLSelectElement>(id)
const textarea = (id: string) => $<HTMLTextAreaElement>(id)
const button = (id: string) => $<HTMLButtonElement>(id)
const canvas = $<HTMLCanvasElement>('frame'), ctx = canvas.getContext('2d')!
const storage = 'explain.cinema.v1', jobStorage = 'explain.cinema.job.v1'
let project: CinemaProject = fresh(), selected = 0, time = 0, playing = false, lastFrame = 0, currentJob = '', loading = 0, meta: CinemaMeta | undefined
let activeImage: HTMLImageElement | undefined, imageKey = '', imageToken = 0, toastTimer: ReturnType<typeof setTimeout>
function shot(title = 'Untitled shot'): CinemaShot { return { id: crypto.randomUUID(), title, prompt: '', duration: 6, motion: 'push' } }
function fresh(): CinemaProject { return { version: 1, title: 'Where stars begin', aspect: '2.39:1', look: 'natural', music: true, continuity: 'Warm amber nebula, deep blue space, soft starlight. Immense scale and a quiet, contemplative mood.', shots: [shot('The cosmic cliffs'), { ...shot('A closer look'), motion: 'pan-right' }, { ...shot('A universe unfolding'), motion: 'pull' }] } }
function status(message: string, state = '') { $('status').textContent = message; $('status').className = state }
function toast(message: string) { $('toast').textContent = message; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true }, 5000) }
function persist() { try { localStorage.setItem(storage, JSON.stringify(project)); $('saved').textContent = 'Saved locally' } catch { $('saved').textContent = 'Use Save to keep a copy' } }
const total = () => project.shots.reduce((n, s) => n + s.duration, 0)
const start = (index: number) => project.shots.slice(0, index).reduce((n, s) => n + s.duration, 0)
const clock = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`
async function api<T>(route: string, body?: unknown): Promise<T> {
  const response = await fetch('/api/cinema/' + route, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const result = await response.json(); if (!response.ok) throw new Error(result.error ?? 'Request failed.'); return result
}
function busy() {
  button('generate').disabled = !!currentJob || !!loading || !meta?.image
  button('export').disabled = !!currentJob || !!loading || project.shots.some((s) => !s.image)
  button('upload').disabled = !!loading; button('empty-upload').disabled = !!loading; button('demo').disabled = !!loading
  button('remove').disabled = project.shots.length <= 1
  button('add').disabled = project.shots.length >= 12
  button('move-left').disabled = selected === 0; button('move-right').disabled = selected === project.shots.length - 1
}
function syncEditor() {
  const s = project.shots[selected]
  input('shot-title').value = s.title; textarea('prompt').value = s.prompt; select('motion').value = s.motion; select('duration').value = String(s.duration)
  $('shot-number').textContent = `${String(selected + 1).padStart(2, '0')} / ${String(project.shots.length).padStart(2, '0')}`
  busy()
}
function timeline() {
  $('shots').replaceChildren()
  project.shots.forEach((s, i) => {
    const el = document.createElement('button'); el.className = 'shot'; el.setAttribute('aria-pressed', String(i === selected)); el.setAttribute('aria-label', `Select shot ${i + 1}: ${s.title}`)
    const picture = document.createElement('span'); picture.className = 'shot-image'
    if (s.image) { const img = document.createElement('img'); img.src = s.image.url; img.alt = ''; picture.append(img) }
    else { const empty = document.createElement('span'); empty.className = 'shot-placeholder'; empty.textContent = '＋'; picture.append(empty) }
    const index = document.createElement('span'); index.className = 'shot-index'; index.textContent = String(i + 1).padStart(2, '0')
    const duration = document.createElement('span'); duration.className = 'shot-duration'; duration.textContent = `${s.duration}s`
    picture.append(index, duration)
    const title = document.createElement('span'); title.className = 'shot-title'; title.textContent = s.title
    const note = document.createElement('span'); note.className = 'shot-note'; note.textContent = s.motion.replaceAll('-', ' ') + ' · ' + (s.image?.origin === 'local-model' ? 'local generation' : s.image ? 'image' : 'needs image')
    el.append(picture, title, note); el.onclick = () => choose(i); $('shots').append(el)
  })
  $('count').textContent = `${project.shots.length} shots · ${total()}s`; input('scrub').max = String(total())
  busy()
}
function choose(index: number) { selected = index; time = start(index); playing = false; syncEditor(); timeline(); preview() }
function fullSync() {
  input('title').value = project.title; select('look').value = project.look; textarea('continuity').value = project.continuity; input('music').checked = project.music
  document.querySelectorAll<HTMLButtonElement>('[data-aspect]').forEach((el) => el.setAttribute('aria-pressed', String(el.dataset.aspect === project.aspect)))
  const { w, h } = dimensions(project.aspect); canvas.width = w; canvas.height = h
  $('screen').style.aspectRatio = `${w}/${h}`; $('screen').style.width = project.aspect === '9:16' ? 'min(100%, 270px)' : '100%'
  $('screen-format').textContent = `${project.aspect} / 24 FPS`
  syncEditor(); timeline(); preview()
}
function preview() {
  const s = project.shots[selected], progress = Math.max(0, Math.min(1, (time - start(selected)) / s.duration)), { w, h } = dimensions(project.aspect)
  if (imageKey !== (s.image?.url ?? '')) {
    imageKey = s.image?.url ?? ''; activeImage = undefined; const token = ++imageToken
    if (imageKey) {
      const image = new Image()
      image.onload = () => { if (token === imageToken) { activeImage = image; preview() } }
      image.onerror = () => { if (token === imageToken) { status('This shot image is missing. Import it again to restore the preview.', 'error'); preview() } }
      image.src = imageKey
    }
  }
  if (activeImage) drawFrame(ctx, activeImage, activeImage.naturalWidth, activeImage.naturalHeight, w, h, s.motion, project.look, progress)
  else { ctx.fillStyle = '#0c100b'; ctx.fillRect(0, 0, w, h) }
  $('empty').hidden = !!s.image
  $('frame-caption').textContent = `${String(selected + 1).padStart(2, '0')} / ${s.title.toUpperCase()}`
  $('provenance').textContent = s.image?.origin === 'sample' ? 'Demo photograph · NASA / ESA / CSA / STScI' : s.image?.origin === 'local-model' ? 'Generated on this computer · camera animation' : s.image ? 'Your image · camera animation' : 'Add an image to this shot'
  $('clock').textContent = `${clock(time)} / ${clock(total())}`; input('scrub').value = String(time)
  button('play').textContent = playing ? 'Ⅱ' : '▶'; button('play').setAttribute('aria-label', playing ? 'Pause film preview' : 'Play film preview')
}
function tick(now: number) {
  if (playing) {
    time = Math.min(total(), time + Math.min((now - lastFrame) / 1000, .1))
    let next = 0, end = project.shots[0].duration
    while (time >= end && next < project.shots.length - 1) end += project.shots[++next].duration
    if (selected !== next) { selected = next; syncEditor(); timeline() }
    if (time === total()) playing = false
    preview()
  }
  lastFrame = now; requestAnimationFrame(tick)
}
function togglePlay() { if (time >= total()) { time = 0; selected = 0; syncEditor(); timeline() } playing = !playing; preview() }
button('play').onclick = togglePlay; button('previous').onclick = () => choose(Math.max(0, selected - 1)); button('next').onclick = () => choose(Math.min(project.shots.length - 1, selected + 1))
input('scrub').oninput = () => {
  time = Number(input('scrub').value); playing = false; let index = 0
  while (index < project.shots.length - 1 && time >= start(index + 1)) index++
  if (index !== selected) { selected = index; syncEditor(); timeline() } preview()
}
input('title').oninput = () => { project.title = input('title').value; persist() }
input('shot-title').oninput = () => { project.shots[selected].title = input('shot-title').value; persist(); timeline(); preview() }
textarea('prompt').oninput = () => { project.shots[selected].prompt = textarea('prompt').value; persist() }
textarea('continuity').oninput = () => { project.continuity = textarea('continuity').value; persist() }
select('motion').onchange = () => { project.shots[selected].motion = select('motion').value as CameraMotion; time = start(selected); persist(); timeline(); preview() }
select('duration').onchange = () => { project.shots[selected].duration = Number(select('duration').value) as 4 | 6 | 8; time = start(selected); persist(); timeline(); preview() }
select('look').onchange = () => { project.look = select('look').value as CinemaLook; persist(); preview() }
input('music').onchange = () => { project.music = input('music').checked; persist() }
document.querySelectorAll<HTMLButtonElement>('[data-aspect]').forEach((el) => { el.onclick = () => { project.aspect = el.dataset.aspect as CinemaAspect; persist(); fullSync() } })
button('add').onclick = () => { if (project.shots.length >= 12) return; project.shots.push(shot(`Shot ${project.shots.length + 1}`)); persist(); choose(project.shots.length - 1) }
button('remove').onclick = () => { if (project.shots.length <= 1) return; project.shots.splice(selected, 1); persist(); choose(Math.min(selected, project.shots.length - 1)) }
function move(delta: number) { const to = selected + delta; if (to < 0 || to >= project.shots.length) return; const [s] = project.shots.splice(selected, 1); project.shots.splice(to, 0, s); persist(); choose(to) }
button('move-left').onclick = () => move(-1); button('move-right').onclick = () => move(1)
button('fullscreen').onclick = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void $('screen').requestFullscreen().catch(() => toast('Fullscreen is unavailable in this browser.')) }
function download() { const url = URL.createObjectURL(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' })), a = document.createElement('a'); a.href = url; a.download = (project.title.trim().replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 70) || 'film') + '.cinema.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000) }
button('save').onclick = download
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); download() }
  if (e.code === 'Space' && !(e.target as HTMLElement).closest('input,textarea,select,button,summary,a')) { e.preventDefault(); togglePlay() }
})
for (const id of ['upload', 'empty-upload']) button(id).onclick = () => input('image-file').click()
input('image-file').onchange = async () => {
  const file = input('image-file').files?.[0], target = project.shots[selected].id; input('image-file').value = ''; if (!file) return
  loading++; busy(); status('Importing your image…', 'working')
  try {
    if (file.size > 25_000_000 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Choose a PNG, JPEG, or WebP image under 25 MB.')
    const image = await createImageBitmap(file)
    try {
      if (image.width * image.height > 32_000_000) throw new Error('Choose an image under 32 megapixels.')
      const scale = Math.min(1, 2048 / Math.max(image.width, image.height)), c = document.createElement('canvas'); c.width = Math.round(image.width * scale); c.height = Math.round(image.height * scale)
      c.getContext('2d')!.drawImage(image, 0, 0, c.width, c.height)
      const asset = await api<MediaAsset>('upload', { data: c.toDataURL('image/jpeg', .92) }), s = project.shots.find((s) => s.id === target)
      if (s) s.image = asset
      persist(); timeline(); preview(); status('Image imported. Press play to see your camera move.')
    } finally { image.close() }
  } catch (e) { status((e as Error).message, 'error') } finally { loading--; busy() }
}
function restore(raw: string): CinemaProject {
  const p = JSON.parse(raw) as CinemaProject
  if (p.version !== 1 || typeof p.title !== 'string' || p.title.length > 120 || !Array.isArray(p.shots) || !p.shots.length || p.shots.length > 12 || !['16:9', '9:16', '2.39:1'].includes(p.aspect) || !['natural', 'noir', 'dream', 'documentary'].includes(p.look) || typeof p.continuity !== 'string' || p.continuity.length > 2000 || typeof p.music !== 'boolean') throw new Error('Choose a valid .cinema.json project.')
  const ids = new Set<string>(), uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
  for (const s of p.shots) {
    if (!uuid.test(s.id) || ids.has(s.id) || typeof s.title !== 'string' || s.title.length > 120 || typeof s.prompt !== 'string' || s.prompt.length > 4000 || ![4, 6, 8].includes(s.duration) || !['push', 'pull', 'pan-left', 'pan-right', 'still'].includes(s.motion)) throw new Error('This project contains an invalid shot.')
    ids.add(s.id)
    if (s.image) {
      if (!uuid.test(s.image.id) || !['sample', 'upload', 'local-model'].includes(s.image.origin)) throw new Error('This project contains an invalid image.')
      // Projects refer only to this Studio's local asset store. Never load embedded remote URLs.
      s.image.url = `/out/builds/cinema-${s.image.id}/image.png`
    }
  }
  return p
}
button('open').onclick = () => input('project-file').click()
input('project-file').onchange = async () => {
  const file = input('project-file').files?.[0]; input('project-file').value = ''; if (!file) return
  try { if (file.size > 100_000) throw new Error('Project file is too large.'); project = restore(await file.text()); selected = 0; time = 0; playing = false; persist(); fullSync(); status('Project opened. Images must be available in this Studio folder.') } catch (e) { toast((e as Error).message) }
}
async function demo() {
  loading++; busy(); status('Loading the space demo…', 'working')
  try {
    const asset = await api<MediaAsset>('sample', {}); project = fresh()
    project.shots.forEach((s) => { s.image = asset; s.prompt = 'A vast mountain range of interstellar dust, lit by newborn stars. Deep blue space above glowing amber cliffs.' })
    selected = 0; time = 0; playing = false; persist(); fullSync(); status('Demo ready. Press play, or replace a frame with your own image.')
  } catch (e) { status((e as Error).message, 'error') } finally { loading--; busy() }
}
button('demo').onclick = () => { void demo() }
function showExport(job: CinemaJob) {
  $('downloads').replaceChildren()
  for (const file of job.files ?? []) { const link = document.createElement('a'); link.textContent = file.label + ' ↓'; link.href = file.url; link.download = ''; $('downloads').append(link) }
  const video = job.files?.find((f) => f.url.endsWith('.mp4')); if (video) $<HTMLVideoElement>('film').src = video.url
  $('result').hidden = false
}
async function poll(id: string, target?: string) {
  currentJob = id; busy()
  try {
    while (currentJob === id) {
      const job = await api<CinemaJob>('job/' + id); status(job.message, job.state === 'working' ? 'working' : job.state === 'error' ? 'error' : '')
      if (job.state !== 'working') {
        if (job.state === 'error') throw new Error(job.error ?? job.message)
        if (job.asset && target) { const s = project.shots.find((s) => s.id === target); if (s) { s.image = job.asset; persist(); timeline(); preview() } else toast('The image was generated, but its shot was removed.') }
        if (job.files) showExport(job)
        try { localStorage.removeItem(jobStorage) } catch {}
        currentJob = ''; busy(); return
      }
      await new Promise((resolve) => setTimeout(resolve, 1000))
    }
  } catch (e) {
    status((e as Error).message, 'error'); currentJob = ''; busy()
    // Keep the job identifier: reload can reconnect after a temporary transport failure.
  }
}
async function begin(kind: 'generate' | 'export') {
  if (currentJob) return
  const s = project.shots[selected], id = crypto.randomUUID(), target = kind === 'generate' ? s.id : undefined
  currentJob = id; busy(); status(kind === 'generate' ? 'Starting local generation…' : 'Starting your film…', 'working')
  try {
    const payload = kind === 'export' ? { id, project } : { id, prompt: s.prompt, aspect: project.aspect, look: project.look, continuity: project.continuity, seed: Number(input('seed').value) }
    // Persist before sending so a lost response cannot orphan the job.
    try { localStorage.setItem(jobStorage, JSON.stringify({ id, target })) } catch {}
    await api(kind, payload); await poll(id, target)
  } catch (e) { status((e as Error).message, 'error'); currentJob = ''; busy() }
}
button('generate').onclick = () => { void begin('generate') }; button('export').onclick = () => { void begin('export') }
async function boot() {
  let restored = false
  try { const raw = localStorage.getItem(storage); if (raw) { project = restore(raw); restored = true } } catch { toast('The saved draft could not be read. Use Open to restore a project copy.') }
  fullSync(); requestAnimationFrame(tick)
  try { meta = await api<CinemaMeta>('meta'); $('model-status').textContent = meta.message; busy() } catch (e) { $('model-status').textContent = (e as Error).message }
  if (!restored) await demo()
  try { const saved = localStorage.getItem(jobStorage); if (saved) { const job = JSON.parse(saved); if (typeof job.id === 'string') void poll(job.id, job.target) } } catch {}
}
void boot()
