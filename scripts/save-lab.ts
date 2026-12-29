/**
 * SEND IT Save lab (private test, VITE_SAVE): crashes the real Rider in Node
 * and presses JUMP early, on the beat, late and never. Also checks what the
 * score keeps, and that with the Save off a fall is the public game's.
 *
 *   npm run save:lab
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
const { Scoring } = await import('../src/game/scoring');
const { SAVE, FallSave, saveShare } = await import('../src/rider/fallSave');
type RideInput = { steer: number; tuck: number; brake: number; jump: boolean; grab: boolean };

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

type Fall = { deg: number; v: number; kind?: string; depth?: number; seed?: number; drop?: number };
/** One fall on a plain slope. `press(wait)` decides on JUMP from what the player sees: the time left on the ring. */
function fall(o: Fall, on: boolean, press: (wait: number, t: number) => boolean) {
  const world = newWorld(), hill = plane(o.deg), h: Height = (x, z) => hill(x, z) - (z > 12 ? o.drop ?? 0 : 0);
  snow(world, h, -40, 300);
  const r = new Rider(new THREE.Scene(), world, RAPIER);
  r.sampleDepth = () => o.depth ?? 0.05;
  r.fall.on = on;
  r.spawn(new THREE.Vector3(0, 0.9, 0), 0);
  (r as unknown as { falls: number }).falls = o.seed ?? 0;
  const tick = (jump: boolean) => { r.prePhysics({ ...zero, jump }, DT); world.step(); r.postPhysics(); r.update(DT, 1); };
  const a = (o.deg * Math.PI) / 180;
  for (let i = 0; i < 20; i++) { r.prePhysics(zero, DT); r.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true); world.step(); r.postPhysics(); }
  r.rigidBody!.setLinvel({ x: 0, y: -Math.sin(a) * o.v, z: Math.cos(a) * o.v }, true);
  for (let i = 0; i < 15; i++) tick(false);
  const presses: number[] = [];
  let saved: { grade: number; how: string } | null = null, rings = 0, was = false, stall = 0, last = Infinity;
  r.onSavePress = (g) => presses.push(g);
  r.onSaved = (grade, how) => { saved = { grade, how }; };
  const inner = r as unknown as { enterBail(impact: number, kind: string, recovery?: string): void; recovery: string };
  inner.enterBail(4, 'roll', o.kind ?? 'tumble');
  const path: number[] = [];
  let t = 0, down = 0, exit = 0, ball = false;
  for (; t < 5; t += DT) {
    const wait = r.fall.phase === 'open' ? r.fall.wait : Infinity;
    if (wait !== Infinity && !was) rings++;
    if (wait !== Infinity && was && wait >= last - 1e-6) stall++;
    was = wait !== Infinity; last = wait;
    tick(press(wait, t));
    if (r.state === 'bail' && r.snowballActive) ball = true;
    const p = r.physicsPosition;
    path.push(p.x, p.y, p.z, r.yaw);
    if (r.state !== 'bail' && !down) { down = t; exit = r.velocity.length(); }
  }
  world.free();
  return { saved: saved as { grade: number; how: string } | null, presses, rings, stall, down, exit, path, ball };
}
const never = () => false;
/** Press once, `off` seconds from the beat (minus = early). */
const at = (off: number) => { let done = false; return (w: number) => { if (!done && w <= -off + 1e-6) return (done = true); return false; }; };

console.log('\n# 1. Pressing on the ring');
for (const o of [{ deg: 12, v: 12 }, { deg: 20, v: 16, kind: 'belly' }, { deg: 20, v: 16, kind: 'back' }, { deg: 28, v: 20, depth: 0.5 }] as Fall[]) {
  const none = fall(o, true, never), hit = fall(o, true, at(0));
  const name = `${o.deg} deg at ${o.v} m/s, ${hit.ball ? 'snowball' : o.kind ?? 'tumble'}`;
  console.log(`${name}: up after ${hit.down.toFixed(2)} s at ${hit.exit.toFixed(1)} m/s on the beat, ${none.down.toFixed(2)} s at ${none.exit.toFixed(1)} m/s with no press; ring stood still ${none.stall} steps`);
  check(hit.saved?.grade === 3 && hit.presses.join() === '3', 'on the beat is a perfect save');
  check(hit.down < none.down - 0.1, 'and gets Hunter up sooner');
  check(none.saved?.grade === 0, 'no press loses it');
  check([-0.11, 0.09].every((x) => fall(o, true, at(x)).saved?.grade === 2), 'about 0.1 s out is a good save');
  check([-0.2, 0.2].every((x) => fall(o, true, at(x)).saved?.grade === 1), '0.2 s out is a scrappy save');
  check(fall(o, true, at(-0.35)).saved?.grade === 0, '0.35 s early misses');
  check(fall(o, true, () => true).saved?.grade === 0, 'holding JUMP all the way is not a save');
  check(none.stall === 0, 'the ring never stops or jumps back');
}
{
  // A ledge cuts the slide short: the chance comes back once Hunter is on snow again.
  const o = { deg: 14, v: 13, drop: 4 };
  const none = fall(o, true, never), hit = fall(o, true, at(0));
  console.log(`off a ledge: up after ${hit.down.toFixed(2)} s on the beat, ${none.down.toFixed(2)} s with no press, ${none.rings} ring(s)`);
  check(hit.saved?.grade! >= 2 && none.saved?.grade === 0 && none.rings > 0, 'a fall cut short by a ledge still gives a fair chance');
}
console.log('\n# 2. Mashing and exploits');
{
  let ok = 0, n = 0;
  for (const every of [4, 6, 8, 10, 12, 15, 20]) for (const deg of [12, 20]) {
    let i = 0;
    n++;
    if (fall({ deg, v: 14 }, true, () => i++ % every < every / 2).saved!.grade) ok++;
  }
  check(ok <= n * 0.25, `mashing JUMP saves ${ok} of ${n}`);
}
console.log('\n# 3. Off, falls are the public game\'s');
for (const jump of [false, true]) {
  const a = fall({ deg: 20, v: 16, depth: 0.24 }, false, () => jump);
  check(a.saved === null && a.presses.length === 0 && a.rings === 0, `no ring and no result, JUMP ${jump ? 'held' : 'up'}`);
}
console.log('\n# 4. What the score keeps');
const trick = (name: string, spinDeg: number, landing: string) => ({ name, spinDeg, flips: 0, grabs: [], grinds: [], airTime: 1.4, landing, perfect: false }) as never;
{
  const run = (saves: boolean, share: number) => {
    const s = new Scoring();
    let lost = 0;
    s.saves = saves;
    s.onLose = (p: number) => { lost += p; };
    s.addTrick(trick('360', 360, 'clean'));
    s.addTrick(trick('540', 540, 'clean'));
    const c = s.readCombo()!, before = Math.round(c.points * c.multiplier);
    s.addTrick(trick('180', 180, 'bail'));
    const hung = s.hanging, back = s.settle(share);
    s.bank();
    return { before, hung, back, lost, total: s.total, saved: s.saved };
  };
  const off = run(false, 0), miss = run(true, 0), hit = run(true, SAVE.keep[3]);
  console.log(JSON.stringify({ off, miss, hit }));
  check(off.total === 0 && off.hung === 0 && off.lost === off.before, 'off: a crash loses the combo at once');
  check(miss.total === 0 && miss.hung === miss.before && miss.lost === miss.before && miss.saved === 0, 'missed: the hung combo is lost');
  check(hit.lost === 0 && hit.total === hit.back && hit.back <= hit.before * 0.75 && hit.back > hit.before * 0.7, 'perfect: three quarters of it goes on');
  const s = new Scoring();
  s.saves = true;
  let lost = 0;
  s.onLose = (p: number) => { lost = p; };
  s.addTrick(trick('360', 360, 'clean'));
  s.addTrick(trick('180', 180, 'bail'));
  const worth = s.hanging;
  s.addTrick(trick('180', 180, 'bail'));
  check(lost === worth && s.hanging === 0 && s.settle(0.75) === 0, 'falling again before riding away loses it');
  check(s.settle(0.75) === 0 && s.saved === 0, 'nothing at stake pays nothing');
  check(saveShare(3, 'feet', 1) < saveShare(3, 'feet', 0) && saveShare(3, 'ball', 0) < saveShare(3, 'feet', 0) && Math.max(...SAVE.keep, ...SAVE.ballKeep) < 1, 'repeats and the snowball pay less, never more than a clean landing');
}
console.log('\n# 5. The snowball is a second chance');
{
  const f = new FallSave();
  f.on = true;
  f.start(); f.step(0.5, false); f.step(0.48, true);
  const early = f.phase;
  f.packed();
  f.step(0.02, true); // still held
  const held = f.phase;
  f.step(0.02, false); f.step(0, true);
  check(early === 'missed' && held === 'open' && f.phase === 'hit' && f.how === 'ball' && f.grade === 3, 'a miss in the tumble can still be won back out of the ball');
}
console.log(failures ? `\n${failures} FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
