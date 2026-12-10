# Project review and Studio improvements

Reviewed September 15, 2026.

The strongest part of this project is the compiler: a shared layout, drawing, and timing model drives video,
web, and presentation outputs. The baseline passed all 90 tests, including browser playback, narration,
frame hashes, and example verification. The most useful next step was to make those capabilities easier to
use through Studio, and to fix the request and build lifecycle around it.

## Delivered

| Finding | Change |
| --- | --- |
| Studio exposed most controls in one crowded toolbar and showed only static slide grids. | Dedicated Script and Design panels, a large animated canvas, scene thumbnails, scene selection, scrubbing, fullscreen, and responsive layouts. |
| Reloading the page lost the editor's work. | Browser-local draft persistence, a recoverable previous draft when replacing a story, script import/download, and export tracking across reloads. |
| Preview and build requests all wrote `current.explain`. An edit could replace the source another request was about to compile. | Unique immutable source files per request, preserved relative asset resolution, and cleanup when each request finishes. |
| The build lock was acquired after asynchronous body and file operations. Concurrent requests could both enter. | Validate the body, acquire the lock synchronously, and release it on every success and failure path, including setup failures. |
| Slow preview responses could overwrite newer results; failed fetches could strand UI controls. | Serialized preview requests with revision checks, explicit retry, recoverable export polling, and visible errors that preserve the last valid preview. |
| Studio read entire MP4s into memory and accepted invalid byte ranges. | Stream files; support bounded, suffix, and open-ended ranges; implement HEAD and 416 responses; verify real-path containment. |
| Script links pointed at a mutable working file and all export formats were offered even when absent. | Each successful build keeps its exact `source.explain`; download links come from the artifacts actually produced. |
| Request bodies lacked structural validation, and example lookup depended on the launch directory. | JSON/type/size validation, method and same-origin checks, bounded preview and generation concurrency, module-relative example lookup, and symlink containment. |
| Studio had no integration coverage. | Real HTTP and Chrome tests for overlapping work, stale responses, failure recovery, file serving, responsive playback, import, persistence, and presentation exports. |
| The runtime bundler was declared only as a development dependency. | esbuild is now an explicit production dependency at the existing version. |

The interface uses the existing renderer and bundled fonts. Narration remains an export step; the canvas
preview is explicitly silent. Generation uses the configured external model provider and requires its key.
The compiler's layout rules and output drawing code are unchanged.

## Follow-up priorities

1. **Make CLI publication transactional.** `src/cli/build.ts` stages output but replaces destination entries
   individually. A failure during publication can leave a mixed set of artifacts. Its fixed `.building`
   directory also conflicts when two CLI processes target the same output. Unique staging, destination
   ownership, rollback, and failure-injection tests should precede any claim of atomic publication.
2. **Audit exported build metadata after narration.** The pipeline re-verifies synchronized scenes but the
   report still receives the original verification result. Serialized audio paths refer to staging paths
   that are moved during publication. Publish metadata describing the final files and final timeline.
3. **Separate portable and provisioned integration checks.** The current full suite relies on ffmpeg,
   Chrome, local fonts, and a Python voice environment. CI should install these explicitly and distinguish
   missing prerequisites from regressions. Chrome integration must not silently skip in release CI.
4. **Measure generated story quality.** Compile success measures structural correctness, not factual accuracy
   or teaching quality. The existing generation evaluation plan still needs a reproducible topic set,
   duration measurements, and human review.

These are concrete next steps, not claims that this pass has solved every part of the project.

## Verification

`npm run check` passed **104/104 tests**, with no skips: the original 90 tests, eight Studio HTTP/browser tests,
and six Cinema tests. The full run covered every example, deterministic frame comparisons, real Chrome playback,
Kokoro Hindi narration, real MP4/PDF/PPTX/web exports, and retry after an invalid script. The new Studio AI-flow
test mocks the provider response; it verifies draft review and preservation of edits without making paid calls.
Desktop and phone layouts were inspected in Chrome; the desktop capture is in `docs/assets/studio.png`.

Cinema's browser test imports a real photograph and exports a portrait MP4 with 96 frames over four seconds,
H.264 video, AAC audio, and the selected monochrome treatment. It checks responsive layout, actual moving
preview pixels, project persistence, and that browser requests stay local. Job tests cover immutable exports,
duplicate requests, exclusive admission, failed inference, cleanup, and interrupted-session recovery.
The MFLUX adapter is tested with a fixture executable; model weights are not installed and real inference
has not been verified. Cinema currently animates still images; it does not generate independent subject motion.

`npm pack --dry-run --json` verified an approximately 1.5 MB package containing the complete Studio and Cinema
UIs, the credited photographic demo, all 16 example scripts, and the new documentation. `.env` and generated output
folders are excluded. Nothing was published.
