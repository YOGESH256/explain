# `.explain` reference

Line based. A non-indented `kind: head` starts a scene. Indented `key: value` lines are properties; indented
`- item` lines are items. `#` at the start of a line, or standing alone after a space, starts a comment.
Blank line between scenes. Header lines come first, before any scene.

## Complete example

```
accent: teal
transitions: pan

title: How HTTPS keeps you safe
  sub: What the padlock does
  say: Every time you see a padlock, three promises are being kept.

flow: @laptop You -> @wifi Wi-Fi -> @globe Internet -> @landmark Bank
  title: The road your request takes
  say: Your request takes a long road.
  - Wi-Fi :: It crosses a Wi-Fi run by someone you have never met.
  - Bank :: And finally reaches the bank.

zoom: Wi-Fi
  note: Anyone on this network can read what is not encrypted.
  say: This hop is the dangerous one.

steps: The handshake
  say: Four moves.
  - Hello | The browser lists its ciphers :: First, hello.
  - Certificate | The bank proves who it is :: Second, the certificate.
  - Key | Both sides agree on a secret :: Third, a shared key.
  - Lock | Everything after is encrypted :: And then the lock closes.

chart: bar
  title: Sites using HTTPS (percent)
  say: It took a decade.
  - 2014 | 30 :: Thirty percent in twenty fourteen.
  - 2024 | 95 :: Ninety five percent ten years later.

list: Remember
  say: Three things to remember.
  - The padlock means private, not trustworthy :: The padlock means private, not trustworthy.
  - The certificate proves who you are talking to :: The certificate proves who you are talking to.
  - Public Wi-Fi is fine once the lock is closed :: And public Wi-Fi is fine once the lock is closed.
```

## Which block

| Content | Block |
|---|---|
| A process or path, up to 5 stages (3 in portrait) | `flow`, then `zoom` on the stage that matters |
| Ordered steps that each need a line of detail | `steps` |
| A against B | `compare` |
| 3 to 6 parallel ideas | `grid` |
| Numbers across categories or years | `chart` (`bar`, `line`, `pie`) |
| One striking figure | `number` |
| Events in time | `timeline` |
| A hierarchy | `tree` |
| Source code | `code` |
| Rows and columns | `table` |
| Opening | `title` |
| Closing takeaways | `list` |
| One sentence to land | `callout`, `quote`, `beat` |

## Blocks

Every block accepts `say:` (narration), `dur:` (minimum seconds) and `transition:` (`cut`, `morph`, `pan`).
A scene lasts as long as its narration; `dur:` only sets a floor. There is no target-length option: tune the script.

| block | head | properties | items |
|---|---|---|---|
| `title` | text | `sub` | |
| `flow` | `A -> B -> C`; `@name Label` forces an icon on a node | `title` | `- Node :: sentence` |
| `zoom` | a node name from the flow before it | `note` | |
| `compare` | `Left \| Right` | | `left \| right` |
| `callout` | body text | `title` | |
| `list` | title | | text |
| `equation` | TeX: `\frac{a}{b}` | `caption` | |
| `timeline` | title | | `when \| label` |
| `steps` | title | | `title \| body` |
| `grid` | title | | `title \| body`, 2 to 6 cards; `@name Title \| body` forces an icon |
| `code` | title | `lang`, `highlight: 2,4-6` | one item per line of code; `-` alone is a blank line |
| `table` | title | | first item is the header row: `a \| b \| c` |
| `quote` | text | `by` | |
| `image` | file path or URL | `title`, `caption` | |
| `chart` | `bar`, `line` or `pie` | `title`, `unit`, `max` | `label \| value` |
| `number` | `8,760 hours`, `42%` | `label`, `from`, `over: 3` or `over: scene` (count up) | |
| `beat` | a word or short phrase, full screen for two seconds, or as long as its narration | | |
| `slate` | location card: `INT. DATACENTER` | `sub` | |
| `reveal` | text typed out letter by letter | `sub` | |
| `dialogue` | title | | `Speaker: line` (set `voices:` in the header) |
| `tree` | title | | labels; indent children two more spaces; one root |
| `cells` | `array` or `stack` | `title`, `highlight: 3,5-6`, `index: off` | one value per cell |

Any item may end with `:: sentence`. The item appears when that sentence starts, and the others dim.
` ... ` inside narration is a 0.7 second pause.

## Header

| key | values |
|---|---|
| `theme` | `dark` (default), `light` |
| `style` | `chalk`, `paper`, `neon`, `kids` (a whole look; overrides `theme`) |
| `accent` | `amber` (default), `coral`, `teal`, `sky`, `lime`, `rose`, `violet`, `mono`, or `#rrggbb` |
| `aspect` | `16:9` (default), `9:16` (Reels, Shorts), `1:1`, `2.39:1` |
| `transitions` | `cut` (default), `morph`, `pan`: the default between every pair of scenes |
| `background` | `soft` (default), `plain`, `grid`, `dots` |
| `composition` | `editorial` (default, left-anchored), `centered` |
| `camera` | `static` (default), `push`, `pull`, `breathe` |
| `music` | `none` (default), `tense`, `warm`, `epic`, `calm` |
| `look` | `clean` (default), `film` |
| `lang` | language tag such as `hi`, `es`, `fr`, `ja`; picks font and voice |
| `voice` | `kokoro:af_heart`, `kokoro:bm_george`, `kokoro:hf_alpha` (Hindi), `say:Samantha` (macOS) |
| `icons` | `on` (default), `off` |

## Commands

```
explain check <file>                      parse, solve, verify; prints scenes, icons, transitions
explain <file> -o <dir> --no-video        narration + slides + web page; prints the real video length
explain <file> -o <dir>                   everything, including video.mp4
explain <file> -o <dir> --no-video --no-audio    slides and web page only, about a second
explain doctor                            checks ffmpeg, voices and fonts
```
