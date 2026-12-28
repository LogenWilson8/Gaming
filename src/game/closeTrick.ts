import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CLOSE_TRICK as C } from '../config/tuning';
import { Proximity } from './proximity';
import type { Rail, Rider } from '../rider/rider';
import type { SolidKind } from '../rider/splat';
import type { CloseCallProp } from './closeCall';

export type CloseKind = 'snow' | 'marker' | SolidKind;
/** The closest pass of a landed flight, for Scoring.addTrick. */
export interface ClosePass { name: string; mult: number; kind: CloseKind }

/** Where a collider is in plan, and how far it reaches from there: they never move. */
interface Spot { x: number; z: number; r: number }
interface Near extends Spot { collider: RAPIER.Collider; kind: CloseKind }

/** A gap that closes, then opens again: launches and landings only ever do half of that. */
class Pass {
  best = Infinity;
  kind: CloseKind = 'snow';
  private high = -Infinity;
  private low = Infinity;
  private lowKind: CloseKind = 'snow';
  clear() {
    this.best = this.low = Infinity;
    this.high = -Infinity;
  }
  /** The closest so far of a pass that has not opened again yet, or Infinity. */
  get pending() { return this.low; }
  /** `counts` off: this gap can open a pass again, but not be its closest point. */
  add(gap: number, kind: CloseKind, counts: boolean) {
    if (this.low === Infinity) this.high = Math.max(this.high, gap);
    if (counts && gap < this.low && gap < this.high - C.turn) {
      this.low = gap;
      this.lowKind = kind;
    }
    if (gap <= this.low + C.turn) return;
    if (this.low < this.best) {
      this.best = this.low;
      this.kind = this.lowKind;
    }
    this.low = Infinity;
    this.high = gap;
  }
}

function spot(c: RAPIER.Collider, R: typeof RAPIER): Spot {
  const t = c.translation(), type = c.shapeType();
  if (type !== R.ShapeType.ConvexPolyhedron && type !== R.ShapeType.TriMesh) {
    const box = type === R.ShapeType.Cuboid && c.halfExtents();
    return { x: t.x, z: t.z, r: box ? Math.hypot(box.x, box.y, box.z) : c.radius() };
  }
  const all = new THREE.Box3().setFromArray(c.vertices()), m = all.getCenter(new THREE.Vector3()), size = all.getSize(new THREE.Vector3());
  return { x: t.x + m.x, z: t.z + m.z, r: Math.hypot(size.x, size.z) / 2 };
}

/**
 * How close a flight came to the snow or to something solid, for the trick
 * bonus. It only reads the rider, once per fixed step, so frame rate and slow
 * motion can't change it. The markers' slow motion is separate: closeCall.ts.
 *
 * - Snow: the head, only while upside down. Upright, the snow is
 *   always near just before a landing. Nothing in a flight with a grab, even a
 *   late one: a tuck moves the drawn head up to half a metre from where this expects it.
 * - Solid: the real collision capsule against trees, rocks, walls and markers.
 *   Touching one, or a rail or box, ends the chance for that flight.
 */
export class CloseTrick {
  private readonly solids: Near[] = [];
  /** Rails and boxes: landed on or clipped, never passed. */
  private readonly metal: Near[] = [];
  /** Everything still that is none of those: handles, for the one search per look. */
  private readonly snow = new Set<number>();
  private readonly isSnow = (c: RAPIER.Collider) => this.snow.has(c.handle);
  private readonly toSnow = new Pass();
  private readonly toSolid = new Pass();
  private readonly helmet = new Proximity();
  private readonly obstacle = new Proximity();
  private unsafe = false;
  private consumed = false;
  private taken = false;
  helmetGap = Infinity;
  private air = 0;
  private spoiled = false;
  private spoiledNow = false;
  private grabbed = false;
  private landings = 0;
  private readonly up = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly head = new THREE.Vector3();
  private contact: RAPIER.ShapeContact | undefined;
  private readonly readTouch = (m: RAPIER.TempContactManifold) => {
    for (let i = 0; i < m.numContacts(); i++) if (m.contactImpulse(i) > 0) this.spoiled = true;
  };

  constructor(
    R: typeof RAPIER,
    private readonly world: RAPIER.World,
    private readonly rider: Rider,
    solids: ReadonlyMap<number, SolidKind>,
    markers: readonly CloseCallProp[],
    rails: readonly Rail[],
  ) {
    const posts = new Set(markers.map((m) => m.collider.handle));
    const ab = new THREE.Vector3(), ap = new THREE.Vector3();
    const isMetal = (c: RAPIER.Collider) => c.shapeType() === R.ShapeType.Cuboid && rails.some((rail) => {
      ab.subVectors(rail.b, rail.a);
      ap.copy(c.translation() as THREE.Vector3).sub(rail.a);
      return ap.addScaledVector(ab, -THREE.MathUtils.clamp(ap.dot(ab) / ab.lengthSq(), 0, 1)).length() < 1.5;
    });
    world.forEachCollider((c) => {
      if (c.parent()) return;
      const kind = posts.has(c.handle) ? 'marker' : solids.get(c.handle);
      if (kind) this.solids.push({ collider: c, kind, ...spot(c, R) });
      else if (isMetal(c)) this.metal.push({ collider: c, kind: 'snow', ...spot(c, R) });
      else this.snow.add(c.handle);
    });
  }

  /** A new run, the menu, or the finish: nothing carries over. */
  reset() {
    this.helmet.reset();
    this.obstacle.reset();
    this.helmetGap = Infinity;
    this.taken = this.unsafe = this.consumed = false;
    this.toSnow.clear();
    this.toSolid.clear();
    this.air = 0;
    this.spoiled = this.spoiledNow = this.grabbed = false;
    this.landings = this.rider.touchdown.count;
  }

  /** The rider touched something this step (a tree gave way, a rail's side was clipped). */
  spoil() {
    this.spoiled = this.spoiledNow = true;
  }

  /** After every fixed physics step. */
  step() {
    this.helmetGap = Infinity;
    const r = this.rider, spoiledNow = this.spoiledNow;
    // Landed, even if a buffered jump already has the rider in the air again.
    if (r.touchdown.count !== this.landings) {
      this.reset();
      this.spoiled = spoiledNow;
    }
    this.spoiledNow = false;
    if (r.state !== 'air') {
      if (this.air > 0 || this.spoiled) this.reset();
      return;
    }
    this.air++;
    if (this.spoiled) return;
    if (!r.readFlight(this.up, this.side)) {
      this.spoiled = true;
      return;
    }
    const active = !r.grounded && r.doingAirTrick && r.physicsAirVelocity.lengthSq() >= 36;
    this.stepSolids(active);
    this.grabbed ||= r.grabbing;
    // Nothing to measure until the rider tips over, nor once upright and away again.
    if (this.grabbed) {
      // A grab still disqualifies a snow bonus. Don't switch the lens off.
      if (this.up.y < 0) this.helmetGap = this.snowGap(0);
      return this.helmet.reset();
    }
    if (this.toSnow.pending === Infinity && this.up.y > 0.5 && !this.helmet.ticks) return;
    const flipped = this.up.y < 0;
    let gap = this.snowGap(0);
    // v4 only bounds a new minimum. The clock needs both lean extremes on
    // every qualifying step, including the exit. Reject a possible touch at either.
    let measured = gap;
    if (flipped) this.helmetGap = gap;
    if (flipped && gap <= C.cameraGap && (gap < this.toSnow.pending || active)) {
      const a = this.snowGap(C.headSide), b = this.snowGap(-C.headSide);
      this.unsafe ||= Math.min(gap, a, b) < C.touch;
      measured = Math.max(gap, a, b);
      if (gap <= C.tiers[C.tiers.length - 1].snow && gap < this.toSnow.pending) gap = measured;
    }
    if (flipped) {
      this.unsafe ||= gap < C.touch;
    }
    this.helmet.sample(measured, 'snow', 0, active && flipped);
    if (flipped && gap < 0) this.spoiled = true; // the head went through it
    else this.toSnow.add(Math.abs(gap), 'snow', flipped);
  }

  private stepSolids(active: boolean) {
    const p = this.rider.physicsPosition, body = this.rider.capsule;
    if (!body) return;
    let id = -1, gap = C.reach, kind: CloseKind = 'tree';
    for (let i = 0; i < this.solids.length; i++) {
      const s = this.solids[i], dx = s.x - p.x, dz = s.z - p.z, far = s.r + C.reach + 1;
      if (dx * dx + dz * dz > far * far || !s.collider.isEnabled()) continue;
      // A fast graze can come and go within one step: only the solver saw it, however wide the gap is by now.
      this.world.contactPair(body, s.collider, this.readTouch);
      const hit = body.contactCollider(s.collider, C.reach, this.contact);
      if (!hit) continue;
      this.contact = hit;
      if (hit.distance < gap) {
        id = i;
        gap = hit.distance;
        kind = s.kind;
      }
    }
    for (let i = 0; i < this.metal.length; i++) {
      const s = this.metal[i], dx = s.x - p.x, dz = s.z - p.z, far = s.r + 2;
      if (dx * dx + dz * dz < far * far) this.world.contactPair(body, s.collider, this.readTouch);
    }
    if (gap < C.touch) this.spoiled = true;
    this.toSolid.add(gap, kind, true);
    this.obstacle.sample(gap, kind, id, active);
  }

  /** From the head (`lean` m to the side) to the nearest snow. Negative: in it. */
  private snowGap(lean: number) {
    const h = this.head.copy(this.rider.physicsPosition).addScaledVector(this.up, C.head).addScaledVector(this.side, lean);
    const hit = this.world.projectPoint(h, false, undefined, undefined, undefined, undefined, this.isSnow);
    if (!hit) return C.reach;
    const gap = Math.hypot(hit.point.x - h.x, hit.point.y - h.y, hit.point.z - h.z) * (h.y < hit.point.y ? -1 : 1);
    return gap - C.headRadius;
  }

  /** In flight the clock shows the current pass, then holds its best split. */
  get clock() {
    if (this.spoiled || this.unsafe) return null;
    const h = this.helmet, o = this.obstacle;
    if (h.ticks || o.ticks) return h.weight > o.weight ? h : o;
    return this.bestClock();
  }

  private bestClock() {
    const p = this.helmet.best > this.obstacle.best ? this.helmet : this.obstacle;
    return p.best ? p : null;
  }

  /** The landing callback precedes step(). Consume at most once per flight. */
  takeSkill() {
    const t = this.rider.touchdown;
    if (this.consumed || this.spoiled || this.unsafe || this.air < C.minSteps ||
        t.count === this.landings || t.metal || t.rock) return null;
    this.consumed = true;
    return this.bestClock();
  }

  /** The bonus this flight earned, asked once at its landing. */
  take(): ClosePass | null {
    const T = this.rider.touchdown, hop = this.air < C.minSteps;
    // The count only moves on for a landing on snow, metal or rock: not in a pipe.
    if (this.taken || this.spoiled || hop || T.count === this.landings || T.metal || T.rock) return null;
    this.taken = true;
    for (const t of C.tiers) {
      if (this.toSolid.best <= t.solid) return { name: t.name, mult: t.mult, kind: this.toSolid.kind };
      if (!this.grabbed && this.toSnow.best <= t.snow) return { name: t.name, mult: t.mult, kind: 'snow' };
    }
    return null;
  }
}
