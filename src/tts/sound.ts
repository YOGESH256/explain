// Procedural music beds and sound effects, synthesized with ffmpeg on first use and cached. No samples, no licences.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, access } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
const run = promisify(execFile)

export type Mood = 'tense' | 'warm' | 'epic' | 'calm'
export type Sfx = 'whoosh' | 'hit' | 'tick'
const DIR = process.env.EXPLAIN_CACHE ? path.join(process.env.EXPLAIN_CACHE, 'sound') : path.join(os.homedir(), '.cache', 'explain', 'sound')

/** Additive sine beds with slow amplitude LFOs; each mood is a chord voicing plus a filter. */
const BEDS: Record<Mood, { expr: string; filter: string }> = {
  tense: { expr: "0.18*sin(2*PI*55*t)*(0.6+0.4*sin(2*PI*0.1*t)) + 0.12*sin(2*PI*82.41*t)*(0.6+0.4*sin(2*PI*0.13*t+1)) + 0.05*sin(2*PI*110*t)*(0.5+0.5*sin(2*PI*0.07*t))", filter: 'lowpass=f=600,aecho=0.6:0.4:600:0.3' },
  warm: { expr: "0.12*sin(2*PI*220*t)*(0.7+0.3*sin(2*PI*0.11*t)) + 0.10*sin(2*PI*277.18*t)*(0.7+0.3*sin(2*PI*0.09*t+2)) + 0.09*sin(2*PI*329.63*t)*(0.7+0.3*sin(2*PI*0.08*t+4)) + 0.06*sin(2*PI*110*t)", filter: 'lowpass=f=1400,aecho=0.5:0.3:420:0.25' },
  epic: { expr: "0.16*sin(2*PI*65.41*t)*(0.5+0.5*sin(2*PI*0.25*t)) + 0.12*sin(2*PI*98*t)*(0.5+0.5*sin(2*PI*0.25*t+0.4)) + 0.10*sin(2*PI*130.81*t)*(0.4+0.6*sin(2*PI*0.5*t)) + 0.05*sin(2*PI*196*t)*(0.5+0.5*sin(2*PI*0.06*t))", filter: 'lowpass=f=900,aecho=0.6:0.5:700:0.35' },
  calm: { expr: "0.10*sin(2*PI*196*t)*(0.7+0.3*sin(2*PI*0.05*t)) + 0.08*sin(2*PI*293.66*t)*(0.7+0.3*sin(2*PI*0.04*t+1)) + 0.07*sin(2*PI*392*t)*(0.6+0.4*sin(2*PI*0.06*t+2))", filter: 'lowpass=f=1200,aecho=0.5:0.35:500:0.3' },
}
const SFX: Record<Sfx, string[]> = {
  whoosh: ['-f', 'lavfi', '-i', 'anoisesrc=c=white:a=0.5:d=0.6:s=48000', '-af', 'bandpass=f=1500:w=900,afade=t=in:d=0.15,afade=t=out:st=0.25:d=0.35,volume=0.8'],
  hit: ['-f', 'lavfi', '-i', "aevalsrc='sin(2*PI*58*t)*exp(-3.2*t) + 0.4*sin(2*PI*116*t)*exp(-6*t)':s=48000:d=1.2", '-af', 'volume=0.9'],
  tick: ['-f', 'lavfi', '-i', "aevalsrc='sin(2*PI*1800*t)*exp(-40*t)':s=48000:d=0.15", '-af', 'volume=0.35'],
}

const exists = (p: string) => access(p).then(() => true, () => false)

/** Music bed of at least `seconds` for a mood (cached by mood and length, rounded up to 10 s). */
export async function musicBed(mood: Mood, seconds: number): Promise<string> {
  const len = Math.ceil(seconds / 10) * 10 + 2
  const file = path.join(DIR, `bed-${mood}-${len}.wav`)
  if (await exists(file)) return file
  await mkdir(DIR, { recursive: true })
  const { expr, filter } = BEDS[mood]
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `aevalsrc='${expr}':s=48000:d=${len}`, '-af', `${filter},afade=t=in:d=2`, file])
  return file
}

export async function sfxFile(kind: Sfx): Promise<string> {
  const file = path.join(DIR, `sfx-${kind}.wav`)
  if (await exists(file)) return file
  await mkdir(DIR, { recursive: true })
  await run('ffmpeg', ['-y', '-loglevel', 'error', ...SFX[kind], file])
  return file
}
