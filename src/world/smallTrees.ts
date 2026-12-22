import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';

/** The size of a breakable tree. The trunk that is drawn and the collider use the same numbers (m). */
export const SMALL_TREE = { half: 0.12, height: 2.2, crownWide: 0.36, crownTall: 0.3 } as const;
// Stump left in the snow: low enough that the board passes over it, so it needs no collider.
const STUMP = 0.1;
// How the broken top flies (m/s): share of the hit's speed, up, and out to the side of the rider's line.
const CARRY = 0.35, UP = 2.4, SIDE = 5.5;
// Seconds until the fallen top starts to sink into the snow, and until it is gone.
const SINK = 1.5, GONE = 2.4;
const GRAVITY = 9.81, SNOW_DRAG = 3.2;

const y0 = new THREE.Vector3(0, 1, 0);
const pos = new THREE.Vector3(), scale = new THREE.Vector3(), way = new THREE.Vector3();
const turn = new THREE.Quaternion(), tilt = new THREE.Quaternion(), matrix = new THREE.Matrix4();

/** One designated small glade tree: a collider until it is snapped, then a stump and a falling top. */
export class SmallTree {
  broken = false;
  /** Seconds since it snapped. */
  age = 0;
  /** Trunk middle in the world, for the rider's quick distance check. */
  readonly center = new THREE.Vector3();
  /** Foot of the flying top and its velocity, and the axis it tips about (slope space). */
  readonly foot = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly axis = new THREE.Vector3(1, 0, 0);
  angle = 0;
  spin = 0;
  down = false;

  constructor(
    readonly collider: RAPIER_NS.Collider,
    /** Its instance in the shared trunk and crown meshes. */
    readonly instance: number,
    readonly base: THREE.Vector3,
    readonly yaw: number,
  ) {
    this.center.copy(collider.translation() as THREE.Vector3);
  }
}

/**
 * The few glade trees a really fast, square hit can snap. They live in the
 * glades' own trunk and crown meshes. A break turns the collider off in the
 * same step, so what is drawn and what can be hit always agree.
 */
export class SmallTrees {
  readonly items: SmallTree[] = [];
  /** The top came down on the snow (world point). */
  onDown: ((at: THREE.Vector3) => void) | null = null;
  /** The snow at the last tree that broke: a point on it and its normal (world). */
  readonly snowAt = new THREE.Vector3();
  readonly snowUp = new THREE.Vector3(0, 1, 0);
  private moving = 0;
  private readonly logs: THREE.InstancedMesh;
  private readonly splinters: THREE.InstancedMesh;
  private readonly world = new THREE.Vector3();

  constructor(
    private readonly frame: THREE.Object3D,
    private readonly trunks: THREE.InstancedMesh,
    private readonly crowns: THREE.InstancedMesh,
    private readonly groundAt: (x: number, z: number) => number,
    max: number,
  ) {
    const S = SMALL_TREE, r = S.half;
    // Foot at the origin. Nothing here is drawn until a tree breaks.
    const log = new THREE.BoxGeometry(r * 2, S.height - STUMP, r * 2).translate(0, (S.height - STUMP) / 2, 0);
    const spike = new THREE.ConeGeometry(r * 1.05, 0.2, 5).translate(0, 0.08, 0);
    this.logs = new THREE.InstancedMesh(log, trunks.material, max);
    this.splinters = new THREE.InstancedMesh(spike, new THREE.MeshStandardMaterial({ color: 0xd9b47c, roughness: 0.85, flatShading: true }), max * 2);
    for (const mesh of [this.logs, this.splinters]) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.visible = false;
      frame.add(mesh);
    }
  }

  add(tree: SmallTree) {
    this.items.push(tree);
    this.stand(tree);
  }

  /** Snapped by a rider going `v` (world) with the trunk face at `n` (world, toward the rider). */
  break(tree: SmallTree, v: THREE.Vector3, n: THREE.Vector3) {
    if (tree.broken) return;
    tree.broken = true;
    tree.collider.setEnabled(false);
    tree.age = tree.angle = 0;
    tree.spin = 1.2;
    tree.down = false;
    tree.foot.copy(tree.base).y += STUMP;
    // The top goes on with the hit and off to the far side of the rider's line.
    turn.copy(this.frame.quaternion).invert();
    const go = way.copy(v).applyQuaternion(turn).setY(0);
    const speed = go.length();
    go.divideScalar(speed || 1);
    const face = pos.copy(n).applyQuaternion(turn);
    const across = face.x * go.z - face.z * go.x;
    const side = Math.abs(across) > 0.05 ? -Math.sign(across) : Math.sign(tree.base.x) || 1;
    const sx = go.z * side, sz = -go.x * side;
    tree.velocity.set(go.x * speed * CARRY + sx * SIDE, UP, go.z * speed * CARRY + sz * SIDE);
    // Tips over sideways, a little forward.
    way.set(sx + go.x * 0.3, 0, sz + go.z * 0.3).normalize();
    tree.axis.crossVectors(y0, way).normalize();
    this.moving++;
    this.frame.localToWorld(this.snowAt.copy(tree.base));
    this.snowUp.copy(y0).applyQuaternion(this.frame.quaternion);
    this.trunks.setMatrixAt(tree.instance, matrix.compose(
      pos.copy(tree.base).setY(tree.base.y + STUMP / 2), turn.identity(), this.trunkScale(STUMP)));
    this.trunks.instanceMatrix.needsUpdate = true;
    this.logs.visible = this.splinters.visible = true;
    this.draw(tree);
  }

  /** Moves the falling tops. Free when nothing is falling. */
  update(dt: number) {
    if (!this.moving || dt <= 0) return;
    for (let i = 0; i < this.items.length; i++) {
      const t = this.items[i];
      if (!t.broken || t.age >= GONE) continue;
      t.age += dt;
      if (t.age >= GONE) this.moving--;
      t.foot.addScaledVector(t.velocity, dt);
      t.velocity.y -= GRAVITY * dt;
      const floor = this.groundAt(t.foot.x, t.foot.z) + SMALL_TREE.half;
      if (t.foot.y < floor) {
        t.foot.y = floor;
        t.velocity.multiplyScalar(Math.exp(-SNOW_DRAG * dt)).setY(0);
      }
      t.spin += 7 * dt;
      t.angle = Math.min(1.5, t.angle + t.spin * dt);
      if (!t.down && t.angle >= 1.4 && t.foot.y <= floor) {
        t.down = true;
        // Snow flies from where the crown lies, only now that it is on the snow.
        this.world.copy(y0).applyAxisAngle(t.axis, t.angle).multiplyScalar(SMALL_TREE.height * 0.6).add(t.foot);
        this.world.y = this.groundAt(this.world.x, this.world.z);
        this.onDown?.(this.frame.localToWorld(this.world));
      }
      this.draw(t);
    }
  }

  /** Back to the start of a run: every tree stands and can be hit again. */
  reset() {
    for (const t of this.items) if (t.broken) this.stand(t);
    this.moving = 0;
    this.logs.visible = this.splinters.visible = false;
  }

  private trunkScale(height: number) {
    const box = (this.trunks.geometry as THREE.BoxGeometry).parameters;
    return scale.set(SMALL_TREE.half * 2 / box.width, height / box.height, SMALL_TREE.half * 2 / box.depth);
  }

  private stand(t: SmallTree) {
    const S = SMALL_TREE, i = this.items.indexOf(t);
    t.broken = t.down = false;
    t.age = t.angle = 0;
    t.collider.setEnabled(true);
    this.trunks.setMatrixAt(t.instance, matrix.compose(pos.copy(t.base).setY(t.base.y + S.height / 2), turn.identity(), this.trunkScale(S.height)));
    this.crowns.setMatrixAt(t.instance, matrix.compose(t.base, turn.setFromAxisAngle(y0, t.yaw), scale.set(S.crownWide, S.crownTall, S.crownWide)));
    this.trunks.instanceMatrix.needsUpdate = this.crowns.instanceMatrix.needsUpdate = true;
    matrix.makeScale(0, 0, 0);
    this.logs.setMatrixAt(i, matrix);
    this.splinters.setMatrixAt(i * 2, matrix);
    this.splinters.setMatrixAt(i * 2 + 1, matrix);
    this.logs.instanceMatrix.needsUpdate = this.splinters.instanceMatrix.needsUpdate = true;
  }

  private draw(t: SmallTree) {
    const S = SMALL_TREE, i = this.items.indexOf(t), gone = t.age >= GONE ? 0 : 1;
    const sunk = Math.max(0, t.age - SINK) / (GONE - SINK);
    tilt.setFromAxisAngle(t.axis, t.angle);
    pos.copy(t.foot);
    pos.y -= 1.3 * sunk * sunk;
    this.logs.setMatrixAt(i, matrix.compose(pos, tilt, scale.setScalar(gone)));
    // The break is pale and jagged on both ends.
    this.splinters.setMatrixAt(i * 2 + 1, matrix.compose(pos, turn.setFromAxisAngle(t.axis, t.angle + Math.PI), scale));
    this.splinters.setMatrixAt(i * 2, matrix.compose(way.copy(t.base).setY(t.base.y + STUMP), turn.identity(), scale.set(1, 0.5, 1)));
    // The crown hangs on the trunk where it always did.
    pos.addScaledVector(way.copy(y0).applyQuaternion(tilt), -STUMP);
    this.crowns.setMatrixAt(t.instance, matrix.compose(pos, tilt.multiply(turn.setFromAxisAngle(y0, t.yaw)),
      scale.set(S.crownWide, S.crownTall, S.crownWide).multiplyScalar(gone)));
    this.logs.instanceMatrix.needsUpdate = this.splinters.instanceMatrix.needsUpdate = this.crowns.instanceMatrix.needsUpdate = true;
  }
}
