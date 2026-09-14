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
| `check` | parse, lay out, verify; prints one line per scene with duration and narration | nothing |
| `watch` | rebuilds slides and the web player on every save, serves the output dir with live reload and an error overlay | slides, `index.html` |
| `init` | starter `.explain` covering the common blocks, plus `explain.config.json` | two files |
| `studio` | local GUI at http://127.0.0.1:4500: script on the left, live slides on the right, a topic box that writes the script, dropdowns for style, accent, theme, aspect, camera, music, transitions and voice, Build with stage progress and the video inline. One build at a time; nothing leaves your machine | `out-studio/builds/<id>/` |
| `gen` | writes a `.explain` file from a topic with Gemini Flash; needs `GEMINI_API_KEY` (docs/GENERATION.md) | one file |

## Config

`explain.config.json` next to the input file, else in the current directory. Flags win over config.

```json
{ "out": "out", "fps": 30, "voice": "say:Samantha", "audio": true, "video": true, "web": true, "preview": false, "port": 4400 }
```

Voice resolution: `--voice` flag, else config, else the file's `voice:` header, else `say:Samantha`. Engines: `say:`, `kokoro:`, `indic:` (docs/TTS.md).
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
