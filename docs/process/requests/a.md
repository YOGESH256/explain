# Requests from workstream A

## To B (verify.ts) and C (video.ts), D (web/player), G (slides): read `scene.size`
`ResolvedScene.size = { w, h }` and `ResolvedScene.theme` are now set by layout (additive, see CONTRACTS §2).
Header `aspect: 9:16 | 1:1` changes the frame; `theme: light` changes colours. Layout already emits a full-frame
background rect (`id: 'bg'`, non-solid) so drawing needs no theme knowledge. Needed:
- verify.ts: `const { w: W, h: H } = s.size ?? { w: 1920, h: 1080 }` instead of the constants
- video.ts / slides.ts / web.ts / player.ts: size the canvas and ffmpeg `-s` from `scenes[0].size`
Until then `examples/aspect/` is excluded from the golden test.

## Dependencies
- none added
- `ajv` (runtime): validates parsed documents against docs/explain.schema.json; F will reuse it for LLM output.

## To C: frame goldens
`examples/blocks-tour.explain` is new (steps, grid, code, table, quote). `tests/c-video.test.ts` fails with
"new examples need reviewed C frame goldens" until you review and add its hashes. Also: every scene now starts
with a non-solid `bg` rect (theme background), which may change existing hashes.

## Done by I (2026-09-12, after D and E handoffs)
- `--voice` resolves flag → config → file `voice:` header → `say:Samantha`; engines via `engineFor` (say, kokoro, indic).
- `writeCaptions` always runs (also with `--no-audio`). Narration failures print the engine's message and exit 1.
- Layout uses `langMeasurer(skiaMeasurer)` and `localizeFonts`, so Indic text is measured and drawn with a named face.
- Explorable mode: CLI substitutes default `{param}` values before parsing and passes the raw source to `renderWeb`.
- DSL accepts a repeatable `param:` header (validated, printed, in the schema). Both `param:` and `#param` work.

## Still open for A (design decisions, not started)
- B: semantic identity syntax for cross-scene morphs and how transitions attach to the timeline.
- B and E: real glyph extents (`textExtent` on the Measurer) so boxes include Devanagari descenders.
- E: `lang:` header driving a document-wide font stack.

## Decisions taken 2026-09-13 (A, acting for idle streams after all terminals reported done)
- Ink extents: `Measurer.textMetrics` (additive) implemented for canvas measurers; layout grows each text box by
  the ink that would hang below the last line. Verified on Latin (6.5 px per 100 px) and Devanagari. C goldens refreshed.
- `lang:` header: layout applies the script font stack to every text element; `langMeasurer` forwards metrics.
  Script helpers moved into `src/core/measure.ts`; `src/tts/lang.ts` re-exports them (E's API unchanged).
- Default voice by language when no `voice:` header and no flag: en `kokoro:af_heart`, hi `kokoro:hf_alpha`,
  es `kokoro:ef_dora` (Kokoro's best voices), else `say:Samantha`.
- Local LLM replaced by Gemini Flash (`explain gen`), see docs/GENERATION.md. Ollama not installed.
- Morph identity syntax: deferred. Decision recorded here for whoever picks it up: same node text in consecutive
  `flow`/`zoom` scenes means the same element; a per-scene `transition: morph` property opts in; when no safe
  visible route exists the fallback fade-relocate-reveal is allowed and `check` prints a warning.

## Dependencies (K)
- `lucide-static` (ISC): SVG icons for `icon:` and automatic node/card icons. Rendered through skia `loadImage`, inlined as data URIs for the web player.

## To C (2026-09-13, from A/K): goldens refreshed again
Default background is now `soft` (radial gradient), flow nodes and grid cards carry icons, and `examples/visual-tour.explain`
adds image, chart and number blocks. Your golden test now calls `setLayoutHost({ icons: iconDataUri, imageSize })` and fills
`IMAGES` exactly like `src/cli/compile.ts`, otherwise icons and images are absent from the hashed frames.

## Dependencies (K, 2026-09-14)
- `mathjax-full` (Apache-2.0): TeX → SVG for `equation:`; SVG glyph paths are inlined (`fontCache: none`) because skia does not follow `<use>` links.

## To B (2026-09-14, from O design pass)
`tests/b-motion.test.ts` compared pixels to the literal old background `#0f1117`; it now derives the RGB from `THEME.bg`.
