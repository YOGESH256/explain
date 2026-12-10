# CLI

```
explain build <file.explain> [-o dir] [--fps N] [--voice NAME] [--preview] [--no-audio] [--no-video] [--no-web]
explain check <file.explain>
explain watch <file.explain> [-o dir] [--port 4400]
explain init [name]
explain studio [--port 4500] [-o dir]
explain gen "<topic>" [--lang hi] [--seconds 90] [-o file.explain]
```

`explain <file.explain>` is shorthand for `build`. During development run it as `npm run explain -- ...`.

| command | does | writes |
|---|---|---|
| `build` | parse, lay out, verify every frame, narrate, render | `layout.json`, `slides/*.png`, `slides.pdf`, `slides.pptx`, `slides.md`, `index.html`, `captions.srt/.vtt`, `audio/`, `video.mp4` |
| `check` | parse, lay out, verify; prints one line per scene with duration and narration, the icon each flow node and grid card got (`none` when it has no picture), and each scene's transition; an `@icon` that does not exist is a warning | nothing |
| `watch` | rebuilds slides and the web player on every save, serves the output dir with live reload and an error overlay | slides, `index.html` |
| `init` | starter `.explain` covering the common blocks, plus `explain.config.json` | two files |
| `studio` | local editor with animated preview, design controls, templates, draft recovery, and video/presentation export. AI drafting calls the configured provider; editing and preview work without a key | `out-studio/builds/<id>/` |
| `gen` | writes a `.explain` file from a topic with Gemini Flash; needs `GEMINI_API_KEY` (docs/GENERATION.md) | one file |

## Studio

Run `npm run studio` and open http://127.0.0.1:4500. Override the port and working directory with
`npm run studio -- --port 4501 -o my-studio`.

- **Write:** edit the highlighted `.explain` script, import a file, or choose a template. Changes automatically
  recompile after a short pause. The last valid preview stays visible if an edit has an error.
- **Design:** choose aspect ratio, theme, background, style, accent, composition, camera, transitions, narrator,
  and music. The controls update the script; custom header values stay visible.
- **Preview:** play the actual scene animations, scrub, select a thumbnail, or open fullscreen. Double-click a
  thumbnail to jump to its source line. The preview is silent; narration can extend timing during export.
- **Keep your work:** the current draft is saved in browser storage for this Studio address. Importing a file,
  opening a template, or using an AI draft keeps the previous story under **Guide → Restore previous draft**.
  Download a `.explain` copy for durable storage or to move between browsers. Relative image paths are resolved
  from the Studio working directory; imported scripts do not upload their neighboring image files.
- **Draft with AI:** add a provider key to `.env`, restart Studio, and use **Create**. Review the generated draft
  before applying it. The topic is sent to the configured provider. No key is needed for other editing features.
- **Export:** choose video plus presentation, or presentation only. Turn narration off for a quick build without
  a voice model. The export captures the script at the moment you start; you can keep editing while it runs.
  Progress survives a page reload while the server remains running. Finished exports include the exact
  `source.explain` used and links to the formats that exist. Video is streamed with seek support.

Keyboard shortcuts: **Space** plays/pauses outside the editor; **⌘/Ctrl S** downloads the script;
**⌘/Ctrl Enter** refreshes the preview; **Tab** inserts two spaces in the editor. Tabs and dialogs support
keyboard navigation. The layout also fits a phone, with the preview above the editor.

Studio listens on loopback only. JSON endpoints enforce same-origin requests, bounded input size, and one
active export. Previews use separate temporary source snapshots. Completed export files are retained in the
working directory; draft storage and job polling are local to the browser and current server session.

## Cinema workspace

Open **Cinema** in Studio's sidebar, or visit `/cinema` on the same server. The separate workspace supports
real photo uploads, an editable 1–12-shot sequence, 4/6/8-second shots, camera push/pull/pan, four color treatments,
and landscape, portrait, or widescreen export. Space plays the preview and Cmd/Ctrl S downloads the project.
The ambient score is synthesized by ffmpeg. All photo editing and MP4 rendering work offline.

Each export captures the current project and publishes its MP4 and project file only after rendering finishes.
Cinema assets are saved in `out-studio/builds/cinema-<uuid>/`, and finished job records survive server restarts.
Project downloads contain local image references; keep or copy the output folder with the project.
The first visit loads a bundled, credited NASA photograph for a working demo.

Optional local image generation uses `EXPLAIN_CINEMA_BIN` and `EXPLAIN_CINEMA_MODEL`, both absolute paths.
The adapter runs a local MFLUX/FLUX.2 Klein 4B installation with Hugging Face offline mode enabled.
No runtime or weights are downloaded automatically. The runtime and pretrained model remain upstream
dependencies; the project owns the shot editor and film renderer. See the bundled `/cinema/guide` for setup,
or [the source guide](../src/cli/cinema/GUIDE.md). This mode animates still images, including generated ones;
it does not synthesize independent subject motion.

## Config

`explain.config.json` next to the input file, else in the current directory. Flags win over config.

```json
{ "out": "out", "fps": 30, "voice": "say:Samantha", "audio": true, "video": true, "web": true, "preview": false, "port": 4400 }
```

Voice resolution: `--voice` flag, else config, else the file's `voice:` header, else the default for the file's
`lang:` (a Kokoro voice for en, hi, es, fr, it, pt, ja, zh; `say:Samantha` otherwise). If that default cannot load
(Kokoro not installed, the model download refused), an English build on macOS falls back to `say:Samantha` and says
so; a voice you chose is never swapped, and other languages fail with the reason and a hint.
Engines: `say:`, `kokoro:`, `indic:` (docs/TTS.md).

`build` and `make` check for `ffmpeg` and `ffprobe` before doing anything (`make` before the model is called);
`--no-video --no-audio` needs neither. `--fps` takes a whole number from 1 to 120.

`watch` serves the output folder on `127.0.0.1` and answers only requests addressed to `127.0.0.1:<port>` or
`localhost:<port>` from its own page; anything else gets 403.
Captions (`captions.srt`, `captions.vtt`) are always written. Explorable mode turns on when the file has `param:` headers.

```json
{}
```

## Exit codes

| code | meaning |
|---|---|
| 0 | ok |
| 1 | syntax or layout error; message is `file:line: kind: message` followed by the source line |
| 2 | the verifier found a bad frame after a successful solve. That is a compiler bug; report it with the file |

## Errors

```
out-a/bad.explain:2: syntax error: unknown block "bogus" (known: title, compare, flow, ...)
   2 | bogus: x
     | ^
```
