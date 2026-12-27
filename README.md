# pocketcad-node

Parametric CAD (FreeCAD-style): TypeScript in the browser. Part of [pocketcad](https://github.com/verdantbloom/pocketcad).

Try it: https://cad.verdantbloom.bar

Status: milestone M0 and the first part of M2. The app opens, edits and saves version 1 and 2 `.pcad` documents
and exports binary STL. It has the eight solid features, constrained 2D sketches with pad and pocket, rounded and
bevelled edges, and undo. Not there yet: revolve, sketches on a face, parameters, STEP (see [SPEC.md](SPEC.md)).

## Sketch, pad, pocket

1. Under "New sketch on", choose a plane. An offset moves it along its normal, which for XZ points to -Y.
2. Draw with the tools over the view, by clicking or by dragging. The end point of a line starts the next one;
   Escape ends the chain. "Construction" keeps a curve out of the outline.
3. With "Select", click points and lines. The constraints that fit them appear below. Drag what is still free;
   the drawing is solved while it moves. Click a dimension to change its number.
4. The line over the drawing says how many degrees of freedom are left and whether a constraint is redundant. A
   change that contradicts others is refused, and the app lists which.
5. "Finish", then make a part of its own, join it, or cut a pocket. "Edit sketch" goes back, and the solid
   follows every change.

The solver is our own, in plain TypeScript. A sketch with a constraint type from a newer version opens, but is
read-only until that constraint is deleted.

## Rounded and bevelled edges

- **Upright edges** are corners of the sketch. With "Select", click two lines or the point where they meet, then
  "Round corner" or "Bevel corner". It makes ordinary lines, arcs and constraints, so the size is a dimension like
  any other.
- **Edges at the ends** of a box, cylinder, extrude or pad: select the step, then "Round edges" or "Bevel edges".
  They go all the way round unless you choose outlines or single edges, from the list or with "Choose in the
  view" by tapping walls.
- **Pockets and joined pads** have the same buttons. There the places are the opening and the floor of the pocket,
  or the top of the pad and its foot where it meets the part.
- A size that does not fit is kept, and the step says what is wrong. The solid is back as soon as it fits.

Edges where two solids meet cannot be rounded, except the opening of a pocket and the foot of a joined pad. The same
goes for spheres, and for solids that have been moved or combined: do the edges first.

## Run

Needs Node 26 or newer.

    npm ci
    npm run dev        # development server
    npm run build      # static files in dist/
    npm run preview    # serves dist/

`dist/` works from any folder on any static file server and needs no special headers. Opening
`dist/index.html` directly from disk does not work, because browsers block modules and workers there.

## Test

The tests use the shared fixtures of the main pocketcad repo. By default they are read from
`../fixtures/cad` and the version 2 folders beside it, which is right when this repo is checked out as its submodule. Otherwise:

    export POCKETCAD_FIXTURES=/path/to/pocketcad/fixtures/cad

Then:

    npm run typecheck    # src/core on its own without browser types, then everything
    npm run lint
    npm test             # unit, property and conformance tests, in Node
    npm run conformance  # one line per shared fixture

Browser tests run against the build, in the installed Google Chrome and in Playwright's Firefox:

    npx playwright install firefox
    npm run build
    npm run e2e

## Layout

- `src/core`: document, validation, primitives, sketches and their solver, mesh checks. Plain TypeScript without browser or kernel.
- `src/worker`: evaluation, the manifold-3d adapter, STL. Runs in a Web Worker, and in Node for the tests.
- `src/view`: Three.js viewport and camera controls.
- `src/app`, `src/ui`: state, files, and the Preact interface.
- `cli/conformance.ts`: the fixture runner.

## Feedback

The Feedback button opens a form. Sending it posts to `/api/feedback` on the site the app came from, where
feedback-intake turns it into a **public** GitHub issue in this repo. It contains the words, the chosen chip,
a picture of the window unless that is unticked, the app version, renderer, number of features and triangles,
the error messages on the screen, the window size, page path, time and browser type. File and document names
are kept out, as is everything the messages quote, and the document itself is not sent. The picture shows what
is on the screen, without the names of files, documents, steps and sketch parts. Nothing is sent before Send is pressed. If the service is there but
does not answer, the report waits in localStorage and goes later. On a host without the service the form says
that it could not send, and everything else works.

The form is in `public/feedback/`, an unchanged copy of the feedback-intake client.

## Documents

- [SPEC.md](SPEC.md): what gets built, milestone by milestone
- [RESEARCH.md](RESEARCH.md): sources, and what was not verified
- [Shared file format](https://github.com/verdantbloom/pocketcad/blob/main/SPEC.md), which overrides this repo's SPEC.md where they differ
- [Shared test fixtures](https://github.com/verdantbloom/pocketcad/tree/main/fixtures/cad)
- SHARED.md: this track's original format proposal, superseded

## Licence

0BSD. Third-party dependencies keep their own licences: see [THIRD-PARTY.md](THIRD-PARTY.md).
