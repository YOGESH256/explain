import type { ResolvedScene, Box, Elem } from './types.js'
import { W, H, THEME } from './types.js'
import { progress, cameraAt, toScreen, motionAt, motionSnapshot, type MotionItem, type MotionPath, type MotionKeyframe } from './draw.js'

const EPS = 0.5
const overlaps = (a: Box, b: Box, eps = EPS) =>
  a.x + a.w > b.x + eps && b.x + b.w > a.x + eps && a.y + a.h > b.y + eps && b.y + b.h > a.y + eps
const outside = (b: Box, size: { w: number; h: number }, eps = 0) =>
  b.x < -eps || b.y < -eps || b.x + b.w > size.w + eps || b.y + b.h > size.h + eps
const validBox = (b: Box) => [b.x, b.y, b.w, b.h].every(Number.isFinite) && b.w >= 0 && b.h >= 0
const validSize = (s: { w: number; h: number }) => Number.isFinite(s.w) && Number.isFinite(s.h) && s.w > 0 && s.h > 0
const contains = (outer: Box, inner: Box) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h

function elemErrors(e: Elem): string[] {
  const bad: string[] = []
  if (!validBox(e.box) || !Number.isFinite(e.enter)) bad.push(`${e.id} invalid box/entrance`)
  if (e.type === 'text' && (!Number.isFinite(e.size) || e.size <= 0)) bad.push(`${e.id} invalid font size`)
  if (e.type === 'rect' && (!Number.isFinite(e.radius) || e.radius < 0)) bad.push(`${e.id} invalid radius`)
  if (e.type === 'line' || e.type === 'arrow') {
    if (![e.from.x, e.from.y, e.to.x, e.to.y].every(Number.isFinite)) bad.push(`${e.id} invalid endpoints`)
    if (e.type === 'line' && (!Number.isFinite(e.width) || e.width < 0)) bad.push(`${e.id} invalid line width`)
  }
  return bad
}

/** Screen-space check of one frame: every pinned solid on screen, no two solids overlapping. */
export function checkFrame(s: ResolvedScene, t: number): string[] {
  const size = s.size ?? { w: W, h: H }, cam = cameraAt(s, t), bad: string[] = []
  if (!Number.isFinite(t) || !Number.isFinite(s.dur) || s.dur <= 0 || !validSize(size)) bad.push('invalid scene time/duration/size')
  if (![cam.x, cam.y, cam.scale].every(Number.isFinite) || cam.scale <= 0) bad.push('invalid camera')
  if (s.camera && (s.camera.t1 <= s.camera.t0 || ![s.camera.t0, s.camera.t1, s.camera.from.x, s.camera.from.y, s.camera.from.scale, s.camera.to.x, s.camera.to.y, s.camera.to.scale].every(Number.isFinite)
    || s.camera.from.scale <= 0 || s.camera.to.scale <= 0)) bad.push('invalid camera keyframes')
  const rects: { id: string; r: Box; pinned: boolean }[] = [], ids = new Set<string>()
  for (const e of s.elems) {
    if (ids.has(e.id)) bad.push(`${e.id} duplicate element id`)
    ids.add(e.id)
    bad.push(...elemErrors(e))
    if (!e.solid) continue
    const p = progress(e, t)
    if (p <= 0) continue
    // Self-revealing lines/arrows are not entrance-scaled by the painter.
    const envelope = e.type === 'text' || e.type === 'rect' ? p : 1
    rects.push({ id: e.id, r: toScreen(e.box, envelope, cam, size), pinned: e.enter >= 0 })
  }
  for (const { id, r, pinned } of rects) if (pinned && outside(r, size, EPS)) bad.push(`${id} off-screen`)
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++)
    if (overlaps(rects[i].r, rects[j].r)) bad.push(`${rects[i].id} overlaps ${rects[j].id}`)
  return bad
}

export interface FrameViolation { scene: number; t: number; msgs: string[] }
function requireFps(fps: number) {
  if (!Number.isFinite(fps) || fps <= 0) throw new Error('fps must be finite and positive')
}

/** JSON oracle, preserving the original frames/violations fields and frame-count convention. */
export function checkAll(scenes: ResolvedScene[], fps: number) {
  requireFps(fps)
  const violations: FrameViolation[] = []
  let frames = 0, seconds = 0
  scenes.forEach((s, si) => {
    if (!Number.isFinite(s.dur) || s.dur <= 0) {
      violations.push({ scene: si + 1, t: 0, msgs: ['invalid scene duration'] }); return
    }
    seconds += s.dur
    const n = Math.round(s.dur * fps)
    if (n < 1) violations.push({ scene: si + 1, t: 0, msgs: ['scene has no sampled frames'] })
    for (let f = 0; f < n; f++) { const t = f / fps, msgs = checkFrame(s, t); frames++; if (msgs.length) violations.push({ scene: si + 1, t, msgs }) }
  })
  return { schemaVersion: 1, ok: violations.length === 0, fps, frames, seconds, violations, firstViolation: violations[0] ?? null }
}

export interface SharedIdentity { id: string; pairs: { from: string; to: string }[] }
export interface MotionViolation { t: number; msgs: string[] }
export interface MotionReport {
  schemaVersion: 1; ok: boolean; fps: number; frames: number; duration: number
  violations: MotionViolation[]; firstViolation: MotionViolation | null
}
export interface MotionCertificate {
  ok: boolean; gap: number; segments: number; violations: { segment: number; msgs: string[] }[]
}
export interface MotionPlan extends MotionPath {
  mode: 'simultaneous' | 'sequenced' | 'fade-sequenced'
  identities: SharedIdentity[]
  rejected: { report: MotionReport; certificate: MotionCertificate } | null
}

function compatible(a: Elem, b: Elem) {
  return a.type === b.type && a.solid === b.solid && (a.type !== 'text' || b.type !== 'text' ||
    (a.font === b.font && a.weight === b.weight && a.align === b.align && JSON.stringify(a.lines) === JSON.stringify(b.lines)))
}

function pathErrors(path: MotionPath): string[] {
  const bad: string[] = []
  if (!Number.isFinite(path.duration) || path.duration <= 0 || !validSize(path.size)) bad.push('invalid motion duration/size')
  if (path.keyframes.length < 2) return [...bad, 'motion needs at least two keyframes']
  const first = path.keyframes[0]
  if (first.at !== 0 || path.keyframes.at(-1)!.at !== path.duration) bad.push('motion must include both exact endpoints')
  path.keyframes.forEach((frame, k) => {
    if (!Number.isFinite(frame.at) || (k > 0 && frame.at <= path.keyframes[k - 1].at)) bad.push(`keyframe ${k} times must increase`)
    if (frame.items.length !== first.items.length) bad.push(`keyframe ${k} changes member count`)
    const keys = new Set<string>()
    frame.items.forEach((item, i) => {
      const ref = first.items[i]
      if (!ref || item.key !== ref.key || item.identity !== ref.identity || item.pinned !== ref.pinned || !compatible(item.elem, ref.elem)) bad.push(`keyframe ${k} changes member correspondence`)
      if (!item.key || keys.has(item.key)) bad.push(`keyframe ${k} has duplicate/empty member keys`)
      keys.add(item.key)
      if (!Number.isFinite(item.opacity) || item.opacity < 0 || item.opacity > 1 || !Number.isFinite(item.paintScale) || item.paintScale <= 0) bad.push(`${item.key} invalid opacity/paint scale`)
      bad.push(...elemErrors(item.elem))
    })
  })
  return bad
}

function checkItems(items: MotionItem[], size: { w: number; h: number }): string[] {
  const solids = items.filter(i => i.elem.solid && i.opacity > 0), bad: string[] = []
  for (const item of solids) if (item.pinned && outside(item.elem.box, size)) bad.push(`${item.key} off-screen`)
  for (let i = 0; i < solids.length; i++) for (let j = i + 1; j < solids.length; j++)
    if (overlaps(solids[i].elem.box, solids[j].elem.box, 0)) bad.push(`${solids[i].key} overlaps ${solids[j].key}`)
  return bad
}

/** Sample frames, exact endpoint, and keyframe boundaries; this is not a continuous-time proof. */
export function checkMotion(path: MotionPath, fps = 60): MotionReport {
  requireFps(fps)
  const violations: MotionViolation[] = [], malformed = pathErrors(path)
  let frames = 0
  if (malformed.length) violations.push({ t: 0, msgs: malformed })
  else {
    const times = new Set([0, path.duration, ...path.keyframes.map(k => k.at)])
    for (let f = 0; f <= Math.floor(path.duration * fps); f++) times.add(f / fps)
    for (const t of [...times].sort((a, b) => a - b)) {
      const msgs = checkItems(motionAt(path, t), path.size)
      frames++
      if (msgs.length) violations.push({ t, msgs })
    }
  }
  return { schemaVersion: 1, ok: violations.length === 0, fps, frames, duration: Number.isFinite(path.duration) ? path.duration : 0, violations, firstViolation: violations[0] ?? null }
}

const separations = (a: Box, b: Box) => [b.x - a.x - a.w, a.x - b.x - b.w, b.y - a.y - a.h, a.y - b.y - b.h]

/** Adjacent-keyframe ordering certificate; same directed separation must hold at both ends. */
export function certifyMotion(path: MotionPath, gap = 0): MotionCertificate {
  if (!Number.isFinite(gap) || gap < 0) throw new Error('motion gap must be finite and nonnegative')
  const violations: MotionCertificate['violations'] = [], malformed = pathErrors(path)
  if (malformed.length) violations.push({ segment: 0, msgs: malformed })
  else for (let k = 1; k < path.keyframes.length; k++) {
    const a = path.keyframes[k - 1].items, b = path.keyframes[k].items, msgs: string[] = []
    const active = a.map((item, i) => item.elem.solid && Math.max(item.opacity, b[i].opacity) > 0 ? i : -1).filter(i => i >= 0)
    for (const i of active) if (a[i].pinned && (outside(a[i].elem.box, path.size) || outside(b[i].elem.box, path.size))) msgs.push(`${a[i].key} leaves viewport`)
    for (let i = 0; i < active.length; i++) for (let j = i + 1; j < active.length; j++) {
      const ai = active[i], bi = active[j], start = separations(a[ai].elem.box, a[bi].elem.box), end = separations(b[ai].elem.box, b[bi].elem.box)
      if (!start.some((d, axis) => d >= gap && end[axis] >= gap)) msgs.push(`${a[ai].key} / ${a[bi].key}: no preserved ordering`)
    }
    if (msgs.length) violations.push({ segment: k, msgs })
  }
  return { ok: violations.length === 0, gap, segments: Math.max(0, path.keyframes.length - 1), violations }
}

/** Plan only certified motion. The final fallback relocates invisible groups; visible sequencing is not universally safe. */
export function planSceneMorph(from: ResolvedScene, to: ResolvedScene, identities: SharedIdentity[], options: { duration?: number; fps?: number; gap?: number } = {}): MotionPlan {
  const duration = options.duration ?? 1.5, fps = options.fps ?? 60, gap = options.gap ?? 0
  requireFps(fps)
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('motion duration must be finite and positive')
  for (const scene of [from, to]) {
    const errors = checkFrame(scene, scene.dur)
    if (errors.length) throw new Error(`invalid motion endpoint: ${errors.join('; ')}`)
  }
  const size = from.size ?? { w: W, h: H }, targetSize = to.size ?? { w: W, h: H }
  if (size.w !== targetSize.w || size.h !== targetSize.h) throw new Error('motion endpoints must use the same frame size')
  const backgroundOf = (s: ResolvedScene) => { const bg = s.elems.find(e => e.id === 'bg' && e.type === 'rect'); return bg?.type === 'rect' ? bg.fill : THEME.bg }
  const background = backgroundOf(from)
  if (background !== backgroundOf(to)) throw new Error('motion endpoints must use the same background')
  const source = motionSnapshot(from), target = motionSnapshot(to)
  const sourceMap = new Map(source.map(i => [i.key, i])), targetMap = new Map(target.map(i => [i.key, i]))
  const matchedFrom = new Map<string, { key: string; identity: string; target: MotionItem }>(), matchedTo = new Set<string>(), groups = new Set<string>()
  for (const group of identities) {
    if (!group.id || groups.has(group.id) || !group.pairs.length) throw new Error('shared identities must be nonempty and unique')
    groups.add(group.id)
    group.pairs.forEach((pair, i) => {
      const a = sourceMap.get(pair.from), b = targetMap.get(pair.to)
      if (!a || !b || matchedFrom.has(pair.from) || matchedTo.has(pair.to) || !compatible(a.elem, b.elem)) throw new Error(`invalid identity mapping: ${group.id}`)
      if (a.elem.solid && (outside(a.elem.box, size) || outside(b.elem.box, size))) throw new Error(`shared identity ${group.id} must stay on screen at endpoints`)
      matchedFrom.set(pair.from, { key: `shared:${group.id}:${i}`, identity: group.id, target: b }); matchedTo.add(pair.to)
    })
    // A non-solid label is protected by its node. Keep that owner in the same schedule:
    // affine interpolation then preserves label-within-owner containment at all times.
    for (const pair of group.pairs) {
      const a = sourceMap.get(pair.from)!, b = targetMap.get(pair.to)!
      if (a.elem.type !== 'text' || a.elem.solid) continue
      const owned = group.pairs.some(owner => {
        const left = sourceMap.get(owner.from)!.elem, right = targetMap.get(owner.to)!.elem
        return left.solid && right.solid && contains(left.box, a.elem.box) && contains(right.box, b.elem.box)
      })
      if (!owned) throw new Error(`shared label ${group.id} needs a containing solid owner in the same identity group`)
    }
  }
  const start: MotionItem[] = [], finish: MotionItem[] = []
  for (const item of source) {
    const match = matchedFrom.get(item.key)
    if (match) {
      const common = { key: match.key, identity: match.identity, pinned: true, opacity: 1 }
      start.push({ ...item, ...common }); finish.push({ ...match.target, ...common })
    } else {
      const outgoing = { ...item, key: `out:${item.key}`, identity: `out:${item.key}` }
      start.push(outgoing); finish.push({ ...outgoing, opacity: 0 })
    }
  }
  for (const item of target) if (!matchedTo.has(item.key)) {
    const incoming = { ...item, key: `in:${item.key}`, identity: `in:${item.key}` }
    start.push({ ...incoming, opacity: 0 }); finish.push(incoming)
  }
  const shared = (i: MotionItem) => i.key.startsWith('shared:')
  const departed = start.map(i => ({ ...i, opacity: shared(i) ? 1 : 0 }))
  const arrived = finish.map(i => ({ ...i, opacity: shared(i) ? 1 : 0 }))
  const frame = (fraction: number, items: MotionItem[]): MotionKeyframe => ({ at: fraction * duration, items })
  const path = (keyframes: MotionKeyframe[]): MotionPath => ({ size: { ...size }, background, duration, keyframes })
  const direct = path([frame(0, start), frame(0.15, departed), frame(0.85, arrived), frame(1, finish)])
  const report = checkMotion(direct, fps), certificate = certifyMotion(direct, gap)
  const result = (candidate: MotionPath, mode: MotionPlan['mode']): MotionPlan => {
    if (!checkMotion(candidate, fps).ok || !certifyMotion(candidate, gap).ok) throw new Error('no certified motion for these endpoint layouts/gap')
    return { ...candidate, mode, identities: identities.map(g => ({ id: g.id, pairs: g.pairs.map(p => ({ ...p })) })), rejected: mode === 'simultaneous' ? null : { report, certificate } }
  }
  if (report.ok && certificate.ok) return result(direct, 'simultaneous')

  let current = departed
  const pending = [...groups], stages: MotionItem[][] = []
  while (pending.length) {
    let chosen = -1, next: MotionItem[] | undefined
    for (let k = 0; k < pending.length; k++) {
      const trial = current.map((item, i) => shared(item) && item.identity === pending[k] ? arrived[i] : item)
      if (certifyMotion(path([frame(0, current), frame(1, trial)]), gap).ok) { chosen = k; next = trial; break }
    }
    if (chosen < 0) break
    pending.splice(chosen, 1); current = next!; stages.push(current)
  }
  if (!pending.length) return result(path([
    frame(0, start), frame(0.15, departed),
    ...stages.map((items, i) => frame(0.15 + 0.7 * (i + 1) / stages.length, items)), frame(1, finish),
  ]), 'sequenced')

  // There may be no visible first move (e.g. a swap). Fade, sequence hidden relocation, reveal.
  current = departed.map(i => ({ ...i, opacity: 0 }))
  const hidden: MotionKeyframe[] = [frame(0, start), frame(0.1, departed), frame(0.2, current)]
  ;[...groups].forEach((group, k) => {
    current = current.map((item, i) => shared(item) && item.identity === group ? { ...arrived[i], opacity: 0 } : item)
    hidden.push(frame(0.2 + 0.6 * (k + 1) / groups.size, current))
  })
  hidden.push(frame(0.9, arrived), frame(1, finish))
  return result(path(hidden), 'fade-sequenced')
}
