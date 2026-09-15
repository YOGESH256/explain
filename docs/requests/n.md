# N — Studio product pass

September 15, 2026. Work is confined to CLI/Studio, its documentation, and new `tests/n-*` integration tests.
The shared AST, resolved layout, motion contracts, renderer, and existing tests are unchanged.

Studio now bundles its browser TypeScript with the project's existing esbuild installation, as the web
exporter already does. No new dependencies are needed. Packaging should declare esbuild as a production
dependency because both Studio and web export import it at runtime; relying on tsx's transitive dependency
is fragile. The existing version has been moved from devDependencies to dependencies without changing it.

The package allowlist also includes the example gallery and the new README screenshot/review links, so an
installed copy of Studio has the same templates as a checkout. Local configuration and generated output
directories remain excluded.
