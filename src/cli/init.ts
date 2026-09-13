import { writeFile, access } from 'node:fs/promises'
import { DEFAULTS } from './config.js'

const SCAFFOLD = (name: string) => `# ${name}.explain — one block per scene. See docs/DSL.md.
# theme: light        # header lines go first
# aspect: 9:16

title: ${name}
  sub: What this explainer covers
  say: One or two sentences of narration for the title scene.

flow: Input -> Process -> Output
  title: The big picture
  say: Describe the pipeline left to right.

zoom: Process
  note: What happens in the middle step.
  say: Zoom into the part that matters.

steps: How it works
  - First | What happens first
  - Second | What happens next
  - Third | How it ends
  say: Walk through the steps in order.

compare: Before | After
  - Slow | Fast
  - Manual | Automatic
  say: Contrast the two sides.

list: Remember
  - One key point
  - Another key point
  say: Close with the takeaways.
`

export async function init(name = 'my-explainer') {
  const file = `${name}.explain`
  try { await access(file); console.error(`${file} already exists`); process.exit(1) } catch {}
  await writeFile(file, SCAFFOLD(name))
  let wroteCfg = false
  try { await access('explain.config.json') } catch { await writeFile('explain.config.json', JSON.stringify({ out: DEFAULTS.out, fps: DEFAULTS.fps, voice: 'say:Samantha' }, null, 2) + '\n'); wroteCfg = true }
  console.log(`created ${file}${wroteCfg ? ' and explain.config.json' : ''}\nnext: npx explain build ${file}`)
}
