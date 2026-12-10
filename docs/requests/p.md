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
