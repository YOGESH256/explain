// ---------- DSL AST ----------
/** One spoken unit. `item` links it to the item it talks about (0-based), undefined = scene intro. */
export interface Segment { text: string; item?: number }
export interface SceneBase {
  /** full narration (intro + item narrations joined), used for TTS fallback and captions */
  say?: string
  /** narration split per item, from `- item :: spoken sentence` lines; enables reveal and highlight in sync with speech */
  segments?: Segment[]
  dur?: number
  line: number
}
export interface TitleScene extends SceneBase { kind: 'title'; text: string; sub?: string }
export interface CompareScene extends SceneBase { kind: 'compare'; left: string; right: string; rows: [string, string][] }
export interface FlowScene extends SceneBase { kind: 'flow'; nodes: string[]; title?: string; /** per-node narration, parallel to nodes */ nodeSay?: (string | undefined)[] }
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
export type Scene = TitleScene | CompareScene | FlowScene | ZoomScene | CalloutScene | ListScene | EquationScene | TimelineScene
  | StepsScene | GridScene | CodeScene | TableScene | QuoteScene | ImageScene | ChartScene | NumberScene

// ---------- Document header ----------
export type ThemeName = 'dark' | 'light'
export type Aspect = '16:9' | '9:16' | '1:1'
export type Background = 'plain' | 'soft' | 'grid' | 'dots'
export interface DocMeta { theme: ThemeName; aspect: Aspect; background?: Background; icons?: boolean; lang?: string; voice?: string; font?: string; /** raw `param:` header lines, e.g. `hops = 3 [2..5] step 1` (explorable mode, see src/targets/params.ts) */ params?: string[] }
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
}

export const W = 1920
export const H = 1080
export const MARGIN = 96

export interface Theme { bg: string; bg2: string; text: string; muted: string; accent: string; accentSoft: string; card: string; cardStroke: string; node: string; serif: string; mono: string; /** categorical series colours for charts */ series: string[] }
export const THEME: Theme = {
  bg: '#0f1117', bg2: '#161a26', text: '#e8eaf0', muted: '#9aa3b5', accent: '#5b8def', accentSoft: '#22304f',
  card: '#181b25', cardStroke: '#2a2f3f', node: '#1c2740', serif: 'Georgia, "Times New Roman", serif', mono: 'Menlo, "SF Mono", monospace',
  series: ['#5b8def', '#e0a458', '#5ec8a7', '#e06c75', '#b48ef0', '#56b6c2'],
}
export const THEMES: Record<ThemeName, Theme> = {
  dark: THEME,
  light: { bg: '#f7f8fb', bg2: '#eceff5', text: '#1a1d27', muted: '#5b6475', accent: '#2f62d8', accentSoft: '#e3ebfb', card: '#ffffff', cardStroke: '#d9dde8', node: '#eaf0fc', serif: THEME.serif, mono: THEME.mono, series: ['#2f62d8', '#d98b2b', '#1f9e7a', '#d1434f', '#7c4fd6', '#1f8fa3'] },
}
