# explain

**Explainer videos from a text file, with layout that is solved instead of repaired.**

Write about twenty lines of text, or let an AI agent write them. Get a narrated MP4, editable PowerPoint and PDF
slides, an interactive web page and captions. Text never overlaps and never leaves the frame, because positions
and font sizes come from a constraint solver, not from the script.

![Four scenes from the demo videos: a flow, a grid, a Hindi timeline, a bar chart](docs/assets/demo.gif)

```
title: How UPI payments work
  sub: From scan to paid, in about two seconds
  say: You scan a code, type a PIN, and the money has moved.

flow: @smartphone Your app -> @network NPCI -> @landmark Your bank -> @store Shop's bank
  say: Every payment passes through four parties.
  - Your app :: Your app starts the request.
  - NPCI :: NPCI, the national switch, routes it.

chart: bar
  title: UPI payments per year (billions)
  - 2019-20 | 12.5 :: Twelve billion in twenty nineteen.
  - 2023-24 | 131 :: And a hundred and thirty one billion four years later.
```

The scripts behind the demo are in [`examples/showcase/`](examples/showcase):
[UPI payments](examples/showcase/upi-payments.explain),
[the project explaining itself](examples/showcase/explain-intro.explain) and
[the monsoon, in Hindi](examples/showcase/monsoon-hindi.explain).

## The idea

Tools that have a model write animation code (for Manim, Remotion or HTML) get layout wrong often enough that
they add a repair stage: render, find the collisions, ask the model to fix them, render again.

Here the script cannot contain a coordinate. It says *what to show and what to say*; a Cassowary constraint
solver ([Kiwi](https://github.com/lume/kiwi)) decides *where*, under required rules: inside the frame, never
touching a sibling, shrink text before anything moves, never below a readable size. If the rules cannot all
hold, the build stops with one line: which script line, and what to shorten. A verifier then replays every frame
of every scene and transition before anything is rendered.

```
.explain ──parse──▶ scenes ──solve──▶ boxes + font sizes ──verify every frame──▶ MP4 · PPTX · PDF · web page
```

**[How it works](docs/HOW-IT-WORKS.md)** walks through the four stages, with the constraint strengths and a
worked example.

### What is guaranteed, and what is not

| Guaranteed for every emitted frame | Not guaranteed |
|---|---|
| No two solver-placed boxes overlap | A good-looking scene: correct can still be plain |
| Nothing solver-placed leaves the safe area | Decoration (arrows, bullets, connectors) is placed by arithmetic and tested, not solved |
| Text is never smaller than the minimum for its role | Pixels: the verifier checks boxes, so it is as good as the font measurement |

**Measured, not only claimed.** `npm run proof` writes 1,000 random scripts over every scene kind, four frame
shapes and five styles, compiles each and checks every frame. Last run (seed 1): 901 compiled, 99 refused with a
layout error, 256,441 frames checked, **0 broken frames, 0 crashes**. A smaller run is part of the test suite.

### One script, three languages

![The same five-stage flow in English, German and Hindi](docs/assets/languages.png)

The same script translated ([English](examples/languages/order-en.explain),
[German](examples/languages/order-de.explain), [Hindi](examples/languages/order-hi.explain)). German compounds do
not fit one row at a readable size, so the compiler arranged that flow in rows; nothing in the script asks for it
and nothing was adjusted by hand. A scene has a short list of arrangements, each solved under the same required
rules, and the one with the largest text is kept.

When nothing fits, the error says what would:

```
order.explain:3: layout error: content cannot fit on screen even at minimum font size; use fewer nodes or
shorter labels: it fits with the first 12 of 14 nodes (cut from "An extraordinarily long node…"), or with no
text longer than 33 characters (the longest has 44: "An extraordinarily long node…")
```

Both figures come from solving the reduced scene, so the fix they name is one that works.

## Quick start

Requires Node 20+ and `ffmpeg`. The neural voice also needs [`uv`](https://docs.astral.sh/uv/).

```sh
git clone https://github.com/YOGESH256/explain.git && cd explain
npm install
npm run explain -- doctor                                   # checks ffmpeg, fonts, voices

# no extra setup (macOS system voice); anywhere else use --no-audio
npm run explain -- examples/showcase/upi-payments.explain -o out-upi --voice say:Samantha
open out-upi/video.mp4 out-upi/slides.pdf out-upi/index.html

# the neural voice the demos use: drop --voice
npm run explain -- examples/showcase/upi-payments.explain -o out-upi
```

`npm run check` runs the type checker and the full test suite. `npm link` puts `explain` on your PATH.

The neural voice is Kokoro-82M, run on your CPU by a small Python sidecar. Its first use is slow: `uv` installs
about 1.2 GB of Python packages and downloads about 310 MB of model weights. After that one-time download,
nothing leaves the machine unless you ask a model to draft a script. Clone to a short path: the speech front
end fails on paths longer than about 150 characters, and `doctor` warns about it.

## Use it from an AI agent

The format is small and cannot break layout, which makes it a good target for coding agents: the agent writes
the script, `explain check` answers in under a second with either the scene list or the one line to fix, and
there is nothing to look at and repair.

[`skills/explain-video`](skills/explain-video/SKILL.md) is a ready skill for Claude Code and other agents that
read `SKILL.md` files. Put `explain` on your PATH (`npm link`), copy the folder into your agent's skills
directory (for Claude Code, `~/.claude/skills/`), then ask for "a 60 second explainer of this document".

```
$ explain check talk.explain
talk.explain: ok. 5 scenes, about 44.4s, 16:9 dark, 1292 frames verified
   2. flow      16.4s  say: The vaccine carries a harmless piece of a germ. …
      icons: Vaccine=syringe, Immune cells=shield, Antibodies=crosshair, Memory cells=brain

$ explain check crowded.explain
crowded.explain:1: layout error: content cannot fit on screen even at minimum font size; use fewer bars, shorter labels, smaller values or a shorter unit
```

## Commands

```
explain build <file.explain> [-o dir] [--voice NAME] [--preview] [--no-audio] [--no-video]
explain check <file.explain>          parse, solve, verify every frame; lists scenes, icons, transitions
explain watch <file.explain>          rebuild slides and the web player on save, live reload
explain init [name]                   starter file and config
explain studio                        local editor with live preview (http://127.0.0.1:4500)
explain make "<topic>" [--seconds 90] [--lang hi]     draft the script with a model, then build
explain doctor                        environment check with fixes
```

`explain <file>` is shorthand for `build`. In a checkout, run `npm run explain -- <args>`. `make` needs
`OPENROUTER_API_KEY` or `GEMINI_API_KEY` in `.env`. Only `make`, `gen` and Studio's "draft with AI" call a
model. Details: [docs/CLI.md](docs/CLI.md).

## The format

22 scene kinds: title, flow, zoom, steps, compare, grid, table, code, timeline, equation (TeX), callout, quote,
list, image, chart, number, beat, tree, cells, slate, reveal, dialogue. `- item :: sentence` gives an item its
own narration; it appears when that sentence is spoken. Header lines choose theme, accent, aspect ratio
(16:9, 9:16, 1:1, 2.39:1), language, voice, transitions, camera and music.
Full reference: [docs/DSL.md](docs/DSL.md).

## Studio

`npm run studio` opens a local editor: script on the left, the real animated preview on the right, design
controls, templates, draft recovery and export. Editing and preview need no model key.

![Studio with a script editor, animated canvas, and scene timeline](docs/assets/studio.png)

A separate **Cinema** workspace turns still photos into a short film with camera moves; see
[its guide](src/cli/cinema/GUIDE.md).

## Repository map

| path | role |
|---|---|
| `src/core/` | parser, constraint layout, verifier, drawing (no Node imports, shared with the web player) |
| `src/targets/` | video, slides, PowerPoint, Markdown, web player |
| `src/tts/` | narration engines (Kokoro, Indic Parler-TTS, macOS `say`), cache, captions |
| `src/llm/` | topic → outline → script, with compile errors fed back to the model |
| `src/cli/` | commands, Studio, Cinema, `doctor` |
| `skills/explain-video/` | the agent skill |
| `tests/` | compiler, layout, golden frames, HTTP, browser and narration tests |
| `docs/` | [how it works](docs/HOW-IT-WORKS.md), [format](docs/DSL.md), [CLI](docs/CLI.md), [motion safety argument](docs/MOTION.md), [narration](docs/TTS.md) |
| `docs/process/` | how the work was organised: plan, contracts between workstreams, review notes |

## Status and limits

Working prototype, used end to end on macOS. Known limits:

- Visual range is the 22 scene kinds. There is no free-form animation, stock footage or generated imagery.
- Scenes are correct but can look sparse; filling the frame better is the next layout work.
- Video encoding takes about as long as the video itself.
- Narration voices: eight languages through Kokoro, more Indian languages through Indic Parler-TTS; quality
  varies by language.
- Developed and tested on macOS; Linux and Windows are untested.

## Background

The approach came out of a survey of open explainer-video generators and video-as-code tools (Code2Video,
OmniManim, SGA, TheoremExplainAgent, HyperFrames). Where they deal with layout at all, they do it after
generating: a vision critic, a geometry check or a lint pass, then a fix. This project tests the opposite bet,
that a declarative script plus a solver removes the repair loop.

How the code was built: with AI coding agents working in parallel under written rules, file ownership and a
test suite every change must pass. The plan, interface contracts and hand-over notes are kept in
[`docs/process/`](docs/process).

MIT licence. Bundled fonts (Inter, Fraunces, JetBrains Mono) are under the SIL Open Font Licence; icons are
[Lucide](https://lucide.dev) (ISC).
