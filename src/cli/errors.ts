import { DslError } from '../core/dsl.js'
import { LayoutError } from '../core/layout.js'

/** file:line: message, plus the offending source line with a caret. */
export function formatError(e: unknown, file: string, src: string): string | null {
  const line = e instanceof DslError ? e.line : e instanceof LayoutError ? +(/line (\d+)/.exec(e.message)?.[1] ?? 0) : 0
  if (!(e instanceof DslError) && !(e instanceof LayoutError)) return null
  const kind = e instanceof DslError ? 'syntax error' : 'layout error'
  const msg = e.message.replace(/^line \d+(?: \([a-z]+\))?: /, '')
  const text = src.split(/\r?\n/)[line - 1] ?? ''
  const gutter = String(line).padStart(4)
  return `${file}:${line}: ${kind}: ${msg}\n${gutter} | ${text}\n     | ^`
}
