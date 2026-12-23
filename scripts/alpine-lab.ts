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
const { AlpinePark, stepTrailPhysics, parkHeight, kickerHeight, PARK, JIBS, ALL_KICKERS } = await import('../src/world/alpinePark');
const { CloseCalls } = await import('../src/game/closeCall');
const { ChaseCamera } = await import('../src/camera/chaseCamera');
const { JUMP_CONFIG, SLOWMO_CONFIG } = await import('../src/config/tuning');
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
  r.closeCallProps = slope.closeCallProps;
  return { world, slope, r };
}

/** One fixed physics step, as the game does it. */
function step(world: RAPIER.World, r: InstanceType<typeof Rider>, inp: Partial<RideInput>) {
  r.prePhysics({ ...zero, ...inp }, DT);
  stepTrailPhysics(world, r, true);
  r.postPhysics();
  r.update(DT, 1);
}

/** Drop the rider at slope point (x, z) with a speed straight down the fall line. */
function drop(slope: InstanceType<typeof AlpinePark>, world: RAPIER.World, r: InstanceType<typeof Rider>, x: number, z: number, speed: number, angle = 0) {
  r.spawn(slope.slopeToWorld(x, 1.0, z), angle);
  for (let i = 0; i < 20; i++) {
    r.prePhysics(zero, DT);
    r.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true);
    stepTrailPhysics(world, r, true);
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
  check(slope.closeCallProps.length === ALL_KICKERS.length * 2, 'two physical close-call markers per kicker');
  for (const j of ALL_KICKERS) {
    const a = j.ang ?? 0, u = j.L + j.gap + j.Ll / 2;
    const pt = (t: number) => kickerHeight(j, j.x + Math.sin(a) * t, j.z + Math.cos(a) * t);
    const tangent = new THREE.Vector3(Math.sin(a), (pt(u + 0.1) - pt(u - 0.1)) / 0.2, Math.cos(a))
      .applyQuaternion(slope.frame.quaternion);
    const pitch = THREE.MathUtils.radToDeg(Math.atan2(-tangent.y, Math.hypot(tangent.x, tangent.z)));
    check(pitch >= 24 && pitch <= 32, j.name + ': landing pitch ' + fmt(pitch, 1) + '°');
  }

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
    check(speedAfter >= speedAtLip * 0.95, j.name + ': preserves landing momentum');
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
// Hold through a natural lip departure, then release within coyote time.
{
  console.log('\n# 4b. late lip pop and early touchdown release');
  const { world, slope, r } = build();
  const j = ALL_KICKERS[0];
  drop(slope, world, r, j.x, j.z - 20, j.speed);
  let airborne = 0, pops = 0, afterRelease = 0;
  r.onPop = () => pops++;
  for (let i = 0; i < 240; i++) {
    step(world, r, { jump: airborne < 7 });
    if (r.state === 'air') airborne++;
    if (airborne >= 7) afterRelease++;
    if (afterRelease >= 15) break;
  }
  check(airborne >= 7 && pops === 1, 'release 117 ms after natural lip departure pops exactly once');
  check(JUMP_CONFIG.coyote >= 0.12 && JUMP_CONFIG.coyote <= 0.15 && JUMP_CONFIG.lockout >= 0.2, 'timing config keeps coyote and lockout in requested range');

  const rideLanding = (releaseEarly: number, landAt: number) => {
    drop(slope, world, r, j.x, j.z - 20, j.speed);
    let count = 0, airAt = -1, touchAt = -1;
    r.onPop = () => count++;
    for (let i = 0; i < 500; i++) {
      const q = slopeZ(slope, r);
      const hold = airAt < 0 ? q.z < j.z + j.L - 0.5 : i > airAt + 20 && (landAt < 0 || i < landAt - releaseEarly);
      step(world, r, { jump: hold });
      if (r.state === 'air' && airAt < 0) airAt = i;
      if (airAt >= 0 && i > airAt + 25 && r.state === 'ride' && touchAt < 0) touchAt = i;
      if (landAt < 0 && touchAt >= 0) break;
      if (landAt >= 0 && i > landAt + 15) break;
    }
    return { touchAt, count };
  };
  const baseline = rideLanding(0, -1);
  const buffered = rideLanding(9, baseline.touchAt);
  check(baseline.touchAt > 0 && buffered.count === 2, 'release 150 ms before touchdown queues one new pop after landing');
}

// ---- 5. Predict, score, and recover at real-time 60 fps, with fixed sim steps.
{
  console.log('\n# 5. close calls');
  const { slope } = build();
  const prop = slope.closeCallProps[0], c = new CloseCalls([prop]);
  const start = prop.center.clone().add(new THREE.Vector3(1.3, 0.4, -6.2));
  const v = new THREE.Vector3(0, 0, 20);
  const p = start.clone();
  let points = 0, minScale = 1, acc = 0;
  for (let i = 0; i < 240; i++) {
    c.update(DT);
    minScale = Math.min(minScale, c.scale);
    acc += DT * c.scale;
    while (acc >= DT) {
      points += c.step(p, v, true, true);
      p.addScaledVector(v, DT);
      acc -= DT;
    }
  }
  check(minScale === SLOWMO_CONFIG.scale, 'safe trajectory reaches tuned slow motion');
  check(points === SLOWMO_CONFIG.bonus, 'safe pass scores exactly one bonus');
  check(c.scale === 1 && !c.focus, 'slow motion returns exactly to 1.0x');
  check(c.step(start, v, true, true) === 0 && !c.focus, 'scored prop cannot retrigger');
  c.reset();
  p.copy(start); p.x = prop.center.x;
  c.step(p, v, true, true);
  check(!c.focus && c.scale === 1, 'direct core approach never triggers cinematic');
  c.reset(); c.step(start, v, false, true);
  check(!c.focus, 'grounded approach cannot trigger cinematic');
  c.step(start, v, true, true); c.update(0.2);
  check(c.scale < 1, 'second run can trigger independently');
  c.cancel();
  check(c.scale === 1 && !c.focus, 'crash cancellation immediately restores 1.0x');
  check(c.step(start, v, true, true) === 0 && !c.focus, 'cooldown suppresses immediate replay');
}

// ---- 6. Real marker collision and camera clearance on the lip.
{
  console.log('\n# 6. prop core and camera');
  const { slope, world, r } = build();
  const prop = slope.closeCallProps[0];
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const groundAt = (p: THREE.Vector3) => {
    ray.origin.x = p.x; ray.origin.y = p.y + 30; ray.origin.z = p.z;
    const hit = world.castRay(ray, 80, true, undefined, undefined, undefined, r.rigidBody ?? undefined);
    return hit ? p.y + 30 - hit.timeOfImpact : null;
  };
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 1000);
  const chase = new ChaseCamera(camera, groundAt);
  const sr = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  const dir = new THREE.Vector3();
  chase.clearance = (a, b) => {
    dir.subVectors(b, a);
    const len = dir.length();
    if (len < 0.001) return len;
    dir.divideScalar(len);
    sr.origin.x = a.x; sr.origin.y = a.y; sr.origin.z = a.z;
    sr.dir.x = dir.x; sr.dir.y = dir.y; sr.dir.z = dir.z;
    return world.castRay(sr, len, true, undefined, undefined, undefined, r.rigidBody ?? undefined)?.timeOfImpact ?? len;
  };
  for (const offset of [1.3, 0]) {
    const c = new CloseCalls([prop]);
    const start = prop.center.clone().add(new THREE.Vector3(-offset, 0.65, -5.6));
    r.spawn(start, 0);
    r.rigidBody!.setLinvel({ x: 0, y: 0, z: 18 }, true);
    r.state = 'air'; r.grounded = false;
    chase.reset();
    r.onBail = () => c.cancel();
    let acc = 0, points = 0, minScale = 1, clips = 0, occlusions = 0, seen = 0, bailed = false;
    for (let i = 0; i < 180; i++) {
      c.update(DT);
      const simDt = DT * c.scale;
      acc += simDt;
      while (acc >= DT) {
        step(world, r, {});
        if (r.state === 'bail') { bailed = true; c.cancel(); }
        else points += c.step(r.physicsPosition, r.physicsAirVelocity, r.state === 'air' && !r.grounded, true);
        acc -= DT;
      }
      minScale = Math.min(minScale, c.scale);
      chase.setCloseCall(c.focus, c.weight);
      chase.update(DT, r, c.scale);
      if (c.scale < 1) {
        seen++;
        const floor = groundAt(camera.position);
        if (floor !== null && camera.position.y < floor + 0.44) clips++;
        const free = chase.clearance!(r.renderPosition, camera.position);
        if (free > 0.05 && free < r.renderPosition.distanceTo(camera.position) - 0.05) occlusions++;
      }
      if (bailed || (seen && c.scale === 1)) break;
    }
    if (offset) {
      check(!bailed && points === SLOWMO_CONFIG.bonus, 'actual airborne pass clears the physical core and scores');
      check(seen > 0 && minScale === SLOWMO_CONFIG.scale && clips === 0 && occlusions === 0, 'real lip camera stays above terrain with clear torso sight throughout slow motion (' + seen + ' frames; ' + clips + ' clips; ' + occlusions + ' occlusions)');
      check(c.scale === 1, 'real prop pass returns to full speed');
    } else {
      check(bailed && points === 0 && minScale === 1, 'actual core hit bails with no points or slow motion');
    }
  }
}
// Real approaches, including the ride out beyond the old landing-only test.
{
  const { world, slope, r } = build();
  const slab = slope.frame.children.find(o => o instanceof THREE.Mesh && o.geometry.type === 'BoxGeometry'
    && o.geometry.parameters.width === PARK.width) as THREE.Mesh<THREE.BoxGeometry>;
  const snow = slope.frame.children.find(o => o instanceof THREE.Mesh && o.geometry.type === 'PlaneGeometry'
    && o.geometry.parameters.width === PARK.width) as THREE.Mesh;
  snow.geometry.computeBoundingBox();
  const clearance = snow.geometry.boundingBox!.min.y - (slab.position.y + slab.geometry.parameters.height / 2);
  check(clearance >= 0.99, 'entire rideable mesh clears visual base by ' + fmt(clearance) + ' m');
  const last = ALL_KICKERS.find(j => j.step)!;
  let rise = 0, low = Infinity;
  for (let z = last.z + last.L + last.gap + last.Ll; z <= slope.finishZ; z += 0.25) {
    const y = slope.slopeToWorld(last.x, parkHeight(last.x, z), z).y;
    low = Math.min(low, y);
    rise = Math.max(rise, y - low);
  }
  check(rise < 0.01, 'step-down exit climb to finish ' + fmt(rise) + ' m');
  for (const tuck of [0, 1]) {
    r.spawn(slope.slopeToWorld(0, 1, 4), 0);
    for (let i = 0; i < 1500 && slopeZ(slope, r).z < 170; i++) step(world, r, { tuck });
    check(slopeZ(slope, r).z >= 170, 'straight through first glade, tuck ' + tuck);
  }
  let shots = 0, bonuses = 0, bails = 0;
  for (const j of ALL_KICKERS) {
    const a = j.ang ?? 0, s = Math.sin(a), c = Math.cos(a);
    drop(slope, world, r, j.x - 20 * s + j.hw * c, j.z - 20 * c - j.hw * s, j.speed, a);
    const calls = new CloseCalls(slope.closeCallProps);
    let seen = false;
    for (let i = 0; i < 350; i++) {
      const p = slopeZ(slope, r);
      const u = (p.x - j.x) * s + (p.z - j.z) * c;
      if (u > j.L + j.gap + 8) break;
      step(world, r, { jump: u < j.L - 0.5 });
      if (r.state === 'bail') { bails++; break; }
      const pts = calls.step(r.physicsPosition, r.physicsAirVelocity, r.state === 'air' && !r.grounded, true);
      if (pts) bonuses++;
      if (calls.focus && !seen) { shots++; seen = true; }
      calls.update(DT / calls.scale);
    }
  }
  check(shots >= 6 && bonuses >= 6 && !bails, 'lip-edge approaches: ' + shots + ' shots, ' + bonuses + ' bonuses, ' + bails + ' bails');
}
// ---- 7. The camera keeps out of the tree crowns, and stays calm in Steady.
{
  console.log('\n# 7. glade crowns and camera modes');
  const { world, slope, r } = build();
  const ground = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 1000), other = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 1000);
  const groundAt = (p: THREE.Vector3) => {
    ground.origin.x = p.x; ground.origin.y = p.y + 30; ground.origin.z = p.z;
    const hit = world.castRay(ground, 80, true, undefined, undefined, undefined, r.rigidBody ?? undefined);
    return hit ? p.y + 30 - hit.timeOfImpact : null;
  };
  const chase = new ChaseCamera(camera, groundAt), plain = new ChaseCamera(other, groundAt);
  const at = new THREE.Vector3();
  /** Is the lens among the drawn branches? */
  const inside = (lens: THREE.Vector3) => slope.crowns.some((c) => {
    if (c.tree?.broken) return false;
    at.copy(lens).sub(c.foot);
    const h = at.dot(c.up);
    return h > c.low && h < c.high && at.addScaledVector(c.up, -h).length() < c.radius * (1 - (h - c.low) / (c.high - c.low));
  });
  check(slope.crowns.length === 36, slope.crowns.length + ' crowns, one for each glade tree');
  for (const dynamic of [0, 1]) {
    let before = 0, after = 0, frames = 0, jump = 0;
    chase.dynamic = plain.dynamic = dynamic;
    // Ride close past every tree, on both sides.
    for (let k = 0; k < 72; k++) {
      const tree = slope.worldToSlope(slope.crowns[k >> 1].foot);
      drop(slope, world, r, tree.x + (k % 2 ? 1.5 : -1.5), tree.z - 13, 12 + (k % 5));
      chase.crowns = slope.crowns;
      chase.reset(); plain.reset();
      const was = new THREE.Vector3(), whom = new THREE.Vector3();
      for (let i = 0; i < 150 && r.state === 'ride'; i++) {
        step(world, r, {});
        chase.update(DT, r); plain.update(DT, r);
        if (i > 1) jump = Math.max(jump, Math.abs(was.distanceTo(camera.position) - whom.distanceTo(other.position)));
        was.copy(camera.position); whom.copy(other.position);
        if (i < 20) continue; // settling in
        frames++;
        if (inside(camera.position)) after++;
        if (inside(other.position)) before++;
      }
    }
    const mode = dynamic ? 'Cinematic' : 'Steady';
    check(before > 100 && after < before * 0.1, `${mode}: lens in the branches for ${after} of ${frames} frames, ${before} without the crowns`);
    check(jump < 0.2, `${mode}: sliding round a tree never snaps, ${fmt(jump * 100, 1)} cm more in one step than the plain shot`);
  }
  // The same crash with and without the shake.
  for (const dynamic of [0, 1]) {
    chase.dynamic = plain.dynamic = dynamic;
    chase.crowns = [];
    drop(slope, world, r, 0, 4, 12);
    chase.reset(); plain.reset();
    let most = 0, late = 0;
    for (let i = 0; i < 120; i++) {
      step(world, r, {});
      if (i === 40) chase.shake(1);
      chase.update(DT, r); plain.update(DT, r);
      const turn = THREE.MathUtils.radToDeg(camera.quaternion.angleTo(other.quaternion));
      if (i >= 40) most = Math.max(most, turn);
      if (i > 80) late = Math.max(late, turn);
    }
    if (dynamic) check(most > 0.2 && most < 1.2 && late < 0.05, `Cinematic: a hit shakes the shot ${fmt(most)}° at most and is over in 0.7 s`);
    else check(most < 0.01, 'Steady: a hit never shakes the shot');
  }
}
// A CCD stall leaves velocity intact. Check displacement on the first runout.
{
  const { world, slope, r } = build();
  r.spawn(slope.slopeToWorld(0, 1, 4), 0);
  const prev = new THREE.Vector3();
  let minRatio = Infinity, samples = 0, rampMin = Infinity, rampSamples = 0;
  for (let i = 0; i < 900; i++) {
    prev.copy(r.physicsPosition);
    step(world, r, {});
    const z = slopeZ(slope, r).z;
    if (z >= 54 && z < 65 && r.snowContact && r.state === 'ride') {
      rampMin = Math.min(rampMin, prev.distanceTo(r.physicsPosition) / (r.speed * DT));
      rampSamples++;
    }
    if (z > 125) break;
    if (z < 103 || !r.snowContact || r.state !== 'ride') continue;
    minRatio = Math.min(minRatio, prev.distanceTo(r.physicsPosition) / (r.speed * DT));
    samples++;
  }
  check(rampSamples > 35 && rampMin > 0.9, 'first ascent: minimum travel / speed per tick ' + fmt(rampMin, 3));
  check(samples > 50 && minRatio > 0.9, 'first landing: minimum travel / speed per tick ' + fmt(minRatio, 3));
}

// An early charged pop clears the lip. On the coarse grid the down ray
// sees the steep back face 1.61 m below an airborne rider on tick 443.
{
  const { world, slope, r } = build();
  world.step();
  r.spawn(slope.slopeToWorld(0, 1, 3.95), 0);
  let pops = 0, firstContact = Infinity;
  r.onPop = () => pops++;
  for (let i = 0; i <= 556; i++) {
    step(world, r, { tuck: 1, jump: i >= 368 && i < 410 });
    if (pops && r.grounded) firstContact = Math.min(firstContact, slopeZ(slope, r).z);
  }
  check(pops === 1 && firstContact > 78 && firstContact < 90 && r.state === 'ride' && r.speed > 15,
    'early pop clears first lip once and rides away: z ' + fmt(firstContact) + ', speed ' + fmt(r.speed));
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll alpine checks passed');
process.exit(failures ? 1 : 0);
