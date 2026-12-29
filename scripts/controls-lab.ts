/**
 * SEND IT controls lab: checks the stick and jump controls with the real
 * Rider class in Node. Every check prints PASS or FAIL; the script exits
 * non-zero if any fail.
 *
 *   npm run controls:lab
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { FEEL } from '../src/config/tuning';

// The rider model paints its board graphic on a canvas: give Node a stub.
const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
(globalThis as Record<string, unknown>).document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => ctx }),
};

const { Rider } = await import('../src/rider/rider');
const { stickAxes, smoothSteer } = await import('../src/input/touchStick');
const { JumpBuffer } = await import('../src/input/jumpBuffer');
type RiderT = InstanceType<typeof Rider>;
type RideInput = { butter?: number; pick?: string | null; drift?: boolean; driftPop?: boolean; steer: number; tuck: number; brake: number; jump: boolean; grab: boolean; airX?: number; airY?: number };

await RAPIER.init();
const DT = 1 / 60;
const TAU = Math.PI * 2;
const G = 9.81;
const deg = (r: number) => (r * 180) / Math.PI;
const fmt = (n: number, d = 1) => n.toFixed(d);
let failures = 0;
function check(ok: boolean, what: string) {
  if (!ok) failures++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${what}`);
}

/** A smooth slope (Rapier cuboid) tilted `slopeDeg` downhill toward +z. */
function slope(slopeDeg: number) {
  const world = new RAPIER.World({ x: 0, y: -G, z: 0 });
  world.timestep = DT;
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (slopeDeg * Math.PI) / 180);
  const c = new THREE.Vector3(0, -0.5, 400).applyQuaternion(q);
  world.createCollider(RAPIER.ColliderDesc.cuboid(200, 0.5, 600).setTranslation(c.x, c.y, c.z).setRotation(q).setFriction(0.05));
  const r = new Rider(new THREE.Scene(), world, RAPIER);
  const at = new THREE.Vector3(0, 0.9, 0).applyQuaternion(q);
  r.spawn(at, 0);
  for (let i = 0; i < 20; i++) {
    r.prePhysics({ steer: 0, tuck: 0, brake: 0, jump: false, grab: false }, DT);
    r.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true);
    world.step();
    r.postPhysics();
  }
  return { world, r, q };
}
function step(world: RAPIER.World, r: RiderT, inp: Partial<RideInput>) {
  r.prePhysics({ steer: 0, tuck: 0, brake: 0, jump: false, grab: false, ...inp }, DT);
  world.step();
  r.postPhysics();
  r.update(DT, 1);
}
const heading = (v: THREE.Vector3) => Math.atan2(v.x, v.z);

// ---------------------------------------------------------------- 1. stick dead zone
console.log('\n# 1. Phone stick: a resting thumb never steers');
{
  const wobble = [0.05, 0.1, 0.13].map((x) => stickAxes(x, 0.08, 1).steer);
  check(wobble.every((s) => s === 0), `thumb wobble of 5-13% of the stick radius: steer ${wobble.map((s) => fmt(s, 2)).join(', ')}`);
  const full = stickAxes(1, 0, 1).steer, half = stickAxes(0.5, 0, 1).steer;
  check(full > 0.99 && half > 0.1 && half < 0.6, `half push ${fmt(half, 2)}, full push ${fmt(full, 2)} (gentle middle, full lock at the edge)`);
  const diag = stickAxes(0.8, 0.45, 1);
  check(diag.brake === 0 && diag.tuck === 0, 'a sideways push that drifts a little down never brakes');
  const back = stickAxes(0, 0, 1).steer;
  check(back === 0, 'thumb back where it touched down = straight (the centre no longer slides after your thumb)');
}

// ---------------------------------------------------------------- 2. smoothing let-go
console.log('\n# 2. Steering smoothing: time to let go after the thumb leaves (to under 5%)');
{
  const time = (fn: (c: number, t: number, dt: number) => number) => {
    let s = 1, t = 0;
    while (Math.abs(s) > 0.05) { s = fn(s, 0, DT); t += DT; }
    return t;
  };
  const old = time((c, t, dt) => c + (t - c) * (1 - Math.exp(-16 * dt)));
  const now = time(smoothSteer);
  check(now < 0.12, `${fmt(now * 1000, 0)} ms (was ${fmt(old * 1000, 0)} ms)`);
  let s = 0, t = 0;
  while (s < 0.95) { s = smoothSteer(s, 1, DT); t += DT; }
  check(t > 0.1, `turning in still eases over ${fmt(t * 1000, 0)} ms (no twitch)`);
}

// ---------------------------------------------------------------- 3. carve then centre
console.log('\n# 3. Full carve for 1 s, then centre the stick: how much more the path turns (14° slope)');
for (const v0 of [10, 15, 20]) {
  const { world, r } = slope(14);
  r.rigidBody!.setLinvel({ x: 0, y: -Math.sin((14 * Math.PI) / 180) * v0, z: Math.cos((14 * Math.PI) / 180) * v0 }, true);
  let steer = 0;
  for (let i = 0; i < 60; i++) { steer = smoothSteer(steer, 1, DT); step(world, r, { steer }); }
  const h0 = heading(r.velocity);
  const yaw0 = r.yaw;
  let settle = 0;
  for (let i = 0; i < 90; i++) {
    steer = smoothSteer(steer, 0, DT);
    const before = r.yaw;
    step(world, r, { steer });
    if (Math.abs(r.yaw - before) > 0.0015) settle = (i + 1) * DT; // still turning > 5°/s
  }
  const more = deg(Math.abs(r.yaw - yaw0));
  check(more < 9, `${v0} m/s: board turns ${fmt(more)}° more after centring, stops turning after ${fmt(settle * 1000, 0)} ms (path ${fmt(deg(Math.abs(heading(r.velocity) - h0)))}°)`);
}

// ---------------------------------------------------------------- 4. neutral keeps momentum
console.log('\n# 4. Hands off for 4 s at 12 m/s on 8°: no drift, speed kept');
{
  const { world, r } = slope(8);
  const v0 = 12;
  r.rigidBody!.setLinvel({ x: 0, y: -Math.sin((8 * Math.PI) / 180) * v0, z: Math.cos((8 * Math.PI) / 180) * v0 }, true);
  const yaw0 = r.yaw;
  for (let i = 0; i < 240; i++) step(world, r, {});
  check(Math.abs(deg(r.yaw - yaw0)) < 0.5, `heading drift ${fmt(deg(r.yaw - yaw0), 2)}°, speed ${v0} → ${fmt(r.velocity.length())} m/s`);
}

// ---------------------------------------------------------------- 5. jump let go just before landing
console.log('\n# 5. Jump held in the air, let go just before touching down: pops on landing');
for (const early of [0.05, 0.1]) {
  const { world, r } = slope(8);
  r.rigidBody!.setLinvel({ x: 0, y: 0, z: 8 }, true);
  // First ollie.
  for (let i = 0; i < 20; i++) step(world, r, { jump: i < 12 });
  // Ride the air holding jump, measure when we land, then replay releasing `early` s before.
  let landAt = -1, i = 0;
  const snap = { p: r.rigidBody!.translation(), v: r.rigidBody!.linvel() };
  void snap;
  for (; i < 200 && landAt < 0; i++) { step(world, r, { jump: true }); if (r.state === 'ride') landAt = i; }
  // Replay from scratch with the release timed against that landing.
  const run2 = slope(8);
  run2.r.rigidBody!.setLinvel({ x: 0, y: 0, z: 8 }, true);
  for (let k = 0; k < 20; k++) step(run2.world, run2.r, { jump: k < 12 });
  const releaseAt = landAt - Math.round(early / DT);
  let popped = false, vyAfter = 0;
  for (let k = 0; k < landAt + 30; k++) {
    const wasAir = run2.r.state === 'air';
    step(run2.world, run2.r, { jump: k < releaseAt });
    if (k >= landAt - 1 && k <= landAt + 2 && wasAir && run2.r.state === 'air' && run2.r.velocity.y > 1.5) { popped = true; vyAfter = run2.r.velocity.y; }
  }
  check(landAt > 0 && popped, `let go ${fmt(early * 1000, 0)} ms early: ${popped ? `pops on landing (up ${fmt(vyAfter)} m/s)` : 'no pop'}`);
}
{
  // Not pressing at all: no jump on landing.
  const { world, r } = slope(8);
  r.rigidBody!.setLinvel({ x: 0, y: 0, z: 8 }, true);
  for (let i = 0; i < 20; i++) step(world, r, { jump: i < 12 });
  let landed = false, popped = false;
  for (let i = 0; i < 150; i++) {
    step(world, r, {});
    if (r.state === 'ride') landed = true;
    if (landed && r.state === 'air' && r.velocity.y > 1.5) popped = true;
  }
  check(landed && !popped, 'no button: lands and stays down (no accidental jump)');
}

// ---------------------------------------------------------------- 6. taps at different frame rates
console.log('\n# 6. A quick jump tap at 30, 60 and 120 fps: exactly one ollie');
for (const fps of [30, 60, 120]) {
  const row: string[] = [];
  let ok = true;
  for (const tapMs of [8, 25, 90]) {
    const { world, r } = slope(8);
    r.rigidBody!.setLinvel({ x: 0, y: 0, z: 8 }, true);
    const buf = new JumpBuffer();
    let acc = 0, held = false, ollies = 0, wasAir = false;
    const frame = 1 / fps;
    const tapStart = 0.3, tapEnd = 0.3 + tapMs / 1000;
    for (let t = 0; t < 2; t += frame) {
      // Events between frames: the press and release can both land inside one frame.
      const pressNow = t + frame > tapStart && t <= tapStart;
      if (pressNow) buf.press();
      held = t + frame > tapStart && t + frame < tapEnd;
      acc += frame;
      while (acc >= DT) {
        step(world, r, { jump: buf.step(held) });
        if (r.state === 'air' && !wasAir && r.velocity.y > 1) ollies++;
        wasAir = r.state === 'air';
        acc -= DT;
      }
    }
    if (ollies !== 1) ok = false;
    row.push(`${tapMs} ms tap: ${ollies}`);
  }
  check(ok, `${fps} fps: ${row.join(', ')}`);
}

// ---------------------------------------------------------------- 7. no automatic tricks
console.log('\n# 7. Nothing spins or flips unless you ask');
{
  const trial = (inp: (i: number) => Partial<RideInput>) => {
    const { world, r } = slope(8);
    r.rigidBody!.setLinvel({ x: 0, y: -1.1, z: 8 }, true);
    const tricks: string[] = [];
    r.onTrick = (t) => tricks.push(`${t.name || '-'} (${t.landing}, ${t.spinDeg}°, ${t.flips} flips)`);
    const rr = r as unknown as { flipAccum: number; spinAccum: number };
    let maxFlip = 0, maxSpin = 0;
    for (let i = 0; i < 150; i++) {
      step(world, r, inp(i));
      maxFlip = Math.max(maxFlip, Math.abs(rr.flipAccum));
      maxSpin = Math.max(maxSpin, Math.abs(rr.spinAccum));
    }
    return { tricks, maxFlip, maxSpin };
  };
  // Phone: holding JUMP while pushing the stick up (tuck) toward a jump, then popping.
  const a = trial((i) => ({ jump: i < 40, tuck: i < 40 ? 1 : 0 }));
  check(a.maxFlip < 0.2, `phone: hold JUMP + stick up, both let go at the pop: no flip (most flip ${fmt(deg(a.maxFlip), 0)}°) ${a.tricks.join(', ')}`);
  // A brief brush of the stick sideways while loading winds nothing up.
  const b = trial((i) => ({ jump: i < 40, steer: i > 30 && i < 37 ? 0.8 : 0 }));
  check(b.maxSpin < 0.6, `hold JUMP + 0.1 s brush of the stick sideways, pop: no spin wound up (most ${fmt(deg(b.maxSpin), 0)}°)`);
  // Pushing up while loading is a nose press. It only flips if it is still held as JUMP is let go (see 21).
  const c = trial((i) => ({ jump: i < 40, tuck: i > 20 && i < 26 ? 1 : 0 }));
  check(c.maxFlip < 0.2, `keyboard: 0.1 s brush of W while loading: no flip (most ${fmt(deg(c.maxFlip), 0)}°)`);
  const d = trial((i) => ({ jump: i < 40, tuck: i > 10 && i < 40 ? 1 : 0 }));
  check(d.maxFlip < 0.2, `hold JUMP + hold the stick up 0.5 s, let go at the pop: a nose press, no flip (most ${fmt(deg(d.maxFlip), 0)}°)`);
}

// ---------------------------------------------------------------- 8. nothing is queued
console.log('\n# 8. The stick turns the rider while it is held: nothing pushed and let go on the snow is saved up for the jump');
{
  type Rec = { name: string; landing: string; spinDeg: number; flips: number; ground?: boolean };
  /** Ride (or start `airH` m up in the air) and feed inputs; collect tricks. */
  const trial = (inp: (i: number, r: RiderT) => Partial<RideInput>, airH = 0, secs = 3) => {
    const { world, r, q } = slope(8);
    if (airH > 0) {
      const p = r.rigidBody!.translation();
      const up = new THREE.Vector3(0, airH, 0).applyQuaternion(q);
      r.rigidBody!.setTranslation({ x: p.x + up.x, y: p.y + up.y, z: p.z + up.z }, true);
    }
    const dir = new THREE.Vector3(0, 0, airH > 0 ? 12 : 9).applyQuaternion(q);
    r.rigidBody!.setLinvel({ x: dir.x, y: dir.y, z: dir.z }, true);
    const tricks: Rec[] = [];
    r.onTrick = (t) => tricks.push({ name: t.name, landing: t.landing, spinDeg: t.spinDeg, flips: t.flips, ground: t.ground });
    const rr = r as unknown as { spinAccum: number; flipAccum: number };
    let pops = 0, wasAir = airH > 0, turned = 0;
    for (let i = 0; i < secs * 60; i++) {
      step(world, r, inp(i, r));
      if (r.state === 'air' && !wasAir) pops++;
      wasAir = r.state === 'air';
      if (wasAir) turned = Math.max(turned, Math.abs(rr.spinAccum), Math.abs(rr.flipAccum));
    }
    return { tricks, pops, turned };
  };
  const show = (t: Rec[]) => t.map((x) => `${x.name || '-'} (${x.landing}, ${x.spinDeg}°, ${x.flips} flip)`).join(', ') || 'none';
  const a = trial((i) => ({ steer: i >= 20 && i < 23 ? 1 : 0 }));
  check(a.pops === 0 && a.tricks.length === 0, 'a quick push right on the snow: no ollie, no trick');
  const b = trial((i) => ({ jump: i >= 10 && i < 50, steer: (i >= 20 && i < 23) || (i >= 30 && i < 33) ? -1 : 0 }));
  check(b.pops === 1 && b.turned === 0, `hold JUMP + two pushes left, let go: a plain ollie (${fmt(deg(b.turned), 0)}°)`);
  const c = trial((i) => ({ jump: i >= 10 && i < 50, brake: i >= 25 && i < 28 ? 1 : 0 }));
  check(c.pops === 1 && c.turned === 0, `hold JUMP + a push down, let go: a plain ollie (${fmt(deg(c.turned), 0)}°)`);
  const n = trial((i) => ({ jump: i >= 10 && i < 50 }));
  check(n.pops === 1 && n.turned === 0, 'hold JUMP, nothing else: a plain ollie');
  // DRIFT and steer turn the board on the snow: scoring must know it never left the ground.
  const onSnow = trial((i) => ({ drift: i >= 10 && i < 58, steer: i >= 10 && i < 58 ? 1 : 0 }));
  check(onSnow.pops === 0 && onSnow.tricks.length === 1 && !!onSnow.tricks[0].ground && / butter 180$/.test(onSnow.tricks[0].name), `DRIFT + steer: a trick on the snow, ${show(onSnow.tricks)}`);
  // In the air (flips take about a second, so start 9 m up): a push up = front flip, landed.
  const d = trial((i) => ({ tuck: i >= 4 && i < 24 ? 1 : 0 }), 9);
  check(d.tricks.length === 1 && d.tricks[0].flips === 1 && !d.tricks[0].ground && d.tricks[0].landing !== 'bail', `push up in the air: ${show(d.tricks)}`);
  // Diagonal = spin and flip together.
  const e = trial((i) => (i >= 4 && i < 24 ? { steer: 0.7, brake: 0.7 } : {}), 10);
  check(e.tricks.length === 1 && e.tricks[0].flips === 1 && Math.abs(e.tricks[0].spinDeg) >= 180 && e.tricks[0].landing !== 'bail', `diagonal push in the air: ${show(e.tricks)}`);
  // Keep holding right: keeps spinning past a 180 (a 360 takes ~1.6 s of air).
  const f = trial((i) => ({ steer: i >= 4 && i < 80 ? 1 : 0 }), 16);
  check(f.tricks.length === 1 && Math.abs(f.tricks[0].spinDeg) >= 360, `hold right in the air: ${show(f.tricks)} (a 16 m drop: the landing itself is too hard to ride)`);
  // A short push and let go: just the one 180.
  const g = trial((i) => ({ steer: i >= 4 && i < 16 ? 1 : 0 }), 5);
  check(g.tricks.length === 1 && Math.abs(g.tricks[0].spinDeg) === 180, `short push right in the air: ${show(g.tricks)}`);
  // Nothing in the air: nothing.
  const h = trial(() => ({}), 3.5);
  check(h.tricks.every((t) => !t.spinDeg && !t.flips), `no input in the air: ${show(h.tricks)}`);
}

// ---------------------------------------------------------------- 9. DRIFT gesture
console.log('\n# 9. Legacy DRIFT gesture');
{
  const { DriftSwipe } = await import('../src/input/touchStick');
  const swipe = new DriftSwipe();
  swipe.start(0, 0);
  check(!swipe.move(40,-31) && !swipe.move(0,-12), 'DRIFT ignores lateral movement and jitter');
  check(swipe.move(4,-35) && !swipe.move(0,-90), 'DRIFT fires once while swiping up');
  swipe.start(0,0);
  check(!swipe.move(0,20) && swipe.move(0,-15), 'down then up still works');
}

// ---------------------------------------------------------------- 10. the stick is the trick control
console.log('\n# 10. Stick tricks: held through the pop, free air rotation, butters and presses');
{
  type Rec = { name: string; landing: string; spinDeg: number; flips: number };
  const show = (t: Rec[]) => t.map((x) => `${x.name || '-'} (${x.landing})`).join(', ') || 'none';
  const run = (inp: (i: number, r: RiderT) => Partial<RideInput>, opts: { airH?: number; secs?: number; speed?: number; slopeDeg?: number } = {}) => {
    const { world, r, q } = slope(opts.slopeDeg ?? 8);
    const airH = opts.airH ?? 0;
    if (airH > 0) {
      const p = r.rigidBody!.translation();
      const up = new THREE.Vector3(0, airH, 0).applyQuaternion(q);
      r.rigidBody!.setTranslation({ x: p.x + up.x, y: p.y + up.y, z: p.z + up.z }, true);
    }
    const dir = new THREE.Vector3(0, 0, opts.speed ?? 10).applyQuaternion(q);
    r.rigidBody!.setLinvel({ x: dir.x, y: dir.y, z: dir.z }, true);
    const tricks: Rec[] = [];
    r.onTrick = (t) => tricks.push({ name: t.name, landing: t.landing, spinDeg: t.spinDeg, flips: t.flips });
    const rr = r as unknown as { spinAccum: number; spinVel: number };
    let pops = 0, wasAir = airH > 0, maxSpin = 0, minSpinVel = 0, maxSpinVel = 0;
    for (let i = 0; i < (opts.secs ?? 3) * 60; i++) {
      step(world, r, inp(i, r));
      if (r.state === 'air' && !wasAir) pops++;
      wasAir = r.state === 'air';
      maxSpin = Math.max(maxSpin, Math.abs(rr.spinAccum));
      minSpinVel = Math.min(minSpinVel, rr.spinVel);
      maxSpinVel = Math.max(maxSpinVel, rr.spinVel);
    }
    return { tricks, pops, maxSpin, minSpinVel, maxSpinVel };
  };
  const d0 = (x: number) => Math.round(deg(x));
  const butterPop = run(i => ({drift: i < 40, steer: i < 28 ? 1 : 0, driftPop: i === 27}));
  check(butterPop.pops === 1 && butterPop.maxSpin > 1 && butterPop.tricks.every((t) => !t.flips),
    'swipe while buttering carries rotation into one jump without a flip');
  // Butter with DRIFT: right pushed just before the DRIFT swipe-up and held through it spins.
  const driftSpin = run(i => ({ drift: i < 60, steer: i >= 40 && i < 66 ? 1 : 0, driftPop: i === 45 }));
  check(driftSpin.pops === 1 && driftSpin.tricks.some((t) => t.spinDeg >= 180 && !t.flips && t.landing !== 'bail'),
    `DRIFT held + push sideways, swipe-up pop: ${show(driftSpin.tricks)}`);
  // Holding DRIFT and steering alone is a butter: it never pops.
  const driftHold = run(i => ({ drift: i < 60, steer: 1 }));
  check(driftHold.pops === 0 && driftHold.maxSpin === 0, 'DRIFT held + steer alone: no spin, no pop');
  // Ground: hold JUMP, push the stick, let go of JUMP with the stick still over. Held longer = turned further.
  const f1 = run((i) => ({ jump: i >= 10 && i < 45, steer: i >= 20 && i < 65 ? 1 : 0 }));
  check(f1.pops === 1 && f1.tricks.some((t) => t.spinDeg === 180 && t.landing !== 'bail'), `hold JUMP + right, kept 0.33 s into the air: ${show(f1.tricks)}`);
  const f2 = run((i) => ({ jump: i >= 10 && i < 45, steer: i >= 20 ? -1 : 0 }));
  check(f2.pops === 1 && f2.tricks.some((t) => t.spinDeg === 360 && t.landing !== 'bail') && f2.minSpinVel < -5, `hold JUMP + left, kept to the landing: ${show(f2.tricks)}`);
  const f3 = run((i) => ({ jump: i >= 10 && i < 45, tuck: i >= 25 && i < 70 ? 1 : 0 }), { slopeDeg: 3, secs: 3 });
  // Flips work off flat snow too (Logen's choice): up held through the pop lands a front flip.
  check(f3.tricks.some((t) => t.flips >= 1 && t.landing !== 'bail'), `hold JUMP + up through the pop on flat snow: ${show(f3.tricks)}`);
  const f4 = run((i) => ({ steer: i >= 20 && i < 24 ? 1 : 0 }));
  check(f4.pops === 0 && f4.tricks.length === 0, 'flicking the stick while riding without JUMP just steers (no ollie, no trick)');
  // Air: the stick spins you freely. Hold it for a big one, reverse it, flip doubles.
  const a1 = run((i) => ({ steer: i >= 4 && i < 140 ? 1 : 0 }), { airH: 22, secs: 4, speed: 16 });
  check(a1.maxSpin >= Math.PI * 4 - 0.3, `hold the stick right through a big air: ${d0(a1.maxSpin)}° (no one-spin cap) → ${show(a1.tricks)}`);
  // Let go, or eased off to a light hold, anywhere from early on to just before the landing: Hunter comes round straight instead of turning on into an edge catch.
  for (const [what, rest] of [['let go', 0], ['eased off', 0.35]] as const) {
    const land: string[] = [];
    let off = 0, n = 0;
    for (const side of [1, -1]) for (let from = 20; from <= 60; from += 4) {
      const j = run((i) => ({ steer: i < 4 ? 0 : i < from ? side : side * rest }), { airH: 6, slopeDeg: 20, secs: 4, speed: 16 });
      n++;
      off += Math.abs(j.tricks[0]?.spinDeg ?? 0);
      if (j.tricks[0]?.landing !== 'clean') land.push(`${side > 0 ? 'right' : 'left'} ${fmt(from / 60, 2)} s: ${show(j.tricks)}`);
    }
    check(!land.length && off / n >= 180, `a held spin ${what} before the landing: ${n - land.length} of ${n} land straight, ${fmt(off / n, 0)}° on average${land.length ? `. Not: ${land.join('; ')}` : ''}`);
  }
  // Up, or up and to the side, held through a normal jump on plain snow: once round and riding on. A tap stays a hop, with the half turn there is air for.
  for (const [what, side] of [['up', 0], ['up and right', 0.72], ['up and left', -0.72]] as const) {
    const went = [4, 16, 20, 30].map((hold) => run((i) => (i < 10 + hold + 14 ? { jump: i >= 10 && i < 10 + hold, ...(i >= hold ? { tuck: side ? 0.72 : 1, steer: side } : {}) } : {}), { slopeDeg: 3, secs: 3.5 }));
    check(went[0].tricks.every((t) => !t.flips) && (!side || went[0].tricks[0]?.spinDeg === 180) && went.slice(1).every((j) => j.tricks[0]?.flips === 1 && j.tricks[0].landing !== 'bail'),
      `${what} through a jump held 0.07, 0.27, 0.33, 0.5 s on flat snow: ${went.map((j) => show(j.tricks) || 'hop').join(' | ')}`);
  }
  // Kept over, a spin builds past full speed, but never past what the landing assist may do: that is how a 1080 is earned.
  const big = (n: number) => run((i) => ({ steer: i >= 4 && i < 4 + n ? 1 : 0 }), { airH: 34, secs: 5, speed: 20 });
  const a5 = [30, 60, 90, 150].map(big), spun = a5.map((j) => Math.max(0, ...j.tricks.map((t) => t.spinDeg)));
  check(spun.every((d, i) => !i || d > spun[i - 1]) && spun[3] >= 1080 && a5[3].maxSpinVel > FEEL.spinMax * 1.15 && a5[3].maxSpinVel <= FEEL.spinMax * FEEL.assistBoost + 0.01,
    `held 0.5, 1, 1.5 and 2.5 s in a big air: ${spun.join(', ')}°, top speed ${fmt(a5[3].maxSpinVel)} rad/s`);
  const a2 = run((i) => ({ steer: i >= 4 && i < 40 ? 1 : i >= 40 && i < 90 ? -1 : 0 }), { airH: 14, secs: 3, speed: 16 });
  check(a2.maxSpinVel > 3 && a2.minSpinVel < -3, `push right then left in the air: spin reverses (${fmt(a2.maxSpinVel)} → ${fmt(a2.minSpinVel)} rad/s) → ${show(a2.tricks)}`);
  const a3 = run((i) => ({ tuck: i >= 4 && i < 90 ? 1 : 0 }), { airH: 24, secs: 4, speed: 14 });
  check(a3.tricks.some((t) => t.flips >= 2), `hold the stick up through a big air: ${show(a3.tricks)} (doubles allowed)`);
  const a4 = run((i) => ({ steer: i >= 4 && i < 30 ? 1 : 0 }), { airH: 9, secs: 3, speed: 14 });
  check(a4.tricks.length === 1 && a4.tricks[0].spinDeg >= 180 && a4.tricks[0].landing !== 'bail', `a short push in the air then let go: the assist lands it → ${show(a4.tricks)}`);
  // Butters and presses on the snow.
  const b1 = run((i) => ({ jump: i >= 10 && i < 130, steer: i >= 10 && i < 60 ? 1 : 0 }), { secs: 3 });
  // Holding JUMP on snow no longer butters or spins the board (only DRIFT does): no ground spin from a hold.
  check(b1.pops === 1 && !b1.tricks.some((t) => /butter/.test(t.name)), `hold JUMP + stick over, let the stick go: no ground butter, one ordinary pop → ${show(b1.tricks)}`);
  const b2 = run((i) => ({ jump: i >= 10 && i < 70, tuck: i >= 15 && i < 60 ? 0.7 : 0 }));
  for (const hold of [34, 45, 65]) {
    const load = run((i) => ({ jump: i >= 10 && i < 16 + hold, tuck: i >= 10 && i < 10 + hold ? 1 : 0 }));
    check(load.pops === 1 && !load.tricks.some(t => /press/.test(t.name)), `ease up six frames before a ${hold}-frame pop without naming a press`);
  }
  check(b2.tricks.some((t) => t.name === 'Nose press') && b2.tricks.every((t) => t.flips === 0), `hold JUMP + ease the stick up: ${show(b2.tricks)}`);
  const b3 = run((i) => ({ jump: i >= 10 && i < 40, steer: i >= 10 && i < 40 ? 1 : 0 }), { secs: 3 });
  check(!b3.tricks.some((t) => t.spinDeg >= 180), `stick held with JUMP on snow, then let go: no spin is carried into the air → ${show(b3.tricks)}`);
}

// ---------------------------------------------------------------- 11. jump height
console.log('\n# 11. Ollie height off flat snow (arcade: higher and easier)');
{
  const hop = (holdSteps: number) => {
    const { world, r, q } = slope(0.5);
    const dir = new THREE.Vector3(0, 0, 10).applyQuaternion(q);
    r.rigidBody!.setLinvel({ x: dir.x, y: dir.y, z: dir.z }, true);
    for (let i = 0; i < 10; i++) step(world, r, {});
    const y0 = r.rigidBody!.translation().y;
    let top = 0, air = 0;
    for (let i = 0; i < 180; i++) {
      step(world, r, { jump: i < holdSteps });
      top = Math.max(top, r.rigidBody!.translation().y - y0);
      if (r.state === 'air') air += DT;
    }
    const v = r.rigidBody!.linvel();
    return { top, air, along: Math.hypot(v.x, v.z) };
  };
  const tap = hop(1), full = hop(42), none = hop(0);
  check(tap.top > 0.4, `a quick tap: ${fmt(tap.top, 2)} m high, ${fmt(tap.air, 2)} s in the air`);
  check(full.top > 1.2, `fully loaded (0.65 s hold, the max): ${fmt(full.top, 2)} m high, ${fmt(full.air, 2)} s in the air`);
  check(full.along > none.along - 0.5, `speed kept through the jump: ${fmt(full.along, 1)} m/s 3 s later vs ${fmt(none.along, 1)} m/s riding the same snow without jumping`);
}

// ---------------------------------------------------------------- 12. jump charge and grab in the air
console.log('\n# 12. Jump: hold to load (max 0.65 s), tap = small jump, hold in the air = grab');
{
  // Rider: a tap is a small ollie, a full hold the biggest, and the charge caps at 0.65 s.
  const ollie = (holdSteps: number) => {
    const { world, r } = slope(0.5);
    r.rigidBody!.setLinvel({ x: 0, y: 0, z: 6 }, true);
    for (let i = 0; i < 10; i++) step(world, r, {});
    const y0 = r.rigidBody!.translation().y;
    let top = 0, charge = 0;
    for (let i = 0; i < 200; i++) {
      step(world, r, { jump: i < holdSteps });
      top = Math.max(top, r.rigidBody!.translation().y - y0);
      charge = Math.max(charge, r.charge);
    }
    return { top, charge };
  };
  const t1 = ollie(1), t2 = ollie(20), t3 = ollie(40), t4 = ollie(90);
  check(t1.top < t3.top - 0.5, `a tap is a small jump: ${fmt(t1.top, 2)} m, a full hold ${fmt(t3.top, 2)} m`);
  check(t3.charge >= 0.99 && t4.charge <= 1 && Math.abs(t4.top - t3.top) < 0.05, `holding past 0.65 s adds nothing: 0.67 s ${fmt(t3.top, 2)} m, 1.5 s ${fmt(t4.top, 2)} m`);
  check(t2.top > t1.top && t2.top < t3.top, `a half hold lands in between: ${fmt(t2.top, 2)} m`);
  // Rider in the air: the grab follows the stick while you hold, and letting go of a grab never pops on landing.
  const { world, r } = slope(10);
  const rr = r as unknown as { grab: string | null };
  const names = new Set<string>();
  let airSteps = 0;
  for (let i = 0; i < 90; i++) {
    // Tap the zone to leave the snow, then hold it in the air and steer while holding.
    const up = i < 6;
    step(world, r, { jump: up, grab: !up, steer: i < 30 ? 0 : 0.9 });
    if (r.state === 'air') airSteps++;
    if (rr.grab && r.state === 'air') names.add(rr.grab);
  }
  check(airSteps > 20, `the rider was in the air for ${airSteps} steps`);
  check(names.has('Indy') && names.has('Melon'), `holding the grab, the stick picks it: ${[...names].join(', ')}`);
}

// ---------------------------------------------------------------- 13. carving costs no extra friction
console.log('\n# 13. Carving: the edge holds without adding friction (flat snow, so only friction and drag slow you)');
{
  // On flat snow gravity does nothing, so any speed lost is friction and drag. A carve
  // must lose about what a straight run does; before, the carve's sideways load was
  // added into the friction load and taxed every turn (about 0.66 m/s over 3 s).
  const run = (steerAt: (t: number) => number) => {
    const { world, r } = slope(0);
    r.rigidBody!.setLinvel({ x: 0, y: 0, z: 8 }, true);
    for (let i = 0; i < 10; i++) step(world, r, {});
    const v0 = Math.hypot(r.rigidBody!.linvel().x, r.rigidBody!.linvel().z);
    for (let i = 0; i < 180; i++) step(world, r, { steer: steerAt(i * DT) });
    const v = r.rigidBody!.linvel();
    return { lost: v0 - Math.hypot(v.x, v.z), v0 };
  };
  const straight = run(() => 0);
  const carve = run((t) => 0.6 * Math.sign(Math.sin(t * 1.6)));
  // Allowance: the edge's own cutting drag (FEEL.edgeMu, about 0.3 m/s over 3 s on a
  // moderate carve) is meant to cost something; the rest must come to ~nothing.
  check(carve.lost <= straight.lost + 0.4, `a moderate carve loses ${fmt(carve.lost, 2)} m/s over 3 s, a straight run ${fmt(straight.lost, 2)} m/s from ${fmt(straight.v0, 1)} m/s (allowance 0.4)`);
}

// ---------------------------------------------------------------- 14. drift: a planned slide, not a brake
console.log('\n# 14. Drift: a button for butters on the snow (not a brake, not a jump)');
{
  // Runs 3 s on a 10° slope from 8 m/s: steer pattern, drift on or off, and what the board did.
  const run = (steerAt: (t: number) => number, drift: boolean) => {
    const { world, r } = slope(10);
    r.rigidBody!.setLinvel({ x: 0, y: 0, z: 8 * Math.cos(THREE.MathUtils.degToRad(10)) }, true);
    r.rigidBody!.setLinvel({ x: 0, y: -8 * Math.sin(THREE.MathUtils.degToRad(10)), z: 8 * Math.cos(THREE.MathUtils.degToRad(10)) }, true);
    let slip = 0, minY = 9, bailed = false, turned = 0;
    const z0 = r.position.z;
    let prevYaw = r.yaw;
    for (let i = 0; i < 180; i++) {
      step(world, r, { steer: steerAt(i * DT), drift });
      const v = r.rigidBody!.linvel();
      slip = Math.max(slip, (r as unknown as { slip: number }).slip); // sideways speed relative to the board
      const dy = Math.atan2(Math.sin(r.yaw - prevYaw), Math.cos(r.yaw - prevYaw));
      turned += Math.abs(dy);
      prevYaw = r.yaw;
      if (r.state === 'bail') bailed = true;
      minY = Math.min(minY, 0);
    }
    const v = r.rigidBody!.linvel();
    return { speed: Math.hypot(v.x, v.y, v.z), slip, turned, bailed, dz: r.position.z - z0 };
  };
  const none = () => 0;
  const straightOff = run(none, false), straightOn = run(none, true);
  check(Math.abs(straightOn.speed - straightOff.speed) < 0.1 && !straightOn.bailed,
    `drift on a straight run changes nothing: ${fmt(straightOn.speed, 2)} m/s vs ${fmt(straightOff.speed, 2)} m/s`);
  const carve = (t: number) => 0.6 * Math.sign(Math.sin(t * 1.6));
  const carveOff = run(carve, false), carveOn = run(carve, true);
  console.log(`  carve 0.6, no drift: ${fmt(carveOff.speed, 2)} m/s, turned ${fmt(carveOff.turned, 2)} rad`);
  console.log(`  carve 0.6, drift:    ${fmt(carveOn.speed, 2)} m/s, turned ${fmt(carveOn.turned, 2)} rad`);
  check(carveOn.turned > carveOff.turned + 1, `drift plus steer butters the board round on the snow (${fmt(carveOn.turned, 2)} vs ${fmt(carveOff.turned, 2)} rad)`);
  check(carveOn.speed > carveOff.speed - 1.5 && !carveOn.bailed, `drifting keeps its speed (${fmt(carveOn.speed, 2)} m/s, carving ${fmt(carveOff.speed, 2)} m/s): no brake`);
}

// ---------------------------------------------------------------- 15. JUMP charge, bomb and DRIFT
console.log('\n# 15. JUMP hold charges and release pops, a short press is small, DRIFT hold alone never jumps, the bomb builds speed');
{
  // Flat snow at 8 m/s. The input for each step comes from inputAt.
  const jumpRun = (inputAt: (i: number) => { jump?: boolean; brake?: number; down?: boolean; driftPop?: boolean; drift?: boolean }, secs = 2.5) => {
    const { world, r, q } = slope(0.5);
    const dir = new THREE.Vector3(0, 0, 8).applyQuaternion(q);
    r.rigidBody!.setLinvel({ x: dir.x, y: dir.y, z: dir.z }, true);
    for (let i = 0; i < 10; i++) step(world, r, {});
    const y0 = r.rigidBody!.translation().y;
    let top = 0, air = 0, bailed = false;
    const n = Math.round(secs / DT);
    for (let i = 0; i < n; i++) {
      step(world, r, { jump: false, grab: false, steer: 0, tuck: 0, brake: 0, ...inputAt(i) } as never);
      top = Math.max(top, r.rigidBody!.translation().y - y0);
      if (r.state === 'air') air += DT;
      if (r.state === 'bail') bailed = true;
    }
    return { top, air, bailed };
  };
  const holdSteps = Math.round(0.3 / DT);
  const fullSteps = Math.round(FEEL.chargeTime / DT) + 10; // past full charge
  const tap = jumpRun((i) => (i >= 5 && i < 8 ? { jump: true } : {}));
  const full = jumpRun((i) => (i >= 5 && i < 5 + fullSteps ? { jump: true } : {}));
  const overHeld = jumpRun((i) => (i >= 5 && i < 5 + fullSteps * 2 ? { jump: true } : {}));
  const instant = jumpRun(i => ({ drift: true, driftPop: i === 5 }));
  check(Math.abs(instant.top - full.top) < .15, 'DRIFT swipe pops at full height without loading');
  const drift = jumpRun(() => ({ drift: true }));
  const driftThenJump = jumpRun((i) => (i >= 5 && i < 5 + fullSteps ? { drift: true } : {}));
  console.log(`  short press ${fmt(tap.top, 2)} m, full hold ${fmt(full.top, 2)} m, hold twice as long ${fmt(overHeld.top, 2)} m, DRIFT held ${fmt(drift.top, 2)} m`);
  check(tap.top > 0.1 && tap.top < full.top - 0.5, `a short JUMP press is a small pop (${fmt(tap.top, 2)} m vs full ${fmt(full.top, 2)} m)`);
  check(Math.abs(overHeld.top - full.top) < 0.15, `holding JUMP past full charge does not go higher (${fmt(overHeld.top, 2)} vs ${fmt(full.top, 2)} m)`);
  check(drift.top < 0.1, `DRIFT held alone never jumps (${fmt(drift.top, 2)} m)`);
  check(driftThenJump.top < 0.1, `DRIFT held for a full charge time still does not jump (${fmt(driftThenJump.top, 2)} m)`);
  // Hill bomb: hold JUMP or DRIFT and push down, then release.
  const bombJump = jumpRun((i) => (i >= 5 && i < 5 + holdSteps ? { jump: true, brake: 1 } : {}));
  const bombDrift = jumpRun((i) => (i >= 5 && i < 5 + holdSteps ? { drift: true, brake: 1 } : {}));
  const pushOnly = jumpRun((i) => (i >= 5 && i < 5 + holdSteps ? { brake: 1 } : {}));
  const dpadBomb = jumpRun((i) => (i >= 5 && i < 5 + holdSteps ? { jump: true, down: true } : {}));
  console.log(`  bomb: JUMP + down then release ${fmt(bombJump.top, 2)} m, DRIFT + down ${fmt(bombDrift.top, 2)} m, down alone ${fmt(pushOnly.top, 2)} m, digital DOWN ${fmt(dpadBomb.top, 2)} m`);
  check(bombJump.top > full.top - 0.15, `JUMP held with stick down, then released: max (${fmt(bombJump.top, 2)} m)`);
  check(bombDrift.top > full.top - 0.15, `DRIFT held with stick down, then released: max (${fmt(bombDrift.top, 2)} m)`);
  check(pushOnly.top < 0.1, `stick down alone does not jump (${fmt(pushOnly.top, 2)} m)`);
  check(dpadBomb.top > full.top - 0.15, `a digital DOWN (keys, D-pad) bombs too (${fmt(dpadBomb.top, 2)} m)`);
  // Speed built on a 10° slope over 3 s: nothing held, analog down alone, and the bomb (JUMP + analog down).
  const speedRun = (inputAt: (i: number) => Record<string, unknown>) => {
    const { world, r } = slope(10);
    r.rigidBody!.setLinvel({ x: 0, y: -8 * Math.sin(THREE.MathUtils.degToRad(10)), z: 8 * Math.cos(THREE.MathUtils.degToRad(10)) }, true);
    for (let i = 0; i < 180; i++) step(world, r, { steer: 0, tuck: 0, brake: 0, jump: false, grab: false, ...inputAt(i) } as never);
    const v = r.rigidBody!.linvel();
    return Math.hypot(v.x, v.y, v.z);
  };
  const vNone = speedRun(() => ({}));
  const vBrake = speedRun(() => ({ brake: 1 }));
  const vBomb = speedRun((i) => (i < 60 ? { jump: true, brake: 1 } : {}));
  console.log(`  3 s on 10°: nothing ${fmt(vNone, 2)} m/s, analog down ${fmt(vBrake, 2)} m/s, bomb then release ${fmt(vBomb, 2)} m/s`);
  check(vBomb > vBrake + 0.5, `the bomb builds more speed than analog down alone (${fmt(vBomb, 2)} vs ${fmt(vBrake, 2)} m/s)`);
}

// ---------------------------------------------------------------- 17. small jumps stay plain
console.log('\n# 17. A quick tap with a sideways or upward thumb move is a plain small jump; down held through a pop is a back flip');
{
  const tapRun = (inp: (i: number) => Record<string, unknown>, secs = 2.5) => {
    const { world, r, q } = slope(8);
    const dir = new THREE.Vector3(0, 0, 8).applyQuaternion(q);
    r.rigidBody!.setLinvel({ x: dir.x, y: dir.y, z: dir.z }, true);
    for (let i = 0; i < 10; i++) step(world, r, {});
    const rr = r as unknown as { spinAccum: number; flipAccum: number };
    let maxSpin = 0, maxFlip = 0, flip = 0, bailed = false;
    r.onBail = () => { bailed = true; };
    for (let i = 0; i < Math.round(secs / DT); i++) {
      step(world, r, inp(i));
      maxSpin = Math.max(maxSpin, Math.abs(rr.spinAccum));
      if (Math.abs(rr.flipAccum) > maxFlip) { maxFlip = Math.abs(rr.flipAccum); flip = rr.flipAccum; }
    }
    return { maxSpin, flip, bailed };
  };
  const tapPush = tapRun((i) => (i >= 10 && i < 13 ? { jump: true, steer: i === 11 ? 0.6 : 0 } : {}));
  check(deg(tapPush.maxSpin) < 5, `a quick tap with a sideways brush stays a small jump: ${fmt(deg(tapPush.maxSpin), 0)}° of spin`);
  const heldPush = tapRun((i) => ({ jump: i >= 10 && i < 45, steer: i >= 20 && i < 70 ? 1 : 0 }));
  check(deg(heldPush.maxSpin) > 90, `right held through the pop spins: ${fmt(deg(heldPush.maxSpin), 0)}°`);
  const back = tapRun((i) => ({ jump: i >= 10 && i < 45, brake: i >= 20 && i < 70 ? 1 : 0 }));
  check(back.flip < -Math.PI * 1.5, `down held through the pop is a back flip (${fmt(deg(back.flip), 0)}°)`);
  const low = tapRun((i) => ({ jump: i >= 10 && i < 13, tuck: i >= 11 ? 1 : 0 }));
  check(low.flip === 0 && !low.bailed, `up held through a tap too low for a flip: stays a hop (${fmt(deg(low.flip), 0)}°), no wipeout`);
}

// ---------------------------------------------------------------- 18. knuckle huck: hands touch the snow only when inverted and low
console.log('\n# 18. Knuckle huck: a hand touches the snow in the air only when the rider is inverted and low');
{
  const knuckle = (airH: number, inverted: boolean) => {
    const { world, r, q } = slope(0);
    const p = r.rigidBody!.translation();
    const up = new THREE.Vector3(0, airH, 0).applyQuaternion(q);
    r.rigidBody!.setTranslation({ x: p.x + up.x, y: p.y + up.y, z: p.z + up.z }, true);
    r.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true);
    let touches = 0;
    r.onKnuckleTouch = () => { touches++; };
    const rr = r as unknown as { flipAccum: number; airTime: number; state: string };
    for (let i = 0; i < 0.5 * 60; i++) {
      // Hold the flip at upside down (or upright) while the rider drops past the snow.
      step(world, r, { jump: false, grab: false, steer: 0, tuck: 0, brake: 0 } as never);
      if (inverted) rr.flipAccum = Math.PI;
      else rr.flipAccum = 0;
    }
    return touches;
  };
  const upright = knuckle(0.6, false);
  const inverted = knuckle(0.6, true);
  console.log(`  low and upright: ${upright} hand touches; low and inverted (set by hand): ${inverted}`);
  check(upright === 0, `upright in the air never touches the snow with a hand (${upright})`);
  // The positive case (inverted and close to the snow) can't be set up in this harness: the rider's hands stay about 1 m up while it drops.
  console.log('  not checked here: an inverted hand touch needs a real flip close to the snow (test on the phone)');
}


// ---------------------------------------------------------------- 19. analog stick in the air: forward = front flip, back = back flip
console.log('\n# 19. Analog stick in the air: push forward flips forward, push back flips back');
{
  const airAnalog = (inp: { tuck: number; brake: number }) => {
    const { world, r, q } = slope(8);
    const dir = new THREE.Vector3(0, 0, 8).applyQuaternion(q);
    r.rigidBody!.setLinvel({ x: dir.x, y: dir.y, z: dir.z }, true);
    for (let i = 0; i < 10; i++) step(world, r, {});
    const rr = r as unknown as { flipAccum: number };
    for (let i = 0; i < 12; i++) step(world, r, { jump: i < 3 } as never);
    let inAir = 0;
    for (let i = 0; i < 90 && r.state !== 'air'; i++) step(world, r, { jump: false } as never);
    for (let i = 0; i < 20 && r.state === 'air'; i++) {
      step(world, r, { jump: false, grab: false, steer: 0, ...inp } as never);
      inAir++;
    }
    return { flip: rr.flipAccum, inAir };
  };
  const fwd = airAnalog({ tuck: 1, brake: 0 });
  const back = airAnalog({ tuck: 0, brake: 1 });
  console.log(`  forward: flipAccum ${fmt(deg(fwd.flip), 0)}° after ${fwd.inAir} air frames; back: ${fmt(deg(back.flip), 0)}°`);
  check(fwd.inAir > 0 && fwd.flip > 0.05, `analog forward in the air turns the flip forward (${fmt(deg(fwd.flip), 0)}°)`);
  check(back.inAir > 0 && back.flip < -0.05, `analog back in the air turns the flip backward (${fmt(deg(back.flip), 0)}°)`);
}

// ---------------------------------------------------------------- 20. a flip keeps its direction, regular and switch
console.log('\n# 20. Up or down held through the pop keeps its direction through the flip');
{
  /** Up (-1) or down (1) from 0.33 s before the pop to `keep` steps into the air. */
  const flipRun = (y: number, keep: number, ridingSwitch = false) => {
    const stick = { tuck: y < 0 ? 1 : 0, brake: y > 0 ? 1 : 0 };
    let air = 0;
    const { world, r, q } = slope(8);
    const dir = new THREE.Vector3(0, 0, 8).applyQuaternion(q);
    r.rigidBody!.setLinvel({ x: dir.x, y: dir.y, z: dir.z }, true);
    for (let i = 0; i < 10; i++) step(world, r, {});
    if (ridingSwitch) r.yaw = Math.PI;
    const rr = r as unknown as { flipAccum: number; visual: THREE.Object3D };
    let lean = 0;
    for (let i = 0; i < 40; i++) step(world, r, { jump: true, ...(i >= 20 ? stick : {}) });
    let signedAtMax = 0, maxAbs = 0;
    for (let i = 0; i < 6 * 60 && (r.state !== 'ride' || i < 60); i++) {
      step(world, r, air < keep ? stick : {});
      if (r.state === 'air') air++;
      // At the first quarter turn the rider's up axis points along or against travel.
      if (!lean && Math.abs(rr.flipAccum) >= Math.PI / 2) {
        lean = new THREE.Vector3(0, 1, 0).applyQuaternion(rr.visual.quaternion).dot(dir.clone().normalize());
      }
      if (Math.abs(rr.flipAccum) > maxAbs) { maxAbs = Math.abs(rr.flipAccum); signedAtMax = rr.flipAccum; }
      if (r.state === 'ride' && i > 60) break;
    }
    return { signedAtMax, maxAbs, lean };
  };
  for (const sw of [false, true]) {
    for (const y of [-1, 1]) {
      const { lean } = flipRun(y, 24, sw);
      check(-y * lean > 0.7, `${sw ? 'switch' : 'regular'} ${y < 0 ? 'front' : 'back'} flip, lean along travel ${fmt(lean, 2)}`);
    }
  }
  const centred = flipRun(1, 24);
  console.log(`  down, let go 0.4 s into the air: ${fmt(centred.signedAtMax / TAU, 2)} turns (${fmt(deg(centred.maxAbs), 0)}°)`);
  check(centred.signedAtMax < -Math.PI * 1.5 && centred.maxAbs > Math.PI * 1.5, `the landing assist finishes the back flip after the stick is let go (${fmt(deg(centred.maxAbs), 0)}°)`);
  const held = flipRun(1, 999);
  console.log(`  down, held all the way: ${fmt(held.signedAtMax / TAU, 2)} turns (${fmt(deg(held.maxAbs), 0)}°)`);
  check(held.signedAtMax < 0, `holding back in the air keeps the back flip back (${fmt(deg(held.signedAtMax), 0)}°)`);
}

// Restart during a hold and interruption must never synthesize a charged pop.
{
  const { r, world } = slope(0);
  let pops = 0, charge = 0;
  r.onPop = q => { pops++; charge = q; };
  for (let i = 0; i < 45; i++) step(world, r, { jump: true });
  r.spawn(new THREE.Vector3(0, 0.9, 0));
  for (let i = 0; i < 25; i++) step(world, r, {});
  check(!pops && !r.charge, 'restart clears held jump and charge');
  for (let i = 0; i < 45; i++) step(world, r, { jump: true });
  r.cancelJumpInput();
  step(world, r, {});
  check(!pops && !r.charge, 'cancelled hold does not pop');
  step(world, r, { jump: true });
  step(world, r, {});
  check(pops === 1 && charge < 0.05, 'next tap is one light jump');
}

// ---------------------------------------------------------------- 21. direct air control through the game's own Input
console.log('\n# 21. Direct air control: keys, gamepad and touch through the real Input class, one frame a step');
{
  // Just enough of a page for Input to listen to.
  type Fn = (e: Record<string, unknown>) => void;
  const page = new Map<string, Fn[]>();
  const listen = (to: Map<string, Fn[]>) => (type: string, f: Fn) => { to.set(type, [...(to.get(type) ?? []), f]); };
  const fire = (to: Map<string, Fn[]>, type: string, e: Record<string, unknown>) => {
    let stop = false;
    const ev = { type, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() { stop = true; }, ...e };
    for (const f of to.get(type) ?? []) if (!stop) f(ev);
  };
  const element = () => {
    const on = new Map<string, Fn[]>();
    return { on, dataset: {}, getContext: () => ctx, addEventListener: listen(on), clientWidth: 844, style: { removeProperty() {} }, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {}, setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => false };
  };
  const g = globalThis as unknown as Record<string, unknown>, doc = g.document as Record<string, unknown>, keepDoc = { ...doc };
  g.addEventListener = listen(page);
  g.HTMLElement ??= class {};
  let pad: { axes: number[]; buttons: { pressed: boolean; value: number }[] } | null = null;
  Object.defineProperty(globalThis.navigator, 'getGamepads', { value: () => [pad], configurable: true });
  const { Input } = await import('../src/input/input');
  type Dir = { x: number; y: number };
  const KEYS = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'] as const;
  /** One player on one device: `set` is what the thumb or fingers do this frame. */
  const player = (dev: 'keys' | 'pad' | 'touch') => {
    page.clear();
    const ids = new Map<string, ReturnType<typeof element>>();
    doc.getElementById = (id: string) => { if (!ids.has(id)) ids.set(id, element()); return ids.get(id); };
    doc.body = element();
    doc.createElement = element;
    pad = dev === 'pad' ? { axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })) } : null;
    const canvas = element(), input = new Input(canvas as never), down = new Set<string>();
    let thumb = false, jumping = false;
    const key = (code: string, want: boolean) => { if (want === down.has(code)) return; if (want) down.add(code); else down.delete(code); fire(page, want ? 'keydown' : 'keyup', { code, repeat: false, target: null }); };
    const out: Partial<RideInput> = {};
    input.mouseEnabled = true;
    let last = '';
    return (d: Dir, jump: boolean, action = '') => {
      if (action !== last) {
        if (pad) {
          pad.buttons[4].pressed = action === 'slide';
          pad.buttons[5].pressed = action === 'nose';
          pad.axes[3] = action === 'nose' ? -1 : 0;
        } else if (dev === 'keys') {
          const mouse = { pointerType: 'mouse', pointerId: 7, clientX: 300, clientY: 300 };
          fire(page, 'pointerup', mouse);
          if (action) fire(canvas.on, 'pointerdown', { ...mouse, button: action === 'nose' ? 0 : 2 });
          if (action === 'nose') fire(page, 'pointermove', { ...mouse, buttons: 1, clientY: 250 });
        }
        if (dev === 'touch' && action === 'look') {
          const right = { pointerId: 3, pointerType: 'touch', clientX: 540, clientY: 180 };
          fire(canvas.on, 'pointerdown', right);
          fire(page, 'pointermove', { ...right, clientX: 610 });
          fire(page, 'pointerup', right);
          check(input.takeLook()[0] < 0 && input.takeLook()[0] === 0, 'right flick moves the camera once');
        }
        last = action;
      }
      if (dev === 'keys') { KEYS.forEach((k, i) => key(k, [d.x > 0.5, d.x < -0.5, d.y > 0.5, d.y < -0.5][i])); key('Space', jump); }
      else if (pad) { pad.axes[0] = d.x; pad.axes[1] = d.y; pad.buttons[0].pressed = jump; }
      else {
        const at = { pointerId: 1, pointerType: 'touch', clientX: 200 + d.x * 62, clientY: 200 + d.y * 62 }, any = !!(d.x || d.y);
        if (any && !thumb) fire(canvas.on, 'pointerdown', { ...at, clientX: 200, clientY: 200 });
        if (any) fire(page, 'pointermove', at);
        else if (thumb) fire(page, 'pointerup', at);
        thumb = any;
        if (jump !== jumping) fire(ids.get('jumpBtn')!.on, jump ? 'pointerdown' : 'pointerup', { pointerId: 2, pointerType: 'touch' });
        jumping = jump;
      }
      input.update(DT);
      return Object.assign(out, { steer: input.steer, tuck: input.tuck, brake: input.brake, airX: input.airX, airY: input.airY, jump: input.jumpBuffer.step(input.jump), grab: input.grab, pick: input.pick, drift: input.drift });
    };
  };
  const none: Dir = { x: 0, y: 0 };
  /** A run-in at 12 m/s that breaks into a 34 degree slope 8 m on. `hold(t, z)`: t = steps in the air, -1 on the snow; z = 0 at the edge. */
  const ride = (dev: 'keys' | 'pad' | 'touch', sw: boolean, hold: (t: number, z: number) => Dir, { pop = true, load = 9, long = false, rail = false, actions = false } = {}) => {
    const world = new RAPIER.World({ x: 0, y: -G, z: 0 });
    world.timestep = DT;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (34 * Math.PI) / 180), c = new THREE.Vector3(0, -0.5, 200).applyQuaternion(q);
    world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.5, 20).setTranslation(0, -0.5, -20).setFriction(0.05));
    world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.5, 200).setTranslation(c.x, c.y, c.z).setRotation(q).setFriction(0.05));
    const r = new Rider(new THREE.Scene(), world, RAPIER), set = player(dev);
    // A rail on tall posts, where the flight comes down.
    if (rail) r.rails = [{ a: new THREE.Vector3(0, 0, 14), b: new THREE.Vector3(0, -3, 22), halfWidth: 0.05, kind: 'rail' }] as never;
    r.spawn(new THREE.Vector3(0, 0.9, -11), sw ? Math.PI : 0);
    const rr = r as unknown as { spinAccum: number; flipAccum: number; spinVel: number; flipVel: number };
    let bails = 0, air = 0, first = -1, spin = 0, flip = 0, jolt = 0, was = 0, y0 = 0, top = 0, points = 0, back = 0;
    r.onBail = () => { bails++; };
    r.onTrick = (t) => { points += t.spinDeg + t.flips * 360; };
    let slides = 0, noses = 0, metal = false;
    for (let i = 0; i < (long ? 140 : 20); i++) { step(world, r, set(long ? hold(-1, -99) : none, false)); r.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true); r.yaw = sw ? Math.PI : 0; }
    for (let i = 0; i < 400; i++) {
      // The same run-in whatever is held.
      if (!air) { r.rigidBody!.setLinvel({ x: 0, y: r.velocity.y, z: 12 }, true); r.yaw = sw ? Math.PI : 0; y0 = r.position.y; }
      const z = r.position.z;
      const action = !actions ? '' : !air && z < -10 ? 'slide' : air > 4 && air < 32 ? 'nose' : '';
      const controls = set(hold(air ? air : -1, z), pop && !air && z > -0.5 - load && z < -0.5, action);
      step(world, r, controls);
      if (controls.drift) slides++;
      if ((r as unknown as { grab: string }).grab === 'Nose grab') noses++;
      if (r.state === 'grind') metal = true;
      if (r.state !== 'air') { if (air > 5) break; air = 0; continue; }
      const v = Math.abs(rr.spinVel) + Math.abs(rr.flipVel), sum = rr.spinAccum + rr.flipAccum;
      if (first < 0 && v > 0) first = air;
      back = Math.min(back, Math.sign(spin + flip) * (rr.spinVel + rr.flipVel));
      air++;
      jolt = Math.max(jolt, Math.abs(sum - was)); was = sum;
      spin = rr.spinAccum; flip = rr.flipAccum; top = Math.max(top, r.position.y - y0);
    }
    for (let i = 0; i < 30; i++) step(world, r, {});
    return { slides, noses, metal, spin: deg(spin), flip: deg(flip), first, jolt: deg(jolt), air, top, bails, points, back };
  };
  for (const rail of [false, true]) {
    const mouse = ride('keys', false, () => none, { actions: true, rail });
    const controller = ride('pad', false, () => none, { actions: true, rail });
    check(mouse.slides > 0 && mouse.noses > 0 && mouse.metal === rail && !mouse.bails
      && JSON.stringify(mouse) === JSON.stringify(controller),
      `matched mouse and pad slide, jump, Nose and ${rail ? 'rail' : 'snow'} landing: ${JSON.stringify(mouse)}`);
  }
  const still = (j: ReturnType<typeof ride>) => j.spin === 0 && j.flip === 0 && j.points === 0;
  const DIRS = [['right', { x: 1, y: 0 }], ['left', { x: -1, y: 0 }], ['up', { x: 0, y: -1 }], ['down', { x: 0, y: 1 }]] as const;
  for (const dev of ['keys', 'pad', 'touch'] as const) for (const sw of [false, true]) {
    const who = `${dev}, ${sw ? 'switch' : 'regular'}`, plain = ride(dev, sw, () => none);
    const bad = { start: [] as string[], old: [] as string[], more: [] as string[], back: [] as string[], fresh: [] as string[], path: [] as string[], passive: [] as string[], rail: [] as string[] };
    for (const [name, d] of DIRS) {
      const size = (j: ReturnType<typeof ride>) => (d.x ? j.spin * d.x : j.flip * -d.y);
      const till = (n: number) => ride(dev, sw, (t, z) => (z > -4 && t < n ? d : none));
      const short = till(18), more = till(d.x ? 45 : 24), rev = ride(dev, sw, (t, z) => (z <= -4 ? none : t < 15 ? d : t < 40 ? { x: -d.x, y: -d.y } : none));
      // Turning on the step that pops.
      if (short.first !== 0 || size(short) <= 0) bad.start.push(`${name} step ${short.first}`);
      if (size(more) < (d.x ? 340 : 340) || size(more) < size(short) - 5 || more.bails) bad.more.push(`${name} ${fmt(size(more), 0)}`);
      if (rev.back > -2 || rev.jolt > 8) bad.back.push(`${name} ${fmt(rev.back)}`);
      if ([short, more, rev].some((j) => Math.abs(j.top - plain.top) > 0.02 || j.jolt > 9)) bad.path.push(name);
      // Pushed 12 steps into the air: turning on the step that reads it.
      const fresh = ride(dev, sw, (t) => (t >= 12 && t < 30 ? d : none));
      if (fresh.first !== 12) bad.fresh.push(`${name} step ${fresh.first - 12}`);
      // However long it was held before JUMP: 2 s of tuck, brake or carve, then a pop, still turns at once.
      const old = ride(dev, sw, (t) => (t < (d.x ? 30 : 24) ? d : none), { long: true });
      if (old.first !== 0 || size(old) < 170 || old.bails) bad.old.push(`${name} step ${old.first}, ${fmt(size(old), 0)}`);
      // Riding: held for 2 s and over the edge with no JUMP; let go before the pop.
      for (const [how, j] of [
        ['no JUMP', ride(dev, sw, () => d, { pop: false, long: true })],
        ['let go before the pop', ride(dev, sw, (t, z) => (t < 0 && z > -4 && z < -1.5 ? d : none))],
      ] as const) if (!still(j) || j.bails) bad.passive.push(`${name} ${how}`);
      if (d.y && !still(ride(dev, sw, (t, z) => (t >= 0 || z > -4 ? d : none), { rail: true }))) bad.rail.push(name);
    }
    const say = (b: string[]) => (b.length ? `: ${b.join(', ')}` : '');
    check(!bad.start.length, `${who}: a direction held through the pop turns on the step that pops${say(bad.start)}`);
    check(!bad.old.length, `${who}: so does one held for 2 s before JUMP${say(bad.old)}`);
    check(!bad.fresh.length, `${who}: a push in the air turns on the same step${say(bad.fresh)}`);
    check(!bad.more.length, `${who}: held longer turns further, no wipeout${say(bad.more)}`);
    check(!bad.back.length, `${who}: pushed the other way the turn slows, stops and reverses, no snap${say(bad.back)}`);
    check(!bad.path.length, `${who}: the same height as the jump with nothing held${say(bad.path)}`);
    check(!bad.passive.length, `${who}: carves, tucks and brakes held over a lip without JUMP, and pushes let go before a pop, never turn or score${say(bad.passive)}`);
    check(!bad.rail.length, `${who}: up or down held into a rail doesn't flip${say(bad.rail)}`);
  }

  // Exercise the same input ramps and smoothing on metal as in play.
  // Keyboard steering ramps up before smoothing, so it takes a longer push.
  for (const dev of ['keys', 'pad', 'touch'] as const) {
    for (const [move, dir, hold] of [
      ['quarter', DIRS[0][1], dev === 'keys' ? 18 : 10],
      ['spin', DIRS[1][1], 45],
      ['nose', DIRS[2][1], 30],
      ['tail', DIRS[3][1], 30],
    ] as const) {
      const { world, r } = slope(0), set = player(dev), names: string[] = [];
      r.rails = [{ a: new THREE.Vector3(0, .6, 2), b: new THREE.Vector3(0, .6, 24), halfWidth: .08, kind: 'rail' }];
      r.spawn(new THREE.Vector3(0, 2.3, 0), 0);
      r.rigidBody!.setLinvel({ x: 0, y: 0, z: 9 }, true);
      r.onGrind = name => names.push(name);
      let exitYaw = 0, exited = false, landed = false;
      for (let i = 0; i < 300; i++) {
        const looking = dev === 'touch' && move === 'nose' && i === 32;
        step(world, r, set(i >= 40 && i < 40 + hold ? dir : none, false, looking ? 'look' : ''));
        if (names.length && !exited && r.state === 'air') {
          exitYaw = r.yaw;
          exited = true;
        }
        if (exited && r.state !== 'air') { landed = r.state === 'ride'; break; }
      }
      const sequence = names.join(' / ');
      const ok = move === 'quarter' ? sequence === '50-50 / Boardslide' && Math.abs(exitYaw + Math.PI / 2) < .05
        : move === 'spin' ? names.at(-1) === '270 to Boardslide' && Math.abs(exitYaw - 1.5 * Math.PI) < .05
        : sequence === (move === 'nose' ? '50-50 / Nose press / 50-50' : '50-50 / Tail press / 50-50');
      check(ok && landed, dev + ' rail ' + move + ': ' + sequence + ', landing ' + r.state + ', exit yaw ' + fmt(exitYaw));
      world.free();
    }
  }

  // ---------------------------------------------------------------- 22. two thumbs: the left stick, JUMP and the ACTION stick
  console.log('\n# 22. Two thumbs: ACTION slides on the snow and grabs in the air, both sticks butter, nothing happens by accident');
  /** What the two thumbs do this step. `act`: null = lifted, else the right thumb's offset. */
  type Hands = { left?: Dir; act?: Dir | null; jump?: boolean; cancel?: boolean };
  type Seen = { t: number; z: number; air: number; r: RiderT; state: string };
  let resetNow: (() => void) | null = null;
  const hands = () => {
    page.clear();
    pad = null;
    const ids = new Map<string, ReturnType<typeof element>>();
    doc.getElementById = (id: string) => { if (!ids.has(id)) ids.set(id, { ...element(), clientWidth: 98 }); return ids.get(id); };
    doc.body = element();
    doc.createElement = element;
    const canvas = element(), input = new Input(canvas as never), out: Partial<RideInput> = {};
    resetNow = () => input.resetTouch();
    let thumb = false, act = false, jumping = false, stamp = 0;
    return { input, set(h: Hands, state: string) {
      const left = h.left ?? none, any = !!(left.x || left.y), at = { pointerId: 1, pointerType: 'touch', clientX: 200 + left.x * 62, clientY: 200 + left.y * 62 };
      if (any && !thumb) fire(canvas.on, 'pointerdown', { ...at, clientX: 200, clientY: 200 });
      if (any) fire(page, 'pointermove', at); else if (thumb) fire(page, 'pointerup', at);
      thumb = any;
      const btn = ids.get('actionBtn')!.on, a = h.act ?? null, mine = { timeStamp: stamp += DT * 1000, pointerId: 2, pointerType: 'touch', clientX: 700 + (a?.x ?? 0) * 45, clientY: 300 + (a?.y ?? 0) * 45 };
      if (h.cancel && act) { fire(btn, 'pointercancel', mine); act = false; }
      else {
        if (a && !act) fire(btn, 'pointerdown', { ...mine, clientX: 700, clientY: 300 });
        if (a) fire(btn, 'pointermove', mine); else if (act) fire(btn, 'pointerup', mine);
        act = !!a;
      }
      if (!!h.jump !== jumping) fire(ids.get('jumpBtn')!.on, h.jump ? 'pointerdown' : 'pointerup', { pointerId: 3, pointerType: 'touch' });
      jumping = !!h.jump;
      input.where = state === 'air' ? 'air' : state === 'grind' ? 'metal' : state === 'bail' ? 'off' : 'snow';
      input.update(DT);
      return Object.assign(out, { steer: input.steer, tuck: input.tuck, brake: input.brake, airX: input.airX, airY: input.airY, jump: input.jumpBuffer.step(input.jump), grab: input.grab, drift: input.drift, butter: input.butter, pick: input.pick });
    } };
  };
  /** A whole ride. World: an even slope, or section 21's run-in that breaks into a steep one (`edge`), with a rail if asked. */
  const thumbs = (what: (s: Seen) => Hands, { secs = 4, edge = false, sw = false, rail = false, v = 12, on = 12 } = {}) => {
    let world: RAPIER.World, r: RiderT;
    if (edge) {
      world = new RAPIER.World({ x: 0, y: -G, z: 0 });
      world.timestep = DT;
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (34 * Math.PI) / 180), c = new THREE.Vector3(0, -0.5, 200).applyQuaternion(q);
      world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.5, 20).setTranslation(0, -0.5, -20).setFriction(0.05));
      world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.5, 200).setTranslation(c.x, c.y, c.z).setRotation(q).setFriction(0.05));
      r = new Rider(new THREE.Scene(), world, RAPIER);
      if (rail) r.rails = [{ a: new THREE.Vector3(0, 0, 11), b: new THREE.Vector3(0, -3, 19), halfWidth: 0.05, kind: 'rail' }] as never;
      r.spawn(new THREE.Vector3(0, 0.9, -11), sw ? Math.PI : 0);
      for (let i = 0; i < 20; i++) { step(world, r, {}); r.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true); r.yaw = sw ? Math.PI : 0; }
      r.rigidBody!.setLinvel({ x: 0, y: 0, z: 12 }, true);
    } else {
      ({ world, r } = slope(on));
      const a = (on * Math.PI) / 180;
      r.yaw = sw ? Math.PI : 0;
      r.rigidBody!.setLinvel({ x: 0, y: -v * Math.sin(a), z: v * Math.cos(a) }, true);
    }
    const h = hands(), rr = r as unknown as { spinAccum: number; flipAccum: number; butter: number; grab: string | null; slip: number; loose: number };
    const j = { both: 0, lateGrip: 0, deckLift: 0, bails: 0, pops: 0, air: 0, slip: 0, left: 0, right: 0, tricks: [] as string[], grabs: new Set<string>(), drift: 0, rides: 0, speed: 0, trace: '', path: 0, late: 0, jolt: 0, modes: [] as string[] };
    r.onBail = () => { j.bails++; };
    r.onPop = () => { j.pops++; };
    r.onTrick = (t) => { j.tricks.push(t.name); };
    let air = 0, was = r.speed;
    for (let i = 0; i < secs / DT; i++) {
      const inp = h.set(what({ t: i * DT, z: r.position.z, air, r, state: r.state }), r.state);
      step(world, r, inp);
      air = r.state === 'air' ? air + 1 : 0;
      if (r.state === 'air') { j.air++; j.trace += `${rr.spinAccum.toFixed(5)},${rr.flipAccum.toFixed(5)};`; }
      if (r.state === 'ride') { j.rides++; if (inp.drift) j.drift++; j.slip = Math.max(j.slip, Math.asin(Math.min(1, rr.slip / Math.max(1, r.speed)))); if (i > 10) j.jolt = Math.max(j.jolt, Math.abs(r.speed - was)); }
      was = r.speed;
      j.left = Math.max(j.left, -rr.butter); j.right = Math.max(j.right, rr.butter);
      if (rr.grab) j.grabs.add(rr.grab);
      const m2 = r.model;
      if (Math.min(...m2.contact) > 0.99) j.both++;
      if (r.state !== 'air' && m2.lastPose?.second) {
        if (Math.max(...m2.contact)) j.lateGrip++;
        j.deckLift = Math.max(j.deckLift, m2.board.position.y);
      }
      j.speed = r.speed;
      const m = (h.input as unknown as { shownMode: string }).shownMode;
      if (j.modes[j.modes.length - 1] !== m) j.modes.push(m);
    }
    world.free();
    return { ...j, input: h.input };
  };
  const mid: Dir = { x: 0, y: 0 }, R: Dir = { x: 1, y: 0 }, L: Dir = { x: -1, y: 0 }, U: Dir = { x: 0, y: -1 }, D: Dir = { x: 0, y: 1 };
  const calm = (j: ReturnType<typeof thumbs>) => !j.bails && !j.pops && !j.left && !j.right && !j.grabs.size && !j.tricks.length;
  const weave = (n: number) => (s: Seen): Dir => ({ x: (Math.floor(s.t / 0.7) % 2 ? -1 : 1) * n, y: 0 });
  for (const sw of [false, true]) {
    const who = sw ? 'switch' : 'regular', bad: string[] = [];
    let least = 9, most = 0, lost = 0;
    for (const v of [5, 12, 18]) for (const on of [6, 14, 22]) for (const n of [0.5, 0.8, 1]) {
      const steer = weave(n), carve = thumbs((s) => ({ left: steer(s) }), { sw, v, on });
      // The right thumb rests, and wobbles a little.
      const slide = thumbs((s) => ({ left: steer(s), act: s.t > 0.2 && s.t < 3.3 ? { x: 0.25 * Math.sin(s.t * 5), y: 0.2 * Math.cos(s.t * 3) } : null }), { sw, v, on });
      if (!calm(slide)) bad.push(`${v} m/s ${on}° ${n}: ${slide.tricks.join('+') || 'wipeout, pop or butter'}`);
      if (v > 5 && n > 0.5) least = Math.min(least, slide.slip / carve.slip);
      most = Math.max(most, slide.jolt); lost = Math.max(lost, carve.speed - slide.speed);
    }
    check(!bad.length, `${who}: ACTION held with a resting thumb never butters, pops or crashes, however hard the left stick steers (27 rides)${bad.length ? ': ' + bad.join(', ') : ''}`);
    check(least > 2, `${who}: it slides: the board is at least ${fmt(least)} times as far across its path as in a carve`);
    check(most < 0.25 && lost < 1.5, `${who}: no jolt in or out of a slide (${fmt(most, 2)} m/s a step at most), and it is no brake (${fmt(lost)} m/s slower than carving at most)`);
    const pair = (left: Dir, act: Dir | null, hold = 1.3) => thumbs((s) => (s.t > 0.4 && s.t < 0.4 + hold ? { left, act } : {}), { sw });
    const into = pair(R, L), out = pair(L, R);
    check(into.right > 1.5 && !into.left && /butter/.test(into.tricks.join()) && !into.bails && !into.pops, `${who}: both sticks in: a butter to the right (${into.tricks.join(' + ')})`);
    check(out.left > 1.5 && !out.right && /butter/.test(out.tricks.join()) && !out.bails && !out.pops, `${who}: both sticks out: a butter to the left (${out.tricks.join(' + ')})`);
    const quick = pair(R, L, 0.12);
    check(calm(quick), `${who}: a brush of 0.12 s is not a butter`);
    const not = ([['both right', R, R], ['both left', L, L], ['right thumb alone', none, L], ['left stick alone', R, null], ['both up', U, U], ['up and down', U, D], ['right thumb up', R, U], ['a weak push', R, { x: -0.4, y: 0 }]] as [string, Dir, Dir | null][]).filter(([, a, b]) => !calm(pair(a, b)));
    check(!not.length, `${who}: any other pair of pushes is only a slide or a carve${not.length ? ': ' + not.map((n) => n[0]).join(', ') : ''}`);
    const turnBack = thumbs((s) => (s.t < 0.4 ? {} : s.t < 1.2 ? { left: R, act: L } : s.t < 3 ? { left: L, act: R } : {}), { sw, secs: 5 });
    check(turnBack.right > 1 && turnBack.left > 1 && !turnBack.bails, `${who}: from in to out the butter turns back the other way`);
  }
  const brakeSlide = thumbs((s) => (s.t < 1.5 ? { left: D, act: mid } : {})), slideTap = thumbs((s) => ({ act: s.t > 1 && s.t < 1.1 ? U : null }));
  check(calm(brakeSlide) && calm(slideTap), 'ACTION never pops: let go with the left stick down, or flicked up');
  const cut = thumbs((s) => (s.t < 1.2 ? { left: R, act: L } : { cancel: true }));
  check(!cut.pops && !cut.bails && cut.input.action.held === false && cut.tricks.length <= 1, 'a cancelled touch ends the butter like letting go');
  const reset = thumbs((s) => { if (s.t > 1 && s.t < 1.05) resetNow?.(); return s.t < 1 ? { act: mid, left: R } : {}; });
  check(calm(reset), 'so does the pause menu or a turned phone');

  // Off the edge with a full JUMP. The left thumb spins or flips on its own, the right thumb picks.
  const jumpOff = (z: number) => z > -9 && z < -0.5;
  const NAMES: [string, Dir][] = [['Indy', mid], ['Nose grab', U], ['Tail grab', D], ['Melon', R], ['Stalefish', L]];
  for (const [name, left, till] of [['a left spin', L, 40], ['a right spin', R, 40], ['a front flip', U, 24], ['a back flip', D, 24], ['no turn', none, 0]] as [string, Dir, number][]) {
    const leftNow = (s: Seen) => (s.z > -4 && s.air < till ? left : none);
    const plain = thumbs((s) => ({ left: leftNow(s), jump: !s.air && jumpOff(s.z) }), { edge: true });
    const wrong: string[] = [];
    for (const [grab, d] of NAMES) {
      const j = thumbs((s) => ({ left: leftNow(s), jump: !s.air && jumpOff(s.z), act: s.air > 14 && s.air < 50 ? d : null }), { edge: true });
      if (j.grabs.size !== 1 || !j.grabs.has(grab)) wrong.push(`${grab}: ${[...j.grabs].join('+') || 'none'}`);
      if (j.trace !== plain.trace) wrong.push(`${grab} changed the turn`);
      if (j.bails !== plain.bails) wrong.push(`${grab} wipeout`);
    }
    const all = thumbs((s) => ({ left: leftNow(s), jump: !s.air && jumpOff(s.z), act: s.air > 14 && s.air < 64 ? NAMES[Math.min(4, Math.floor((s.air - 14) / 10))][1] : null }), { edge: true });
    if (all.grabs.size !== 5 || all.trace !== plain.trace) wrong.push(`all in one air: ${[...all.grabs].join('+')}`);
    check(!wrong.length, `during ${name}: each direction gives its own grab, and the turn is the same to 0.00001 rad with or without it${wrong.length ? ': ' + wrong.join(', ') : ''}`);
  }
  // Two hands are an explicit choice. Neither the first tap nor a cancelled
  // one can turn a later single hold into a two-hand grab.
  for (const sw of [false, true]) for (const rail of [false, true]) {
    const opts = { sw, rail, edge: true, secs: 3 };
    const flight = (tap: boolean, cancel = false, wait = 16) => {
      let held = false;
      return thumbs(s => {
        held ||= s.air >= wait;
        return { jump: !s.air && jumpOff(s.z), act: held || (tap && s.air >= 9 && s.air < 12) ? mid : null, cancel: cancel && s.air === 12 };
      }, opts);
    };
    const pair = flight(true), solo = flight(false);
    check(pair.both > 2 && !solo.both && !pair.lateGrip && pair.deckLift < 0.02 && !pair.drift && !pair.left && !pair.right
      && pair.grabs.size === 1 && pair.grabs.has('Indy') && pair.bails === solo.bails && pair.trace === solo.trace
      && pair.tricks.join() === solo.tricks.join(), `${sw ? 'switch' : 'regular'} two hands for ${pair.both} steps, clear on ${rail ? 'metal' : 'snow'} (deck ${fmt(100 * pair.deckLift, 1)} cm), one Indy and the same turn`);
    if (!sw && !rail) check(!flight(true, true).both && !flight(true, false, 34).both, 'a cancelled or expired ACTION tap leaves the next hold single');
  }
  {
    const { input } = hands();
    input.where = 'air';
    const key = (code: string, pressed: boolean) => {
      fire(page, pressed ? 'keydown' : 'keyup', { code, repeat: false, target: null });
      input.update(DT);
      return input.pick;
    };
    key('KeyD', true);
    key('KeyW', true);
    for (const [code, pick] of [['KeyK', 'indy'], ['ShiftLeft', 'indy'], ['KeyI', 'nose'], ['KeyJ', 'stale'], ['KeyL', 'melon'], ['Comma', 'tail'], ['KeyU', 'double']]) {
      check(key(code, true) === pick && input.grab && input.airX === 1 && input.airY === 1
        && !key(code, false) && !input.grab, `${code} selects ${pick} during a held spin and flip`);
    }
    key('KeyW', false);
    key('KeyD', false);
    pad = { axes: [-1, 0, 0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })) };
    const button = (i: number, held: boolean) => {
      pad!.buttons[i].pressed = held;
      input.update(DT);
      return input.pick;
    };
    for (const trigger of [6, 7]) {
      pad.buttons[trigger].value = 1;
      input.update(DT);
      check(input.airY === 0 && (trigger === 6 ? input.brake : input.tuck) === 1, 'full trigger changes speed without flip input');
      pad.buttons[trigger].value = 0;
    }
    button(4, true);
    check(input.drift && !input.grab && !input.jump, 'LB slides without a grab or jump');
    button(4, false);
    button(9, true);
    check(input.consume('menu') && !input.consume('restart') && !input.drift, 'Start opens the menu without restarting');
    button(9, false);
    check(button(5, true) === 'indy' && input.airX === -1, 'RB selects Indy independently of a left spin');
    pad.axes[2] = 1;
    check(button(5, true) === 'melon' && input.airX === -1 && !input.takeLook()[0]
      && !button(5, false) && !input.takeLook()[0], 'right stick selects Melon through a left spin without moving the camera');
    pad.axes[2] = 0;
    check(button(3, true) === 'double' && !button(3, false) && button(2, true) === 'indy'
      && !button(2, false) && !input.grab, 'Y holds a two-hand Indy and X holds a single');
    pad.axes[2] = -1;
    input.update(DT);
    check(input.takeLook()[0] > 0, 'right stick looks again after centring');
  }
  // Held through a change of ground.
  const lip = (act: (s: Seen) => Dir | null, o = {}) => thumbs((s) => ({ act: act(s) }), { edge: true, secs: 3, ...o });
  const flown = thumbs(() => ({}), { edge: true, secs: 3 });
  check(flown.air > 10, `(the edge gives ${flown.air} steps in the air without a pop)`);
  check(!lip(() => mid).grabs.size && !lip(() => L).grabs.size && !lip((s) => (s.air ? mid : L)).grabs.size, 'a slide or a pushed thumb held over a lip never grabs, nor does centring it');
  const chosen = lip((s) => (s.air > 14 ? U : mid));
  check(chosen.grabs.size === 1 && chosen.grabs.has('Nose grab'), 'centred, then pushed up in the air: a Nose grab, without lifting');
  const over = thumbs((s) => ({ left: L, act: s.air ? mid : R, }), { edge: true, secs: 3 });
  check(!over.grabs.size && !over.bails, 'a butter held over a lip never grabs');
  // Sliding off the edge and lifting in the air lands exactly like the same flight without it (steering is off, so the paths match).
  const plainDown = lip(() => null), slidOff = lip((s) => (s.air < 5 && s.z < 2 ? mid : null));
  check(plainDown.trace === slidOff.trace && Math.abs(plainDown.speed - slidOff.speed) < 0.001, `a slide let go in the air leaves the landing as it was (${fmt(plainDown.speed, 5)} and ${fmt(slidOff.speed, 5)} m/s after it)`);
  let landed = 0;
  const held = lip((s) => { if (landed || (s.state === 'ride' && s.z > 2)) landed++; return s.air > 12 || landed ? (landed && s.air ? mid : D) : null; });
  check(held.grabs.has('Tail grab') && !held.drift && held.modes.includes('spent') && !held.bails, 'a grab held down to the snow does not slide or butter');
  let down = 0;
  const again = lip((s) => { if (down || (s.state === 'ride' && s.z > 2)) down++; return s.air > 12 || (down && (down < 20 || down > 30)) ? mid : null; }, { secs: 4 });
  check(again.drift > 5, 'lifted and pressed again, it slides');
  let early = false;
  const soon = lip((s) => { early ||= s.air > flown.air - 8; return early ? mid : null; });
  check(soon.drift > 20 && !soon.bails, 'pressed just before landing, it slides once down');
  let metal = 0;
  const onRail = thumbs((s) => { if (s.state === 'grind') metal++; return { jump: !s.air && jumpOff(s.z), act: s.air > 12 || metal ? U : null }; }, { edge: true, rail: true, secs: 3 });
  const railAlone = thumbs((s) => ({ jump: !s.air && jumpOff(s.z) }), { edge: true, rail: true, secs: 3 });
  check(metal > 5 && onRail.grabs.size === 1 && !onRail.left && !onRail.right && !onRail.drift && onRail.modes.includes('spent') && onRail.bails === railAlone.bails, `a grab held onto a rail lets the rail catch (${metal} steps), and does nothing after it`);
  let caught = 0;
  const offRail = thumbs((s) => { if (s.state === 'grind') caught++; return { jump: !s.air && jumpOff(s.z), act: caught ? L : null }; }, { edge: true, rail: true, secs: 3 });
  check(caught > 5 && !offRail.grabs.size && !offRail.drift, 'ACTION pressed on a rail does nothing there, off its end or on the snow');
  // JUMP's charge and height don't care about the other thumb.
  const top = (act: boolean) => { let y = -99, y0 = 0; thumbs((s) => { if (!s.air) y0 = s.r.position.y; else y = Math.max(y, s.r.position.y - y0); return { jump: s.t > 0.3 && s.t < 1.1, act: act && s.t < 1.3 ? mid : null }; }, { on: 0.5, v: 8, secs: 2.5 }); return y; };
  check(Math.abs(top(true) - top(false)) < 0.02, `three fingers: a full JUMP while sliding goes as high as without (${fmt(top(true), 2)} m, ${fmt(top(false), 2)} m)`);
  Object.assign(doc, keepDoc);
}
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll controls checks passed');
process.exit(failures ? 1 : 0);
