// Browser entry: bundled by esbuild and inlined into index.html by web.ts. No Node imports anywhere below.
import type { ResolvedScene } from '../core/types.js'
import { W, H, THEMES } from '../core/types.js'
import { drawScene, drawMotion, sceneAlpha, FADE, IMAGES, imageSources, type MotionPath } from '../core/draw.js'
import { timeline, totalDuration } from '../core/timeline.js'
import { canvasMeasurer } from '../core/measure.js'
import { parseDocument } from '../core/dsl.js'
import { layoutAll, LayoutError } from '../core/layout.js'
import { checkAll } from '../core/verify.js'
import { cues as makeCues, type Cue } from '../tts/cues.js'
import { langMeasurer, localizeFonts } from '../tts/lang.js'
import { applyParams, type ParamDef } from './params.js'

type PScene = ResolvedScene & { audioSrc?: string }
declare const SCENES: PScene[]
declare const SOURCE: string | null
declare const PARAMS: ParamDef[]

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const canvas = $<HTMLCanvasElement>('c'), ctx2d = canvas.getContext('2d')!
const ctx = ctx2d as unknown as Parameters<typeof drawScene>[0]
const bar = $<HTMLInputElement>('bar'), btn = $<HTMLButtonElement>('play'), clock = $('clock'), list = $('scenes')
const cap = $('cap'), capText = cap.querySelector('span')!, ccBtn = $<HTMLButtonElement>('cc'), help = $('help'), params = $('params')

// ---------- document state (replaceable by explorable mode) ----------
let scenes: PScene[] = SCENES
let total = 0, starts: number[] = [], cueList: Cue[] = [], audios: (HTMLAudioElement | null)[] = []
const size = () => scenes[0]?.size ?? { w: W, h: H }
let T = 0, playing = false, last = 0, cur = -1, captions = false

function load(next: PScene[]) {
  scenes = next
  starts = []; total = 0
  starts = timeline(scenes).map((e) => e.start); total = totalDuration(scenes)
  cueList = makeCues(scenes)
  audios.forEach((a) => a?.pause())
  audios = scenes.map((s) => (s.audioSrc ? Object.assign(new Audio(s.audioSrc), { preload: 'auto' }) : null))
  const { w, h } = size()
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
  document.body.style.background = THEMES[scenes[0]?.theme ?? 'dark'].bg
  bar.max = String(total); bar.step = '0.01'
  T = Math.min(T, total); cur = -1
  buildThumbs(); fit(); render()
}

// ---------- rendering ----------
const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
const sceneAt = (t: number) => { let i = 0; while (i < scenes.length - 1 && t >= starts[i + 1]) i++; return i }

function render() {
  const i = sceneAt(T), s = scenes[i], t = T - starts[i]
  const tl = timeline(scenes), e = tl[i]
  if (e.transition && T >= e.transition.start) drawMotion(ctx, { ...(s.transition!.plan as MotionPath), paint: { theme: s.theme, background: s.background, palette: s.palette } }, T - e.transition.start)
  else drawScene(ctx, s, Math.min(t, s.dur), sceneAlpha(Math.min(t, s.dur), s.dur, e.fadeIn, e.fadeOut))
  bar.value = String(T); clock.textContent = `${fmt(T)} / ${fmt(total)}`
  if (i !== cur) { cur = i; for (const el of list.children) el.classList.toggle('on', Number((el as HTMLElement).dataset.i) === i) }
  if (captions) {
    const c = cueList.find((c) => T >= c.start && T < c.end)
    cap.hidden = !c; if (c) capText.textContent = c.text
  }
}
function syncAudio() {
  const i = sceneAt(T), t = T - starts[i] - FADE
  audios.forEach((a, j) => { if (a && j !== i && !a.paused) a.pause() })
  const a = audios[i]
  if (!a) return
  if (!playing || t < 0 || t > a.duration) { if (!a.paused) a.pause(); return }
  if (Math.abs(a.currentTime - t) > 0.25) a.currentTime = t
  if (a.paused) a.play().catch(() => {})
}
function tick(now: number) {
  if (playing) { T += (now - last) / 1000; if (T >= total) { T = total; setPlaying(false) } }
  last = now; render(); syncAudio(); requestAnimationFrame(tick)
}
function setPlaying(p: boolean) { playing = p; btn.textContent = p ? 'Pause' : 'Play'; btn.setAttribute('aria-label', p ? 'Pause' : 'Play'); if (p && T >= total) T = 0; syncAudio() }
function seek(t: number) { T = Math.max(0, Math.min(total, t)); render(); syncAudio() }
function setCaptions(on: boolean) { captions = on; ccBtn.setAttribute('aria-pressed', String(on)); cap.hidden = !on; render() }

/** Scene thumbnails: each scene's final state, drawn full size then downscaled. */
function buildThumbs() {
  list.innerHTML = ''
  const { w, h } = size()
  const off = document.createElement('canvas'); off.width = w; off.height = h
  const octx = off.getContext('2d')! as unknown as Parameters<typeof drawScene>[0]
  scenes.forEach((s, i) => {
    const li = document.createElement('li'); li.dataset.i = String(i); li.title = `${i + 1}. ${s.kind}`
    const th = document.createElement('canvas'); th.width = 256; th.height = Math.round((256 * h) / w)
    drawScene(octx, s, s.dur, 1)
    th.getContext('2d')!.drawImage(off, 0, 0, th.width, th.height)
    li.append(th, document.createTextNode(`${i + 1}. ${s.kind}`))
    li.onclick = () => seek(starts[i]); list.appendChild(li)
  })
}
const fit = () => {
  const { w, h } = size(), fs = !!document.fullscreenElement
  const pad = fs ? 0 : 32, below = fs ? 0 : Math.min(260, innerHeight * 0.35)
  const k = Math.min((innerWidth - pad) / w, (innerHeight - below) / h, 1.5)
  canvas.style.width = `${Math.floor(w * k)}px`; canvas.style.height = `${Math.floor(h * k)}px`
}

// ---------- explorable mode: sliders re-solve the layout in the page ----------
const values: Record<string, number> = Object.fromEntries(PARAMS.map((p) => [p.name, p.value]))
let lastSolve: { violations: number; error?: string } = { violations: 0 }

function resolve(): boolean {
  if (!SOURCE) return false
  const msg = params.querySelector<HTMLElement>('.msg')!
  try {
    const doc = parseDocument(applyParams(SOURCE, values))
    // Browser measurer over the very canvas that will draw the result: what is measured is what is drawn.
    const next = localizeFonts(layoutAll(doc.scenes, langMeasurer(canvasMeasurer(ctx2d)), doc.meta)) as PScene[]
    // Keep narration and stretched durations where the scene list still lines up.
    if (next.length === SCENES.length) next.forEach((s, i) => { const o = SCENES[i]; s.audioSrc = o.audioSrc; s.audio = o.audio; s.dur = Math.max(s.dur, o.dur) })
    const chk = checkAll(next, 30)
    lastSolve = { violations: chk.violations.length }
    msg.textContent = chk.violations.length ? `verifier: ${chk.violations.length} bad frames (compiler bug)` : ''
    load(next)
    return true
  } catch (e) {
    lastSolve = { violations: 0, error: (e as Error).message }
    msg.textContent = e instanceof LayoutError ? `does not fit: ${(e as Error).message}` : (e as Error).message
    return false
  }
}
function setParam(name: string, v: number) {
  const p = PARAMS.find((p) => p.name === name); if (!p) throw new Error(`no param ${name}`)
  values[name] = Math.min(p.max, Math.max(p.min, v))
  const inp = params.querySelector<HTMLInputElement>(`input[name="${name}"]`)
  if (inp) { inp.value = String(values[name]); (inp.nextElementSibling as HTMLOutputElement).value = String(values[name]) }
  return resolve()
}
if (SOURCE && PARAMS.length) {
  params.classList.add('on')
  for (const p of PARAMS) {
    const lab = document.createElement('label')
    lab.innerHTML = `<span>${p.name}</span><input type="range" name="${p.name}" min="${p.min}" max="${p.max}" step="${p.step}" value="${p.value}"><output>${p.value}</output>`
    lab.querySelector('input')!.oninput = (e) => setParam(p.name, parseFloat((e.target as HTMLInputElement).value))
    params.appendChild(lab)
  }
  const m = document.createElement('div'); m.className = 'msg'; params.appendChild(m)
}

// ---------- controls ----------
btn.onclick = () => setPlaying(!playing)
bar.oninput = () => seek(parseFloat(bar.value))
ccBtn.onclick = () => setCaptions(!captions)
const toggleFs = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())
$('fs').onclick = toggleFs
$('hb').onclick = () => help.classList.toggle('on')
help.onclick = (e) => { if (e.target === help) help.classList.remove('on') }
canvas.onclick = () => setPlaying(!playing)
document.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).tagName === 'INPUT' && e.code !== 'Space') return
  switch (e.key) {
    case ' ': e.preventDefault(); setPlaying(!playing); break
    case 'ArrowRight': seek(T + 5); break
    case 'ArrowLeft': seek(T - 5); break
    case ',': seek(starts[Math.max(0, sceneAt(T) - 1)]); break
    case '.': seek(starts[Math.min(scenes.length - 1, sceneAt(T) + 1)]); break
    case 'Home': seek(0); break
    case 'End': seek(total); break
    case 'c': setCaptions(!captions); break
    case 'f': toggleFs(); break
    case '?': help.classList.toggle('on'); break
    case 'Escape': help.classList.remove('on'); break
  }
})
addEventListener('resize', fit); document.addEventListener('fullscreenchange', fit)

load(SCENES)
;(window as any).explain = {
  seek, setPlaying, setParam, setCaptions,
  get time() { return T }, get playing() { return playing }, get scenes() { return scenes }, get params() { return { ...values } },
  get lastSolve() { return lastSolve }, get audios() { return audios },
}
for (const src of imageSources(scenes)) { const im = new Image(); im.onload = () => IMAGES.set(src, im); im.src = src }
requestAnimationFrame((n) => { last = n; tick(n) })
