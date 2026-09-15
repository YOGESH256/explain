import type { CameraMotion, CinemaAspect, CinemaLook } from './types.js'

export function dimensions(aspect: CinemaAspect) {
  return aspect === '9:16' ? { w: 720, h: 1280 } : aspect === '2.39:1' ? { w: 1280, h: 536 } : { w: 1280, h: 720 }
}
/** The same camera path drives the browser preview and the exported frames. */
export function cameraRect(iw: number, ih: number, w: number, h: number, motion: CameraMotion, progress: number) {
  const t = Math.max(0, Math.min(1, progress)), e = t * t * (3 - 2 * t)
  const zoom = motion === 'push' ? 1 + .16 * e : motion === 'pull' ? 1.16 - .16 * e : motion === 'still' ? 1 : 1.16
  const scale = Math.max(w / iw, h / ih) * zoom, width = iw * scale, height = ih * scale
  const position = motion === 'pan-left' ? 1 - e : motion === 'pan-right' ? e : .5
  return { x: (w - width) * position, y: (h - height) / 2, w: width, h: height }
}
export const FILTERS: Record<CinemaLook, string> = {
  natural: 'saturate(0.92) contrast(1.04)', noir: 'grayscale(1) contrast(1.18)',
  dream: 'saturate(0.82) sepia(0.15) brightness(1.08)', documentary: 'none',
}
// A structural context keeps this module usable by both Canvas and skia-canvas.
type FrameContext = Pick<CanvasRenderingContext2D, 'save' | 'restore' | 'fillRect' | 'drawImage' | 'createRadialGradient' | 'filter' | 'fillStyle' | 'globalAlpha'>
export function drawFrame(ctx: FrameContext, image: CanvasImageSource, iw: number, ih: number, w: number, h: number, motion: CameraMotion, look: CinemaLook, progress: number) {
  ctx.save()
  ctx.fillStyle = '#08090a'; ctx.fillRect(0, 0, w, h)
  const r = cameraRect(iw, ih, w, h, motion, progress)
  ctx.filter = FILTERS[look]; ctx.drawImage(image, r.x, r.y, r.w, r.h); ctx.filter = 'none'
  if (look !== 'documentary') {
    const vignette = ctx.createRadialGradient(w / 2, h / 2, h * .15, w / 2, h / 2, Math.hypot(w, h) * .56)
    vignette.addColorStop(0, 'rgba(0,0,0,0)'); vignette.addColorStop(1, 'rgba(0,0,0,.42)')
    ctx.fillStyle = vignette; ctx.fillRect(0, 0, w, h)
  }
  ctx.restore()
}
