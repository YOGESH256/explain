// Plans certified transitions between consecutive scenes. Identity rule (decided in docs/process/requests/a.md):
// the same text on a flow node, grid card, step or list item in consecutive scenes means the same element.
// Pure: no Node imports (the web player can re-plan after a live re-solve).
import type { ResolvedScene, Elem, SceneTransition, DocMeta } from './types.js'
import { W, H } from './types.js'
import { planSceneMorph, checkMotion, certifyMotion, type SharedIdentity, type MotionPlan } from './verify.js'
import { motionSnapshot, type MotionItem, type MotionPath } from './draw.js'

const DEFAULT_DURATION = { morph: 1.2, pan: 0.9 }

/** Text elements that name an element: flow labels, grid/steps/list/table titles. */
function nameOf(e: Elem): string | undefined {
  if (e.type !== 'text') return undefined
  if (!/^(label\d+|card\d+t|step\d+t|item\d+)$/.test(e.id)) return undefined
  return e.lines.join('\n').trim().toLowerCase()
}
/** The solid box an id belongs to (flow label → node, card title → card), if any. */
function ownerOf(id: string): string | undefined {
  let m
  if ((m = id.match(/^label(\d+)$/))) return `node${m[1]}`
  if ((m = id.match(/^card(\d+)t$/))) return `card${m[1]}`
  return undefined
}
/** Decorations that travel with a named element (its icon). */
function companionsOf(id: string): string[] {
  let m
  if ((m = id.match(/^label(\d+)$/))) return [`icon${m[1]}`]
  if ((m = id.match(/^card(\d+)t$/))) return [`card${m[1]}i`]
  return []
}

/** Infer shared identities between two solved scenes by equal element text (one-to-one; duplicates are skipped). */
export function identitiesBetween(from: ResolvedScene, to: ResolvedScene): SharedIdentity[] {
  const byName = (s: ResolvedScene) => {
    const m = new Map<string, Elem[]>()
    for (const e of s.elems) { const n = nameOf(e); if (n) m.set(n, [...(m.get(n) ?? []), e]) }
    return m
  }
  const a = byName(from), b = byName(to), out: SharedIdentity[] = []
  for (const [name, fe] of a) {
    const te = b.get(name)
    if (!te || fe.length !== 1 || te.length !== 1) continue
    const f = fe[0], t = te[0]
    const pairs = [{ from: f.id, to: t.id }]
    const fo = ownerOf(f.id), tob = ownerOf(t.id)
    const hasF = fo && from.elems.some((e) => e.id === fo), hasT = tob && to.elems.some((e) => e.id === tob)
    if (fo && tob && hasF && hasT) pairs.unshift({ from: fo, to: tob })
    else if (!f.solid || !t.solid) continue // a non-solid label needs its owner on both sides
    const fc = companionsOf(f.id), tc = companionsOf(t.id)
    fc.forEach((cid, k) => { if (from.elems.some((e) => e.id === cid) && to.elems.some((e) => e.id === tc[k])) pairs.push({ from: cid, to: tc[k] }) })
    out.push({ id: `${from.kind}:${name}`, pairs })
  }
  return out
}

/** Rigid pan: everything in `from` slides out left while `to` slides in from the right, one shared u. Safe by construction
 * (a common translation is a similarity; the two sets never share x-range), so it needs no identities. */
export function planPan(from: ResolvedScene, to: ResolvedScene, duration: number): MotionPlan {
  const size = from.size ?? { w: W, h: H }
  // Only what is visible leaves the frame: a zoomed-in source has elements far outside it, which would collide with
  // the incoming board on the right. Solid paint is clipped to its box, so clipping boxes to the frame changes nothing
  // on screen; partially visible text (not clipped by the painter) is dropped rather than risk a stray glyph.
  const clipToFrame = (items: MotionItem[]) => items.flatMap((i) => {
    const b = i.elem.box, x0 = Math.max(0, b.x), y0 = Math.max(0, b.y), x1 = Math.min(size.w, b.x + b.w), y1 = Math.min(size.h, b.y + b.h)
    if (x1 <= x0 || y1 <= y0) return []
    const cut = x0 !== b.x || y0 !== b.y || x1 !== b.x + b.w || y1 !== b.y + b.h
    if (cut && (i.elem.type === 'text' || i.elem.type === 'number')) return []
    return [cut ? { ...i, elem: { ...i.elem, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } } } : i]
  })
  const src = clipToFrame(motionSnapshot(from)), dst = motionSnapshot({ ...to, camera: undefined })
  const shift = (items: MotionItem[], dx: number) => items.map((i) => ({ ...i, pinned: false, elem: moveElem(i.elem, dx) }))
  const start: MotionItem[] = [...src.map((i) => ({ ...i, key: `out:${i.key}`, identity: `out:${i.identity}`, pinned: false })), ...shift(dst, size.w).map((i) => ({ ...i, key: `in:${i.key}`, identity: `in:${i.identity}` }))]
  const finish: MotionItem[] = [...shift(src, -size.w).map((i) => ({ ...i, key: `out:${i.key}`, identity: `out:${i.identity}` })), ...dst.map((i) => ({ ...i, key: `in:${i.key}`, identity: `in:${i.identity}`, pinned: false }))]
  const path: MotionPath = { duration, size: { ...size }, background: bgOf(from), keyframes: [{ at: 0, items: start }, { at: duration, items: finish }] }
  const report = checkMotion(path, 60), certificate = certifyMotion(path, 0)
  if (!report.ok || !certificate.ok) throw new Error(`pan could not be certified: ${report.firstViolation?.msgs.join('; ') ?? certificate.violations[0]?.msgs.join('; ')}`)
  return { ...path, mode: 'simultaneous', identities: [], rejected: null }
}
function moveElem(e: Elem, dx: number): Elem {
  const m = { ...e, box: { ...e.box, x: e.box.x + dx } }
  if (m.type === 'line' || m.type === 'arrow') { m.from = { ...m.from, x: m.from.x + dx }; m.to = { ...m.to, x: m.to.x + dx } }
  if (m.type === 'path') m.points = m.points.map((p) => ({ ...p, x: p.x + dx }))
  if (m.type === 'arc') m.cx += dx
  return m
}
const bgOf = (s: ResolvedScene) => { const bg = s.elems.find((e) => e.id === 'bg'); return bg && bg.type === 'rect' ? bg.fill : '#000' }

export interface TransitionWarning { scene: number; message: string }

/**
 * Attach transitions to scenes in place. For `morph`: shared identities are inferred, the plan is certified, and the
 * shared elements of the incoming scene are marked already visible (`enter = -1`) so they do not re-enter. Arrivals that
 * are not shared keep their own entrance (and speech sync) inside the next scene: they are invisible during the plan.
 * Any failure degrades to a cut with a warning; nothing is ever nudged.
 */
export function planTransitions(scenes: ResolvedScene[], meta: DocMeta, requested: (ResolvedScene['transition'] extends infer _ ? { kind: 'cut' | 'morph' | 'pan'; duration?: number } | undefined : never)[]): TransitionWarning[] {
  const warnings: TransitionWarning[] = []
  for (let i = 0; i + 1 < scenes.length; i++) {
    const explicit = requested[i + 1]
    const req = explicit ?? (meta.transitions ? { kind: meta.transitions } : undefined)
    if (!req || req.kind === 'cut') { delete scenes[i].transition; continue }
    // A header default is a preference: when a morph has nothing to carry, cut quietly. An explicit request warns.
    const warn = (message: string) => { if (explicit) warnings.push({ scene: i + 2, message }) }
    const from = scenes[i], to = scenes[i + 1], duration = req.duration ?? DEFAULT_DURATION[req.kind]
    try {
      if (req.kind === 'pan') {
        scenes[i].transition = { kind: 'pan', duration, plan: planPan(from, to, duration), mode: 'pan', shared: [] }
        continue
      }
      // Only identities visible at both endpoints can move; the rest depart or arrive normally (a zoomed-in source
      // usually hides its neighbours off-screen).
      const visible = (s: ResolvedScene, snap: MotionItem[], id: string) => { const it = snap.find((x) => x.key === id); const { w, h } = s.size ?? { w: W, h: H }; return !!it && it.elem.box.x >= 0 && it.elem.box.y >= 0 && it.elem.box.x + it.elem.box.w <= w && it.elem.box.y + it.elem.box.h <= h }
      const fromSnap = motionSnapshot(from), toSnap = motionSnapshot({ ...to, camera: undefined })
      const ids = identitiesBetween(from, to).filter((g) => g.pairs.every((p) => visible(from, fromSnap, p.from) && visible(to, toSnap, p.to)))
      if (!ids.length) { warn('morph requested but no element text is shared with the previous scene; using a cut'); continue }
      // Target = next scene at t=0 camera (its own camera move plays afterwards). Non-shared arrivals stay invisible
      // during the plan and enter on their own cue inside the scene.
      const plan = planSceneMorph(from, { ...to, camera: undefined }, ids, { duration, fps: 60, gap: 0 })
      for (const kf of plan.keyframes) for (const it of kf.items) if (it.key.startsWith('in:')) it.opacity = 0
      const sharedTo = new Set(ids.flatMap((g) => g.pairs.map((p) => p.to)))
      for (const e of to.elems) if (sharedTo.has(e.id)) e.enter = -1
      const t: SceneTransition = { kind: 'morph', duration, plan, mode: plan.mode, shared: ids.map((g) => g.id) }
      if (plan.mode === 'fade-sequenced') { t.warning = 'no collision-free visible route: shared elements fade, relocate hidden, then reveal'; warnings.push({ scene: i + 2, message: t.warning }) }
      scenes[i].transition = t
    } catch (e) {
      warn(`${req.kind} not possible (${(e as Error).message.split('\n')[0]}); using a cut`)
      delete scenes[i].transition
    }
  }
  return warnings
}
