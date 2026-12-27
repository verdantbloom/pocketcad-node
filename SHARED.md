> **Superseded.** This is the track's original proposal, kept for the record.
> The settled format is [../SPEC.md](https://github.com/verdantbloom/pocketcad/blob/main/SPEC.md).

# cad-node: what this track needs from the shared document format

For reconciliation across the eight tracks. Three parts:

- A. Clarifications to the v1 seed (no format change, but fixtures cannot be written without them).
- B. A proposed version 2, a strict superset of v1.
- C. Process requests (fixtures, schema, licence).

cad-node will open every valid v1 document forever, whatever happens to part B.

---

## A. Clarifications needed in the v1 seed

These are places where two correct implementations of the seed could disagree, or where an analytic
expected value cannot be derived. Each has a proposed answer.

| # | Gap | Proposed answer |
|---|---|---|
| A1 | **Sphere facets are undefined.** "sphere: r, segments" does not say how the sphere is faceted, so its volume cannot be "derived analytically". | UV sphere. `n = segments` meridians, `m = max(2, floor(segments / 2))` latitude bands. Vertex (k, j) is at longitude `360*k/n`, polar angle `180*j/m`, on radius r. Poles are single vertices. Each band between two rings is n planar trapezoids (triangles at the poles). Volume = `(n/2) * sin(360/n) * sum over j of (h_j/3) * (a_j^2 + a_j*a_(j+1) + a_(j+1)^2)` with `a_j = r*sin(180*j/m)` and `h_j = r*(cos(180*j/m) - cos(180*(j+1)/m))`. For r=10: segments 8 gives 3218.951416, 16 gives 3926.596389, 32 gives 4121.941741. |
| A2 | **Bounding-box tolerance fails at zero.** "within 1e-3 relative" is undefined when the expected coordinate is 0 (every primitive has zmin = 0). | A coordinate passes when `abs(actual - expected) <= 1e-3 * max(1, D)`, where D is the expected bounding-box diagonal. Volume stays relative 1e-3. |
| A3 | Extrude direction and placement are not stated. | The polygon lies in z=0 and is extruded to z=h (h > 0). No centring. |
| A4 | Rotation convention is underspecified. | Rotations are about the fixed world axes through the origin: first X, then Y, then Z (matrix `Rz * Ry * Rx`), positive angles counter-clockwise looking down the axis toward the origin, then the translation is added. |
| A5 | "Simple closed polygon" is not in the reject list. | Add: reject self-intersecting polygons, repeated consecutive points and zero-area polygons. The closing edge is implicit; a repeated first point at the end is rejected as a repeated point. Collinear points are allowed. |
| A6 | Empty boolean results. | A boolean whose result has zero volume is an error with a readable message, not an empty mesh. |
| A7 | Cylinder and sphere bounding boxes are not the circle's. | State it: with odd `segments` the box is asymmetric in x (cylinder r=5, segments=7: x from -4.504844 to 5). Fixtures should include one odd case. |
| A8 | Coincident and touching geometry. | Fixtures must not rely on coplanar-face or edge-touching booleans in v1. Kernels legitimately differ there. |
| A9 | Number of inputs. | union and intersect take 2 or more inputs; subtract takes a base and 1 or more tools; an id may not appear twice in one inputs list. |
| A10 | Ids and names. | `id` is 1 to 64 characters from `[A-Za-z0-9_.-]`. `name` is any string, may be empty. |
| A11 | Unused features. | Features not reachable from `root` are allowed and are still validated. |
| A12 | Unknown fields. | A v1 reader ignores unknown fields on the document and on features, and must not fail on them. Writers preserve them (see B8). Unknown feature **types** are still an error. |
| A13 | Integers. | `segments` and `version` are integers. A reader accepts `32` and `32.0`, rejects `32.5`. Upper bound for segments: 512. |
| A14 | Disconnected results. | A union of disjoint solids is valid; the "closed mesh" check applies to the whole triangle set. |
| A15 | Fixture layout. | `fixtures/<name>.json` plus `fixtures/<name>.expected.json` = `{ "volume": n, "bbox": [[xmin,ymin,zmin],[xmax,ymax,zmax]], "derivation": "text" }`, and `fixtures/invalid/<name>.json` plus `<name>.error.txt` holding a word that the error message must contain (for example the offending id). |

---

## B. Proposed version 2

### B1. Envelope

```json
{
  "format": "pocketcad",
  "version": 2,
  "name": "bracket",
  "requires": ["cad.exact", "cad.sketch"],
  "params": [ { "id": "p1", "name": "width", "value": 40 },
              { "id": "p2", "name": "hole_d", "value": "width / 5" } ],
  "features": [ ... ],
  "root": "<feature id>",
  "ext": { "<namespace>": { } }
}
```

- Everything valid in v1 means the same in v2. A v1 document becomes a v2 document by changing the number.
- **Write the lowest version that can represent the document.** An app that edits a v1 file without using
  v2 features saves `"version": 1`. This keeps old readers working for as long as possible.
- `requires` lists capability names the reader must implement to evaluate the document. A reader that
  does not know a name in `requires` refuses the file with a message naming it. It never guesses.
  This is how a mesh-track app can cleanly decline a document that needs fillets, and how a CAD-track app
  can decline one that needs sculpting.
- `ext` holds app- or track-specific data keyed by namespace (`"cad-node"`, `"mesh"`, ...). Nothing in
  `ext` may change the evaluated geometry. View state, colours and UI hints go here.

Capability names proposed by this track: `cad.exact`, `cad.params`, `cad.sketch`, `cad.refs`,
`cad.dressup`, `cad.pattern`, `cad.revolve`, `cad.brep-import`. The mesh tracks will have their own.

### B2. Parameters and expressions (`cad.params`)

- `params` is ordered; an expression may refer only to earlier parameters by `name`. Names match
  `[A-Za-z_][A-Za-z0-9_]*` and are unique.
- **Any numeric field of any feature may be a JSON number or a JSON string holding an expression.**
  Numeric fields never otherwise accept strings, so this is unambiguous and v1 files are unaffected.
- Grammar, small enough to hand-write in four languages:

```
expr   := term (('+' | '-') term)*
term   := unary (('*' | '/') unary)*
unary  := '-' unary | power
power  := atom ('^' unary)?            right associative
atom   := number | name | name '(' expr (',' expr)* ')' | '(' expr ')'
number := digits ['.' digits] [('e'|'E') ['+'|'-'] digits]
```

- Constant: `pi`. Functions: `sin cos tan` (argument in degrees), `asin acos atan atan2` (result in
  degrees), `sqrt abs min max floor ceil round`. Nothing else. No units, no strings, no conditionals.
- Evaluation is IEEE float64. A non-finite result, an unknown name or a division by zero is an error
  naming the feature and field.
- Integer fields (`segments`, pattern counts) must evaluate to within 1e-9 of an integer and are rounded.
- No unit suffixes: lengths are millimetres and angles are degrees, as in the seed.

### B3. Exact primitives (`cad.exact`)

- `cylinder` and `sphere` may omit `segments`. Without it the solid is the true cylinder or sphere.
  With it the solid is the v1 faceted one. New types `cone` (r1, r2, h) and `torus` (R, r) follow the
  same rule.
- Conformance for exact solids: expected values are the exact analytic ones. The app tessellates with a
  chord deflection of at most `1e-4 * D` (D = bounding-box diagonal) for the conformance run only, and
  volume must match within 1e-3 relative. Apps with an exact kernel may also report the kernel's volume,
  which must match within 1e-6 relative.
- A mesh-track app that supports `cad.exact` tessellates to that deflection. One that does not, declines
  the file via `requires`.

### B4. Sketches (`cad.sketch`)

```json
{ "id": "sk1", "type": "sketch",
  "plane": { "base": "XY", "offset": 0 },
  "entities": [
    { "id": "e1", "type": "line",   "p": [[0,0],[40,0]] },
    { "id": "e2", "type": "arc",    "c": [40,10], "r": 10, "a0": -90, "a1": 90 },
    { "id": "e3", "type": "circle", "c": [10,10], "r": 3, "construction": false },
    { "id": "e4", "type": "point",  "p": [0,0] } ],
  "constraints": [
    { "id": "c1", "type": "horizontal", "refs": ["e1"] },
    { "id": "c2", "type": "distance",   "refs": ["e1.start","e1.end"], "value": "width" } ] }
```

- `plane` is one of: `{ "base": "XY" | "XZ" | "YZ", "offset": n }`, a face reference (B5), or an explicit
  frame `{ "origin": [x,y,z], "x": [x,y,z], "normal": [x,y,z] }`.
- Entity types for the first cut: `point`, `line`, `circle`, `arc` (counter-clockwise from a0 to a1).
  Sub-points are addressed as `<id>.start`, `<id>.end`, `<id>.center`.
- Constraint types for the first cut: `coincident`, `point_on`, `horizontal`, `vertical`, `parallel`,
  `perpendicular`, `tangent`, `equal`, `symmetric`, `midpoint`, `fix`, `distance`, `distance_x`,
  `distance_y`, `radius`, `diameter`, `angle`. Dimensional ones carry `value` and an optional
  `"driving": false`.
- **The stored coordinates are authoritative.** A sketch in a file is already solved. An app evaluates it
  from the stored entity coordinates and never needs a solver to open a file. This matters because the
  four languages will use different solvers and under-constrained sketches have many solutions.
- A sketch is re-solved only when the user edits it or when a parameter it uses changes. Each app then
  writes the new coordinates back.
- Conformance for sketches tests two things separately: (1) geometry built from stored coordinates, with
  the usual volume and bounding-box check; (2) for solver-capable apps, fully constrained sketches with
  one changed parameter, where the result must satisfy every constraint to 1e-6 and match the expected
  coordinates to 1e-6 mm. Under-constrained sketches are never used for (2).
- A profile is the set of closed loops formed by non-construction entities. Outer loops and holes are
  determined by containment. Open or self-intersecting profiles are an error when a feature consumes them.

### B5. Features on sketches and references (`cad.refs`, `cad.revolve`)

- `extrude` gains an alternative to `points`: `"sketch": "<id>"`, plus optional `"h2"` (second direction),
  `"symmetric": true`, and `"op": "new" | "add" | "cut"` with `"target": "<solid feature id>"`. v1's
  `points` + `h` form stays valid and unchanged.
- `revolve`: `sketch`, `axis` (a sketch line id or `"X"`/`"Y"` of the sketch frame), `angle`, `op`, `target`.
- A reference to a face, edge or vertex of an earlier feature:

```json
{ "feature": "pad1", "kind": "face", "name": "end",
  "hint": { "point": [20, 15, 10], "normal": [0, 0, 1] } }
```

- `name` is a **semantic name defined by this format, not by any kernel**. It must be computable by
  every CAD-track app from the feature definition alone:

| Feature | Face names |
|---|---|
| box | `x-`, `x+`, `y-`, `y+`, `z-`, `z+` |
| cylinder, cone (exact) | `side`, `bottom`, `top` |
| cylinder (faceted) | `side.<k>` for facet k, `bottom`, `top` |
| sphere (exact) | `surface` |
| torus | `surface` |
| extrude from `points` | `side.<k>` for polygon edge k, `start`, `end` |
| extrude from a sketch | `side.<entity id>`, `start`, `end` |
| revolve | `side.<entity id>`, `start`, `end` (the last two only when angle < 360) |
| transform | the input's names, unchanged |
| union, subtract, intersect | `<input feature id>/<name on that input>` |
| fillet, chamfer | new faces `blend.<k>` for the k-th entry of the feature's edge list; other faces keep their names |
| pattern, mirror | `<instance index>/<name>` |

- When one named face is split into several pieces by a later feature, the pieces share the name and are
  told apart by `hint`. When several faces merge, the merged face answers to every contributing name.
- An **edge** is named by the two faces that meet at it: `{ "kind": "edge", "faces": ["a", "b"], "hint": { "point": [...] } }`.
  A **vertex** is named by three or more faces.
- `hint` is mandatory. It records the geometry at the moment the user picked it. Resolution rule:
  1. Find candidates by name.
  2. If exactly one candidate, use it.
  3. If several, take the one nearest to `hint.point` (and with the closest normal, for faces).
  4. If none, the reference is **broken**: the feature reports an error naming the reference. An app must
     never silently pick an unrelated face.
- After a successful rebuild an app may refresh `hint` to the newly resolved geometry.
- Mesh-track apps that want `cad.refs` resolve names to groups of coplanar facets. Otherwise they decline.

### B6. Dress-up and patterns (`cad.dressup`, `cad.pattern`)

- `fillet`: `input`, `edges: [edge refs]`, `r`. `chamfer`: `input`, `edges`, `d`.
- `shell`: `input`, `open: [face refs]`, `t`.
- `pattern_linear`: `input`, `dir: [x,y,z]`, `count`, `spacing`. `pattern_polar`: `input`,
  `axis: { origin, dir }`, `count`, `angle`. `mirror`: `input`, `plane: { origin, normal }`.
  Each produces the union of the instances.
- Conformance for fillets and chamfers uses cases with closed-form volumes only (for example a box with
  one filleted edge: removed volume is `(1 - pi/4) * r^2 * L`).

### B7. Imported geometry (`cad.brep-import`)

- `import`: `{ "type": "import", "source": "<file name inside a .pcad zip>", "kind": "step" | "stl" }`.
- This needs a container. Proposal: a `.pcad` file is a zip holding `document.json` plus `assets/`.
  A bare `.json` remains valid when there are no assets. This is the one request that changes how files
  are stored, so it is listed again under open questions.

### B8. Rules that apply to every version

- **Preserve what you do not understand.** When an app loads and re-saves a document, unknown fields on
  the document, on features, on entities and inside `ext` are written back unchanged, unless the user
  deleted the object that carried them.
- Feature order is preserved on save.
- Any feature may carry `"suppressed": true`. A suppressed feature is skipped; a feature that depends on a
  suppressed one is an error. Any feature may carry `"label": "text"` for display.
- Numbers are written so that reading them back gives the same float64 (shortest round-trip form). NaN and
  infinities are never written and are rejected on read.
- Text is UTF-8 without a byte-order mark. Key order is not significant.
- Errors always name the feature id, and the field when there is one.

---

## C. Process requests

1. **A shared fixtures folder with expected values**, in the layout of A15, owned by no single track.
   This track offers to contribute: box; odd- and even-segment cylinders; the sphere of A1; an L-shaped
   extrude; a plate with a through hole (40 x 30 x 10 minus a 32-segment r=5 cylinder: 11219.638712);
   a rotated and translated box; an intersect of two offset boxes; and an invalid set covering every
   reject rule.
2. **A JSON Schema (draft 2020-12) for the document**, as the single written definition of field names
   and types. Each track still writes its own validator; the schema is the reference.
3. **A licence for the format, schema and fixtures** that every track can use. Proposal: CC0-1.0 for
   fixtures and schema text. Owner decision.
4. **A rule for who may add a capability name** and where the list lives, so that two tracks do not
   define `cad.sketch` differently.
5. **Agreement on B4's "stored coordinates are authoritative"**, since it decides whether every track
   must ship a constraint solver to open files. This track's answer is no.
6. **Agreement on B5's naming table.** It is the largest cross-track cost in this proposal. If the other
   CAD tracks cannot commit to it, the fallback is hint-only references (a point and a normal), which are
   simple to share but break more often.

## Summary of changes to the seed

- No field of v1 changes meaning.
- Part A adds definitions and reject rules the seed leaves open. A1 and A2 are needed before any sphere
  or any z=0 fixture can have an expected value.
- Part B adds `version: 2`, `requires`, `params`, `ext`, string expressions in numeric fields, optional
  `segments`, new feature types, references, `suppressed` and `label`.
