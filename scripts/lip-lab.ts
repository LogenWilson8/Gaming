/**
 * Compare a scripted run with and without the lip event on the same Rider.
 * Bundle using the same rolldown flags as alpine:lab.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

// Canvas stub: the snow textures read back pixel data, so give createImageData a real buffer.
const ctx = new Proxy({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }) } as Record<string, unknown>, {
  get: (t, k) => (k in t ? t[k as string] : () => ({ addColorStop() {} })),
  set: () => true,
});
(globalThis as Record<string, unknown>).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
(globalThis as Record<string, unknown>).matchMedia = () => ({ matches: process.env.TOUCH === '1' });

const { Rider } = await import('../src/rider/rider');
const { stepTrailPhysics } = await import('../src/world/alpinePark');
const { TestSlope } = await import('../src/world/testSlope');
const { ChaseCamera } = await import('../src/camera/chaseCamera');

await RAPIER.init();
const DT = 1 / 60;
const G = 9.81;
const zero = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false };
const world = new RAPIER.World({ x: 0, y: -G, z: 0 });
world.timestep = DT;
const slope = new TestSlope(new THREE.Scene(), world, RAPIER);
const r = new Rider(new THREE.Scene(), world, RAPIER);
r.rails = slope.rails; r.pipes = slope.pipes; r.kickers = slope.kickers; r.solids = slope.solids;
world.step();
const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
function ground(p: THREE.Vector3) {
  ray.origin = { x: p.x, y: p.y + 20, z: p.z };
  const hit = world.castRay(ray, 50, true, undefined, undefined, undefined, r.rigidBody ?? undefined);
  return hit ? ray.origin.y - hit.timeOfImpact : null;
}
const direction = new THREE.Vector3();
const sight = new RAPIER.Ray(direction, direction);
function visible(a: THREE.Vector3, b: THREE.Vector3) {
  const len = direction.subVectors(b, a).length();
  sight.origin = a;
  sight.dir = direction.normalize();
  return world.castRay(sight, len, true, undefined, undefined, undefined, r.rigidBody ?? undefined)?.timeOfImpact ?? len;
}
const assert = (ok: boolean, label: string) => { if (!ok) throw Error(label); };
const k = slope.kickers[0];
import { CloseTrick } from '../src/game/closeTrick';
import { Scoring } from '../src/game/scoring';
import { Proximity } from '../src/game/proximity';
import type { TrickResult } from '../src/rider/rider';
import strict from 'node:assert/strict';

const close = new CloseTrick(RAPIER, world, r, slope.solids, [], slope.rails);
function ride(z = 67.8, speed = 16, hold = 25, push = 18, x = 0, dynamic = 1, look = -1, hz = 60, arm = true) {
  const cam = new THREE.PerspectiveCamera(58, 844 / 390, 0.03, 900);
  const base = cam.clone(), chase = new ChaseCamera(cam, ground), plain = new ChaseCamera(base, ground);
  chase.clearance = plain.clearance = visible;
  chase.dynamic = plain.dynamic = dynamic;
  chase.kickers = plain.kickers = slope.kickers;
  r.spawn(slope.slopeToWorld(x, 0.845, z), 0); r.resetTrick(); close.reset();
  r.rigidBody!.setLinvel(new THREE.Vector3(0, 0, speed).applyQuaternion(slope.frame.quaternion), true);
  const scoring = new Scoring(), v4 = new Scoring();
  let grade = '', pop = 0, peak = 0, seen = 0, framed = 0, late = 0, minScale = 1, minGap = 9, hitGap = 9;
  let frames = 0, hit = 0, hitScale = 1, view = 0, floor = 9, steps = 0, paid = 0, ticks = 0;
  let lookScale = 1, biggest = 0, accel = 0, last = 1;
  r.onPop = () => {
    pop = k.start.z - r.physicsPosition.z;
    if (arm && dynamic && chase.filming) chase.lip.pop(r, slope.kickers);
  };
  r.onHelmetTouch = () => { close.spoil(); if (dynamic && chase.filming) chase.lip.strike(r.stance); };
  r.onTrick = t => {
    if (grade) return;
    grade = t.landing;
    const pass = close.take(), watch = close.takeSkill();
    strict.equal(close.take(), null);
    strict.equal(close.takeSkill(), null);
    const result = scoring.addTrick(t, pass, watch);
    strict.equal(v4.addTrick(t, pass).points, result.points);
    paid = scoring.skillTotal;
    ticks = result.skill?.ticks ?? 0;
  };
  const head = new THREE.Vector3(), clip = head.clone(), prev = head.clone();
  const real = 1 / hz;
  let acc = 0;
  for (let j = 0; j < hz * 3.6; j++) {
    if (look >= 0 && steps >= look && steps < look + 2) {
      chase.look(0.3, 0.08); plain.look(0.3, 0.08);
    }
    if (dynamic && chase.filming) chase.lip.update(real);
    else chase.lip.reset();
    const scale = chase.lip.scale;
    if (look >= 0 && steps >= look) lookScale = Math.min(lookScale, scale);
    minScale = Math.min(minScale, scale);
    accel = Math.max(accel, Math.abs(last - scale) * hz); last = scale;
    if (scale < 1) frames++;
    const dt = real * scale;
    acc += dt;
    while (acc >= DT) {
      const i = steps++, start = hold + 2;
      const input = { ...zero, jump: i >= 2 && i < start, tuck: i >= start && i < start + push ? 1 : 0 };
      r.prePhysics(input as never, DT); stepTrailPhysics(world, r, false); r.postPhysics();
      close.step();
      chase.lip.step(r, close.helmetGap);
      seen = Math.max(seen, close.clock?.ticks ?? 0);
      acc -= DT;
    }
    r.update(dt, acc / DT);
    r.object.updateMatrixWorld(true);
    r.model.headWorld(head);
    const now = performance.now;
    performance.now = () => j * 1000 / hz;
    chase.update(real, r, scale); plain.update(real, r, scale);
    performance.now = now;
    cam.updateMatrixWorld();
    const d = cam.position.distanceTo(base.position);
    peak = Math.max(peak, d);
    if (j > hz * 3) late = Math.max(late, d);
    if (d > 0.1) {
      floor = Math.min(floor, cam.position.y - (ground(cam.position) ?? -Infinity));
      for (const point of [head, r.renderPosition, r.renderPosition.clone().multiplyScalar(2).sub(head)]) {
        clip.copy(point).project(cam);
        view = Math.max(view, Math.abs(clip.x), Math.abs(clip.y));
      }
      biggest = Math.max(biggest, cam.position.distanceTo(prev) * hz);
    }
    prev.copy(cam.position);
    const edge = Math.hypot(head.z - k.lip.z, head.y - k.lip.y, Math.max(0, Math.abs(head.x) - k.halfWidth)) - 0.12;
    if (edge < minGap) { minGap = edge; framed = d; }
    if (r.state === 'bail' && scale < 1) {
      hit++; hitGap = Math.min(hitGap, edge); hitScale = Math.min(hitScale, scale);
    }
  }
  scoring.bank(); v4.bank(); strict.deepEqual(scoring.stats, v4.stats);
  return { grade, pop, seen, paid, ticks, minGap, hitGap, framed, peak, floor, view, biggest, accel,
    seconds: frames / hz, minScale, hitScale, hit: hit / hz, late, lookScale };
}

for (const hz of [60, 30, 120]) {
  const clean = ride(67.8, 16, 25, 18, 0, 1, -1, hz);
  const crash = ride(72.3, 12, 21, 35, 0, 1, -1, hz);
  console.log(hz, 'clean', clean, 'crash', crash);
  assert(clean.grade === 'clean' && clean.minGap > 0.05 && clean.minGap < 0.35 && clean.paid > 0 && clean.ticks >= 12, 'clean close flip');
  assert(crash.grade === 'bail' && !crash.paid && crash.hitGap <= 0 && crash.hit > 0.3 && crash.hitScale < 0.4, 'actual helmet contact');
  for (const a of [clean, crash]) {
    assert(a.pop > 0 && a.framed > 2 && a.floor > 0.44 && a.view < 0.94 && a.late < 0.05, 'framing and recovery');
    assert(a.minScale === 0.25 && a.seconds > 0.8 && a.seconds < 1.5 && a.accel < 7, 'smooth finite shot');
  }
}
const strikeOnly = ride(72.3, 12, 21, 35, 0, 1, -1, 60, false);
assert(strikeOnly.grade === 'bail' && !strikeOnly.paid && strikeOnly.hitScale === 0.25, 'impact without an armed near pass');
for (const z of [66.2,66.6,67,67.4,67.8,68.2,68.6,69,69.4,69.8]) {
  const a = ride(z);
  if (z > 66.2) assert(a.grade === 'clean' && a.peak > 2 && a.paid > 0 && a.minGap > 0 && a.minGap < 0.9, 'clean window ' + z);
  else assert(a.grade === 'bail' && !a.paid, 'failed jump never pays');
  console.log('window', z, a.grade, a.peak.toFixed(2), a.minGap.toFixed(2), a.paid);
}
for (const [name, a] of [
  ['Steady', ride(67.8, 16, 25, 18, 0, 0)],
  ['manual', ride(67.8, 16, 25, 18, 0, 1, 50)],
  ['straight', ride(67.8, 16, 25, 0)],
  ['wide', ride(67.8, 16, 25, 18, 7)],
  ['slow', ride(72, 8)],
  ['late', ride(78, 16)],
  ['high', ride(67.8, 16, 42)],
] as const) {
  console.log(name, a.peak, a.grade, a.paid, a.seen);
  assert(!a.peak && a.minScale === 1, name);
  if (name === 'straight' || name === 'high') assert(!a.seen && !a.paid, name + ' clock');
}
const manual = ride(67.8, 16, 25, 18, 0, 1, 61);
assert(manual.peak > 0 && manual.lookScale === 1, 'drag cancels an ongoing shot');

// Quantized steps, not frame seconds. Separate colliders cannot complete a pass.
function line(gap: number, count: number, active = true, exits = true) {
  const p = new Proximity();
  p.sample(2, 'snow', 0, false);
  for (let i = 0; i < count; i++) p.sample(gap, 'snow', 0, active);
  if (exits) p.sample(2, 'snow', 0, false);
  return p;
}
const short = line(0.2, 6), long = line(0.2, 12), wide = line(0.45, 12);
strict.equal(long.bestTicks, 12);
assert(line(1.04, 15).best > 0, 'wider practice band');
strict.equal(long.ticks, 0);
assert(long.best > short.best && short.best > 0 && Math.abs(long.best / wide.best - 2) < 1e-6, 'duration and exponential clearance');
for (const p of [line(0.01, 20), line(0.3, 2), line(1.12, 15), line(0.4, 9, false), line(0.4, 9, true, false)]) strict.equal(p.best, 0);
const split = new Proximity();
for (const id of [1, 2]) for (const gap of [3, 0.2, 0.2, 0.2]) split.sample(gap, 'tree', id, true);
strict.equal(split.best, 0);
split.sample(3, 'tree', 2, true);
strict.equal(split.bestTicks, 3);
split.sample(0.2, 'tree', 2, true);
split.sample(0.2, 'tree', 2, false);
split.sample(0.2, 'tree', 2, true);
split.sample(3, 'tree', 2, true);
strict.equal(split.bestTicks, 3); // an interrupted second attempt cannot be stitched in
split.reset();
strict.equal(split.best, 0);
const t: TrickResult = { name: 'Front flip', landing: 'clean', flips: 1, spinDeg: 0, grabs: [], grinds: [], perfect: false, impact: 0, airTime: 1.2 };
const v4 = new Scoring(), beta = new Scoring();
assert(beta.skillBonus(long.best, 'snow') > beta.skillBonus(short.best, 'snow'), 'longer pass');
assert(beta.skillBonus(long.best, 'snow') > beta.skillBonus(wide.best, 'snow'), 'closer pass');
assert(beta.skillBonus(line(0.05, 1000).best, 'snow') <= 1, '2x ceiling');
let prev = Infinity;
for (let i = 0; i < 40; i++) {
  const pass = { name: 'Tight', mult: 1.5, kind: 'snow' as const };
  const paid = beta.addTrick(t, pass, long), base = v4.addTrick(t, pass);
  strict.equal(paid.points, base.points);
  const n = paid.skill?.points ?? 0;
  assert(n <= prev && (i !== 0 || n > 0 && paid.skill!.mult < 2), 'fading skill');
  prev = n;
  beta.bank(); v4.bank();
  strict.deepEqual(beta.stats, v4.stats);
}
strict.equal(prev, 0);
beta.reset();
for (const edit of [{ landing: 'bail' }, { landing: 'sketchy' }, { flips: 0 }, { ground: true }, { grinds: [{ name: 'box', time: 2 }] }]) {
  beta.addTrick({ ...t, ...edit } as TrickResult, null, long);
  strict.equal(beta.skillTotal, 0);
}
console.log('PASS clock, clearance, duration, contact, camera, decay and 40 v4 banks');
