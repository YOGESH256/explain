import type { CanvasRenderingContext2D } from 'skia-canvas'
import type { ResolvedScene, Elem, Camera, Box } from './types.js'
import { W, H, THEME, THEMES } from './types.js'
const LINE_HEIGHT = 1.25
const fontStr = (weight: string, size: number, family: string) => `${weight} ${size}px ${family}`

export const ENTER_DUR = 0.5
/** Decoded images by `src`, filled by the host before drawing (Node: skia loadImage; browser: HTMLImageElement). */
export const IMAGES = new Map<string, unknown>()
/** Every image source referenced by the scenes, for preloading. */
export function imageSources(scenes: ResolvedScene[]): string[] {
  return [...new Set(scenes.flatMap((s) => s.elems.filter((e): e is Extract<Elem, { type: 'image' }> => e.type === 'image').map((e) => e.src)))]
}
const fmtNumber = (v: number, decimals: number) => v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
export const FADE = 0.3
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
const easeOut = (p: number) => 1 - Math.pow(1 - p, 3)
const easeInOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2)

/** 0..1 entrance progress of an element at scene-time t. */
export function progress(e: Elem, t: number): number {
  if (e.enter < 0) return 1
  return easeOut(clamp01((t - e.enter) / (e.enterDur ?? ENTER_DUR)))
}
/** paint-time state: which item is being spoken about (set by drawScene) */
let FOCUSED: number | undefined
let THEME_ACCENT = THEME.accent
/** Entrance = scale about own centre from 0.9 to 1: the animated box is always INSIDE the final box. */
export function enterScale(p: number) { return 0.9 + 0.1 * p }

export function cameraAt(s: ResolvedScene, t: number): Camera {
  const base = baseCamera(s, t)
  if (!s.drift) return base
  // slow drift: multiply the scene camera's scale about the same centre (still one positive similarity per frame)
  const u = s.dur > 0 ? clamp01(t / s.dur) : 1
  return { ...base, scale: base.scale * (s.drift.from + (s.drift.to - s.drift.from) * u) }
}
function baseCamera(s: ResolvedScene, t: number): Camera {
  const { w, h } = s.size ?? { w: W, h: H }
  if (!s.camera) return { x: w / 2, y: h / 2, scale: 1 }
  const { from, to, t0, t1 } = s.camera
  const p = easeInOut(clamp01((t - t0) / (t1 - t0)))
  return { x: from.x + (to.x - from.x) * p, y: from.y + (to.y - from.y) * p, scale: from.scale + (to.scale - from.scale) * p }
}

/** Scene alpha with fade in/out at the edges. Scenes never overlap in time. */
export function sceneAlpha(t: number, dur: number, fadeIn = true, fadeOut = true) { return clamp01(Math.min(fadeIn ? t / FADE : 1, fadeOut ? (dur - t) / FADE : 1)) }

/** Screen-space rect of an element box after entrance scale and camera. */
export function toScreen(box: Box, p: number, cam: Camera, size = { w: W, h: H }): Box {
  const sc = enterScale(p), cx = box.x + box.w / 2, cy = box.y + box.h / 2
  const w = box.w * sc, h = box.h * sc
  const x = cx - w / 2, y = cy - h / 2
  return { x: (x - cam.x) * cam.scale + size.w / 2, y: (y - cam.y) * cam.scale + size.h / 2, w: w * cam.scale, h: h * cam.scale }
}

function roundRect(ctx: CanvasRenderingContext2D, b: Box, r: number) {
  r = Math.min(r, b.w / 2, b.h / 2)
  ctx.beginPath()
  ctx.moveTo(b.x + r, b.y); ctx.lineTo(b.x + b.w - r, b.y); ctx.arcTo(b.x + b.w, b.y, b.x + b.w, b.y + r, r)
  ctx.lineTo(b.x + b.w, b.y + b.h - r); ctx.arcTo(b.x + b.w, b.y + b.h, b.x + b.w - r, b.y + b.h, r)
  ctx.lineTo(b.x + r, b.y + b.h); ctx.arcTo(b.x, b.y + b.h, b.x, b.y + b.h - r, r)
  ctx.lineTo(b.x, b.y + r); ctx.arcTo(b.x, b.y, b.x + r, b.y, r); ctx.closePath()
}

function drawElem(ctx: CanvasRenderingContext2D, e: Elem, p: number, paintScale = 1) {
  switch (e.type) {
    case 'rect': {
      roundRect(ctx, e.box, e.radius); ctx.fillStyle = e.fill; ctx.fill()
      if (e.stroke) { ctx.strokeStyle = e.stroke; ctx.lineWidth = 3 * paintScale; ctx.stroke() }
      break
    }
    case 'text': {
      ctx.font = fontStr(e.weight, e.size, e.font); ctx.fillStyle = e.color
      ctx.textBaseline = 'top'; ctx.textAlign = e.align
      ;(ctx as any).letterSpacing = `${(e.tracking ?? 0) * e.size}px`
      const lh = e.size * (e.lineHeight ?? LINE_HEIGHT), x = e.align === 'center' ? e.box.x + e.box.w / 2 : e.box.x
      let budget = e.span ? Math.floor(p * e.lines.reduce((a, l) => a + l.length, 0)) : Infinity
      e.lines.forEach((ln, i) => {
        const shown = budget >= ln.length ? ln : ln.slice(0, Math.max(0, budget)); budget -= ln.length
        if (shown) ctx.fillText(shown + (e.span && budget < 0 && p < 1 ? '▌' : ''), x, e.box.y + i * lh + (lh - e.size) / 2)
      })
      ;(ctx as any).letterSpacing = '0px'
      break
    }
    case 'line': {
      ctx.strokeStyle = e.color; ctx.lineWidth = e.width; ctx.lineCap = 'round'
      ctx.beginPath(); ctx.moveTo(e.from.x, e.from.y); ctx.lineTo(e.from.x + (e.to.x - e.from.x) * p, e.from.y + (e.to.y - e.from.y) * p); ctx.stroke()
      break
    }
    case 'image': {
      const img = IMAGES.get(e.src) as any
      ctx.save(); if (e.radius) { roundRect(ctx, e.box, e.radius); ctx.clip() }
      if (img) ctx.drawImage(img, e.box.x, e.box.y, e.box.w, e.box.h)
      else { ctx.fillStyle = THEME.cardStroke; ctx.fillRect(e.box.x, e.box.y, e.box.w, e.box.h) }
      ctx.restore(); break
    }
    case 'number': {
      const v = e.from + (e.value - e.from) * p
      ctx.font = fontStr(e.weight, e.size, e.font); ctx.fillStyle = e.color; ctx.textBaseline = 'top'; ctx.textAlign = e.align ?? 'center'
      ;(ctx as any).letterSpacing = `${-0.02 * e.size}px`
      const lh = e.size * (e.lineHeight ?? LINE_HEIGHT)
      ctx.fillText(`${e.prefix}${fmtNumber(v, e.decimals)}${e.suffix}`, e.align === 'left' ? e.box.x : e.box.x + e.box.w / 2, e.box.y + (lh - e.size) / 2)
      ;(ctx as any).letterSpacing = '0px'
      break
    }
    case 'path': {
      // reveal along the polyline length
      const segs = e.points.slice(1).map((q, i) => ({ a: e.points[i], b: q, len: Math.hypot(q.x - e.points[i].x, q.y - e.points[i].y) }))
      const total = segs.reduce((a, s) => a + s.len, 0)
      let left = total * p
      ctx.strokeStyle = e.color; ctx.lineWidth = e.width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'
      ctx.beginPath(); ctx.moveTo(e.points[0].x, e.points[0].y)
      for (const sg of segs) {
        if (left <= 0) break
        const f = Math.min(1, left / sg.len); ctx.lineTo(sg.a.x + (sg.b.x - sg.a.x) * f, sg.a.y + (sg.b.y - sg.a.y) * f); left -= sg.len
      }
      ctx.stroke(); break
    }
    case 'arc': {
      ctx.fillStyle = e.fill; ctx.beginPath(); ctx.moveTo(e.cx, e.cy); ctx.arc(e.cx, e.cy, e.r, e.a0, e.a0 + (e.a1 - e.a0) * p); ctx.closePath(); ctx.fill()
      ctx.strokeStyle = THEME.bg; ctx.lineWidth = 3; ctx.stroke(); break
    }
    case 'arrow': {
      const tx = e.from.x + (e.to.x - e.from.x) * p, ty = e.from.y + (e.to.y - e.from.y) * p
      const ang = Math.atan2(e.to.y - e.from.y, e.to.x - e.from.x), hl = 16 * paintScale
      ctx.strokeStyle = e.color; ctx.fillStyle = e.color; ctx.lineWidth = 4 * paintScale; ctx.lineCap = 'round'
      ctx.beginPath(); ctx.moveTo(e.from.x, e.from.y); ctx.lineTo(tx - Math.cos(ang) * hl * 0.6, ty - Math.sin(ang) * hl * 0.6); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(tx, ty)
      ctx.lineTo(tx - hl * Math.cos(ang - 0.45), ty - hl * Math.sin(ang - 0.45))
      ctx.lineTo(tx - hl * Math.cos(ang + 0.45), ty - hl * Math.sin(ang + 0.45)); ctx.closePath(); ctx.fill()
      break
    }
  }
}

export function drawScene(ctx: CanvasRenderingContext2D, s: ResolvedScene, t: number, alpha: number) {
  const { w, h } = s.size ?? { w: W, h: H }
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1
  paintBackground(ctx, s, w, h)
  const cam = cameraAt(s, t)
  ctx.translate(w / 2, h / 2); ctx.scale(cam.scale, cam.scale); ctx.translate(-cam.x, -cam.y)
  // Speech sync: while one item is being talked about, the other items dim. Alpha only, geometry untouched.
  const focused = s.elems.find((e) => e.focus && t >= e.focus[0] && t < e.focus[1])?.item
  FOCUSED = focused; THEME_ACCENT = s.palette?.accent ?? THEME.accent
  for (const e of s.elems) {
    if (e.id === 'bg') continue // painted by paintBackground in screen space (covers any camera)
    const p = progress(e, t)
    if (p <= 0) continue
    ctx.save()
    const receded = focused !== undefined && e.item !== undefined && e.item !== focused
    if (s.focusStyle === 'blur') { if (receded) ctx.filter = 'blur(5px)'; ctx.globalAlpha = alpha * p * (receded ? 0.7 : 1) }
    else ctx.globalAlpha = alpha * p * (receded ? 0.35 : 1)
    if (e.type === 'text' || e.type === 'rect') {
      const sc = enterScale(p), cx = e.box.x + e.box.w / 2, cy = e.box.y + e.box.h / 2
      ctx.translate(cx, cy); ctx.scale(sc, sc); ctx.translate(-cx, -cy)
    }
    clipSolid(ctx, e)
    // elements with a `span` animate their content over that window (count-down, typewriter); alpha still uses p
    const q = e.enter >= 0 && (e.type === 'number' || e.type === 'text') && e.span ? clamp01((t - e.enter) / e.span) : p
    drawElem(ctx, e, q)
    ctx.restore()
  }
  if (s.look === 'film') paintFilm(ctx, w, h)
}

/** Vignette and grain, paint only. Grain is a fixed tile so frames stay deterministic. */
const GRAIN = new WeakMap<object, unknown>()
function paintFilm(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.filter = 'none'
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75)
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.55)')
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h)
  let pat = GRAIN.get(ctx) as any
  if (!pat) {
    const n = 96, img = ctx.createImageData(n, n)
    let seed = 1234567
    for (let i = 0; i < img.data.length; i += 4) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; const v = 128 + ((seed >> 8) % 41) - 20; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255 }
    const tile = surface(ctx, n, n)
    if (tile) { const tctx = tile.getContext('2d'); tctx.putImageData(img, 0, 0); pat = ctx.createPattern(tile, 'repeat') }
    if (pat) GRAIN.set(ctx, pat)
  }
  if (pat) { ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = 0.16; ctx.fillStyle = pat; ctx.fillRect(0, 0, w, h); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1 }
}

/** An offscreen surface of the target's kind. Browser canvases cannot be built with `new`; skia canvases can. */
function surface(ctx: CanvasRenderingContext2D, w: number, h: number): any {
  const g = globalThis as any
  if (typeof g.OffscreenCanvas === 'function') return new g.OffscreenCanvas(w, h)
  if (g.document?.createElement) { const c = g.document.createElement('canvas'); c.width = w; c.height = h; return c }
  const C = (ctx.canvas as any)?.constructor
  return C ? new C(w, h) : undefined
}

const rgbOf = (hex: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) : undefined)
/** Dithered backdrops by size and colours; a handful at most (one per palette in use). */
const BACKDROPS = new Map<string, unknown>()
/** 4x4 Bayer thresholds in (0, 1): the classic ordered-dither matrix. */
const BAYER = (() => {
  let m = [[0]]
  for (let k = 0; k < 2; k++) { const n = m.length, next = Array.from({ length: 2 * n }, () => new Array<number>(2 * n)); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const v = 4 * m[y][x]; next[y][x] = v; next[y][x + n] = v + 2; next[y + n][x] = v + 3; next[y + n][x + n] = v + 1 } m = next }
  return m.map((row) => row.map((v) => (v + 0.5) / 16))
})()
/**
 * The soft radial gradient as a bitmap, dithered. Two background colours are about a dozen 8-bit levels apart, so a
 * plain canvas gradient paints visible rings over a hundred pixels wide. Here every pixel is computed in floating
 * point and rounded against an ordered-dither threshold: the local average follows the true gradient and no ring
 * edge survives. Ordered (not random) dither is deterministic and, being periodic, keeps PNG and PDF output small.
 */
function softBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, inner: string, outer: string): unknown {
  const key = `${w}x${h}|${inner}|${outer}`
  if (BACKDROPS.has(key)) return BACKDROPS.get(key)
  let tile: unknown
  const a = rgbOf(inner), b = rgbOf(outer), s = a && b ? surface(ctx, w, h) : undefined
  if (a && b && s) {
    const img = ctx.createImageData(w, h), d = img.data, cx = w * 0.5, cy = h * 0.35, rad = Math.max(w, h) * 0.75
    for (let y = 0, i = 0; y < h; y++) {
      const dy2 = (y + 0.5 - cy) ** 2, row = BAYER[y & 3]
      for (let x = 0; x < w; x++, i += 4) {
        // Uint8ClampedArray rounds to nearest, so floor(v + threshold) is written as (v + threshold - 0.5)
        const u = Math.min(1, Math.sqrt((x + 0.5 - cx) ** 2 + dy2) / rad), n = row[x & 3] - 0.5
        d[i] = a[0] + (b[0] - a[0]) * u + n; d[i + 1] = a[1] + (b[1] - a[1]) * u + n; d[i + 2] = a[2] + (b[2] - a[2]) * u + n; d[i + 3] = 255
      }
    }
    s.getContext('2d').putImageData(img, 0, 0); tile = s
  }
  if (BACKDROPS.size >= 6) BACKDROPS.delete(BACKDROPS.keys().next().value!)
  BACKDROPS.set(key, tile)
  return tile
}

/** Theme background: flat, soft radial gradient, faint grid or dots. Paint only, never geometry. */
export function paintBackground(ctx: CanvasRenderingContext2D, s: Pick<ResolvedScene, 'theme' | 'background' | 'palette'>, w: number, h: number) {
  const theme = s.palette ?? (s.theme === 'light' ? THEMES.light : THEMES.dark)
  ctx.fillStyle = theme.bg; ctx.fillRect(0, 0, w, h)
  const kind = s.background ?? 'plain'
  if (kind === 'plain') return
  const backdrop = softBackdrop(ctx, w, h, theme.bg2, theme.bg)
  if (backdrop) ctx.drawImage(backdrop as any, 0, 0)
  else { // colours that are not #rrggbb, or no offscreen surface: the plain (undithered) gradient
    const g = ctx.createRadialGradient(w * 0.5, h * 0.35, 0, w * 0.5, h * 0.35, Math.max(w, h) * 0.75)
    g.addColorStop(0, theme.bg2); g.addColorStop(1, theme.bg)
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h)
  }
  if (kind === 'soft') return
  ctx.strokeStyle = theme.cardStroke; ctx.fillStyle = theme.cardStroke; ctx.globalAlpha = 0.45
  const step = 80
  if (kind === 'grid') { ctx.lineWidth = 1; ctx.beginPath(); for (let x = step; x < w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, h) } for (let y = step; y < h; y += step) { ctx.moveTo(0, y); ctx.lineTo(w, y) } ctx.stroke() }
  else for (let x = step / 2; x < w; x += step) for (let y = step / 2; y < h; y += step) { ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill() }
  ctx.globalAlpha = 1
}

/** Clip solid shape strokes and self-reveals; text ink bounds remain the measurer's obligation. */
function clipSolid(ctx: CanvasRenderingContext2D, e: Elem) {
  if (!e.solid || e.type === 'text') return
  ctx.beginPath(); ctx.rect(e.box.x, e.box.y, e.box.w, e.box.h); ctx.clip()
}

// Research motion data lives here until a serialized transition contract is agreed.
export interface MotionItem {
  key: string
  identity: string
  elem: Elem
  opacity: number
  pinned: boolean
  paintScale: number
}
export interface MotionKeyframe { at: number; items: MotionItem[] }
export interface MotionPath {
  duration: number
  size: { w: number; h: number }
  background: string
  keyframes: MotionKeyframe[]
  /** optional themed background (additive): when set, drawMotion paints it like drawScene does */
  paint?: { theme?: ResolvedScene['theme']; background?: ResolvedScene['background']; palette?: ResolvedScene['palette'] }
}
const mix = (a: number, b: number, u: number) => a + (b - a) * u

/** All geometry uses the same interpolation parameter, as required by the ordering lemma. */
export function interpolateElem(a: Elem, b: Elem, u: number): Elem {
  if (a.type !== b.type) throw new Error('motion element kinds must match')
  const box = { x: mix(a.box.x, b.box.x, u), y: mix(a.box.y, b.box.y, u), w: mix(a.box.w, b.box.w, u), h: mix(a.box.h, b.box.h, u) }
  const elem = { ...(u < 1 ? a : b), box }
  if (elem.type === 'text' && a.type === 'text' && b.type === 'text') elem.size = mix(a.size, b.size, u)
  if (elem.type === 'rect' && a.type === 'rect' && b.type === 'rect') elem.radius = mix(a.radius, b.radius, u)
  if ((elem.type === 'line' || elem.type === 'arrow') && (a.type === 'line' || a.type === 'arrow') && (b.type === 'line' || b.type === 'arrow')) {
    elem.from = { x: mix(a.from.x, b.from.x, u), y: mix(a.from.y, b.from.y, u) }
    elem.to = { x: mix(a.to.x, b.to.x, u), y: mix(a.to.y, b.to.y, u) }
    if (elem.type === 'line' && a.type === 'line' && b.type === 'line') elem.width = mix(a.width, b.width, u)
  }
  return elem
}

/** Settled screen-space snapshot; source layouts and camera objects are never mutated. */
export function motionSnapshot(scene: ResolvedScene): MotionItem[] {
  const cam = cameraAt(scene, scene.dur), size = scene.size ?? { w: W, h: H }
  const point = (p: { x: number; y: number }) => ({ x: (p.x - cam.x) * cam.scale + size.w / 2, y: (p.y - cam.y) * cam.scale + size.h / 2 })
  return scene.elems.filter(e => !(e.id === 'bg' && !e.solid)).map(e => {
    if (progress(e, scene.dur) !== 1) throw new Error(`motion endpoint ${e.id} has not finished entering`)
    const elem = { ...e, box: toScreen(e.box, 1, cam, size) }
    if (elem.type === 'rect') elem.radius *= cam.scale
    if (elem.type === 'text') { elem.size *= cam.scale; elem.lines = [...elem.lines] }
    if (elem.type === 'line' || elem.type === 'arrow') {
      elem.from = point(elem.from); elem.to = point(elem.to)
      if (elem.type === 'line') elem.width *= cam.scale
    }
    return { key: e.id, identity: e.id, elem, opacity: 1, pinned: e.enter >= 0, paintScale: cam.scale }
  })
}

/** The painter and verifier both consume this exact piecewise affine trajectory. */
export function motionAt(path: MotionPath, t: number): MotionItem[] {
  if (!Number.isFinite(t)) throw new Error('motion time must be finite')
  const frames = path.keyframes
  if (!frames.length) throw new Error('motion path has no keyframes')
  if (t <= 0) return frames[0].items
  if (t >= path.duration) return frames[frames.length - 1].items
  const index = frames.findIndex(frame => frame.at >= t)
  if (frames[index].at === t) return frames[index].items
  const a = frames[index - 1], b = frames[index], u = (t - a.at) / (b.at - a.at)
  return a.items.map((item, i) => ({
    ...item, elem: interpolateElem(item.elem, b.items[i].elem, u),
    opacity: mix(item.opacity, b.items[i].opacity, u), paintScale: mix(item.paintScale, b.items[i].paintScale, u),
  }))
}

export function drawMotion(ctx: CanvasRenderingContext2D, path: MotionPath, t: number) {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1
  if (path.paint) paintBackground(ctx, path.paint, path.size.w, path.size.h)
  else { ctx.fillStyle = path.background; ctx.fillRect(0, 0, path.size.w, path.size.h) }
  for (const item of motionAt(path, t)) {
    if (item.opacity <= 0) continue
    ctx.save(); ctx.globalAlpha = item.opacity
    clipSolid(ctx, item.elem)
    drawElem(ctx, item.elem, 1, item.paintScale)
    ctx.restore()
  }
}
