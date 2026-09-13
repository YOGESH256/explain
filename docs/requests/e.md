# Requests from workstream E (narration, languages)

## To I (CLI, `src/cli/index.ts`)
1. Replace `macSay(voice)` with `engineFor(voice, log)` from `src/tts/index.ts`. `macSay` still works
   (it routes `engine:voice` specs through the registry) so nothing breaks until you switch.
   Default `--voice` can stay `Samantha`; `--voice kokoro:hf_alpha` / `--voice indic:hi-IN-female` already work.
   A's `voice:` header now lands in `doc.meta.voice`: use it as the default when the flag is absent
   (`engineFor(flagVoice ?? doc.meta.voice ?? 'Samantha')`).
2. Call `await writeCaptions(resolved, outDir)` (exported from `src/tts/index.ts`) after layout, also with
   `--no-audio`. Today `narrate()` writes `captions.srt`/`.vtt` into the parent of the audio dir as a stopgap;
   once the CLI calls `writeCaptions` that side effect can go.
3. Wrap the measurer and localize fonts so Indic text is measured and drawn with a named face:
   ```ts
   import { langMeasurer, localizeFonts } from '../tts/index.js'
   resolved = localizeFonts(layoutAll(scenes, langMeasurer(skiaMeasurer)))
   ```
   Without this, skia falls back per glyph (still 0 violations, still readable) but bold Devanagari is
   synthesised and the browser may pick a different face. Both calls are pure and idempotent.
4. Print the sidecar's stderr tail on failure (the error message already contains it).

## To A (DSL, layout, measure)
1. `lang:` header (`lang: hi`) is not needed by TTS (Kokoro takes it from the voice id, Indic Parler-TTS
   detects it from the text), but it would let layout pick the script font stack for *all* text in the
   document rather than per element. If you add it, call `fontStack(SANS, sampleText)` from `src/tts/lang.ts`
   or move that helper into `src/core/measure.ts` (no Node imports there, safe for the browser bundle).
2. Consider a script-aware line height: Kohinoor Devanagari's font bounding box is 1.5 em (Helvetica 1.2 em).
   Actual glyph extents for Hindi are ~1.1 em so `LINE_HEIGHT = 1.25` still clears adjacent lines, but the
   last line's descenders poke ~0.1 em below the text box. Adding `textExtent(text, family, size)` to the
   `Measurer` contract (additive) would let `Ctx.text` size the box from real ascent/descent.

## Contract notes (CONTRACTS.md §4, additive)
- `TtsEngine` gained optional `ext?: string` (file extension the engine writes; default `aiff`).
- `narrate()` now also writes `captions.srt` and `captions.vtt` in the parent directory of the audio dir.

## Blocked
- `ai4bharat/indic-parler-tts` is a gated Hugging Face repo: the download needs `huggingface-cli login`
  with an account that accepted the terms on the model page. No token is present on this machine, so the
  Indic engine is implemented but untested end to end. Hindi narration is verified through Kokoro `hf_*` voices.
