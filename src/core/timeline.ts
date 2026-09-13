// The single place that turns scenes (+ transitions) into absolute times. Video, web player, captions and audio
// mixing all read this, so narration offsets are defined once.
import type { ResolvedScene } from './types.js'

export interface TimelineEntry {
  index: number
  scene: ResolvedScene
  /** absolute start/end of the scene's own frames */
  start: number
  end: number
  /** the scene's fade-in / fade-out are suppressed when a transition replaces them */
  fadeIn: boolean
  fadeOut: boolean
  /** transition segment that follows this scene, if any */
  transition?: { start: number; end: number; scene: ResolvedScene }
}

export function timeline(scenes: ResolvedScene[]): TimelineEntry[] {
  const out: TimelineEntry[] = []
  let t = 0
  scenes.forEach((s, i) => {
    const prevHadTransition = i > 0 && !!scenes[i - 1].transition
    const e: TimelineEntry = { index: i, scene: s, start: t, end: t + s.dur, fadeIn: !prevHadTransition, fadeOut: !s.transition }
    t += s.dur
    if (s.transition && i < scenes.length - 1) { e.transition = { start: t, end: t + s.transition.duration, scene: s }; t = e.transition.end }
    out.push(e)
  })
  return out
}

export const totalDuration = (scenes: ResolvedScene[]) => { const tl = timeline(scenes); const last = tl[tl.length - 1]; return last ? (last.transition?.end ?? last.end) : 0 }

/** Absolute start time of scene i (where its narration begins, plus FADE). */
export const sceneStart = (scenes: ResolvedScene[], i: number) => timeline(scenes)[i].start

/** What to draw at absolute time T. */
export function locate(scenes: ResolvedScene[], T: number): { kind: 'scene'; entry: TimelineEntry; t: number } | { kind: 'transition'; entry: TimelineEntry; t: number } {
  const tl = timeline(scenes)
  for (const e of tl) {
    if (T < e.end || e === tl[tl.length - 1] && !e.transition) return { kind: 'scene', entry: e, t: Math.min(T - e.start, e.scene.dur) }
    if (e.transition && T < e.transition.end) return { kind: 'transition', entry: e, t: T - e.transition.start }
  }
  const last = tl[tl.length - 1]
  return { kind: 'scene', entry: last, t: last.scene.dur }
}
