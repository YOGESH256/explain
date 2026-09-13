import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { ResolvedScene } from '../core/types.js'
import { srt, vtt } from './cues.js'

export { chunkText, cues, srt, vtt, type Cue } from './cues.js'

/** Writes `<dir>/captions.srt` and `<dir>/captions.vtt`. Returns the two paths. */
export async function writeCaptions(scenes: ResolvedScene[], dir: string): Promise<[string, string]> {
  const a = path.join(dir, 'captions.srt'), b = path.join(dir, 'captions.vtt')
  await writeFile(a, srt(scenes)); await writeFile(b, vtt(scenes))
  return [a, b]
}
