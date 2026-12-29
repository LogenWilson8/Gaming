/**
 * SEND IT power-up race lab (private test, VITE_RACE): the real Riders and Race on the real
 * Mountain Run in Node. Checks each power-up, then whole races.
 *
 *   npm run race:lab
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
let seed = 7;
Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const { Rider } = await import('../src/rider/rider');
const { TestSlope } = await import('../src/world/testSlope');
const { Race, RACE } = await import('../src/game/race');
type RideInput = { steer: number; tuck: number; brake: number; jump: boolean; grab: boolean };

await RAPIER.init();
const DT = 1 / 60;
let failures = 0;
function check(ok: boolean, what: string) {
  if (!ok) failures++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${what}`);
}

const scene = new THREE.Scene(), world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
world.timestep = DT;
const slope = new TestSlope(scene, world, RAPIER);
const me = new Rider(scene, world, RAPIER);
me.rails = slope.rails; me.pipes = slope.pipes; me.kickers = slope.kickers; me.solids = slope.solids; me.looseFalls = true;
const said: string[] = [];
const spray = { emit() {} } as never;
const race = new Race(scene, world, RAPIER, slope, me, spray, false, { say: (t) => said.push(t), sound() {}, shake() {} });
const start = slope.slopeToWorld(0, 1, 4), zero: RideInput = { steer: 0, tuck: 1, brake: 0, jump: false, grab: false };
type Racer = (typeof race.racers)[number];

function step(input = zero) {
  race.before(DT, true);
  me.prePhysics(input, DT);
  world.step();
  me.postPhysics();
  race.after(DT);
  me.update(DT, 1);
  race.draw(DT, 1);
}
function reset() {
  me.spawn(start, 0);
  race.reset();
  said.length = 0;
}
/** Everyone out of the way but `who`, the player riding at (x, z) and the rest left behind. */
function stage(x: number, z: number, speed: number) {
  reset();
  while (!race.racing) step();
  for (const r of race.racers) place(r, r === race.me ? x : 30, r === race.me ? z : 12, r === race.me ? speed : 0);
}
function place(r: Racer, x: number, z: number, speed: number) {
  slope.powder.sample(slope.slopeToWorld(x, 0, z), 30);
  r.rider.spawn(slope.slopeToWorld(x, slope.powder.rise + 0.87, z), 0);
  r.rider.capsule!.setCollisionGroups(0x0002fffd);
  r.rider.rigidBody!.setLinvel(slope.downhill.multiplyScalar(speed), true);
  r.safe = 0;
  r.think = 99;
  r.wander = 0;
  r.hop = 99;
}
const run = (seconds: number, input = zero, until = () => false) => { for (let i = 0; i < seconds * 60 && !until(); i++) step(input); };

console.log('Start');
reset();
run(1);
check(race.racers.every((r) => r.rider.speed < 0.5) && race.racers.every((r) => Math.abs(r.z - race.me.z) < 0.6), 'nobody moves during the countdown');
run(4);
check(race.racers.every((r) => r.rider.speed > 1), 'everyone drops in after it');

console.log('Riders and the hill');
stage(-11, 60, 14);
place(race.racers[1], -11, 60.2, 14);
run(0.6);
check(race.racers.slice(0, 2).every((r) => r.rider.grounded && r.rider.state === 'ride'), 'two riders in one place both stay on the snow');
check(Math.abs(race.racers[0].x - race.racers[1].x) > 0.3, 'and are nudged apart');

console.log('Earning');
reset();
run(3);
race.earn(race.me, RACE.tiers[0] - 1, false);
check(race.me.power === null, 'a tiny trick earns nothing');
race.earn(race.me, RACE.tiers[0], false);
check(race.me.power === 'ice' || race.me.power === 'rocket', 'a small clean trick earns a small power-up');
race.me.place = 3;
race.earn(race.me, RACE.tiers[2], false);
check(race.me.power === 'avalanche', 'a big one trades it for the avalanche');
race.earn(race.me, RACE.tiers[1], false);
check(race.me.power === 'avalanche', 'a lesser one never replaces it');

console.log('Snowball');
stage(-11, 60, 15);
place(race.racers[3], -12, 78, 13);
race.me.power = 'snowball';
run(0.1);
check(race.use() && me.rolling, 'rolls up on the snow');
let most = 1, top = 0;
run(8, zero, () => { most = Math.max(most, me.ballSize); top = Math.max(top, me.speed); return !me.rolling; });
check(most > 1.4 && top > 22, `grows and drives itself (${most.toFixed(2)} times the size, ${(top * 3.6).toFixed(0)} km/h)`);
check(said.some((s) => s.startsWith('You flattened')), 'flattens the rider in front');
check(me.state === 'air', 'and the rider bursts out on the board');
run(4, zero, () => me.state === 'ride');
check(me.state === 'ride' && me.speed > 12, `then rides on at speed (${(me.speed * 3.6).toFixed(0)} km/h)`);
stage(-11, 60, 15);
race.me.power = 'snowball';
run(0.1);
race.use();
run(1.6);
run(0.1, { ...zero, jump: true });
check(!me.rolling && me.state === 'air', 'JUMP bursts out early');

console.log('Rocket');
stage(-11, 60, 14);
race.me.power = 'rocket';
run(0.1);
race.use();
top = 0;
run(2.2, zero, () => { top = Math.max(top, me.speed); return false; });
check(top > 27 && top < RACE.rocketTop + 1.5, `up to ${(top * 3.6).toFixed(0)} km/h`);

console.log('Ice');
stage(-11, 80, 14);
place(race.racers[1], -11, 72, 16);
race.racers[1].wander = 0;
race.me.power = 'ice';
run(0.1);
check(race.use() && me.state === 'ride', 'is dropped behind, and the one who dropped it rides on');
stage(-11, 60, 16);
race.ice.drop(slope.slopeToWorld(-11, (slope.powder.sample(slope.slopeToWorld(-11, 0, 80), 30), slope.powder.rise), 80), new THREE.Vector3(), race.racers[2]);
run(2, zero, () => me.state === 'bail');
check(me.state === 'bail' && said.some((s) => s.includes('ice got you')), 'takes down whoever rides over it');
run(8, zero, () => me.state === 'ride');
check(me.state === 'ride' && race.me.safe > 0, 'who gets up, safe for a moment');

console.log('Avalanche');
stage(-11, 60, 15);
place(race.racers[3], -14, 80, 14);
place(race.racers[2], 24, 85, 14);
race.me.power = 'avalanche';
run(0.1);
race.use();
let threatened = false;
run(5, zero, () => { threatened ||= race.threat.gap > 0; return said.some((s) => s.startsWith('You buried')); });
check(said.some((s) => s.startsWith('You buried')), 'buries the rider ahead');
check(race.racers[2].rider.state !== 'bail', 'not the one well to the side');
check(me.state !== 'bail' && !threatened, 'and never its owner');

console.log('Whole races');
const line = [0, 0, 262, 0, 292, 25, 388, 25, 440, 0, 520, 0, 536, 7, 590, 5];
let falls = 0, used = 0, longest = 0;
const winners = new Set<string>();
let stuck = 0, wild = 0;
for (let n = 0; n < 4; n++) {
  reset();
  let t = 0, held: (string | null)[] = race.racers.map(() => null);
  const down = race.racers.map(() => false);
  while (t < 100 && race.racers.some((r) => !r.done)) {
    const m = race.me, look = Math.max(9, me.speed * 0.95), z = m.z + look;
    let to = line[line.length - 1];
    for (let i = 2; i < line.length; i += 2) if (z < line[i]) { to = THREE.MathUtils.lerp(line[i - 1], line[i + 1], (z - line[i - 2]) / (line[i] - line[i - 2])); break; }
    const steer = THREE.MathUtils.clamp((Math.atan2(m.vx, Math.max(1, m.vz)) - Math.atan2(to - m.x, look)) * 3.4, -1, 1);
    step({ ...zero, steer: me.state === 'air' ? 0 : steer });
    if (m.power) race.use();
    race.racers.forEach((r, i) => {
      if (r.rider.state === 'bail' && !down[i] && !r.rider.rolling) falls++;
      down[i] = r.rider.state === 'bail';
      if (held[i] && !r.power) used++;
      held[i] = r.power;
      if (!Number.isFinite(r.x + r.z) || r.rider.speed > 45) wild++;
    });
    t += DT;
  }
  longest = Math.max(longest, t);
  stuck += race.racers.filter((r) => !r.done).length;
  winners.add(race.standings()[0]);
}
check(stuck === 0, `everyone finishes, the slowest race in ${longest.toFixed(0)} s`);
check(wild === 0, 'nobody is thrown off the hill or past 160 km/h');
check(used >= 8, `power-ups get used (${used} in 4 races, ${falls} falls)`);
console.log(`  winners: ${[...winners].join(', ')}`);

console.log(failures ? `\n${failures} FAILED` : '\nAll race checks pass');
process.exit(failures ? 1 : 0);
