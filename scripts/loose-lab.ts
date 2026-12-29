/**
 * SEND IT steered falls lab (private test, VITE_LOOSE): crashes the real Rider in
 * Node, then steers, curls into the snowball, lets go and rolls over a kicker.
 *
 *   npm run loose:lab
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

// Canvas stub: the snow textures read back pixel data, so give createImageData a real buffer.
const ctx = new Proxy({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }) } as Record<string, unknown>, {
  get: (t, k) => (k in t ? t[k as string] : () => ({ addColorStop() {} })),
  set: () => true,
});
(globalThis as Record<string, unknown>).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
(globalThis as Record<string, unknown>).matchMedia = () => ({ matches: false });
Math.random = () => 0.3;

const { Rider } = await import('../src/rider/rider');
const { LOOSE: L } = await import('../src/rider/looseFall');
type RideInput = { steer: number; tuck: number; brake: number; jump: boolean; grab: boolean; curl?: boolean };

await RAPIER.init();
const DT = 1 / 60, G = 9.81;
const zero: RideInput = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false };
let failures = 0;
function check(ok: boolean, what: string) {
  if (!ok) failures++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${what}`);
}

type Height = (x: number, z: number) => number;
const plane = (d: number): Height => (_x, z) => -z * Math.tan((d * Math.PI) / 180);

function newWorld() {
  const world = new RAPIER.World({ x: 0, y: -G, z: 0 });
  world.timestep = DT;
  return world;
}
/** Snow with the run's own cell size and mesh flags. */
function snow(world: RAPIER.World, h: Height, z0 = -40, z1 = 200, w = 120, cell = 1.9) {
  const nx = Math.round(w / cell), nz = Math.round((z1 - z0) / cell);
  const v: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = -w / 2 + (i * w) / nx, z = z0 + (j * (z1 - z0)) / nz;
    v.push(x, h(x, z), z);
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  world.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(v), new Uint32Array(idx), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(0.05));
}


/** One fall on a slope, handed to `drive`. `lip` puts a kicker ramp with its lip that far down the hill. */
function fall(o: { deg?: number; v?: number; kind?: string; loose?: boolean; lip?: number; secs?: number }, drive: (t: number) => Partial<RideInput>) {
  const deg = o.deg ?? 14, v = o.v ?? 13, hill = plane(deg), lip = o.lip ?? 1e9;
  const h: Height = (x, z) => hill(x, z) + (z > lip - 8 && z <= lip && Math.abs(x) < 5 ? ((z - lip + 8) / 8) ** 1.6 * 2.2 : 0);
  const world = newWorld();
  snow(world, h, -40, 420, 200, 1);
  const r = new Rider(new THREE.Scene(), world, RAPIER);
  r.sampleDepth = () => 0.05;
  r.looseFalls = o.loose ?? true;
  if (o.lip) r.kickers = [{ start: new THREE.Vector3(0, h(0, lip - 8), lip - 8), lip: new THREE.Vector3(0, h(0, lip), lip), halfWidth: 4 }] as never;
  r.spawn(new THREE.Vector3(0, 0.9, 0), 0);
  const a = (deg * Math.PI) / 180;
  const tick = (i: Partial<RideInput>) => { r.prePhysics({ ...zero, ...i }, DT); world.step(); r.postPhysics(); r.update(DT, 1); };
  for (let i = 0; i < 20; i++) { r.prePhysics(zero, DT); r.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true); world.step(); r.postPhysics(); }
  r.rigidBody!.setLinvel({ x: 0, y: -Math.sin(a) * v, z: Math.cos(a) * v }, true);
  for (let i = 0; i < 15; i++) tick({});
  (r as unknown as { enterBail(i: number, k: string, rec: string): void }).enterBail(4, 'roll', o.kind ?? 'tumble');
  let t = 0, gain = 0, jump = 0, ball = 0, size = 1, last = r.velocity.length(), p0 = r.physicsPosition.clone(), turned = 0;
  const pq = r.model.root.quaternion.clone();
  for (; t < (o.secs ?? 14) && r.state === 'bail'; t += DT) {
    tick(drive(t));
    const v1 = r.velocity.length();
    if (t > 0.1 && r.state === 'bail') gain = Math.max(gain, v1 - last);
    last = v1;
    jump = Math.max(jump, r.physicsPosition.distanceTo(p0) / DT / Math.max(1, v1));
    p0 = r.physicsPosition.clone();
    if (r.snowballActive) ball += DT;
    turned = Math.max(turned, pq.angleTo(r.model.root.quaternion));
    pq.copy(r.model.root.quaternion);
    size = r.ballSize;
  }
  const p = r.physicsPosition, out = { down: t, state: r.state as string, x: p.x, z: p.z, speed: last, gain, jump, ball, size, turned, up: r.velocity.y };
  world.free();
  return out;
}
const none = () => ({});
const f = (n: number) => n.toFixed(2);

console.log('\n# 1. Steering a fall');
for (const kind of ['tumble', 'belly', 'back']) {
  const live = fall({ kind, loose: false }, () => ({ steer: 1 })), mine = fall({ kind }, () => ({ steer: 1 })), free = fall({ kind }, none);
  console.log(`${kind}: full stick moves ${f(Math.abs(mine.x))} m across (public game ${f(Math.abs(live.x))}), up after ${f(free.down)} s`);
  check(Math.abs(mine.x) > 2 * Math.abs(live.x) && Math.sign(mine.x) === Math.sign(live.x), 'at least twice the public game, the same way round');
  check(Math.abs(free.x) < 1.5 && free.state === 'ride' && free.down < 2.1, 'hands off it still ends by itself');
}
console.log('\n# 2. Curling up');
for (const kind of ['tumble', 'belly', 'back']) {
  const hold = fall({ kind }, (t) => ({ curl: t < 5 })), late = fall({ kind }, (t) => ({ curl: t > 1 && t < 4 }));
  console.log(`${kind}: held 5 s, up ${f(hold.down - 5)} s after letting go, ${f(hold.z)} m down, ${f(hold.speed)} m/s, ball x${f(hold.size)}`);
  check(hold.ball > 4 && hold.state === 'ride' && hold.down - 5 > 0.5 && hold.down - 5 < 1.3, 'rolls while held and gets up soon after');
  check(hold.size > 1.4 && hold.size <= 1 + L.most, 'the ball grows, up to its limit');
  check(late.ball > 2.5 && late.state === 'ride', 'can still curl up a second into the fall');
  check(hold.gain <= G * Math.sin(14 * Math.PI / 180) * DT + 2e-3 && hold.jump < 1.1, `never quicker than gravity, no jumps in position (${f(hold.gain / DT)} m/s2)`);
}
const grab = fall({}, (t) => ({ curl: t < 0.1 })), tap = fall({}, (t) => ({ curl: t < 5, jump: t > 3 && t < 3.05 }));
check(grab.ball === 0 && grab.state === 'ride', 'letting go of a grab as you crash does not curl up');
check(tap.down < 5, 'JUMP opens the ball too');
const stop = fall({ deg: 0, v: 8, secs: 40 }, () => ({ curl: true }));
check(stop.state === 'ride', `held on flat snow it opens by itself when it runs out of speed (${f(stop.down)} s)`);
console.log('\n# 3. Off a jump');
for (const [name, o, d] of [
  ['tumble, hands off', { lip: 14 }, none], ['belly slide', { lip: 14, kind: 'belly' }, none], ['snowball held', { lip: 60 }, () => ({ curl: true })], ['snowball let go early', { lip: 60 }, (t: number) => ({ curl: t < 3.5 })],
] as [string, Parameters<typeof fall>[0], (t: number) => Partial<RideInput>][]) {
  const j = fall(o, d);
  console.log(`${name}: ${j.state} at ${f(j.z)} m after ${f(j.down)} s, ${f(j.speed)} m/s, rising ${f(j.up)} m/s`);
  check(j.state === 'air' && Math.abs(j.z - o.lip!) < 2.5 && j.up > 0, 'thrown up off the lip, riding again');
}
console.log('\n# 4. Off, holding does nothing');
{
  const a = fall({ loose: false }, none), b = fall({ loose: false }, () => ({ curl: true }));
  check(a.x === b.x && a.z === b.z && a.down === b.down && b.ball === a.ball && b.size === 1, 'the public game never reads it');
}
console.log(failures ? `\n${failures} FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
