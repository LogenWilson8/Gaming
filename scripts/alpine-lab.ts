/**
 * ALPINE PARK lab: rides the real Rider over the park's jumps, rails, box and
 * wall ride, and prints what happened (air height, landing, grind, wall).
 *
 *   npm run alpine:lab
 *
 * Fails on missed landings, bails or broken features.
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
const { AlpinePark, parkHeight, PARK, JIBS, ALL_KICKERS } = await import('../src/world/alpinePark');
type RideInput = { steer: number; tuck: number; brake: number; jump: boolean; grab: boolean };

await RAPIER.init();
const DT = 1 / 60;
const G = 9.81;
const fmt = (n: number, d = 2) => n.toFixed(d);
const zero: RideInput = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false };
let failures = 0;
function check(ok: boolean, what: string) {
  if (!ok) failures++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${what}`);
}

function build() {
  const world = new RAPIER.World({ x: 0, y: -G, z: 0 });
  world.timestep = DT;
  const scene = new THREE.Scene();
  const slope = new AlpinePark(scene, world, RAPIER);
  const r = new Rider(new THREE.Scene(), world, RAPIER);
  r.rails = slope.rails;
  r.pipes = slope.pipes;
  r.kickers = slope.kickers;
  return { world, slope, r };
}

/** One fixed physics step, as the game does it. */
function step(world: RAPIER.World, r: InstanceType<typeof Rider>, inp: Partial<RideInput>) {
  r.prePhysics({ ...zero, ...inp }, DT);
  world.step();
  r.postPhysics();
  r.update(DT, 1);
}

/** Drop the rider at slope point (x, z) with a speed straight down the fall line. */
function drop(slope: InstanceType<typeof AlpinePark>, world: RAPIER.World, r: InstanceType<typeof Rider>, x: number, z: number, speed: number, angle = 0) {
  r.spawn(slope.slopeToWorld(x, 1.0, z), angle);
  for (let i = 0; i < 20; i++) {
    r.prePhysics(zero, DT);
    r.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true);
    world.step();
    r.postPhysics();
  }
  const d = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle)).applyQuaternion(slope.frame.quaternion);
  r.rigidBody!.setLinvel({ x: d.x * speed, y: d.y * speed, z: d.z * speed }, true);
  for (let i = 0; i < 4; i++) step(world, r, {});
}

const slopeZ = (slope: InstanceType<typeof AlpinePark>, r: InstanceType<typeof Rider>) => slope.worldToSlope(r.position);

// ---- 1. the park builds and the snow is finite
{
  console.log('# 1. the park builds');
  const { slope } = build();
  let bad = 0;
  for (let x = -40; x <= 40; x += 2) for (let z = -20; z <= PARK.length + PARK.runout; z += 2) if (!Number.isFinite(parkHeight(x, z))) bad++;
  check(bad === 0, `snow height is finite everywhere (${bad} bad samples)`);
  check(slope.finishZ > PARK.length, `timed run finishes at z ${slope.finishZ} m, past the last feature (${PARK.length} m)`);
  check(slope.rails.length === JIBS.length + 1, 'flat and down rails, flat, down and kinked boxes');
  check(slope.pipes.length === 2, 'wall ride and quarter pipe');
  check(slope.kickers.length === ALL_KICKERS.length, 'all lips registered');
}

// ---- 2. Charge on approach and release at the actual lip.
{
  console.log('\n# 2. jumps');
  const { world, slope, r } = build();
  for (const j of ALL_KICKERS) {
    const angle = j.ang ?? 0;
    const s = Math.sin(angle), c = Math.cos(angle);
    const along = (p: THREE.Vector3) => (p.x - j.x) * s + (p.z - j.z) * c;
    drop(slope, world, r, j.x - 20 * s, j.z - 20 * c, j.speed, angle);
    const lip = j.L;
    let maxAbove = -9, airSteps = 0, landedZ = NaN, landedState = '', speedAtLip = 0, speedAfter = 0;
    let bailed = false;
    for (let i = 0; i < 60 * 12; i++) {
      const p = slopeZ(slope, r);
      const jump = along(p) < lip - 0.5;
      if (!jump && !speedAtLip) speedAtLip = r.speed;
      step(world, r, { jump });
      if (r.state === 'bail') { bailed = true; break; }
      const q = slopeZ(slope, r);
      if (r.state === 'air') {
        airSteps++;
        const terrain = parkHeight(q.x, q.z);
        maxAbove = Math.max(maxAbove, q.y - terrain);
      } else if (airSteps > 0 && Number.isNaN(landedZ) && r.grounded) {
        landedZ = along(q);
        check(Math.abs((q.x - j.x) * c - (q.z - j.z) * s) <= j.hw, j.name + ' inside landing width');
        landedState = r.state;
        speedAfter = r.speed;
        // Keep running for a second to see if the rider stays on.
        for (let k = 0; k < 60; k++) {
          step(world, r, {});
          if (String(r.state) === 'bail') bailed = true;
        }
        landedState = r.state;
        break;
      }
    }
    const knuckle = lip + j.gap;
    console.log(`  ${j.name}: airtime ${fmt(airSteps * DT, 2)} s, ${fmt(maxAbove, 2)} m above the snow at the top, lip speed ${fmt(speedAtLip, 1)} m/s`);
    console.log(`    landed at ramp distance ${fmt(landedZ, 1)} (knuckle ${knuckle}, landing runs to ${fmt(knuckle + j.Ll, 0)}), speed after ${fmt(speedAfter, 1)} m/s, state ${landedState}`);
    check(airSteps > 20, `${j.name}: the rider leaves the snow`);
    check(Number.isFinite(landedZ) && landedZ > knuckle && landedZ < knuckle + j.Ll, `${j.name}: lands on the landing slope`);
    check(!bailed && landedState === 'ride', `${j.name}: rides away after landing (state ${landedState})`);
  }
}

// ---- 3. rails and boxes
{
  console.log('\n# 3. rails and boxes');
  const { world, slope, r } = build();
  for (const { x, z: z0, len, kink } of JIBS) {
    const z1 = z0 + len;
    const name = (kink === undefined ? 'rail' : 'box') + ' at ' + z0;
    let best: { grind: number; furthest: number; bailed: boolean; press: number; hold: number } | null = null;
    for (const press of [1.5, 3, 4.5]) for (const hold of [6, 12, 20]) {
      drop(slope, world, r, x, z0 - 14, 9);
      let grinds = 0, furthest = 0, bailed = false, pressedAt = -1;
      for (let i = 0; i < 60 * 8; i++) {
        const p = slopeZ(slope, r);
        if (pressedAt < 0 && p.z >= z0 - press) pressedAt = i;
        step(world, r, { jump: pressedAt >= 0 && i - pressedAt < hold });
        if (r.state === 'grind') { grinds++; furthest = Math.max(furthest, slopeZ(slope, r).z); }
        if (r.state === 'bail') { bailed = true; break; }
        if (slopeZ(slope, r).z > z1 + 15) break;
      }
      const cand = { grind: grinds * DT, furthest, bailed, press, hold };
      if (!bailed && (!best || cand.grind > best.grind)) best = cand;
    }
    if (best && best.grind > 0.1) {
      console.log(`  ${name}: best ollie press ${best.press} m before, hold ${fmt(best.hold * DT, 2)} s: grinds ${fmt(best.grind, 2)} s to z ${fmt(best.furthest, 1)}`);
    } else {
      console.log(`  ${name}: no ollie in the sweep grinds it cleanly${best ? ` (best ${fmt(best.grind, 2)} s)` : ' (every try bailed)'}`);
    }
    check(best !== null && best.grind > 0.1 && best.furthest >= z1 - 1, `${name}: an ordinary ollie grinds it without a bail`);
  }
}

// ---- 4. Open approaches and the cliff exit
{
  const { world, slope, r } = build();
  for (const [x, z, end] of [[24, 120, 170], [22, 333, 404], [-23, 480, 555]]) {
    drop(slope, world, r, x, z, 16);
    let bailed = false;
    for (let i = 0; i < 360 && slopeZ(slope, r).z < end; i++) {
      step(world, r, {});
      if (r.state === 'bail') { bailed = true; break; }
    }
    check(!bailed && slopeZ(slope, r).z >= end && r.grounded, 'rides through z ' + end);
  }
}
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll alpine checks passed');
process.exit(failures ? 1 : 0);
