// ---------- DSL AST ----------
/** One spoken unit. `item` links it to the item it talks about (0-based), undefined = scene intro. */
export interface Segment { text: string; item?: number; /** extra silence before this clip (from `...` in narration) */ pauseBefore?: number }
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
export interface NumberScene extends SceneBase { kind: 'number'; value: number; from?: number; prefix?: string; suffix?: string; label?: string; decimals?: number }
/** Hierarchy: items with 2-space indentation per level. */
export interface TreeScene extends SceneBase { kind: 'tree'; title?: string; nodes: { label: string; depth: number }[] }
/** Row (array) or column (stack) of cells, optional index labels and highlighted cells. */
export interface CellsScene extends SceneBase { kind: 'cells'; layout: 'array' | 'stack'; title?: string; values: string[]; highlight: number[]; indexed: boolean }
/** One word or short phrase, full screen, briefly: a hook or a punchline. */
export interface BeatScene extends SceneBase { kind: 'beat'; text: string }
export type Scene = TitleScene | CompareScene | FlowScene | ZoomScene | CalloutScene | ListScene | EquationScene | TimelineScene
  | StepsScene | GridScene | CodeScene | TableScene | QuoteScene | ImageScene | ChartScene | NumberScene | BeatScene | TreeScene | CellsScene

// ---------- Document header ----------
export type ThemeName = 'dark' | 'light'
export type Aspect = '16:9' | '9:16' | '1:1'
export type Background = 'plain' | 'soft' | 'grid' | 'dots'
export interface DocMeta { theme: ThemeName; aspect: Aspect; /** style playbook name from STYLES; overrides theme */ style?: string; background?: Background; icons?: boolean; /** default transition between consecutive scenes */ transitions?: TransitionKind; lang?: string; voice?: string; font?: string; /** raw `param:` header lines, e.g. `hops = 3 [2..5] step 1` (explorable mode, see src/targets/params.ts) */ params?: string[] }
export interface Document { meta: DocMeta; scenes: Scene[] }
export const ASPECTS: Record<Aspect, { w: number; h: number }> = { '16:9': { w: 1920, h: 1080 }, '9:16': { w: 1080, h: 1920 }, '1:1': { w: 1080, h: 1080 } }
export const DEFAULT_META: DocMeta = { theme: 'dark', aspect: '16:9' }

// ---------- Resolved layout (render-target independent) ----------
export interface Box { x: number; y: number; w: number; h: number }
export interface Pt { x: number; y: number }

interface ElemBase {
  id: string; box: Box; enter: number; solid: boolean
  /** index of the DSL item this element belongs to; sync uses it to time reveals and highlights */
  item?: number
  /** [t0, t1] scene-relative window while this item is being spoken about; others are dimmed */
  focus?: [number, number]
}
export interface TextElem extends ElemBase { type: 'text'; lines: string[]; size: number; font: string; weight: string; color: string; align: 'left' | 'center' }
export interface RectElem extends ElemBase { type: 'rect'; fill: string; stroke?: string; radius: number }
export interface ArrowElem extends ElemBase { type: 'arrow'; from: Pt; to: Pt; color: string }
export interface LineElem extends ElemBase { type: 'line'; from: Pt; to: Pt; color: string; width: number }
/** Raster or SVG image (data URI or absolute path); drawn to fill `box` (layout already preserved the aspect). */
export interface ImageElem extends ElemBase { type: 'image'; src: string; radius: number }
/** Animated number: counts from `from` to `value` during its entrance. Box fits the final text. */
export interface NumberElem extends ElemBase { type: 'number'; value: number; from: number; decimals: number; prefix: string; suffix: string; size: number; font: string; weight: string; color: string }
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

export interface Theme { bg: string; bg2: string; text: string; muted: string; accent: string; accentSoft: string; card: string; cardStroke: string; node: string; /** UI font stack (default Helvetica/Arial) */ sans?: string; serif: string; mono: string; /** categorical series colours for charts */ series: string[]; /** corner radius scale, 1 = default */ round?: number }
export const THEME: Theme = {
  bg: '#0f1117', bg2: '#161a26', text: '#e8eaf0', muted: '#9aa3b5', accent: '#5b8def', accentSoft: '#22304f',
  card: '#181b25', cardStroke: '#2a2f3f', node: '#1c2740', serif: 'Georgia, "Times New Roman", serif', mono: 'Menlo, "SF Mono", monospace',
  series: ['#5b8def', '#e0a458', '#5ec8a7', '#e06c75', '#b48ef0', '#56b6c2'],
}
/** Style playbooks: a whole palette + font choice, picked by the `style:` header. `theme:` still picks dark/light when no style is set. */
export const STYLES: Record<string, Theme> = {
  chalk: { bg: '#1d2b24', bg2: '#243529', text: '#f3efe4', muted: '#b9c3b6', accent: '#f2c94c', accentSoft: '#3a4a33', card: '#26352c', cardStroke: '#3d4f44', node: '#2c3f34', serif: 'Georgia, serif', mono: 'Menlo, monospace', sans: '"Chalkboard SE", "Comic Sans MS", "Helvetica Neue", sans-serif', series: ['#f2c94c', '#8fd3a8', '#f38ba8', '#9fd0f5', '#f7b267', '#d7c3ff'], round: 0.6 },
  paper: { bg: '#faf6ee', bg2: '#f1ebdf', text: '#2b2a28', muted: '#6b6760', accent: '#b3542e', accentSoft: '#f4e2d6', card: '#ffffff', cardStroke: '#e1d9c8', node: '#f7efe3', serif: '"Iowan Old Style", Georgia, serif', mono: 'Menlo, monospace', sans: '"Iowan Old Style", Georgia, serif', series: ['#b3542e', '#2f6f73', '#8a6d2f', '#6b4c9a', '#3d7a3d', '#a63d57'], round: 0.4 },
  neon: { bg: '#0a0a14', bg2: '#12122a', text: '#eef2ff', muted: '#8f97c2', accent: '#22d3ee', accentSoft: '#0f2f3a', card: '#12142a', cardStroke: '#26305a', node: '#141a3a', serif: 'Georgia, serif', mono: 'Menlo, monospace', series: ['#22d3ee', '#f472b6', '#a3e635', '#fbbf24', '#a78bfa', '#fb7185'], round: 1.2 },
  kids: { bg: '#fff8e6', bg2: '#fff1cc', text: '#2d2a4a', muted: '#6e6a8a', accent: '#ff6b6b', accentSoft: '#ffe3e3', card: '#ffffff', cardStroke: '#ffd6a5', node: '#fff0f0', serif: 'Georgia, serif', mono: 'Menlo, monospace', sans: '"Avenir Next Rounded", "Arial Rounded MT Bold", "Helvetica Neue", sans-serif', series: ['#ff6b6b', '#4ecdc4', '#ffd93d', '#6a4c93', '#95e06c', '#ff9f1c'], round: 1.6 },
}
export const THEMES: Record<ThemeName, Theme> = {
  dark: THEME,
  light: { bg: '#f7f8fb', bg2: '#eceff5', text: '#1a1d27', muted: '#5b6475', accent: '#2f62d8', accentSoft: '#e3ebfb', card: '#ffffff', cardStroke: '#d9dde8', node: '#eaf0fc', serif: THEME.serif, mono: THEME.mono, series: ['#2f62d8', '#d98b2b', '#1f9e7a', '#d1434f', '#7c4fd6', '#1f8fa3'] },
}
