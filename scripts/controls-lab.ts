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
type V2 = { x: number; y: number };
type RideInput = { drift?: boolean; driftPop?: boolean; steer: number; tuck: number; brake: number; jump: boolean; grab: boolean; trick?: V2 | null; trickHold?: boolean; stickWindUp?: boolean; flick?: V2 | null; holdX?: number; holdY?: number };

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
  const trial = (stickWindUp: boolean, inp: (i: number) => Partial<RideInput>) => {
    const { world, r } = slope(8);
    r.rigidBody!.setLinvel({ x: 0, y: -1.1, z: 8 }, true);
    const tricks: string[] = [];
    r.onTrick = (t) => tricks.push(`${t.name || '-'} (${t.landing}, ${t.spinDeg}°, ${t.flips} flips)`);
    const rr = r as unknown as { flipAccum: number; spinAccum: number };
    let maxFlip = 0, maxSpin = 0;
    for (let i = 0; i < 150; i++) {
      step(world, r, { stickWindUp, ...inp(i) });
      maxFlip = Math.max(maxFlip, Math.abs(rr.flipAccum));
      maxSpin = Math.max(maxSpin, Math.abs(rr.spinAccum));
    }
    return { tricks, maxFlip, maxSpin };
  };
  // Phone: holding JUMP while pushing the stick up (tuck) toward a jump, then popping.
  const a = trial(false, (i) => ({ jump: i < 40, tuck: i < 40 ? 1 : 0 }));
  check(a.maxFlip < 0.2, `phone: hold JUMP + stick up, pop: no flip (most flip ${fmt(deg(a.maxFlip), 0)}°) ${a.tricks.join(', ')}`);
  // A brief brush of the stick sideways while loading winds nothing up.
  const b = trial(true, (i) => ({ jump: i < 40, steer: i > 30 && i < 37 ? 0.8 : 0 }));
  check(b.maxSpin < 0.6, `hold JUMP + 0.1 s brush of the stick sideways, pop: no spin wound up (most ${fmt(deg(b.maxSpin), 0)}°)`);
  // Pushing up (slowly) while loading is a nose press, never a flip, on any device.
  const c = trial(true, (i) => ({ jump: i < 40, tuck: i > 20 && i < 26 ? 1 : 0 }));
  check(c.maxFlip < 0.2, `keyboard: 0.1 s brush of W while loading: no flip (most ${fmt(deg(c.maxFlip), 0)}°)`);
  const d = trial(true, (i) => ({ jump: i < 40, tuck: i > 10 && i < 40 ? 1 : 0 }));
  check(d.maxFlip < 0.2, `hold JUMP + hold the stick up 0.5 s: a nose press, no flip (most ${fmt(deg(d.maxFlip), 0)}°)`);
}

// ---------------------------------------------------------------- 8. swipe tricks
console.log('\n# 8. Swipe tricks (rider input path; touch no longer produces these)');
{
  type Rec = { name: string; landing: string; spinDeg: number; flips: number; ground?: boolean };
  /** Ride (or start `airH` m up in the air) and feed inputs; collect tricks and what the pop loaded. */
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
    const rr = r as unknown as { autoSpin: number; autoFlip: number };
    let pops = 0, wasAir = airH > 0, loaded = { spin: 0, flip: 0 };
    for (let i = 0; i < secs * 60; i++) {
      step(world, r, { stickWindUp: false, ...inp(i, r) });
      if (r.state === 'air' && !wasAir) { pops++; loaded = { spin: rr.autoSpin, flip: rr.autoFlip }; }
      wasAir = r.state === 'air';
    }
    return { tricks, pops, loaded };
  };
  const show = (t: Rec[]) => t.map((x) => `${x.name || '-'} (${x.landing}, ${x.spinDeg}°, ${x.flips} flip)`).join(', ') || 'none';
  const deg0 = (r: number) => Math.round((r * 180) / Math.PI);
  // On the snow: a sideways swipe ollies straight into a 180 that way.
  const a = trial((i) => ({ trick: i === 20 ? { x: 1, y: 0 } : null, trickHold: i >= 20 && i < 23 }));
  check(a.pops === 1 && deg0(a.loaded.spin) === 180 && a.loaded.flip === 0, `swipe right on the snow: ${a.pops} ollie, loads a ${deg0(a.loaded.spin)} (flip ${deg0(a.loaded.flip)}°)`);
  // Holding JUMP: two left swipes load a 360 the other way, fired by the pop.
  const b = trial((i) => ({ jump: i >= 10 && i < 50, trick: i === 20 || i === 30 ? { x: -1, y: 0 } : null, trickHold: (i >= 20 && i < 23) || (i >= 30 && i < 33) }));
  check(b.pops === 1 && deg0(b.loaded.spin) === -360, `hold JUMP + two left swipes: one pop, loads ${deg0(b.loaded.spin)}°`);
  // Down swipe while holding JUMP loads a back flip; no swipe loads nothing.
  const c = trial((i) => ({ jump: i >= 10 && i < 50, trick: i === 25 ? { x: 0, y: 1 } : null, trickHold: i >= 25 && i < 28 }));
  check(c.loaded.flip < -6 && c.loaded.spin === 0, `hold JUMP + swipe down: loads a back flip (${deg0(c.loaded.flip)}°)`);
  const n = trial((i) => ({ jump: i >= 10 && i < 50 }));
  check(n.pops === 1 && n.loaded.flip === 0 && n.loaded.spin === 0, 'hold JUMP, no swipe: a plain ollie');
  // DRIFT and steer turn the board on the snow: scoring must know it never left the ground.
  const onSnow = trial((i) => ({ drift: i >= 10 && i < 58, steer: i >= 10 && i < 58 ? 1 : 0 }));
  check(onSnow.pops === 0 && onSnow.tricks.length === 1 && !!onSnow.tricks[0].ground && / butter 180$/.test(onSnow.tricks[0].name), `DRIFT + steer: a trick on the snow, ${show(onSnow.tricks)}`);
  // In the air (flips take about a second, so start 9 m up): swipe up = front flip, landed.
  const d = trial((i) => ({ trick: i === 4 ? { x: 0, y: -1 } : null, trickHold: i >= 4 && i < 7 }), 9);
  check(d.tricks.length === 1 && d.tricks[0].flips === 1 && !d.tricks[0].ground && d.tricks[0].landing !== 'bail', `swipe up in the air: ${show(d.tricks)}`);
  // Diagonal = spin and flip together.
  const e = trial((i) => ({ trick: i === 4 ? { x: 0.7, y: 0.7 } : null, trickHold: i >= 4 && i < 7 }), 10);
  check(e.tricks.length === 1 && e.tricks[0].flips === 1 && Math.abs(e.tricks[0].spinDeg) >= 180 && e.tricks[0].landing !== 'bail', `diagonal swipe in the air: ${show(e.tricks)}`);
  // Swipe right and keep the finger down: keeps spinning past a 180 (a 360 takes ~1.6 s of air).
  const f = trial((i) => ({ trick: i === 4 ? { x: 1, y: 0 } : null, trickHold: i >= 4 && i < 80 }), 16);
  check(f.tricks.length === 1 && Math.abs(f.tricks[0].spinDeg) >= 360, `swipe right and hold in the air: ${show(f.tricks)} (a 16 m drop: the landing itself is too hard to ride)`);
  // A quick swipe and lift: just the one 180.
  const g = trial((i) => ({ trick: i === 4 ? { x: 1, y: 0 } : null, trickHold: i >= 4 && i < 7 }), 5);
  check(g.tricks.length === 1 && Math.abs(g.tricks[0].spinDeg) === 180, `quick swipe right in the air: ${show(g.tricks)} (one gesture, one trick)`);
  // No swipe in the air: nothing.
  const h = trial(() => ({}), 3.5);
  check(h.tricks.every((t) => !t.spinDeg && !t.flips), `no input in the air: ${show(h.tricks)}`);
}

// ---------------------------------------------------------------- 9. swipe vs camera drag
console.log('\n# 9. Swipe classifier (pure): a flick vs a slow drag. Touch no longer sends swipes as tricks; the right side only looks around');
{
  const { DriftSwipe } = await import('../src/input/touchStick');
  const swipe = new DriftSwipe();
  swipe.start(0, 0);
  check(!swipe.move(40,-31) && !swipe.move(0,-12), 'DRIFT ignores lateral movement and jitter');
  check(swipe.move(4,-35) && !swipe.move(0,-90), 'DRIFT fires once while swiping up');
  swipe.start(0,0);
  check(!swipe.move(0,20) && swipe.move(0,-15), 'down then up still works');
  const { classifySwipe } = await import('../src/input/touchStick');
  check(classifySwipe(40, 120) === 'trick', 'a 40 px flick in 120 ms is a trick');
  check(classifySwipe(40, 400) === 'look', 'the same distance over 400 ms is a camera drag');
  check(classifySwipe(10, 100) === 'wait', 'a small early movement waits to see which it is');
}

// ---------------------------------------------------------------- 10. the stick is the trick control
console.log('\n# 10. Stick tricks: flicks, free air rotation, butters and presses');
{
  const { FlickDetector } = await import('../src/input/touchStick');
  const fd = new FlickDetector();
  const feed = (xs: number[], ys?: number[]) => xs.filter((x, i) => fd.feed(x, ys ? ys[i] : 0, DT)).length;
  fd.reset();
  const quick = feed([0, 0.3, 0.7, 1, 1, 1, 1, 1, 1, 1]);
  fd.reset();
  const slow = feed(Array.from({ length: 30 }, (_, i) => Math.min(1, i / 24)));
  fd.reset();
  const again = feed([0, 1, 1, 0.5, 0.1, 0, 1, 1]);
  fd.reset();
  const carveHeld = feed([...Array(20).fill(0.6), 1, 1]);
  check(quick === 1 && slow === 0 && again === 2 && carveHeld === 0,
    `flick spotting: quick push = ${quick} flick, slow 0.4 s push = ${slow}, flick-centre-flick = ${again}, carve then push to the edge = ${carveHeld}`);
  fd.reset();
  const kb = feed([1, 1, 1]);
  check(kb === 1 && fd.dir.x === 1, 'a key press (instant full lock) counts as a flick');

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
    const rr = r as unknown as { autoSpin: number; autoFlip: number; spinAccum: number; flipAccum: number; spinVel: number; butter: number; yaw: number };
    let pops = 0, wasAir = airH > 0, loaded = { spin: 0, flip: 0 }, maxSpin = 0, minSpinVel = 0, maxSpinVel = 0;
    for (let i = 0; i < (opts.secs ?? 3) * 60; i++) {
      step(world, r, inp(i, r));
      if (r.state === 'air' && !wasAir) { pops++; loaded = { spin: rr.autoSpin, flip: rr.autoFlip }; }
      wasAir = r.state === 'air';
      maxSpin = Math.max(maxSpin, Math.abs(rr.spinAccum));
      minSpinVel = Math.min(minSpinVel, rr.spinVel);
      maxSpinVel = Math.max(maxSpinVel, rr.spinVel);
    }
    return { tricks, pops, loaded, maxSpin, minSpinVel, maxSpinVel, r, rr };
  };
  const d0 = (x: number) => Math.round(deg(x));
  const butterPop = run(i => ({drift: i < 40, steer: i < 28 ? 1 : 0, driftPop: i === 27}));
  check(butterPop.pops === 1 && butterPop.maxSpin > 1 && !butterPop.loaded.flip,
    'swipe while buttering carries rotation into one jump without a flip');
  // Butter with DRIFT: a sideways flick loads a 180, the DRIFT swipe-up pops it.
  const driftSpin = run(i => ({ drift: i < 60, flick: i === 20 ? { x: 1, y: 0 } : null, driftPop: i === 45 }));
  check(driftSpin.pops === 1 && d0(driftSpin.loaded.spin) === 180 && !driftSpin.loaded.flip,
    `DRIFT held + flick sideways, swipe-up pop: loads ${d0(driftSpin.loaded.spin)}° and ${show(driftSpin.tricks)}`);
  // Holding DRIFT and steering alone winds no spin (only the JUMP hold does).
  const driftHold = run(i => ({ drift: i < 60, steer: 1 }));
  check(driftHold.pops === 0 && (driftHold.rr as unknown as { preSpin: number }).preSpin === 0,
    'DRIFT held + steer alone: no spin wound, no pop');
  // Ground: hold JUMP, flick the stick (quick taps of the direction), let go of JUMP.
  const f1 = run((i) => ({ jump: i >= 10 && i < 45, flick: i === 20 ? { x: 1, y: 0 } : null, steer: i >= 20 && i < 23 ? 1 : 0 }));
  check(f1.pops === 1 && d0(f1.loaded.spin) === 180, `hold JUMP + one flick right: loads ${d0(f1.loaded.spin)}° → ${show(f1.tricks)}`);
  const f2 = run((i) => ({ jump: i >= 10 && i < 45, flick: i === 20 || i === 30 ? { x: -1, y: 0 } : null }));
  check(f2.pops === 1 && d0(f2.loaded.spin) === -360, `hold JUMP + two flicks left: loads ${d0(f2.loaded.spin)}°`);
  const f3 = run((i) => ({ jump: i >= 10 && i < 45, flick: i === 25 ? { x: 0, y: -1 } : null }), { slopeDeg: 3, secs: 3 });
  // Flips load on flat snow too (Logen's choice): a flick up loads a front flip and it lands as one.
  check(f3.loaded.flip > 0 && f3.tricks.some((t) => t.flips >= 1),
    `hold JUMP + flick up on flat snow: front flip loaded → ${show(f3.tricks)}`);
  const f4 = run((i) => ({ flick: i === 20 ? { x: 1, y: 0 } : null, steer: i >= 20 && i < 24 ? 1 : 0 }));
  check(f4.pops === 0 && f4.tricks.length === 0, 'flicking the stick while riding without JUMP just steers (no ollie, no trick)');
  // Air: the stick spins you freely. Hold it for a big one, reverse it, flip doubles.
  const a1 = run((i) => ({ steer: i >= 4 && i < 140 ? 1 : 0 }), { airH: 22, secs: 4, speed: 16 });
  check(a1.maxSpin >= Math.PI * 4 - 0.3, `hold the stick right through a big air: ${d0(a1.maxSpin)}° (no one-spin cap) → ${show(a1.tricks)}`);
  const a2 = run((i) => ({ steer: i >= 4 && i < 40 ? 1 : i >= 40 && i < 90 ? -1 : 0 }), { airH: 14, secs: 3, speed: 16 });
  check(a2.maxSpinVel > 3 && a2.minSpinVel < -3, `push right then left in the air: spin reverses (${fmt(a2.maxSpinVel)} → ${fmt(a2.minSpinVel)} rad/s) → ${show(a2.tricks)}`);
  const a3 = run((i) => ({ tuck: i >= 4 && i < 90 ? 1 : 0 }), { airH: 24, secs: 4, speed: 14 });
  check(a3.tricks.some((t) => t.flips >= 2), `hold the stick up through a big air: ${show(a3.tricks)} (doubles allowed)`);
  const a4 = run((i) => ({ steer: i >= 4 && i < 30 ? 1 : 0 }), { airH: 9, secs: 3, speed: 14 });
  check(a4.tricks.length === 1 && a4.tricks[0].spinDeg >= 180 && a4.tricks[0].landing !== 'bail', `a short push in the air then let go: the assist lands it → ${show(a4.tricks)}`);
  // Butters and presses on the snow.
  const b1 = run((i) => ({ jump: i >= 10 && i < 130, steer: i >= 10 && i < 60 ? 1 : 0 }), { secs: 3 });
  // Holding JUMP on snow no longer butters or spins the board (FEEL.groundSpins is off): no ground spin from a hold.
  check(b1.pops === 1 && !b1.tricks.some((t) => /butter/.test(t.name)), `hold JUMP + stick over, let the stick go: no ground butter, one ordinary pop → ${show(b1.tricks)}`);
  const b2 = run((i) => ({ jump: i >= 10 && i < 70, tuck: i >= 15 && i < 60 ? 0.7 : 0 }));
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

// ---------------------------------------------------------------- 17. small jumps stay plain; back flick is a back flip
console.log('\n# 17. A quick tap with a sideways thumb move is a plain small jump; a down flick loads a back flip');
{
  const tapRun = (inp: (i: number) => Record<string, unknown>, secs = 2.5) => {
    const { world, r, q } = slope(8);
    const dir = new THREE.Vector3(0, 0, 8).applyQuaternion(q);
    r.rigidBody!.setLinvel({ x: dir.x, y: dir.y, z: dir.z }, true);
    for (let i = 0; i < 10; i++) step(world, r, {});
    const rr = r as unknown as { spinAccum: number; flipAccum: number; autoFlip: number };
    let maxSpin = 0, maxFlip = 0, loadedFlip = 0, wasAir = false;
    for (let i = 0; i < Math.round(secs / DT); i++) {
      step(world, r, { jump: false, grab: false, steer: 0, tuck: 0, brake: 0, ...inp(i) } as never);
      if (r.state === 'air' && !wasAir) loadedFlip = rr.autoFlip;
      wasAir = r.state === 'air';
      maxSpin = Math.max(maxSpin, Math.abs(rr.spinAccum));
      maxFlip = Math.max(maxFlip, Math.abs(rr.flipAccum));
    }
    return { maxSpin, maxFlip, loadedFlip };
  };
  const tapFlick = tapRun((i) => (i >= 10 && i < 13 ? { jump: true, ...(i === 11 ? { flick: { x: 0.6, y: 0 } } : {}) } : {}));
  check(deg(tapFlick.maxSpin) < 5, `a quick tap with a sideways flick stays a small jump: ${fmt(deg(tapFlick.maxSpin), 0)}° of spin`);
  const heldFlick = tapRun((i) => (i >= 10 && i < 45 ? { jump: true, ...(i === 20 ? { flick: { x: 1, y: 0 } } : {}) } : {}));
  check(deg(heldFlick.maxSpin) > 90, `a flick after a hold still spins: ${fmt(deg(heldFlick.maxSpin), 0)}°`);
  const backFlick = tapRun((i) => (i >= 10 && i < 45 ? { jump: true, ...(i === 20 ? { flick: { x: 0, y: 1 } } : {}) } : {}));
  check(backFlick.loadedFlip < 0 && backFlick.maxFlip > Math.PI * 1.5, `a flick down loads a back flip (${fmt(backFlick.loadedFlip / TAU, 0)} turn, ${fmt(deg(backFlick.maxFlip), 0)}°)`);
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

// ---------------------------------------------------------------- 20. a flick loaded on the ground keeps its direction in the air
console.log('\n# 20. A flick loaded on the ground keeps its direction through the flip');
{
  const loadedRun = (flick: { x: number; y: number }, airStick: { tuck: number; brake: number }, ridingSwitch = false) => {
    const { world, r, q } = slope(8);
    const dir = new THREE.Vector3(0, 0, 8).applyQuaternion(q);
    r.rigidBody!.setLinvel({ x: dir.x, y: dir.y, z: dir.z }, true);
    for (let i = 0; i < 10; i++) step(world, r, {});
    if (ridingSwitch) r.yaw = Math.PI;
    const rr = r as unknown as { flipAccum: number; visual: THREE.Object3D };
    let lean = 0;
    for (let i = 0; i < 40; i++) step(world, r, { jump: true, ...(i === 20 ? { flick } : {}) } as never);
    let signedAtMax = 0, maxAbs = 0;
    for (let i = 0; i < 6 * 60 && (r.state !== 'ride' || i < 60); i++) {
      step(world, r, { jump: false, grab: false, steer: 0, ...(r.state === 'air' ? airStick : {}) } as never);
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
      const { lean } = loadedRun({ x: 0, y }, { tuck: 0, brake: 0 }, sw);
      check(-y * lean > 0.7, `${sw ? 'switch' : 'regular'} ${y < 0 ? 'front' : 'back'} flip, lean along travel ${fmt(lean, 2)}`);
    }
  }
  const centred = loadedRun({ x: 0, y: 1 }, { tuck: 0, brake: 0 });
  console.log(`  back flick, stick released in air: ${fmt(centred.signedAtMax / TAU, 2)} turns (${fmt(deg(centred.maxAbs), 0)}°)`);
  check(centred.signedAtMax < -Math.PI * 1.5 && centred.maxAbs > Math.PI * 1.5, `a back flick loaded on the ground stays a back flip with the stick released (${fmt(deg(centred.maxAbs), 0)}°)`);
  const held = loadedRun({ x: 0, y: 1 }, { tuck: 0, brake: 1 });
  console.log(`  back flick, stick held back in air: ${fmt(held.signedAtMax / TAU, 2)} turns (${fmt(deg(held.maxAbs), 0)}°)`);
  check(held.signedAtMax < 0, `holding back in the air keeps the back flip back (${fmt(deg(held.signedAtMax), 0)}°)`);
}

// ---------------------------------------------------------------- held directions
// A direction pushed just before the takeoff, or while JUMP is held, turns the rider like a fresh press in the air.
// Up or down held since long before is a tuck or a brake: it never turns into a flip, JUMP or not.
console.log('\n# Directions held through the takeoff');
{
  /** A flat run-in that breaks into a landing of `steep` degrees: how long the flight is. */
  const ledge = (steep: number) => {
    const world = new RAPIER.World({ x: 0, y: -G, z: 0 });
    world.timestep = DT;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (steep * Math.PI) / 180);
    const c = new THREE.Vector3(0, -0.5, 200).applyQuaternion(q);
    world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.5, 20).setTranslation(0, -0.5, -20).setFriction(0.05));
    world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.5, 200).setTranslation(c.x, c.y, c.z).setRotation(q).setFriction(0.05));
    const r = new Rider(new THREE.Scene(), world, RAPIER);
    r.spawn(new THREE.Vector3(0, 0.9, -8), 0);
    for (let i = 0; i < 20; i++) {
      step(world, r, {});
      r.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
    return { world, r };
  };
  /** `hold(t, z)` is the stick (x right, y down); t is the time in the air, below 0 on the snow; the edge is at z = 0 and comes at 12 m/s. `pop` lets go of JUMP at the edge, held for the last `load` metres. `long` holds the stick for 2 s standing still first. */
  const jump = (hold: (t: number, z: number) => V2, { pop = true, load = 5.4, steep = pop ? 20 : 34, sw = false, long = false, extra = {} as Partial<RideInput> } = {}) => {
    const { world, r } = ledge(steep);
    const rr = r as unknown as { spinAccum: number; flipAccum: number; stance: number };
    if (sw) rr.stance = -1;
    const bails: string[] = [];
    r.onBail = (reason: string) => { bails.push(reason); };
    let air = 0, spin = 0, flip = 0, soon = 0, jolt = 0, was = 0, top = 0;
    if (long) for (let i = 0; i < 120; i++) {
      const h = hold(-1, -99);
      step(world, r, { steer: h.x, tuck: Math.max(0, -h.y), brake: Math.max(0, h.y), holdX: h.x, holdY: h.y });
      r.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
    const y0 = r.position.y;
    for (let i = 0; i < 300; i++) {
      // Same speed at the edge whatever is held: a brake or a carve there would make another jump.
      if (!air) r.rigidBody!.setLinvel({ x: 0, y: r.velocity.y, z: 12 }, true);
      const z = r.position.z, h = hold(air ? air * DT : -1, z);
      step(world, r, { steer: h.x, tuck: Math.max(0, -h.y), brake: Math.max(0, h.y), holdX: h.x, holdY: h.y, jump: pop && !air && z > -0.6 - load && z < -0.6, ...extra });
      if (r.state !== 'air') { if (air > 5) break; continue; }
      air++;
      spin = rr.spinAccum; flip = rr.flipAccum;
      if (air === 15) soon = Math.abs(spin) + Math.abs(flip);
      jolt = Math.max(jolt, Math.abs(spin + flip - was));
      was = spin + flip;
      top = Math.max(top, r.position.y - y0);
    }
    for (let i = 0; i < 40; i++) step(world, r, {});
    return { spin: deg(spin), flip: deg(flip), soon: deg(soon), jolt: deg(jolt), air: air * DT, top, bails: bails.length };
  };
  const none = { x: 0, y: 0 };
  const still = (j: { spin: number; flip: number }) => Math.abs(j.spin) < 1 && Math.abs(j.flip) < 1;
  for (const pop of [true, false]) {
    const plain = jump(() => none, { pop });
    check(still(plain) && !plain.bails, `nothing held, ${pop ? 'popped' : 'no JUMP'}: no turn in ${fmt(plain.air, 2)} s of air`);
  }
  for (const sw of [false, true]) {
    const who = sw ? 'switch' : 'regular';
    for (const [name, h] of [['right', { x: 1, y: 0 }], ['left', { x: -1, y: 0 }], ['up', { x: 0, y: -1 }], ['down', { x: 0, y: 1 }]] as const) {
      const size = (j: { spin: number; flip: number }) => (h.x ? j.spin : j.flip);
      // Pushed 0.2 s before the edge, or 0.3 s into a charge, and held 0.4 s into the air, against the same jump with the direction let go for one step at the edge.
      for (const pop of [true, false]) {
        const from = pop ? -1.8 : -2.4;
        const held = jump((t, z) => ((t < 0 ? z > from : t < 0.4) ? h : none), { sw, pop });
        const press = jump((t, z) => ((t < 0 ? z > from : t > DT * 1.5 && t < 0.4) ? h : none), { sw, pop });
        const what = `${who}, ${name} pushed ${pop ? 'while JUMP is held' : 'just before the edge, no JUMP'}`;
        check(Math.abs(size(held)) > (h.x ? 170 : 340) && Math.sign(size(held)) === Math.sign(size(press)) && !held.bails, `${what}: ${fmt(size(held), 0)}° (a fresh press: ${fmt(size(press), 0)}°), no wipeout`);
        check(held.soon > 20 && held.jolt < 15 && Math.abs(held.air - press.air) < 0.06 && Math.abs(held.top - press.top) < 0.05, `${what}: ${fmt(held.soon, 0)}° after 0.25 s, at most ${fmt(held.jolt, 1)}° in one step, same jump (${fmt(held.air, 2)} and ${fmt(press.air, 2)} s, ${fmt(held.top, 2)} and ${fmt(press.top, 2)} m)`);
      }
      if (h.y) for (const [how, o] of [['no JUMP', { pop: false }], ['a tap of JUMP', { load: 0.5 }], ['a full charge', { load: 9 }]] as const)
        check(still(jump(() => h, { sw, long: true, ...o })), `${who}, ${name} held for 2 s, ${how}: no flip`);
    }
  }
  for (const h of [{ x: 1, y: 0 }, { x: 0, y: -1 }]) {
    const what = h.x ? 'right' : 'up';
    for (const pop of [true, false]) {
      check(still(jump((t, z) => (t < 0 && z > -2.4 && z < -1.2 ? h : none), { pop })), `${what} let go 0.1 s before the edge, ${pop ? 'popped' : 'no JUMP'}: no turn`);
      const part = jump((t, z) => (t >= 0 || z > -2.4 ? { x: h.x * 0.55, y: h.y * 0.55 } : none), { pop, extra: h.x ? { steer: 0.3 } : { tuck: 0.35 } });
      check(still(part), `${what} pushed just over half way (55%), ${pop ? 'popped' : 'no JUMP'}: no turn`);
    }
    const back = jump((t, z) => (t < 0 ? (z > -2.4 ? h : none) : t < 0.25 ? h : { x: -h.x, y: -h.y }), { pop: false });
    check(back.jolt < 15, `${what} held, reversed after 0.25 s: no snap (${fmt(back.jolt, 1)}° in one step at most)`);
  }
  const wave = jump((t, z) => ({ x: 0, y: -0.62 - 0.1 * Math.sin((t < 0 ? z / 12 : t) * 20) }), { long: true, pop: false });
  check(still(wave), 'up held for 2 s by a thumb that wavers around the mark: no flip');
  const low = jump((t, z) => (t >= 0 || z > -1.2 ? { x: 0, y: -1 } : none), { load: 1.5, steep: 0 });
  check(still(low) && !low.bails, `up pushed for a hop too low for any flip (${fmt(low.air, 2)} s): stays a hop, no wipeout`);
  const turned = jump((t, z) => (t < 0 && z <= -1.2 ? none : { x: 0, y: t < 0.2 ? -1 : 1 }), { load: 1.5, steep: 0 });
  check(still(turned) && !turned.bails, `up pushed for that hop, then straight over to down: stays a hop, no wipeout`);
  for (const h of [{ x: 1, y: 0 }, { x: 0, y: -1 }])
    check(still(jump((t, z) => (t < 0 && z > -2.4 ? h : none), { pop: false })), `${h.x ? 'right' : 'up'} let go right at the edge: no turn`);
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
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll controls checks passed');
process.exit(failures ? 1 : 0);
