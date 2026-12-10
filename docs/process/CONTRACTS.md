# Contracts (frozen; additive changes only)

Every workstream talks to the others only through these. Change one only by editing this file first and
announcing it in docs/process/PLAN.md "Contract changes".

## 1. DSL AST — `src/core/types.ts: Scene`
Output of `parse()`. One object per block. Adding a block kind = add a union member + parser case + layout
function + entry in `docs/DSL.md` + example. Never change existing fields.

## 2. Resolved layout — `src/core/types.ts: ResolvedScene`
Plain JSON. Absolute boxes in a 1920x1080 world, font sizes, `enter` times (seconds, `-1` = already
visible), optional `camera` move, optional `audio`. Every target consumes only this. Serialized to
`out/layout.json`. Rules a producer must guarantee:
- every `solid` element stays inside the frame while visible (after camera) if `enter >= 0`
- no two `solid` elements intersect at any frame
- entrance animation stays inside the final box (opacity, scale <= 1 about own centre, self-reveal)
`src/core/verify.ts: checkAll()` is the executable form of these rules; targets may call it.

## 3. Measurer — `src/core/measure.ts: Measurer`
`textWidth(text, family, weight, size)`. Node: `measure-node.ts` (skia). Browser: HTML canvas via
`canvasMeasurer(ctx)`. Layout is deterministic given the same measurer.

## 4. TTS engine — `src/tts/index.ts: TtsEngine`
`{ name, synth(text, outFile) }`. Produces a file ffprobe can read. `narrate()` stretches scene durations
so narration always fits; targets never guess audio length.

## 5. Target — `src/targets/*`
`render*(scenes: ResolvedScene[], out, opts)`. Targets never import the solver or the parser.
Drawing code (`src/core/draw.ts`) has zero Node dependencies so browser targets bundle it as is.

## 6. CLI — `src/cli/index.ts`
`explain <file> [-o dir] [--fps] [--voice] [--no-audio|--no-video|--no-web]`. New flags are additive.
Exit codes: 0 ok, 1 parse/layout error, 2 verifier found a violation (a bug, never expected).
