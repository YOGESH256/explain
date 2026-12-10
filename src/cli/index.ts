import { loadConfig as loadConfigOrThrow, UsageError } from './config.js'
import { readFileSync } from 'node:fs'

/** Load KEY=value lines from ./.env into process.env (never overrides an existing variable). No dependency. */
function loadDotEnv() {
  try {
    for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/)
      if (!m || line.trim().startsWith('#')) continue
      const v = m[2].replace(/^(["'])(.*)\1$/, '$2')
      if (process.env[m[1]] === undefined) process.env[m[1]] = v
    }
  } catch {}
}
loadDotEnv()

const USAGE = `explain — explainer videos as code

usage
  explain make "<topic>" [--lang hi] [--seconds 90] [--audience "kids"] [--tone funny] [-o dir] [--voice NAME] [--preview]
                                          topic → .explain → narrated video, slides, web page, with live progress
  explain build <file.explain> [-o dir] [--fps N] [--voice NAME] [--preview] [--no-audio] [--no-video] [--no-web]
  explain check <file.explain>            parse, lay out, verify; print the scene list; write nothing
  explain watch <file.explain> [-o dir] [--port 4400]   rebuild slides + web player on save, live reload
  explain init [name]                     write a starter file and explain.config.json
  explain doctor                          check ffmpeg, fonts, voices, models, keys; print fixes
  explain studio [--port 4500] [-o dir]   local GUI: write, preview, build, watch
  explain gen "<topic>" [--lang hi] [--seconds 90] [--audience ..] [--tone ..] [-o file.explain]   write a file from a topic with Gemini (GEMINI_API_KEY)

  explain <file.explain> ...              same as build
settings also come from explain.config.json (next to the file or in cwd); flags win.`

/** Config with flags applied; a bad flag is a one-line message and exit 1. */
const loadConfig = (file: string, args: string[]) => loadConfigOrThrow(file, args).catch((e) => { if (!(e instanceof UsageError)) throw e; console.error(`explain: ${e.message}`); process.exit(1) })

const argv = process.argv.slice(2)
const [first, ...rest] = argv
const cmds = new Set(['build', 'check', 'watch', 'init', 'gen', 'make', 'doctor', 'studio'])
const cmd = cmds.has(first) ? first : first?.endsWith('.explain') ? 'build' : undefined
const args = cmds.has(first) ? rest : argv
const file = args.find((a) => !a.startsWith('-'))

if (!cmd || argv.includes('--help') || argv.includes('-h')) { console.log(USAGE); process.exit(cmd ? 0 : 1) }
if (cmd === 'studio') { const { studio } = await import('./studio.js'); const c = await loadConfig('studio.explain', args); await studio({ ...c, out: args.includes('-o') ? c.out : 'out-studio', port: args.includes('--port') ? c.port : 4500 }); await new Promise(() => {}) }
if (cmd === 'doctor') { const { doctor } = await import('./doctor.js'); process.exit(await doctor()) }
if (cmd === 'init') { const { init } = await import('./init.js'); await init(file); process.exit(0) }
if (cmd === 'make') { const topic = args.find((a) => !a.startsWith('-')); if (!topic) { console.error('explain make: missing "<topic>"'); process.exit(1) } const { make } = await import('./make.js'); process.exit(await make(topic, args)) }
if (cmd === 'gen') { const topic = args.find((a) => !a.startsWith('-')); if (!topic) { console.error('explain gen: missing "<topic>"'); process.exit(1) } const { gen } = await import('./gen.js'); process.exit(await gen(topic, args)) }
if (!file) { console.error(`explain ${cmd}: missing <file.explain>\n\n${USAGE}`); process.exit(1) }
const cfg = await loadConfig(file, args)
if (cmd === 'watch') { const { watch } = await import('./watch.js'); await watch(file, cfg) }
else {
  const { build, check } = await import('./build.js')
  process.exit(await (cmd === 'check' ? check : build)(file, cfg))
}
