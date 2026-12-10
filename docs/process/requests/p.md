# Requests from workstream P (hardening and output quality, 2026-12-10)

## To C: frame goldens refreshed
All 16 entries in `tests/c-video.test.ts` changed, on purpose:
- `src/core/draw.ts`: the `soft` background (also under `grid` and `dots`) is now an ordered-dithered bitmap instead
  of a canvas gradient. The plain gradient painted rings 140 to 360 px wide; every frame with a background changed.
- `src/core/layout.ts`: sibling labels in `flow`/`zoom` and `tree` share one font size (required). 27 scenes across
  the examples moved; before, one long label could sit at 22 px beside siblings at 63 px.
The hashes were recomputed with the same steps as the golden test and were stable across two runs.

## To C: encoder and transition frames (`src/targets/video.ts`)
- Output is tagged BT.709 limited range and converted with the BT.709 matrix (`BT709`, also used by Cinema).
- Preset is `superfast` with `aq-mode=3`; `ultrafast` flattened the gradient. Timings are in the comment on `X264`.
- Preview transition frames now use `videoSize`, the same size as scene frames (portrait was 404x1280, not 720x1280).

## To I and N: CLI behaviour
See `docs/CLI.md` (voice fallback, ffmpeg pre-check, `--fps` validation, watch host check). `watch()` now resolves
to `{ port, close }`.

## Dependencies
- none added

## 2026-12-11: found by writing three demo scripts as a user would

- `src/core/dsl.ts`, `src/core/layout.ts` (A): a flow node with a forced icon is matched by its name in items and in
  `zoom:`; `zoom` without a flow, or with an unknown target, is a `DslError` on its own line instead of a stack trace.
- `src/core/layout.ts` (A): timeline ticks are placed to scale only for rising quantities in one unit. Dates such as
  `27 Jun`, `8 Jul` were read as 27 and 8. No example changes; goldens untouched.
- `src/llm/client.ts` (F): a 401/403 from the provider names the key variable, `.env` and where to get a key.
- Tests: `tests/p-agent.test.ts`.
- `tts/explain_tts/__pycache__/` is no longer tracked (build artefact); `__pycache__/` added to `.gitignore`.
- `src/cli/build.ts` (I): `check` prints an `icons:` line for flow and grid scenes and warns on an unknown `@icon`.
- `skills/explain-video/` (new): agent skill, `SKILL.md` plus `reference.md`. `tests/p-agent.test.ts` compiles the
  reference example and fails if a scene kind is missing from the reference.
- `examples/showcase/`: `upi-payments`, `explain-intro`, `monsoon-hindi` added, with goldens in `tests/c-video.test.ts`.
- `docs/HOW-IT-WORKS.md` (new) and a rewritten `README.md`: the guarantee is stated with its limits.
- `src/core/layout.ts` (A): the length estimated before narration counts cues, not only words (fitted to 104 measured
  clips); it was 20 to 50 percent short on scripts with many short cues. `check` and the Narration line report the
  video length including transitions. Goldens of the three examples with `camera:` drift refreshed: their settled
  frame is sampled at a different drift position. A flow that cannot fit a portrait frame gets a portrait hint.
- `src/cli/build.ts` (I): `video-silent.mp4` is removed after muxing.
- Correction, same day: the cue-aware estimate is display only (`ResolvedScene.estDur`, optional, new). `dur` keeps
  the old low floor. As first written the estimate was also the floor, so a voice quicker than the estimate left
  silence at the end of every scene. Goldens of design-pass and last-packet-trailer are back to their earlier values.

## 2026-12-10: a flow chooses its arrangement

- `src/core/layout.ts` (A): `flowCore` takes the nodes per row and the label size aimed for. All nodes in one row is
  the old layout, constraint for constraint; fewer makes a grid of equal-width cells whose rows alternate direction
  (every arrow stays straight: right, left or down); one makes a column. `arrangeFlow` keeps the row while its labels
  are at least 0.75 of the preferred 42 px, so every existing example is laid out exactly as before (lowest row size in
  `examples/` is 34.4 px; goldens untouched). Otherwise it solves each arrangement the frame can hold, at 1.3 times
  the row size and at the row size, and keeps the largest text; ties go to the outline closest to the frame's shape,
  with a penalty for a ragged last row. Arrangements the frame cannot hold are not solved (a 60-node flow is refused
  in 20 ms). Not a repair loop: a fixed list, no rendering, deterministic.
- `zoom` uses the same arrangement as its flow. Its note is tried below, right, left and above the node and takes the
  first side where it touches no node or arrow; the camera leans to that side. Under a one-row flow "below" is always
  free, so existing zooms are unchanged. No free side is a `LayoutError` naming the zoom line.
- The portrait hint ("about 3 nodes") is gone with the limit it described.
- Tests: `tests/p-arrange.test.ts` (13, including 100 seeded random flows across four frame shapes: a `LayoutError`
  or zero bad frames). Cross-stream: `tests/layout.test.ts` and `tests/i-cli.test.ts` used a 12-node flow as their
  "impossible" input; it now fits, so both use 60 nodes. Assertions unchanged.
- Docs: `docs/DSL.md`, `docs/HOW-IT-WORKS.md`, `skills/explain-video/`.

## 2026-12-10: errors that name the fix; the claim as a measurement

- `src/core/layout.ts` (A): on a layout error the message keeps its hint and adds what was measured: the largest
  number of leading items that fits, and the largest text length that fits, each found by binary search over real
  solves of the reduced scene (`measuredHint`), with the first item to drop named. Error path only. `zoom` with no room for its note now takes the same
  path (it was a separate message).
- `tests/p-proof.ts` (new): random scripts over all scene kinds, four frame shapes, five styles, compiled as the build
  does; counts compiled, refused, frames checked, broken frames, crashes. `npm run proof` (new script in
  `package.json`, no dependency). 1,000 scripts, seeds 1 and 7: 0 broken frames, 0 crashes.
- `examples/languages/order-{en,de,hi}.explain` (new) with goldens; `docs/assets/languages.png`.
- Tests: `tests/p-hints.test.ts` (7), `tests/p-proof.test.ts` (150 scripts).
