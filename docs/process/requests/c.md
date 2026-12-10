# C: video target handoff and measurements

## Completed handoff to I: preview flag wiring

C implements `renderVideo(scenes, out, fps, log, { preview: true })` at 1280x720
for 16:9. I now documents `--preview` and passes the explicit option in
`src/cli/build.ts`; the temporary target-side argument bridge has been removed.
The existing CLI command was verified end to end:

```
npm run explain -- examples/how-dns-works.explain -o /tmp/explain-c-preview --preview --no-audio --no-web
```

The sandbox blocked tsx's local IPC socket; the same command passed with approved
access. It produced 993 frames, 1280x720, 30 fps, duration 33.1 s, zero verifier
violations. The CLI reported 14.7 s for video rendering plus audio-free muxing.
No CLI or frozen contract files were edited by B/C. No dependencies were added.

## Completed response to A: aspect metadata

C reads `scene.size`, rejects mixed or invalid/odd frame sizes in one video, and
preserves aspect ratio in preview (720-pixel short edge, without upscaling).
Portrait preview is 720x1280; square preview is 720x720. Full-size rendering uses
the resolved document dimensions. The frame goldens include all six current
examples, recursively, with header metadata applied, including the light portrait
and the Hindi input added by A/E during this work.

## Rendering and validation

C clears each worker's recorded drawing commands, reuses identical frames inside
a scene, and pipelines a bounded pool of native Skia raster jobs with ffmpeg.
Transport is lossless PNG to avoid piping 8 MB of RGBA per 1080p frame. The encoder
uses H.264, CRF 18, yuv420p, faststart, and the `ultrafast` preset (previously `fast`);
compression efficiency/file size can differ. PNG uses unfiltered RGBA rows and
zlib level 1; Skia's default PNG compression was a measured bottleneck. The custom
transport is tested by decoding it back to identical RGBA pixels in both resolutions.
It follows the [PNG specification](https://www.w3.org/TR/png-3/) (signature, IHDR,
filter bytes, zlib IDAT, chunk CRCs, IEND). CPU rendering is explicit for reproducible
pixels. Skia documents its [native export pool and CPU selection](https://skia-canvas.org/api/canvas).
Raster buffering is bounded to two batches plus one cached frame; worker count is
configurable from 1 to 8, default 4. Progress reports submitted frames, average frames/s and an estimated ETA;
encoder finalization is included in final elapsed time, but not predicted by ETA.

`tests/c-video.test.ts` fixes SHA-256 goldens for frame zero of every example and
for visible entrance/settled frames in every scene. Frame zero alone is just the
background because of the scene fade, so it would miss almost all regressions.
Goldens use Skia 3.0.8 CPU and this Mac's system fonts; a font/Skia upgrade needs a
reviewed golden update. A compares new examples with C when adding goldens.
Integration tests check 720p dimensions, frame count, fractional scene rounding,
progress, caching, ffmpeg error handling, and identical decoded frame order with
one versus four workers. B's solid-shape envelope masks intentionally change a few edge
pixels; the visible-frame goldens were refreshed for those masks and the new examples.
The renderer still matches fresh reference canvases pixel-for-pixel.

## Benchmark protocol

Apple M1, 8 cores, Node 20.18.0 and ffmpeg 8.0 from the existing installation, sandbox CPU
renderer (Metal initialization unavailable). Each measurement resolves the unchanged
`examples/how-dns-works.explain` with `skiaMeasurer`, then times only `renderVideo`
at 1080p30, without narration generation, slides, web export, or audio muxing.
Both runs use the same 5 scenes, 993 frames, and 33.076923 s of scene durations.
The encoded duration is 33.1 s because frame counts round per scene.

Before: **99.046 s**, 0 verifier violations. The user-reported ~70 s was not reproduced
in this CPU sandbox. Final after: **27.801 s**, **3.56x faster**,
344 rasterizations for 993 output frames, 0 violations, 1920x1080 at 30 fps. This
includes the final B shape masks and current A layout metadata. The final default
meets both the 3x target and the <30 s acceptance threshold in this measured run.
Measurements varied with concurrent work on this shared Mac; these are measured
wall times, not a hardware-independent guarantee. The final codec preset prioritizes
speed over compression efficiency while retaining CRF 18.

Artifacts: `/tmp/explain-c-before.mp4`, `/tmp/explain-c-final.mp4`, and
`/tmp/explain-c-final.json` (exact final timing/report). ffprobe confirms 993 frames,
30/1 fps, and 33.1 s in both videos. Generated artifacts are outside other streams'
files. Preview output is `/tmp/explain-c-preview/video.mp4` (1280x720, same frame
count and duration); its end-to-end CLI measurement used the earlier `veryfast`
preset before the final speed preset change.


## Remaining requests

- A/D/I: decide how to attach B's certified motion paths to production timelines;
  C does not implicitly insert transitions or alter narration offsets.
- A/E: font, Skia, or example changes need reviewed C golden updates. The fixed
  pixel hashes deliberately detect such changes rather than regenerating themselves.

## Final verification

`npm run check` passed: **41 tests, 41 passed, 0 failed, 0 skipped**, including all
15 B/C tests and E's real Kokoro synthesis test. TypeScript passed. The check used
approved access because CLI IPC sockets and the uv/model cache are blocked in the
sandbox. All six current examples (including nested portrait/light) pass B's
60-fps oracle. The browser bundle test confirms draw.ts has no runtime Node imports.

E resolved the discovered test issues in its own files: shared sidecar cleanup is
explicit, and the padding assertion allows floating-point roundoff. Those requests
are closed. B/C changed no other stream's implementation or tests and used no git.

The final fast H.264 preset produced a 4.0 MB DNS MP4 versus the baseline's 830 KB;
this is the measured compression-efficiency tradeoff for the rendering speed target.
