import { drawScene, drawMotion, sceneAlpha, imageSources, IMAGES, type MotionPath } from '../../core/draw.js'
import { timeline, locate } from '../../core/timeline.js'
import { FONT_FILES } from '../../core/fonts.js'
import type { StudioMeta, PreviewResult, StudioJob } from './types.js'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const src = $<HTMLTextAreaElement>('src'), canvas = $<HTMLCanvasElement>('canvas')
const ctx = canvas.getContext('2d')! as unknown as Parameters<typeof drawScene>[0]
const play = $<HTMLButtonElement>('play'), scrub = $<HTMLInputElement>('scrub')
const DRAFT_KEY = 'explain.studio.draft.v1', BACKUP_KEY = 'explain.studio.backup.v1', JOB_KEY = 'explain.studio.job.v1'
const HEADERS = ['theme', 'aspect', 'lang', 'voice', 'font', 'param', 'background', 'icons', 'transitions', 'style', 'camera', 'look', 'focus', 'music', 'sfx', 'voices', 'composition', 'accent']
const STARTER = `# A little clarity goes a long way.
# Make this story your own.

accent: lime
background: dots

title: Make your next big idea click.
  sub: A little clarity goes a long way.
  say: Every great explanation starts with one simple idea.
  dur: 6

flow: An idea -> A story -> A spark
  title: Give your idea a little direction
  say: Find the idea. Shape the story. Spark an understanding.
  dur: 6

steps: Make it memorable
  - Keep it simple | One idea at a time
  - Make it visual | Show what you mean
  - Give it a voice | A story worth hearing
  say: Keep it simple. Make it visual. Give it a voice.
  dur: 7

beat: Now, it's your story.
  say: A few words can change how someone sees the world. What will yours explain?
  dur: 5
`
interface Draft { source: string; name: string }
let name = 'a-little-clarity', meta: StudioMeta | undefined, result: PreviewResult | undefined
let version = 0, requested = false, previewRunning = false, selected = 0
let time = 0, playing = false, settled = true, frame = 0, lastTick = 0
let debounce: ReturnType<typeof setTimeout>, saveTimer: ReturnType<typeof setTimeout>, toastTimer: ReturnType<typeof setTimeout>
let activeJob: string | undefined, polling = false, generated = ''
class ApiError extends Error { constructor(message: string, public status: number) { super(message) } }
const esc = (text: string) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const fmt = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
const slug = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 70) || 'untitled-story'
const human = (text: string) => text.replace(/\.explain$/, '').split('/').at(-1)!.replace(/-/g, ' ').replace(/^./, (s) => s.toUpperCase())
function toast(message: string) { clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false; toastTimer = setTimeout(() => { $('toast').hidden = true }, 4000) }
function storage(key: string, value?: string): string | null {
  try { if (value !== undefined) { localStorage.setItem(key, value); return value } return localStorage.getItem(key) }
  catch { $('saved').textContent = 'Download to save'; return null }
}
function readDraft(key: string): Draft | undefined {
  try { const value = JSON.parse(storage(key) ?? 'null'); return typeof value?.source === 'string' && typeof value?.name === 'string' ? value : undefined } catch { return undefined }
}
function save() {
  clearTimeout(saveTimer)
  const saved = storage(DRAFT_KEY, JSON.stringify({ source: src.value, name }))
  $('saved').textContent = saved ? 'Saved locally' : 'Download to save'
}
function backup() { storage(BACKUP_KEY, JSON.stringify({ source: src.value, name })) }
function updateName() { $('file-name').textContent = `${name}.explain`; $('project-name').textContent = human(name); document.title = `${human(name)} — explain Studio` }
function setSource(text: string, nextName = name, preserve = true) {
  if (preserve) backup()
  src.value = text; name = nextName; src.setSelectionRange(0, 0); src.scrollTop = 0; src.scrollLeft = 0
  updateName(); edited(true); save()
}
function highlight() {
  $('highlight').innerHTML = src.value.split('\n').map((line) => {
    if (/^\s*#/.test(line)) return `<span class="token-comment">${esc(line)}</span>`
    const match = /^(\s*)([a-z]+:)(.*)$/.exec(line)
    if (match) return esc(match[1]) + `<span class="${match[2] === 'say:' ? 'token-say' : 'token-key'}">${esc(match[2])}</span>` + esc(match[3])
    return esc(line).replace(/^(\s*)-/, '$1<span class="token-item">-</span>')
  }).join('\n') + '\n'
  $('line-numbers').textContent = src.value.split('\n').map((_, i) => i + 1).join('\n') + '\n'
  syncScroll(); cursor()
}
function syncScroll() { $('highlight').scrollTop = src.scrollTop; $('highlight').scrollLeft = src.scrollLeft; $('line-numbers').scrollTop = src.scrollTop }
function cursor() { const before = src.value.slice(0, src.selectionStart).split('\n'); $('cursor').textContent = `Ln ${before.length}, Col ${before.at(-1)!.length + 1}` }
function headerValue(key: string) {
  const beforeScenes = src.value.split('\n').slice(0, firstSceneLine())
  return beforeScenes.find((line) => line.startsWith(`${key}:`))?.slice(key.length + 1).trim().replace(/\s+#.*$/, '') ?? ''
}
function firstSceneLine() {
  const lines = src.value.split('\n'), i = lines.findIndex((line) => /^[a-z]+:/.test(line) && !HEADERS.includes(line.split(':')[0]))
  return i < 0 ? lines.length : i
}
function readHeaders() {
  document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-header]').forEach((el) => {
    const value = headerValue(el.dataset.header!)
    if (el instanceof HTMLSelectElement) {
      el.querySelectorAll('[data-custom]').forEach((o) => o.remove())
      if (value && ![...el.options].some((o) => o.value === value)) { const o = new Option(value, value); o.dataset.custom = 'true'; el.add(o) }
    }
    el.value = value
  })
  document.querySelectorAll<HTMLButtonElement>('.swatch').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.color === (headerValue('accent') || 'amber'))))
}
function setHeader(key: string, value: string) {
  const lines = src.value.split('\n'), first = firstSceneLine(), i = lines.findIndex((line, index) => index < first && line.startsWith(`${key}:`))
  if (!value) { if (i >= 0) lines.splice(i, 1) }
  else if (i >= 0) lines[i] = `${key}: ${value}`
  else lines.splice(first, 0, `${key}: ${value}`)
  src.value = lines.join('\n'); edited()
}
function edited(immediate = false) {
  version++; highlight(); readHeaders(); setPlaying(false)
  $('saved').textContent = 'Saving…'; clearTimeout(saveTimer); saveTimer = setTimeout(save, 300)
  $('verified').textContent = 'Updating…'
  clearTimeout(debounce); debounce = setTimeout(() => { requested = true; void preview() }, immediate ? 0 : 450)
}
async function api<T>(url: string, body?: unknown, timeout = 30_000): Promise<T> {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeout)
  try {
    const response = await fetch(url, { method: body === undefined ? 'GET' : 'POST', headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal })
    const data = await response.json() as T & { error?: string; done?: boolean }
    if (!response.ok || (data.error && typeof data.done !== 'boolean')) throw new ApiError(data.error ?? `Studio returned ${response.status}.`, response.status)
    return data
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw new Error('This request took too long. Try again, or check the Studio terminal.')
    if (error instanceof TypeError) throw new Error('Studio is disconnected. Check that the local server is running, then retry.')
    throw error
  } finally { clearTimeout(timer) }
}
function diagnostic(message: string, warning = false) {
  $('diagnostics').hidden = !message
  $('diagnostics').classList.toggle('warning', warning)
  $('diagnostic-title').textContent = warning ? 'A note about this preview' : 'Your script needs a small fix'
  $('diagnostic-message').textContent = message
}
async function loadImages(data: PreviewResult) {
  await Promise.all(imageSources(data.layout).map((source) => new Promise<void>((resolve) => {
    const image = new Image(), timer = setTimeout(resolve, 10_000)
    image.onload = () => { clearTimeout(timer); IMAGES.set(source, image); resolve() }
    image.onerror = () => { clearTimeout(timer); resolve() }
    image.src = data.assets[source] ?? source
  })))
}
async function preview() {
  if (previewRunning) return
  previewRunning = true
  try {
    while (requested) {
      requested = false
      const text = src.value, revision = version
      $('status').textContent = 'Shaping your story…'
      try {
        const next = await api<PreviewResult>('/api/preview', { source: text })
        if (revision !== version) { requested = true; continue }
        await loadImages(next)
        if (revision !== version) { requested = true; continue }
        result = next; selected = Math.min(selected, Math.max(0, next.scenes.length - 1)); time = timeline(next.layout)[selected]?.start ?? 0; settled = true
        $('stage-loading').hidden = true
        play.disabled = !next.scenes.length; scrub.disabled = !next.scenes.length; scrub.max = String(next.total)
        const size = next.layout[0]?.size ?? { w: 1920, h: 1080 }
        canvas.width = size.w; canvas.height = size.h
        $('format-badge').textContent = headerValue('aspect') || '16:9'
        $('verified').replaceChildren(Object.assign(document.createElement('span')), document.createTextNode('Layout verified'))
        $('scene-count').textContent = String(next.scenes.length); $('timeline-count').textContent = `${next.scenes.length} scene${next.scenes.length === 1 ? '' : 's'}`
        $('status').replaceChildren(Object.assign(document.createElement('span'), { className: 'status-dot' }), document.createTextNode(`${next.frames.toLocaleString()} frames checked · 0 overlaps`))
        diagnostic(next.warnings.map((w) => `Scene ${w.scene}: ${w.message}`).join('\n'), true)
        renderScenes(); fit(); render()
      } catch (error) {
        if (revision !== version) { requested = true; continue }
        diagnostic((error as Error).message + (result ? '\n\nThe canvas still shows your last valid draft.' : ''))
        $('verified').textContent = result ? 'Preview out of date' : 'Preview unavailable'
        $('status').textContent = 'Update the script or retry the preview'
        $('stage-loading').hidden = true
      }
    }
  } finally { previewRunning = false }
}
function renderScenes() {
  if (!result) return
  $('scenes').replaceChildren()
  result.scenes.forEach((scene, i) => {
    const button = document.createElement('button'); button.className = 'scene-card'; button.setAttribute('aria-label', `Scene ${i + 1}: ${scene.title}`); button.setAttribute('aria-pressed', String(i === selected))
    button.innerHTML = `<span class="scene-thumb"><img alt="" src="${result!.slides[i]}"><span class="scene-number">${String(i + 1).padStart(2, '0')}</span><span class="scene-duration">${scene.dur.toFixed(1)}s</span></span><span class="scene-card-label"><span>${esc(scene.title)}</span><span class="kind">${esc(scene.kind)}</span></span>`
    button.onclick = () => selectScene(i)
    button.ondblclick = () => { selectScene(i); showPanel('script'); const pos = src.value.split('\n').slice(0, scene.line - 1).reduce((n, line) => n + line.length + 1, 0); src.focus(); src.setSelectionRange(pos, pos); src.scrollTop = Math.max(0, (scene.line - 3) * parseFloat(getComputedStyle(src).lineHeight)); cursor() }
    $('scenes').append(button)
  })
}
function fit() {
  const area = document.querySelector<HTMLElement>('.stage-area')!, stage = $('stage')
  const ratio = canvas.width / canvas.height, width = Math.min(area.clientWidth, Math.max(140, area.clientHeight - 30) * ratio)
  if (!document.fullscreenElement) { stage.style.width = `${width}px`; stage.style.height = `${width / ratio}px` }
}
function render() {
  if (!result?.layout.length) return
  const found = locate(result.layout, time), s = found.entry.scene
  if (settled) drawScene(ctx, result.layout[selected], result.layout[selected].dur, 1)
  else if (found.kind === 'transition') drawMotion(ctx, { ...(s.transition!.plan as MotionPath), paint: { theme: s.theme, background: s.background, palette: s.palette } }, found.t)
  else drawScene(ctx, s, found.t, sceneAlpha(found.t, s.dur, found.entry.fadeIn, found.entry.fadeOut))
  if (!settled) selected = found.entry.index
  $('clock').innerHTML = `${fmt(time)} <span>/ ${fmt(result.total)}</span>`; scrub.value = String(time)
  const scene = result.scenes[selected]
  $('selected-label').textContent = `${String(selected + 1).padStart(2, '0')}  /  ${scene.kind.toUpperCase()} · ${scene.title}`
  const cards = $('scenes').children
  for (let i = 0; i < cards.length; i++) cards[i].setAttribute('aria-pressed', String(i === selected))
}
function tick(now: number) {
  if (!playing || !result) return
  time = Math.min(result.total, time + Math.min((now - lastTick) / 1000, .1)); lastTick = now
  if (time >= result.total) { selected = result.scenes.length - 1; settled = true; setPlaying(false) }
  render()
  if (playing) frame = requestAnimationFrame(tick)
}
function setPlaying(value: boolean) {
  playing = value && !!result?.scenes.length
  cancelAnimationFrame(frame)
  play.setAttribute('aria-label', playing ? 'Pause preview' : 'Play preview')
  play.innerHTML = `<svg><use href="#i-${playing ? 'pause' : 'play'}"/></svg>`
  if (playing) { if (time >= result!.total) time = 0; settled = false; lastTick = performance.now(); frame = requestAnimationFrame(tick) }
}
function selectScene(index: number) {
  if (!result?.scenes.length) return
  setPlaying(false); selected = Math.max(0, Math.min(result.scenes.length - 1, index)); time = timeline(result.layout)[selected].start; settled = true; render()
  $('scenes').children[selected]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
function seek(value: number) { if (!result) return; time = Math.max(0, Math.min(result.total, value)); settled = false; render() }
function showPanel(panel: 'script' | 'design') {
  for (const value of ['script', 'design']) {
    $(value + '-panel').hidden = panel !== value
    $('tab-' + value).classList.toggle('selected', panel === value); $('tab-' + value).setAttribute('aria-selected', String(panel === value)); $('tab-' + value).tabIndex = panel === value ? 0 : -1
    $('nav-' + value).classList.toggle('active', panel === value); $('nav-' + value).setAttribute('aria-pressed', String(panel === value))
  }
}
function openDialog(id: string) { setPlaying(false); $<HTMLDialogElement>(id).showModal() }
function download() {
  save()
  const url = URL.createObjectURL(new Blob([src.value], { type: 'text/plain;charset=utf-8' })), a = document.createElement('a')
  a.href = url; a.download = `${name}.explain`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  toast('Your script is ready to take with you.')
}
function templateList() {
  const query = $<HTMLInputElement>('template-search').value.toLowerCase(), files = meta?.examples.filter((f) => human(f).toLowerCase().includes(query)) ?? []
  $('template-list').replaceChildren()
  for (const file of files) {
    const button = document.createElement('button'); button.className = 'template-card'
    button.innerHTML = `<small>${file.includes('showcase') ? 'SHOWCASE' : file.includes('aspect') ? 'PORTRAIT' : 'EXPLAINER'}</small><strong>${esc(human(file))}</strong>`
    button.onclick = async () => {
      const revision = version; button.disabled = true; $('template-status').textContent = 'Opening template…'
      try {
        const response = await api<{ text: string }>('/api/example?name=' + encodeURIComponent(file))
        if (revision !== version) { $('template-status').textContent = 'Your story changed while this loaded. Select the template again to use it.'; return }
        setSource(response.text, slug(human(file))); $<HTMLDialogElement>('templates-dialog').close(); toast('Template opened. Your previous draft is recoverable in Guide.')
      } catch (error) { $('template-status').textContent = (error as Error).message }
      finally { button.disabled = false }
    }
    $('template-list').append(button)
  }
  if (!files.length) $('template-list').textContent = meta?.examples.length ? 'No templates match that search.' : 'No example files installed. Start with the built-in draft or import a script.'
}
async function pollJob(id: string) {
  if (polling) return
  polling = true; $('resume-poll').hidden = true
  try {
    while (activeJob === id) {
      const job = await api<StudioJob>('/api/job/' + encodeURIComponent(id))
      $('build-log').textContent = job.lines.join('\n'); $('build-log').scrollTop = $('build-log').scrollHeight
      if (job.done) {
        activeJob = undefined; storage(JOB_KEY, ''); $<HTMLButtonElement>('build').disabled = false; $('build-spinner').hidden = true; $('export').classList.remove('exporting')
        $('build-state').textContent = job.ok ? 'Your story is ready.' : 'Export needs attention'
        if (!job.ok) { $('build-log').textContent += '\n' + (job.error ?? 'Check the Studio terminal and try again.'); break }
        $('build-result').hidden = false; $('download-links').replaceChildren()
        const labels: Record<string, string> = { 'video.mp4': 'Video · MP4', 'index.html': 'Web player ↗', 'report.html': 'Layout report ↗', 'slides.pdf': 'Slides · PDF', 'slides.pptx': 'PowerPoint', 'slides.md': 'Markdown', 'captions.srt': 'Captions · SRT', 'captions.vtt': 'Captions · VTT', 'source.explain': 'Source script' }
        for (const file of job.files ?? []) {
          const link = document.createElement('a'); link.href = `${job.out}/${file}`; link.textContent = labels[file] ?? file
          if (file.endsWith('.html')) { link.target = '_blank'; link.rel = 'noopener' } else link.download = file
          $('download-links').append(link)
        }
        const video = $<HTMLVideoElement>('video'); video.hidden = !job.files?.includes('video.mp4'); if (!video.hidden) video.src = `${job.out}/video.mp4`
        toast('Export complete. Your files are ready.'); break
      }
      $('build-state').textContent = 'Creating your export…'
      await new Promise((resolve) => setTimeout(resolve, 800))
    }
  } catch (error) {
    $('build-log').textContent += '\n' + (error as Error).message
    if (error instanceof ApiError && error.status === 404) {
      activeJob = undefined; storage(JOB_KEY, ''); $<HTMLButtonElement>('build').disabled = false; $('build-spinner').hidden = true; $('build-state').textContent = 'Start a new export'; $('resume-poll').hidden = true
    } else { $('build-state').textContent = 'Connection interrupted'; $('resume-poll').hidden = false }
  }
  finally { polling = false }
}

src.addEventListener('input', () => edited()); src.addEventListener('scroll', syncScroll); src.addEventListener('click', cursor); src.addEventListener('keyup', cursor)
src.addEventListener('keydown', (event) => {
  if (event.key === 'Tab') { event.preventDefault(); src.setRangeText('  ', src.selectionStart, src.selectionEnd, 'end'); edited() }
})
for (const panel of ['script', 'design'] as const) {
  $('nav-' + panel).onclick = () => { showPanel(panel); if (innerWidth <= 740) document.querySelector('.editor-panel')!.scrollIntoView({ block: 'start' }) }
  $('tab-' + panel).onclick = () => showPanel(panel)
  $('tab-' + panel).onkeydown = (event) => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) { event.preventDefault(); const next = event.key === 'Home' ? 'script' : event.key === 'End' ? 'design' : panel === 'script' ? 'design' : 'script'; showPanel(next); $('tab-' + next).focus() } }
}
document.querySelectorAll<HTMLSelectElement>('select[data-header]').forEach((el) => { el.onchange = () => setHeader(el.dataset.header!, el.value) })
play.onclick = () => setPlaying(!playing); $('previous').onclick = () => selectScene(selected - 1); $('next').onclick = () => selectScene(selected + 1)
scrub.oninput = () => { setPlaying(false); seek(Number(scrub.value)) }
$('fullscreen').onclick = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await $('stage').requestFullscreen() } catch { toast('Fullscreen is unavailable in this browser.') } }
$('retry').onclick = () => { requested = true; void preview() }
new ResizeObserver(fit).observe(document.querySelector('.stage-area')!); document.addEventListener('fullscreenchange', fit)
$('download').onclick = download; $('import').onclick = () => $<HTMLInputElement>('file-input').click()
$<HTMLInputElement>('file-input').onchange = async (event) => {
  const input = event.target as HTMLInputElement, file = input.files?.[0]
  if (!file) return
  try { if (file.size > 2_000_000) throw new Error('This file is too large. Choose a script under 2 MB.'); const revision = version, text = await file.text(); if (revision !== version) throw new Error('Your draft changed while the file loaded. Import it again to continue.'); setSource(text, slug(file.name.replace(/\.explain$/, ''))); toast('Script imported. Your previous draft is recoverable in Guide.') } catch (error) { toast((error as Error).message) }
  input.value = ''
}
$('new-scene').onclick = () => { showPanel('script'); src.value = src.value.trimEnd() + '\n\ntitle: Your next idea\n  sub: Give it a little context\n  say: Tell the story in your own words.\n'; edited(); src.focus(); src.setSelectionRange(src.value.length, src.value.length); src.scrollTop = src.scrollHeight }
for (const id of ['nav-gen', 'open-gen']) $(id).onclick = () => openDialog('generate-dialog')
for (const id of ['help', 'syntax-help']) $(id).onclick = () => openDialog('help-dialog')
$('templates').onclick = () => { $('template-status').textContent = ''; templateList(); openDialog('templates-dialog') }
$('template-search').oninput = templateList
$('restore').onclick = () => { const previous = readDraft(BACKUP_KEY); if (!previous) return toast('No previous draft yet. Opening a template, importing, or using an AI draft creates one.'); setSource(previous.source, previous.name); $<HTMLDialogElement>('help-dialog').close(); toast('Previous draft restored.') }
document.querySelectorAll<HTMLButtonElement>('[data-close]').forEach((button) => { button.onclick = () => button.closest('dialog')!.close() })
document.querySelectorAll<HTMLDialogElement>('dialog').forEach((dialog) => { dialog.addEventListener('click', (event) => { if (event.target === dialog) { const r = dialog.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close() } }); dialog.addEventListener('close', () => { if (dialog.id === 'export-dialog') $<HTMLVideoElement>('video').pause() }) })
$<HTMLFormElement>('generate-form').onsubmit = async (event) => {
  event.preventDefault(); const button = $<HTMLButtonElement>('generate-submit'); button.disabled = true; $('generation-status').textContent = 'Finding the story, then checking every scene…'; $('generated-result').hidden = true
  try { const response = await api<{ source: string }>('/api/gen', { topic: $<HTMLInputElement>('topic').value.trim(), lang: $<HTMLSelectElement>('lang').value, seconds: Number($<HTMLSelectElement>('seconds').value), tone: $<HTMLInputElement>('tone').value }, 300_000); generated = response.source; $('generated-source').textContent = generated; $('generation-status').textContent = ''; $('generated-result').hidden = false }
  catch (error) { $('generation-status').textContent = (error as Error).message }
  finally { button.disabled = !meta?.hasKey }
}
$('use-generated').onclick = () => { const values = [...document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-header]')].map((el) => [el.dataset.header!, el.value]); setSource(generated, slug($<HTMLInputElement>('topic').value)); for (const [key, value] of values) if (value) setHeader(key, value); $<HTMLDialogElement>('generate-dialog').close(); save() }
$('export').onclick = () => { save(); openDialog('export-dialog') }
$('export-kind').onchange = () => { $<HTMLSelectElement>('quality').disabled = $<HTMLSelectElement>('export-kind').value === 'slides' }
$<HTMLFormElement>('export-form').onsubmit = async (event) => {
  event.preventDefault(); if (activeJob) return
  const button = $<HTMLButtonElement>('build'); button.disabled = true; $('build-progress').hidden = false; $('build-result').hidden = true; $('build-spinner').hidden = false; $('build-state').textContent = 'Preparing your export…'; $('build-log').textContent = ''; $('resume-poll').hidden = true
  const video = $<HTMLVideoElement>('video'); video.pause(); video.removeAttribute('src'); video.load()
  try {
    const response = await api<{ id: string }>('/api/build', { source: src.value, preview: $<HTMLSelectElement>('quality').value === 'preview', audio: $<HTMLSelectElement>('audio').value === 'yes', video: $<HTMLSelectElement>('export-kind').value === 'video' })
    activeJob = response.id; storage(JOB_KEY, response.id); $('export').classList.add('exporting'); void pollJob(response.id)
  } catch (error) { $('build-state').textContent = 'Could not start export'; $('build-log').textContent = (error as Error).message; $('build-spinner').hidden = true; button.disabled = false }
}
$('resume-poll').onclick = () => { if (activeJob) void pollJob(activeJob) }
document.addEventListener('keydown', (event) => {
  const command = event.metaKey || event.ctrlKey
  if (command && event.key.toLowerCase() === 's') { event.preventDefault(); download(); return }
  if (command && event.key === 'Enter') { event.preventDefault(); requested = true; void preview(); return }
  if (document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test((event.target as HTMLElement).tagName)) return
  if (event.code === 'Space') { event.preventDefault(); setPlaying(!playing) }
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); seek(time + (event.key === 'ArrowLeft' ? -1 : 1)) }
})
addEventListener('pagehide', save)
document.addEventListener('visibilitychange', () => { if (document.hidden) { save(); setPlaying(false) } })
async function init() {
  const draft = readDraft(DRAFT_KEY); src.value = draft?.source ?? STARTER; name = draft?.name ?? name
  src.setSelectionRange(0, 0)
  updateName(); highlight(); readHeaders()
  const fontReady = Promise.all(FONT_FILES.map((font) => document.fonts.load(`${font.style} ${font.weight} 16px "${font.family}"`))).catch(() => {})
  try {
    meta = await api<StudioMeta>('/api/meta')
    for (const style of meta.styles) $<HTMLSelectElement>('style').add(new Option(human(style), style))
    for (const accent of meta.accents) {
      const button = document.createElement('button'); button.className = 'swatch'; button.dataset.color = accent.name; button.style.setProperty('--swatch', accent.color); button.title = human(accent.name); button.setAttribute('aria-label', `${human(accent.name)} accent`); button.onclick = () => setHeader('accent', accent.name); $('swatches').append(button)
    }
    $<HTMLButtonElement>('generate-submit').disabled = !meta.hasKey
    $('key-note').textContent = meta.hasKey ? 'Your topic is sent to your configured model provider. You can review the draft before using it.' : 'To generate a draft, add OPENROUTER_API_KEY or GEMINI_API_KEY to .env and restart Studio. Editing, templates, and previews work without a key.'
    readHeaders()
  } catch (error) { toast((error as Error).message); $<HTMLButtonElement>('generate-submit').disabled = true }
  await fontReady
  requested = true; void preview()
  const storedJob = storage(JOB_KEY)
  if (storedJob) { activeJob = storedJob; $('build-progress').hidden = false; $<HTMLButtonElement>('build').disabled = true; void pollJob(storedJob) }
}
void init()
