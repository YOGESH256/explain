# explain — agent context

Explainer-as-code compiler: `.explain` text → constraint-solved layout (Kiwi/Cassowary) → MP4, web player, slides.
Core promise: overlap and off-screen text are impossible by construction. Never add a "render, look, fix" loop.

## Rules for every agent
- **No git.** Do not init, commit, stage, or push. The owner handles version control.
- Read `docs/process/PLAN.md`, find your workstream, touch only the files it owns. Cross-stream needs go through `docs/process/CONTRACTS.md`.
- `npm run check` (typecheck + tests) must pass before you report done. Add tests for what you build.
- Every example in `examples/` must still compile with zero verifier violations.
- Layout rules: on-screen and ordering constraints are `required`; never fix a collision by nudging pixels after solving.
- Animations must stay inside the element's final box, or be a whole-scene similarity transform.
- Keep `src/core/draw.ts` free of Node imports (it is bundled into the browser player).
- Parallel agents share this directory. Contract or cross-stream requests go in `docs/process/requests/<stream>.md`, never in a shared file.
- New tests go in `tests/<stream>-*.test.ts`. Do not edit other streams' test files.
- Do not add npm dependencies without writing the reason in `docs/process/requests/<stream>.md`; if you must, `npm i` only your package and do not touch other package.json fields.
- Report what you changed and how you verified it.

## State (2026-09-14)
Phase 1 (A–I) complete. Speech sync, visual blocks (icons, image, chart, number, backgrounds), hardening and packaging
done. Phase 2 streams J–N in docs/process/PLAN.md; prompts in docs/process/TERMINALS.md. `explain make "<topic>"` is the flagship path.
Frame goldens in tests/c-video.test.ts must be refreshed when examples or default visuals change (see docs/process/requests/a.md).
Ideas from AGPL projects (OpenMontage) are fine; their code is not.

## Commands
```
npm run explain -- make "topic" --seconds 60                  # topic → script → video, slides, web
npm run explain -- examples/how-dns-works.explain -o out-dns   # full pipeline from a file
npm run explain -- file.explain -o out --no-video --no-audio   # fast: check + slides + web
npm run check                                                  # tsc + tests
```
Requires Node 20+, ffmpeg. Default narration is Kokoro (Python sidecar); macOS `say` is the zero-setup fallback.
