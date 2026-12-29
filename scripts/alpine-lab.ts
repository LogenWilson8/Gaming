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
const { CloseTrick } = await import('../src/game/closeTrick');
const { Scoring } = await import('../src/game/scoring');
const { TestSlope } = await import('../src/world/testSlope');
const { ChaseCamera } = await import('../src/camera/chaseCamera');
const { CLOSE_TRICK, JUMP_CONFIG, SLOWMO_CONFIG } = await import('../src/config/tuning');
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
  let passes = 0, minScale = 1, acc = 0;
  for (let i = 0; i < 240; i++) {
    c.update(DT);
    minScale = Math.min(minScale, c.scale);
    acc += DT * c.scale;
    while (acc >= DT) {
      if (c.step(p, v, true, true) === true) passes++;
      p.addScaledVector(v, DT);
      acc -= DT;
    }
  }
  check(minScale === SLOWMO_CONFIG.scale, 'safe trajectory reaches tuned slow motion');
  check(passes === 1, 'safe pass signals exactly once');
  check(c.scale === 1 && !c.focus, 'slow motion returns exactly to 1.0x');
  c.update(SLOWMO_CONFIG.cooldown + DT);
  check(c.step(start, v, true, true) === false && !c.focus, 'passed marker cannot retrigger');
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
  check(c.step(start, v, true, true) === false && !c.focus, 'cooldown suppresses immediate replay');
  c.update(SLOWMO_CONFIG.cooldown - DT);
  c.step(start, v, true, true);
  check(!c.focus, 'shot remains blocked just before cooldown expires');
  c.update(2 * DT);
  c.step(start, v, true, true);
  check(c.focus === prop.center, 'shot resumes after cooldown');
  c.reset();
  p.copy(start);
  let silent = 0;
  for (let i = 0; i < 50; i++) {
    if (c.step(p, v, true, false)) silent++;
    p.addScaledVector(v, DT);
  }
  check(silent === 1 && !c.focus && c.scale === 1, 'marker signals without a shot when cinematics are off');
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
    let acc = 0, passes = 0, minScale = 1, clips = 0, occlusions = 0, seen = 0, bailed = false;
    for (let i = 0; i < 180; i++) {
      c.update(DT);
      const simDt = DT * c.scale;
      acc += simDt;
      while (acc >= DT) {
        step(world, r, {});
        if (r.state === 'bail') { bailed = true; c.cancel(); }
        else if (c.step(r.physicsPosition, r.physicsAirVelocity, r.state === 'air' && !r.grounded, true) === true) passes++;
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
      check(!bailed && passes === 1, 'actual airborne pass clears the physical core and signals once');
      check(seen > 0 && minScale === SLOWMO_CONFIG.scale && clips === 0 && occlusions === 0, 'real lip camera stays above terrain with clear torso sight throughout slow motion (' + seen + ' frames; ' + clips + ' clips; ' + occlusions + ' occlusions)');
      check(c.scale === 1, 'real prop pass returns to full speed');
    } else {
      check(bailed && passes === 0 && minScale === 1, 'actual core hit bails with no marker signal or slow motion');
    }
  }
}
// Real approaches, including the ride out beyond the old landing-only test.
{
  const { world, slope, r } = build();
  // Snow and the visual base share one draw. The original plane's vertices
  // still come first. Measure the actual gap across both sets of vertices.
  const snow = slope.frame.children.find(o => o instanceof THREE.Mesh
    && o.geometry.userData.baseStart !== undefined) as THREE.Mesh;
  const split = snow.geometry.userData.baseStart as number;
  const pos = snow.geometry.getAttribute('position');
  let bottom = Infinity, top = -Infinity;
  for (let i = 0; i < split; i++) bottom = Math.min(bottom, pos.getY(i));
  for (let i = split; i < pos.count; i++) top = Math.max(top, pos.getY(i));
  const clearance = Number.isFinite(top) ? bottom - top : NaN;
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
  let shots = 0, passes = 0, bails = 0;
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
      const passed = calls.step(r.physicsPosition, r.physicsAirVelocity, r.state === 'air' && !r.grounded, true);
      if (passed) passes++;
      if (calls.focus && !seen) { shots++; seen = true; }
      calls.update(DT / calls.scale);
    }
  }
  check(shots >= 6 && passes >= 6 && !bails, 'lip-edge approaches: ' + shots + ' shots, ' + passes + ' passes, ' + bails + ' bails');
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
// The tuck ends with JUMP: held through the pop it would be a front flip.
{
  const { world, slope, r } = build();
  world.step();
  r.spawn(slope.slopeToWorld(0, 1, 3.95), 0);
  let pops = 0, firstContact = Infinity;
  r.onPop = () => pops++;
  for (let i = 0; i <= 556; i++) {
    step(world, r, { tuck: i < 410 ? 1 : 0, jump: i >= 368 && i < 410 });
    if (pops && r.grounded) firstContact = Math.min(firstContact, slopeZ(slope, r).z);
  }
  check(pops === 1 && firstContact > 78 && firstContact < 90 && r.state === 'ride' && r.speed > 15,
    'early pop clears first lip once and rides away: z ' + fmt(firstContact) + ', speed ' + fmt(r.speed));
}

// Low over the Mountain Run jumps. Just past a lip the down ray sees the ramp's
// steep back, whose plane carries on up through the air. That plane is not snow:
// nothing may count as a touchdown there until the capsule is close to something.
{
  const world = new RAPIER.World({ x: 0, y: -G, z: 0 });
  world.timestep = DT;
  const run = new TestSlope(new THREE.Scene(), world, RAPIER);
  const r = new Rider(new THREE.Scene(), world, RAPIER);
  r.rails = run.rails; r.pipes = run.pipes; r.kickers = run.kickers; r.solids = run.solids;
  world.step();
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const snow = (x: number, z: number) => {
    const p = run.slopeToWorld(x, 1, z).clone();
    ray.origin = { x: p.x, y: p.y + 25, z: p.z };
    p.y += 25 - world.castRay(ray, 90, true, undefined, undefined, undefined, r.rigidBody ?? undefined)!.timeOfImpact;
    return p;
  };
  /** Gap between the capsule and the nearest thing it could touch. */
  const gap = () => {
    const mine = r.rigidBody!.collider(0);
    let d = Infinity;
    world.forEachCollider((c) => { if (c.handle !== mine.handle) d = Math.min(d, mine.contactCollider(c, 3)?.distance ?? Infinity); });
    return d;
  };
  /** Hold JUMP on the way up, let go `before` metres short of the lip. flip: 1 back, -1 front. */
  const hop = (lip: number, x: number, speed: number, hold: number, before: number, flip: number, backwards: boolean, stance: 1 | -1) => {
    const z = lip - before - speed * (hold + 1) * DT, at = snow(x, z);
    const go = snow(x, z + 1).sub(at).normalize().multiplyScalar(speed);
    at.y += 0.95;
    r.spawn(at, backwards ? Math.PI : 0);
    r.stance = stance;
    for (let i = 0; i < 12; i++) {
      r.prePhysics(zero, DT);
      stepTrailPhysics(world, r, false);
      r.postPhysics();
      r.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
    r.rigidBody!.setLinvel(go, true);
    let widest = 0, past = NaN, crashed = false;
    r.onLand = () => { widest = Math.max(widest, gap()); if (Number.isNaN(past)) past = run.worldToSlope(r.physicsPosition).z - lip; };
    for (let i = 0; i < 200 && !crashed; i++) {
      const push = i >= hold && i < hold + 24;
      r.prePhysics({ ...zero, jump: i < hold, brake: push && flip > 0 ? 1 : 0, tuck: push && flip < 0 ? 1 : 0, airY: push ? -flip : 0 } as RideInput, DT);
      stepTrailPhysics(world, r, false);
      r.postPhysics();
      crashed = r.state === 'bail';
    }
    return { widest, past, crashed };
  };
  for (const [name, ...ride] of [
    ['z 157 back flip', 157, 0, 13, 40, 10, 1, true, 1], ['z 157 front flip', 157, 0, 13, 40, 10, -1, false, -1],
    ['z 234 back flip', 234, 0, 11, 24, 7, 1, false, -1], ['z 234 front flip', 234, -2, 9, 40, 3, -1, true, 1], ['z 234 no flip', 234, -2, 9, 32, 3, 0, true, 1],
    ['z 470 back flip', 470, 0, 13, 32, 7, 1, true, -1], ['z 470 front flip', 470, 0, 11, 32, 7, -1, false, 1], ['z 470 no flip', 470, -2, 9, 40, 3, 0, false, -1],
  ] as [string, number, number, number, number, number, number, boolean, 1 | -1][]) {
    const o = hop(...ride);
    check(o.widest < 0.2 && o.past > 2, `${name}: clears the back of the ramp, first touch ${fmt(o.past)} m past the lip with a ${fmt(o.widest)} m gap${o.crashed ? ' (crash)' : ''}`);
  }
  // A flip that is too low to clear the ramp still ends on it.
  for (const [lip, before] of [[234, 4], [470, 4]] as const) {
    const o = hop(lip, 2, 9, 40, before, 1, false, 1);
    check(o.crashed && o.widest < 0.2 && o.past < 0.5, `z ${lip} flip into the ramp: still a crash, ${fmt(o.past)} m from the lip with a ${fmt(o.widest)} m gap`);
  }
}

// ---- 8. Close tricks: real jumps, every gap measured a second way.
{
  console.log('\n# 8. close tricks');
  type Pass = ReturnType<InstanceType<typeof CloseTrick>['take']>;
  type Inp = Partial<RideInput>;
  interface Flight { steps: number; touched: boolean; snapped: boolean; grabbed: boolean; gaps: number[]; head: number }
  interface Landing { pass: Pass; f: Flight; trick: import('../src/rider/rider').TrickResult | null }
  /** Steps the stick is held from the pop: enough for one flip or a 180. */
  const PUSH = 18;
  const T = CLOSE_TRICK.tiers, names = T.map((t) => t.name);
  const tierAt = (gap: number, key: 'snow' | 'solid') => T.find((t) => gap <= t[key]) ?? null;
  const rig = (alpine: boolean) => {
    const world = new RAPIER.World({ x: 0, y: -G, z: 0 }), scene = new THREE.Scene();
    world.timestep = DT;
    const slope = alpine ? new AlpinePark(scene, world, RAPIER) : new TestSlope(scene, world, RAPIER);
    const r = new Rider(new THREE.Scene(), world, RAPIER), trees = slope instanceof AlpinePark ? slope.smallTrees : null;
    const markers = slope instanceof AlpinePark ? slope.closeCallProps : [];
    r.rails = slope.rails; r.pipes = slope.pipes; r.kickers = slope.kickers; r.solids = slope.solids; r.smallTrees = trees; r.closeCallProps = markers;
    world.step();
    const close = new CloseTrick(RAPIER, world, r, slope.solids, markers, slope.rails);
    const posts = new Set(markers.map((m) => m.collider.handle)), solids: { c: RAPIER.Collider; kind: string }[] = [], metal: RAPIER.Collider[] = [], snow = new Set<number>();
    world.forEachCollider((c) => {
      if (c.parent()) return;
      const kind = posts.has(c.handle) ? 'marker' : slope.solids.get(c.handle), box = c.shapeType() === RAPIER.ShapeType.Cuboid ? c.halfExtents()! : null;
      if (kind) solids.push({ c, kind });
      else if (box && Math.min(box.x, box.z) < 1.2) metal.push(c);
      else snow.add(c.handle);
    });
    const toSlope = (p: THREE.Vector3) => slope.worldToSlope(p);
    const top = new THREE.Vector3(), head = new THREE.Vector3(), up = new THREE.Vector3();
    let timed = 0, awarded = 0;
    let f!: Flight, lands: Landing[] = [];
    const fresh = () => { f = { steps: 0, touched: false, snapped: false, grabbed: false, gaps: [], head: 9 }; };
    fresh();
    r.onTreeSnap = () => { close.spoil(); f.snapped = f.touched = true; };
    r.onSideHit = () => { close.spoil(); f.touched = true; };
    r.onLand = () => lands.push({ pass: close.take(), f, trick: null });
    r.onTrick = (t) => {
      const l = lands[lands.length - 1];
      if (l && l.f === f) l.trick = t;
      else lands.push({ pass: close.take(), f, trick: t });
      const score = new Scoring().addTrick(t, null, close.takeSkill());
      if (score.skill) {
        awarded += score.skill.points;
        if (!timed || f.touched || f.snapped || t.grinds.length || t.landing !== 'clean')
          throw Error('Invalid skill award on ' + t.name);
      }
    };
    /** One step as main.ts does it, then the flight measured again without closeTrick.ts. */
    const step = (inp: Inp) => {
      const n = r.touchdown.count;
      r.prePhysics({ ...zero, ...inp } as never, DT);
      stepTrailPhysics(world, r, alpine);
      r.postPhysics();
      close.step();
      if (close.clock?.ticks) timed++;
      r.update(DT, 1);
      if (r.state !== 'air' || r.touchdown.count !== n) fresh();
      if (r.state !== 'air') return;
      f.steps++;
      f.grabbed ||= !!(inp.grab);
      const pushed = (c: RAPIER.Collider) => world.contactPair(r.capsule!, c, (m) => { for (let i = 0; i < m.numContacts(); i++) if (m.contactImpulse(i) > 0) f.touched = true; });
      let gap = 4;
      for (const { c } of solids) {
        if (!c.isEnabled()) continue;
        const d = r.capsule!.contactCollider(c, 4)?.distance ?? 9;
        pushed(c);
        gap = Math.min(gap, d);
      }
      metal.forEach(pushed);
      f.gaps.push(gap);
      // The drawn head, which closeTrick.ts never looks at.
      if (up.set(0, 1, 0).applyQuaternion(r.visual.quaternion).y > 0.2) return;
      r.object.updateMatrixWorld(true);
      r.model!.headWorld(head);
      const p = world.projectPoint(head, false, undefined, undefined, undefined, undefined, (c) => snow.has(c.handle));
      if (p) f.head = Math.min(f.head, head.distanceTo(p.point as THREE.Vector3) - CLOSE_TRICK.headRadius);
    };
    /** Onto the snow from high above: a point given in slope space can be under a kicker. */
    const place = (x: number, z: number, speed: number, side = 0) => {
      top.copy(slope.slopeToWorld(x, 1, z)); top.y += 25;
      const hit = world.castRay(new RAPIER.Ray(top, { x: 0, y: -1, z: 0 }), 90, true, undefined, undefined, undefined, undefined, (c) => snow.has(c.handle));
      top.y += 0.95 - (hit?.timeOfImpact ?? 25);
      r.spawn(top, 0); r.resetTrick(); trees?.reset(); close.reset(); fresh(); lands = [];
      for (let i = 0; i < 12; i++) { step({}); r.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true); }
      const d = new THREE.Vector3(side, 0, 1).normalize().multiplyScalar(speed).applyQuaternion(slope.frame.quaternion);
      r.rigidBody!.setLinvel(d, true);
      lands = [];
    };
    /** The stick (x right, y down) as steer, tuck and brake. */
    const stick = (d: { x: number; y: number }): Inp => ({ steer: d.x, tuck: Math.max(0, -d.y), brake: Math.max(0, d.y) });
    /** Charge, let go of JUMP with the stick pushed, keep it there 0.3 s, land. `each` can change the input of any step. */
    const jump = (j: { x: number; z: number; speed: number; hold: number; push?: { x: number; y: number }; side?: number; coast?: number; air?: Inp; max?: number; each?: (i: number) => Inp | void }) => {
      place(j.x, j.z, j.speed, j.side);
      timed = awarded = 0;
      const go = j.coast ?? 2;
      let down = 0;
      for (let i = 0; i < (j.max ?? 300) && down < 25 && r.state !== 'bail'; i++) {
        const inp: Inp = { jump: i >= go && i < go + j.hold };
        if (j.push && i >= go + j.hold && i < go + j.hold + PUSH) Object.assign(inp, stick(j.push));
        if (r.state === 'air' && f.steps > 9 && f.steps < 30) Object.assign(inp, j.air);
        Object.assign(inp, j.each?.(i));
        step(inp);
        if (!j.max && lands.length && r.state !== 'air') down++;
      }
      return lands;
    };
    const middle = (c: RAPIER.Collider) => {
      const p = new THREE.Vector3().copy(c.translation() as THREE.Vector3);
      if (c.shapeType() !== RAPIER.ShapeType.ConvexPolyhedron) return { ...toSlope(p), half: 0.2 };
      const b = new THREE.Box3(), v = c.vertices();
      for (let i = 0; i < v.length; i += 3) b.expandByPoint(toSlope(new THREE.Vector3(v[i], v[i + 1], v[i + 2]).add(p)).clone());
      return { x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2, half: (b.max.x - b.min.x) / 2 };
    };
    return { get timed() { return timed; }, get awarded() { return awarded; }, r, close, solids, metal, slope, jump, step, middle, lands: () => lands, flight: () => f };
  };
  /** The closest point with the gap at least `turn` wider both before and after it. */
  const closest = (g: number[], turn: number) => Math.min(9, ...g.filter((d, i) => g.slice(0, i).some((e) => e > d + turn) && g.slice(i).some((e) => e > d + turn)));
  const clean = (l: Landing) => l.trick?.landing === 'clean';
  const park = rig(true), hill = rig(false);

  // Past every kind of solid thing, from touching to far.
  for (const [g, kind, which] of [[park, 'marker', [0]], [park, 'tree', [2]], [hill, 'rock', [7, 10]]] as const) {
    const seen = new Set<string>(), wrong: string[] = [];
    let hit = 0, paidHit = 0, flights = 0;
    for (const n of which) {
      const m = g.middle(g.solids.filter((s) => s.kind === kind)[n].c);
      for (const side of [-1, 1]) for (let off = -0.75; off < 2.6; off += 0.11) for (const l of g.jump({ x: m.x + side * (m.half + 0.35 + off), z: m.z - 13, speed: 12, hold: 24, push: { x: side, y: 0 } })) {
        flights++;
        if (l.f.touched || l.trick?.landing === 'bail') { hit++; if (l.pass && l.trick?.landing !== 'bail') paidHit++; continue; }
        if (l.f.steps < CLOSE_TRICK.minSteps) { if (l.pass) wrong.push('a hop paid'); continue; }
        if (!clean(l)) continue;
        // Right on the 0.3 m line two sums can differ: skip those.
        const [a, b] = [-0.02, 0.02].map((d) => tierAt(closest(l.f.gaps, CLOSE_TRICK.turn + d), 'solid')?.name);
        if (a !== b) continue;
        if (l.pass?.name !== a && Math.min(...l.f.gaps) > CLOSE_TRICK.touch) wrong.push(`${fmt(Math.min(...l.f.gaps))} m ${l.pass?.name ?? 'none'}, not ${a ?? 'none'}`);
        seen.add(l.pass?.name ?? 'none');
      }
    }
    check(!wrong.length, `past a ${kind}: every tier matches the measured gap, ${flights} landings${wrong.length ? ': ' : ''}${wrong.join(', ')}`);
    check([...names, 'none'].every((n) => seen.has(n)), `${kind}: Tight, Close, Near and too far all happen (${[...seen].join(', ')})`);
    check(hit > 0 && paidHit === 0, `${kind}: touching or hitting it pays nothing (${hit} times)`);
  }

  // Over the snow, against the drawn head.
  for (const [g, trail] of [[hill, 'Mountain Run'], [park, 'Alpine Park']] as const) {
    let paid = 0, flattered = 0, flips = 0, grabPaid = 0;
    for (let z = 20; z < 560; z += 23) for (const x of [-9, 0, 9]) for (const [speed, y] of [[18, 1], [18, -1], [8, -1], [13, 1]] as const) for (const l of g.jump({ x, z, speed, hold: 14, push: { x: 0, y }, air: z % 2 ? { grab: true } : {} })) {
      if (!clean(l) || !l.trick!.flips) continue;
      flips++;
      if (l.pass?.kind !== 'snow') continue;
      paid++;
      if (l.f.grabbed) grabPaid++;
      // Right on a line two sums can differ, as above: live misreads 0.904 m as 0.9 m too when the flip is pushed in the air.
      if ((tierAt(l.f.head - 0.02, 'snow')?.mult ?? 1) < l.pass.mult) flattered++;
    }
    check(paid > 0 && flattered === 0, `${trail}: ${paid} of ${flips} landed low flips paid, none nearer than the drawn head`);
    check(grabPaid === 0, `${trail}: a grabbed flip never pays for snow`);
  }

  // No flip, nothing near: an ordinary jump is never close.
  {
    let n = 0, paid = 0;
    for (let z = 30; z < 540; z += 34) for (const x of [-6, 6]) for (const push of [undefined, { x: 1, y: 0 }]) for (const l of hill.jump({ x, z, speed: 13, hold: 24, push })) { n++; if (l.pass) paid++; }
    check(n > 40 && paid === 0, `launches and landings are not close passes (${n} jumps)`);
  }

  // Grabs. Snow pays only a flight with no grab at all, however late the grab comes; solid things still pay.
  {
    type Jump = Parameters<typeof hill.jump>[0];
    /** The step at which the pass has closed and opened again, and the last one in the air. */
    const timed = (j: Jump) => {
      let away = 0;
      const l = hill.jump({ ...j, each: () => { const f = hill.flight(); if (!away && f.steps && (hill.close as unknown as { toSnow: { best: number } }).toSnow.best < 1) away = f.steps; } })[0];
      return { l, away, steps: l?.f.steps ?? 0 };
    };
    const tries: Jump[] = [66, 68, 70, 72, 74, 76].flatMap((z) => [13, 18].flatMap((speed) => [14, 17, 20, 24, 28].map((hold) => ({ x: 0, z, speed, hold, push: { x: 0, y: 1 } }))));
    const low = tries.find((j) => { const t = timed(j); return t.l && clean(t.l) && t.l.pass?.kind === 'snow' && t.away < t.steps - 1; })!, { l: plain, away, steps } = timed(low);
    check(clean(plain) && plain.pass?.kind === 'snow', `a low flip with no grab pays for snow (${plain.pass?.name}, ${steps} steps in the air)`);
    for (const [what, from] of [['after the pass has closed and opened again', away], ['on the last step in the air', steps - 1]] as const) {
      let grabs = 0;
      const l = hill.jump({ ...low, each: () => { const f = hill.flight(), on = f.steps >= from; if (hill.r.grabbing) grabs++; return on ? { grab: true } : undefined; } })[0];
      check(l.f.steps === steps && l.f.grabbed && grabs > 0 && l.trick?.landing !== 'bail' && !l.pass, `a grab ${what} (step ${from + 1} of ${steps}): no snow bonus`);
    }
  }

  // Leftovers. The first flight passes a marker, tight enough to pay.
  const m = park.middle(park.solids.filter((s) => s.kind === 'marker')[0].c);
  const past = { x: m.x + m.half + 0.35 + 0.2, z: m.z - 13, speed: 12, hold: 24 };
  park.jump(past);
  check(!park.timed && !park.awarded, 'straight marker pass has no clock or skill');
  park.jump({ ...past, push: { x: 1, y: 0 } });
  check(park.timed >= 3 && park.awarded > 0, `marker 180: ${park.timed} close steps, ${park.awarded} practice skill`);
  const first = (l: Landing[]) => !!l[0]?.pass && l[0].pass.kind === 'marker';
  {
    const again = (i: number): Inp => { const t = i - 130; return { jump: (i >= 2 && i < 26) || (t >= 0 && t < 24), steer: t >= 24 && t < 24 + PUSH ? 1 : 0 }; };
    const l = park.jump({ ...past, max: 420, each: again });
    const second = l.slice(1).find((q) => q.trick?.spinDeg);
    check(first(l) && !!second && Math.min(...second.f.gaps) > 1.5 && !second.pass, 'a close jump, then a trick far from anything: the second pays nothing');
    const plain = l[0].trick ? new Scoring().addTrick(l[0].trick, l[0].pass) : null;
    check(!plain?.close, 'and the close jump had no trick, so no bonus');
  }
  {
    // JUMP let go just before touchdown pops again in the landing step itself.
    let popped = 0;
    let flying = false;
    const l = park.jump({ ...past, push: { x: 1, y: 0 }, max: 260, each: () => { const f = park.flight(); const left = (park.r as unknown as { airTimeLeft: number }).airTimeLeft; if (f.steps > 20 && park.lands().length === 0) flying = true; if (flying && park.lands().length === 1 && f.steps === 1) popped++; return flying && park.lands().length === 0 ? { jump: left > 0.07 } : undefined; } });
    check(first(l) && popped > 0 && l.length > 1 && l.slice(1).every((q) => !q.pass), `a pop buffered into the landing starts a new flight with nothing carried over (${l.length} landings)`);
  }
  {
    // Once the stick is let go, so the hand has time to hold one grab.
    const [l] = park.jump({ ...past, push: { x: 1, y: 0 }, each: () => { const n = park.flight().steps; return n > PUSH && n < 45 ? { grab: true } : undefined; } });
    check(clean(l) && l.trick!.grabs.length > 0 && l.pass?.kind === 'marker' && l.pass.mult === tierAt(Math.min(...l.f.gaps), 'solid')?.mult, `a grab past a marker still pays (${l.trick?.name}, ${l.pass?.name})`);
  }
  {
    // The solver has to be enough alone: here every gap reads as nothing near, or as 0.9 m.
    let touches = 0, landed = 0, missed = 0, paid = 0;
    const tree = park.middle(park.solids.filter((s) => s.kind === 'tree')[0].c), real = RAPIER.Collider.prototype.contactCollider;
    for (const blind of [true, false]) for (const speed of [17, 23]) for (const side of [-1, 1]) for (const off of [-0.03, 0, 0.03]) {
      RAPIER.Collider.prototype.contactCollider = function (...a) { const hit = real.apply(this, a); if (hit) hit.distance = 0.9; return blind ? null : hit; };
      for (const l of park.jump({ x: tree.x + side * (tree.half + 0.35 + off), z: tree.z - 13, speed, hold: 20, push: { x: side, y: 0 }, each: () => {
        if (!park.flight().touched) return;
        touches++;
        if (!(park.close as unknown as { spoiled: boolean }).spoiled) missed++;
      } })) if (l.f.touched && clean(l)) { landed++; if (l.pass) paid++; }
    }
    RAPIER.Collider.prototype.contactCollider = real;
    check(landed > 0 && missed === 0 && paid === 0, `a touch the measured gap never shows still ends the chance (${landed} clean landings after one, ${paid} paid, missed on ${missed} of ${touches} steps)`);
  }
  for (const [what, act] of [
    ['a restart, the menu or the finish', () => park.close.reset()],
    ['a clipped rail or box', () => park.close.spoil()],
    ['a wipeout thrown back into the air', () => { (park.r as unknown as { rescued: boolean }).rescued = true; }],
  ] as const) {
    let done = false;
    const l = park.jump({ ...past, push: { x: 1, y: 0 }, each: () => { const f = park.flight(); if (!done && closest(f.gaps, 0.4) < 1) { act(); done = true; } } });
    check(done && l.length > 0 && !l[0].pass, `${what} in the air after the pass: nothing left to pay`);
  }
  {
    let snapped = 0, landed = 0, paid = 0;
    for (const tree of park.r.smallTrees!.items) {
      const t = park.slope.worldToSlope(tree.center).clone();
      for (const l of park.jump({ x: t.x, z: t.z - 14, speed: 22, hold: 20, push: { x: 1, y: 0 } })) if (l.f.snapped) { snapped++; if (l.trick && l.trick.landing !== 'bail') landed++; if (l.pass) paid++; }
    }
    check(snapped > 0 && paid === 0, `a tree broken in the air pays nothing (${snapped} broken, ${landed} landed)`);
  }
  {
    let grinds = 0, touched = 0, paid = 0;
    for (const g of [park, hill]) for (const rail of g.slope.rails) {
      const a = g.slope.worldToSlope(rail.a).clone(), b = g.slope.worldToSlope(rail.b).clone(), [s, e] = a.z < b.z ? [a, b] : [b, a], side = (e.x - s.x) / (e.z - s.z);
      for (const off of [-1, -0.5, 0, 0.5, 1]) for (const speed of [7, 12]) for (const l of g.jump({ x: s.x - side * 7 + off, z: s.z - 7, side, speed, hold: 14, push: { x: 1, y: 0 } })) {
        if (l.trick?.grinds.length) { grinds++; if (new Scoring().addTrick(l.trick, { name: 'Tight', mult: 1.5, kind: 'snow' }).close) paid++; }
        if (l.f.touched) { touched++; if (l.pass || g.awarded) paid++; }
      }
    }
    check(grinds > 5 && touched > 0 && paid === 0, `rails and boxes: no grind pays, and none of ${touched} flights that touched metal (${grinds} grinds)`);
  }
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll alpine checks passed');
process.exit(failures ? 1 : 0);
