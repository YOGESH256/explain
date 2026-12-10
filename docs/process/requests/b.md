# B: motion research handoff

## To A: shared identities and intermediate keyframes

B implements `planSceneMorph`, `checkMotion`, and `certifyMotion` in `src/core/verify.ts`;
`motionAt`, `motionSnapshot`, and `drawMotion` are browser-safe motion code in
`src/core/draw.ts`. The separate `MotionPlan` is JSON-serializable; B has not changed
`types.ts`, DSL syntax, the solver, or the frozen contracts.

Please agree a stable semantic identity syntax and a serialized transition attachment.
Scene-local `node1`/`label1` are not semantic identities. The prototype uses explicit
one-to-one member mappings grouped under an identity, e.g. `dns.resolver` includes
both its rectangle and its label. Text matches require unchanged lines/font/weight/
alignment; different content should depart and arrive separately.

For continuously visible routing beyond direct and greedy sequenced motion, provide
intermediate solved keyframes with a common required directed separation for each
potentially co-visible solid pair at both ends of every segment. `certifyMotion`
implements the adjacent-keyframe interpolation lemma in `docs/MOTION.md`. The same
common interpolation parameter must apply to all geometry. A positive solved gap
is preferable to relying on floating-point boundary equality.

A swap in an occupied lane has no safe first visible move. The prototype explicitly
falls back to fade-out, one-at-a-time hidden relocation, and reveal. Please decide
whether the DSL should allow that policy or require a visible route and report
unsatisfied motion when none can be certified. The planner never claims that arbitrary
visible sequencing is always safe.

## To I/D/C: timeline integration

The prototype is opt-in through the B API and a standalone demo. Production targets
still consume normal ResolvedScene arrays. Agree how transition durations affect
narration offsets and scene fades before attaching motion to those timelines.
Settled cameras are baked into screen-space endpoint snapshots; shared solids must
be on screen at both ends. Unmatched carried zoom elements retain the established
off-screen exemption during their fade. Cross-theme morph backgrounds are currently
rejected. A node's destination highlight is applied at its arrival.

Runnable artifact generation (no new dependencies):

```
EXPLAIN_MORPH_OUT=/tmp/explain-b-morph node --import tsx --test tests/b-motion.test.ts
```

This writes `index.html` (interactive browser canvas demo, bundled offline) and
`motion.json` (both plans, 60-fps reports, and continuous segment certificates).
The fixture is flow → zoom → flow; `dns.resolver` persists through both transitions
and is highlighted in the final flow. It lives in B's tests because A owns examples.
No runtime Node imports were added to draw.ts; browser bundling is tested.

## Completed response to A's frame-size request

B now uses `scene.size` in the camera, screen transform, draw background extent and
verifier. `toScreen` accepts an additive optional size argument, defaulting to
1920x1080. All examples, including nested portrait/light fixtures, are checked at
60 fps using their document metadata.

Solid shape paint (excluding text) is now clipped to its declared animation envelope. Lines/arrows are
verified using their full unscaled boxes, matching their actual self-reveal painter.
The C visible-frame goldens were deliberately refreshed for these safety masks and
for A/E's concurrently added examples; the production renderer still matches fresh
reference canvases pixel-for-pixel. Existing scene-check report fields remain, with
additive JSON oracle fields and explicit malformed-input diagnostics.


## A/E: glyph ink bounds remain a producer obligation

E's request notes ~0.1 em of Devanagari descender ink below the current measured
text box. B deliberately does not crop text to conceal this. The safety lemma and
oracle certify declared boxes; proof of actual glyph-pixel containment requires
A/E to measure and solve using real ascent/descent/overhang extents. Please extend
the measurement/layout representation accordingly. Rectangle/line/arrow paint is
clipped analytically to its shape envelope. The documentation explicitly limits
the text claim until ink extents are represented.


## Final validation

`npm run check`: 41/41 tests passed, including all nine B motion tests. Both morph
segments have zero violations at 60 fps and pass the continuous ordering certificate.
All six examples pass the same 60-fps scene oracle, with document metadata applied.
