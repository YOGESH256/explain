import { readFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const require = createRequire(import.meta.url)
let dir: string | undefined
try { dir = path.join(path.dirname(require.resolve('lucide-static/package.json')), 'icons') } catch {}

/** Lucide icon as a data URI in the given stroke colour, or undefined if the icon does not exist. */
export function iconDataUri(name: string, color: string, strokeWidth = 1.75): string | undefined {
  if (!dir) return undefined
  const f = path.join(dir, `${name}.svg`)
  if (!existsSync(f)) return undefined
  const svg = readFileSync(f, 'utf8').replace(/currentColor/g, color).replace(/stroke-width="[^"]*"/, `stroke-width="${strokeWidth}"`)
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
}
