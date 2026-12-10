// ---------- DSL AST ----------
/** One spoken unit. `item` links it to the item it talks about (0-based), undefined = scene intro. */
export interface Segment { text: string; item?: number; /** extra silence before this clip (from `...` in narration) */ pauseBefore?: number; /** voice spec overriding the scene voice (dialogue) */ voice?: string }
export type TransitionKind = 'cut' | 'morph' | 'pan'
export interface SceneBase {
  /** full narration (intro + item narrations joined), used for TTS fallback and captions */
  say?: string
  /** narration split per item, from `- item :: spoken sentence` lines; enables reveal and highlight in sync with speech */
  segments?: Segment[]
  dur?: number
  /** how to arrive at this scene from the previous one (default from the `transitions:` header, else cut) */
  transition?: { kind: TransitionKind; duration?: number }
  line: number
}
export interface TitleScene extends SceneBase { kind: 'title'; text: string; sub?: string }
export interface CompareScene extends SceneBase { kind: 'compare'; left: string; right: string; rows: [string, string][] }
export interface FlowScene extends SceneBase { kind: 'flow'; nodes: string[]; title?: string; /** per-node narration, parallel to nodes (null = none) */ nodeSay?: (string | null)[] }
export interface ZoomScene extends SceneBase { kind: 'zoom'; target: string; note?: string }
export interface CalloutScene extends SceneBase { kind: 'callout'; text: string; title?: string }
export interface ListScene extends SceneBase { kind: 'list'; title: string; items: string[] }
export interface EquationScene extends SceneBase { kind: 'equation'; expr: string; caption?: string }
export interface TimelineScene extends SceneBase { kind: 'timeline'; title?: string; events: { when: string; label: string }[] }
export interface StepsScene extends SceneBase { kind: 'steps'; title?: string; items: { title: string; body?: string }[] }
export interface GridScene extends SceneBase { kind: 'grid'; title?: string; cards: { title: string; body?: string }[] }
export interface CodeScene extends SceneBase { kind: 'code'; title?: string; lines: string[]; highlight: number[]; lang?: string }
export interface TableScene extends SceneBase { kind: 'table'; title?: string; header: string[]; rows: string[][] }
export interface QuoteScene extends SceneBase { kind: 'quote'; text: string; by?: string }
export interface ImageScene extends SceneBase { kind: 'image'; src: string; title?: string; caption?: string }
export interface ChartScene extends SceneBase { kind: 'chart'; chart: 'bar' | 'line' | 'pie'; title?: string; unit?: string; max?: number; data: { label: string; value: number }[] }
export interface NumberScene extends SceneBase { kind: 'number'; value: number; from?: number; prefix?: string; suffix?: string; label?: string; decimals?: number; /** seconds the count takes (default: the entrance); `over: scene` = the whole scene */ over?: number | 'scene' }
/** Hierarchy: items with 2-space indentation per level. */
export interface TreeScene extends SceneBase { kind: 'tree'; title?: string; nodes: { label: string; depth: number }[] }
/** Row (array) or column (stack) of cells, optional index labels and highlighted cells. */
export interface CellsScene extends SceneBase { kind: 'cells'; layout: 'array' | 'stack'; title?: string; values: string[]; highlight: number[]; indexed: boolean }
/** Location card: "INT. DATACENTER — 23:59:58". */
export interface SlateScene extends SceneBase { kind: 'slate'; text: string; sub?: string }
/** Text typed out character by character over the scene. */
export interface RevealScene extends SceneBase { kind: 'reveal'; text: string; sub?: string }
/** Two or more speakers, alternating bubbles; each line is spoken by its speaker's voice. */
export interface DialogueScene extends SceneBase { kind: 'dialogue'; title?: string; lines: { speaker: string; text: string }[] }
/** One word or short phrase, full screen, briefly: a hook or a punchline. */
export interface BeatScene extends SceneBase { kind: 'beat'; text: string }
export type Scene = TitleScene | CompareScene | FlowScene | ZoomScene | CalloutScene | ListScene | EquationScene | TimelineScene
  | StepsScene | GridScene | CodeScene | TableScene | QuoteScene | ImageScene | ChartScene | NumberScene | BeatScene | TreeScene | CellsScene | SlateScene | RevealScene | DialogueScene

// ---------- Document header ----------
export type ThemeName = 'dark' | 'light'
export type Aspect = '16:9' | '9:16' | '1:1' | '2.39:1'
export type Background = 'plain' | 'soft' | 'grid' | 'dots'
export type CameraDrift = 'static' | 'push' | 'pull' | 'breathe'
export type Look = 'clean' | 'film'
export type FocusStyle = 'dim' | 'blur'
export type Composition = 'editorial' | 'centered'
export interface DocMeta { theme: ThemeName; aspect: Aspect; /** named accent (amber, coral, teal, sky, lime, rose, violet, mono) or #hex */ accent?: string; /** editorial (default): left-anchored, asymmetric; centered: symmetric */ composition?: Composition; /** slow camera drift on every non-zoom scene */ camera?: CameraDrift; /** film: vignette + grain */ look?: Look; /** how non-spoken items recede during sync */ focus?: FocusStyle; /** music bed mood; none = silent */ music?: 'none' | 'tense' | 'warm' | 'epic' | 'calm'; /** sound effects on pans and beats */ sfx?: boolean; /** speaker → voice spec for dialogue, e.g. { Ana: 'kokoro:af_heart' } */ voices?: Record<string, string>; /** style playbook name from STYLES; overrides theme */ style?: string; background?: Background; icons?: boolean; /** default transition between consecutive scenes */ transitions?: TransitionKind; lang?: string; voice?: string; font?: string; /** raw `param:` header lines, e.g. `hops = 3 [2..5] step 1` (explorable mode, see src/targets/params.ts) */ params?: string[] }
export interface Document { meta: DocMeta; scenes: Scene[] }
export const ASPECTS: Record<Aspect, { w: number; h: number }> = { '16:9': { w: 1920, h: 1080 }, '9:16': { w: 1080, h: 1920 }, '1:1': { w: 1080, h: 1080 }, '2.39:1': { w: 1920, h: 804 } }
export const DEFAULT_META: DocMeta = { theme: 'dark', aspect: '16:9' }

// ---------- Resolved layout (render-target independent) ----------
export interface Box { x: number; y: number; w: number; h: number }
export interface Pt { x: number; y: number }

interface ElemBase {
  id: string; box: Box; enter: number; solid: boolean
  /** entrance duration in seconds (default ENTER_DUR); headlines settle slower than details */
  enterDur?: number
  /** index of the DSL item this element belongs to; sync uses it to time reveals and highlights */
  item?: number
  /** [t0, t1] scene-relative window while this item is being spoken about; others are dimmed */
  focus?: [number, number]
}
export interface TextElem extends ElemBase { type: 'text'; lines: string[]; size: number; font: string; weight: string; color: string; align: 'left' | 'center'; /** letter spacing in em */ tracking?: number; /** line height multiplier (default 1.25) */ lineHeight?: number; /** typewriter: characters revealed over `span` seconds after `enter` */ span?: number }
export interface RectElem extends ElemBase { type: 'rect'; fill: string; stroke?: string; radius: number; /** draw an accent ring while this item is being spoken about */ focusRing?: boolean }
export interface ArrowElem extends ElemBase { type: 'arrow'; from: Pt; to: Pt; color: string }
export interface LineElem extends ElemBase { type: 'line'; from: Pt; to: Pt; color: string; width: number }
/** Raster or SVG image (data URI or absolute path); drawn to fill `box` (layout already preserved the aspect). */
export interface ImageElem extends ElemBase { type: 'image'; src: string; radius: number }
/** Animated number: counts from `from` to `value` during its entrance. Box fits the final text. */
export interface NumberElem extends ElemBase { type: 'number'; value: number; from: number; decimals: number; prefix: string; suffix: string; size: number; font: string; weight: string; color: string; align?: 'left' | 'center'; lineHeight?: number; /** seconds over which the value animates (default entrance) */ span?: number }
/** Polyline revealed along its length. */
export interface PathElem extends ElemBase { type: 'path'; points: Pt[]; color: string; width: number }
/** Pie slice, swept during entrance. Angles in radians. */
export interface ArcElem extends ElemBase { type: 'arc'; cx: number; cy: number; r: number; a0: number; a1: number; fill: string }
export type Elem = TextElem | RectElem | ArrowElem | LineElem | ImageElem | NumberElem | PathElem | ArcElem

export interface Camera { x: number; y: number; scale: number }
export interface CameraMove { from: Camera; to: Camera; t0: number; t1: number }

export interface ResolvedScene {
  kind: Scene['kind']
  elems: Elem[]
  dur: number
  /** Narrated length estimated before any speech exists; for display only (`check`). `dur` stays the conservative
   *  floor that layout and motion are built on, so a real clip shorter than the estimate never leaves dead air. */
  estDur?: number
  say?: string
  camera?: CameraMove
  /** narration clip, starts at FADE seconds into the scene; cues are clip-relative, one per segment */
  audio?: { file: string; dur: number; cues?: { item?: number; start: number; end: number; text: string }[] }
  segments?: Segment[]
  /** frame size for this document (default 1920x1080); targets should size canvases from this */
  size?: { w: number; h: number }
  theme?: ThemeName
  background?: Background
  /** transition INTO the next scene, planned by core/transitions.ts; absent = cut */
  transition?: SceneTransition
  /** resolved palette (style playbook or theme); targets paint backgrounds from this */
  palette?: Theme
  /** slow camera scale over the scene (multiplies the scene camera); similarity transform, so safe */
  drift?: { from: number; to: number }
  look?: Look
  focusStyle?: FocusStyle
  /** sound cues for the mixer, scene-relative seconds */
  sfx?: { at: number; kind: 'whoosh' | 'hit' | 'tick' }[]
}
/** A certified motion segment between this scene's last frame and the next scene's first frame. */
export interface SceneTransition {
  kind: Exclude<TransitionKind, 'cut'>
  duration: number
  /** MotionPlan from verify.ts (kept untyped here to avoid a type cycle); JSON-serializable */
  plan: unknown
  /** 'simultaneous' | 'sequenced' | 'fade-sequenced' | 'pan' */
  mode: string
  /** identities carried across (for the report) */
  shared: string[]
  /** true when the planner had to hide elements to relocate them (continuity interrupted) */
  warning?: string
}

export const W = 1920
export const H = 1080
export const MARGIN = 96

export interface Theme { bg: string; bg2: string; text: string; muted: string; accent: string; /** contrast hue for the 'other side' (compare right, dialogue B) */ accent2: string; accentSoft: string; card: string; cardStroke: string; node: string; /** text face (default Inter) */ sans?: string; /** display face for big moments (default Fraunces) */ display?: string; serif: string; mono: string; /** categorical series colours for charts */ series: string[]; /** corner radius scale, 1 = default */ round?: number }
export const THEME: Theme = {
  bg: '#0f1012', bg2: '#1b1c20', text: '#f3f2ef', accent2: '#5ec2ff', muted: '#9a9ca4', accent: '#ffb454', accentSoft: '#3a2d1b',
  card: '#1a1b1f', cardStroke: '#2b2c32', node: '#222328', serif: 'Fraunces, Georgia, serif', mono: '"JetBrains Mono", Menlo, monospace',
  series: ['#ffb454', '#5ec2ff', '#3ecf8e', '#ff6b8a', '#c9a1ff', '#f5f0a3'],
}
/** Style playbooks: a whole palette + font choice, picked by the `style:` header. `theme:` still picks dark/light when no style is set. */
export const STYLES: Record<string, Theme> = {
  chalk: { bg: '#1d2b24', bg2: '#243529', text: '#f3efe4', muted: '#b9c3b6', accent: '#f2c94c', accent2: '#8fd3a8', accentSoft: '#3a4a33', card: '#26352c', cardStroke: '#3d4f44', node: '#2c3f34', serif: 'Georgia, serif', mono: 'Menlo, monospace', sans: '"Chalkboard SE", "Comic Sans MS", Inter, sans-serif', display: '"Chalkboard SE", "Comic Sans MS", Inter, sans-serif', series: ['#f2c94c', '#8fd3a8', '#f38ba8', '#9fd0f5', '#f7b267', '#d7c3ff'], round: 0.6 },
  paper: { bg: '#faf6ee', bg2: '#f1ebdf', text: '#2b2a28', muted: '#6b6760', accent: '#b3542e', accent2: '#2f6f73', accentSoft: '#f4e2d6', card: '#ffffff', cardStroke: '#e1d9c8', node: '#ece2cf', serif: '"Iowan Old Style", Georgia, serif', mono: 'Menlo, monospace', sans: 'Fraunces, "Iowan Old Style", Georgia, serif', series: ['#b3542e', '#2f6f73', '#8a6d2f', '#6b4c9a', '#3d7a3d', '#a63d57'], round: 0.4 },
  neon: { bg: '#0a0a14', bg2: '#12122a', text: '#eef2ff', muted: '#8f97c2', accent: '#22d3ee', accent2: '#f472b6', accentSoft: '#0f2f3a', card: '#12142a', cardStroke: '#26305a', node: '#141a3a', serif: 'Georgia, serif', mono: 'Menlo, monospace', series: ['#22d3ee', '#f472b6', '#a3e635', '#fbbf24', '#a78bfa', '#fb7185'], round: 1.2 },
  kids: { bg: '#fff8e6', bg2: '#fff1cc', text: '#2d2a4a', muted: '#645f82', accent: '#e0453f', accent2: '#1f9e93', accentSoft: '#ffe3e3', card: '#ffffff', cardStroke: '#ffd6a5', node: '#ffe0d6', serif: 'Georgia, serif', mono: 'Menlo, monospace', sans: '"Avenir Next Rounded", "Arial Rounded MT Bold", Inter, sans-serif', display: '"Avenir Next Rounded", "Arial Rounded MT Bold", Inter, sans-serif', series: ['#ff6b6b', '#4ecdc4', '#ffd93d', '#6a4c93', '#95e06c', '#ff9f1c'], round: 1.6 },
}
/** Named accents usable in any theme via the `accent:` header. [accent, accent2] per theme. */
export const ACCENTS: Record<string, { dark: [string, string]; light: [string, string] }> = {
  amber: { dark: ['#ffb454', '#5ec2ff'], light: ['#b45309', '#0e7490'] },
  coral: { dark: ['#ff7a59', '#5ec2ff'], light: ['#c2410c', '#0e7490'] },
  teal: { dark: ['#3ed6c4', '#ffb454'], light: ['#0f766e', '#b45309'] },
  sky: { dark: ['#5ec2ff', '#ffb454'], light: ['#1d4ed8', '#b45309'] },
  lime: { dark: ['#b6e35c', '#ff7a59'], light: ['#4d7c0f', '#c2410c'] },
  rose: { dark: ['#ff6b8a', '#3ed6c4'], light: ['#be123c', '#0f766e'] },
  violet: { dark: ['#c9a1ff', '#ffb454'], light: ['#6d28d9', '#b45309'] },
  mono: { dark: ['#f3f2ef', '#9a9ca4'], light: ['#1a1a18', '#5f5f5c'] },
}
const hexToRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
const rgbToHex = (c: number[]) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')
/** Blend `fg` over `bg` at `a` (0..1) → hex. Used to derive a soft tint of an accent. */
export const blend = (fg: string, bg: string, a: number) => rgbToHex(hexToRgb(fg).map((f, i) => f * a + hexToRgb(bg)[i] * (1 - a)))
/** A theme re-coloured with a named accent or an arbitrary #hex (accent2 stays unless named). */
export function withAccent(t: Theme, name: string, dark: boolean): Theme {
  const named = ACCENTS[name]
  const [accent, accent2] = named ? named[dark ? 'dark' : 'light'] : [name, t.accent2]
  const accentSoft = blend(accent, t.bg, dark ? 0.22 : 0.16)
  return { ...t, accent, accent2, accentSoft, series: [accent, accent2, ...t.series.filter((c) => c !== accent && c !== accent2)] }
}
export const THEMES: Record<ThemeName, Theme> = {
  dark: THEME,
  light: { bg: '#f7f6f3', bg2: '#ecebe6', text: '#1a1a18', muted: '#5f5f5c', accent: '#c2410c', accent2: '#0e7490', accentSoft: '#f6e3d6', card: '#ffffff', cardStroke: '#e2e0da', node: '#e6e2d8', serif: THEME.serif, mono: THEME.mono, series: ['#c2410c', '#0e7490', '#1f9e7a', '#b7791f', '#7c4fd6', '#d1434f'] },
}
