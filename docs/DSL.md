# .explain format

Line based. A non-indented `kind: head` starts a scene. Indented `key: value` lines are properties,
indented `- item` lines are items. A `#` starts a comment when it begins a line or stands alone after a space
(`- Cache # why this matters`); inside `code` items nothing is a comment. A `#` attached to a word is text, so
`#42`, `#general` and `accent: #ff8800` need no quotes. Numeric properties (`dur`, `max`, `over`, `from`) must be
numbers; anything else is a syntax error on that line.

## Header (optional, before the first block)

| key | values | effect |
|---|---|---|
| `theme` | `dark` (default), `light` | palette |
| `composition` | `editorial` (default), `centered` | editorial: left-anchored display blocks with an accent rule, asymmetric; centered: symmetric |
| `camera` | `static` (default), `push`, `pull`, `breathe` | slow camera drift on every scene (zooms keep their own move) |
| `look` | `clean` (default), `film` | vignette and grain |
| `focus` | `dim` (default), `blur` | how non-spoken items recede during sync |
| `music` | `none` (default), `tense`, `warm`, `epic`, `calm` | procedural music bed, ducked under narration |
| `sfx` | `on` (default), `off` | whoosh on pans, hit on beats |
| `voices` | `Ana=kokoro:af_heart, Ben=kokoro:am_michael` | voice per speaker for `dialogue` |
| `aspect` | `16:9` (default), `9:16`, `1:1`, `2.39:1` | frame size 1920x1080, 1080x1920, 1080x1080, 1920x804 (widescreen) |
| `lang` | BCP-47 tag, e.g. `hi` | narration language and font choice |
| `voice` | engine voice id, e.g. `say:Samantha` | default narration voice |
| `font` | font family | overrides the sans font |
| `background` | `soft` (default), `plain`, `grid`, `dots` | page background |
| `icons` | `on` (default), `off` | automatic icons on flow nodes and grid cards, from keywords; force one with `@name` (Lucide names) |
| `accent` | `amber` (default), `coral`, `teal`, `sky`, `lime`, `rose`, `violet`, `mono`, or `#rrggbb` | the document's accent colour; the second accent and soft tints follow |
| `style` | `chalk`, `paper`, `neon`, `kids` | whole palette and font playbook; overrides `theme` |
| `transitions` | `cut` (default), `morph`, `pan` | default transition between every pair of scenes |
| `param` | `hops = 3 [2..5] step 1` (repeatable) | explorable slider; `{hops}` anywhere in the text is replaced by its value; the web player re-solves live |

## Blocks

Common properties on every block: `say:` narration text (drives duration and TTS), `dur:` minimum seconds,
`transition:` how to arrive from the previous scene: `cut` (default), `morph`, `pan`, optionally with seconds (`morph 1.5`).

| block | head | properties | items |
|---|---|---|---|
| `title` | text | `sub` | |
| `flow` | `A -> B -> C` | `title` | |
| `zoom` | node name from the previous `flow`, without its `@icon` | `note` | |
| `compare` | `Left \| Right` | | `left \| right` |
| `callout` | body | `title` | |
| `list` | title | | items |
| `equation` | TeX (MathJax): `\frac{a}{b}`, `\sum_{i=1}^n`, `\text{words}` | `caption` | |
| `timeline` | title | | `when \| label`; ticks are placed to scale when every `when` is a rising quantity in one unit (`1991`, `50 ms`), otherwise evenly (`27 Jun`, `8 Jul`) |
| `steps` | title (optional) | | `title \| body` numbered, revealed in order |
| `grid` | title (optional) | | `title \| body`, 2 to 6 cards, 2 or 3 columns |
| `code` | title (optional) | `lang`, `highlight: 2,4-6` | one item per line, verbatim; `-` alone is a blank line |
| `table` | title (optional) | | first item is the header, `a \| b \| c` |
| `quote` | text | `by` | |
| `image` | file path (relative to the file) or URL | `title`, `caption` | |
| `chart` | `bar`, `line` or `pie` | `title`, `unit`, `max` | `label \| value` |
| `number` | `8,760 hours`, `$1.2M`, `42%` | `from`, `label`, `over: 3` or `over: scene` (count duration; `from` above the value gives a countdown) | |
| `beat` | one word or short phrase, full screen for about two seconds | | |
| `slate` | location card, rendered uppercase mono: `INT. DATACENTER — 23:59` | `sub` | |
| `reveal` | text typed out character by character | `sub` | |
| `dialogue` | title (optional) | | `Speaker: line`; each line spoken in that speaker's voice |
| `tree` | title (optional) | | labels; indent children by two more spaces; one root |
| `cells` | `array` (row) or `stack` (column) | `title`, `highlight: 3,5-6` (1-based), `index: off` | one value per cell |

## Narration per item

Any item may carry its own spoken sentence after `::`. The item appears exactly when that sentence starts and
the others dim while it plays. The block's `say:` becomes the intro.

```
steps: The handshake
  say: Four moves.
  - Hello | The browser says which ciphers it speaks :: First, hello.
  - Certificate | The bank proves who it is :: Second, the certificate.
flow: You -> Wi-Fi -> Bank
  - Wi-Fi :: It goes through the coffee shop's Wi-Fi.
```

A flow is one row while its labels stay readable there. When the row cannot fit the frame, or would shrink the labels
below three quarters of their preferred size (a portrait frame, many nodes, long words), the compiler arranges the
nodes as rows that snake or as a column and keeps the arrangement with the largest text. Nothing in the script changes.

A node with a forced icon (`flow: @server Client -> @cloud Cache`) is referred to by its name alone: `- Cache :: ...`,
`zoom: Cache`.

## Transitions and continuity

`transition: morph` keeps elements with the same text on screen and moves them to their new place. Matching is by
identical text on flow nodes, grid cards, steps and list items (their box and icon travel with them). Elements that
are not shared fade out; new ones enter on their own cue inside the next scene. Every morph is certified before it is
used (see docs/MOTION.md): if no collision-free visible route exists the planner fades, relocates hidden and reveals,
and `explain check` prints a warning. If nothing is shared, or the endpoints are incompatible, it falls back to a cut
with a warning. `transition: pan` slides the whole board left; it needs no shared elements and is always safe.

Narration pauses: ` ... ` inside any `say` or item sentence inserts a 0.7 s silence at that point.

## Cinematic recipe

```
aspect: 2.39:1
look: film
camera: push
focus: blur
music: tense
transitions: morph
voices: Ana=kokoro:af_heart, Ben=kokoro:am_michael

slate: INT. DATACENTER — 23:59:58
beat: One left
number: 0 seconds
  from: 2
  over: scene
dialogue: Same row
  - Ana: Lock row 4471.
  - Ben: Waiting ...
reveal: SOLD OUT
```

See `examples/showcase/last-packet-trailer.explain`. Camera drift, vignette, grain and blur are paint or similarity
transforms only, so every layout and motion guarantee still holds; the verifier runs with the drifted camera.

## Layout guarantees

Every block is solved by the constraint engine: nothing leaves the safe area, siblings never overlap,
text shrinks (down to a readable minimum) before anything moves out of place. If content cannot fit even
at the minimum size the compiler stops with `layout error: line N (kind): ...` and a hint. Headings shrink last.

## Example

```
theme: dark
aspect: 16:9

title: Binary search
  sub: Halve the range every step
  say: Binary search halves the search range on every comparison.

code: The loop
  highlight: 3-4
  - while lo <= hi:
  -     mid = (lo + hi) // 2
  -     if xs[mid] == target:
  -         return mid
```

## Type system

Three bundled open fonts (SIL OFL): Inter for text, Fraunces for display moments, JetBrains Mono for code and
slates. Every text element has a role from `src/core/fonts.ts` (display, headline, title, subtitle, body, strong,
label, caption, mono, quote) with its own size range, weight, tracking and line height. The solver shrinks from
the preferred size toward the minimum; headline roles give way last. Style playbooks may swap the text or display
face. Palettes are checked for WCAG contrast in `tests/o-design.test.ts`.
