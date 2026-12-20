/**
 * ALPINE PARK lab: rides the real Rider over the park's jumps, rails, box and
 * wall ride, and prints what happened (air height, landing, grind, wall).
 *
 *   npm run alpine:lab
 *
 * Prints numbers; check them by reading. Exits non-zero only if the park
 * fails to build or the rider falls through the snow.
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

const { Rider } = await import('../src/rider/rider');
const { AlpinePark, parkHeight, PARK, LANE_X } = await import('../src/world/alpinePark');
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
function drop(slope: InstanceType<typeof AlpinePark>, world: RAPIER.World, r: InstanceType<typeof Rider>, x: number, z: number, speed: number) {
  r.spawn(slope.slopeToWorld(x, 1.0, z), 0);
  for (let i = 0; i < 20; i++) {
    r.prePhysics(zero, DT);
    r.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true);
    world.step();
    r.postPhysics();
  }
  const d = slope.downhill;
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
  check(slope.rails.length >= 6, `lane B has ${slope.rails.length} grind lines (flat, down, 4 rainbow segments, 2 box sections)`);
  check(slope.pipes.length === 1, 'one wall ride pipe');
  check(slope.kickers.length >= 6, `${slope.kickers.length} ramps for the approach camera`);
}

// ---- 2. the jumps: how high, how far, and whether the rider lands on the landing and carries on
{
  console.log('\n# 2. lane A jumps (rider drops in, presses jump at the ramp, releases at the lip)');
  const jumps = [
    // Each drop starts after the previous jump's landing run-out (the rider rides on from there).
    { name: 'Jump 1 (medium)', z0: 60, drop: 36, L: 6, H: 1.5, gap: 6, Ll: 28, speed: 11 },
    { name: 'Jump 2 (large)', z0: 150, drop: 124, L: 7, H: 1.8, gap: 7, Ll: 34, speed: 14 },
    { name: 'Jump 3 (XL)', z0: 244, drop: 224, L: 8, H: 2.2, gap: 8, Ll: 38, speed: 16 },
  ];
  for (const j of jumps) {
    const { world, slope, r } = build();
    drop(slope, world, r, LANE_X.A, j.drop, j.speed);
    let pressed = false, releaseAt = -1, maxAbove = -9, airSteps = 0, landedZ = NaN, landedState = '', speedAtLip = 0, speedAfter = 0, pressedAt = -1;
    for (let i = 0; i < 60 * 12; i++) {
      const p = slopeZ(slope, r);
      if (!pressed && p.z >= j.z0 - 0.5) { pressed = true; pressedAt = i; }
      // Hold for the full charge (0.65 s), then let go as the rider reaches the lip.
      const jump = pressed && i - pressedAt < 40;
      if (pressed && !jump && releaseAt < 0) { releaseAt = i; const v = r.rigidBody!.linvel(); speedAtLip = Math.hypot(v.x, v.y, v.z); }
      step(world, r, { jump });
      const q = slopeZ(slope, r);
      if (r.state === 'air') {
        airSteps++;
        const terrain = parkHeight(q.x, q.z);
        maxAbove = Math.max(maxAbove, q.y - terrain);
      } else if (airSteps > 0 && Number.isNaN(landedZ) && r.grounded) {
        landedZ = q.z;
        landedState = r.state;
        speedAfter = r.speed;
        // Keep running for a second to see if the rider stays on.
        for (let k = 0; k < 60; k++) step(world, r, {});
        landedState = r.state;
        break;
      }
    }
    const knuckle = j.z0 + j.L + j.gap;
    console.log(`  ${j.name}: airtime ${fmt(airSteps * DT, 2)} s, ${fmt(maxAbove, 2)} m above the snow at the top, lip speed ${fmt(speedAtLip, 1)} m/s`);
    console.log(`    landed at slope z ${fmt(landedZ, 1)} (knuckle ${knuckle}, landing runs to ${fmt(knuckle + j.Ll, 0)}), speed after ${fmt(speedAfter, 1)} m/s, state ${landedState}`);
    check(airSteps > 20, `${j.name}: the rider leaves the snow`);
    check(Number.isFinite(landedZ) && landedZ > knuckle - 2 && landedZ < knuckle + j.Ll + 10, `${j.name}: lands on the landing slope`);
    check(landedState === 'ride', `${j.name}: rides away after landing (state ${landedState})`);
  }
}

// ---- 3. lane B: flat rail, down rail, rainbow, flat-down box
{
  console.log('\n# 3. lane B rails and boxes');
  const cases: [string, number, number, number][] = [
    ['flat rail (z 100-112)', 100, 112, 8],
    ['down rail (z 180-194)', 180, 194, 8],
    ['rainbow (z 260-276)', 260, 276, 9],
    ['flat-down box (z 296-312)', 296, 312, 9],
  ];
  // Sweep the ollie: how far before the feature you press, and how long you hold.
  // A feature passes if some ordinary ollie grinds it without a bail.
  for (const [name, z0, z1, speed] of cases) {
    let best: { grind: number; furthest: number; bailed: boolean; press: number; hold: number } | null = null;
    for (const press of [1.5, 3, 4.5]) for (const hold of [6, 12, 20]) {
      const { world, slope, r } = build();
      drop(slope, world, r, LANE_X.B, z0 - 14, speed);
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
    check(best !== null && best.grind > 0.1, `${name}: an ordinary ollie grinds it without a bail`);
  }
}

// ---- 4. the wall ride: a rider going up the wall on lane C
{
  console.log('\n# 4. lane C wall ride');
  const { world, slope, r } = build();
  drop(slope, world, r, LANE_X.C, 110, 10);
  let onWall = 0, maxX = -9, bailed = false;
  for (let i = 0; i < 60 * 6; i++) {
    step(world, r, {});
    const p = slopeZ(slope, r);
    if (r.state === 'pipe') onWall++;
    maxX = Math.max(maxX, p.x);
    if (r.state === 'bail') { bailed = true; break; }
    if (p.z > 175) break;
  }
  console.log(`  riding down lane C: pipe state for ${fmt(onWall * DT, 2)} s, furthest across ${fmt(maxX, 1)} m`);
  check(!bailed, 'the wall line: no bail on the approach');
}

// ---- 5. the tree island: the rider rides past it without falling through
{
  console.log('\n# 5. tree island (lane C, z 340)');
  const { world, slope, r } = build();
  drop(slope, world, r, LANE_X.B, 320, 9);
  let minY = 9, bailed = false;
  for (let i = 0; i < 60 * 6; i++) {
    step(world, r, {});
    minY = Math.min(minY, slopeZ(slope, r).y - parkHeight(slopeZ(slope, r).x, slopeZ(slope, r).z));
    if (r.state === 'bail') { bailed = true; break; }
    if (slopeZ(slope, r).z > 380) break;
  }
  console.log(`  riding past it down the middle: lowest point ${fmt(minY, 2)} m above the snow${bailed ? ', BAILED' : ''}`);
  check(minY > -0.5, 'the rider stays on the snow past the island');
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll alpine checks passed');
process.exit(failures ? 1 : 0);
