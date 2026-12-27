# Third-party notices

pocketcad-node's own code is under 0BSD (see LICENSE). The built app also contains the packages below, which
keep their own licences. Their full texts are in [`public/licenses/`](public/licenses/), which is copied into
every build and linked from the app's About window. The texts are the packages' own `LICENSE` files, unchanged.

| Package | Version | Licence | Used for |
|---|---|---|---|
| three | 0.188.0 | MIT | 3D view |
| manifold-3d | 4.0.0 | Apache-2.0 | solids and booleans (JavaScript and WebAssembly) |
| comlink | 4.4.2 | Apache-2.0 | talking to the geometry worker |
| preact | 11.3.0 | MIT | panels |
| @preact/signals | 2.12.0 | MIT | app state |
| @preact/signals-core | 1.15.0 | MIT | app state |
| feedback-intake | client, copied into `public/feedback/` | MIT | feedback form |
| html2canvas | 1.4.1, copied into `public/feedback/vendor/` | MIT | picture for a feedback report |

Build and test tools listed under `devDependencies` in `package.json` are not shipped.

`tests/unit/project.test.ts` compares this table and the licence texts with `package-lock.json`.
