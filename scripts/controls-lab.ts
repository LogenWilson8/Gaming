/**
 * SEND IT controls lab: checks the stick and jump controls with the real
 * Rider class in Node. Every check prints PASS or FAIL; the script exits
 * non-zero if any fail.
 *
 *   npm run controls:lab
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

// The rider model paints its board graphic on a canvas: give Node a stub.
const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
(globalThis as Record<string, unknown>).document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => ctx }),
};

const { Rider } = await import('../src/rider/rider');
const { stickAxes, smoothSteer } = await import('../src/input/touchStick');
const { JumpBuffer } = await import('../src/input/jumpBuffer');
type RiderT = InstanceType<typeof Rider>;
type RideInput = { steer: number; tuck: number; brake: number; jump: boolean; grab: boolean };

await RAPIER.init();
const DT = 1 / 60;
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

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll controls checks passed');
process.exit(failures ? 1 : 0);
