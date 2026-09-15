import { spawn } from 'node:child_process'

/** No shell interpolation. Bound execution time and captured diagnostics. */
export function runProcess(command: string, args: string[], options: { timeout?: number; env?: NodeJS.ProcessEnv; cwd?: string } = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'], ...options })
    let error = '', timedOut = false
    const timeout = setTimeout(() => { timedOut = true; child.kill('SIGKILL') }, options.timeout ?? 600_000)
    child.stderr.on('data', (chunk: Buffer) => { error = (error + chunk.toString()).slice(-6000) })
    child.on('error', (e) => { clearTimeout(timeout); reject(e) })
    child.on('close', (code) => { clearTimeout(timeout); code === 0 ? resolve() : reject(new Error(timedOut ? 'The local process exceeded its time limit.' : `${command.split('/').at(-1)} failed: ${error || `exit ${code}`}`)) })
  })
}
