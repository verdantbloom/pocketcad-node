import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Raycaster,
  REVISION,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import type { PlaneName, Vec2, Vec3 } from '../core/doc/types.ts';
import type { Box3 } from '../core/geom/mesh.ts';
import type { DisplayMesh } from '../worker/display.ts';
import { FOV, OrbitCamera, type StandardView } from './camera.ts';
import { attachControls, type ControlTarget, type Guest } from './controls.ts';
import { type Grid, makeGrid, Triad } from './gizmo.ts';

const DEFAULT_BOX: Box3 = [
  [-50, -50, 0],
  [50, 50, 50],
];
const SOLID_COLOUR = new Color(0x7fa8d6);
const MARKED_COLOUR = new Color(0xf0a24a);
const DEGREES_PER_PIXEL = 0.4;
/** The view that looks at each sketch plane from its front, with sketch x to the right and y up. */
const FACING: Record<PlaneName, StandardView> = { XY: 'top', XZ: 'front', YZ: 'right' };
/** Which world axes are sketch x and y. */
const AXES_OF: Record<PlaneName, [number, number]> = { XY: [0, 1], XZ: [0, 2], YZ: [1, 2] };

/** Where a sketch plane is on the screen. `centre` is the sketch point in the middle of the view. */
export interface Picture {
  width: number;
  height: number;
  /** Pixels per millimetre. */
  scale: number;
  centre: Vec2;
}

/** A sketch to look at squarely. `box` is asked for each time the view is fitted. */
export interface Facing {
  plane: PlaneName;
  box(): Box3;
}

export class Viewport implements ControlTarget {
  readonly element = document.createElement('div');
  readonly camera = new OrbitCamera();
  readonly drawnWith = `Three.js ${REVISION}, WebGL2`;
  /** Number of pictures drawn so far. It stands still while nothing changes. */
  frames = 0;
  guest?: Guest;
  /** Called after each picture. */
  onPicture?: () => void;
  onTap?: (triangle: number | undefined) => void;

  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly light = new DirectionalLight(0xffffff, 2.2);
  private readonly orthographic = new OrthographicCamera();
  private readonly perspective = new PerspectiveCamera(FOV);
  private readonly triad = new Triad();
  private readonly solidMaterial = new MeshLambertMaterial({
    // The colour is in the vertices, so that some faces can stand out.
    vertexColors: true,
    // Pushes faces back a little so that the lines on their edges do not flicker.
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });
  private readonly edgeMaterial = new LineMaterial({ color: 0x14202e, linewidth: 1.4 });
  private solid?: Mesh;
  private edges?: LineSegments2;
  private box: Box3 = DEFAULT_BOX;
  private grid: Grid;
  private scheduled = false;
  /** True from a fit until the user moves the camera. Meanwhile a change of size fits again. */
  private fitted = true;
  private facing?: Facing;
  /** The camera as it was before the sketch. */
  private before?: Pick<OrbitCamera, 'target' | 'yaw' | 'pitch' | 'height'> & { fitted: boolean };
  private width = 1;
  private height = 1;

  /** Throws when the browser offers no WebGL2. */
  constructor() {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true });
    this.element.className = 'viewport';
    this.element.append(this.renderer.domElement, this.triad.element);
    this.scene.add(new HemisphereLight(0xffffff, 0x8b94a3, 1.6), this.light, this.light.target);
    this.grid = makeGrid(this.box);
    this.scene.add(this.grid.lines);
    this.camera.fit(this.box, 1);
    attachControls(this.element, this);
    new ResizeObserver(() => this.resize()).observe(this.element);
    this.renderer.domElement.addEventListener('webglcontextrestored', () => this.invalidate());
  }

  get gridStep(): number {
    return this.grid.step;
  }

  /** Shows a solid, or nothing. The camera stays where it is. */
  show(mesh: DisplayMesh | undefined, box: Box3 | undefined): void {
    for (const old of [this.solid, this.edges]) {
      old?.removeFromParent();
      old?.geometry.dispose();
    }
    this.solid = undefined;
    this.edges = undefined;
    if (mesh && box) {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3));
      geometry.setAttribute('normal', new BufferAttribute(mesh.normals, 3));
      const colours = new Float32Array(mesh.positions.length);
      geometry.setAttribute('color', new BufferAttribute(colours, 3));
      this.solid = new Mesh(geometry, this.solidMaterial);
      this.solid.position.set(...mesh.centre);
      this.scene.add(this.solid);
      this.mark(() => false);
      if (mesh.edges.length > 0) {
        this.edges = new LineSegments2(
          new LineSegmentsGeometry().setPositions(mesh.edges),
          this.edgeMaterial,
        );
        this.edges.position.set(...mesh.centre);
        this.scene.add(this.edges);
      }
      this.box = box;
      this.grid.lines.removeFromParent();
      this.grid.lines.geometry.dispose();
      this.grid = makeGrid(box);
      this.grid.lines.visible = !this.facing;
      this.scene.add(this.grid.lines);
    }
    this.invalidate();
  }

  /** Lets the triangles that the function picks stand out, and no others. */
  mark(isMarked: (triangle: number) => boolean): void {
    const colours = this.solid?.geometry.getAttribute('color');
    if (!colours) return;
    for (let v = 0; v < colours.count; v++) {
      const { r, g, b } = isMarked(Math.floor(v / 3)) ? MARKED_COLOUR : SOLID_COLOUR;
      colours.setXYZ(v, r, g, b);
    }
    colours.needsUpdate = true;
    this.invalidate();
  }

  fit(): void {
    this.fitted = true;
    this.camera.fit(this.facing?.box() ?? this.box, this.width / this.height);
    this.invalidate();
  }

  /** Looks squarely at a sketch and stops turning, or goes back to how it was before. */
  face(facing: Facing | undefined): void {
    if (facing && !this.facing) {
      const { target, yaw, pitch, height } = this.camera;
      this.before = { target, yaw, pitch, height, fitted: this.fitted };
    }
    this.facing = facing;
    this.grid.lines.visible = !facing;
    this.element.classList.toggle('sketching', !!facing);
    if (facing) {
      this.camera.setView(FACING[facing.plane]);
      this.fit();
    } else if (this.before) {
      const { fitted, ...camera } = this.before;
      Object.assign(this.camera, camera);
      this.before = undefined;
      this.fitted = fitted;
      if (fitted) this.fit();
    }
    this.invalidate();
  }

  picture(): Picture | undefined {
    if (!this.facing) return undefined;
    const [i, j] = AXES_OF[this.facing.plane];
    const { target, height } = this.camera;
    return {
      width: this.width,
      height: this.height,
      scale: this.height / height,
      centre: [target[i], target[j]],
    };
  }

  setView(view: StandardView): void {
    if (this.facing) return;
    this.camera.setView(view);
    this.fit();
  }

  setPerspective(on: boolean): void {
    this.camera.perspective = on;
    this.invalidate();
  }

  private under(x: number, y: number) {
    if (!this.solid) return undefined;
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2(this.ndcX(x), this.ndcY(y)), this.placeCamera());
    this.solid.updateMatrixWorld();
    return ray.intersectObject(this.solid)[0];
  }

  hit(x: number, y: number): Vec3 | undefined {
    return this.under(x, y)?.point.toArray();
  }

  tap(x: number, y: number): void {
    this.onTap?.(this.under(x, y)?.faceIndex ?? undefined);
  }

  /** Where a point of the model is in the element, in CSS pixels. */
  project(p: Vec3): { x: number; y: number } {
    const { x, y } = new Vector3(...p).project(this.placeCamera());
    return { x: ((x + 1) / 2) * this.width, y: ((1 - y) / 2) * this.height };
  }

  centre(): Vec3 {
    return [0, 1, 2].map((k) => (this.box[0][k] + this.box[1][k]) / 2) as Vec3;
  }

  orbit(dx: number, dy: number, pivot: Vec3): void {
    if (this.facing) return;
    this.fitted = false;
    this.camera.orbit(-dx * DEGREES_PER_PIXEL, dy * DEGREES_PER_PIXEL, pivot);
    this.invalidate();
  }

  pan(dx: number, dy: number): void {
    this.fitted = false;
    this.camera.pan(dx / this.height, -dy / this.height);
    this.invalidate();
  }

  zoom(factor: number, x: number, y: number): void {
    this.fitted = false;
    this.camera.zoom(factor, this.ndcX(x), this.ndcY(y), this.width / this.height);
    this.invalidate();
  }

  /** Draws one picture soon. Nothing is drawn unless this is called. */
  invalidate(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    requestAnimationFrame(() => {
      this.scheduled = false;
      this.render();
    });
  }

  private ndcX(x: number): number {
    return (2 * x) / this.width - 1;
  }

  private ndcY(y: number): number {
    return 1 - (2 * y) / this.height;
  }

  private resize(): void {
    const { clientWidth, clientHeight } = this.element;
    if (clientWidth === 0 || clientHeight === 0) return;
    this.width = clientWidth;
    this.height = clientHeight;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.setSize(clientWidth, clientHeight);
    if (this.fitted) this.fit();
    this.invalidate();
  }

  private placeCamera(): OrthographicCamera | PerspectiveCamera {
    const { right, up, back } = this.camera.axes();
    const target = new Vector3(...this.camera.target);
    const aspect = this.width / this.height;

    // Half the depth that must be visible: everything from the target to the far corner of the grid.
    this.grid.lines.geometry.computeBoundingSphere();
    const sphere = this.grid.lines.geometry.boundingSphere!;
    const size = Math.hypot(...this.box[1].map((c, k) => c - this.box[0][k]));
    const reach =
      1.05 *
      Math.max(
        target.distanceTo(sphere.center) + sphere.radius,
        target.distanceTo(new Vector3(...this.centre())) + size / 2,
      );

    const inPerspective = this.camera.perspective && !this.facing;
    const camera = inPerspective ? this.perspective : this.orthographic;
    let distance = reach;
    if (inPerspective) {
      distance = this.camera.distance;
      this.perspective.aspect = aspect;
      this.perspective.near = Math.max(distance - reach, distance / 200);
      this.perspective.far = distance + reach;
    } else {
      const h = this.camera.height / 2;
      Object.assign(this.orthographic, { left: -h * aspect, right: h * aspect, top: h, bottom: -h });
      this.orthographic.near = 0;
      this.orthographic.far = 2 * reach;
    }
    camera.updateProjectionMatrix();
    camera.position.copy(target).addScaledVector(new Vector3(...back), distance);
    camera.quaternion.setFromRotationMatrix(
      new Matrix4().makeBasis(new Vector3(...right), new Vector3(...up), new Vector3(...back)),
    );
    camera.updateMatrixWorld();
    // The light comes from over the viewer's left shoulder, so visible faces never go black.
    this.light.target.position.copy(target);
    this.light.position
      .copy(target)
      .addScaledVector(new Vector3(...back), 3)
      .addScaledVector(new Vector3(...up), 2)
      .addScaledVector(new Vector3(...right), -1.2);
    return camera;
  }

  /** Draws at once. Everything else asks for a picture with `invalidate`. */
  render(): void {
    const camera = this.placeCamera();
    this.triad.update(this.camera.axes());
    this.renderer.render(this.scene, camera);
    this.frames++;
    this.onPicture?.();
  }
}
