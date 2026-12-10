import { spawn, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** Root of the uv project (tts/ next to src/). */
export const TTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'tts')

export interface SynthResult { file: string; dur: number; sr: number }
type Pending = { resolve: (v: any) => void; reject: (e: Error) => void }

/**
 * One long-lived Python process speaking JSON lines (see docs/TTS.md "Protocol").
 * Spawned lazily on the first request so `--voice say:` never touches Python.
 */
export class Sidecar {
  private proc: ChildProcess | null = null
  private pending = new Map<number, Pending>()
  private nextId = 1
  private stderrTail: string[] = []
  private exited: Error | null = null

  constructor(private log: (s: string) => void = () => {}) {}

  private start() {
    if (this.proc) return
    const py = process.env.EXPLAIN_TTS_PY
    const [cmd, args] = py ? [py, ['-m', 'explain_tts']] : ['uv', ['run', '--quiet', '--project', TTS_DIR, 'python', '-m', 'explain_tts']]
    const proc = spawn(cmd, args, { cwd: TTS_DIR, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PYTHONUNBUFFERED: '1' } })
    this.proc = proc
    createInterface({ input: proc.stdout! }).on('line', (line) => {
      let msg: any
      try { msg = JSON.parse(line) } catch { this.log(`sidecar: unparseable line ${line}`); return }
      const p = this.pending.get(msg.id); if (!p) return
      this.pending.delete(msg.id); this.updateRef()
      msg.ok ? p.resolve(msg) : p.reject(new Error(msg.error ?? 'sidecar error'))
    })
    createInterface({ input: proc.stderr! }).on('line', (l) => { this.stderrTail.push(l); if (this.stderrTail.length > 40) this.stderrTail.shift() })
    // A process that was already replaced (killed after a timeout) must not fail the requests of its successor.
    proc.on('error', (e) => { if (this.proc === proc) this.fail(new Error(`cannot start TTS sidecar (${cmd}): ${e.message}. Install uv and run \`uv sync\` in tts/ (see docs/TTS.md)`)) })
    proc.on('exit', (code) => {
      if (this.proc !== proc) return
      const tail = this.stderrTail.slice(-15).join('\n')
      const hint = /Error processing file .*espeak-ng-data/.test(tail) ? '\nhint: espeak-ng cannot find its data because the project path is too long for its buffer; move the project to a shorter path (explain doctor checks this)' : ''
      this.fail(new Error(`TTS sidecar exited with code ${code}\n${tail}${hint}`))
    })
    this.updateRef()
  }
  /** Keep the event loop alive only while a request is in flight; an idle sidecar never blocks process exit. */
  private updateRef() {
    const p = this.proc; if (!p) return
    const on = this.pending.size > 0
    for (const h of [p, p.stdin, p.stdout, p.stderr] as ({ ref(): unknown; unref(): unknown } | null)[]) (on ? h?.ref() : h?.unref())
  }
  private fail(e: Error) {
    this.exited = e; this.proc = null
    for (const p of this.pending.values()) p.reject(e)
    this.pending.clear()
  }

  request<T = any>(req: Record<string, unknown>, timeoutMs = Number(process.env.EXPLAIN_TTS_TIMEOUT_MS ?? 600_000)): Promise<T> {
    if (this.exited && !this.proc) this.exited = null // allow a restart after a crash
    this.start()
    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      // Deadline: a hung model load or synth must not stall the build forever. First request includes model load.
      // A sidecar that misses the deadline is hung, not slow: stop it, so the next request starts a fresh process instead
      // of queueing behind this one and waiting out its own deadline.
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return
        const hung = this.proc
        this.fail(new Error(`TTS sidecar request timed out after ${timeoutMs / 1000}s (op ${req.op})\n${this.stderrTail.slice(-8).join('\n')}`))
        if (hung) stop(hung)
      }, timeoutMs)
      timer.unref()
      this.pending.set(id, { resolve: (v: any) => { clearTimeout(timer); resolve(v) }, reject: (e: any) => { clearTimeout(timer); reject(e) } }); this.updateRef()
      this.proc!.stdin!.write(JSON.stringify({ id, ...req }) + '\n', (e) => { if (e) { this.pending.delete(id); this.updateRef(); reject(e) } })
    })
  }
  ping() { return this.request<{ engines: string[] }>({ op: 'ping' }) }
  synth(engine: string, voice: string, text: string, out: string, extra: Record<string, unknown> = {}): Promise<SynthResult> {
    return this.request<SynthResult>({ op: 'synth', engine, voice, text, out: path.resolve(out), ...extra })
  }
  async close() {
    if (!this.proc) return
    const p = this.proc; this.proc = null
    try { p.stdin!.write(JSON.stringify({ id: this.nextId++, op: 'quit' }) + '\n'); p.stdin!.end() } catch {}
    await new Promise<void>((res) => { const t = setTimeout(() => { p.kill(); res() }, 3000); p.once('exit', () => { clearTimeout(t); res() }) })
  }
}

/** End a sidecar that stopped answering. SIGTERM first, because `uv run` forwards it to Python; SIGKILL if it lingers. */
function stop(p: ChildProcess) {
  p.stdin?.destroy()
  p.kill('SIGTERM')
  const t = setTimeout(() => p.kill('SIGKILL'), 2000)
  t.unref(); p.once('exit', () => clearTimeout(t))
  for (const h of [p, p.stdout, p.stderr] as ({ unref(): unknown } | null)[]) h?.unref()
}

let shared: Sidecar | null = null
/** Process-wide sidecar so every scene reuses one loaded model. Idle, it does not keep Node alive. */
export function sharedSidecar(log?: (s: string) => void) {
  if (!shared) shared = new Sidecar(log)
  return shared
}
export async function closeSharedSidecar() { const s = shared; shared = null; await s?.close() }
