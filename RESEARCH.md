# cad-node: research findings

Date: 2026-12-26. Track: cad x node (FreeCAD-style parametric CAD in the browser, TypeScript).

Five research subagents ran in parallel (FreeCAD features, kernel, rendering/UI/input, prior art and
licences, formats and testing). The lead then re-checked the claims the design rests on against the npm
registry, package tarball listings, and upstream LICENSE/README files.

Status tags used below:

- **[V]** verified by the lead today from the primary source given.
- **[S]** reported by a subagent with a source URL, not re-checked by the lead.
- **[U]** unverified: no primary source was read. Do not rely on it without checking.

---

## 1. Versions and licences of candidate dependencies

All rows **[V]**, read from `https://registry.npmjs.org/<pkg>/latest` (and the full packument for dates).
File sizes are from `https://data.jsdelivr.com/v1/packages/npm/<pkg>@<version>`.

| Package | Version | Licence (npm field) | Notes |
|---|---|---|---|
| three | 0.188.0 | MIT | no runtime deps |
| @types/three | 0.188.0 | MIT | |
| vite | 8.4.6 | MIT | engines: node ^20.19.0 or >=22.12.0 |
| typescript | 7.1.2 | Apache-2.0 | |
| vitest | 5.1.2 | MIT | peer vite ^6.4, ^7 or ^8; engines node ^22.12, ^24 or >=26 |
| @playwright/test | 1.66.1 | Apache-2.0 | |
| fast-check | 5.0.1 | MIT | engines node >=22.12.0 |
| @biomejs/biome | 2.6.12 | MIT OR Apache-2.0 | |
| manifold-3d | 4.0.0 | Apache-2.0 | published 2026-12-09; `manifold.wasm` is 601,953 bytes; no deps |
| occt-wasm | 5.29.0 | (MIT OR Apache-2.0) AND LGPL-2.1-only WITH OCCT-exception-1.0 | published 2026-12-26; first publish 2026-03-27; 103 versions; `dist/occt-wasm.wasm` is 21,538,625 bytes; depends on comlink |
| brepjs | 20.32.4 | Apache-2.0 | first publish 2026-02-02; 579 versions; engines node >=24; peers on occt-wasm and others |
| replicad | 1.2.2 | MIT | |
| replicad-opencascadejs | 1.2.1 | LGPL-2.1-only | published 2026-11-06; first publish 2021-11-01; `replicad_single.wasm` is 22,942,327 bytes, `replicad_multi.wasm` 22,475,349 bytes |
| opencascade.js | 1.1.1 (latest), 2.0.0-beta.b5ff984 (beta) | [S] LGPL-2.1-only | `latest` published 2020-09-27. Treated as stale |
| occt-import-js | 0.0.23 | LGPL-2.1 | import only |
| @salusoft89/planegcs | 1.3.0 | LGPL-2.0-or-later | published 2026-10-05; first publish 2023-06-13; `planegcs.wasm` is 484,003 bytes; LICENSE file is the LGPL 2.1 text |
| comlink | 4.4.2 | Apache-2.0 | |
| preact | 11.3.0 | MIT | |
| @preact/signals | 2.12.0 | MIT | peer preact >=10.25 or >=11 |
| lit | 3.3.3 | BSD-3-Clause | considered, not chosen |
| three-mesh-bvh | 0.10.1 | MIT | peer three >=0.159 |
| camera-controls | 3.1.2 | MIT | peer three >=0.126.1; engines node >=22 |
| fflate | 0.8.4 | MIT | |
| ajv | 8.21.0 | MIT | |
| vite-plugin-pwa | 2.0.0 | MIT | peer vite up to ^8 |

Other packages a subagent read but the lead did not re-check **[S]**: solid-js 2.0.6 (MIT), svelte 5.63.0
(MIT), react 19.3.1 (MIT), jsep 1.6.0 (MIT), mathjs 15.3.0 (Apache-2.0), expr-eval 2.0.2 (MIT, last
published 2019, advisory GHSA-q9v2-7m5w-4693), dxf-parser 1.1.2 (MIT, last published 2021-11),
@tarikjabiri/dxf 2.10.1 (MIT), @jscad/modeling 2.13.0 (MIT).

three 0.188.0 example modules **[V]** (HTTP status from `cdn.jsdelivr.net/npm/three@0.188.0/examples/jsm/...`):
`exporters/STLExporter.js` 200, `exporters/GLTFExporter.js` 200, `loaders/3MFLoader.js` 200,
`helpers/ViewHelper.js` 200, `lines/LineSegments2.js` 200, `exporters/3MFExporter.js` **404** (three has no
3MF exporter, so we write 3MF ourselves).

---

## 2. Geometry kernel

### 2.1 OpenCascade (OCCT)

- Licence: LGPL-2.1 with the "Open CASCADE exception (version 1.0)". **[V]** Exception text read at
  https://raw.githubusercontent.com/Open-Cascade-SAS/OCCT/master/OCCT_LGPL_EXCEPTION.txt : object code of a
  "work that uses the Library" that incorporates material from the library's header files may be distributed
  "under terms of your choice, provided that you give prominent notice in supporting documentation to this
  code that it makes use of or is based on facilities provided by the Open CASCADE Technology software."
- The exception covers header material only. The OCCT library itself, compiled into a `.wasm`, stays
  LGPL-2.1. Lead's reading (not legal advice): ship the OCCT `.wasm` as a separate replaceable file, publish
  the exact source and build recipe, and show the notice.
- Latest OCCT release is V8_0_2 **[S]** (https://github.com/Open-Cascade-SAS/OCCT/releases).

### 2.2 occt-wasm (github.com/andymai/occt-wasm)

Read by the lead from the 5.29.0 tarball (`README.md`, `SOURCE.txt`, `dist/index.d.ts`, `dist/types.d.ts`)
at https://cdn.jsdelivr.net/npm/occt-wasm@5.29.0/ . All **[V]** as "the package says so"; none of it was
executed.

- Wraps OCCT V8.0.1 through its own C++ facade and Embind. `SOURCE.txt` pins the OCCT commit and gives the
  rebuild recipe (Rust, emsdk 5.0.3, CMake, Ninja). It ships the LGPL text, the exception and the notice.
- Typings contain: `makeBox`, `makeCylinder`, `makeSphere`, `makeCone`, `makeTorus`, `makeLineEdge`,
  `makeArcEdge`, `makeBSplineEdge`, `makeWire`, `makeFace`, `sew`, `makeSolid`, `extrude`, `revolve`,
  `loft`, `pipe`, `sweep`, `fuse`, `cut`, `common`, `section`, `fillet`, `chamfer`, `draft`, `shell`,
  `offset`, `thicken`, `mirror`, `scale`, `linearPattern`, `circularPattern`, `getSubShapes`, `hashCode`,
  `surfaceType`, `getVolume`, `getSurfaceArea`, `getCenterOfMass`, `getBoundingBox`, `isValid`,
  `healSolid`, `projectEdges`, `tessellate`, `importStep`, `exportStep`, `importStl`, `exportStl`,
  `toBREP`/`fromBREP` (text and binary).
- History: `extrudeWithHistory`, `revolveWithHistory`, `fuseWithHistory`, `cutWithHistory`,
  `filletWithHistory`, `transformWithHistory` and others return `EvolutionData`
  `{ result, modified, generated, deleted, edgeModified, edgeGenerated, edgeDeleted }`. The entries are
  **face and edge hashes** computed with a caller-supplied `hashUpperBound`, not persistent ids.
- Tessellation returns `positions`, `normals`, `indices`; the `meshShape()` path also returns `faceGroups`
  (`[triStart, triCount, faceHash]`) and `faceGroupsIndexed` (index into `getSubShapes(shape, "face")`).
  The typings warn that two faces can share a hash, which is why the indexed form exists.
- STEP export options: AP203, AP214 (default), AP242, and length unit.
- README states: about 4.5 MB with brotli; requires WASM SIMD, tail calls and wasm exceptions; minimum
  browsers Chrome 114, Edge 114, Safari 17.2, Firefox 121 (146 verified); no IGES; single WASM thread per
  instance; "not every edge is filletable" (13 of 20 on a box-plus-cylinder fusion); fillet failures report
  `faultyEdges`; errors crossing Comlink lose their `code`.
- Repository page **[V]**: 86 stars, 608 commits (https://github.com/andymai/occt-wasm). Contributor count
  **[U]** (GitHub API rate-limited). The package is nine months old, on major version 5 after 103 releases.
  This is a young, fast-moving, probably single-maintainer dependency.
- **[U]** The 4.5 MB brotli figure, init time, memory use, boolean robustness, and whether the hash-based
  history is reliable enough to build persistent naming on. All must be measured in M1.

### 2.3 Other OCCT builds

- replicad-opencascadejs 1.2.1 **[V]**: a custom opencascade.js build maintained since 2021, raw OCCT class
  bindings (manual `.delete()`), 22.9 MB raw. Which OCCT classes it exports (for example
  `BRepTools_History`) is **[U]**. Its build images are `ghcr.io/taucad/opencascade.js:3.1.0-*` **[S]**.
- replicad 1.2.2 (MIT) is a code-CAD API over that build **[V for version/licence]**. It uses "finders"
  (queries by direction, position, type) for face and edge selection rather than persistent ids **[S]**.
- brepjs 20.32.4 (Apache-2.0) **[V for version/licence]**: TypeScript B-rep API with pluggable kernels,
  same author as occt-wasm.
- opencascade.js 1.1.1: full build `opencascade.wasm.wasm` is 65,864,037 bytes **[S]**. Stale on npm.
- Chili3D's own build: OCCT 8.0.1 via Emscripten, C++ in `cpp/`, licensed LGPL-3.0 per its README **[V]**.

### 2.4 manifold-3d 4.0.0

- Apache-2.0 **[V]** (npm field and https://raw.githubusercontent.com/elalish/manifold/master/LICENSE).
- Triangle-mesh solids only. Typings **[V]** contain `Manifold.cube/cylinder/sphere/extrude/revolve`,
  `union/difference/intersection`, `add/subtract/intersect`, `transform/translate/rotate`, `getMesh`,
  `volume`, `surfaceArea`, `boundingBox`, `genus`, `status`, `decompose`, `originalID`, `asOriginal`, and
  the `Mesh` fields `runIndex`, `runOriginalID`, `faceID`, `mergeFromVert`.
- No B-rep, no STEP, no true fillets or chamfers **[S]** (https://github.com/elalish/manifold/blob/master/README.md).
- `originalID`/`faceID` track which input solid and input face each output triangle came from. That is
  useful for colouring and for coarse provenance; it is not a B-rep face identity with exact surfaces.

### 2.5 Others

- truck (Rust, Apache-2.0) **[S]**; fillet and STEP maturity **[U]**. An HN commenter on the CADmium launch
  said stable fillets in truck were the hard part **[S]** (https://news.ycombinator.com/item?id=40428827).
- Fornjot: repository says "This project has been shut down" **[S]**.
- @jscad/modeling: MIT mesh CSG, no B-rep **[S]**.
- SolveSpace kernel (GPL-3.0 per its COPYING **[S]**), CGAL, libfive: not researched **[U]**.

### 2.6 Comparison

| | OCCT in WASM | manifold-3d | 
|---|---|---|
| STEP import/export | yes (occt-wasm typings) [V] | no [S] |
| Fillet / chamfer | yes, with edge failures documented [V] | no [S] |
| Stable face references | face/edge history per operation, hash-based; needs our own naming layer [V] | triangle-run provenance only [V] |
| Exact curved surfaces | yes | no, always facets |
| Faceted (seed v1) solids | representable as planar-faced B-rep; speed with thousands of faces [U] | native |
| Download | 21.5 MB raw [V]; ~4.5 MB brotli claimed [U] | 0.6 MB raw [V] |
| Licence | LGPL-2.1 + exception; wrapper MIT/Apache [V] | Apache-2.0 [V] |
| Maturity of the JS package | 9 months, 86 stars [V] | on npm since 2022-10 [V] |
| Boolean robustness | [U] | [U] (project describes itself as robust [S]) |

---

## 3. Chili3D and the fork question

Lead read `LICENSE`, `README.md` and `package.json` on `main` **[V]**:

- Root licence: GNU AGPL v3. README: "Distributed under the GNU Affero General Public License v3.0
  (AGPL-3.0). For commercial licensing options, contact ...". "The C++ WASM module (`cpp/`) is licensed
  under LGPL-3.0." A commercial "Chili3D Pro" edition exists.
- Version 0.8.0, `documentVersion` 0.7.1. Tooling: rspack, rstest, biome, TypeScript ^7.0.2. Runtime
  dependency: jszip. No UI framework.
- 0.8.0 is parametric: "a body stores no baked shape, only an ordered list of features, and the list is
  replayed top to bottom on every rebuild". It has 2D sketches with constraints solved by an embedded
  "garlic" solver compiled to WASM, and tracked sub-shape references (`EdgeRef`, `ProfileRef`).
- OpenCascade 8.0.1.
- **[S]** 5,116 stars, last push 2026-12-23; parametric modelling arrived in 0.8.0; no CONTRIBUTING.md or
  CLA.md on main; imports/exports STEP, IGES, BREP, STL; sends analytics to Microsoft Clarity.
- **[U]** garlic's licence; the document schema; how the tracked references are implemented; whether
  contributions are covered by any CLA.

AGPL-3.0 section 13 **[S]** (https://www.gnu.org/licenses/agpl-3.0.txt): a modified version must offer its
Corresponding Source to all users interacting with it over a network. A work that includes AGPL code is
AGPL as a whole, and AGPL code cannot be relicensed without the copyright holders' permission.

Consequence for pocketcad: a fork makes cad-node AGPL, and none of its code could be shared with the
Rust, Swift or Kotlin tracks under another licence. App Store distribution of AGPL code on iOS is a known
concern but **[U]** here.

## 4. Other prior art

All **[S]** unless noted. Licence from each repo's LICENSE file.

| Project | Licence | Kernel | Parametric | Note |
|---|---|---|---|---|
| CascadeStudio (zalo) | MIT | opencascade.js | code-CAD | last push 2026-10-19 |
| replicad | MIT | OCCT WASM | code-CAD | finders, no feature tree |
| JSCAD | MIT | own mesh CSG | code | UI uses most/nanohtml |
| jsketcher (xibyte) | MIT | own + OCCT bridge | yes, sketcher | activity [U] |
| SolveSpace | GPL-3.0 | own NURBS | yes | web build not checked [U] |
| Dune3D | GPL-3.0 | OCCT | yes | native only |
| bitbybit.dev | MIT | OCCT, JSCAD, Manifold | visual/code | |
| Zoo modeling-app | MIT | remote hosted engine | yes | view is a video stream; not offline |
| openscad-playground | GPL | CGAL + Manifold | code | |
| CADmium | Elastic License 2.0 (not OSI) | truck | yes | archived, "This repo is inactive" |
| Fornjot | 0BSD | own | code | shut down |
| Ondsel Lens, Onshape, Shapr3D, Buerli | | | | [U] |

Lessons: the CADmium HN thread says the missing piece for browser CAD is a capable parametric kernel and
that OCCT is "buggy and at times quite unstable" (one commenter's opinion). CADmium's own notes flag the
topological naming problem. No post-mortem was found.

## 5. FreeCAD

- Current stable release is **FreeCAD 26.3** **[V]**: `https://github.com/FreeCAD/FreeCAD/releases/latest`
  redirects to `/releases/tag/26.3`. Release date 2026-12-03 **[S]** (https://wiki.freecad.org/Release_notes_26.3).
  FreeCAD 1.0 was released 2024-11-18 **[S]**.
- Topological naming **[S]** (https://wiki.freecad.org/Topological_naming_problem,
  https://wiki.freecad.org/Release_notes_1.0): 1.0 shipped realthunder's algorithm; the notes say the
  problem "is not completely solved"; the wiki says it "most often affects and confuses new users" and
  still recommends datum planes. Algorithm details **[U]**.
- PartDesign tools **[S]** (https://wiki.freecad.org/PartDesign_Workbench): Body, Sketch, Pad, Revolution,
  Loft, Pipe, Helix, additive and subtractive primitives, Pocket, Hole, Groove, Boolean, Fillet, Chamfer,
  Draft, Thickness, Mirror, Linear Pattern, Polar Pattern, Multi-Transform, Set Tip, Suppress.
- Sketcher **[S]** (https://wiki.freecad.org/Sketcher_Workbench): point, line, polyline, arcs, circle,
  ellipse, rectangle, polygon, slot, B-spline, construction toggle; constraints coincident,
  point-on-object, horizontal, vertical, parallel, perpendicular, tangent, equal, symmetric, block,
  distance (h/v/length), radius, diameter, angle, lock; tools trim, extend, split, fillet, external
  geometry.
- Official beginner tutorial covers sketch, Pad, Pocket, editing dimensions and external geometry **[S]**
  (https://wiki.freecad.org/Creating_a_simple_part_with_PartDesign).
- Document model **[S]**: FCStd is a zip with Document.xml and shape files (https://wiki.freecad.org/FCStd);
  App and Gui documents are separate (https://wiki.freecad.org/Document_structure); a Body has a Tip
  (https://wiki.freecad.org/PartDesign_Body); sketches attach to references with an offset
  (https://wiki.freecad.org/Part_EditAttachment).
- **[U]** FreeCAD's own licence, the expression grammar, map-mode names, and all evidence about what
  users of other tools need (forum and Reddit complaints, slicer workflows). The feature priority in
  SPEC.md is therefore the lead's judgement supported by the FreeCAD tutorial and the TNP page only.

## 6. Sketch constraint solver

Not used: planegcs is LGPL, and the app has a solver of its own instead (SPEC.md, 6.4). Kept as a record.

`@salusoft89/planegcs` 1.3.0, read by the lead from the tarball **[V]**
(https://cdn.jsdelivr.net/npm/@salusoft89/planegcs@1.3.0/):

- A WASM port of FreeCAD's planegcs with a TypeScript wrapper (`GcsWrapper`).
- `dist/planegcs_dist/constraints.d.ts` defines several dozen constraint types, including `p2p_coincident`,
  `horizontal_l`, `horizontal_pp`, `vertical_l`, `vertical_pp`, `parallel`, `perpendicular_ll`,
  `tangent_lc`, `tangent_la`, `tangent_cc`, `tangent_ca`, `tangent_aa`, `equal_length`, `equal_radius_cc`,
  `p2p_distance`, `p2l_distance`, `l2l_angle_ll`, `circle_radius`, `circle_diameter`, `arc_radius`,
  `p2p_symmetric_ppl`, `p2p_symmetric_ppp`, `point_on_line_pl`, `point_on_circle`, `point_on_arc`,
  `midpoint_on_line_ll`, `coordinate_x`, `coordinate_y`, `arc_rules`.
- Diagnostics exist: `dof()`, `get_gcs_conflicting_constraints()`, `get_gcs_redundant_constraints()`,
  `get_gcs_partially_redundant_constraints()`.
- Constraint values may be numbers, sketch parameters, or properties of earlier geometry. Flags: `driving`
  (README warns that some diameter and distance constraints misbehave when non-driving) and `temporary`
  (for mouse dragging; uses SQP).
- Licence: LGPL (npm says LGPL-2.0-or-later, LICENSE file is 2.1).
- **[U]** solve times, numerical behaviour on large sketches, repository activity beyond the npm dates.

Alternatives: SolveSpace's solver is GPL-3.0 **[S]**, which would force the app to GPL-3.0. Chili3D's garlic
is inside an AGPL repo, licence **[U]**. jsketcher's solver is MIT **[S]** but not packaged **[U]**.

## 7. Rendering, UI, input, infrastructure

- WebGPU is "Limited availability" on MDN and caniuse notes a Firefox flag **[S]**
  (https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API, https://caniuse.com/webgpu). Production
  status of three's WebGPURenderer **[U]**. Decision: WebGL2 via `WebGLRenderer`.
- three-mesh-bvh README **[S]**: accelerated raycasting; the BVH is static; one BVH root per geometry
  group, so many groups slow raycasts.
- OPFS is origin-private and supports sync access handles in workers **[S]**
  (https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system).
  `showSaveFilePicker` browser support **[U]**; the lead's understanding is that Firefox does not ship it,
  so it is treated as an optional enhancement.
- Cross-origin isolation needs COOP and COEP headers for SharedArrayBuffer; MDN extract only showed the
  COEP half **[S]**. We avoid WASM threads, so no special headers are needed. Whether GitHub Pages can
  set headers **[U]**.
- Playwright has `toHaveScreenshot()` **[S]** (https://playwright.dev/docs/test-snapshots). WebGL
  screenshot flakiness under software rendering **[U]**; the test plan avoids depending on pixels.
- FreeCAD has selectable navigation styles with "CAD" as default **[S]**
  (https://wiki.freecad.org/Mouse_navigation). Per-button mappings of FreeCAD, Onshape and Fusion **[U]**;
  the mapping in SPEC.md is our own choice.
- Bundle sizes of UI frameworks **[U]**.

## 8. Formats and testing

- 3MF core specification: versions 1.3.0 (2021-10-07) and 1.4.0 (2025-02-06) in the consortium repo
  **[S]** (https://github.com/3MFConsortium/spec_core). ISO/IEC 25422:2025 and royalty-free **[S]**
  (https://3mf.io/specification/). Exact licence terms of the spec text **[U]**.
- Binary STL layout (80-byte header, uint32 triangle count, 50 bytes per triangle: normal, three
  vertices as float32, uint16 attribute) is common knowledge; no specification URL was fetched **[U]**.
- Which formats PrusaSlicer, OrcaSlicer, Bambu Studio and Cura accept, including STEP **[U]**.
- STEP application protocols supported by OCCT's own reader **[U]** beyond what occt-wasm's typings expose.
- FCStd import feasibility **[U]**.
- glTF `extensionsUsed` / `extensionsRequired` as the model for our `requires` list: from the lead's
  knowledge of the glTF 2.0 spec, not fetched **[U]**.
- RFC 8785 (JSON Canonicalization Scheme) not fetched **[U]**; SHARED.md asks only for a much weaker
  rule.
- Public test corpora (NIST, ABC, Thingi10k, CAx-IF) and their licences **[U]**. The test plan uses only
  files we generate ourselves.
- Geometry facts used in the test plan are derived, not sourced: the volume of a regular n-gon prism is
  `h * (n/2) * r^2 * sin(360/n)`; relative area error against a circle is about `6.58 / n^2`.
- Expected values computed by the lead for proposed fixtures (plain float64 arithmetic):
  cylinder r=5 h=10 segments=32 has volume 780.361288; segments=7 has volume 684.102547 and bounding box
  x [-4.504844, 5], y [-4.874640, 4.874640]; an L-shaped polygon of area 600 extruded by 5 has volume 3000.

## 9. Things checked that changed the design

1. three 0.188 has no 3MF exporter, so 3MF writing is ours (fflate for the zip).
2. occt-wasm's history is hash-based with possible collisions, so persistent naming cannot simply store
   what the kernel returns. SPEC.md section 7 defines names from feature semantics and uses kernel history
   only to carry them through operations, with a geometric check.
3. occt-wasm is nine months old with 86 stars. The kernel sits behind our own port with a named fallback
   (replicad-opencascadejs), and M1 has an explicit go/no-go gate.
4. The seed's faceted cylinders and spheres are mesh-native. manifold-3d evaluates them directly at
   0.6 MB, which is what makes a genuinely small M0 possible.
5. planegcs exposes DOF and conflicting/redundant constraint lists, so the sketcher can show solver
   diagnostics without us writing a solver.
6. The seed does not define the faceted sphere or the tolerance for a bounding-box coordinate that is
   zero. Both are raised in SHARED.md.
