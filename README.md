# explain — explainer videos as code, with layout that cannot be wrong

Write one short `.explain` text file, or let a model write it from a topic. Get a narrated MP4, an interactive
web page, PDF and PowerPoint slides, and captions. Nothing ever overlaps or leaves the frame: positions and font
sizes are solved by a constraint solver (Cassowary via `@lume/kiwi`), then every frame is re-checked by an
independent verifier. Speech and visuals are in sync: each item appears exactly when its sentence is spoken.

```sh
npm install
npm run explain -- doctor                                  # checks ffmpeg, fonts, voices, models, keys
npm run explain -- make "How coffee affects sleep" --seconds 60
open out/how-coffee-affects-sleep/video.mp4
npm run studio                                             # or: a local GUI at http://127.0.0.1:4500
```

## A workspace for your next explanation

Studio brings the script, design, and motion preview into one local workspace. Edit with syntax highlighting,
pick a visual style, and scrub through the actual scene animations. The storyline lets you jump between scenes;
double-click a scene to find it in the script. Drafts survive reloads, and replacing a story keeps a recovery copy.

![Studio with a script editor, animated canvas, and scene timeline](docs/assets/studio.png)

Start from a template, import a `.explain` file, or generate a first draft from a topic. Export a narrated video
or just a presentation, then download the formats actually produced. Editing and silent previews need no model
key; AI drafting sends the topic to your configured provider. See [the Studio guide](docs/CLI.md#studio).

**Cinema** opens a separate image-to-film workspace from the sidebar. Import real photos, arrange a sequence,
direct smooth camera moves, choose a film look, and export an MP4 with an optional synthesized soundtrack.
The editor and renderer run locally without an API key. An optional local FLUX adapter adds text-to-image
generation after you install its runtime and pretrained weights. This version animates still images;
it does not generate moving subjects like Veo. See [Cinema setup and capabilities](src/cli/cinema/GUIDE.md).

Requires Node 20+ and `ffmpeg`. Clone to a short path (for example `~/explain`): espeak-ng, used by the Kokoro
voice, breaks on paths longer than about 150 characters and `doctor` warns about it. Layout, slides and the web
player are fully offline. Narration is Kokoro-82M on
CPU through a Python sidecar (`uv`, 327 MB weights on first use); macOS `say` works with zero setup. Only script
generation (`make`, `gen`) calls a model: put `OPENROUTER_API_KEY` or `GEMINI_API_KEY` in `.env`.

## Commands

```
explain make "<topic>" [--lang hi] [--seconds 90] [--audience ..] [--tone ..] [-o dir] [--voice ..] [--preview]
explain build <file.explain> [-o dir] [--fps N] [--voice NAME] [--preview] [--no-audio] [--no-video] [--no-web]
explain check <file.explain>          parse, solve, verify every frame, list the scenes; writes nothing
explain watch <file.explain>          rebuild slides and the web player on save, live reload
explain gen "<topic>" [-o file]       write the .explain file only
explain init [name]                   starter file and config
explain doctor                        environment check with fixes
explain studio                        local GUI: write, preview, build
```

Every stage reports progress; errors point at `file:line` with the source line. Details in `docs/CLI.md`.

## The `.explain` format

```
lang: en
background: dots

title: How HTTPS Keeps You Safe
  sub: What the padlock actually does
  say: Every time you see a padlock, three promises are being kept.

flow: You -> Coffee shop Wi-Fi -> Internet -> Bank
  say: Your request takes a long road.
  - Coffee shop Wi-Fi :: It goes through a Wi-Fi run by someone you have never met.
  - Bank :: And finally reaches the bank.

steps: The handshake
  - Hello | The browser lists its ciphers :: First, hello.
  - Certificate | The bank proves who it is :: Second, the certificate.

chart: bar
  title: Demand through the day
  - 6am | 22 :: Demand is low at six.
  - 6pm | 41 :: And peaks at six in the evening.

number: 8,760 hours
  label: A year of keeping the lights on
```

22 blocks: title, flow, zoom, steps, compare, grid, table, code, timeline, equation (TeX), callout, quote, list,
image, chart, number, beat, tree, cells, slate, reveal, dialogue. Transitions morph or pan between scenes; film look,
camera drift, procedural music and effects are headers. Bundled Inter, Fraunces and JetBrains Mono, four style playbooks. Headers: theme, aspect (16:9, 9:16, 1:1), lang, voice, background, icons, param. Icons appear on
flow nodes and cards from their words. `- item :: sentence` gives an item its own narration; it is revealed and
highlighted while that sentence plays. Full reference: `docs/DSL.md`.

## Why it is different

Every other topic-to-video tool lets a model place things, renders, looks for overlaps, and retries. Here the
model only writes the script. Geometry comes from the solver under hard rules (inside the frame, never touching a
sibling, shrink text before anything moves), motion is limited to transforms that provably stay inside each
element's final box, and `src/core/verify.ts` replays every frame to confirm it. A weak model can write a boring
script; it cannot produce a broken frame. The layout guarantee, the motion argument (`docs/MOTION.md`) and the
one-source-many-targets pipeline are the parts nothing else has.

## Pipeline

```
.explain ─parse─▶ Scene[] ─solve (Kiwi)─▶ ResolvedScene[] ─verify every frame─▶ layout.json
                                              │  narration per sentence → cue times → reveal + focus
                                              ├─▶ skia frames → ffmpeg → video.mp4 (+ captions.srt/.vtt)
                                              ├─▶ PNG per scene, slides.pdf, slides.pptx (editable), slides.md
                                              └─▶ index.html: same drawing code, scrub bar, sliders re-solve live
```

| path | role |
|---|---|
| `src/core/` | parser, constraint layout, verifier, drawing (no Node imports), sync, icons |
| `src/targets/` | video, slides, pptx, markdown, web player |
| `src/tts/` | narration engines (say, kokoro, indic), cache, captions, fonts per script |
| `src/llm/` | outline → JSON → `.explain` generation with compile feedback |
| `src/cli/` | commands, progress, config, doctor |
| `tests/` | `npm run check`: typecheck, compiler, output, HTTP, browser, and narration tests |
| `docs/` | DSL, CLI, contracts, motion, TTS, generation, plan handoffs |

## Working on it

`PLAN.md` lists the workstreams with strict file ownership so several agents can work in parallel; `CLAUDE.md`
has the rules; `docs/TERMINALS.md` has the paste-ready prompts. The [project review](docs/REVIEW.md) records the
Studio improvements and the next engineering priorities. MIT licence.
