# explain — project plan

Goal: one `.explain` file → narrated MP4 + interactive web page + slides/PDF, layout correct by construction,
runs offline, narrates in Indian languages. Publishable angle: constraint-solved layout versus the
render-then-repair loops of Code2Video / OmniManim / SGA. Details and citations in the landscape research doc.

## Status (2026-09-13)
Done: 13 blocks, header (theme, aspect, lang, voice, param), Kiwi layout with ink-aware text boxes, per-frame verifier
plus B's motion certifier, MP4 3.5x faster with preview, PNG/PDF/PPTX/Markdown slides, explorable single-file web
player, Kokoro narration (English, Hindi, Spanish) with SRT/VTT captions, Gemini generator, CLI with check/watch/init/gen.
Open: morph syntax (B has the engine), Indic Parler-TTS needs a Hugging Face login, benchmark and paper (H).

## Layout of the repo
```
src/core      dsl.ts layout.ts measure.ts measure-node.ts verify.ts draw.ts types.ts   (A, B)
src/targets   video.ts slides.ts web.ts player.ts                                    (C, D, G)
src/tts       index.ts + engines                                                     (E)
src/llm       generation from a topic                                                (F)
src/cli       index.ts                                                               (I)
tests/        node:test, run by `npm test`
docs/         CONTRACTS.md (frozen interfaces), DSL.md
examples/     golden inputs; every one must compile with zero violations
bench/        (H)
```

## How to hand a workstream to a terminal
Paste this, replacing X:
> You are working in ~/video-project on workstream X of docs/process/PLAN.md. Read CLAUDE.md, docs/process/PLAN.md and docs/process/CONTRACTS.md
> first. Only edit files your workstream owns. Do not use git. When done, run `npm run check`, then report:
> what changed, how you verified it, and any contract change requests.

Streams A–I are independent after this document. Two people editing the same file is the only conflict
risk, so ownership below is strict. If you need a change in a file you do not own, write the request at the
bottom of this file under "Contract changes" and stop at that boundary.

---

## A. DSL and layout blocks  — owns `src/core/dsl.ts`, `src/core/layout.ts`, `docs/DSL.md`, `examples/`
Goal: enough vocabulary to explain any CS/maths/science topic without a human touching coordinates.
- [x] Header block: `theme: dark|light`, `aspect: 16:9|9:16|1:1`, `font:` (W/H become per-document; keep 1920x1080 default)
- [x] `steps:` numbered vertical sequence with reveal
- [x] `grid:` 2x2 / 3x2 cards with title+body
- [x] `code:` monospaced block with optional line highlight (`- 3-5` items), no wrapping, shrink or LayoutError
- [x] `table:` header row + rows, column widths solved (equal-ish, TIE), cells wrap
- [x] `quote:` big quote + attribution
- [ ] `image:` local file, aspect-preserving fit inside a solved box, optional caption
- [ ] `chart:` bar / line from inline numbers (ties to dataviz rules later)
- [ ] Inline emphasis `*word*` rendered in accent colour (measure the styled run)
- [x] JSON Schema for the AST (`docs/explain.schema.json`, hand-written, validated against every example in tests); `src/core/print.ts` prints JSON back to `.explain`; F consumes both
- [ ] Better errors: which element could not fit and by how many pixels
- [ ] Property-based test: random valid documents never produce a violation
Acceptance: each block has an example file, a slide PNG that looks good, and passes `tests/layout.test.ts`.

## B. Motion and temporal constraints (research)  — owns `src/core/verify.ts`, `src/core/draw.ts` motion parts, `docs/MOTION.md`
Goal: safe motion beyond scale-in, including cross-scene morphs, with a proof-style checker.
- [ ] Formalize the current safety argument (box-contained entrances, similarity camera) in `docs/MOTION.md`
- [ ] Shared-identity elements across scenes (`flow` → `zoom` → `flow` with a node highlighted): tween positions between two solved layouts
- [ ] Tween checker: sample the path at N points, detect first collision, fall back to sequenced motion (move A, then B) which is always safe
- [ ] Solver-native alternative: add intermediate keyframe solves with ordering constraints and prove linear interpolation between adjacent keyframes is collision free when ordering is preserved (this is the paper's core lemma; write it down)
- [ ] Transition library: slide-in from edge (safe when the element's lane is empty), wipe, counter
- [ ] `verify.ts` becomes a proper test oracle with a JSON report
Acceptance: morph example with 0 violations at 60 fps; write-up in `docs/MOTION.md` with the lemma and a counterexample it excludes.

## C. Video target  — owns `src/targets/video.ts`
- [ ] 3x faster: worker pool drawing frames, or encode at 1280x720 for `--preview`
- [ ] Progress output (frames/s, ETA)
- [ ] 9:16 and 1:1 output once A lands aspect
- [ ] Burned-in captions option from `say` text with word timing from E
- [ ] Optional background music with ducking under narration
- [ ] Deterministic render test: hash of frame 0 of each example, fails on unintended visual change
Acceptance: `how-dns-works` renders in < 30 s at 1080p30 on this Mac; tests pass.

## D. Web target  — owns `src/targets/web.ts`, `src/targets/player.ts`
- [ ] Browser measurer (`canvasMeasurer` over an HTML canvas) so layout can run client-side
- [ ] Explorable mode: `param:` values in the spec become sliders; page re-solves layout live (bundle `@lume/kiwi`)
- [ ] Captions overlay, keyboard help, scene thumbnails, fullscreen
- [ ] Embed snippet and a `<explain-player>` web component
- [ ] Mobile layout for the controls
- [ ] Playwright test that plays 3 s and asserts the canvas is non-blank and the clock advanced
Acceptance: single `index.html` under 1 MB without audio, works from `file://` and http.

## E. Narration and languages  — owns `src/tts/`, `tts/` (Python sidecar), `docs/TTS.md`
- [ ] Engine registry: `--voice say:Samantha`, `--voice kokoro:af_heart`, `--voice indic:hi-IN-female`, `--voice piper:...`
- [ ] Python sidecar under `tts/` managed with `uv`; JSON over stdin/stdout; Node adapter spawns it
- [ ] Kokoro-82M (CPU, English + Hindi)
- [ ] AI4Bharat Indic Parler-TTS: Hindi, Tamil, Marathi (+ description-controlled voice); document model download and licence
- [ ] `lang:` header in DSL (with A) and language-aware fonts in measurement: Devanagari (Kohinoor/Noto), Tamil
- [ ] Captions: SRT and VTT from `say` text with per-scene timing; optional word timing via whisper
- [ ] Code-switch test set: Hindi sentence with English jargon, listen and grade
Acceptance: `examples/dns-hindi.explain` renders with Hindi narration and Devanagari text, 0 violations.

## F. Local LLM generation  — owns `src/llm/`, `docs/GENERATION.md`
- [x] ~~Ollama client~~ Gemini Flash client via REST (`src/llm/client.ts`), decision: no local model download; `LlmClient` interface leaves room for Ollama
- [x] Two-call pattern: reason about the topic in prose, then emit JSON constrained by A's schema
- [x] JSON → `.explain` printer (so the human-readable file is the artifact, not JSON)
- [x] Compile-feedback loop capped at 3 attempts: JSON, schema and layout errors are fed back
- [x] `explain gen "topic" --lang en|hi --seconds 90`
- [ ] Eval harness: 20 topics, metrics = parse rate, layout error rate, verifier violations (must be 0), scene count, human rubric
Acceptance: 18/20 topics compile first try with the 14b model; results table in `docs/GENERATION.md`.

## G. Slides and documents  — owns `src/targets/slides.ts`
- [x] PPTX export with editable text (pptxgenjs), speaker notes from `say`
- [x] Markdown/Slidev export
- [x] Light theme once A lands `theme` (deck background follows `scene.theme`)
Acceptance: PPTX opens in Keynote and PowerPoint with text selectable.

## H. Benchmark and publication  — owns `bench/`, `README.md`, `LICENSE`, `paper/`
- [ ] Implement a spatial-integrity metric matching MVQS as described in the SGA paper; run on all examples
- [ ] Reproduce 10 MMMC topics as `.explain` files; compare our verifier output to Code2Video sample frames (manual box annotation for theirs)
- [ ] MIT licence, `npm pack` works, `npx explain` entry
- [ ] Paper draft: problem, by-construction layout, temporal lemma from B, Indic narration, results
Acceptance: `bench/report.md` with numbers; README rewritten for public release.

## I. CLI and developer experience  — owns `src/cli/`
- [x] `explain check file` (no outputs), `explain watch file` (rebuild slides + reload the web player on save)
- [x] `explain init` scaffolds an example
- [x] Config file (`explain.config.json`) for voice, fps, theme
- [x] Clear error printing with the offending source line
Acceptance: watch mode round-trips a save in < 2 s. (measured 1.2 s on how-dns-works)

---

## Order and dependencies
- Start now in parallel: A, B, C, D, E, G, I.
- F needs A's JSON schema; can start with the current AST and swap later.
- H runs continuously, final push after B and E.
- Suggested 3-terminal split: (A + I), (B + C), (D + E). Then F, G, H.

## Contract changes (append here; owner of the affected file applies it)
- none yet

---

# Phase 2 (2026-09-13): quality, hardening, distribution

Three inputs merged: the quality list (sync, continuity, richer visuals), the repo review (`docs/process/repo-improvements.txt`),
and the OpenMontage read (agent-first distribution, style playbooks; AGPL, so ideas only, never code).

## Done today (terminal 1)
- Cinematic batch: `aspect: 2.39:1`, `look: film` (vignette + grain), `focus: blur`, `camera:` drift, `slate:`, `reveal:`,
  `dialogue:`, countdowns, procedural music with ducking, sfx. Showcase: `examples/showcase/last-packet-trailer.explain`.
  Cost: camera drift defeats the frame cache (every frame unique, ~5 fps render); optimisation noted under C.
- K first batch: icons, image, bar/line/pie charts, count-up number, backgrounds. The verifier caught a real 4 px
  overlap (line-chart value label vs point marker) during development, exactly as designed.
- Speech sync: `- item :: spoken sentence` in the DSL; one clip per sentence; items reveal at their cue and the rest
  dims; captions exact per sentence; verifier re-run after sync. Generator prompts write per-item narration.
- Review items 1 to 6: focus in the frame cache key; portrait PNG/PDF; watch server path containment; package
  allowlist (223 kB, was 111 MB) with `bin/explain`; LLM deadline + retry; sidecar deadline; generator structural
  checks; narration cache by content (`~/.cache/explain/tts`); atomic publish via staging dir; `explain doctor`;
  MIT licence; tests typechecked; README setup corrected.

## Streams (parallel, same ownership rules as above)

### J. Continuity and motion in authoring  — owns `src/core/verify.ts`, `src/core/draw.ts`, `src/core/sync.ts`, `docs/MOTION.md`; DSL syntax with A
Decision: same node text in consecutive `flow`/`zoom`/`steps` scenes = same element. `transition: morph` on a scene
opts in. No safe visible route → fade, relocate hidden, reveal, and `check` warns.
- [x] Wire `planSceneMorph` into the normal timeline (video + web), narration offsets defined once (`src/core/timeline.ts`, `src/core/transitions.ts`; `transition: morph|pan` in the DSL)
- [x] Wide-canvas camera: `transition: pan` slides the board between scenes (rigid common translation, safe by construction). Free 2-D board placement: open
- [x] Typewriter `reveal:`, count-down/up over a span (`over:`), camera drift `camera: push|pull|breathe` (one similarity per frame). Wipe and slide-in from an empty lane: open
- [x] `beat:` block (one word or number full screen), pause marks in narration (`...`)
- [x] Verification report: `report.html` per build with frames checked, collisions (0), motion certificates
Acceptance: morph example at 60 fps, 0 violations; report ships with every build.

### K. Visual richness  — owns `src/core/layout.ts` new blocks, `src/core/draw.ts` painters, `examples/`
- [x] `image:` local file or URL, aspect-preserving fit, caption (AI still background: later)
- [x] Icons: keyword → Lucide SVG (ISC) on flow nodes and grid cards, 420 keywords, `@name` override, `icons: off`
- [x] Real math: MathJax TeX → SVG (glyphs inlined for skia), solved like any image box; plain-text fallback without a host
- [x] Data: `chart:` bar/line/pie, `number:` count-up (progress bar: later)
- [x] Structure: `tree` (indent = depth, parent centred over children) and `cells: array|stack` with highlight and index. Graph, matrix, state machine: open
- [ ] Annotations: circle, arrow-to, underline, spotlight, solved clear of text
- [x] Backgrounds: `background: soft|grid|dots|plain` (soft is default). `style: chalk|paper|neon|kids` playbooks (palette, fonts, corner radius) land on `scene.palette`
Acceptance: each block has an example, a slide PNG reviewed, tests, and 0 violations at 30 fps.

### L. Sound  — owns `src/tts/`, `src/targets/video.ts` audio graph
- [x] Music bed with ducking under speech: procedural beds (`music: tense|warm|epic|calm`, synthesized by ffmpeg, no samples or licences), sidechain compression under narration
- [x] Sound effects: whoosh on pans, hit on beats, `sfx: off` to disable (tick generated, unused yet)
- [x] `dialogue:` block with a voice per speaker (`voices:` header); each line is its own clip in that voice
- [ ] Voice cloning (local, consent gate) via Indic Parler-TTS description or a cloning model
- [ ] Tamil/Marathi via ungated AI4Bharat Indic-TTS (FastPitch + HiFi-GAN, MIT) as fallback to Parler-TTS
- [ ] Word-level timing via whisper (MIT) for karaoke captions; keep per-sentence clips as the exact source of truth

### M. Script quality and evaluation  — owns `src/llm/`, `docs/GENERATION.md`, `bench/gen/`
- [ ] Prompt: hook in 5 s, one concrete example, callback at the end; ban "let's dive in", "key takeaways"
- [ ] Fact-check pass: second call flags quotes, dates, numbers; drop or mark uncertain claims
- [ ] Length control from measured speech, not word counts (regenerate a scene when >20% off)
- [ ] `make --from file.pdf|README.md|url`: summarize a document into scenes
- [ ] Style playbooks in the prompt (explainer, lecture, product demo, news, kids)
- [ ] Eval harness: 20 topics x 3 languages; attempts to compile, block variety, duration error, human 1-5 rubric; results table

### N. Distribution and product  — owns `bin/`, `skills/`, `README.md`, `docs/`, `src/cli/`
- [ ] Agent skill file (`skills/explain/SKILL.md`) so Claude Code, Cursor, Codex write `.explain` and call the compiler
- [ ] Platform profiles: `--for youtube|reels|linkedin|shorts` → aspect, length, caption style, safe zones
- [ ] `explain translate file --lang hi`: same visuals, narration and text translated
- [ ] Brand kit in config: logo corner, fonts, two colours
- [x] `explain studio`: split-pane local GUI (script, live slides, topic → script, look dropdowns, build with progress, video inline)
- [ ] Client-only web app: WebCodecs video export, kokoro-js narration, ffmpeg.wasm fallback
- [ ] Accessibility by construction: minimum contrast and font size as solver rules; reading-time rule
- [ ] CI: fast deterministic suite on every push; browser and TTS suites behind explicit provisioning

### O. Design system  — owns `src/core/fonts.ts`, `src/core/fonts-node.ts`, palettes in `src/core/types.ts`, roles in `src/core/layout.ts`
- [x] Bundled fonts (Inter, Fraunces, JetBrains Mono; OFL), registered with skia and embedded in the web player
- [x] Type roles with a scale, tracking and line height; headline roles shrink last
- [x] Palettes with a second accent; WCAG contrast test (text 7:1, muted 4.5:1, accents 3:1)
- [x] Fewer strokes: filled nodes, cards, bubbles; focus ring on the spoken item; compare sides in accent / accent2
- [x] Editorial composition (default): left-anchored display blocks with an accent rule; `composition: centered` to opt out
- [x] Motion hierarchy: headlines settle in 0.8 s, arrows draw after their nodes land
- [x] Content centred in the band below a title
- [ ] Palettes derived from references, not invented (a reference board per style)
- [ ] Icon scale variation and filled variants; Hindi and other-language icon keywords
- [ ] Editorial variants for chart, table and grid (asymmetric weight, a big number beside a small chart)

### H (unchanged): benchmark against Code2Video/OmniManim frames, paper draft.

## Suggested terminals
(J), (K), (L + M), (N + H). Terminal 1 continues on K first, then N.
