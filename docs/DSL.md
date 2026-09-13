# .explain format

Line based. A non-indented `kind: head` starts a scene. Indented `key: value` lines are properties,
indented `- item` lines are items. `#` starts a comment (except inside `code` items). Quote a value with
`"` or `'` if it contains `#`.

## Header (optional, before the first block)

| key | values | effect |
|---|---|---|
| `theme` | `dark` (default), `light` | palette |
| `aspect` | `16:9` (default), `9:16`, `1:1` | frame size 1920x1080, 1080x1920, 1080x1080 |
| `lang` | BCP-47 tag, e.g. `hi` | narration language and font choice (workstream E) |
| `voice` | engine voice id, e.g. `say:Samantha` | default narration voice |
| `font` | font family | overrides the sans font |
| `background` | `soft` (default), `plain`, `grid`, `dots` | page background |
| `icons` | `on` (default), `off` | automatic icons on flow nodes and grid cards, from keywords; force one with `@name` (Lucide names) |
| `param` | `hops = 3 [2..5] step 1` (repeatable) | explorable slider; `{hops}` anywhere in the text is replaced by its value; the web player re-solves live |

## Blocks

Common properties on every block: `say:` narration text (drives duration and TTS), `dur:` minimum seconds.

| block | head | properties | items |
|---|---|---|---|
| `title` | text | `sub` | |
| `flow` | `A -> B -> C` | `title` | |
| `zoom` | node name from the previous `flow` | `note` | |
| `compare` | `Left \| Right` | | `left \| right` |
| `callout` | body | `title` | |
| `list` | title | | items |
| `equation` | expression | `caption` | |
| `timeline` | title | | `when \| label` (numeric `when` places ticks proportionally) |
| `steps` | title (optional) | | `title \| body` numbered, revealed in order |
| `grid` | title (optional) | | `title \| body`, 2 to 6 cards, 2 or 3 columns |
| `code` | title (optional) | `lang`, `highlight: 2,4-6` | one item per line, verbatim; `-` alone is a blank line |
| `table` | title (optional) | | first item is the header, `a \| b \| c` |
| `quote` | text | `by` | |
| `image` | file path (relative to the file) or URL | `title`, `caption` | |
| `chart` | `bar`, `line` or `pie` | `title`, `unit`, `max` | `label \| value` |
| `number` | `8,760 hours`, `$1.2M`, `42%` | `from`, `label` | |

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
