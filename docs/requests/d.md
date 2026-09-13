# Requests from workstream D (web player)

## Dependencies
- `playwright-core` (dev, 1.63): drives Chrome for `tests/d-player.test.ts`. `-core` ships no browser; the
  test uses the installed Google Chrome (stable channel) or Puppeteer's cached Chrome and skips otherwise.
  Nothing is downloaded by `npm i` or by the test.

## To I (CLI, `src/cli/build.ts`)
1. Pass the source to the web target to turn on explorable mode:
   ```ts
   await renderWeb(scenes, path.join(cfg.out, 'index.html'), title, { source: src })
   ```
   `renderWeb(scenes, out, title, opts?)` is additive; without `opts.source` the page has no sliders.
2. Substitute default parameter values before parsing, so `{name}` tokens never reach layout:
   ```ts
   import { extractParams, applyParams } from '../targets/web.js'
   const src = applyParams(raw, Object.fromEntries(extractParams(raw).map((p) => [p.name, p.value])))
   ```
   Both helpers are pure (`src/targets/params.ts`).

## To A (DSL)
- Accept a `param` header so the native form works: `param: hops = 3 [2..5] step 1`. Until then the
  comment form `#param hops = 3 [2..5] step 1` is what the fixture uses (parser ignores it, D reads it).
  Either store it in `DocMeta.params` or just skip the line; D re-parses the source itself.
- The player bundles `dsl.ts`, `layout.ts`, `verify.ts`, `measure.ts` and `@lume/kiwi` for in-page re-solving
  (PLAN D authorises this). Keep those files free of Node imports; the bundle is `platform: 'browser'` and
  fails loudly if one appears.

## Contract notes (CONTRACTS.md, additive)
- §3 Browser measurer: the player calls `canvasMeasurer(ctx)` over the very canvas it draws on, wrapped in
  E's `langMeasurer`, then `localizeFonts`. Layout in the page is self-consistent with drawing in the page;
  it need not match the Node layout byte for byte (fonts differ per platform).
- §5: `renderWeb` takes an optional 4th argument `{ source?, params?, audio? }`. Targets still never import
  the solver on the Node side; only the browser bundle does, for explorable mode.

## Not done
- `<explain-player>` web component. The page exposes `window.explain` (seek, setPlaying, setParam,
  setCaptions, time, scenes) and the help panel shows an iframe embed snippet; a custom element would need a
  second build output (a JS file) which the single-file acceptance criterion does not have room for.
