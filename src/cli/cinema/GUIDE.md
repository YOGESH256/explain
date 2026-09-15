# Cinema — local image-to-film workspace

Run `npm run studio`, then open Cinema in the sidebar (or visit /cinema).
Import a photograph, choose a camera move, arrange up to 12 shots, and export
an H.264 MP4. Landscape, portrait, and 2.39:1 widescreen are supported.
The browser preview and exporter use the same camera and color-treatment code.
The optional ambient soundtrack is synthesized locally with ffmpeg.

This is cinematic animation of still images. It does not invent moving people,
object interactions, or new views like a generative video model such as Veo.

## What belongs to this project

The editor, shot timeline, camera paths, color treatments, media store, job
management, and film compositor are implemented here. Export uses the project's
existing skia-canvas and ffmpeg dependencies. No new npm dependency is required.
Cinema has no hosted generation API, subscription, or API-key requirement.
The existing Script Studio's optional AI writing feature is separate.

## Optional local image generation on Apple Silicon

The supplied adapter supports a locally installed `mflux-generate-flux2` executable
and a local FLUX.2 Klein 4B model directory. MFLUX and the pretrained model are
external open-source/open-weight components: we have not trained our own model.
They are optional; imported photos and film export work without them.

1. Install MFLUX in an isolated environment following its official instructions:
   https://github.com/mflux-community/mflux
2. Prepare a locally saved FLUX.2 Klein 4B model. For a 16 GB Mac, use quantized
   weights and start at the adapter's 768-pixel resolution. Actual memory and
   speed depend on the runtime and weights; this is not a performance guarantee.
   Model preparation can require a large download. It is never triggered by Studio.
   Follow the current model and quantization documentation:
   https://github.com/mflux-community/mflux/blob/main/src/mflux/models/flux2/README.md
   https://github.com/mflux-community/mflux/blob/main/src/mflux/models/common/README.md
3. Set two absolute paths in your shell before starting Studio:

   export EXPLAIN_CINEMA_BIN='/absolute/path/to/mflux-generate-flux2'
   export EXPLAIN_CINEMA_MODEL='/absolute/path/to/saved-flux2-klein-4b-model'
   npm run studio

Studio runs the executable directly, using `--model`, `--base-model
flux2-klein-4b`, `--prompt-file`, `--steps 4`, `--seed`, `--width`, `--height`,
and `--output`. No shell expands your prompt. HF_HUB_OFFLINE=1 and
TRANSFORMERS_OFFLINE=1 disable automatic Hugging Face downloads during generation.
HF_HUB_DISABLE_TELEMETRY=1 is also set. These are runtime settings, not an OS
network sandbox. Only configure an executable you trust. Model readiness is
confirmed by the first successful generation; path detection is only a preflight.
One image or export job runs at a time. Local generation has a 15-minute deadline.

The look and visual-identity fields accompany each prompt, and the seed is
explicit. They guide consistency; they cannot guarantee identical characters.
The adapter uses pretrained FLUX weights, under their upstream license:
https://huggingface.co/black-forest-labs/FLUX.2-klein-4B

## Projects and recovery

Your draft is saved in this browser. Save project downloads a `.cinema.json` file.
Project files contain shot settings and local asset references, not image bytes;
keep the Studio output folder alongside the project to preserve those images.
Cinema assets and finished exports are in `<output>/builds/cinema-<id>/`.
Copy that output folder when moving a project to another machine.

Generation and export use immutable snapshots. Editing the draft while a job
runs does not change that job. Finished job records survive a Studio restart;
interrupted jobs report an error and can be started again. Reload the page to
reconnect if a request loses its connection. Repeating a request identifier
does not launch another generation. New jobs require new identifiers.

The space demo uses the James Webb Space Telescope's Cosmic Cliffs photograph,
credited to NASA, ESA, CSA, and STScI. It is a real observation, not generated art.
Source: https://science.nasa.gov/asset/webb/cosmic-cliffs-in-the-carina-nebula-nircam-and-miri-composite-image/
The bundled image is resized and compressed for this demo.
