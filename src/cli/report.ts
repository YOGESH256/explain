import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { ResolvedScene } from '../core/types.js'
import type { checkAll, MotionPlan } from '../core/verify.js'
import type { TransitionWarning } from '../core/transitions.js'
import { timeline } from '../core/timeline.js'

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!))

/** Verification report: what was checked, how, and the result. Ships next to the video so the guarantee is inspectable. */
export async function writeReport(out: string, r: { file: string; scenes: ResolvedScene[]; check: ReturnType<typeof checkAll>; warnings: TransitionWarning[]; fps: number }) {
  const tl = timeline(r.scenes)
  const solids = r.scenes.reduce((a, s) => a + s.elems.filter((e) => e.solid).length, 0)
  const rows = tl.map((e, i) => {
    const s = e.scene, tr = s.transition, plan = tr?.plan as MotionPlan | undefined
    return `<tr><td>${i + 1}</td><td>${s.kind}</td><td>${e.start.toFixed(2)}–${e.end.toFixed(2)}</td><td>${s.elems.filter((x) => x.solid).length}</td><td>${s.audio?.cues?.filter((c) => c.item !== undefined).length ?? 0}</td>
      <td>${tr ? `${tr.kind} ${tr.duration}s · <b>${tr.mode}</b>${plan ? ` · ${plan.keyframes.length} keyframes · certified${plan.rejected ? ' (direct route rejected, sequenced instead)' : ''}` : ''}${tr.shared.length ? `<br><small>shared: ${esc(tr.shared.map((x) => x.split(':').slice(1).join(':')).join(', '))}</small>` : ''}${tr.warning ? `<br><small class="warn">${esc(tr.warning)}</small>` : ''}` : '<small>cut</small>'}</td></tr>`
  }).join('\n')
  const html = `<!doctype html><meta charset="utf-8"><title>explain report · ${esc(path.basename(r.file))}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:960px;margin:32px auto;padding:0 16px;color:#1a1d27;background:#f7f8fb}
h1{font-size:22px}table{border-collapse:collapse;width:100%;font-size:14px}td,th{border-bottom:1px solid #d9dde8;padding:6px 8px;text-align:left;vertical-align:top}
.ok{color:#1f9e7a;font-weight:600}.warn{color:#b5651d}code{background:#eceff5;padding:1px 5px;border-radius:4px}</style>
<h1>Verification report</h1>
<p><code>${esc(r.file)}</code> · ${r.scenes.length} scenes · ${solids} solid elements · ${r.check.frames} frames sampled at ${r.fps} fps</p>
<p class="${r.check.violations.length ? 'warn' : 'ok'}">${r.check.violations.length ? `${r.check.violations.length} frames with violations` : 'Every sampled frame: all solid elements inside the frame, no two solid elements intersect.'}</p>
<h2>What is guaranteed, and how</h2>
<ul>
<li><b>Layout</b>: positions and font sizes come from a constraint solver where "inside the safe area" and "never touching a sibling" are required constraints. Content that cannot fit stops the build instead of producing a frame.</li>
<li><b>Entrances</b>: opacity plus scale 0.9→1 about each element's own centre, so an animating box stays inside its final box; lines and arrows self-reveal inside their full box.</li>
<li><b>Camera</b>: a single positive similarity transform per frame, which cannot create an intersection between disjoint boxes.</li>
<li><b>Transitions</b>: shared elements move with one common interpolation parameter between keyframes that satisfy a common directed separation for every pair (the adjacent-keyframe lemma in <code>docs/MOTION.md</code>); each plan is certified segment by segment and also sampled at 60 fps. When no visible route can be certified the planner fades, relocates hidden, and reveals, and says so below.</li>
<li><b>Verifier</b>: independent of the solver; replays every frame (entrances, focus, camera) and checks bounds and pairwise intersection of solid boxes. Text ink is measured (ascent, descent) and included in the boxes.</li>
</ul>
<h2>Scenes</h2>
<table><tr><th>#</th><th>kind</th><th>time (s)</th><th>solids</th><th>synced cues</th><th>transition into next</th></tr>
${rows}</table>
${r.warnings.length ? `<h2>Warnings</h2><ul>${r.warnings.map((w) => `<li class="warn">scene ${w.scene}: ${esc(w.message)}</li>`).join('')}</ul>` : ''}
<p><small>Sampling is an acceptance test, not a continuous-time proof; the certificate is the proof for transitions, the convexity of the solver constraints for scenes.</small></p>`
  await writeFile(out, html)
}
