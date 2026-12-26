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
function ride(z = 67.8, speed = 16, hold = 25, push = 18, x = 0, dynamic = 1, look = false, rate = 60) {
  const cam = new THREE.PerspectiveCamera(58, 844 / 390, 0.03, 900);
  const control = cam.clone(), chase = new ChaseCamera(cam, ground), plain = new ChaseCamera(control, ground);
  chase.clearance = plain.clearance = visible;
  chase.dynamic = plain.dynamic = dynamic;
  chase.kickers = plain.kickers = slope.kickers;
  r.spawn(slope.slopeToWorld(x, 0.845, z), 0); r.resetTrick();
  r.rigidBody!.setLinvel(new THREE.Vector3(0, 0, speed).applyQuaternion(slope.frame.quaternion), true);
  let clear = false, grade = '', peak = 0, low = 0, late = 0, frames = 0, near = Infinity, view = 0, off = 0, minGlove = Infinity, touch = 0, drag = 0;
  r.onPop = () => chase.lip.pop(r, slope.kickers);
  r.onTrick = t => { if (!grade) { grade = t.landing; clear = chase.lip.cleared; } };
  r.onKnuckleTouch = () => touch++;
  const head = new THREE.Vector3(), glove = head.clone(), clip = head.clone();
  for (let i = 0; i < 155; i++) {
    const start = hold + 2;
    const input = { ...zero, jump: i >= 2 && i < start, tuck: i >= start && i < start + push ? 1 : 0 };
    r.prePhysics(input as never, DT); stepTrailPhysics(world, r, false); r.postPhysics();
    chase.lip.step(r, DT);
    r.update(DT, 1);
    r.object.updateMatrixWorld(true);
    r.model.headWorld(head);
    if (r.handDrag > 0.12 && r.snowContact) {
      drag++;
      r.model.handWorld(0, glove);
      const y = ground(glove);
      if (y !== null) minGlove = Math.min(minGlove, Math.abs(glove.y - y - slope.powder.at(glove.clone().setY(y))));
    }
    if (head.y > k.lip.y) near = Math.min(near, Math.hypot(head.z - k.lip.z, head.y - k.lip.y) - 0.12);
    if (look && i === 50) { chase.look(0.32, 0.1); plain.look(0.32, 0.1); }
    if (i % (60 / rate)) continue;
    // The stock camera samples a real-time sway. Give both lenses the same instant.
    const now = performance.now;
    performance.now = () => i * 1000 / 60;
    chase.update(1 / rate, r); plain.update(1 / rate, r);
    performance.now = now;
    cam.updateMatrixWorld();
    const d = cam.position.distanceTo(control.position);
    peak = Math.max(peak, d);
    low = Math.max(low, control.position.y - cam.position.y);
    if (d > 0.1) {
      frames++;
      clip.copy(head).project(cam);
      view = Math.max(view, Math.abs(clip.x), Math.abs(clip.y));
      if (cam.position.y < (ground(cam.position) ?? -Infinity) + 0.44) off++;
    }
    if (i > 110) late = Math.max(late, d);
  }
  return { clear, grade, peak, low, late, frames, near, view, off, minGlove, touch, drag };
}
for (const hz of [60, 30]) {
  const a = ride(67.8, 16, 25, 18, 0, 1, false, hz);
  console.log(hz, a);
  assert(a.clear && a.grade === 'clean' && a.near > 0 && a.near < 0.35, 'missed the real flip');
  assert(a.peak > 2 && a.low > 0.3 && a.late < 0.08 && !a.off && a.view < 0.9 && a.frames / hz < 0.65, 'camera safety');
}
for (const [name, result] of [
  ['Steady', ride(67.8, 16, 25, 18, 0, 0)],
  ['look', ride(67.8, 16, 25, 18, 0, 1, true)],
  ['straight', ride(67.8, 16, 25, 0)],
  ['wide', ride(67.8, 16, 25, 18, 7)],
  ['slow', ride(72, 8)],
  ['late', ride(78, 16)],
  ['high', ride(67.8, 16, 42)],
] as const) {
  console.log(name, result.peak, result.grade);
  assert(!result.peak, name);
}

// Geometry-only contact test. Move the unmodified model vertically over
// the real course, never apply inputs to a live rider or award a trick.
const glove = new THREE.Vector3(), point = glove.clone();
r.model.root.updateWorldMatrix(true, false);
r.model.handWorld(0, glove);
r.object.position.x -= glove.x;
r.object.position.z += k.lip.z - 0.5 - glove.z;
r.model.root.updateWorldMatrix(true, false);
r.model.handWorld(0, glove);
const floor = ground(glove)!;
for (const h of [0.16, 0.06, 0.03, 0, -0.2]) {
  r.object.position.y += floor + h - glove.y;
  const hit = r.gloveSnow(0, point);
  r.model.handWorld(0, glove);
  console.log('glove above real ramp', h, hit);
  assert(hit === (Math.abs(h) <= 0.055), 'glove contact range');
  if (hit) assert(Math.abs(point.y - floor) < 0.005, 'spray origin');
}
