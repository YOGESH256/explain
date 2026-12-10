# N — Studio product pass

## Local cinema (September 16, 2026)

User requested cinematic imagery on a separate branch, then asked to remove external service dependencies.
The Cinema workspace and pipeline are confined to `src/cli/cinema`, with a route and navigation link added
to Studio. Its camera, preview, compositor, uploads, and job lifecycle are implemented in this repository.
No shared core/target contracts or existing examples changed. No npm dependencies were added.

The optional local image adapter uses a separately installed MFLUX runtime and FLUX.2 Klein 4B weights.
These remain third-party components; the model is not trained by this project. There are no hosted media
APIs, and model downloads are not triggered by Studio. The full local photo-to-MP4 workflow is exercised
in Chrome and inspected with ffprobe. The model adapter is tested with a fixture executable; real inference
still requires installing model weights. The image demo bundles a credited NASA/ESA/CSA/STScI photograph.

September 15, 2026. Work is confined to CLI/Studio, its documentation, and new `tests/n-*` integration tests.
The shared AST, resolved layout, motion contracts, renderer, and existing tests are unchanged.

Studio now bundles its browser TypeScript with the project's existing esbuild installation, as the web
exporter already does. No new dependencies are needed. Packaging should declare esbuild as a production
dependency because both Studio and web export import it at runtime; relying on tsx's transitive dependency
is fragile. The existing version has been moved from devDependencies to dependencies without changing it.

The package allowlist also includes the example gallery and the new README screenshot/review links, so an
installed copy of Studio has the same templates as a checkout. Local configuration and generated output
directories remain excluded.
