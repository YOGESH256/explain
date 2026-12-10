# How it works

One idea carries the whole project: **the script says what to show and what to say; it never says where.**
Positions and font sizes are computed by a constraint solver under rules that forbid overlap and off-screen
text. If the rules cannot all hold, the build stops with an error. There is no "render, look, fix" loop.

## The problem this avoids

Tools that let a model write animation code (Manim, Remotion, HTML) get layout wrong often enough that they all
grew a repair stage: render, detect collisions with a vision model or a geometry check, ask the model to fix,
render again. That costs time and tokens, and it can fail to converge.

Here the model (or a person) writes about twenty lines of text. It cannot express a coordinate, so it cannot
express a collision.

## Four stages

```
.explain text ──parse──▶ scenes ──solve──▶ boxes + font sizes ──verify──▶ frames ──▶ MP4, slides, web page
   src/core/dsl.ts         src/core/layout.ts            src/core/verify.ts     src/targets/*
```

### 1. Parse (`src/core/dsl.ts`)

A line-based format. A non-indented `kind: head` starts a scene; indented lines are properties and items.
22 scene kinds (flow, steps, chart, compare, timeline, code, ...). Mistakes are reported as `file:line: message`
with the source line.

### 2. Solve (`src/core/layout.ts`)

Each scene kind is a small function that declares constraints for the [Kiwi](https://github.com/lume/kiwi)
solver (an implementation of Cassowary, the algorithm behind Apple's Auto Layout). Every text has its **font
size as a solver variable**; its width and height are linear in that size, measured once with the real font.

Constraints carry a strength. The solver satisfies all required ones and then as many of the weaker ones as it
can, strongest first:

| strength | used for | example |
|---|---|---|
| required | safety | every box inside the safe area; a node right of the previous one plus a gap; a label inside its card; sibling labels the same size; font size at least the readable minimum |
| strong | intent | font size equals the preferred size for its role |
| medium | placement | centred in the card, aligned to the left margin |
| weak | hints | spread evenly, sit at this fraction of the axis |

A flow of four nodes, in the code's own vocabulary:

```ts
c.inside(node.box)                          // required: on screen
c.rightOf(prev.box, node.box, GAP)          // required: order and separation
c.within(node.label, node.box, PAD)         // required: label inside its card
c.sameFs(nodes.map((n) => n.label))         // required: one size for the row
c.eq([label.fs], [42], PREF)                // strong: preferred size
c.centerY(node.box, [H / 2])                // medium: vertical placement
```

When one label is long, "preferred size" loses to "inside the screen": the whole row shrinks together. Text
shrinks before anything moves out of place, and headings shrink last. If the content cannot fit even at the
minimum size, the required constraints are unsatisfiable and the compiler reports
`layout error: content cannot fit on screen even at minimum font size; use fewer nodes or shorter labels`.

### 3. Verify (`src/core/verify.ts`)

Animation could break what the solver got right, so motion is restricted to what can be argued safe: an
element fades and scales up *inside* its final box, and the camera is one similarity transform of the whole
scene. The verifier then replays every frame of every scene and transition, using the same geometry functions
as the painter, and checks that no two solid boxes overlap and none leaves the frame. Narration changes
timing, so frames are re-verified after speech is synthesised. The argument is written out in
[MOTION.md](MOTION.md).

### 4. Render (`src/targets/`)

The same resolved scenes feed every output: frames drawn with skia-canvas and encoded by ffmpeg, one PNG per
scene, PDF and editable PowerPoint, and a web player that bundles the same drawing code (`src/core/draw.ts` has
no Node imports for that reason). Narration is synthesised per sentence; each item appears when its sentence
starts.

## What is guaranteed, and what is not

Guaranteed, for every frame the compiler emits:

- no two solver-placed boxes (text, cards, images, chart bars and their labels) overlap;
- no solver-placed box leaves the safe area;
- text is never below the minimum size for its role.

Not guaranteed:

- **Good design.** A scene can be correct and still look empty or dull. The solver prevents broken frames, not
  boring ones.
- **Decoration.** Arrows, bullets, badges and connector lines are positioned from the solved boxes by
  arithmetic, not by the solver. They are tested, not proven.
- **Pixels.** The verifier checks boxes, not rendered pixels. Its claim is as good as the font measurement.
- **Content.** Facts and wording are the script writer's job.

## Why this suits AI agents

An agent that writes animation code has to look at the result to know whether it worked. An agent that writes
`.explain` gets a text answer in under a second from `explain check`: either the scene list with durations, or
one line saying which line cannot fit and what to change. See [`skills/explain-video`](../skills/explain-video/SKILL.md).

## Where to read the code

| file | what to look at |
|---|---|
| `src/core/layout.ts` | `Ctx` (the constraint vocabulary), then `flowCore` or `steps` for a complete scene |
| `src/core/verify.ts` | `checkFrame`: the whole per-frame check is about fifty lines |
| `src/core/draw.ts` | `drawScene`: one function draws a scene at time t for video, slides and the web player |
| `src/core/dsl.ts` | `parseDocument` |
| `tests/` | `npm run check`; `tests/p-*.test.ts` are the hardening tests, each written to fail first |
