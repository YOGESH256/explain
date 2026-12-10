---
name: explain-video
description: Use when asked to make, draft, shorten or edit an explainer video, a narrated slide deck, or a video summary of a topic, document or codebase, and the `explain` command or `.explain` files are available. Also use when an `.explain` file fails with a syntax error or layout error.
---

# Making explainer videos with `explain`

You write a short text script: what each scene shows and what the narrator says. The compiler places
everything. It cannot produce overlapping or off-screen text; when content does not fit it stops with one line
naming the script line and what to change. So never judge layout by rendering and looking: read `check`.

Command: `explain <args>`. Inside a checkout of the repository: `npm run -s explain -- <args>`.
Write the script yourself. `make` and `gen` call an outside model and are not for you.

## Loop

1. Write `<name>.explain`. Syntax and all 22 scene kinds: [reference.md](reference.md) (read it once, in full).
2. `explain check <file>`: under a second. Fix every error and `!` warning, then read what it prints:
   - first line: `about N s`, the estimated video length, usually within 10 percent of the final one;
   - `icons:` the picture each flow node and grid card got; `none` means no picture;
   - `↳ morph` or `↳ pan` under a scene is its transition; no such line means a plain cut.
   Revise until the estimate is on target. This step costs nothing; do the length work here.
3. `explain <file> -o <dir> --no-video`: narration, slides, web page. Its `Narration` line ends with
   `video length N s`: that is the real length (with `--no-audio` there is no narration, so no such line). If you can view images, look at `<dir>/slides/NN-kind.png`
   (each shows its scene's final state). Only changed sentences are spoken again; the first run also loads the
   voice model, which can take a minute.
4. If length or slides are off, revise and repeat from 2.
5. `explain <file> -o <dir>`: full build with `video.mp4`.
6. Report: the script path; `video.mp4`, `slides.pdf`, `slides.pptx`, `index.html`; the real length against the
   target; anything you simplified; and that you could not hear the narration. Other files in the folder
   (captions, `slides.md`, `layout.json`, `report.html`, `audio/`) are by-products.

## Writing the script

**Length is counted in sentences, not only words.** Each spoken sentence costs about 0.3 s per word plus 1.2 s;
each scene adds about 1 s, each transition 0.9 s. A minute is roughly 6 scenes, 16 to 20 sentences, 90 to 110
words. To shorten, merge or drop sentences before trimming words.

| Rule | Why |
|---|---|
| `- item :: sentence` gives an item its own narration; the scene's `say:` is the lead-in spoken first and may be left out when every item has a sentence | each item appears as its sentence starts |
| Every `say:` and every item sentence is a whole sentence | each one is synthesised on its own, then joined with a short gap; half sentences sound broken |
| Every scene has narration, from `say:` or from its items | a silent scene flashes past |
| On-screen text is short: labels up to 3 words, bodies up to 8. Detail goes in narration | long text shrinks the whole scene |
| Pick the block from the content ("Which block" in reference.md) and do not use one kind twice in a row | |
| Fill the frame: 4 to 6 flow nodes, 3 to 5 steps or list items, 3 or 4 compare rows, 4 or 6 grid cards | a 2-card grid, a 2-row compare or a lone callout leaves the screen empty |
| In one flow or grid, every label has an icon or none has. Force one with `@name Label` on a node or `- @name Title \| body` on a card (any Lucide name; `check` warns if the name does not exist) | automatic icons match single keywords and can mislead ("Memory cells" gets a RAM stick) |
| Refer to a node by its name without the icon: `- Label :: ...`, `zoom: Label` | |
| `transition: morph` only when the next scene repeats the same labels; otherwise `pan` | morph with nothing shared becomes a cut |
| Choose `theme:` or `style:` and `accent:` to suit the subject; do not reuse one look for every video | |
| Not English: set `lang:` and write numbers as words in narration | |
| State only what the source supports, and check your own figures | the compiler checks layout, not facts |

`zoom` shows its neighbours cut off at the frame edges. That is the intended look.

### Portrait (`aspect: 9:16`)

A flow too wide for one row is arranged by the compiler as a column or as rows that snake, so it works here too;
keep it to 6 nodes so the labels stay large, and look at the slide to see which arrangement it took. Use 4 or
6 grid cards (3 leaves a hole). `list` and `callout` sit in one corner of a tall frame; prefer `steps`, `grid`,
`compare`, `number` and `chart`, and end on a `beat` or `number`. `composition: centered` centres titles, flows
and single lines; steps and lists stay left-aligned. Expect empty bands above and below: portrait scenes use the
middle of the frame.

## Errors

| Message | Do |
|---|---|
| `layout error: content cannot fit ...; <hint>: it fits with the first K of N ... (cut from "X"), or with no text longer than L characters` | the figures are solved, not guessed. Do one: delete item X and everything after it, or shorten every text in that scene (head and title included) to L characters. Never retry unchanged |
| `flow item "X" is not one of the nodes (...)` | use a name from the list |
| `zoom target "X" is not a node of the flow before it` | zoom must follow its flow and name one of its nodes |
| `<prop> must be a positive number` | `dur`, `max`, `over`, `from` take plain numbers |
| narration fails | add `--voice say:Samantha` (macOS) or `--no-audio`; say so in the report |
