#!/usr/bin/env node
// Packaged entry: run the TypeScript CLI through tsx (a runtime dependency) so no build step is needed.
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
const require = createRequire(import.meta.url)
const tsx = require.resolve('tsx/esm/api')
const { register } = await import(pathToFileURL(tsx).href)
register()
// Resolve the entry as a URL: a pathname taken from import.meta.url keeps %20 for spaces and breaks on Windows drives.
await import(new URL('../src/cli/index.ts', import.meta.url).href)
