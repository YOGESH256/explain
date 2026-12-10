# Narration engines (workstream E)

`--voice <engine>:<voice>` selects an engine from the registry in `src/tts/index.ts`.
A bare voice name (`--voice Samantha`) still means `say:Samantha`.

| spec | engine | runs where | languages | quality |
|---|---|---|---|---|
| `say:Samantha` | macOS `say` | in-process, `/usr/bin/say` | English (other voices if installed) | ok, robotic |
| `kokoro:af_heart` | Kokoro-82M | Python sidecar, CPU | English (a*/b* voices), Hindi (h* voices) | very good |
| `indic:hi-IN-female` | AI4Bharat Indic Parler-TTS | Python sidecar, CPU or MPS | 20 Indic languages + English | good, slow |
| `indic:Divya` | same, named speaker | | | |
| `piper:...` | not implemented; registry returns a clear error | | | |

The sidecar is a `uv` project in `tts/` that speaks JSON lines over stdin/stdout. Node spawns
`uv run --project tts python -m explain_tts` on first use and keeps it alive for the whole run so the
model loads once. Set `EXPLAIN_TTS_PY=<python>` to bypass uv, `EXPLAIN_TTS_DEVICE=cpu|mps` to pin the
torch device (default: cpu; MPS is optional and only used when requested).

## Protocol

One JSON object per line. Requests:

```json
{"id":1,"op":"ping"}
{"id":2,"op":"synth","engine":"kokoro","voice":"hf_alpha","text":"...","out":"/abs/01.wav"}
{"id":3,"op":"synth","engine":"indic","voice":"hi-IN-female","text":"...","out":"/abs/02.wav","description":"optional style prompt"}
{"id":4,"op":"quit"}
```

Responses: `{"id":2,"ok":true,"file":"/abs/01.wav","dur":3.21,"sr":24000}` or `{"id":2,"ok":false,"error":"..."}`.
Anything the models print goes to stderr; stdout carries only responses. This holds for native libraries too: the
server keeps a private copy of the protocol pipe and points file descriptor 1 at stderr. A request that misses its
deadline (`EXPLAIN_TTS_TIMEOUT_MS`, default 600 s) ends the sidecar; the next request starts a fresh one.

## Voice specs

- `kokoro:<voice>` — Kokoro voice id. First letter picks the language pipeline: `a` American, `b` British,
  `h` Hindi (`hf_alpha`, `hf_beta`, `hm_omega`, `hm_psi`), `e` Spanish, `f` French, `i` Italian, `p` Portuguese,
  `j` Japanese, `z` Chinese. Hindi goes through espeak-ng G2P (bundled by `espeakng-loader`, no brew install).
- `indic:<lang>-<REGION>-<gender>` — e.g. `hi-IN-female`, `ta-IN-male`, `mr-IN-female`. Maps to the model
  card's recommended speaker and builds a description prompt. Region is ignored except for matching.
- `indic:<SpeakerName>` — any of the 69 named speakers, e.g. `Divya`, `Rohit`, `Jaya`, `Sunita`.
- Indic Parler-TTS detects the language from the text itself, so a Hindi `say:` line with English jargon
  (code-switching) needs nothing extra.

Recommended speakers from the model card: Hindi `Rohit` (m) `Divya` (f); Marathi `Sanjay` (m) `Sunita` (f);
Tamil `Jaya` (f), `Kavitha` (f). Tamil has no male speaker on the card; `ta-IN-male` uses a generic
"male speaker" description.

## Models: downloads, sizes, licences

Nothing is fetched at install time. Weights download on first `synth` into `~/.cache/huggingface/hub`
(override with `HF_HOME`). Sizes below are the exact file sizes from the Hugging Face API on 2026-09-12.

| model | repo | files | size | licence |
|---|---|---|---|---|
| Kokoro-82M | `hexgrad/Kokoro-82M` | `kokoro-v1_0.pth` + one `voices/*.pt` per voice used | 327.2 MB + 0.5 MB per voice (all 54 voices: 28.3 MB) | Apache-2.0 (model); training data includes synthetic audio, see model card |
| Indic Parler-TTS | `ai4bharat/indic-parler-tts` | `model.safetensors`, `tokenizer.json`, `tokenizer.model`, configs | **3,751.3 MB** model + 12.1 MB tokenizers | Apache-2.0 (model card). Trained on IndicVoices-R, Rasa, LIMMITS, Google-crowdsourced Indic corpora; check each dataset licence before commercial redistribution of outputs |
| flan-t5-large tokenizer | `google/flan-t5-large` | `spiece.model`, `tokenizer.json` (description tokenizer only, no weights) | 3.3 MB | Apache-2.0 |

Python packages (into `tts/.venv`, one-off): torch 2.14 arm64 wheel ~ 70 MB, transformers 4.46.1, kokoro 0.9.4,
misaki 0.9.4 with `espeakng-loader` (bundles espeak-ng), spacy + `en_core_web_sm` (Kokoro English G2P,
~12 MB, fetched by misaki on first English synth), parler-tts 0.2.3, descript-audio-codec. The venv is
about 1.4 GB on disk.

Total first-run download for the full Hindi/Tamil/Marathi path: **~4.1 GB** (3.76 GB Indic Parler-TTS +
0.33 GB Kokoro + tokenizers), plus ~1.4 GB of Python packages installed by `uv sync`.

Kokoro requires Python `<3.13`; `tts/.python-version` pins 3.12 and uv installs it if missing.

## Speed on this Mac (M-series, CPU)

- Kokoro: measured on 2026-09-12 with the machine at load average 29 (three agents plus a VM):
  import + model load 15–20 s, then 8–15 s per narration line on CPU. Unloaded, Kokoro-82M is documented
  at well under real time; expect ~1 s per line. The sidecar stays up for the whole run so the load cost
  is paid once. `torch.get_num_threads()` was 4; more threads did not help under contention.
- Indic Parler-TTS: not measured here, the repo is gated (see "Blocked" in docs/requests/e.md). Expect
  ~15 s model load and roughly real time generation on CPU. `EXPLAIN_TTS_DEVICE=mps` is opt-in because
  parler-tts has open MPS issues.

## Captions

`narrate()` writes `captions.srt` and `captions.vtt` next to the audio folder (i.e. in the output
directory): one cue per scene, timed from the scene's start plus the fade-in to the end of its narration
clip (or the scene end when there is no clip). Sentences longer than ~80 characters are split into
several cues proportionally to character count. `src/tts/captions.ts` exports `srt()`, `vtt()` and
`writeCaptions()` for the CLI to call directly (also with `--no-audio`, where cue length falls back to the
scene duration). The pure timing code lives in `src/tts/cues.ts` (no Node imports) so the web player's
captions overlay uses the same cues. Word-level timing via whisper is not implemented.

## Fonts and measurement

`src/tts/lang.ts` (no Node imports, bundled into the web player too):

- `scriptOf(text)` detects `devanagari`, `tamil`, `bengali`, `gujarati`, `telugu`, `kannada`, `malayalam`, `gurmukhi`, `latin`.
- `fontStack(script)` returns a CSS family list that keeps Latin glyphs in the document sans and adds a real
  script font after it: Devanagari `Kohinoor Devanagari, Devanagari Sangam MN, Noto Sans Devanagari`;
  Tamil `Tamil Sangam MN, Noto Sans Tamil`. All of those ship with macOS; Noto is the Linux fallback.
- `langMeasurer(base)` wraps any `Measurer` so text is measured with `fontStack(scriptOf(text))`.
- `localizeFonts(scenes)` rewrites `font` on every text element the same way, so what was measured is what
  is drawn. Both must be applied together (measure with the wrapper, then localize the resolved scenes).

Why it matters: skia-canvas and Chrome both fall back per glyph, but the fallback face is not the one
listed, so bold weights are synthesised and widths differ from the face that a browser picks. Naming the
face makes measurement and rendering agree on every platform. Kohinoor Devanagari's ascent+descent is
1.5 em versus 1.2 em for Helvetica; actual glyph extents of typical Hindi lines are about 1.1 em, so the
document line height of 1.25 still clears adjacent lines.
