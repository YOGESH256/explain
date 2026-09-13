import { readFile } from 'node:fs/promises'
import path from 'node:path'

export interface Config { out: string; fps: number; /** --voice or config; undefined = use the file's `voice:` header, else say:Samantha */ voice?: string; audio: boolean; video: boolean; web: boolean; preview: boolean; port: number }
export const DEFAULTS: Config = { out: 'out', fps: 30, audio: true, video: true, web: true, preview: false, port: 4400 }

/** explain.config.json next to the input file, then in cwd. Flags override. */
export async function loadConfig(inputFile: string, argv: string[]): Promise<Config> {
  let cfg: Config = { ...DEFAULTS }
  for (const dir of [path.dirname(path.resolve(inputFile)), process.cwd()]) {
    try { cfg = { ...cfg, ...JSON.parse(await readFile(path.join(dir, 'explain.config.json'), 'utf8')) }; break } catch {}
  }
  const opt = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined }
  if (opt('-o')) cfg.out = opt('-o')!
  if (opt('--fps')) cfg.fps = parseInt(opt('--fps')!)
  if (opt('--voice')) cfg.voice = opt('--voice')!
  if (opt('--port')) cfg.port = parseInt(opt('--port')!)
  if (argv.includes('--no-audio')) cfg.audio = false
  if (argv.includes('--no-video')) cfg.video = false
  if (argv.includes('--no-web')) cfg.web = false
  if (argv.includes('--preview')) cfg.preview = true
  return cfg
}
