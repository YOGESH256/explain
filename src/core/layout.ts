import * as kiwi from '@lume/kiwi'
import { wrap, SANS, LINE_HEIGHT, fontStackFor, fontStack, scriptOfLang, type Measurer, type Script } from './measure.js'
import { MARGIN, THEMES, STYLES, ASPECTS, DEFAULT_META, withAccent } from './types.js'
import type { Scene, ResolvedScene, Elem, TextElem, RectElem, Box, FlowScene, Camera, DocMeta, Theme, Pt } from './types.js'
import { iconFor, stripIcon } from './icons.js'
import { ROLES, type RoleName } from './fonts.js'

// ---------- strengths (ordered) ----------
// required > TIE (keep siblings equal) > PREF (preferred font size) > medium (positioning) > weak (proportional hints)
const REQ = kiwi.Strength.required
const TIE = kiwi.Strength.create(10, 0, 0)
const HEAD = kiwi.Strength.create(5, 0, 0) // headings shrink only after body text has
const PREF = kiwi.Strength.strong
const POS = kiwi.Strength.medium
const HINT = kiwi.Strength.weak


type V = kiwi.Variable
type Term = number | V | [number, V] | kiwi.Expression
const E = (...t: Term[]) => new kiwi.Expression(...t)
const M = MARGIN
/** Per-document geometry and palette. Set once per layoutAll() call; layout is synchronous. */
const G = { W: 1920, H: 1080, CW: 1920 - 2 * M }
let T: Theme = THEMES.dark
let DOC_SCRIPT: Script = 'latin'
let COMP: 'editorial' | 'centered' = 'editorial'
const ED = () => COMP === 'editorial'
/** Icon resolver injected by the host (Node reads lucide-static; the browser gets pre-resolved data URIs). */
export type IconResolver = (name: string, color: string) => string | undefined
let ICONS: IconResolver | undefined
/** Image size resolver for `image:` blocks (Node: skia; browser: HTMLImageElement). */
export type ImageSizer = (src: string) => { w: number; h: number } | undefined
let IMAGE_SIZE: ImageSizer | undefined
/** TeX renderer for `equation:` (Node: MathJax → SVG data URI). Absent = plain-text fallback. */
export type MathResolver = (tex: string, color: string) => { src: string; aspect: number } | undefined
let MATH: MathResolver | undefined
export function setLayoutHost(h: { icons?: IconResolver; imageSize?: ImageSizer; math?: MathResolver }) { ICONS = h.icons; IMAGE_SIZE = h.imageSize; MATH = h.math }
const R = (px: number) => px * (T.round ?? 1)

interface BoxV { x: V; y: V; w: V; h: V }
interface TextV extends BoxV {
  fs: V; lines: string[]; spec: TextSpec
}
interface TextSpec {
  id: string; text: string; family?: string; weight?: string; pref?: number; min?: number
  color?: string; align?: 'left' | 'center'; wrapW?: number; heading?: boolean
  /** type role from fonts.ts: fills family, weight, sizes, tracking, line height; explicit fields override */
  role?: RoleName; tracking?: number; lineHeight?: number; upper?: boolean; enterDur?: number
}

class Ctx {
  constructor(public m: Measurer) {}
  s = new kiwi.Solver()
  n = 0
  v(name: string) { return new kiwi.Variable(name) }
  c(lhs: Term[], op: kiwi.Operator, rhs: Term[], st = REQ) {
    this.s.addConstraint(new kiwi.Constraint(E(...lhs), op, E(...rhs), st))
  }
  eq(a: Term[], b: Term[], st = REQ) { this.c(a, kiwi.Operator.Eq, b, st) }
  ge(a: Term[], b: Term[], st = REQ) { this.c(a, kiwi.Operator.Ge, b, st) }
  le(a: Term[], b: Term[], st = REQ) { this.c(a, kiwi.Operator.Le, b, st) }

  box(id: string): BoxV {
    return { x: this.v(id + '.x'), y: this.v(id + '.y'), w: this.v(id + '.w'), h: this.v(id + '.h') }
  }
  /** Box must stay inside bounds. REQUIRED: this is what makes off-screen impossible. */
  inside(b: BoxV, r: Box = { x: M, y: M, w: G.CW, h: G.H - 2 * M }, pad = 0) {
    this.ge([b.x], [r.x + pad]); this.ge([b.y], [r.y + pad])
    this.le([b.x, b.w], [r.x + r.w - pad]); this.le([b.y, b.h], [r.y + r.h - pad])
  }
  /** Box b inside box a (variable parent) with padding. */
  within(b: BoxV, a: BoxV, pad: number) {
    this.ge([b.x], [a.x, pad]); this.ge([b.y], [a.y, pad])
    this.le([b.x, b.w], [a.x, a.w, -pad]); this.le([b.y, b.h], [a.y, a.h, -pad])
  }
  /** b strictly below a. REQUIRED: this is what makes vertical overlap impossible. */
  below(a: BoxV, b: BoxV, gap: number, tight = POS) {
    this.ge([b.y], [a.y, a.h, gap]); this.eq([b.y], [a.y, a.h, gap], tight)
  }
  /** b strictly right of a. REQUIRED. */
  rightOf(a: BoxV, b: BoxV, gap: number, tight?: number) {
    this.ge([b.x], [a.x, a.w, gap]); if (tight) this.eq([b.x], [a.x, a.w, gap], tight)
  }
  centerX(b: BoxV, cx: Term[], st = POS) { this.eq([b.x, [0.5, b.w]], cx, st) }
  centerY(b: BoxV, cy: Term[], st = POS) { this.eq([b.y, [0.5, b.h]], cy, st) }
  sameCenterX(a: BoxV, b: BoxV, st = POS) { this.eq([a.x, [0.5, a.w]], [b.x, [0.5, b.w]], st) }
  sameCenterY(a: BoxV, b: BoxV, st = POS) { this.eq([a.y, [0.5, a.h]], [b.y, [0.5, b.h]], st) }

  /** Text whose font size is a solver variable: width/height scale linearly with it. */
  text(spec0: TextSpec): TextV {
    const role = spec0.role ? ROLES[spec0.role] : undefined
    // theme faces: a style playbook may swap the text face (sans) or the display face
    const roleFamily = role ? (spec0.role === 'display' || spec0.role === 'quote' ? T.display ?? role.family : spec0.role === 'mono' ? T.mono : T.sans ?? role.family) : undefined
    const spec: TextSpec & { pref: number; min: number; tracking: number; lineHeight: number } = {
      ...spec0,
      family: spec0.family ?? roleFamily ?? T.sans ?? SANS, weight: spec0.weight ?? role?.weight ?? 'normal',
      pref: spec0.pref ?? role?.pref ?? 38, min: spec0.min ?? role?.min ?? 18, tracking: spec0.tracking ?? role?.tracking ?? 0,
      lineHeight: spec0.lineHeight ?? role?.lineHeight ?? LINE_HEIGHT, heading: spec0.heading ?? role?.heading ?? false,
      text: spec0.upper ? spec0.text.toUpperCase() : spec0.text,
    }
    // Family: document `lang:` script first, then the text's own script, so measuring and drawing use one named face.
    const family = fontStack(fontStackFor(spec.family!, DOC_SCRIPT), spec.text), weight = spec.weight!
    const lh = spec.lineHeight, tr = spec.tracking
    // tracking adds tr*size per gap; fold it into the width factor so it stays linear in the font size
    const widthAt100 = (l: string) => this.m.textWidth(l, family, weight, 100) + tr * 100 * Math.max(0, l.length - 1)
    const lines = spec.wrapW ? wrap({ textWidth: (l, f, w, sz) => this.m.textWidth(l, f, w, sz) + tr * sz * Math.max(0, l.length - 1) }, spec.text, family, weight, spec.pref, spec.wrapW) : [spec.text]
    const kw = Math.max(...lines.map(widthAt100)) / 100
    // Box height: line boxes plus any ink that would hang below the last line (descenders, Indic matras).
    // draw.ts places each line's em box at y + i*lh + (lh - size)/2 with textBaseline 'top', so ink bottom =
    // (lh - size)/2 + fontAscent + inkDescent; anything past lh is overflow. Linear in size, measured once at 100.
    let overflow = 0
    if (this.m.textMetrics) {
      const last = lines[lines.length - 1], mt = this.m.textMetrics(last, family, weight, 100)
      overflow = Math.max(0, (lh * 100 - 100) / 2 + mt.fontAscent + mt.inkDescent - lh * 100) / 100
    }
    const kh = lh * lines.length + overflow
    const t: TextV = { ...this.box(spec.id), fs: this.v(spec.id + '.fs'), lines, spec: { ...spec, family, weight } }
    this.eq([t.w], [[kw, t.fs]]); this.eq([t.h], [[kh, t.fs]])
    this.ge([t.fs], [spec.min]); this.eq([t.fs], [spec.pref], spec.heading ? HEAD : PREF)
    return t
  }
  /** line height multiplier of a text (for centring badges on its first line) */
  lh(t: TextV) { return t.spec.lineHeight ?? LINE_HEIGHT }
  tieFs(ts: TextV[]) { for (let i = 1; i < ts.length; i++) this.eq([ts[i].fs], [ts[0].fs], TIE) }
  /** Sibling labels share one size, REQUIRED: one long label shrinks the whole row with it and can never be traded against box heights. */
  sameFs(ts: TextV[]) { for (let i = 1; i < ts.length; i++) this.eq([ts[i].fs], [ts[0].fs]) }

  solve() { this.s.updateVariables() }
  out(b: BoxV): Box { return { x: b.x.value(), y: b.y.value(), w: b.w.value(), h: b.h.value() } }
  /** Tag elements with the DSL item index they belong to (sync uses it). */
  tag(item: number, ...es: Elem[]): Elem[] { for (const e of es) e.item = item; return es }
  /** Square icon box whose side is `k` times a text's font size, so it scales with the text it decorates. */
  icon(id: string, fs: V, k: number): BoxV {
    const b = this.box(id); this.eq([b.w], [[k, fs]]); this.eq([b.h], [[k, fs]]); return b
  }
  imageElem(id: string, b: BoxV, src: string, enter: number, radius = 0): Elem {
    return { type: 'image', id, box: this.out(b), src, radius, enter, solid: true }
  }
  textElem(t: TextV, enter: number, solid = true): TextElem {
    const e: TextElem = { type: 'text', id: t.spec.id, box: this.out(t), enter, solid, lines: t.lines, size: t.fs.value(),
      font: t.spec.family!, weight: t.spec.weight!, color: t.spec.color ?? T.text, align: t.spec.align ?? 'center' }
    if (t.spec.tracking) e.tracking = t.spec.tracking
    if (t.spec.lineHeight && t.spec.lineHeight !== LINE_HEIGHT) e.lineHeight = t.spec.lineHeight
    const ed = t.spec.enterDur ?? (t.spec.heading ? 0.8 : undefined)
    if (ed) e.enterDur = ed
    return e
  }
  rectElem(id: string, b: BoxV, enter: number, o: { fill: string; stroke?: string; radius?: number; solid?: boolean; ring?: boolean }): RectElem {
    const e: RectElem = { type: 'rect', id, box: this.out(b), enter, solid: o.solid ?? false, fill: o.fill, stroke: o.stroke, radius: o.radius ?? 20 }
    if (o.ring) e.focusRing = true
    return e
  }
}

/** Display estimate per source scene, read back in layoutScenes (see ResolvedScene.estDur). */
const EST = new WeakMap<Scene, number>()

function duration(scene: Scene, lastEnter: number): number {
  const count = (text: string) => text.trim().split(/\s+/).filter(Boolean).length
  // Floor used for layout and motion. Deliberately low: narration stretches a scene, it never shortens one.
  const floor = scene.say ? count(scene.say) / 2.6 + 1 : 0
  // Estimate shown by `check`, fitted to measured Kokoro clips: a clip lasts about 0.31 s per word plus 0.85 s
  // (Hindi: 0.345 and 1.2, used for every non-Latin script), each cue is followed by a 0.35 s gap, and the scene adds
  // its fade and a tail (src/tts/index.ts). Counting words alone made a scene of many short cues look half as long.
  const [perWord, perClip] = DOC_SCRIPT === 'latin' ? [0.31, 0.85] : [0.345, 1.2]
  const clip = (text: string) => perWord * count(text) + perClip
  const cues = scene.segments && scene.segments.length > 1 ? scene.segments : undefined
  const speech = cues ? cues.reduce((a, c) => a + clip(c.text) + 0.35 + (c.pauseBefore ?? 0), 0) : scene.say ? clip(scene.say) : 0
  const quiet = Math.max(scene.dur ?? 0, lastEnter + 1.8, 3)
  EST.set(scene, Math.max(quiet, speech ? 0.3 + speech + 0.8 : 0))
  return Math.max(quiet, floor)
}

// ---------- scene layouts ----------

function title(s: Extract<Scene, { kind: 'title' }>, m: Measurer): ResolvedScene {
  const c = new Ctx(m)
  const t = c.text({ id: 'title', text: s.text, role: 'display', pref: 128, min: 44, wrapW: G.CW * (ED() ? 0.82 : 1), align: ED() ? 'left' : 'center' })
  c.inside(t); if (ED()) c.eq([t.x], [M], POS); else c.centerX(t, [G.W / 2])
  const elems: Elem[] = []
  if (s.sub) {
    const sub = c.text({ id: 'sub', text: s.sub, role: 'subtitle', pref: 44, min: 22, wrapW: G.CW * (ED() ? 0.7 : 0.8), color: T.muted, align: ED() ? 'left' : 'center' })
    c.inside(sub); if (ED()) c.eq([sub.x], [M], POS); else c.centerX(sub, [G.W / 2]); c.below(t, sub, 28)
    c.eq([t.y, sub.y, sub.h], [G.H * (ED() ? 1.06 : 1)], POS)
    c.solve(); elems.push(...rule(c, t), c.textElem(t, 0), c.textElem(sub, 0.55))
  } else { c.centerY(t, [G.H * (ED() ? 0.53 : 0.5)]); c.solve(); elems.push(...rule(c, t), c.textElem(t, 0)) }
  return { kind: 'title', elems, dur: duration(s, 0.6), say: s.say }
}

function compare(s: Extract<Scene, { kind: 'compare' }>, m: Measurer): ResolvedScene {
  const c = new Ctx(m), pad = 40, gap = 48
  const L = c.box('cardL'), R = c.box('cardR')
  c.inside(L); c.inside(R)
  c.eq([L.x], [M], POS); c.eq([R.x, R.w], [G.W - M], POS)
  c.rightOf(L, R, gap, POS); c.eq([L.w], [R.w], TIE); c.eq([L.h], [R.h], TIE)
  c.centerY(L, [G.H / 2]); c.centerY(R, [G.H / 2])
  const wrapW = (G.CW - gap) / 2 - 2 * pad
  const mk = (card: BoxV, side: string, head: string, cells: string[]) => {
    const h = c.text({ id: `head${side}`, text: head, role: 'title', pref: 52, min: 24, wrapW, color: side === 'L' ? T.accent : T.accent2, align: 'left' })
    c.within(h, card, pad); if (ED()) c.eq([h.x], [card.x, pad], POS); else c.sameCenterX(h, card); c.eq([h.y], [card.y, pad])
    const ts = cells.map((txt, i) => c.text({ id: `cell${side}${i}`, text: txt, role: 'body', wrapW, align: 'left' }))
    let prev: BoxV = h
    ts.forEach((t, i) => { c.within(t, card, pad); c.eq([t.x], [card.x, pad], POS); c.below(prev, t, i === 0 ? 44 : 22); prev = t })
    c.ge([card.y, card.h], [prev.y, prev.h, pad]); c.eq([card.y, card.h], [prev.y, prev.h, pad], POS)
    c.tieFs(ts)
    return { h, ts }
  }
  const l = mk(L, 'L', s.left, s.rows.map((r) => r[0]))
  const r = mk(R, 'R', s.right, s.rows.map((r) => r[1]))
  for (let i = 0; i < s.rows.length; i++) c.eq([l.ts[i].y], [r.ts[i].y], TIE)
  c.eq([l.h.fs], [r.h.fs], TIE); if (l.ts.length) c.eq([l.ts[0].fs], [r.ts[0].fs], TIE)
  c.solve()
  const elems: Elem[] = [
    c.rectElem('cardL', L, 0, { fill: T.card }),
    c.rectElem('cardR', R, 0, { fill: T.card }),
    c.textElem(l.h, 0.25), c.textElem(r.h, 0.25),
  ]
  for (const [side, card, hd] of [['L', L, l.h], ['R', R, r.h]] as const) {
    const cb = c.out(card), hb = c.out(hd), y = hb.y + hb.h + 18
    elems.push({ type: 'line', id: `rule${side}`, box: { x: cb.x + pad, y: y - 1, w: cb.w - 2 * pad, h: 2 }, enter: 0.25, solid: false,
      from: { x: cb.x + pad, y }, to: { x: cb.x + cb.w - pad, y }, color: T.cardStroke, width: 2 })
  }
  let last = 0.25
  s.rows.forEach((_, i) => { last = 0.7 + i * 0.5; elems.push(...c.tag(i, c.textElem(l.ts[i], last), c.textElem(r.ts[i], last))) })
  return { kind: 'compare', elems, dur: duration(s, last), say: s.say }
}

const ARROW_MIN = 110
/** Shared by flow + zoom. Returns elems and node boxes. */
function flowCore(c: Ctx, s: FlowScene) {
  const padX = 40, padY = 28
  const labelW = (G.CW - (s.nodes.length - 1) * ARROW_MIN) / s.nodes.length - 2 * padX
  const nodes = s.nodes.map((n, i) => {
    const label = c.text({ id: `label${i}`, text: stripIcon(n), role: 'strong', pref: 42, min: 22, wrapW: labelW })
    const name = ICONS && iconFor(n), src = name ? ICONS!(name, T.accent) : undefined
    return { box: c.box(`node${i}`), label, icon: src ? { src, box: c.icon(`icon${i}`, label.fs, 1.4) } : undefined }
  })
  c.sameFs(nodes.map((n) => n.label))
  let titleT: TextV | undefined
  if (s.title) { titleT = c.text({ id: 'ftitle', text: s.title, role: 'title', wrapW: G.CW, align: ED() ? 'left' : 'center' }); c.inside(titleT); if (ED()) c.eq([titleT.x], [M], POS); else c.centerX(titleT, [G.W / 2]); c.eq([titleT.y], [M], POS) }
  nodes.forEach((n, i) => {
    c.inside(n.box)
    if (n.icon) {
      // icon above label, both centred; node grows to hold the column
      c.ge([n.box.w], [n.label.w, 2 * padX]); c.ge([n.box.w], [n.icon.box.w, 2 * padX]); c.eq([n.box.w], [n.label.w, 2 * padX], POS)
      // The node is at least as tall as its column and no taller than it needs (soft). An exact height here, tied to
      // equal node heights, made the solver resize fonts to even the boxes out: one label at 22 px, its siblings at 63.
      c.ge([n.box.h], [n.icon.box.h, n.label.h, 2 * padY + 10]); c.eq([n.box.h], [n.icon.box.h, n.label.h, 2 * padY + 10], POS)
      c.sameCenterX(n.label, n.box, REQ); c.sameCenterX(n.icon.box, n.box, REQ)
      // the icon + label column sits in the vertical middle of the node, label directly under the icon
      c.eq([n.label.y], [n.icon.box.y, n.icon.box.h, 10])
      c.eq([n.icon.box.y, [0.5, n.icon.box.h], [0.5, n.label.h], 5], [n.box.y, [0.5, n.box.h]])
    } else {
      c.eq([n.box.w], [n.label.w, 2 * padX]); c.ge([n.box.h], [n.label.h, 2 * padY]); c.eq([n.box.h], [n.label.h, 2 * padY], POS)
      c.sameCenterX(n.label, n.box, REQ); c.sameCenterY(n.label, n.box, REQ)
    }
    c.centerY(n.box, [G.H / 2])
    if (i > 0) {
      const p = nodes[i - 1].box
      c.eq([n.box.h], [p.h], TIE); c.eq([n.box.y], [p.y], TIE)
      c.rightOf(p, n.box, ARROW_MIN)
      if (i > 1) { const pp = nodes[i - 2].box; c.eq([n.box.x, [-1, p.x], [-1, p.w]], [p.x, [-1, pp.x], [-1, pp.w]], TIE) }
      else c.eq([n.box.x], [p.x, p.w, 170], POS)
    }
    if (titleT) c.ge([n.box.y], [titleT.y, titleT.h, 60])
  })
  const first = nodes[0].box, last = nodes[nodes.length - 1].box
  c.eq([first.x, last.x, last.w], [G.W], POS)
  c.solve()
  const elems: Elem[] = []
  if (titleT) elems.push(c.textElem(titleT, 0))
  const boxes: Box[] = []
  nodes.forEach((n, i) => {
    const t = i * 0.55
    elems.push(...c.tag(i, c.rectElem(`node${i}`, n.box, t, { fill: T.node, radius: R(18), solid: true, ring: true }), c.textElem(n.label, t, false)))
    if (n.icon) elems.push(...c.tag(i, { ...c.imageElem(`icon${i}`, n.icon.box, n.icon.src, t), solid: false }))
    boxes.push(c.out(n.box))
    if (i > 0) {
      const a = boxes[i - 1], b = boxes[i], cy = a.y + a.h / 2
      const from = { x: a.x + a.w + 16, y: cy }, to = { x: b.x - 16, y: cy }
      elems.push({ type: 'arrow', id: `arrow${i}`, from, to, color: T.muted, enter: t + 0.15, enterDur: 0.45, solid: true, item: i, box: { x: from.x, y: cy - 14, w: to.x - from.x, h: 28 } })
    }
  })
  return { elems, boxes, lastEnter: (nodes.length - 1) * 0.55 }
}

function flow(s: FlowScene, m: Measurer): ResolvedScene {
  const c = new Ctx(m)
  const { elems, lastEnter } = flowCore(c, s)
  return { kind: 'flow', elems, dur: duration(s, lastEnter), say: s.say }
}

function zoom(s: Extract<Scene, { kind: 'zoom' }>, prev: FlowScene | undefined, m: Measurer): ResolvedScene {
  if (!prev) throw new LayoutError(`line ${s.line}: "zoom" must follow a "flow" block`)
  const name = (l: string) => stripIcon(l.trim()).trim().toLowerCase()
  const idx = prev.nodes.findIndex((n) => name(n) === name(s.target))
  if (idx < 0) throw new LayoutError(`line ${s.line}: zoom target "${s.target}" is not a node of the previous flow (${prev.nodes.map(stripIcon).join(', ')})`)
  const c = new Ctx(m)
  const core = flowCore(c, prev)
  const elems: Elem[] = core.elems.map((e) => ({ ...e, enter: -1 }))
  const nb = core.boxes[idx]
  const scale = Math.min(3.2, Math.max(1.6, Math.min((G.W * 0.5) / nb.w, (G.H * 0.4) / nb.h)))
  const vw = G.W / scale, vh = G.H / scale
  const from: Camera = { x: G.W / 2, y: G.H / 2, scale: 1 }
  const to: Camera = { x: nb.x + nb.w / 2, y: nb.y + nb.h / 2 + vh * 0.14, scale }
  const viewport: Box = { x: to.x - vw / 2, y: to.y - vh / 2, w: vw, h: vh }
  let lastEnter = 1.4
  if (s.note) {
    // Second solve: note lives in world space but must fit the zoomed viewport and sit below the node.
    const c2 = new Ctx(m)
    const nodeBox = { x: c2.v('nx'), y: c2.v('ny'), w: c2.v('nw'), h: c2.v('nh') }
    c2.eq([nodeBox.x], [nb.x]); c2.eq([nodeBox.y], [nb.y]); c2.eq([nodeBox.w], [nb.w]); c2.eq([nodeBox.h], [nb.h])
    const note = c2.text({ id: 'note', text: s.note, role: 'subtitle', pref: 42 / scale, min: 18 / scale, wrapW: vw * 0.72, color: T.text })
    c2.inside(note, viewport, 36 / scale)
    c2.below(nodeBox, note, 44 / scale)
    c2.centerX(note, [to.x])
    c2.solve()
    lastEnter = 1.6
    elems.push(c2.textElem(note, lastEnter))
  }
  return { kind: 'zoom', elems, dur: duration(s, lastEnter), say: s.say, camera: { from, to, t0: 0.3, t1: 1.4 } }
}

function callout(s: Extract<Scene, { kind: 'callout' }>, m: Measurer): ResolvedScene {
  const c = new Ctx(m), pad = 56
  const card = c.box('card'); c.inside(card); if (ED()) c.eq([card.x], [M], POS); else c.centerX(card, [G.W / 2]); c.centerY(card, [G.H / 2])
  const wrapW = G.CW * (ED() ? 0.62 : 0.6)
  const body = c.text({ id: 'body', text: s.text, role: 'subtitle', pref: 42, min: 22, wrapW, align: ED() ? 'left' : 'center' })
  c.within(body, card, pad); if (ED()) c.eq([body.x], [card.x, pad]); else c.sameCenterX(body, card)
  c.eq([card.x, card.w], [body.x, body.w, pad], POS)
  let top: BoxV = card, gap = pad, titleT: TextV | undefined
  if (s.title) {
    titleT = c.text({ id: 'ctitle', text: s.title, role: 'label', upper: true, wrapW, color: T.accent, align: ED() ? 'left' : 'center' })
    c.within(titleT, card, pad); if (ED()) c.eq([titleT.x], [card.x, pad]); else c.sameCenterX(titleT, card); c.eq([titleT.y], [card.y, pad])
    c.eq([card.x, card.w], [titleT.x, titleT.w, pad], POS)
    top = titleT; gap = 24
  }
  if (titleT) c.below(top, body, gap); else c.eq([body.y], [card.y, pad])
  c.ge([card.y, card.h], [body.y, body.h, pad]); c.eq([card.y, card.h], [body.y, body.h, pad], POS)
  c.solve()
  const cb0 = c.out(card)
  const elems: Elem[] = [c.rectElem('card', card, 0, { fill: T.accentSoft, radius: R(24) }), { type: 'rect', id: 'cbar', box: { x: cb0.x, y: cb0.y + 22, w: 6, h: cb0.h - 44 }, fill: T.accent, radius: 3, enter: 0, solid: false }]
  if (titleT) elems.push(c.textElem(titleT, 0.3))
  elems.push(c.textElem(body, 0.5))
  return { kind: 'callout', elems, dur: duration(s, 0.5), say: s.say }
}

function list(s: Extract<Scene, { kind: 'list' }>, m: Measurer): ResolvedScene {
  const c = new Ctx(m), indent = 56
  const t = c.text({ id: 'ltitle', text: s.title, role: 'headline', pref: 72, min: 30, wrapW: G.CW, align: 'left' })
  c.inside(t); c.eq([t.x], [M], POS); c.eq([t.y], [M], POS)
  const items = s.items.map((it, i) => c.text({ id: `item${i}`, text: it, role: 'body', pref: 40, min: 21, wrapW: G.CW - indent, align: 'left' }))
  c.tieFs(items)
  let prev: BoxV = t
  items.forEach((it, i) => { c.inside(it); c.eq([it.x], [M + indent], POS); c.below(prev, it, i === 0 ? 56 : 26); prev = it })
  c.solve()
  const elems: Elem[] = [c.textElem(t, 0)]
  let last = 0
  items.forEach((it, i) => {
    last = 0.5 + i * 0.5
    const b = c.out(it), fs = it.fs.value(), d = Math.max(10, fs * 0.3)
    elems.push({ type: 'rect', id: `bullet${i}`, box: { x: b.x - indent + 12, y: b.y + fs * c.lh(it) / 2 - d / 2, w: d, h: d }, enter: last, solid: true, item: i, fill: T.accent, radius: d / 2 })
    elems.push(...c.tag(i, c.textElem(it, last)))
  })
  return { kind: 'list', elems, dur: duration(s, last), say: s.say }
}

function equation(s: Extract<Scene, { kind: 'equation' }>, m: Measurer): ResolvedScene {
  const c = new Ctx(m)
  const math = MATH?.(s.expr, T.text)
  const elems: Elem[] = []
  const cap = s.caption ? c.text({ id: 'caption', text: s.caption, role: 'caption', pref: 34, min: 20, wrapW: G.CW * 0.8, color: T.muted }) : undefined
  if (cap) { c.inside(cap); c.centerX(cap, [G.W / 2]) }
  if (math) {
    // TeX rendered to SVG: the box keeps MathJax's aspect; height prefers a display-size line, shrinks to fit.
    const ex = c.box('expr'); c.inside(ex); c.centerX(ex, [G.W / 2])
    c.eq([ex.w], [[math.aspect, ex.h]]); c.le([ex.w], [G.CW]); c.eq([ex.h], [Math.min(G.H * 0.26, 260)], PREF); c.ge([ex.h], [48])
    if (cap) { c.below(ex, cap, 44); c.eq([ex.y, cap.y, cap.h], [G.H], POS) } else c.centerY(ex, [G.H / 2])
    c.solve()
    elems.push(c.imageElem('expr', ex, math.src, 0))
  } else {
    const ex = c.text({ id: 'expr', text: s.expr, role: 'quote', weight: 'italic', pref: 120, min: 32 })
    c.inside(ex); c.centerX(ex, [G.W / 2])
    if (cap) { c.below(ex, cap, 40); c.eq([ex.y, cap.y, cap.h], [G.H], POS) } else c.centerY(ex, [G.H / 2])
    c.solve()
    elems.push(c.textElem(ex, 0))
  }
  if (cap) elems.push(c.textElem(cap, 0.7))
  return { kind: 'equation', elems, dur: duration(s, 0.7), say: s.say }
}

function timeline(s: Extract<Scene, { kind: 'timeline' }>, m: Measurer): ResolvedScene {
  const c = new Ctx(m), n = s.events.length, AXIS_Y = G.H * 0.56, GAP = 28
  let titleT: TextV | undefined
  if (s.title) { titleT = c.text({ id: 'ttitle', text: s.title, role: 'title', wrapW: G.CW, align: ED() ? 'left' : 'center' }); c.inside(titleT); if (ED()) c.eq([titleT.x], [M], POS); else c.centerX(titleT, [G.W / 2]); c.eq([titleT.y], [M], POS) }
  // Placed to scale only when every `when` is a plain quantity in one unit and they rise: years, "50 ms", "3 km".
  // "27 Jun" then "8 Jul" are dates, not quantities, and are spaced evenly.
  const parts = s.events.map((e) => /^([-+]?(?:\d[\d,]*\.?\d*|\.\d+))\s*(.*)$/.exec(e.when.trim()))
  const nums = parts.map((p) => (p ? parseFloat(p[1].replace(/,/g, '')) : NaN))
  const numeric = parts.every((p, i) => p && p[2] === parts[0]![2] && Number.isFinite(nums[i]) && (i === 0 || nums[i] > nums[i - 1]))
  const lo = Math.min(...nums), hi = Math.max(...nums)
  const slotW = (G.CW - GAP * (n - 1)) / n
  const evs = s.events.map((e, i) => {
    const tx = c.v(`tx${i}`)
    const when = c.text({ id: `when${i}`, text: e.when, role: 'label', pref: 28, min: 16, color: T.accent, wrapW: slotW })
    const label = c.text({ id: `lbl${i}`, text: e.label, role: 'body', pref: 36, min: 19, wrapW: slotW })
    c.inside(when); c.inside(label)
    c.centerX(when, [tx], TIE); c.centerX(label, [tx], TIE)
    c.eq([when.y, when.h], [AXIS_Y - 30], POS); c.le([when.y, when.h], [AXIS_Y - 24])
    c.eq([label.y], [AXIS_Y + 36], POS); c.ge([label.y], [AXIS_Y + 24])
    if (titleT) c.ge([when.y], [titleT.y, titleT.h, 40])
    const frac = numeric && hi > lo ? (nums[i] - lo) / (hi - lo) : i / (n - 1)
    c.eq([tx], [M + 60 + frac * (G.CW - 120)], HINT)
    return { tx, when, label }
  })
  c.tieFs(evs.map((e) => e.when)); c.tieFs(evs.map((e) => e.label))
  // align tops, not bottoms: ink descenders make some boxes taller and would push those labels up
  for (let i = 1; i < n; i++) { c.eq([evs[i].when.y], [evs[0].when.y], TIE); c.eq([evs[i].label.y], [evs[0].label.y], TIE) }
  for (let i = 1; i < n; i++) {
    c.rightOf(evs[i - 1].when, evs[i].when, GAP); c.rightOf(evs[i - 1].label, evs[i].label, GAP)
    c.ge([evs[i].tx], [evs[i - 1].tx, 48])
  }
  c.solve()
  const elems: Elem[] = []
  if (titleT) elems.push(c.textElem(titleT, 0))
  elems.push({ type: 'line', id: 'axis', from: { x: M, y: AXIS_Y }, to: { x: G.W - M, y: AXIS_Y }, color: T.cardStroke, width: 4, enter: 0.2, solid: false, box: { x: M, y: AXIS_Y - 2, w: G.CW, h: 4 } })
  let last = 0
  evs.forEach((e, i) => {
    last = 0.5 + i * 0.6
    const x = e.tx.value(), r = 11
    elems.push({ type: 'rect', id: `tick${i}`, box: { x: x - r, y: AXIS_Y - r, w: 2 * r, h: 2 * r }, enter: last, solid: true, item: i, fill: T.accent, radius: r })
    elems.push(...c.tag(i, c.textElem(e.when, last), c.textElem(e.label, last + 0.15)))
  })
  return { kind: 'timeline', elems, dur: duration(s, last + 0.15), say: s.say }
}


type S<K extends Scene['kind']> = Extract<Scene, { kind: K }>

/** Editorial mark: a short accent rule above a display block. Non-solid paint, inside the title's own gap. */
function rule(c: Ctx, t: TextV): Elem[] {
  if (!ED()) return []
  const b = c.out(t), w = Math.min(120, b.w), y = b.y - 26
  return [{ type: 'line', id: `${t.spec.id}-rule`, from: { x: b.x, y }, to: { x: b.x + w, y }, color: T.accent, width: 6, enter: 0, enterDur: 0.6, solid: false, box: { x: b.x, y: y - 3, w, h: 6 } }]
}

function topTitle(c: Ctx, id: string, text: string | undefined, align: 'left' | 'center' = 'left'): TextV | undefined {
  if (!text) return undefined
  const t = c.text({ id, text, role: 'title', pref: 60, min: 28, wrapW: G.CW, align: ED() ? 'left' : align })
  c.inside(t); c.eq([t.y], [M], POS)
  if (ED() || align === 'left') c.eq([t.x], [M], POS); else c.centerX(t, [G.W / 2])
  return t
}
/** Anchor a vertical group: under the title if there is one, else centred in the frame. */
function anchorColumn(c: Ctx, title: TextV | undefined, first: BoxV, last: BoxV, gap: number) {
  if (title) {
    // gap below the title is a floor (required); the content then centres in the band down to the bottom margin,
    // optically a little high. Tall content simply sits right under the title.
    c.ge([first.y], [title.y, title.h, gap])
    c.eq([first.y, last.y, last.h], [title.y, title.h, gap, G.H - M, -G.H * 0.05], POS)
  } else c.eq([first.y, last.y, last.h], [G.H * 0.98], POS)
}

function steps(s: S<'steps'>, m: Measurer): ResolvedScene {
  const c = new Ctx(m), badge = 56, indent = badge + 28
  const title = topTitle(c, 'stitle', s.title)
  const rows = s.items.map((it, i) => {
    const t = c.text({ id: `step${i}t`, text: it.title, role: 'strong', pref: 44, min: 22, wrapW: G.CW - indent, align: 'left' })
    const b = it.body ? c.text({ id: `step${i}b`, text: it.body, role: 'body', pref: 34, min: 18, wrapW: G.CW - indent, align: 'left', color: T.muted }) : undefined
    c.inside(t); c.eq([t.x], [M + indent], POS); c.ge([t.h], [badge])
    if (b) { c.inside(b); c.eq([b.x], [M + indent], POS); c.below(t, b, 8) }
    return { t, b, last: b ?? t }
  })
  rows.forEach((r, i) => { if (i) c.below(rows[i - 1].last, r.t, 36) })
  c.tieFs(rows.map((r) => r.t)); c.tieFs(rows.flatMap((r) => (r.b ? [r.b] : [])))
  anchorColumn(c, title, rows[0].t, rows[rows.length - 1].last, 56)
  c.solve()
  const elems: Elem[] = []
  if (title) elems.push(c.textElem(title, 0))
  let last = 0
  rows.forEach((r, i) => {
    last = 0.5 + i * 0.6
    const tb = c.out(r.t), cy = tb.y + r.t.fs.value() * c.lh(r.t) / 2, d = badge
    if (i) { const pb = c.out(rows[i - 1].t), py = pb.y + rows[i - 1].t.fs.value() * c.lh(rows[i - 1].t) / 2
      elems.push({ type: 'line', id: `conn${i}`, from: { x: M + d / 2, y: py + d / 2 + 6 }, to: { x: M + d / 2, y: cy - d / 2 - 6 }, color: T.cardStroke, width: 3, enter: last - 0.2, solid: false, box: { x: M + d / 2 - 2, y: py + d / 2 + 6, w: 4, h: Math.max(0, cy - py - d - 12) } }) }
    elems.push({ type: 'rect', id: `badge${i}`, box: { x: M, y: cy - d / 2, w: d, h: d }, fill: T.accent, radius: d / 2, enter: last, solid: true, item: i })
    const fs = d * 0.5, lh = fs * LINE_HEIGHT
    elems.push({ type: 'text', id: `num${i}`, lines: [String(i + 1)], size: fs, font: SANS, weight: 'bold', color: '#ffffff', align: 'center', box: { x: M, y: cy - lh / 2, w: d, h: lh }, enter: last, solid: false, item: i })
    elems.push(...c.tag(i, c.textElem(r.t, last))); if (r.b) elems.push(...c.tag(i, c.textElem(r.b, last + 0.1)))
  })
  return { kind: 'steps', elems, dur: duration(s, last + 0.1), say: s.say }
}

function grid(s: S<'grid'>, m: Measurer): ResolvedScene {
  const c = new Ctx(m), n = s.cards.length, cols = n <= 4 ? 2 : 3, gap = 32, pad = 36
  const cardW = (G.CW - (cols - 1) * gap) / cols
  const title = topTitle(c, 'gtitle', s.title, 'center')
  const cards = s.cards.map((card, i) => {
    const b = c.box(`card${i}`), col = i % cols, row = Math.floor(i / cols)
    c.inside(b); c.eq([b.w], [cardW], POS); c.eq([b.x], [M + col * (cardW + gap)], POS)
    const ct = c.text({ id: `card${i}t`, text: stripIcon(card.title), role: 'strong', pref: 40, min: 20, wrapW: cardW - 2 * pad, align: 'left', color: T.text })
    const cb = card.body ? c.text({ id: `card${i}b`, text: card.body, role: 'body', pref: 32, min: 18, wrapW: cardW - 2 * pad, align: 'left', color: T.muted }) : undefined
    const iname = ICONS && iconFor(card.title), isrc = iname ? ICONS!(iname, T.accent) : undefined
    const ic = isrc ? { src: isrc, box: c.icon(`card${i}i`, ct.fs, 1.3) } : undefined
    c.within(ct, b, pad); c.eq([ct.x], [b.x, pad], POS)
    if (ic) { c.within(ic.box, b, pad); c.eq([ic.box.x], [b.x, pad], POS); c.eq([ic.box.y], [b.y, pad]); c.below(ic.box, ct, 14) } else c.eq([ct.y], [b.y, pad])
    let lastT: BoxV = ct
    if (cb) { c.within(cb, b, pad); c.eq([cb.x], [b.x, pad], POS); c.below(ct, cb, 12); lastT = cb }
    c.ge([b.y, b.h], [lastT.y, lastT.h, pad]); c.eq([b.y, b.h], [lastT.y, lastT.h, pad], POS)
    return { b, ct, cb, col, row, ic }
  })
  cards.forEach((k, i) => {
    if (k.col) { c.rightOf(cards[i - 1].b, k.b, gap); c.eq([k.b.y], [cards[i - 1].b.y]) }
    if (k.row) c.below(cards[i - cols].b, k.b, gap)
    if (i) { c.eq([k.b.w], [cards[0].b.w], TIE); c.eq([k.b.h], [cards[0].b.h], TIE) }
  })
  c.tieFs(cards.map((k) => k.ct)); c.tieFs(cards.flatMap((k) => (k.cb ? [k.cb] : [])))
  anchorColumn(c, title, cards[0].b, cards[cards.length - 1].b, 48)
  c.solve()
  const elems: Elem[] = []
  if (title) elems.push(c.textElem(title, 0))
  let last = 0
  cards.forEach((k, i) => {
    last = 0.4 + i * 0.35
    elems.push(...c.tag(i, c.rectElem(`card${i}`, k.b, last, { fill: T.card, radius: R(22), ring: true }), c.textElem(k.ct, last + 0.1)))
    if (k.ic) elems.push(...c.tag(i, { ...c.imageElem(`card${i}i`, k.ic.box, k.ic.src, last + 0.05), solid: false }))
    if (k.cb) elems.push(...c.tag(i, c.textElem(k.cb, last + 0.15)))
  })
  return { kind: 'grid', elems, dur: duration(s, last + 0.15), say: s.say }
}

function code(s: S<'code'>, m: Measurer): ResolvedScene {
  const c = new Ctx(m), pad = 36, gutter = 72
  const title = topTitle(c, 'ktitle', s.title)
  const card = c.box('kcard'); c.inside(card); c.eq([card.x], [M], POS); c.eq([card.x, card.w], [G.W - M], POS)
  const lines = s.lines.map((ln, i) => c.text({ id: `ln${i}`, text: ln || ' ', role: 'mono', pref: 32, min: 14, align: 'left' }))
  c.tieFs(lines)
  lines.forEach((t, i) => {
    c.within(t, card, pad); c.eq([t.x], [card.x, pad + gutter], POS); c.ge([t.x], [card.x, pad + gutter])
    if (i) c.below(lines[i - 1], t, 4); else c.eq([t.y], [card.y, pad])
  })
  const lastL = lines[lines.length - 1]
  c.ge([card.y, card.h], [lastL.y, lastL.h, pad]); c.eq([card.y, card.h], [lastL.y, lastL.h, pad], POS)
  anchorColumn(c, title, card, card, 40)
  c.solve()
  const elems: Elem[] = []
  if (title) elems.push(c.textElem(title, 0))
  elems.push(c.rectElem('kcard', card, 0, { fill: T.card, radius: R(18) }))
  const cb = c.out(card), fs = lines[0].fs.value()
  let last = 0
  lines.forEach((t, i) => {
    last = 0.3 + Math.min(i, 12) * 0.1
    const b = c.out(t)
    if (s.highlight.includes(i + 1)) elems.push({ type: 'rect', id: `hl${i}`, box: { x: cb.x + 10, y: b.y - 2, w: cb.w - 20, h: b.h + 4 }, fill: T.accentSoft, radius: 6, enter: last, solid: false })
    const nfs = fs * 0.85, nlh = nfs * LINE_HEIGHT
    elems.push({ type: 'text', id: `num${i}`, lines: [String(i + 1)], size: nfs, font: T.mono, weight: 'normal', color: T.muted, align: 'left', box: { x: cb.x + pad, y: b.y + (b.h - nlh) / 2, w: gutter - 24, h: nlh }, enter: last, solid: false })
    elems.push(c.textElem(t, last))
  })
  return { kind: 'code', elems, dur: duration(s, last), say: s.say }
}

function table(s: S<'table'>, m: Measurer): ResolvedScene {
  const c = new Ctx(m), ncol = s.header.length, padX = 24, padY = 16
  const title = topTitle(c, 'tbtitle', s.title)
  const cols = s.header.map((_, j) => ({ x: c.v(`col${j}.x`), w: c.v(`col${j}.w`) }))
  cols.forEach((col, j) => {
    if (j) { c.eq([col.x], [cols[j - 1].x, cols[j - 1].w]); c.eq([col.w], [cols[0].w], POS) } else c.eq([col.x], [M])
    c.ge([col.w], [2 * padX])
  })
  c.eq([cols[ncol - 1].x, cols[ncol - 1].w], [G.W - M], POS); c.le([cols[ncol - 1].x, cols[ncol - 1].w], [G.W - M])
  const wrapW = G.CW / ncol - 2 * padX
  const allRows = [s.header, ...s.rows]
  const rows = allRows.map((cells, i) => {
    const y = c.v(`row${i}.y`), h = c.v(`row${i}.h`)
    const ts = cells.map((txt, j) => {
      const t = c.text({ id: `c${i}_${j}`, text: txt, role: i === 0 ? 'label' : 'body', upper: i === 0, pref: i === 0 ? 24 : 34, min: i === 0 ? 13 : 16, wrapW, align: 'left', color: i === 0 ? T.accent : T.text })
      c.ge([t.x], [cols[j].x, padX]); c.le([t.x, t.w], [cols[j].x, cols[j].w, -padX]); c.eq([t.x], [cols[j].x, padX], POS)
      c.eq([t.y], [y, padY])
      c.ge([y, h], [t.y, t.h, padY]); c.eq([y, h], [t.y, t.h, padY], POS)
      return t
    })
    return { y, h, ts }
  })
  rows.forEach((r, i) => { if (i) c.eq([r.y], [rows[i - 1].y, rows[i - 1].h]) })
  c.tieFs(rows.flatMap((r) => r.ts))
  const first = rows[0], lastR = rows[rows.length - 1]
  c.ge([first.y], [M]); c.le([lastR.y, lastR.h], [G.H - M])
  const tableBox: BoxV = { x: cols[0].x, y: first.y, w: c.v('tw'), h: c.v('th') }
  c.eq([tableBox.w], [cols[ncol - 1].x, cols[ncol - 1].w, [-1, cols[0].x]]); c.eq([tableBox.h], [lastR.y, lastR.h, [-1, first.y]])
  anchorColumn(c, title, tableBox, tableBox, 40)
  c.solve()
  const elems: Elem[] = []
  if (title) elems.push(c.textElem(title, 0))
  const tb = c.out(tableBox), hb = { x: tb.x, y: first.y.value(), w: tb.w, h: first.h.value() }
  elems.push({ type: 'rect', id: 'thead', box: hb, fill: T.accentSoft, radius: 0, enter: 0.3, solid: false })
  let last = 0.3
  rows.forEach((r, i) => {
    last = i === 0 ? 0.3 : 0.6 + (i - 1) * 0.3
    if (i) { const y = r.y.value(); elems.push({ type: 'line', id: `rule${i}`, from: { x: tb.x, y }, to: { x: tb.x + tb.w, y }, color: T.cardStroke, width: 2, enter: last, solid: false, box: { x: tb.x, y: y - 1, w: tb.w, h: 2 } }) }
    r.ts.forEach((t) => elems.push(...c.tag(i, c.textElem(t, last))))
  })
  return { kind: 'table', elems, dur: duration(s, last), say: s.say }
}

function quote(s: S<'quote'>, m: Measurer): ResolvedScene {
  const c = new Ctx(m)
  const q = c.text({ id: 'quote', text: s.text, role: 'quote', weight: 'italic', pref: 68, min: 26, wrapW: G.CW * 0.72, align: ED() ? 'left' : 'center' })
  c.inside(q); if (ED()) c.eq([q.x], [M + 40], POS); else c.centerX(q, [G.W / 2])
  const by = s.by ? c.text({ id: 'by', text: s.by, role: 'label', upper: true, pref: 26, min: 15, wrapW: G.CW * 0.6, color: T.muted, align: ED() ? 'left' : 'center' }) : undefined
  if (by) { c.inside(by); if (ED()) c.eq([by.x], [q.x]); else c.centerX(by, [G.W / 2]); c.below(q, by, 26) }
  anchorColumn(c, undefined, q, by ?? q, 0)
  c.solve()
  const qb = c.out(q)
  const elems: Elem[] = [
    { type: 'rect', id: 'qbar', box: { x: qb.x - 44, y: qb.y, w: 8, h: qb.h }, fill: T.accent, radius: 4, enter: 0, solid: true },
    c.textElem(q, 0.15),
  ]
  if (by) elems.push(c.textElem(by, 0.7))
  return { kind: 'quote', elems, dur: duration(s, 0.7), say: s.say }
}


function image(s: S<'image'>, m: Measurer): ResolvedScene {
  const c = new Ctx(m)
  // No host installed (pure layout in tests or the browser before images load): assume 16:9. A host that cannot
  // read the file is a real error.
  const nat = IMAGE_SIZE ? IMAGE_SIZE(s.src) : { w: 16, h: 9 }
  if (!nat) throw new LayoutError(`line ${s.line} (image): cannot read image "${s.src}"`)
  const ratio = nat.w / nat.h
  const title = topTitle(c, 'ititle', s.title, 'center')
  const img = c.box('img'); c.inside(img); c.centerX(img, [G.W / 2])
  c.eq([img.w], [[ratio, img.h]]) // aspect preserved exactly
  c.eq([img.h], [G.H * 0.62], PREF)
  const cap = s.caption ? c.text({ id: 'icap', text: s.caption, role: 'caption', pref: 32, min: 18, wrapW: G.CW * 0.8, color: T.muted }) : undefined
  if (cap) { c.inside(cap); c.centerX(cap, [G.W / 2]); c.below(img, cap, 24) }
  anchorColumn(c, title, img, cap ?? img, 40)
  c.solve()
  const elems: Elem[] = []
  if (title) elems.push(c.textElem(title, 0))
  elems.push(c.imageElem('img', img, s.src, 0.1, 16))
  if (cap) elems.push(c.textElem(cap, 0.5))
  return { kind: 'image', elems, dur: duration(s, 0.5), say: s.say }
}

function chart(s: S<'chart'>, m: Measurer): ResolvedScene {
  const c = new Ctx(m), n = s.data.length
  const title = topTitle(c, 'chtitle', s.title, 'left')
  const area = c.box('area'); c.inside(area); c.eq([area.x], [M], POS); c.eq([area.x, area.w], [G.W - M], POS)
  const fmt = (v: number) => (Number.isInteger(v) ? String(v) : String(+v.toFixed(2))) + (s.unit ? (/^[%°]/.test(s.unit) ? s.unit : ` ${s.unit}`) : '')
  const elems: Elem[] = []
  if (s.chart === 'pie') {
    const total = s.data.reduce((a, d) => a + d.value, 0) || 1
    const pie = c.box('pie'); c.inside(pie); c.eq([pie.w], [pie.h]); c.eq([pie.x], [M + 40], POS); c.eq([pie.h], [G.H * 0.55], PREF)
    const legend = s.data.map((d, i) => c.text({ id: `leg${i}`, text: `${d.label}  ${Math.round(100 * d.value / total)}%`, role: 'body', pref: 34, min: 18, wrapW: G.CW * 0.45, align: 'left' }))
    c.tieFs(legend)
    legend.forEach((t, i) => { c.inside(t); c.rightOf(pie, t, 120, POS); if (i) c.below(legend[i - 1], t, 18) })
    c.eq([legend[0].y, legend[n - 1].y, legend[n - 1].h], [pie.y, pie.y, pie.h], POS) // legend block centred on the pie
    anchorColumn(c, title, pie, pie, 40)
    c.solve()
    if (title) elems.push(c.textElem(title, 0))
    const pb = c.out(pie), cx = pb.x + pb.w / 2, cy = pb.y + pb.h / 2, r = pb.w / 2
    elems.push({ type: 'rect', id: 'pie', box: pb, fill: 'transparent', radius: r, enter: 0.2, solid: true })
    let a = -Math.PI / 2, last = 0.2
    s.data.forEach((d, i) => {
      const a1 = a + 2 * Math.PI * d.value / total; last = 0.3 + i * 0.35
      elems.push({ type: 'arc', id: `slice${i}`, cx, cy, r: r - 4, a0: a, a1, fill: T.series[i % T.series.length], enter: last, solid: false, item: i, box: pb })
      const lb = c.out(legend[i]), sw = legend[i].fs.value() * 0.6
      elems.push({ type: 'rect', id: `sw${i}`, box: { x: lb.x - sw - 16, y: lb.y + (lb.h - sw) / 2, w: sw, h: sw }, fill: T.series[i % T.series.length], radius: 4, enter: last, solid: false, item: i })
      elems.push(...c.tag(i, c.textElem(legend[i], last)))
      a = a1
    })
    return { kind: 'chart', elems, dur: duration(s, last), say: s.say }
  }
  // bar and line share an axis area with labels below and values above
  const gap = 24, slotW = (G.CW - gap * (n - 1)) / n
  const labels = s.data.map((d, i) => c.text({ id: `lbl${i}`, text: d.label, role: 'caption', pref: 30, min: 16, wrapW: slotW }))
  const values = s.data.map((d, i) => c.text({ id: `val${i}`, text: fmt(d.value), role: 'label', pref: 26, min: 15, color: T.muted }))
  c.tieFs(labels); c.tieFs(values)
  const cols = s.data.map((_, i) => ({ x: c.v(`cx${i}`) }))
  // A value label is centred on its column and no wider than it (both required), so it can never reach a neighbouring
  // bar, point or label. Values that cannot fit at the minimum size are a LayoutError, not an overlap.
  cols.forEach((col, i) => { c.eq([col.x], [M + slotW / 2 + i * (slotW + gap)]); c.centerX(labels[i], [col.x], TIE); c.le([values[i].w], [slotW]); c.centerX(values[i], [col.x], REQ); c.inside(labels[i]); c.inside(values[i]) })
  for (let i = 1; i < n; i++) c.rightOf(labels[i - 1], labels[i], 8)
  const plot = c.box('plot'); c.inside(plot); c.eq([plot.x], [M]); c.eq([plot.w], [G.CW])
  c.ge([plot.h], [220]); c.eq([plot.h], [G.H * 0.5], PREF)
  labels.forEach((t) => c.below(plot, t, 14))
  // value strip sits above the plot with room for a point marker (r = 10) plus a gap; the verifier caught a 4 px overlap here once
  values.forEach((t) => { c.le([t.y, t.h], [plot.y, -22]); c.eq([t.y, t.h], [plot.y, -22], HINT) })
  const top: BoxV = { x: plot.x, y: values[0].y, w: plot.w, h: c.v('th') }
  c.eq([top.h], [plot.y, plot.h, [-1, values[0].y]])
  anchorColumn(c, title, top, labels[0], 30)
  c.solve()
  if (title) elems.push(c.textElem(title, 0))
  const pb = c.out(plot), maxV = s.max ?? Math.max(...s.data.map((d) => Math.abs(d.value)), 1e-9)
  const axisY = pb.y + pb.h
  elems.push({ type: 'line', id: 'axis', from: { x: pb.x, y: axisY }, to: { x: pb.x + pb.w, y: axisY }, color: T.cardStroke, width: 3, enter: 0.1, solid: false, box: { x: pb.x, y: axisY - 1, w: pb.w, h: 3 } })
  let last = 0.1
  if (s.chart === 'bar') {
    const barW = slotW * 0.62
    s.data.forEach((d, i) => {
      last = 0.3 + i * 0.25
      const h = pb.h * Math.max(0, Math.min(1, d.value / maxV)), cx = cols[i].x.value()
      elems.push({ type: 'rect', id: `bar${i}`, box: { x: cx - barW / 2, y: axisY - h, w: barW, h }, fill: T.series[0], radius: 8, enter: last, solid: true, item: i })
      const vb = c.out(values[i])
      elems.push(...c.tag(i, { ...c.textElem(values[i], last + 0.15), box: { ...vb, y: Math.max(vb.y, axisY - h - vb.h - 6) } })) // just above its bar, never above the reserved strip
      elems.push(...c.tag(i, c.textElem(labels[i], last)))
    })
  } else {
    const pts: Pt[] = s.data.map((d, i) => ({ x: cols[i].x.value(), y: axisY - pb.h * Math.max(0, Math.min(1, d.value / maxV)) }))
    last = 0.3 + (n - 1) * 0.25
    elems.push({ type: 'path', id: 'line', points: pts, color: T.series[0], width: 6, enter: 0.3, solid: false, box: pb })
    s.data.forEach((d, i) => {
      const t = 0.3 + i * 0.25, r = 10
      elems.push({ type: 'rect', id: `pt${i}`, box: { x: pts[i].x - r, y: pts[i].y - r, w: 2 * r, h: 2 * r }, fill: T.series[0], radius: r, enter: t, solid: true, item: i })
      const vb = c.out(values[i])
      elems.push(...c.tag(i, { ...c.textElem(values[i], t + 0.1), box: { ...vb, y: Math.max(vb.y, pts[i].y - r - vb.h - 6) } }))
      elems.push(...c.tag(i, c.textElem(labels[i], t)))
    })
  }
  return { kind: 'chart', elems, dur: duration(s, last), say: s.say }
}

function number(s: S<'number'>, m: Measurer): ResolvedScene {
  const c = new Ctx(m)
  const sfx = s.suffix ? (/^[%°]/.test(s.suffix) ? s.suffix : ' ' + s.suffix) : ''
  const fmtN = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: s.decimals ?? 0, maximumFractionDigits: s.decimals ?? 0 })
  const text = `${s.prefix ?? ''}${fmtN(s.value)}${sfx}`
  // the box must hold the widest value the count passes through (a countdown from 1,000 to 0 starts wide)
  const widest = [s.value, s.from ?? 0].map((v) => `${s.prefix ?? ''}${fmtN(v)}${sfx}`).sort((a, b) => b.length - a.length)[0]
  const big = c.text({ id: 'num', text: widest, role: 'display', pref: 220, min: 60, align: ED() ? 'left' : 'center' })
  void text
  c.inside(big); if (ED()) c.eq([big.x], [M], POS); else c.centerX(big, [G.W / 2])
  const lab = s.label ? c.text({ id: 'nlabel', text: s.label, role: 'subtitle', pref: 40, min: 20, wrapW: G.CW * (ED() ? 0.6 : 0.8), color: T.muted, align: ED() ? 'left' : 'center' }) : undefined
  if (lab) { c.inside(lab); if (ED()) c.eq([lab.x], [M], POS); else c.centerX(lab, [G.W / 2]); c.below(big, lab, 18) }
  anchorColumn(c, undefined, big, lab ?? big, 0)
  c.solve()
  const b = c.out(big)
  const dur = Math.max(duration(s, 0.6), 3.5)
  const span = s.over === 'scene' ? dur - 0.6 : s.over
  const elems: Elem[] = [{ type: 'number', id: 'num', box: b, value: s.value, from: s.from ?? 0, decimals: s.decimals ?? 0, prefix: s.prefix ?? '', suffix: sfx, size: big.fs.value(), font: big.spec.family!, weight: big.spec.weight!, color: T.text, enter: 0, solid: true, span, align: ED() ? 'left' : 'center', lineHeight: big.spec.lineHeight, enterDur: 0.8 }]
  if (lab) elems.push(c.textElem(lab, 0.6))
  return { kind: 'number', elems, dur, say: s.say }
}

function beat(s: S<'beat'>, m: Measurer): ResolvedScene {
  const c = new Ctx(m)
  const t = c.text({ id: 'beat', text: s.text, role: 'display', pref: 190, min: 48, wrapW: G.CW * 0.9 })
  c.inside(t); c.centerX(t, [G.W / 2]); c.centerY(t, [G.H / 2])
  c.solve()
  return { kind: 'beat', elems: [c.textElem(t, 0)], dur: Math.max(s.dur ?? 0, s.say ? duration(s, 0) : 2.2), say: s.say }
}


function tree(s: S<'tree'>, m: Measurer): ResolvedScene {
  const c = new Ctx(m), padX = 28, padY = 16, HGAP = 36, VGAP = 70
  const title = topTitle(c, 'trtitle', s.title, 'center')
  const nodes = s.nodes.map((n, i) => ({ ...n, box: c.box(`tnode${i}`), label: c.text({ id: `tlabel${i}`, text: n.label, role: 'strong', pref: 36, min: 18, wrapW: G.CW / 4 }), parent: -1, children: [] as number[] }))
  const stack: number[] = []
  nodes.forEach((n, i) => { while (stack.length > n.depth) stack.pop(); if (stack.length) { n.parent = stack[stack.length - 1]; nodes[n.parent].children.push(i) } stack.push(i) })
  c.sameFs(nodes.map((n) => n.label))
  const depth = Math.max(...nodes.map((n) => n.depth))
  const levels: number[][] = Array.from({ length: depth + 1 }, () => [])
  nodes.forEach((n, i) => levels[n.depth].push(i))
  nodes.forEach((n) => {
    // at least as tall as the label (required), no taller than needed (soft): see the note in flowCore
    c.inside(n.box); c.eq([n.box.w], [n.label.w, 2 * padX]); c.ge([n.box.h], [n.label.h, 2 * padY]); c.eq([n.box.h], [n.label.h, 2 * padY], POS)
    c.sameCenterX(n.label, n.box, REQ); c.sameCenterY(n.label, n.box, REQ)
  })
  // levels stack top-down; siblings left-to-right in document order; parent centred over its children
  levels.forEach((lv, d) => {
    lv.forEach((i, k) => { if (k) c.rightOf(nodes[lv[k - 1]].box, nodes[i].box, HGAP, HINT); if (d) { c.eq([nodes[i].box.y], [nodes[lv[0]].box.y], TIE) } })
    // a level clears EVERY node of the level above (node heights may differ now), and hugs the first one
    if (d) { const above = nodes[levels[d - 1][0]].box; for (const i of lv) { c.below(above, nodes[i].box, VGAP); for (const j of levels[d - 1].slice(1)) c.ge([nodes[i].box.y], [nodes[j].box.y, nodes[j].box.h, VGAP]) } }
    // nodes of one level share a height; levels differ, so one wrapped label does not stretch the whole tree
    lv.forEach((i, k) => { if (k) c.eq([nodes[i].box.h], [nodes[lv[0]].box.h], TIE) })
  })
  nodes.forEach((n) => { if (n.children.length) { const f = nodes[n.children[0]].box, l = nodes[n.children[n.children.length - 1]].box; c.eq([n.box.x, [0.5, n.box.w]], [[0.5, f.x], [0.5, l.x], [0.5, l.w]], POS) } })
  // level order must not cross: a node's children stay to the right of the previous sibling subtree (handled by document order within a level)
  const root = nodes[0].box, lastLv = levels[depth]
  c.centerX(root, [G.W / 2], POS)
  anchorColumn(c, title, root, nodes[lastLv[0]].box, 48)
  c.solve()
  const elems: Elem[] = []
  if (title) elems.push(c.textElem(title, 0))
  let last = 0
  nodes.forEach((n, i) => {
    last = 0.3 + n.depth * 0.45 + levels[n.depth].indexOf(i) * 0.12
    if (n.parent >= 0) {
      const p = c.out(nodes[n.parent].box), b = c.out(n.box)
      elems.push({ type: 'line', id: `tedge${i}`, from: { x: p.x + p.w / 2, y: p.y + p.h }, to: { x: b.x + b.w / 2, y: b.y }, color: T.cardStroke, width: 3, enter: last - 0.1, solid: false, item: i, box: { x: Math.min(p.x + p.w / 2, b.x + b.w / 2), y: p.y + p.h, w: Math.abs(b.x + b.w / 2 - p.x - p.w / 2) + 1, h: Math.max(1, b.y - p.y - p.h) } })
    }
    elems.push(...c.tag(i, c.rectElem(`tnode${i}`, n.box, last, { fill: n.depth === 0 ? T.accentSoft : T.node, radius: R(14), solid: true, ring: true }), c.textElem(n.label, last, false)))
  })
  return { kind: 'tree', elems, dur: duration(s, last), say: s.say }
}

function cells(s: S<'cells'>, m: Measurer): ResolvedScene {
  const c = new Ctx(m), n = s.values.length, gap = 10, pad = 22
  const title = topTitle(c, 'cetitle', s.title, 'center')
  const row = s.layout === 'array'
  const vals = s.values.map((v, i) => c.text({ id: `cval${i}`, text: v || ' ', role: 'mono', weight: '600', pref: 44, min: 18 }))
  c.tieFs(vals)
  const boxes = vals.map((_, i) => c.box(`cell${i}`))
  // one shared cell size: arrays are square, stacks are as wide as their widest value
  const cw = c.v('cw'), ch = c.v('ch')
  if (row) c.eq([ch], [cw])
  boxes.forEach((b, i) => {
    c.inside(b); c.eq([b.w], [cw]); c.eq([b.h], [ch])
    c.ge([cw], [vals[i].w, 2 * pad]); c.ge([ch], [vals[i].h, 2 * pad])
    c.sameCenterX(vals[i], b, REQ); c.sameCenterY(vals[i], b, REQ)
    if (i) { if (row) { c.rightOf(boxes[i - 1], b, gap, POS); c.eq([b.y], [boxes[0].y]) } else { c.below(boxes[i - 1], b, gap); c.eq([b.x], [boxes[0].x]) } }
  })
  c.eq([cw], [row ? Math.min(150, (G.CW - gap * (n - 1)) / n) : 360], PREF)
  c.eq([ch], [row ? cw : Math.min(110, (G.H * 0.6 - gap * (n - 1)) / n)], PREF)
  const idx = s.indexed ? vals.map((_, i) => c.text({ id: `cidx${i}`, text: String(i), role: 'label', pref: 22, min: 12, color: T.muted })) : []
  if (idx.length) c.tieFs(idx)
  idx.forEach((t, i) => { c.inside(t); if (row) { c.sameCenterX(t, boxes[i], REQ); c.below(boxes[i], t, 8) } else { c.sameCenterY(t, boxes[i], REQ); c.rightOf(boxes[i], t, 12, POS) } })
  const first = boxes[0], lastB = boxes[n - 1]
  const group: BoxV = { x: first.x, y: first.y, w: c.v('gw'), h: c.v('gh') }
  c.eq([group.w], [lastB.x, lastB.w, [-1, first.x]]); c.eq([group.h], [lastB.y, lastB.h, [-1, first.y]])
  c.centerX(group, [G.W / 2], POS)
  anchorColumn(c, title, group, idx.length && row ? idx[0] : group, 60)
  c.solve()
  const elems: Elem[] = []
  if (title) elems.push(c.textElem(title, 0))
  let last = 0
  boxes.forEach((b, i) => {
    last = 0.3 + i * 0.12
    const hi = s.highlight.includes(i + 1)
    elems.push(...c.tag(i, c.rectElem(`cell${i}`, b, last, { fill: hi ? T.accentSoft : T.card, stroke: hi ? T.accent : T.cardStroke, radius: R(10), solid: true }), c.textElem(vals[i], last, false)))
    if (idx[i]) elems.push(...c.tag(i, c.textElem(idx[i], last)))
  })
  return { kind: 'cells', elems, dur: duration(s, last), say: s.say }
}


function slate(s: S<'slate'>, m: Measurer): ResolvedScene {
  const c = new Ctx(m)
  const t = c.text({ id: 'slate', text: s.text, role: 'mono', upper: true, tracking: 0.12, pref: 40, min: 20, wrapW: G.CW * 0.9, color: T.text })
  c.inside(t); c.centerX(t, [G.W / 2])
  const sub = s.sub ? c.text({ id: 'slatesub', text: s.sub, role: 'mono', tracking: 0.06, pref: 26, min: 16, wrapW: G.CW * 0.8, color: T.muted }) : undefined
  if (sub) { c.inside(sub); c.centerX(sub, [G.W / 2]); c.below(t, sub, 18) }
  anchorColumn(c, undefined, t, sub ?? t, 0)
  c.solve()
  const tb = c.out(t), ruleW = Math.min(G.CW * 0.5, tb.w + 160), y1 = tb.y - 28, y2 = (sub ? c.out(sub) : tb).y + (sub ? c.out(sub) : tb).h + 28
  const rule = (id: string, y: number, enter: number): Elem => ({ type: 'line', id, from: { x: G.W / 2 - ruleW / 2, y }, to: { x: G.W / 2 + ruleW / 2, y }, color: T.cardStroke, width: 2, enter, solid: false, box: { x: G.W / 2 - ruleW / 2, y: y - 1, w: ruleW, h: 2 } })
  const elems: Elem[] = [rule('rule1', y1, 0), c.textElem(t, 0.15), rule('rule2', y2, 0.3)]
  if (sub) elems.push(c.textElem(sub, 0.4))
  return { kind: 'slate', elems, dur: Math.max(duration(s, 0.4), 2.6), say: s.say }
}

function reveal(s: S<'reveal'>, m: Measurer): ResolvedScene {
  const c = new Ctx(m)
  const t = c.text({ id: 'reveal', text: s.text, role: 'mono', weight: '600', tracking: 0.04, pref: 76, min: 28, wrapW: G.CW * 0.86, align: ED() ? 'left' : 'center' })
  c.inside(t); if (ED()) c.eq([t.x], [M], POS); else c.centerX(t, [G.W / 2])
  const sub = s.sub ? c.text({ id: 'revealsub', text: s.sub, role: 'subtitle', pref: 36, min: 18, wrapW: G.CW * (ED() ? 0.7 : 0.8), color: T.muted, align: ED() ? 'left' : 'center' }) : undefined
  if (sub) { c.inside(sub); if (ED()) c.eq([sub.x], [M], POS); else c.centerX(sub, [G.W / 2]); c.below(t, sub, 26) }
  anchorColumn(c, undefined, t, sub ?? t, 0)
  c.solve()
  const chars = s.text.length, span = Math.max(1.2, Math.min(6, chars * 0.055))
  const dur = Math.max(duration(s, span + 0.4), span + 1.6)
  const elems: Elem[] = [{ ...c.textElem(t, 0), span }]
  if (sub) elems.push(c.textElem(sub, span + 0.3))
  return { kind: 'reveal', elems, dur, say: s.say }
}

function dialogue(s: S<'dialogue'>, m: Measurer): ResolvedScene {
  const c = new Ctx(m), pad = 26, gap = 22, maxW = G.CW * 0.62
  const title = topTitle(c, 'dtitle', s.title, 'center')
  const speakers = [...new Set(s.lines.map((l) => l.speaker))]
  const rows = s.lines.map((l, i) => {
    const side = speakers.indexOf(l.speaker) % 2 // 0 left, 1 right
    const name = c.text({ id: `dname${i}`, text: l.speaker, role: 'label', upper: true, pref: 22, min: 13, color: side ? T.accent2 : T.accent, align: 'left' })
    const txt = c.text({ id: `dtext${i}`, text: l.text, role: 'body', pref: 36, min: 18, wrapW: maxW - 2 * pad, align: 'left' })
    const b = c.box(`dbubble${i}`)
    c.inside(b); c.inside(name)
    c.within(txt, b, pad); c.eq([txt.x], [b.x, pad]); c.eq([txt.y], [b.y, pad]); c.eq([b.x, b.w], [txt.x, txt.w, pad]); c.eq([b.y, b.h], [txt.y, txt.h, pad])
    if (side === 0) c.eq([b.x], [M], POS); else c.eq([b.x, b.w], [G.W - M], POS)
    c.eq([name.x], [b.x, 6]); c.below(name, b, 4)
    return { side, name, txt, b }
  })
  c.tieFs(rows.map((r) => r.txt)); c.tieFs(rows.map((r) => r.name))
  rows.forEach((r, i) => { if (i) c.below(rows[i - 1].b, r.name, gap) })
  anchorColumn(c, title, rows[0].name, rows[rows.length - 1].b, 40)
  c.solve()
  const elems: Elem[] = []
  if (title) elems.push(c.textElem(title, 0))
  let last = 0
  rows.forEach((r, i) => {
    last = 0.4 + i * 0.5
    elems.push(...c.tag(i, c.textElem(r.name, last), c.rectElem(`dbubble${i}`, r.b, last, { fill: r.side ? T.accentSoft : T.card, radius: R(18), solid: true, ring: true }), c.textElem(r.txt, last, false)))
  })
  return { kind: 'dialogue', elems, dur: duration(s, last), say: s.say }
}

export class LayoutError extends Error {}

const HINTS: Record<Scene['kind'], string> = {
  title: 'shorten the title or subtitle', compare: 'use fewer rows or shorter cells', flow: 'use fewer nodes or shorter labels (max ~4 nodes with long names)',
  zoom: 'shorten the note', callout: 'shorten the text', list: 'use fewer or shorter items', equation: 'shorten the expression', timeline: 'use fewer events or shorter labels',
  beat: 'use a shorter phrase', slate: 'shorten the slate', reveal: 'shorten the text', dialogue: 'use fewer or shorter lines', tree: 'use fewer nodes per level or shorter labels', cells: 'use fewer or shorter cells', image: 'use a smaller caption', chart: 'use fewer bars, shorter labels, smaller values or a shorter unit', number: 'use a shorter label',
  steps: 'use fewer or shorter steps', grid: 'use fewer cards or shorter text', code: 'use fewer or shorter lines (split into two code blocks)', table: 'use fewer columns or rows, or shorter cells', quote: 'shorten the quote',
}

/** In a frame taller than wide, rows that run left to right hold less; say what does fit. */
const NARROW_HINTS: Partial<Record<Scene['kind'], string>> = {
  flow: 'a portrait frame holds a row of about 3 nodes with short labels; use 3 nodes, or `steps` for a longer sequence',
}

export function layoutAll(scenes: Scene[], m: Measurer, meta: DocMeta = DEFAULT_META): ResolvedScene[] {
  const size = ASPECTS[meta.aspect]
  G.W = size.w; G.H = size.h; G.CW = size.w - 2 * M
  T = (meta.style && STYLES[meta.style]) || THEMES[meta.theme]
  if (meta.accent) T = withAccent(T, meta.accent, meta.theme !== 'light' && !['paper', 'kids'].includes(meta.style ?? ''))
  DOC_SCRIPT = scriptOfLang(meta.lang)
  COMP = meta.composition ?? 'editorial'
  const savedIcons = ICONS
  if (meta.icons === false) ICONS = undefined
  try { return layoutScenes(scenes, m, meta) } finally { ICONS = savedIcons }
}

function layoutScenes(scenes: Scene[], m: Measurer, meta: DocMeta): ResolvedScene[] {
  let lastFlow: FlowScene | undefined
  return scenes.map((s) => {
    try {
      const r = layoutOne(s, lastFlow, (f) => { lastFlow = f }, m)
      // Background as a (non-solid) element so every target paints the theme without knowing about themes.
      const bg: RectElem = { type: 'rect', id: 'bg', box: { x: -4 * G.W, y: -4 * G.H, w: 9 * G.W, h: 9 * G.H }, fill: T.bg, radius: 0, enter: -1, solid: false }
      const drift = r.camera || !meta.camera || meta.camera === 'static' ? undefined
        : meta.camera === 'push' ? { from: 1, to: 1.035 } : meta.camera === 'pull' ? { from: 1.035, to: 1 } : { from: 1.015, to: 1.03 }
      const sfx: ResolvedScene['sfx'] = meta.sfx === false ? [] : s.kind === 'beat' ? [{ at: 0.05, kind: 'hit' }] : []
      return { ...r, estDur: EST.get(s), elems: [bg, ...r.elems], segments: s.segments, size: { w: G.W, h: G.H }, theme: meta.theme, background: meta.background ?? 'soft', palette: T, drift, look: meta.look, focusStyle: meta.focus, sfx }
    }
    catch (e) {
      if (e instanceof Error && /unsatisfiable/.test(e.message))
        throw new LayoutError(`line ${s.line} (${s.kind}): content cannot fit on screen even at minimum font size; ${(G.W < G.H && NARROW_HINTS[s.kind]) || HINTS[s.kind]}`)
      throw e
    }
  })
}

function layoutOne(s: Scene, lastFlow: FlowScene | undefined, setFlow: (f: FlowScene) => void, m: Measurer): ResolvedScene {
  {
    switch (s.kind) {
      case 'title': return title(s, m)
      case 'compare': return compare(s, m)
      case 'flow': setFlow(s); return flow(s, m)
      case 'zoom': return zoom(s, lastFlow, m)
      case 'callout': return callout(s, m)
      case 'list': return list(s, m)
      case 'equation': return equation(s, m)
      case 'timeline': return timeline(s, m)
      case 'steps': return steps(s, m)
      case 'grid': return grid(s, m)
      case 'code': return code(s, m)
      case 'table': return table(s, m)
      case 'quote': return quote(s, m)
      case 'image': return image(s, m)
      case 'chart': return chart(s, m)
      case 'number': return number(s, m)
      case 'beat': return beat(s, m)
      case 'tree': return tree(s, m)
      case 'cells': return cells(s, m)
      case 'slate': return slate(s, m)
      case 'reveal': return reveal(s, m)
      case 'dialogue': return dialogue(s, m)
    }
  }
}
