> **Shared format:** [../SPEC.md](https://github.com/verdantbloom/pocketcad/blob/main/SPEC.md) overrides anything below that disagrees with it.
> This track's required changes are listed in [../RECONCILIATION.md](https://github.com/verdantbloom/pocketcad/blob/main/RECONCILIATION.md).
> **Licence:** settled as 0BSD for this project's own code. Dependencies keep their own licences.

# pocketcad cad-node: specification

Track: **cad x node**. A FreeCAD-style parametric CAD app that runs entirely in the browser, written in
TypeScript and built with Node tooling.

Companion files: `RESEARCH.md` (findings, sources, what is unverified) and `SHARED.md` (requests to the
shared document format). Date: 2026-12-26.

Words used throughout:

- **Seed**: the top-level `SPEC.md`, document format version 1.
- **Kernel**: the WASM library that computes solids.
- **B-rep**: a solid stored as exact faces, edges and vertices (planes, cylinders, ...), as opposed to triangles.
- **Feature**: one step in the document's ordered list (a box, a sketch, an extrude, a fillet).
- **Rebuild**: evaluating the feature list from top to bottom to get the solid.
- **Reference**: a pointer from one feature to a face, edge or vertex made by an earlier one.

---

## 1. Goals and non-goals

### Goals

1. Open, edit and save every valid seed (v1) document, and pass the seed's conformance fixtures.
2. Sketch-based parametric part design: constrained 2D sketches, pad, pocket, revolve, fillet, chamfer,
   patterns, named parameters. Changing a dimension rebuilds the part.
3. References that survive edits. When one cannot be resolved the app says which one, and never picks a
   different face silently.
4. Exchange: STL and 3MF out for printing; STEP in and out for other CAD tools.
5. Works offline after first load, with no server and no account. Files stay on the user's device.
6. Usable with a mouse on a desktop and with touch on a phone browser.
7. Free and open source, with every dependency's licence listed and honoured.

### Non-goals

- FEM, CAM, BIM, rendering, robot simulation, point clouds.
- Python or macro scripting. (A TypeScript API to the core is a possible later addition.)
- Writing FreeCAD's FCStd format. Reading it is a stretch item with no milestone.
- Assemblies with joints, and 2D drawing sheets, before M6. Both are listed as later work.
- Real-time collaboration, cloud storage, user accounts.
- IGES. The chosen kernel build does not include it.
- WebGPU. WebGL2 only.
- WASM threads. They need special HTTP headers that simple static hosts may not allow.
- Mesh sculpting and polygon modelling. That is the mesh tracks' job.

---

## 2. The five decisions

| # | Decision | Short reason |
|---|---|---|
| D1 | **Build separately. Do not fork Chili3D.** | Chili3D is AGPL-3.0. A fork would make this track AGPL and nothing could be shared with the Rust, Swift and Kotlin tracks under another licence. We take no code from it. |
| D2 | **Two kernels behind one interface: manifold-3d for faceted solids from M0, OpenCascade (via occt-wasm) for B-rep from M1.** | Seed documents are faceted by definition and manifold handles them in 0.6 MB. Fillets, STEP and exact faces need OpenCascade, which is 21.5 MB and is loaded only when a document needs it. |
| D3 | **References use semantic names defined by the document format, plus a geometric hint.** | Kernel face indices and hashes change between rebuilds and between kernels. Names such as `pad1 / side.e3` can be computed by every track. |
| D4 | **Our own sketch solver in plain TypeScript; solved coordinates are stored in the file.** | The only packaged solver found, FreeCAD's planegcs, is LGPL, and this project ships permissive dependencies only. The shared format defines every residual, so a small least-squares solver is enough. Storing coordinates means no app needs a solver just to open a file. |
| D5 | **Plain stack: Vite, TypeScript, Three.js on WebGL2, Preact with signals, kernel in a Web Worker, single-threaded WASM, static hosting.** | Every piece is MIT or Apache-2.0, works in Chrome and Firefox today, and needs no server configuration. |

Details and rejected alternatives are in sections 5 and 6.

---

## 3. Features and milestones

Priority comes from FreeCAD's own beginner tutorial (sketch, pad, pocket, edit dimensions) and from the
FreeCAD wiki's statement that broken references mostly hurt new users. Evidence about users of other
tools was not obtained (see RESEARCH.md section 5), so the ordering below is a judgement.

Each milestone ends with a working app. Acceptance criteria are in section 11.

### M0. Seed app, end to end

Small on purpose. One kernel (manifold-3d), no sketcher, no B-rep.

- Load a v1 document from a file picker or drag and drop. Show readable errors for every seed reject rule.
- Evaluate all eight seed feature types in a Web Worker.
- 3D view: shaded solid with facet edges, orbit, pan, zoom, fit, Z up, grid, axis triad.
- Feature list panel. Click a feature to see its fields; edit a number; the part rebuilds.
- Add a feature (box, cylinder, sphere, extrude from typed points, transform, union, subtract,
  intersect), delete the last feature, set the root.
- Save as v1 JSON (download). Export binary STL.
- Command-line conformance runner over the fixtures folder.
- Deployable as static files.

### M1. Foundations for parametric work

- **OpenCascade kernel behind the same interface**, loaded on demand. Go/no-go gate (section 5.4).
- Document v2: named parameters, expressions in numeric fields, `requires`, `ext`, field preservation.
- Exact cylinder, sphere, cone, torus (no `segments`).
- Undo and redo. Autosave to browser storage. Recent documents list.
- Feature list operations: rename, suppress, reorder (when dependencies allow), delete anywhere,
  rollback marker (rebuild only up to a chosen feature).
- Picking: hover and select faces, edges and vertices. Measure distance, angle, radius, area, volume.
- 3MF export. Installable offline app (service worker).

### M2. Sketcher and pad/pocket

- Sketch on the XY, XZ, YZ planes and on offset planes.
- Entities: point, line, polyline tool, rectangle tool, circle, arc (three-point and centre), construction
  toggle.
- Constraints: coincident, point-on-object, horizontal, vertical, parallel, perpendicular, tangent, equal,
  symmetric, midpoint, fix, distance, horizontal and vertical distance, radius, diameter, angle.
- Automatic constraints while drawing (snap to endpoint, horizontal, vertical, tangent).
- Drag under-constrained geometry. Show degrees of freedom, and conflicting and redundant constraints.
- Dimensions accept expressions.
- Extrude from a sketch with `op` new, add (pad) or cut (pocket); one direction, two directions, symmetric.
  Profiles with holes.

### M3. References, revolve, fillet, chamfer

- Sketch on a face of the solid. Project existing edges into a sketch as reference geometry.
- Extrude up to a face, and through all.
- Revolve (add and cut).
- Fillet and chamfer on selected edges, with clear reporting of edges the kernel refuses.
- Datum planes: offset from a plane or face, through three points, at an angle about an edge.
- The naming and resolution rules of SHARED.md B5, with a "repair reference" flow when one breaks.

### M4. Exchange and production features

- STEP import (as a base solid) and export. BREP export. The `.pcad` container for documents with assets.
- Linear pattern, polar pattern, mirror.
- Hole (simple, counterbore, countersink). Shell. Draft.
- Mass properties panel (volume, area, centre of mass; mass with a density field).
- Section view (one clipping plane with a cap).

### M5. Sketcher polish, phone polish, multiple bodies

- Sketch tools: trim, extend, 2D fillet, offset, slot, regular polygon, ellipse.
- DXF and SVG import into a sketch; SVG and DXF export of a sketch.
- Touch pass: larger targets, long-press menus, selection filter, on-screen numeric keypad.
- Several bodies in one document, boolean between bodies, per-body colour and visibility.
- STL and 3MF import as a mesh body (boolean with other mesh bodies only).

### M6. Advanced shapes and outputs

- Loft, sweep along a path, helix.
- B-spline in sketches.
- Hidden-line projection of a part to SVG (a single view, not a drawing sheet).
- Configurations: named sets of parameter values.

### Later, no milestone

Assemblies with rigid joints; drawing sheets with dimensions; FCStd read-only import; text in sketches;
threads; a public TypeScript scripting API.

### Never in this track

FEM, CAM, BIM, IGES, FCStd writing, hyperbolic and parabolic sketch arcs, gear and shaft wizards.

---

## 4. Architecture

### 4.1 Shape

```
 main thread                                   worker thread
+--------------------------------------+     +-----------------------------------+
| ui/      Preact panels, toolbars     |     | eval/   feature evaluators        |
| view/    Three.js viewport, picking  |<--->| naming/ semantic names, resolver  |
| sketch/  sketch editor (2D on plane) | RPC | kernel/ port + manifold adapter   |
| app/     commands, undo, storage     |     |         + occt adapter (lazy)     |
+------------------+-------------------+     | io/     stl, 3mf, step            |
                   |                         +-----------------+-----------------+
                   v                                           v
          core/  document model, validation, expressions, migration   (pure TS, no DOM)
```

- **core** is plain TypeScript with no DOM, no Three.js and no WASM. It is the part most likely to be
  compared line by line with the other tracks, and it runs unchanged in Node for tests.
- **The worker owns all geometry.** The main thread sends the document (or a patch) and receives, per
  body: triangle buffers, edge polylines, a face table and diagnostics. Buffers are transferred, not
  copied. Kernel handles never leave the worker.
- **One evaluation request at a time.** A newer request cancels the queued one. A running rebuild is not
  interrupted; its result is dropped if stale.
- The sketch solver runs on the main thread, because dragging needs an answer every frame and the
  solver is small. If measurements in M2 show frames being dropped, it moves to its own worker.

### 4.2 Module layout

One npm package, folders with enforced boundaries. A workspace split is not needed until something is
published separately.

```
cad-node/
  package.json  vite.config.ts  tsconfig.json  tsconfig.core.json  biome.json  playwright.config.ts
  index.html
  public/
    licenses/              third-party licence texts and source pointers, served as-is
  src/
    core/                  NO imports from outside core. tsconfig.core.json has "lib": ["ES2023"] only.
      doc/                 types, parse, validate, serialise, migrate v1<->v2, preserve unknown fields
      expr/                tokenizer, Pratt parser, evaluator, dependency list
      params/              parameter table, resolution of numeric fields
      graph/               dependency order, dirty set, suppress and rollback rules
      geom/                vec, mat, polygon tests, mesh checks (closed, volume, bbox)
      errors.ts            error codes and messages; every error carries featureId and field
    worker/
      entry.ts             Comlink endpoint
      eval/                one file per feature type; cache keyed by feature hash
      naming/              name tables per feature, resolver, history adapters
      kernel/
        port.ts            the Kernel interface (section 5.2)
        manifold.ts        adapter over manifold-3d
        occt.ts            adapter over occt-wasm (dynamic import)
      io/                  stl.ts, threemf.ts, step.ts, brep.ts
    core/sketch/
      curves.ts, profile.ts     points on curves, loops and holes
      forms.ts, validate.ts     constraint types and what they refer to
      equations.ts, linear.ts, solver.ts   residuals, derivatives, solving, degrees of freedom
      edit.ts, pick.ts          drawing, deleting, measuring, what is under the pointer
    view/
      viewport.ts          renderer, cameras, render-on-demand loop
      scene.ts             body meshes, edge lines, highlights
      pick.ts              raycast against BVH, edges, vertices
      controls.ts          pointer handling, navigation presets
      gizmo.ts             view cube, triad, grid, section plane
    app/
      store.ts             signals: document, selection, mode, diagnostics
      commands/            every user action as a command with do/undo
      history.ts           undo stack
      storage.ts           OPFS / IndexedDB, autosave, recent files
      files.ts             open, save, import, export, drag and drop
    ui/                    Preact components: Toolbar, FeatureTree, PropertyPanel, ParamTable,
                           SketchBar, StatusBar, Dialogs, About
    main.ts
  cli/
    conformance.ts         node script: evaluate fixtures, print pass/fail table
  tests/
    unit/  property/  conformance/  e2e/
  fixtures/                this track's own extra fixtures (shared ones live at top level)
```

Boundary rules, checked in CI: `core` imports nothing outside `core`; `worker` imports `core` only; `view`
and `sketch` import `core` and Three.js; `ui` never imports `worker/kernel`; only `worker/kernel/*.ts`
import a kernel package.

### 4.3 Runtime dependencies by milestone

| From | Package | Purpose |
|---|---|---|
| M0 | three 0.188.0 | rendering |
| M0 | manifold-3d 4.0.0 | faceted solids and booleans |
| M0 | comlink 4.4.2 | worker RPC |
| M0 | preact 11.3.0, @preact/signals 2.12.0 | UI panels and state |
| M1 | occt-wasm 5.29.0 (exact version pinned) | B-rep kernel |
| M1 | fflate 0.8.4 | zip for 3MF and `.pcad` |
| M1 | three-mesh-bvh 0.10.1 | fast picking |
| M1 | vite-plugin-pwa 2.0.0 (build time) | offline |
| M5 | dxf-parser 1.1.2, or our own reader | DXF import (decide in M5) |

Development: vite 8.4.6, typescript 7.1.2, vitest 5.1.2, @playwright/test 1.66.1, fast-check 5.0.1,
@biomejs/biome 2.6.12, @types/three 0.188.0. Node 26.12.1 satisfies every `engines` field read.

Not used: camera-controls (our own controller is about 300 lines and avoids fighting a library over
Z-up, touch and sketch mode), ajv at runtime (the validator in `core/doc` is hand-written so its error
messages can name features; ajv 8.21.0 may check the shared JSON Schema in tests), any expression
library (section 7.3).

---

## 5. Kernel decision

### 5.1 What is needed, and what each candidate gives

| Need | manifold-3d 4.0.0 | OpenCascade via occt-wasm 5.29.0 |
|---|---|---|
| Seed v1 faceted solids and booleans | native | possible as planar-faced B-rep; speed with thousands of faces unmeasured |
| Exact cylinders, spheres | no | yes |
| Fillet, chamfer, shell, draft | no | yes; some edges fail and are reported |
| STEP in and out | no | yes (AP203, AP214, AP242 on export) |
| Face and edge identity through operations | which input solid and input face each triangle came from | per-operation history of modified, generated and deleted faces and edges, by hash |
| Size | 0.6 MB raw | 21.5 MB raw; about 4.5 MB with brotli according to its README (not measured by us) |
| Licence | Apache-2.0 | LGPL-2.1 with OCCT exception for the binary; MIT or Apache-2.0 for the wrapper |
| Age of the npm package | since 2022 | since March 2026 |

Manifold cannot be the CAD kernel: there is no way to get a true fillet, a STEP file or an exact
cylindrical face out of triangles. OpenCascade can do everything but is 35 times larger and its JS
wrapper is young. So both are used, each for what it is good at.

### 5.2 The kernel port

`worker/kernel/port.ts` defines the only interface the evaluators see. Sketch of it:

```ts
type Solid = { readonly id: number };          // opaque, worker-local

interface Kernel {
  readonly caps: ReadonlySet<Capability>;      // "faceted" | "exact" | "dressup" | "step" | "history"
  // construction
  polyhedron(verts: Float64Array, faces: number[][], names: string[]): Solid;
  prism(loops: Vec2[][], h: number, names: string[]): Solid;
  box?(x: number, y: number, z: number): Solid;            // exact kernels
  cylinder?(r: number, h: number): Solid;
  sphere?(r: number): Solid;
  extrudeProfile?(profile: Profile, frame: Frame, h1: number, h2: number): Solid;
  revolveProfile?(profile: Profile, frame: Frame, axis: Axis, angleDeg: number): Solid;
  // modification
  transform(s: Solid, m: Mat4): Solid;
  boolean(op: "union" | "subtract" | "intersect", a: Solid, tools: Solid[]): Solid;
  fillet?(s: Solid, edges: EdgeId[], r: number): Solid;
  chamfer?(s: Solid, edges: EdgeId[], d: number): Solid;
  // queries
  faces(s: Solid): FaceInfo[];     // name set, surface kind, centroid, normal at centroid, area
  edges(s: Solid): EdgeInfo[];     // adjacent face indices, midpoint, length, curve kind
  massProps(s: Solid): { volume: number; area: number; centroid: Vec3; bbox: Box3 };
  tessellate(s: Solid, deflection: number): MeshOut;   // positions, indices, faceOfTriangle, edge polylines
  // exchange
  exportStep?(s: Solid): string;
  importStep?(data: ArrayBuffer): Solid;
  free(s: Solid): void;
}
```

Every `Solid` carries its face names (section 7.4). Carrying names through an operation is the
adapter's job:

- manifold adapter: each constructed solid registers one `faceID` per named face; after a boolean the
  output triangles report the original solid and face they came from, which maps straight back to names.
- occt adapter: uses the `...WithHistory` calls. Names follow `modified` entries; `generated` faces get
  the names the feature defines; ambiguous or colliding hashes are settled by `faceGroupsIndexed` and a
  geometric check (same surface, overlapping area).

### 5.3 Which kernel evaluates a document

- A document is **faceted-only** when every solid-producing feature is a v1 type with `segments` present
  where the seed requires it, and nothing asks for an exact-only operation. It is evaluated by manifold.
- Anything else is evaluated by OpenCascade from the first feature. Faceted primitives inside such a
  document become planar-faced B-rep solids.
- One document never mixes kernels within a rebuild. Mesh bodies (M5) are separate bodies and always
  use manifold.
- The UI shows which kernel is active and shows download progress the first time OpenCascade is needed.
- From M1 the default for new cylinders and spheres is exact (no `segments`), so new work is B-rep and
  manifold mainly serves seed files and imported meshes.

### 5.4 M1 gate for occt-wasm

Before any M1 feature work, a spike must show, with numbers written into `RESEARCH.md`:

1. It loads in current Chrome and Firefox from a static server with no special headers.
2. Compressed transfer size and init time on the development machine.
3. All shared v1 fixtures pass through the occt adapter (faceted solids as planar B-rep), with timings.
4. A box with four filleted edges, cut by a cylinder, exports to STEP and re-imports with the same volume
   to 1e-6 relative.
5. History: after `cutWithHistory` and `filletWithHistory` on that part, every face of the result can be
   assigned a name by the rules of section 7.4 with no ambiguity left after the geometric check.

If 1, 4 or 5 fail and cannot be worked around in the adapter, switch the adapter to
`replicad-opencascadejs` 1.2.1 (older, raw OpenCascade bindings, 22.9 MB) and use OpenCascade's own
history classes directly. If that also fails, build OpenCascade with Emscripten ourselves. The port in
5.2 does not change in either case.

### 5.5 Rejected alternatives

| Alternative | Why not |
|---|---|
| Fork Chili3D | AGPL-3.0 (decision D1). Also a single-author 0.x project with a commercial edition and no visible contributor agreement, so its licence cannot be changed for us. |
| Use Chili3D's solver "garlic" or its C++ bindings | Same repository; garlic's licence was not established. No code is taken. |
| manifold-3d only | No fillets, no STEP, no exact faces. Fails goals 2 and 4. |
| OpenCascade only, from M0 | M0 would start with a 21.5 MB young dependency and faceted spheres as thousands of planar faces, where B-rep booleans are expected to be slow (unmeasured). It also removes the independent second implementation that the tests use as a cross-check. To be revisited at the M1 gate: if OpenCascade is fast enough on the fixtures, manifold could be demoted to tests and mesh bodies only. |
| opencascade.js 1.1.1 | `latest` on npm dates from 2020; full build is about 66 MB. |
| replicad as the modelling API | Good library, but it is a code-CAD API with query-based selection. We need the kernel underneath, not the API. Its OpenCascade build is our named fallback. |
| brepjs | Same author and age as occt-wasm, 579 releases in eleven months. One more fast-moving layer between us and the kernel. |
| truck (Rust) | Apache-2.0 and attractive, but fillet and STEP maturity could not be confirmed. Better judged by the cad-rust track. |
| SolveSpace kernel | GPL-3.0 would set the whole app's licence. |
| JSCAD modelling | Mesh CSG only; manifold covers that role. |
| Own kernel | Out of proportion for this project. |

---

## 6. Other technical decisions

### 6.1 Licence of this track's code

Proposed: **Apache-2.0** for all cad-node source. It is compatible with every dependency below when the
LGPL parts are shipped as described in section 12. The owner decides (open question Q1).

### 6.2 Rendering

- `WebGLRenderer` on WebGL2. Antialiasing on; pixel ratio capped at 2.
- **Render on demand.** A frame is drawn only when the camera, scene, selection or size changed.
- Solids: one `BufferGeometry` per body, with a per-triangle face index stored as a vertex attribute.
  Highlighting a face updates a small lookup texture; it does not create geometry groups or new meshes.
- Edges come from the kernel as polylines (true B-rep edges, or facet-group boundaries for faceted
  solids) and are drawn with `LineSegments2` from three's examples, with polygon offset on the faces so
  lines do not flicker.
- Cameras: orthographic by default, perspective as a toggle. Z is up.
- View cube: our own small overlay canvas with six faces, edges and corners, labelled Front (looking +Y),
  Back, Left, Right, Top, Bottom. three's `ViewHelper` is the starting reference.
- Section view (M4): one clipping plane via the renderer's clipping planes, with a stencil cap.
- Picking: raycast on the main thread. In M0, three's built-in raycaster. From M1, three-mesh-bvh for
  faces, and screen-space distance tests against edge polylines and vertices with a pixel tolerance.
  Priority within tolerance: vertex, then edge, then face.

### 6.3 UI framework

Preact 11 with signals for panels, toolbars and dialogs. The viewport and the sketch canvas are plain
TypeScript classes that read the same signals, so nothing in `view/` or `sketch/` depends on Preact.

Rejected: React (same model, larger), Lit (fine, but two reactive systems once signals are used for
app state), Svelte and Solid (compilers add build surface for no gain here), no framework at all (the
property panel and feature tree are forms and lists, which is exactly what a small UI library is for).

### 6.4 Sketch solver

Our own, in `src/core/sketch`, written from the residuals in the shared SPEC.md. No code comes from FreeCAD,
SolveSpace or any other solver.

- `equations.ts` gives each residual with its analytic derivatives, and one equation per arc.
- `solver.ts` splits the sketch into groups that share no unknown, and minimises the sum of the squared
  residuals of each with Levenberg-Marquardt. A group that is met already is not touched. A start where the
  derivatives vanish is tried again from slightly beside it.
- While something is dragged, what is held by the pointer weighs 10,000 times as much as the rest, so the rest
  gives way first. Where the constraints cannot follow, the drawing stays at the last place where they could.
- Degrees of freedom come from the rank of the scaled derivatives. A constraint is redundant when the rank
  stays the same without its rows. When there is no solution, the constraints that are still off at the least
  squares minimum are the conflicting ones, the edit is refused, and the app offers to add the constraint as a
  reference that only measures.

### 6.5 Storage and files

- Working copies and autosave: Origin Private File System when available, IndexedDB otherwise.
- Open: file input and drag and drop. Save: download. Where the browser offers a save-file picker it is
  used so that "Save" overwrites the same file; this is an enhancement, never required.
- No network requests after the app and kernels are cached. No analytics.

### 6.6 Undo and redo

Documents are never changed in place, so history is a list of documents, which share everything that did not
change. The geometry is never stored; undo re-evaluates, helped by the per-feature cache. Each edit inside a
sketch is one step, and so is a whole drag. A pocket is one step.

---

## 7. Data model

### 7.1 Document

The in-memory document is the parsed JSON of SHARED.md with typed access. Version 1 and version 2 use one
model; `version` is decided on save by the lowest-version rule. Unknown fields are kept in a side table
and written back.

Top level: `format`, `version`, `name`, `requires`, `params`, `features`, `root`, `ext`. This track keeps
its own view state (camera, visibility, colours, rollback position) under `ext["cad-node"]`.

### 7.2 Evaluation

1. Validate structure. Collect all errors, not just the first.
2. Evaluate `params` in order.
3. Resolve every numeric field (number or expression) to a float64.
4. Walk `features` in order up to the rollback marker. For each: resolve references, call the evaluator,
   record result or error.
5. A feature whose input failed is marked "blocked", not evaluated, and not reported as a second error.
6. Display solid: the result of `root`. With several bodies (M5), each body has its own root.

Cache: each feature has a hash of its type, resolved fields, and its inputs' hashes. A feature whose hash
is unchanged reuses its solid. Editing feature k therefore re-evaluates only k and what depends on it.

### 7.3 Expressions

Grammar and function list as in SHARED.md B2. Implemented in `core/expr` as a hand-written tokenizer and
Pratt parser. No `eval`, no `Function`, no third-party expression library. The parser returns the list of
names used, which gives the dependency edges between parameters and features.

### 7.4 Names and references

- Every evaluator assigns names to the faces it creates, by the table in SHARED.md B5.
- Names are carried through transforms, booleans and dress-ups by the kernel adapters (section 5.2).
- A face may hold several names (after a merge) and several faces may share one name (after a split).
- Edges are identified by the names of their two faces; vertices by three or more.
- A stored reference is `{ feature, kind, name | faces, hint }`. Resolution follows the four steps in
  SHARED.md B5. The result is one of: resolved, resolved by hint (shown as a warning the first time), or
  broken (an error on the consuming feature, with a "reselect" action).
- When the user picks something in the viewport, the app stores the names the kernel adapter reports for
  it and the picked point as the hint.

### 7.5 Sketch

Entities and constraints are as in the shared SPEC.md. Solved coordinates live in the
entities. The profile finder builds closed loops from non-construction lines, arcs and circles with a
join tolerance of 1e-6 mm, and classifies outer loops and holes by containment.

### 7.6 Diagnostics

One structure for all problems: `{ severity, code, featureId?, field?, refIndex?, message }`. The
feature tree shows a marker on affected features; the status bar shows the count; the message text is
what the conformance "invalid" fixtures match against.

---

## 8. User interface and interaction

### 8.1 Layout

Desktop (width of 900 px or more):

```
+----------------------------------------------------------------------------+
| File  Edit  View | Sketch  Pad  Pocket  Revolve | Fillet  Chamfer | ...    |  toolbar
+---------------+----------------------------------------+-------------------+
| Feature tree  |                                        | Properties        |
|  Origin       |              3D viewport               |  (selected        |
|  Parameters   |                                        |   feature fields) |
|  box1         |                                 [cube] |                   |
|  sk1          |                                        | Parameters table  |
|  pad1  (!)    |                                        |                   |
| --rollback--  |                                        |                   |
+---------------+----------------------------------------+-------------------+
| status: kernel, rebuild time, selection, errors, units                     |
+----------------------------------------------------------------------------+
```

Phone (narrower than 900 px): the viewport fills the screen. The tool strip sits along the bottom edge
within thumb reach. Tree and properties are bottom sheets that slide up over the lower half. Every touch
target is at least 44 by 44 CSS pixels.

### 8.2 Navigation

Our own default mapping (the defaults of other CAD tools were not verified, so nothing here claims to
match them). A settings page offers alternative presets later.

| Action | Mouse | Touch |
|---|---|---|
| Select | left click | tap |
| Add to selection | Ctrl or Shift + left click | tap with "multi" toggle on |
| Orbit | middle drag, or right drag | one-finger drag on empty space or on the model |
| Pan | Shift + middle drag, or Ctrl + right drag | two-finger drag |
| Zoom | wheel, toward the cursor | pinch, toward the pinch centre |
| Fit all | F, or double middle click | double tap on empty space |
| Context menu | right click without drag | long press (500 ms) |
| Standard views | view cube, keys 1 to 6, 0 for isometric | view cube |

All input goes through Pointer Events with pointer capture, so mouse, touch and pen share one code path.
A drag starts after 4 px of movement for mouse and 10 px for touch. Orbit keeps Z up (turntable). The
orbit centre is the point under the cursor when the drag starts, or the model centre if nothing is hit.

### 8.3 Selection

- Hover highlights what a click would select (mouse only).
- A selection filter (face, edge, vertex, body) limits what can be picked. On touch it is always visible
  because there is no hover.
- Pick tolerance: 6 px for mouse, 16 px for touch.
- Escape clears the selection, then cancels the active tool, then leaves the sketch.

### 8.4 Feature workflow

1. Choose a tool (for example Fillet). A panel opens with the tool's fields and a list of required picks.
2. Pick geometry in the viewport. The solid shows a live preview after each change, debounced by 150 ms.
3. Confirm with Enter or the tick button; cancel with Escape. Confirming appends one feature and one
   undo step.
4. Double-click a feature in the tree to reopen the same panel on it.

Numeric fields accept numbers or expressions. A field holding an expression shows the expression when
focused and its value otherwise.

### 8.5 Sketch mode

- Entering a sketch turns the camera to face the plane, switches to orthographic, and dims the solid.
- Toolbar changes to sketch tools. Tools stay active until Escape (draw several lines in a row).
- Snapping: endpoints, midpoints, centres, on-curve, horizontal and vertical alignment, grid. A snap
  that is accepted creates the matching constraint.
- Constraint glyphs sit next to their geometry. Dimensions are draggable labels; double-click to edit.
- Colour shows state: under-constrained, fully constrained, conflicting, construction. The status bar
  shows the number of degrees of freedom left. Colour is never the only signal; an icon and text
  accompany it.
- Leaving the sketch with an open or self-intersecting profile is allowed, with a warning. The error
  appears on the feature that consumes the sketch.

### 8.6 Keyboard

Ctrl+Z undo, Ctrl+Shift+Z or Ctrl+Y redo, Ctrl+S save, Ctrl+O open, Delete, F fit, S new sketch,
L line, R rectangle, C circle, A arc, D dimension, Space toggles construction, Escape as in 8.3. All
shortcuts are listed in a help overlay opened with `?`.

### 8.7 Accessibility and text

Panels and toolbars are keyboard reachable with visible focus. Text contrast meets WCAG AA. All
user-visible strings live in one table so they can be translated later; English only at first.

---

## 9. Import and export

| Format | Direction | Milestone | How |
|---|---|---|---|
| pocketcad JSON v1 | open, save | M0 | `core/doc` |
| pocketcad JSON v2 | open, save | M1 | `core/doc` |
| `.pcad` zip container | open, save | M4 | fflate; needs agreement (SHARED.md B7) |
| STL binary | export | M0 | own writer, 80-byte header + count + 50 bytes per triangle |
| STL ASCII and binary | import as mesh body | M5 | own reader |
| 3MF | export | M1 | own writer: zip with `[Content_Types].xml`, `_rels/.rels`, `3D/3dmodel.model`; unit millimeter |
| 3MF | import as mesh body | M5 | own reader, geometry only |
| STEP | export | M4 | kernel (AP214 default, AP242 option) |
| STEP | import as base solid | M4 | kernel |
| BREP (OpenCascade text) | export | M4 | kernel; for debugging and FreeCAD exchange |
| SVG | sketch export, sketch import (paths with lines and arcs) | M5 | own code |
| DXF | sketch import and export (LINE, ARC, CIRCLE, LWPOLYLINE) | M5 | dxf-parser or own code |
| SVG hidden-line view | export | M6 | kernel projection |
| glTF binary | export | M5, optional | three's GLTFExporter |
| IGES, FCStd, OBJ, PLY | | none | not planned |

Rules:

- Mesh exports use a chord deflection chosen by the user from three presets (coarse, normal, fine) with
  the numeric value shown. Faceted solids are exported exactly, with no re-tessellation.
- Every exported mesh is checked for closedness before writing. A failure is reported, not hidden.
- Imported STEP solids become an `import` feature. Their faces get names `f<index>` in file order, with
  hints, so they can be referenced like any other face.
- Import never executes anything and never fetches anything.

---

## 10. Performance targets

These are **targets to be measured**, not measurements. No timing figure for any dependency was
verified during research. The reference machine is the owner's development machine with current Chrome
and Firefox; a phone target is set after the first measurement on a real phone in M1.

| Target | Value | From |
|---|---|---|
| App shell interactive, kernels not yet loaded, warm cache | under 1 s | M0 |
| App JavaScript excluding kernels and three, gzip | under 150 kB | M0 |
| manifold ready after shell | under 500 ms | M0 |
| Rebuild of any shared v1 fixture | under 100 ms | M0 |
| Parameter edit to updated picture, 20-feature faceted part | under 200 ms | M0 |
| Orbit frame time, 500k triangles | under 16.7 ms desktop | M0 |
| No rendering while idle | 0 frames per second when nothing changes | M0 |
| OpenCascade transfer size, compressed | under 6 MB | M1 gate |
| OpenCascade ready, warm cache | under 2 s | M1 gate |
| Parameter edit to updated picture, 30-feature B-rep part with 8 fillets | under 1 s | M3 |
| Sketch drag with 100 entities and 150 constraints | solver under 8 ms per step | M2 |
| Hover highlight latency | under 1 frame after pointer move | M1 |
| STEP import of a 5 MB file | under 10 s, with progress shown and UI responsive | M4 |
| Memory with a 30-feature part open | under 500 MB tab memory | M3 |

A small benchmark page (`/bench.html`, development builds only) runs the fixtures and prints these
numbers, so they can be recorded per milestone. Any target that proves unreachable is changed in this
file with the measured number beside it, not quietly dropped.

---

## 11. Test plan

### 11.1 Layers

| Layer | Tool | What |
|---|---|---|
| Unit | vitest in Node | `core`: parser, validator, expressions, graph, geometry checks, STL and 3MF writers, name tables |
| Property | fast-check | invariants over generated inputs (list below) |
| Conformance | vitest + `cli/conformance.ts` | every shared fixture and this track's own, through each kernel adapter |
| Differential | vitest | the same faceted document through manifold and through OpenCascade; volume and bounding box must agree within the conformance tolerance |
| Solver | vitest | constraint residuals, DOF counts, conflict detection |
| End to end | Playwright, Chromium and Firefox | real app in a real browser, driven through the UI |
| Round trip | vitest | save then load gives an equal document; STEP export then import gives equal volume |

Both kernels run under Node as well as in browsers, so most geometry tests need no browser.

### 11.2 How correctness is judged

- **Never by comparing against our own earlier output.** Expected values are derived on paper or by an
  independent formula, as the seed requires.
- Mesh checks, implemented once in `core/geom` and used by tests and by export: every directed edge has
  exactly one opposite; volume by signed tetrahedra; bounding box; no degenerate triangles.
- Tolerances as in SHARED.md A2 and B3.
- Browser tests assert on **data exposed by the app**, not on pixels: a `window.__pocketcad` test hook
  (development and test builds only) returns the current diagnostics, mass properties, selection and
  camera. Screenshots are limited to three smoke images with a loose threshold, because WebGL output
  differs between machines.

### 11.3 Property tests

- Parse(serialise(doc)) equals doc for generated valid documents, including unknown fields.
- A generated invalid document always produces an error that names the offending feature id.
- Expression evaluation matches a reference evaluator on generated expressions; the parser never throws
  anything but our own error type on arbitrary strings.
- Translating or rotating a solid does not change its volume (1e-9 relative for faceted).
- Volume of union(A, B) + volume of intersect(A, B) = volume of A + volume of B, for generated overlapping
  boxes and prisms.
- subtract(A, B) and intersect(A, B) volumes sum to the volume of A.
- A generated fully constrained sketch, perturbed and re-solved, returns to coordinates that satisfy all
  constraints to 1e-6.
- Reordering features that do not depend on each other does not change the result.

### 11.4 Acceptance criteria per milestone

A milestone is done when every line below is demonstrated by an automated test, unless marked (manual).

**M0**

1. `npm ci && npm run build` succeeds on Node 26.12.1 and produces a static `dist/` that works when
   served by any static file server with no custom headers.
2. `npm test` passes: unit, property and conformance suites.
3. `npm run conformance` prints one line per shared fixture and exits 0. Until the shared folder exists,
   this track's `fixtures/` holds at least: box; cylinder with 32 segments (volume 780.361288); cylinder
   with 7 segments (volume 684.102547, x from -4.504844 to 5); sphere per SHARED.md A1; L-shaped extrude
   (volume 3000); plate with hole (11219.638712); rotated and translated box; intersect of two boxes;
   three-way union.
4. Every seed reject rule has an invalid fixture, and the error message contains the offending feature id.
5. Playwright, in Chromium and in Firefox: load the plate-with-hole fixture; the test hook reports volume
   within 1e-3; change the cylinder's `r` from 5 to 6 through the property panel; the reported volume
   matches the new analytic value; export STL; the downloaded file has length `84 + 50 * n`, the stated
   triangle count n, and parses to a closed mesh with the same volume.
6. Save produces JSON that a fresh page loads to an identical document, with `"version": 1`.
7. A document containing an unknown top-level field and an unknown feature field keeps both after
   load and save.
8. Orbit, pan, zoom and fit work with mouse; orbit and pinch work in Playwright's touch emulation.
9. Idle test: with no input for 2 s, the frame counter exposed by the test hook does not advance.
10. `public/licenses/` contains the licence text of every shipped dependency and the About dialog links
    to it.

**M1**

1. The gate of section 5.4 is recorded with numbers in `RESEARCH.md`.
2. All M0 conformance fixtures also pass through the OpenCascade adapter; the differential suite passes.
3. Exact fixtures pass per SHARED.md B3: cylinder, sphere, cone, torus, and a box minus an exact cylinder.
4. Expression unit tests cover every operator and function, precedence, associativity and every error.
5. A document with a parameter `width` used by two features rebuilds correctly when `width` changes
   (end-to-end test).
6. A v1 file opened and saved unchanged is still `"version": 1`; adding a parameter makes it version 2
   with `requires` containing `cad.params`.
7. Undo and redo: 50 generated command sequences, each undone fully, return to the starting document.
8. Reload the page: the autosaved document is restored.
9. Picking test: clicking at the projected centroid of each face of a box selects that face.
10. 3MF export opens with three's 3MFLoader in a test and yields a closed mesh with the same volume.
11. Offline test: after one visit, Playwright with the network disabled loads the app and a fixture.
12. With no B-rep document open, the OpenCascade file is not requested (asserted on network log).

**M2**

1. Solver tests: for each constraint type, a minimal sketch reaches residual under 1e-9 and reports the
   expected degrees of freedom.
2. A rectangle drawn with the rectangle tool and two dimensions reports 0 degrees of freedom after being
   fixed to the origin.
3. Two contradictory distances on one line are reported as conflicting, naming both constraints.
4. End to end: draw an L profile with the mouse, dimension it, pad by 5; reported volume is 3000.
5. Changing a dimension through an expression re-solves the sketch and rebuilds the pad.
6. Profile with a hole: a rectangle with a circle inside pads to `(a*b - pi*r^2) * h` within 1e-6
   (OpenCascade's own volume).
7. A file with a sketch opens and evaluates without a call of the solver, and nothing in it moves.
8. Drag test: dragging a free endpoint keeps all constraints satisfied at every step.
9. Solver step time meets the section 10 target on the reference machine (recorded, manual).

**M3**

1. Naming tests: for each feature type, the face names match the table in SHARED.md B5.
2. Stability tests, the heart of this milestone. Each builds a part, attaches a sketch to a face or a
   fillet to an edge, then edits an **earlier** feature, and asserts the reference still resolves to the
   intended geometry:
   - add a hole elsewhere in the base sketch;
   - reorder two entities in the base sketch;
   - change a dimension so the face moves;
   - insert an unrelated feature before the consumer;
   - split the referenced face with a pocket (expect: resolved by hint, with warning).
3. Deleting the referenced geometry produces a "broken reference" error on the consumer and on nothing
   else; reselecting repairs it.
4. Fillet and chamfer fixtures with closed-form volumes pass (box edge fillet: removed volume
   `(1 - pi/4) * r^2 * L`).
5. A fillet request that the kernel refuses reports which edges failed, and the rest of the model stays
   valid.
6. Revolve fixtures: full revolve of a rectangle gives a ring volume `pi * (R2^2 - R1^2) * h`.
7. Performance target for the 30-feature part is recorded.

**M4**

1. STEP round trip for every M3 fixture: export, import, volume within 1e-6, bounding box within 1e-6 mm.
2. STEP files written by the app open in FreeCAD 26.3 with the same volume (manual, recorded once per
   release with the FreeCAD version).
3. A STEP file exported from FreeCAD imports with the expected volume (three files we create ourselves
   and commit under a licence we control).
4. Pattern and mirror fixtures: volume equals instance count times instance volume for non-overlapping
   instances.
5. Hole, shell and draft fixtures with closed-form volumes.
6. `.pcad` container round trip keeps assets byte-identical.

**M5**

1. Each sketch tool has an end-to-end test ending in a degrees-of-freedom and geometry assertion.
2. DXF and SVG: export a sketch, import it into an empty sketch, compare entity coordinates to 1e-6.
3. The M2 acceptance test 4 passes when driven only by touch events at a 390 by 844 viewport.
4. Two-body document: boolean between bodies, per-body visibility saved under `ext`.
5. An imported STL cube subtracts from another imported mesh with the right volume.
6. (manual) The same flow on one real Android phone and one real iPhone browser, recorded with device
   and browser versions.

**M6**

1. Loft between two rectangles of different size gives the frustum volume; sweep of a circle along a
   straight line gives a cylinder; helix sweep has the expected bounding box.
2. Hidden-line SVG of a box seen from the front contains exactly the four outline segments.
3. Switching configuration changes parameters and rebuilds to the expected volumes.

### 11.5 Continuous checks

Every commit: type check (two tsconfigs, so `core` is proven DOM-free), lint, import-boundary check,
unit, property, conformance, differential, bundle-size check against section 10, licence check
(the list of shipped packages must equal the list in section 12).

---

## 12. Licences of every dependency

Versions and licences read from the npm registry on 2026-12-26 (RESEARCH.md section 1).

### Shipped to users

| Package | Version | Licence | Obligation |
|---|---|---|---|
| three | 0.188.0 | MIT | keep notice |
| manifold-3d | 4.0.0 | Apache-2.0 | keep notice and licence |
| comlink | 4.4.2 | Apache-2.0 | keep notice and licence |
| preact | 11.3.0 | MIT | keep notice |
| @preact/signals | 2.12.0 | MIT | keep notice |
| fflate | 0.8.4 | MIT | keep notice |
| three-mesh-bvh | 0.10.1 | MIT | keep notice |
| occt-wasm (wrapper code) | 5.29.0 | MIT OR Apache-2.0 | keep notice |
| occt-wasm (the `.wasm`: OpenCascade 8.0.1, plus RapidJSON under MIT) | 5.29.0 | LGPL-2.1-only WITH OCCT-exception-1.0 | see below |
| dxf-parser (if adopted in M5) | 1.1.2 | MIT | keep notice; version and licence reported by a subagent, to be re-read before adoption |

### Build and test only (not shipped)

vite 8.4.6 (MIT), typescript 7.1.2 (Apache-2.0), vitest 5.1.2 (MIT), @playwright/test 1.66.1
(Apache-2.0), fast-check 5.0.1 (MIT), @biomejs/biome 2.6.12 (MIT OR Apache-2.0), @types/three 0.188.0
(MIT), vite-plugin-pwa 2.0.0 (MIT), ajv 8.21.0 (MIT, tests only).

Transitive dependencies of the shipped packages: three, manifold-3d, comlink, preact and fflate
list none; occt-wasm lists comlink; @preact/signals lists @preact/signals-core (licence to be
confirmed when the lockfile exists); three-mesh-bvh has three as a peer. The licence check in CI reads
the real lockfile, so anything missed here fails the build.

### How the LGPL parts are handled

This is about OpenCascade, from M1 on. The app as built has no LGPL part.

This is the lead's reading of the licences, not legal advice (see risk R6).

1. The OpenCascade `.wasm` is shipped as a **separate, unmodified file** with a stable name, loaded at run
   time. It is never inlined into our bundle.
2. `public/licenses/` carries the LGPL-2.1 text, the Open CASCADE exception, the package's notices, and
   occt-wasm's `SOURCE.txt` (which pins the OpenCascade commit and gives the rebuild recipe).
3. The About dialog states prominently that the app uses Open CASCADE Technology, and links to those files.
4. Because our own code is open source with a reproducible build, a user can rebuild the app with a
   modified copy of the library.

Nothing under GPL or AGPL is used. Nothing with a non-OSI licence is used.

---

## 13. Risks

| # | Risk | Likelihood | Effect | Response |
|---|---|---|---|---|
| R1 | occt-wasm is nine months old, 86 stars, on major version 5 after 103 releases. It may break its API or stop being maintained. | medium | high | Exact version pin. Kernel port isolates it to one file. Named fallback and M1 gate (5.4). Its source and build recipe are public, so a frozen copy can be rebuilt. |
| R2 | Kernel history is hash-based and can collide, so names may be carried wrongly through booleans and fillets. | medium | high | Names come from feature semantics, not from the kernel. History is cross-checked geometrically. M1 gate item 5 and M3 stability tests exist to catch this early. Worst case: hint-only resolution, which still reports breakage honestly. |
| R3 | The other tracks do not adopt the naming table, so references are not portable. | medium | medium | SHARED.md C6 offers hint-only references as the fallback. cad-node works either way. |
| R4 | Fillets fail on common shapes (the wrapper's own README shows 13 of 20 edges on a simple part). | high | medium | Report failed edges precisely; keep the model valid; test with closed-form cases; document known limits for users. |
| R5 | OpenCascade download and start-up are too heavy on phones. | medium | medium | Loaded only when needed; cached for offline; manifold path stays small. Measure on a real phone in M1. If unusable, phone browsers get faceted and viewing features only, stated in the UI. |
| R6 | Our reading of LGPL for WASM is wrong. | low | high | Conservative handling in section 12. Owner may want a legal opinion before any public release (Q2). |
| R7 | Two kernels double the surface to test and can disagree. | medium | medium | Strict rule for which kernel runs (5.3); differential suite; decision revisited at the M1 gate. |
| R8 | Our solver converges to a different valid solution than another track's solver. | high | low | Stored coordinates are authoritative; cross-track solver tests use fully constrained sketches only. |
| R9 | Faceted primitives inside a B-rep document are slow or fragile in OpenCascade. | medium | low | New primitives default to exact from M1. Measured at the M1 gate. |
| R10 | Browser requirements of occt-wasm (WASM tail calls: Chrome 114, Firefox 121, Safari 17.2 per its README) exclude old devices. | low | low | Feature-detect at start and say so plainly; manifold path still works. |
| R11 | Touch sketching is hard to make precise. | high | medium | Dedicated milestone work (M5), snapping, numeric entry, zoom-to-pick; real-device acceptance test. |
| R12 | Preact 11 and TypeScript 7 are recent major versions; tool plugins may lag. | low | low | Plain `tsc` type check and Vite's built-in handling only; no framework plugins required. |
| R13 | Scope. Six milestones of CAD is a lot. | high | medium | Each milestone ships a usable app. M0 to M3 is the minimum useful product; M4 to M6 can be reordered. |
| R14 | Storage quota or eviction loses autosaved work. | low | medium | Autosave is a safety net, not the file. Prompt to download on first edit of an unsaved document; request persistent storage. |

---

## 14. Open questions

For the owner:

- **Q1.** Licence for cad-node's own code. Proposed Apache-2.0. MPL-2.0 or GPL-3.0 would also work with
  the dependencies chosen; AGPL would additionally allow borrowing from Chili3D but would isolate this
  track from the others.
- **Q2.** Is a legal review of the LGPL handling wanted before a public release?
- **Q3.** Is "phone browser" a first-class target for this track, given that swift and kotlin tracks
  cover phones natively? If not, M5's touch work shrinks and R5 and R11 mostly disappear.
- **Q4.** Where will the app be hosted? The design needs only static files, but confirm that no host
  feature (custom headers, server code) is assumed elsewhere.
- **Q5.** After the M1 gate, if OpenCascade handles faceted fixtures well, should manifold be dropped
  from the shipped app to keep one kernel? The spec keeps both until numbers exist.
- **Q6.** Is a file container (`.pcad` zip) acceptable for documents with imported geometry, or must a
  document always be a single JSON file?

For cross-track reconciliation (details in SHARED.md):

- **Q7.** The sphere definition and the zero-coordinate tolerance (A1, A2). Needed before M0 fixtures are
  final.
- **Q8.** Version 2 envelope: `requires`, `params`, `ext`, expressions as strings.
- **Q9.** "Stored sketch coordinates are authoritative."
- **Q10.** The naming table for references, or the hint-only fallback.
- **Q11.** The seed names the apps `web-node`, `web-rust`, `android`, `ios`; the project now has eight
  track folders. Which folder names and which fixtures path are canonical?

Technical, to be answered by measurement:

- **Q12.** Real transfer size, start-up time and memory of OpenCascade in both browsers (M1 gate).
- **Q13.** Whether the solver must move to a worker (M2).
- **Q14.** Whether three-mesh-bvh is needed at all at our model sizes, or the built-in raycaster suffices.

---

## 15. M0 build sheet

Everything needed to start M0 without further design.

**Dependencies:** three 0.188.0, manifold-3d 4.0.0, comlink 4.4.2, preact 11.3.0, @preact/signals 2.12.0.
Dev: vite 8.4.6, typescript 7.1.2, vitest 5.1.2, @playwright/test 1.66.1, fast-check 5.0.1,
@biomejs/biome 2.6.12, @types/three 0.188.0.

**Scripts:** `dev`, `build`, `preview`, `typecheck` (both tsconfigs), `lint`, `test` (vitest),
`conformance` (node `cli/conformance.ts`), `e2e` (Playwright, projects `chromium` and `firefox`).

**Files to write, in order:**

1. `core/errors.ts`, `core/doc/*`: types, parse, validate (all seed reject rules plus SHARED.md part A),
   serialise with unknown-field preservation.
2. `core/geom/*`: vectors, matrices (rotation X then Y then Z, then translate), polygon checks, mesh
   checks.
3. `worker/kernel/port.ts` and `worker/kernel/manifold.ts`.
4. `worker/eval/*` for the eight seed types:
   - box: `polyhedron` of 8 vertices, on z=0, centred in x and y;
   - cylinder: `prism` of the regular n-gon with vertex k at angle `360*k/n`;
   - sphere: `polyhedron` per SHARED.md A1;
   - extrude: `prism` of the polygon, re-wound counter-clockwise if needed;
   - transform, union, subtract, intersect: direct port calls.
5. `cli/conformance.ts` and the fixtures listed in 11.4 M0 item 3, each with a written derivation.
6. `worker/io/stl.ts`.
7. `worker/entry.ts`, then `view/*` (renderer, orbit controller, mesh and edge display, fit).
8. `app/*` and `ui/*`: open, feature list, property panel, add and delete feature, save, export.
9. Playwright tests for 11.4 M0 items 5 to 9.

**Explicitly not in M0:** OpenCascade, parameters, undo, sketches, picking of faces, storage, offline.

**Done means:** the ten M0 acceptance criteria pass on the owner's machine in Chrome and Firefox.

### M0 as built

Where the built app differs from the text above:

- The shared format settled these after this file was written: a sphere has `ceil(n/2)` bands, a boolean with
  one input is that input, and an empty solid is an error only at the root (`E_EMPTY_RESULT`).
- Section 5.2: the kernel port has `polyhedron`, `transform`, `boolean`, `mesh` and `free`. Prisms are built in
  `core/geom` like every other primitive, and volume and bounds are computed from the mesh, not by the kernel.
- Section 5.2: face names are carried through booleans, but do not include the feature id yet. That comes with
  references in M3.
- Section 8.2: dragging with the left button also turns the view, because M0 has nothing to select there.
- Section 10: there is no `bench.html`. `npm run conformance` prints the time of each fixture.
- Section 11.2: the browser tests run against the production build, so the read-only `window.__pocketcad` hook
  exists there too, but only when the address contains `?test`.
- Edges between facets of one curved face are not drawn when they meet at less than 4 degrees.

### Sketching as built (first part of M2)

Done: the features `sketch` and `pad` of format version 2, all 17 constraint types, the solver, the tools line
chain, rectangle, circle, arc by centre and point, construction, dragging, dimensions, pad, pocket, and undo and
redo for the whole document. Where it differs from the text above:

- This part of M2 comes before M1. There are no parameters yet, so dimensions are plain numbers.
- Section 8.5: snapping goes to points and to the grid, and a level or upright line of a chain gets its
  constraint. There is no snapping to midpoints or curves, there are no automatic tangents and no constraint
  symbols beside the geometry; constraints are listed in the panel. A click edits a dimension, and its label
  cannot be moved.
- A new sketch starts with a fixed point at (0, 0), because the format has no origin of its own.
- A pad is a part of its own, joined to the part, or cut from it. The last two are a pad and a boolean in the
  file, and one step in the app.
- Constraints are described by kind and number, such as "line 2", not by id. The picture in a feedback report is
  public, and names out of the file stay out of it.
- Not in this part: revolve, a sketch on a face, trim, splines.

### Rounded and bevelled edges as built (part of M3)

Done: the features `round` and `bevel` (capability `rims`) and the corner operation on sketches, both as in the
shared SPEC.md.

- `core/geom/rims.ts` builds the prism and all its rims as one stack of sections, without a boolean, and gives each
  end its own triangles. The kernel only sees the finished mesh.
- `core/sketch/corner.ts` rounds or bevels a corner. No old point moves, so nothing has to be solved.
- `E_RIM` and `E_BROKEN_REF` come from evaluation. Such files open and stay editable. Their diagnostics also carry
  what is wrong as data (`rim`), from which the interface makes its own words.
- `atLowestVersion` lists exactly the capabilities in use in `requires`, whichever way a document was changed.
- A new round or bevel on a pocket or joined pad goes on the pad, before the boolean. The pad, its rims and the
  boolean are one step in the app. On other solids each rim is a step of its own.
- The kernel's result keeps, for each face, the step and the name it comes from. Tapping a wall in the view uses
  that, and the faces of the selected round or bevel stand out. This is not yet a selection of faces in general.
- A new rim takes the first free place, all outlines, and the largest of 2, 1, 0.5, 0.2 and 0.1 mm that fits.
- Not in this part: edges made by a boolean, edges after a transform, ball corners, and different sizes on edges
  that meet. The shared format leaves these out.
