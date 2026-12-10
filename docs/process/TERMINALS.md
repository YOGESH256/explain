# Terminal handoff prompts

Open a terminal in ~/video-project, run `claude`, paste one block. All streams share `CLAUDE.md` rules:
own files only, no git, `npm run check` green before reporting, requests in `docs/process/requests/<stream>.md`.

Streams A to I (phase 1) are complete. Phase 2 streams below. Suggested split: (J), (K), (L + M), (N + H).

---

## Terminal J: continuity and motion

You are working in ~/video-project on workstream J of docs/process/PLAN.md (phase 2). Read CLAUDE.md, docs/process/PLAN.md, docs/process/CONTRACTS.md and docs/MOTION.md first, then run `npm run check` to confirm a green start.

Goal: elements keep their identity across scenes and move between layouts with a proof of no collision. Decisions already taken (docs/process/requests/a.md): same node text in consecutive flow/zoom/steps scenes means the same element; a per-scene `transition: morph` property opts in; when no safe visible route exists, fade out, relocate hidden, reveal, and `explain check` prints a warning. Wire the existing `planSceneMorph`/`certifyMotion` prototype into the normal timeline consumed by both video and the web player, with narration offsets defined once. Then a wide-canvas camera mode (scenes on one board, camera pans and zooms between them; similarity transforms only). Then a verification report `report.html` per build listing frames checked, collisions (must be 0) and motion certificates. Add `beat:` (one word or number full screen) and `...` pause marks in narration.

Only edit files J owns. Do not use git. Requests go in docs/process/requests/j.md. When done, run `npm run check` and report what changed, how you verified it (a morph example at 60 fps with 0 violations), and open questions.

---

## Terminal K: visual richness (remaining)

You are working in ~/video-project on workstream K of docs/process/PLAN.md (phase 2). Read CLAUDE.md, docs/process/PLAN.md and docs/process/CONTRACTS.md first, then run `npm run check` to confirm a green start.

Icons, image, charts, number and backgrounds are done (see examples/visual-tour.explain and tests/k-visual.test.ts). Do the rest: real math with KaTeX rendered to SVG, measured and solved like any box (the `equation` block); structure diagrams as new blocks (tree, graph with auto-placed nodes, array cells, matrix, stack/queue, state machine), each solved with required constraints; annotations (circle, arrow-to, underline, spotlight) solved clear of text; `style:` playbooks (clean, flat motion, minimalist diagram, chalk, kids) as palette + font + pace presets. For each block: AST type, parser case, layout with required bounds and ordering constraints, painter in draw.ts (no Node imports), example file, slide PNG reviewed by eye, row in docs/DSL.md, schema entry in docs/explain.schema.json, test. If you add an example, refresh C's frame goldens in tests/c-video.test.ts the way docs/process/requests/a.md describes.

Only edit files K owns. Do not use git. Requests go in docs/process/requests/k.md. When done, run `npm run check` and report what changed, how you verified it, and open questions.

---

## Terminal L + M: sound, script quality, evaluation

You are working in ~/video-project on workstreams L and M of docs/process/PLAN.md (phase 2). Read CLAUDE.md, docs/process/PLAN.md, docs/process/CONTRACTS.md, docs/TTS.md and docs/GENERATION.md first, then run `npm run check` to confirm a green start.

L first: music bed with ducking under speech (`music:` header, 4 royalty-free tracks by mood, licences documented), sound effects on reveal and camera move with `sfx: off`, Tamil and Marathi through the ungated AI4Bharat Indic-TTS release (FastPitch + HiFi-GAN, MIT) as a fallback engine when Indic Parler-TTS is gated, word-level timing via whisper (MIT) for karaoke captions while keeping per-sentence clips as the exact source of truth. Then M: prompt for a hook in the first five seconds, one concrete example, a callback at the end; ban "let's dive in" and "key takeaways"; fix the model putting "title | subtitle" into grid and list titles; a fact-check pass that flags quotes, dates and numbers; length control from measured speech; `make --from file.pdf|README.md|url`; style playbooks in the prompt; an eval harness over 20 topics x 3 languages with a results table in docs/GENERATION.md. Do not copy code from AGPL projects (OpenMontage); ideas only.

Only edit files L and M own. Do not use git. Requests go in docs/process/requests/l.md or m.md. When done, run `npm run check` and report what changed, how you verified it, and open questions.

---

## Terminal N + H: distribution, benchmark, paper

You are working in ~/video-project on workstreams N and H of docs/process/PLAN.md (phase 2). Read CLAUDE.md, docs/process/PLAN.md and docs/process/CONTRACTS.md first, then run `npm run check` to confirm a green start.

N: an agent skill file `skills/explain/SKILL.md` so Claude Code, Cursor and Codex can write `.explain` files and run the compiler (document the DSL tersely inside it); platform profiles `--for youtube|reels|linkedin|shorts` (aspect, length, caption style, safe zones); `explain translate file --lang hi` keeping visuals and translating text and narration; brand kit in config (logo corner, fonts, two colours); accessibility by construction (minimum contrast and font size as solver rules, reading-time rule); CI with the fast deterministic suite on every push and browser/TTS suites behind explicit provisioning. H: a spatial-integrity metric matching MVQS from the SGA paper, run on all examples; 10 MMMC topics reproduced as `.explain` files and compared to Code2Video sample frames; `bench/report.md` with numbers; a paper draft in `paper/` covering by-construction layout, the temporal lemma from docs/MOTION.md, Indic narration and results.

Only edit files N and H own. Do not use git. Requests go in docs/process/requests/n.md or h.md. When done, run `npm run check` and report what changed, how you verified it, and open questions.
