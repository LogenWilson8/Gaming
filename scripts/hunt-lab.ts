/**
 * SEND IT snowball hunt lab (private test, VITE_HUNT): the real Riders and Hunt on the real
 * Mountain Run in Node. Checks each rule, then whole runs with players who do more or less.
 *
 *   npm run hunt:lab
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
const { Works } = await import('../src/fx/huntProps');
const { Hunt, HUNT } = await import('../src/game/hunt');
type Role = import('../src/game/hunt').Role;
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
const heard = (what: RegExp) => said.some((s) => what.test(s));
const spray = { emit() {} } as never;
const hunt = new Hunt(scene, world, RAPIER, slope, me, spray, false, { say: (t) => said.push(t), sound() {}, shake() {} });
me.onTrick = (t) => hunt.trick(hunt.me, t);
const zero: RideInput = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false };
const ball = hunt.ball, eye = new THREE.Vector3();
type Runner = (typeof hunt.out)[number];

function step(input: RideInput = zero) {
  hunt.before(DT, true, input);
  me.prePhysics(input, DT);
  world.step();
  me.postPhysics();
  hunt.after(DT);
  me.update(DT, 1);
  hunt.draw(DT, 1, eye);
}
function reset(role: Role) {
  hunt.role = role;
  me.spawn(slope.slopeToWorld(0, 1, 4), 0);
  hunt.reset();
  said.length = 0;
}
const run = (seconds: number, input: RideInput = zero, until = () => false) => { for (let i = 0; i < seconds * 60 && !until(); i++) step(input); };
const down = slope.downhill;
/** The ball rolling at (x, z), and the computer riders parked out of the way. The run never ends while testing. */
const rules = hunt as unknown as { finish?: () => void };
rules.finish = () => {};
function stage(role: Role, x: number, z: number, speed = 16) {
  reset(role);
  run(3);
  for (const r of hunt.out) if (r !== hunt.me) { put(r, 32, 14, 0); r.done = true; }
  slope.powder.sample(slope.slopeToWorld(x, 0, z), 30);
  ball.place(slope.slopeToWorld(x, slope.powder.rise + HUNT.size, z));
  ball.vel.copy(down).multiplyScalar(speed);
}
function put(r: Runner, x: number, z: number, speed: number) {
  slope.powder.sample(slope.slopeToWorld(x, 0, z), 30);
  if (r.stuck) r.rider.carry(false);
  r.stuck = r.done = false;
  r.weapon = null;
  r.rider.spawn(slope.slopeToWorld(x, slope.powder.rise + 0.87, z), 0);
  r.rider.capsule!.setCollisionGroups(0x0002fffd);
  r.rider.rigidBody!.setLinvel(down.clone().multiplyScalar(speed), true);
  r.safe = 0;
}
const named = (name: string) => hunt.out.find((r) => r.name === name)!;

console.log('Start');
reset('ball');
run(1);
check(ball.speed < 0.1 && hunt.out.every((r) => r.rider.speed < 0.5) && me.carried, 'everyone waits, the player inside the ball');
run(4);
check(ball.speed > 5 && hunt.out.every((r) => r.rider.speed > 1), 'then everyone goes');

console.log('The ball');
stage('ball', -11, 60);
let low = 9, high = 0;
run(6, { ...zero }, () => { slope.powder.sample(ball.pos, 30); if (ball.grounded) { low = Math.min(low, -slope.powder.rise); high = Math.max(high, -slope.powder.rise); } return false; });
check(low > 0.7 && high < 4 && ball.speed > 15, `rolls on the snow at ${(ball.speed * 3.6).toFixed(0)} km/h`);
stage('ball', -11, 60);
run(1.2, { ...zero, steer: 1 });
const right = ball.x;
stage('ball', -11, 60);
run(1.2, { ...zero, steer: -1 });
check(right < -13 && ball.x > -9, `steers both ways (${(-right - 11).toFixed(1)} m right, ${(ball.x + 11).toFixed(1)} m left in 1.2 s)`);
stage('ball', -30, 60);
run(8);
const deep = ball.size;
stage('ball', 0, 60);
run(3);
check(deep > HUNT.size + 0.15, `grows in deep snow (${HUNT.size} to ${deep.toFixed(2)} m)`);
stage('ball', -11, 60);
run(0.5);
run(0.05, { ...zero, jump: true });
run(0.3);
check(!ball.grounded, 'hops');

console.log('Sticking and grabbing');
stage('ball', -11, 60);
const mack = named('Mack'), kai = named('Kai');
put(mack, -11, 68, 4);
run(2, zero, () => mack.stuck);
check(mack.stuck && mack.rider.carried && hunt.caught === 1, 'a rider it hits sticks');
run(1);
check(mack.rider.position.distanceTo(ball.pos) < 0.01 && ball.size > HUNT.size + 0.2, 'rides along, and the ball is bigger');
put(kai, ball.x + ball.r + 1.2, ball.z + 0.5, ball.speed);
run(1.5, zero, () => kai.stuck);
check(heard(/Mack grabbed Kai/) && kai.stuck, 'their arms pull in a rider who passes too close');

console.log('Cracking it');
function armed(weapon: 'rocket' | 'tnt' | 'glove', charged: boolean, x: number, z: number) {
  stage('ball', -11, 60, 18);
  put(kai, x, z, 15);
  run(0.1);
  kai.weapon = weapon;
  kai.charged = charged;
  (hunt as unknown as { fire(r: Runner): boolean }).fire(kai);
}
for (const w of ['rocket', 'tnt', 'glove'] as const) {
  armed(w, false, -11, w === 'rocket' ? 90 : 82);
  const quick = ball.speed;
  let slowest = 99;
  run(2.5, zero, () => { if (hunt.cracks) slowest = Math.min(slowest, ball.speed); return hunt.cracks > 0 && slowest < quick * 0.7; });
  check(hunt.cracks === 1 && slowest < quick, `the ${w} cracks it once and holds it up`);
}
armed('rocket', true, -11, 90);
put(mack, 20, 14, 0);
(hunt as unknown as { stick(r: Runner): void }).stick(mack);
run(2.5, zero, () => hunt.cracks > 0);
check(hunt.cracks === 2 && !mack.stuck, 'after a clean trick it counts double and shakes a friend loose');
armed('tnt', false, -11, 80);
let jumped = false;
for (let i = 0; i < 150; i++) { const near = !jumped && 78 - ball.z < 9; if (near) jumped = true; step({ ...zero, jump: near }); }
check(hunt.cracks === 0, 'the ball can hop over a trap');
hunt.trick(kai, { name: 'Frontside 360', landing: 'clean', airTime: 1, spinDeg: 360, flips: 0, grabs: [], grinds: [], perfect: false, impact: 2 } as never);
check(kai.charged, 'a clean trick charges the next hit');
stage('ball', -10, 40, 12);
put(kai, -10, 48, 12);
run(1.5, zero, () => !!kai.weapon);
check(kai.weapon === 'rocket', 'riding through a weapon picks it up');

console.log('Throwing');
stage('ball', -11, 60, 16);
put(kai, -9, 82, 15);
run(0.2);
check(hunt.use(), 'throws');
run(2, zero, () => heard(/^Knocked/));
check(heard(/^Knocked/), 'knocks a rider down, for some of its snow');

console.log('The avalanche');
function shatter(role: Role) {
  stage(role, -11, 60, 16);
  for (const r of hunt.out) put(r, r === hunt.me ? -4 : (hunt.out.indexOf(r) - 2) * 6, 95, 15);
  run(0.1);
  (hunt as unknown as { stick(r: Runner): void }).stick(mack);
  hunt.cracks = HUNT.hits - 1;
  (hunt as unknown as { hurt(p: unknown): void }).hurt({ ...hunt.shots.all[0], kind: 'rocket', power: 1, by: kai });
}
shatter('ball');
check(hunt.phase === 'break' && !mack.stuck, 'the last crack bursts it and lets everyone go');
run(HUNT.calm + 0.1);
check(String(hunt.phase) === 'slide' && ball.r > 3 && hunt.out.every((r) => r.z > ball.z + 8), 'the avalanche comes up behind them all');
for (const kind of ['wall', 'gap', 'slab'] as const) {
  shatter('ball');
  run(HUNT.calm + 0.1);
  for (const r of hunt.out) if (r !== kai) r.done = r.stuck = true;
  put(kai, 8, ball.z + 60, 16);
  kai.weapon = 'tnt';
  kai.wander = 8;
  kai.think = 99;
  run(0.1);
  const w = hunt.works.add(kind, 8, kai.z + 16 * Works.warn + 1);
  w.seen = (0.99 + 3 - hunt.out.indexOf(kai) * 0.37) % 1;
  run(1);
  const early = heard(/Kai (hit your|fell|got sl)/);
  run(1.4, zero, () => heard(/Kai (hit your|fell|got sl)/));
  check(!early && heard(/Kai (hit your|fell|got sl)/), `the ${kind} takes a rider down, after a warning`);
}
shatter('ball');
run(HUNT.calm + 0.1);
check(hunt.power === 'wall' && hunt.use() && !hunt.use() && String(hunt.power) === 'gap', 'one power at a time, a different one next');

console.log('The gondola');
shatter('ball');
run(HUNT.calm + 0.1);
hunt.out.forEach((r, i) => put(r, i * 4 - 8, r === kai ? slope.finishZ - 12 : slope.finishZ - 60 + i, 16));
run(3, zero, () => hunt.phase === 'end');
check(hunt.winner === kai && !!hunt.film && kai.rider.carried, 'the first one down gets the only seat');
delete rules.finish;
run(HUNT.film + 1, zero, () => hunt.over);
slope.powder.sample(ball.pos, 30);
check(Math.abs(-slope.powder.rise - ball.r) < 1, 'the monster stands on the snow, not in the air');
check(hunt.over && hunt.out.every((r) => r === kai || r.stuck) && !hunt.won, 'and everyone else is eaten');
rules.finish = () => {};

console.log('Playing a rider');
stage('rider', -11, 60);
put(hunt.me, -11, 66, 3);
run(2, zero, () => hunt.me.stuck);
check(hunt.me.stuck && me.carried && hunt.button === 'grab', 'the computer ball catches the player, who becomes an arm');
const sol = named('Sol');
hunt.me.wait = 0;
put(sol, ball.x + ball.r + 2.6, ball.z + 1, ball.speed);
step();
hunt.use();
step();
check(hunt.me.holds === sol, 'and can grab a friend');
hunt.park();
me.spawn(slope.slopeToWorld(0, 1, 4), 0);
run(1);
check(!me.carried && !hunt.mesh.visible, 'back on the menu Hunter stands there on his own');

delete rules.finish;
// Whole runs. What the player does has to change what happens.
console.log('Whole runs');
type Player = () => RideInput;
const turn = (from: { x: number }, vx: number, vz: number, to: number, look: number) => THREE.MathUtils.clamp((Math.atan2(vx, Math.max(1, vz)) - Math.atan2(to - from.x, look)) * 3, -1, 1);
const next = () => hunt.out.filter((r) => !r.stuck && !r.done && r.z > ball.z - 2).sort((a, b) => a.z + Math.abs(a.x - ball.x) * 1.6 - b.z - Math.abs(b.x - ball.x) * 1.6)[0];
let hopping = 0;
const hunter: Player = () => {
  const t = next();
  if (t && Math.random() < (hunt.phase === 'slide' ? 0.03 : ball.size > 1 && t.z - ball.z > 6 && t.z - ball.z < 30 ? 0.015 : 0)) hunt.use();
  const trap = hunt.shots.all.some((p) => p.life > 0 && p.kind !== 'rocket' && p.z > ball.z && p.z - ball.z < ball.speed * 0.5 && Math.abs(p.x - ball.x) < 4);
  hopping = trap ? hopping + 1 : 0;
  return t ? { ...zero, tuck: 1, jump: hopping > 0 && hopping < 4 || hunt.phase === 'slide' && t.z - ball.z < 12 && Math.random() < 0.05, steer: turn(ball, ball.vel.x, ball.vel.z, t.x + t.vx * 0.4, Math.max(8, t.z - ball.z)) } : { ...zero, brake: 0.6 };
};
const racer: Player = () => {
  const r = hunt.me, gap = r.z - ball.z, z = r.z + 14, slide = hunt.phase !== 'ball';
  if (r.stuck) { if (Math.random() < 0.02) hunt.use(); return zero; }
  let to = r.x, best = 60;
  if (!r.weapon) for (const p of hunt.pickups.all) { const d = p.z - r.z, c = d + Math.abs(p.x - r.x) * 1.5; if (d > 3 && d < 48 && Math.abs(p.x - r.x) < d * 0.6 && c < best) { best = c; to = p.x; } }
  if (z > 262 && z < 396) to = 25 * (Math.sign(r.x) || 1);
  if (!slide && gap > 0 && gap < 14 && Math.abs(r.x - ball.x) < ball.r + 3) to = r.x + (Math.sign(r.x - ball.x) || 1) * 6;
  for (const w of hunt.works.all) if (w.live && w.z > r.z && w.z - r.z < 24 && Math.abs(w.x - r.x) < 7) to = w.x + (Math.sign(r.x - w.x) || 1) * 8;
  if (r.weapon && gap > 8 && (r.weapon === 'rocket' || Math.abs(r.x - ball.x) < 3.5 || slide) && Math.random() < 0.04) hunt.use();
  const pace = slide ? 40 : gap < 0 ? 24 : gap > 40 ? 13 : 17;
  return { ...zero, steer: me.state === 'air' ? 0 : turn(r, r.vx, r.vz, THREE.MathUtils.clamp(to, -31, 31), 14), tuck: me.speed < pace ? 1 : 0, brake: me.speed > pace + 1.5 ? 0.5 : 0, jump: !!r.by && Math.random() < 0.9 };
};
const players: Record<string, [Role, Player]> = { 'snow, hands off': ['ball', () => zero], 'snow, hunts': ['ball', hunter], 'rider, hands off': ['rider', () => zero], 'rider, plays': ['rider', racer] };
const got: Record<string, { ate: number; wins: number }> = {};
const RUNS = Number(process.argv[2] ?? 10);
let longest = 0, open = 0, wild = 0;
for (const [name, [role, play]] of Object.entries(players)) {
  let ate = 0, wins = 0, cracked = 0, at = 0, seats = 0, slide = 0, grabbed = 0, works = 0;
  for (let n = 0; n < RUNS; n++) {
    reset(role);
    let t = 0, burst = 0;
    while (t < 110 && !hunt.over) {
      step(play());
      if (hunt.phase !== 'ball' && !burst) { burst = t; at += ball.z; }
      if (!Number.isFinite(ball.x + ball.z) || (hunt.phase !== 'end' && ball.speed > 45) || hunt.out.some((r) => !Number.isFinite(r.x + r.z) || (!r.stuck && r.rider.speed > 45))) { if (!wild++) console.log('  first:', hunt.phase, ball.speed.toFixed(0), ball.z.toFixed(0), hunt.out.map((r) => `${r.name} ${r.stuck} ${r.rider.state} ${r.rider.speed.toFixed(0)}`).join(', ')); }
      t += DT;
    }
    if (!hunt.over) open++;
    longest = Math.max(longest, t);
    ate += hunt.caught;
    if (hunt.won) wins++;
    if (burst) { cracked++; slide += t - burst; }
    if (hunt.winner) seats++;
    grabbed += said.filter((s) => /grabbed|has your leg/.test(s)).length;
    works += said.filter((s) => /your wall|in the gap|got slabbed|Into the wall|Down the gap|Flattened/.test(s)).length;
  }
  got[name] = { ate: ate / RUNS, wins };
  console.log(`  ${name}: won ${wins} of ${RUNS}. Cracked in ${cracked}${cracked ? ` at ${(at / cracked).toFixed(0)} m, ${(slide / cracked).toFixed(0)} s after that` : ''}. Seat taken ${seats}, ${(ate / RUNS).toFixed(1)} stuck or eaten, ${(grabbed / RUNS).toFixed(1)} grabs, ${(works / RUNS).toFixed(1)} powers hit`);
}
check(open === 0, `every run ends, the longest in ${longest.toFixed(0)} s`);
check(wild === 0, 'nothing is thrown off the hill or past 160 km/h');
check(got['snow, hunts'].wins > got['snow, hands off'].wins, 'hunting wins more than letting it roll');
check(got['rider, plays'].wins > got['rider, hands off'].wins, 'riding well wins more seats than doing nothing');

console.log(failures ? `\n${failures} FAILED` : '\nAll hunt checks pass');
process.exit(failures ? 1 : 0);
