// Caption cue timing. Pure: no Node imports (the web player bundles this for its captions overlay).
import type { ResolvedScene } from '../core/types.js'
import { FADE } from '../core/draw.js'
import { timeline } from '../core/timeline.js'

export interface Cue { start: number; end: number; text: string; scene: number }

const MAX_CUE_CHARS = 80

/** Split narration into sentence-ish chunks no longer than MAX_CUE_CHARS where possible. */
export function chunkText(text: string): string[] {
  const parts = text.split(/(?<=[.!?।॥])\s+/).map((s) => s.trim()).filter(Boolean)
  const out: string[] = []
  let cur = ''
  for (const p of parts) {
    const cand = cur ? cur + ' ' + p : p
    if (cand.length <= MAX_CUE_CHARS || !cur) cur = cand
    else { out.push(cur); cur = p }
  }
  if (cur) out.push(cur)
  // A single overlong sentence: break on spaces.
  return out.flatMap((s) => {
    if (s.length <= MAX_CUE_CHARS * 1.5) return [s]
    const words = s.split(/\s+/), res: string[] = []
    let c = ''
    for (const w of words) { const cand = c ? c + ' ' + w : w; if (cand.length <= MAX_CUE_CHARS || !c) c = cand; else { res.push(c); c = w } }
    if (c) res.push(c)
    return res
  })
}

/** One or more cues per scene, timed from scene start + fade to the end of its clip (or scene end). */
export function cues(scenes: ResolvedScene[]): Cue[] {
  const out: Cue[] = []
  const starts = timeline(scenes).map((e) => e.start)
  scenes.forEach((s, si) => {
    const t = starts[si]
    if (s.audio?.cues?.length) {
      // Exact per-segment timing from the concatenated clip.
      for (const c of s.audio.cues) {
        const chunks = chunkText(c.text), total = chunks.reduce((a, x) => a + x.length, 0)
        let at = t + FADE + c.start
        chunks.forEach((x, i) => {
          const len = i === chunks.length - 1 ? t + FADE + c.end - at : (c.end - c.start) * (x.length / total)
          out.push({ start: at, end: Math.max(at + 0.3, at + len), text: x, scene: si }); at += len
        })
      }
    } else if (s.say) {
      const start = t + FADE
      const end = s.audio ? Math.min(t + s.dur, start + s.audio.dur) : t + s.dur - FADE
      const chunks = chunkText(s.say), total = chunks.reduce((a, c) => a + c.length, 0)
      let at = start
      chunks.forEach((c, i) => {
        const len = i === chunks.length - 1 ? end - at : (end - start) * (c.length / total)
        out.push({ start: at, end: Math.max(at + 0.3, at + len), text: c, scene: si })
        at += len
      })
    }
  })
  return out
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0')
function stamp(sec: number, sep: ',' | '.') {
  const ms = Math.round(sec * 1000)
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000), f = ms % 1000
  return `${pad(h)}:${pad(m)}:${pad(s)}${sep}${pad(f, 3)}`
}

export function srt(scenes: ResolvedScene[]): string {
  return cues(scenes).map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${c.text}\n`).join('\n')
}
export function vtt(scenes: ResolvedScene[]): string {
  return 'WEBVTT\n\n' + cues(scenes).map((c) => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${c.text}\n`).join('\n')
}
