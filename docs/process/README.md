# Process notes

How the work on this project was organised. Nothing here is needed to use or understand the tool; start with the
[README](../../README.md) and [How it works](../HOW-IT-WORKS.md).

The code was written with AI coding agents working in parallel. These files are what kept that orderly:

| file | what it is |
|---|---|
| [PLAN.md](PLAN.md) | the workstreams (A to P), what each owns, and their status |
| [CONTRACTS.md](CONTRACTS.md) | the interfaces between workstreams that may not change without a request |
| [TERMINALS.md](TERMINALS.md) | the prompt each parallel session was started with |
| [requests/](requests) | one file per workstream: changes it needed from another, and decisions it recorded |
| [REVIEW.md](REVIEW.md), [repo-improvements.txt](repo-improvements.txt) | review notes and ranked follow-ups |

The rules every session worked under are in [`CLAUDE.md`](../../CLAUDE.md) at the repository root: touch only
the files your workstream owns, add a test for what you build, and `npm run check` must pass before reporting done.
Test files carry their workstream's letter (`tests/a-blocks.test.ts`, `tests/p-hardening.test.ts`).
