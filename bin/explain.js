#!/usr/bin/env node
// Packaged entry: run the TypeScript CLI through tsx (a runtime dependency) so no build step is needed.
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
const require = createRequire(import.meta.url)
const tsx = require.resolve('tsx/esm/api')
const { register } = await import(pathToFileURL(tsx).href)
register()
await import(pathToFileURL(path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'src', 'cli', 'index.ts')).href)
