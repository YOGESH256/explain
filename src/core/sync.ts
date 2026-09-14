import type { ResolvedScene } from './types.js'
import { FADE, ENTER_DUR } from './draw.js'

/**
 * Time item reveals and highlights from the narration clip's cues. Elements tagged with `item` k enter just
 * before the cue for k starts and are focused while it plays; items without a cue follow the previous one.
 * Only `enter` and `focus` change, never geometry, so every layout guarantee survives.
 */
export function syncToCues(s: ResolvedScene): ResolvedScene {
  const cues = s.audio?.cues?.filter((c) => c.item !== undefined)
  if (!cues?.length) return s
  const items = [...new Set(s.elems.filter((e) => e.item !== undefined).map((e) => e.item!))].sort((a, b) => a - b)
  const byItem = new Map(cues.map((c) => [c.item!, c]))
  let lastEnd = FADE
  for (const k of items) {
    const cue = byItem.get(k)
    const enter = cue ? Math.max(0, FADE + cue.start - ENTER_DUR * 0.6) : lastEnd + 0.15
    const focus: [number, number] | undefined = cue ? [FADE + cue.start, FADE + cue.end] : undefined
    for (const e of s.elems) if (e.item === k && e.enter >= 0) { e.enter = enter; e.focus = focus }
    lastEnd = cue ? FADE + cue.end : enter + ENTER_DUR
  }
  // Every element must finish entering and be seen before the fade-out; narrate() may extend dur further.
  const lastEnd2 = Math.max(...s.elems.map((e) => e.enter + (e.enterDur ?? ENTER_DUR)))
  s.dur = Math.max(s.dur, lastEnd2 + 1.0)
  return s
}

/** Elements that never fully appear before the scene fades out. Empty means every element gets its moment. */
export function unseenElements(s: ResolvedScene): string[] {
  return s.elems.filter((e) => e.enter >= 0 && e.enter + (e.enterDur ?? ENTER_DUR) > s.dur - FADE).map((e) => e.id)
}
