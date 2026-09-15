import type { ResolvedScene } from '../../core/types.js'
import type { TransitionWarning } from '../../core/transitions.js'
export interface StudioMeta {
  examples: string[]
  accents: { name: string; color: string }[]
  styles: string[]
  hasKey: boolean
}
export interface PreviewResult {
  slides: string[]
  layout: ResolvedScene[]
  assets: Record<string, string>
  scenes: { kind: string; title: string; dur: number; line: number }[]
  warnings: TransitionWarning[]
  frames: number
  total: number
}
export interface StudioJob {
  id: string
  lines: string[]
  done: boolean
  ok?: boolean
  out?: string
  error?: string
  files?: string[]
}
