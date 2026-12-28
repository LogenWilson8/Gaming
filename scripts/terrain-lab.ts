/**
 * SEND IT terrain lab: the Phase 2 terrain tests, run on the real Rider class
 * in Node with Rapier (no browser). Prints the measurements and PASS/FAIL for
 * each test, and exits 1 if any check fails.
 *
 *   npm run terrain:lab
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
(globalThis as Record<string, unknown>).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };

const { Rider } = await import('../src/rider/rider');
const { FEEL } = await import('../src/config/tuning');
const { Halfpipe, pipeWallGeometry } = await import('../src/rider/pipe');
type RiderT = InstanceType<typeof Rider>;
type RideInput = { steer: number; tuck: number; brake: number; jump: boolean; grab: boolean };

await RAPIER.init();
const DT = 1 / 60, G = 9.81;
const deg = (r: number) => (r * 180) / Math.PI;
const fmt = (n: number, d = 1) => n.toFixed(d);
type Height = (x: number, z: number) => number;

function heightMesh(h: Height, x0: number, x1: number, z0: number, z1: number, cell = 1.9) {
  const nx = Math.round((x1 - x0) / cell), nz = Math.round((z1 - z0) / cell);
  const v: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const x = x0 + ((x1 - x0) * i) / nx, z = z0 + ((z1 - z0) * j) / nz;
      v.push(x, h(x, z), z);
    }
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  return { v: new Float32Array(v), i: new Uint32Array(idx) };
}
function trimesh(world: RAPIER.World, geo: THREE.BufferGeometry) {
  const g = geo.index ? geo : geo;
  world.createCollider(
    RAPIER.ColliderDesc.trimesh(new Float32Array(g.getAttribute('position').array as ArrayLike<number>), new Uint32Array(g.index!.array as ArrayLike<number>), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(0.04),
  );
}

interface Sample { t: number; p: THREE.Vector3; v: THREE.Vector3; speed: number; state: string; n: THREE.Vector3; grounded: boolean; leg: number }

function setup(h: Height, ext = 160) {
  const world = new RAPIER.World({ x: 0, y: -G, z: 0 });
  world.timestep = DT;
  const m = heightMesh(h, -ext, ext, -ext, ext);
  world.createCollider(RAPIER.ColliderDesc.trimesh(m.v, m.i, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(0.05));
  const rider = new Rider(new THREE.Scene(), world, RAPIER);
  return { world, rider };
}
function start(world: RAPIER.World, rider: RiderT, h: Height, at: THREE.Vector3, yaw: number, v0: number) {
  rider.spawn(new THREE.Vector3(at.x, h(at.x, at.z) + 0.9, at.z), yaw);
  for (let i = 0; i < 20; i++) {
    rider.prePhysics({ steer: 0, tuck: 0, brake: 0, jump: false, grab: false }, DT);
    rider.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true);
    world.step();
    rider.postPhysics();
  }
  const f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(v0);
  rider.rigidBody!.setLinvel({ x: f.x, y: f.y, z: f.z }, true);
}
function sim(world: RAPIER.World, rider: RiderT, secs: number, input: (t: number) => Partial<RideInput> = () => ({}), stop?: (s: Sample) => boolean) {
  const out: Sample[] = [];
  for (let t = 0; t < secs; t += DT) {
    rider.prePhysics({ steer: 0, tuck: 0, brake: 0, jump: false, grab: false, ...input(t) }, DT);
    world.step();
    rider.postPhysics();
    rider.update(DT, 1);
    const s = { t, p: rider.position.clone(), v: rider.velocity.clone(), speed: rider.speed, state: rider.state, n: rider.groundNormal.clone(), grounded: rider.grounded, leg: rider.legX };
    out.push(s);
    if (stop?.(s)) break;
  }
  return out;
}
/** Largest step-to-step change in the board's surface normal while on the snow (degrees). */
function normalJerk(out: Sample[]) {
  let w = 0;
  for (let i = 1; i < out.length; i++) if (out[i].state === out[i - 1].state && out[i].state !== 'air') w = Math.max(w, deg(out[i].n.angleTo(out[i - 1].n)));
  return w;
}
/** Largest unexplained single-step speed change (m/s) while riding or in the pipe. */
function speedJump(out: Sample[]) {
  let w = 0;
  for (let i = 1; i < out.length; i++) {
    const a = out[i - 1], b = out[i];
    if (a.state !== b.state || b.state === 'air' || b.t < 0.2) continue;
    const exp = -G * a.v.clone().normalize().y * DT;
    w = Math.max(w, Math.abs(b.speed - a.speed - exp));
  }
  return w;
}
function states(out: Sample[]) {
  const seq: string[] = [];
  for (const s of out) if (!seq.length || seq[seq.length - 1].split('@')[0] !== s.state) seq.push(`${s.state}@${fmt(s.t, 2)}s`);
  return seq.join(' → ');
}

const flat: Height = () => 0;
const say = (s: string) => console.log(s);
let failures = 0;
function check(ok: boolean, text: string) {
  if (!ok) failures++;
  say(`  ${ok ? 'PASS' : 'FAIL'}  ${text}`);
}

// =============================================================== quarterpipe
function quarterpipeWorld() {
  const { world, rider } = setup(flat);
  const frame = new THREE.Object3D();
  const hp = new Halfpipe(frame, 0, -80, 200, 4, 4, { left: false, deck: 2.5, captureOpen: 2.5, speedCheck: false });
  trimesh(world, pipeWallGeometry(hp));
  rider.pipes = [hp];
  return { world, rider, hp };
}
/** Height of the board (the snow under it) on the wall. */
function wallHeight(hp: InstanceType<typeof Halfpipe>, s: Sample) {
  const l = hp.toLocal(s.p);
  const sArc = hp.contact(l, 0.85);
  return sArc === null ? Math.max(0, l.y - 0.85) : hp.profile(sArc, l.z).y;
}
/** Speed where the board reaches the foot of the curved wall. */
function footSpeed(hp: InstanceType<typeof Halfpipe>, out: Sample[]) {
  const i = out.findIndex((s) => s.state === 'pipe' && Math.abs(hp.toLocal(s.p).x) > hp.flat);
  return i >= 0 ? out[i].speed : NaN;
}
function acrossSpeed(hp: InstanceType<typeof Halfpipe>, out: Sample[]) {
  const i = out.findIndex((s) => s.state === 'pipe' && Math.abs(hp.toLocal(s.p).x) > hp.flat);
  return i >= 0 ? Math.abs(hp.dirToLocal(out[i].v).x) : NaN;
}

say('# 1. Straight up a 4 m quarterpipe (flat ground, wall at x = 4..8)');
for (const v0 of [6, 8, 10]) {
  const { world, rider, hp } = quarterpipeWorld();
  start(world, rider, flat, new THREE.Vector3(-6, 0, 0), Math.PI / 2, v0);
  const out = sim(world, rider, 6);
  const peak = Math.max(...out.map((s) => wallHeight(hp, s)));
  const vFoot = footSpeed(hp, out);
  const ideal = (vFoot * vFoot) / (2 * G);
  const foot = out.findIndex((s) => s.state === 'pipe' && Math.abs(hp.toLocal(s.p).x) > hp.flat);
  const back = out.findIndex((s, i) => i > foot + 10 && s.state === 'pipe' && Math.abs(hp.toLocal(s.p).x) <= hp.flat);
  const vOut = back >= 0 ? out[back].speed : NaN;
  const airT = out.filter((s) => s.state === 'air').length * DT;
  say(`v0 ${v0} m/s: speed at the foot of the wall ${fmt(vFoot, 2)} m/s, board climbs ${fmt(peak, 2)} m (no-friction limit ${fmt(Math.min(4, ideal), 2)} m${ideal > 4 ? ', the 4 m coping' : ''})${airT ? `, air ${fmt(airT, 2)} s` : ''}; back at the foot ${fmt(vOut, 2)} m/s; worst speed jump ${fmt(speedJump(out), 3)} m/s; worst board-normal step ${fmt(normalJerk(out), 1)}°`);
  say(`   ${states(out)}`);
  const limit = Math.min(4, ideal);
  check(peak > limit * 0.75 && peak < limit + 0.05, 'climbs most of the way to the no-friction limit, never past it');
  check(vOut > vFoot * 0.7 && vOut < vFoot, 'comes back down with most of its speed, never more');
  check(speedJump(out) < 0.25 && normalJerk(out) < 5, 'no jolt on the curve'); // worst today: 0.21 m/s
}

say('\n# 2. Diagonally up the quarterpipe (45°)');
for (const v0 of [8, 12]) {
  const { world, rider, hp } = quarterpipeWorld();
  start(world, rider, flat, new THREE.Vector3(-6, 0, -10), Math.PI / 4, v0);
  const out = sim(world, rider, 6);
  const peak = Math.max(...out.map((s) => wallHeight(hp, s)));
  const va = acrossSpeed(hp, out);
  const ideal = (va * va) / (2 * G);
  const foot = out.findIndex((s) => s.state === 'pipe' && Math.abs(hp.toLocal(s.p).x) > hp.flat);
  const back = out.findIndex((s, i) => i > foot + 10 && Math.abs(hp.toLocal(s.p).x) <= hp.flat);
  const inDir = deg(Math.atan2(out[foot].v.x, out[foot].v.z)), outDir = deg(Math.atan2(out[back].v.x, out[back].v.z));
  say(`v0 ${v0} m/s: hits the wall at ${fmt(out[foot].speed, 2)} m/s heading ${fmt(inDir, 0)}°, board climbs ${fmt(peak, 2)} m (no-friction limit from the across-speed ${fmt(Math.min(4, ideal), 2)} m), comes back down at ${fmt(out[back].speed, 2)} m/s heading ${fmt(outDir, 0)}° (mirror would be ${fmt(-inDir, 0)}°); worst speed jump ${fmt(speedJump(out), 3)}; worst normal step ${fmt(normalJerk(out), 1)}°`);
  say(`   ${states(out)}`);
  check(peak > ideal * 0.75 && peak < ideal + 0.05, 'climbs by the across-speed only');
  check(Math.abs(inDir + outDir) < 8, 'comes off the wall at the mirrored heading (within 8°)');
  check(speedJump(out) < 0.25 && normalJerk(out) < 5, 'no jolt on the curve'); // worst today: 0.21 m/s
}

// =============================================================== bank
say('\n# 3. Carving across a banked turn (flat run-in, bank rising to 35° on the right)');
{
  // Bank on the -x side (a right turn for a rider heading +z turns toward -x).
  const bank: Height = (x) => (x < -4 ? 0.5 * Math.min(1, (-4 - x) / 8) ** 1 * 0 + bankY(-x - 4) : 0);
  function bankY(d: number) {
    // Circular-ish rise: slope grows from 0 to tan(35°) over 8 m, then constant.
    const t = Math.tan((35 * Math.PI) / 180);
    return d < 8 ? (t * d * d) / 16 : t * 4 + t * (d - 8);
  }
  for (const v0 of [10, 16]) {
    const { world, rider } = setup(bank);
    start(world, rider, bank, new THREE.Vector3(0, 0, -40), 0, v0);
    const out = sim(world, rider, 4, (t) => ({ steer: t > 0.6 ? 0.9 : 0 }));
    let turned = 0;
    for (let i = 1; i < out.length; i++) {
      const d = Math.atan2(out[i].v.x, out[i].v.z) - Math.atan2(out[i - 1].v.x, out[i - 1].v.z);
      turned += Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
    }
    const maxUp = Math.max(...out.map((s) => s.p.y - 0.85));
    const steepest = Math.max(...out.filter((s) => s.state === 'ride').map((s) => deg(Math.acos(Math.min(1, s.n.y)))));
    const airs = out.filter((s) => s.state === 'air').length;
    const minSp = Math.min(...out.map((s) => s.speed));
    say(`v0 ${v0} m/s, holding a right carve into the bank for 3.4 s: path turned ${fmt(deg(turned), 0)}° in all, rode ${fmt(maxUp, 2)} m up the bank onto ${fmt(steepest, 0)}° snow and back down, slowest ${fmt(minSp, 1)} m/s (trading speed for height), air steps ${airs}; worst speed jump ${fmt(speedJump(out), 3)} m/s; worst board-normal step ${fmt(normalJerk(out), 1)}°`);
    check(airs === 0, 'stays on the snow through the bank');
    check(speedJump(out) < 0.3 && normalJerk(out) < 8, 'no jolt on the bank');
  }
}

// =============================================================== halfpipe
say('\n# 4. Halfpipe wall to wall (7 m half floor, 6.5 m walls, no pumping, no steering)');
{
  const { world, rider } = setup(flat);
  const frame = new THREE.Object3D();
  const hp = new Halfpipe(frame, 0, -80, 200, 7, 6.5, { deck: 3, speedCheck: false });
  trimesh(world, pipeWallGeometry(hp));
  rider.pipes = [hp];
  start(world, rider, flat, new THREE.Vector3(0, 0, 0), Math.PI / 2, 9);
  // Already in the pipe after settling: give it the starting speed across.
  (rider as unknown as { pipe: { vs: number } }).pipe.vs = 9;
  const out = sim(world, rider, 30);
  // Peaks on each side.
  const peaks: string[] = [], heights: number[] = [];
  let lastSide = 0, best = 0;
  const floorSpeeds: number[] = [];
  for (let i = 1; i < out.length; i++) {
    const l = hp.toLocal(out[i].p);
    const side = Math.abs(l.x) > hp.flat ? Math.sign(l.x) : 0;
    if (side !== 0) best = Math.max(best, l.y - 0.85);
    if (side === 0 && lastSide !== 0) {
      peaks.push(`${lastSide > 0 ? 'R' : 'L'} ${fmt(best, 2)} m`);
      heights.push(best);
      best = 0;
    }
    if (Math.abs(l.x) < 0.2) floorSpeeds.push(out[i].speed);
    lastSide = side;
  }
  say(`peaks: ${peaks.slice(0, 10).join(', ')}`);
  say(`speed through the middle of the floor, pass by pass: ${floorSpeeds.filter((_, i, a) => i === 0 || Math.abs(a[i] - a[i - 1]) > 0.01).slice(0, 10).map((v) => fmt(v, 2)).join(', ')} m/s`);
  say(`worst speed jump ${fmt(speedJump(out), 3)} m/s; states ${states(out).split(' → ').length} changes`);
  check(heights.length >= 3 && heights.every((h, i) => i === 0 || h < heights[i - 1]), 'each wall is lower than the last without pumping (no free energy)');
  check(speedJump(out) < 0.25, 'no jolt between floor and walls');
}

say('\n# 4b. Mountain Run halfpipe entrance and rising wall catches');
{
  // Match the 14-degree run, the solid deck and the 10 m taper. Test the
  // actual body after Rapier steps, including the frame contact changes hands.
  const frame = new THREE.Object3D();
  frame.rotation.x = THREE.MathUtils.degToRad(14);
  const hp = new Halfpipe(frame, 0, 300, 80, 7, 6.5, { taperIn: 10, deck: 3 });
  const world = new RAPIER.World({ x: 0, y: -G, z: 0 });
  world.timestep = DT;
  trimesh(world, new THREE.PlaneGeometry(140, 140).rotateX(-Math.PI / 2).translate(0, 0, 340).applyMatrix4(frame.matrixWorld));
  trimesh(world, pipeWallGeometry(hp).applyMatrix4(frame.matrixWorld));
  const rider = new Rider(new THREE.Scene(), world, RAPIER);
  rider.pipes = [hp];
  world.step();
  for (const side of [-1, 1]) for (const taper of [true, false]) for (const flip of [0, 1, -1]) {
    const v = new THREE.Vector3(), vx = 16 * side, vz = taper ? 0 : 4, release = taper ? 8 : 26;
    rider.spawn(hp.toWorld(v.set(taper ? -4 * side : 0, 0.845, taper ? 301.1 : 332)), Math.atan2(vx, vz));
    rider.rigidBody!.setLinvel(hp.dirToWorld(v.set(vx, 0, vz)), true);
    let low = Infinity, step = 0, air = -1, landed = '', solid = false;
    const last = hp.toLocal(rider.rigidBody!.translation());
    for (let i = 0; i < (taper ? 82 : 50); i++) {
      const turn = i > release && i <= release + 20;
      rider.prePhysics({ steer: 0, tuck: turn && flip > 0 ? 1 : 0, brake: turn && flip < 0 ? 1 : 0,
        jump: i >= 2 && i < release, grab: turn && flip !== 0 }, DT);
      world.step();
      rider.postPhysics();
      const p = hp.toLocal(rider.rigidBody!.translation());
      const dx = Math.max(0, Math.abs(p.x) - hp.flat);
      low = Math.min(low, taper ? p.y : hp.radius - Math.hypot(dx, hp.radius - p.y));
      step = Math.max(step, last.distanceTo(p));
      last.copy(p);
      if (rider.state === 'air' && air < 0) air = i;
      if (air >= 0 && rider.state !== 'air' && !landed) {
        landed = rider.state;
        solid = !rider.capsule!.isSensor();
      }
    }
    const caught = taper ? solid && landed === (flip ? 'bail' : 'ride') : landed === 'pipe';
    check(air === release && caught && low > 0.45 && step < 0.45,
      `${taper ? 'entrance' : 'rising'} side ${side} flip ${flip} -> ${landed} at least ${fmt(low, 2)} m clear, max step ${fmt(step, 2)} m`);
  }
  // With the original vertical release, both airs still have room for a clean flip.
  for (const [speed, expected] of [[13.25, 64], [13.5, 70]]) {
    rider.spawn(hp.toWorld(new THREE.Vector3(0, 0.845, 332)), Math.atan2(speed, 4));
    rider.rigidBody!.setLinvel(hp.dirToWorld(new THREE.Vector3(speed, 0, 4)), true);
    let clean = false, airticks = 0;
    rider.onTrick = t => { clean = t.landing === 'clean' && Math.abs(t.flips) === 1; };
    for (let i = 0; i < 185; i++) {
      const rotate = airticks > 0 && airticks <= 20;
      rider.prePhysics({ steer: 0, tuck: rotate ? 1 : 0, brake: 0, jump: false, grab: rotate }, DT);
      world.step();
      rider.postPhysics();
      if (rider.state === 'air') airticks++;
    }
    check(clean && rider.state === 'pipe' && Math.abs(airticks - expected) <= 2, `clean lip flip at ${speed} m/s back to the wall in ${airticks} ticks`);
  }
  world.free();
}

say('\n# 4c. Roll into a wall catch without a one-frame redirect');
for (const [half, vx, vz] of [[true, 17, 5], [true, -16, 8], [false, 14, 6], [false, 18, 2]] as const) {
  const frame = new THREE.Object3D();
  frame.rotation.x = THREE.MathUtils.degToRad(14);
  const hp = new Halfpipe(frame, 0, 0, 100, half ? 7 : 4, half ? 6.5 : 4, { left: half, speedCheck: half, captureOpen: 2.5 });
  const { world, rider } = setup((_x, z) => -z * Math.tan(frame.rotation.x), 120);
  trimesh(world, pipeWallGeometry(hp).applyMatrix4(frame.matrixWorld));
  rider.pipes = [hp];
  world.step();
  rider.spawn(hp.toWorld(new THREE.Vector3(half ? 0 : 2, 0.875, 20)), Math.atan2(vx, vz));
  rider.rigidBody!.setLinvel(hp.dirToWorld(new THREE.Vector3(vx, 0, vz)), true);
  const board = (rider as unknown as { visual: THREE.Group }).visual;
  const last = new THREE.Vector3(), nose = new THREE.Vector3(), steps: number[] = [];
  let flew = false, caught = -1, aligned = false, crossed = false;
  sim(world, rider, 6, undefined, s => {
    nose.set(0, 0, 1).applyQuaternion(board.quaternion);
    steps.push(deg(nose.angleTo(last)));
    last.copy(nose);
    if (s.state === 'air') flew = true;
    if (flew && s.state === 'pipe' && caught < 0) caught = steps.length - 1;
    if (caught >= 0 && steps.length === caught + 31) aligned = Math.abs(nose.dot(s.v.normalize())) > 0.98;
    if (caught >= 0 && (half ? hp.toLocal(s.p).x * Math.sign(vx) < -hp.flat : s.state === 'ride')) crossed = true;
    return crossed;
  });
  const peak = Math.max(...steps.slice(caught - 16));
  check(caught > 16 && aligned && crossed && peak < 9,
    `${half ? 'half' : 'quarter'}pipe ${vx} m/s across: max board step ${fmt(peak)} deg, lined up ${aligned}, rode through ${crossed}`);
}

// =============================================================== ramps
function kickerGeo(x: number, z: number, width: number, length: number, height: number, sink: number) {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.3);
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    shape.lineTo(t * length, (height + sink) * Math.pow(t, 1.6) - sink);
  }
  shape.lineTo(length + height * 0.6, height * 0.92);
  shape.lineTo(length + height * 1.6, -0.3);
  shape.lineTo(0, -0.3);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, curveSegments: 1 });
  geo.rotateY(-Math.PI / 2);
  geo.translate(width / 2 + x, 0, z);
  const idx = new Uint32Array(geo.getAttribute('position').count).map((_, i) => i);
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  return geo;
}
say('\n# 5 & 6. Ramp (2 m kicker, 8 m long) at low and high speed, flat ground');
for (const sink of [0, 0.04]) {
  for (const v0 of [6, 16]) {
    const { world, rider } = setup(flat);
    trimesh(world, kickerGeo(0, 0, 8, 8, 2, sink));
    start(world, rider, flat, new THREE.Vector3(0, 0, -12), 0, v0);
    const out = sim(world, rider, 5);
    const before = out.find((s) => s.p.z > -1.2)!;
    const onRamp = out.filter((s) => s.p.z > -0.5 && s.p.z < 7.5 && s.state === 'ride');
    let entryLoss = 0;
    for (let i = 1; i < onRamp.length; i++) {
      const exp = -G * onRamp[i - 1].v.clone().normalize().y * DT;
      entryLoss = Math.max(entryLoss, onRamp[i - 1].speed - onRamp[i].speed + exp);
    }
    const lip = out.find((s) => s.state === 'air');
    const ideal = Math.sqrt(Math.max(0, before.speed ** 2 - 2 * G * 2));
    const air = out.filter((s) => s.state === 'air').length * DT;
    say(`${sink ? 'sunk 4 cm (new)' : 'flush edge (old)'}, v0 ${v0} m/s: ${lip ? `leaves the lip at ${fmt(lip.speed, 2)} m/s, ${fmt(deg(Math.atan2(lip.v.y, Math.hypot(lip.v.x, lip.v.z))), 0)}° up (limit with no friction or air drag ${fmt(ideal, 2)} m/s), air ${fmt(air, 2)} s` : `doesn't reach the lip (rolls back), max ${fmt(Math.max(...out.map((s) => s.p.y - 0.85)), 2)} m up`}; worst step loss on the ramp ${fmt(entryLoss, 3)} m/s`);
    if (v0 === 6) check(!lip, 'too slow for the lip: rolls back');
    else check(!!lip && lip.speed > ideal * 0.85 && lip.speed < ideal + 0.05, 'leaves the lip near the no-friction limit, never above it');
    check(entryLoss < 0.2, 'no speed snag on the ramp');
  }
}

// =============================================================== landing
say('\n# 7. Landing on an angled surface (off a 3 m high deck at 10 m/s onto ground of different angles)');
for (const a of [0, 15, 30, 40]) {
  const t = Math.tan((a * Math.PI) / 180);
  const ground: Height = (_x, z) => (z < 0 ? -0.5 : -Math.max(0, z) * t);
  const { world, rider } = setup(ground);
  // The deck: a box whose top is 3 m up, ending at z = 0.
  world.createCollider(RAPIER.ColliderDesc.cuboid(20, 1.75, 20).setTranslation(0, 1.25, -20).setFriction(0.05));
  const landings: { impact: number; grade: string }[] = [];
  let lastImpact = 0;
  rider.onLand = (im) => { lastImpact = im; };
  rider.onTrick = (tr) => { landings.push({ impact: lastImpact, grade: tr.landing }); };
  rider.spawn(new THREE.Vector3(0, 3.9, -8), 0);
  for (let i = 0; i < 20; i++) {
    rider.prePhysics({ steer: 0, tuck: 0, brake: 0, jump: false, grab: false }, DT);
    rider.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true);
    world.step();
    rider.postPhysics();
  }
  rider.rigidBody!.setLinvel({ x: 0, y: 0, z: 10 }, true);
  const out = sim(world, rider, 4);
  const takeoff = out.findIndex((s) => s.state === 'air');
  const landI = out.findIndex((s, i) => i > takeoff && out[i - 1].state === 'air' && s.state !== 'air');
  const vBefore = out[landI - 1].speed, vAfter = out[Math.min(out.length - 1, landI + 2)].speed;
  const n = out[landI].n;
  const intoSlope = -out[landI - 1].v.dot(n);
  const reAir = out.slice(landI + 1, landI + 40).filter((s) => s.state === 'air').length;
  const grade = landings.length ? landings[landings.length - 1].grade : 'clean (nothing to report)';
  void grade;
  say(`${a}° ground: lands ${fmt(out[landI].p.z, 1)} m out at ${fmt(vBefore, 1)} m/s, ${fmt(intoSlope, 1)} m/s into the slope → ${grade}; speed after ${fmt(vAfter, 1)} m/s; board normal on touchdown ${fmt(deg(Math.acos(n.y)), 0)}°; bounce steps after touchdown ${reAir}; legs fold ${fmt(-Math.min(...out.slice(landI, landI + 60).map((s) => s.leg)) * 100, 0)} cm and are back to the stance ${fmt(((out.slice(landI).findIndex((s, i) => i > 5 && Math.abs(s.leg) < 0.03)) * DT), 2)} s later; ends ${rider.state}`);
  check(rider.state === 'ride' && reAir === 0, 'rides away without a bounce');
  check(vAfter > vBefore * 0.65 && vAfter < vBefore, 'keeps most of its speed, gains none');
  check(Math.abs(deg(Math.acos(n.y)) - a) < 1, 'board lies on the slope at touchdown');
}

// =============================================================== second pass
/** Speed change across each change of state (ride ↔ pipe ↔ air), less what gravity explains. */
function handoffs(out: Sample[]) {
  const r: { label: string; dv: number }[] = [];
  for (let i = 1; i < out.length; i++) {
    const a = out[i - 1], b = out[i];
    if (a.state === b.state) continue;
    const exp = -G * a.v.clone().normalize().y * DT;
    r.push({ label: `${a.state}→${b.state}`, dv: b.speed - a.speed - exp });
  }
  return r;
}
const handoffJumps = (out: Sample[]) => handoffs(out).map((h) => `${h.label} ${h.dv >= 0 ? '+' : ''}${fmt(h.dv, 3)}`).join(', ') || 'none';

say('\n# 8. Momentum across the hand-offs between riding and the pipe');
{
  // Into the quarterpipe from the snow, up, back down and out onto the snow.
  for (const [label, yaw] of [['straight in', Math.PI / 2], ['45° in', Math.PI / 4]] as const) {
    const { world, rider } = quarterpipeWorld();
    start(world, rider, flat, new THREE.Vector3(-6, 0, 0), yaw, 9);
    const out = sim(world, rider, 6);
    say(`quarterpipe ${label} at 9 m/s: ${handoffJumps(out)}`);
    check(handoffs(out).length >= 2 && handoffs(out).every((h) => Math.abs(h.dv) < 0.05), 'speed carries across snow and wall');
  }
  // Ollie out of the halfpipe floor and come back down into it.
  const { world, rider } = setup(flat);
  const hp = new Halfpipe(new THREE.Object3D(), 0, -80, 200, 7, 6.5, { deck: 3, speedCheck: false });
  trimesh(world, pipeWallGeometry(hp));
  rider.pipes = [hp];
  start(world, rider, flat, new THREE.Vector3(0, 0, 0), Math.PI / 2, 9);
  (rider as unknown as { pipe: { vs: number } }).pipe.vs = 13;
  const out = sim(world, rider, 8);
  say(`halfpipe walls at 13 m/s (airs off both walls and back in): ${handoffJumps(out)}`);
  check(handoffs(out).length >= 2 && handoffs(out).every((h) => h.dv < 0.05 && h.dv > -1), 'airs off the walls lose a little speed at most, gain none');
}

say('\n# 8b. Rolling off the shrinking edge of a quarterpipe');
for (const [radius, floor, length, angle, distance, across, along, rolls] of [
  [4, 4, 14, 14, 4, 3, 8, true], [4, 4, 14, 14, 11, 8, 8, false],
  [5, 3, 3, 16, 1.4, 2, 4, true], [5, 3, 3, 16, 3, 8, 4, false],
] as const) {
  const frame = new THREE.Object3D();
  frame.rotation.x = THREE.MathUtils.degToRad(angle);
  const hp = new Halfpipe(frame, 0, -50, 65, floor, radius, { left: false, taperOut: length, captureOpen: 2.5, speedCheck: false });
  const { world, rider } = setup((_x, z) => -z * Math.tan(frame.rotation.x), 60);
  trimesh(world, pipeWallGeometry(hp).applyMatrix4(frame.matrixWorld));
  rider.pipes = [hp];
  world.step();
  const v = hp.dirToWorld(new THREE.Vector3(across, 0, along));
  rider.spawn(hp.toWorld(new THREE.Vector3(floor - 0.2, 0.845, 15 - distance)), Math.atan2(v.x, v.z));
  rider.rigidBody!.setLinvel(v, true);
  const out = sim(world, rider, 1.2);
  const seam = out.findIndex(s => s.state === 'ride');
  say(length + ' m taper, ' + distance + ' m to end: ' + states(out));
  check(out[0].state === 'pipe' && (rolls
    ? seam > 0 && out.slice(seam).every(s => s.state === 'ride' && s.grounded) && rider.touchdown.age === -1
      && Math.abs(out[seam].speed - out[seam - 1].speed) < 0.1 && out[seam].p.distanceTo(out[seam - 1].p) < v.length() * DT * 1.2
    : out.some(s => s.state === 'air')), rolls ? 'continuous support, no hop or phantom touchdown' : 'higher edge still releases the rider');
  world.free();
}

// Alpine Park's short taper used to pull the rider back to the shrinking edge.
{
  const frame = new THREE.Object3D();
  frame.rotation.x = THREE.MathUtils.degToRad(16);
  const hp = new Halfpipe(frame, 0, -33, 48, 3, 5, { left: false, taperOut: 3, captureOpen: 2.5, speedCheck: false });
  const { world, rider } = setup((_x, z) => -z * Math.tan(frame.rotation.x), 60);
  trimesh(world, pipeWallGeometry(hp).applyMatrix4(frame.matrixWorld));
  rider.pipes = [hp];
  world.step();
  const v = hp.dirToWorld(new THREE.Vector3(10, 0, 16));
  rider.spawn(hp.toWorld(new THREE.Vector3(1, 0.845, 3)), Math.atan2(v.x, v.z));
  rider.rigidBody!.setLinvel(v, true);
  const out = sim(world, rider, 1, () => ({ tuck: 1 }));
  const i = out.findIndex(s => s.state === 'air');
  const step = out[i].p.clone().sub(out[i - 1].p);
  check(i > 0 && out[i - 1].state === 'pipe' && step.dot(out[i].v) > 0 && hp.dirToLocal(step).x > 0
    && step.length() < out[i].speed * DT * 1.05, 'angled exit keeps moving outward at the speed of the board');
  world.free();
}

say('\n# 9. Steering on the pipe floor vs carving on the snow (full steer, 12 m/s)');
{
  const lat = (out: Sample[]) => {
    let w = 0;
    for (let i = 2; i < out.length; i++) {
      const a = out[i].v.clone().sub(out[i - 1].v).divideScalar(DT);
      const v = out[i].v.clone().normalize();
      a.addScaledVector(v, -a.dot(v)); // sideways part only
      a.y = 0;
      w = Math.max(w, a.length() / G);
    }
    return w;
  };
  const ramp = (out: Sample[]) => {
    const i = out.findIndex((s) => lat([out[0], out[0], s]) > 0); void i;
    return '';
  };
  void ramp;
  const s1 = setup(flat);
  start(s1.world, s1.rider, flat, new THREE.Vector3(0, 0, 0), 0, 12);
  const snow = sim(s1.world, s1.rider, 1.2, () => ({ steer: 1 }));
  const { world, rider } = setup(flat);
  const hp = new Halfpipe(new THREE.Object3D(), 0, -80, 200, 7, 6.5, { deck: 3, speedCheck: false });
  trimesh(world, pipeWallGeometry(hp));
  rider.pipes = [hp];
  start(world, rider, flat, new THREE.Vector3(0, 0, 0), 0, 0);
  const P = (rider as unknown as { pipe: { vs: number; vz: number } }).pipe;
  P.vs = 0; P.vz = 12;
  const pipe = sim(world, rider, 0.6, () => ({ steer: 1 }));
  const first = (out: Sample[]) => {
    // sideways g in the first 0.1 s: an instant turn shows up as full g at once
    const head = out.slice(0, 7);
    return lat(head);
  };
  say(`snow carve: peak sideways ${fmt(lat(snow), 2)} g, in the first 0.1 s ${fmt(first(snow), 2)} g`);
  say(`pipe floor: peak sideways ${fmt(lat(pipe), 2)} g, in the first 0.1 s ${fmt(first(pipe), 2)} g`);
  check(lat(snow) < 2.5 && lat(pipe) < 2.5, 'steering stays under 2.5 g on both');
}

say('\n# 10. Board sampling on steep ground and at edges');
{
  // Traverse across a 40° slope: the board should lie on the slope.
  for (const a of [25, 40]) {
    const t = Math.tan((a * Math.PI) / 180);
    const h: Height = (x) => -x * t;
    const { world, rider } = setup(h);
    start(world, rider, h, new THREE.Vector3(0, 0, 0), 0, 8); // heading +z = across the fall line
    const out = sim(world, rider, 1.5);
    const truth = new THREE.Vector3(t, 1, 0).normalize();
    const errs = out.filter((s) => s.state === 'ride').map((s) => deg(s.n.angleTo(truth)));
    say(`${a}° traverse: board normal error worst ${fmt(Math.max(...errs), 1)}°, worst step ${fmt(normalJerk(out), 1)}°, air steps ${out.filter((s) => s.state === 'air').length}`);
    check(errs.length > 0 && Math.max(...errs) < 1 && !out.some((s) => s.state === 'air'), 'board lies on the slope and stays on it');
  }
  // Ride along the side edge of a 0.3 m step with the board's heel edge over it.
  const step: Height = (x) => (x < 0 ? 0.3 : 0);
  for (const x0 of [0.1, -0.1]) {
    const { world, rider } = setup(step);
    start(world, rider, step, new THREE.Vector3(x0, 0, 0), 0, 6);
    const out = sim(world, rider, 2);
    const air = out.filter((s) => s.state === 'air').length;
    say(`along a 0.3 m step edge (centre ${x0 > 0 ? 'just off' : 'just on'} the top): worst normal step ${fmt(normalJerk(out), 1)}°, air steps ${air}, speed ${fmt(out[0].speed, 1)} → ${fmt(out[out.length - 1].speed, 1)} m/s`);
    check(normalJerk(out) < 2, 'the board does not twitch at the edge');
  }
  // Ride straight off the end of a table (nose samples miss the table first).
  const table: Height = (_x, z) => (z < 0 ? 0 : -0.25);
  {
    const { world, rider } = setup(table);
    start(world, rider, table, new THREE.Vector3(0, 0, -6), 0, 6);
    const out = sim(world, rider, 2);
    say(`rolling off a 0.25 m drop at 6 m/s: worst normal step ${fmt(normalJerk(out), 1)}°, ${states(out)}`);
    check(normalJerk(out) < 2 && rider.state === 'ride', 'rolls off the drop smoothly');
  }
}

say('\n# 11. Landing on a curved transition (jumping into the quarterpipe wall from the snow)');
for (const v0 of [7, 10]) {
  const { world, rider, hp } = quarterpipeWorld();
  let grade = 'clean (nothing to report)', impact = 0;
  rider.onLand = (im) => { impact = im; };
  rider.onTrick = (tr) => { grade = tr.landing; };
  start(world, rider, flat, new THREE.Vector3(-4, 0, 0), Math.PI / 2, v0);
  // Ollie about 1.5 m before the wall so you come down on the transition.
  const out = sim(world, rider, 4, (t) => ({ jump: t < 0.25 }));
  const landI = out.findIndex((s, i) => i > 0 && out[i - 1].state === 'air' && s.state !== 'air');
  const l = landI >= 0 ? hp.toLocal(out[landI].p) : null;
  const where = l ? (Math.abs(l.x) > hp.flat ? `on the wall ${fmt(l.y - 0.85, 2)} m up` : 'on the floor') : 'never';
  const reAir = landI >= 0 ? out.slice(landI + 1, landI + 40).filter((s) => s.state === 'air').length : 0;
  const vb = landI > 0 ? out[landI - 1].speed : NaN, va = landI >= 0 ? out[Math.min(out.length - 1, landI + 2)].speed : NaN;
  say(`v0 ${v0} m/s: lands ${where}, impact ${fmt(impact, 1)} m/s → ${grade}; speed ${fmt(vb, 2)} → ${fmt(va, 2)} m/s; bounce steps ${reAir}; ${states(out)}`);
  check(landI >= 0 && reAir === 0 && !out.some((s) => s.state === 'bail'), 'lands on the transition without a bounce or a bail');
  check(va < vb && va > vb * 0.55, 'keeps more than half its speed, gains none');
}

say('\n# 12. Air out of the quarterpipe (straight up the 4 m wall, over the coping and back in)');
for (const v0 of [11, 13, 60 / 3.6]) {
  const { world, rider, hp } = quarterpipeWorld();
  let grade = 'clean (nothing to report)', impact = 0;
  rider.onLand = (im) => { impact = im; };
  rider.onTrick = (tr) => { grade = tr.landing; };
  start(world, rider, flat, new THREE.Vector3(-6, 0, 0), Math.PI / 2, v0);
  const out = sim(world, rider, 6);
  const airI = out.findIndex((s) => s.state === 'air');
  const backI = out.findIndex((s, i) => i > airI && airI >= 0 && s.state === 'pipe');
  const top = Math.max(...out.map((s) => hp.toLocal(s.p).y));
  const foot = out.find(s => s.state === 'pipe' && Math.abs(hp.toLocal(s.p).x) >= hp.flat)?.speed ?? NaN;
  const lip = airI >= 0 ? out[airI - 1].speed : NaN;
  const exit = out[airI]?.speed ?? NaN;
  say(`climb / lip / launch / before catch / after catch (km/h): ${[foot, lip, exit, out[backI-1]?.speed, out[backI+1]?.speed].map(x => fmt(x*3.6,2)).join(' / ')}`);
  check(exit < lip * 0.8 && exit > lip * 0.8 - G * DT * 2.2 && lip < foot, 'gravity and friction on the climb, original upward speed at release');
  const incoming = out[backI-1]?.speed, caught = out[backI+1]?.speed;
  check(caught < incoming && caught >= incoming * 0.86, 'catch keeps at least 86% of incoming speed without a boost');
  const back = backI >= 0 ? out[backI].speed : NaN;
  say(`v0 ${v0} m/s: leaves the coping at ${fmt(lip, 2)} m/s, the rider's centre peaks ${fmt(top - hp.radius, 2)} m above it, air ${airI >= 0 && backI >= 0 ? fmt(out[backI].t - out[airI].t, 2) : '-'} s, back on the wall at ${fmt(back, 2)} m/s (impact ${fmt(impact, 1)} m/s → ${grade}); ${states(out)}`);
  check(airI >= 0 && backI > airI && !out.some((s) => s.state === 'bail'), 'airs out over the coping and lands back on the wall');
}
{
  // Dropping back in: part of the speed into the wall turns down along it, including an aligned tuck, unless you brake.
  const ref = quarterpipeWorld();
  start(ref.world, ref.rider, flat, new THREE.Vector3(-6, 0, 0), Math.PI / 2, 13);
  const trace = sim(ref.world, ref.rider, 6);
  const takeoff = trace.findIndex(s => s.state === 'air');
  const dropTime = trace.find((s,i) => i > takeoff && s.state === 'pipe')!.t;
  const drop = (input: Partial<RideInput>, keep: number, turn = 0) => {
    const was = FEEL.pipeReentryKeep;
    (FEEL as { pipeReentryKeep: number }).pipeReentryKeep = keep;
    const { world, rider, hp } = quarterpipeWorld();
    start(world, rider, flat, new THREE.Vector3(-6, 0, 0), Math.PI / 2, 13);
    // Pressed just before touchdown (based on a coast trace): held longer in the air, down is a flip.
    const coast = dropTime;
    const out = sim(world, rider, 6, (t) => {
      if (t <= coast - 0.1 || rider.state !== 'air') return {};
      if (turn) rider.yaw = Math.PI / 2 + turn;
      return input;
    });
    (FEEL as { pipeReentryKeep: number }).pipeReentryKeep = was;
    const up = out.findIndex((s) => s.state === 'air');
    const back = out.findIndex((s, i) => i > up && up >= 0 && s.state === 'pipe');
    const foot = out.find((s, i) => i > back && back >= 0 && Math.abs(hp.toLocal(s.p).x) <= hp.flat);
    return { up, back, fall: back > 0 ? out[back - 1].speed : NaN, touch: back > 0 ? out[back + 1].speed : NaN, foot: foot?.speed ?? NaN, bail: out.some((s) => s.state === 'bail') };
  };
  const off = drop({}, 0), on = drop({}, FEEL.pipeReentryKeep);
  const tuckOff = drop({ tuck: 1 }, 0), tuckOn = drop({ tuck: 1 }, FEEL.pipeReentryKeep);
  const brakeOff = drop({ brake: 1 }, 0), brakeOn = drop({ brake: 1 }, FEEL.pipeReentryKeep);
  say(`13 m/s, back at the foot of the wall: no input ${fmt(off.foot, 2)} → ${fmt(on.foot, 2)} m/s, tucked at touchdown ${fmt(tuckOff.foot, 2)} → ${fmt(tuckOn.foot, 2)}, braking at touchdown ${fmt(brakeOff.foot, 2)} → ${fmt(brakeOn.foot, 2)}`);
  check(Math.abs(on.foot - 8.97) < 0.02 && on.foot > off.foot + 0.39 && on.foot < off.foot + FEEL.pipeReentryMax && on.touch < on.fall, 'a clean drop back in keeps more speed, within the cap, and touching down never speeds you up');
  check(on.up === off.up && on.back === off.back && !on.bail, 'same launch and same touchdown moment');
  const reverse = drop({ tuck: 1 }, FEEL.pipeReentryKeep, Math.PI);
  const sideways = drop({ tuck: 1 }, FEEL.pipeReentryKeep, Math.PI / 2);
  check(tuckOn.foot === on.foot && reverse.foot === on.foot && tuckOn.touch < tuckOn.fall, 'aligned in either stance, tucking on contact keeps the same capped recovery');
  check(sideways.foot === tuckOff.foot && brakeOn.foot === brakeOff.foot, 'no recovery for a broadside tuck or brake');
}

// The three outcomes of a crooked pipe return. Keep the original
// grading thresholds and test the collision after handing back to Rapier.
for (const half of [false, true]) for (const pitch of [0.66, 1.02, 2.4]) {
  const { world, rider } = setup(flat, 120);
  const hp = new Halfpipe(new THREE.Object3D(), 0, -80, 200, 4, half ? 6.5 : 4, { left: half, deck: 3, speedCheck: false });
  trimesh(world, pipeWallGeometry(hp));
  rider.pipes = [hp];
  start(world, rider, flat, new THREE.Vector3(half ? 0 : -6, 0, 0), Math.PI / 2, 16.67);
  // Settling puts the halfpipe rider on the curved solver already.
  if (half) (rider as unknown as { pipe: { vs: number } }).pipe.vs = 16.67;
  let sawAir = false, bailed = false, shell = false, low = Infinity, late = false, graded = '';
  rider.onTrick = tr => { if (!graded) graded = tr.landing; };
  const out = sim(world, rider, 7, () => {
    if (!late && rider.state === 'air') {
      sawAir = true;
      rider.pitch = pitch;
      (rider as unknown as { flipAccum: number }).flipAccum = 2 * Math.PI + pitch;
    } else if (sawAir) late = true;
    bailed ||= rider.state === 'bail';
    shell ||= rider.snowballActive;
    if (sawAir) low = Math.min(low, rider.position.y);
    return {};
  });
  const sketch = pitch < FEEL.bailPitch;
  say(`${half ? 'Half' : 'Quarter'} pipe ${pitch} rad, grade ${graded}, lowest centre ${fmt(low, 3)} m, ball ${shell}, end ${out.at(-1)?.state}`);
  check(sawAir && late && graded === (sketch ? 'sketchy' : 'bail') && bailed !== sketch && low > 0.65
    && (pitch > 2 || !shell) && out.at(-1)?.state !== 'bail', 'sketch rides out, misses still crash, floor stays solid');
  world.free();
}

// Isolate drag from the existing pump. Change posture only on the way back.
for (const half of [false, true]) {
  const turn = (tuck: number) => {
    const { world, rider } = setup(flat, 36);
    const hp = new Halfpipe(new THREE.Object3D(), 0, -20, 40, 4, half ? 6.5 : 4, { left: half });
    rider.pipes = [hp];
    start(world, rider, flat, new THREE.Vector3(3, 0, 0), Math.PI / 2, 0);
    const p = (rider as unknown as { pipe: { vs: number; s: number } }).pipe;
    p.vs = 8;
    const pump = FEEL.pipePump;
    (FEEL as { pipePump: number }).pipePump = 0;
    const out = sim(world, rider, 4, () => ({ tuck: p.vs < 0 ? tuck : 0 }), () => p.vs < 0 && p.s <= hp.flat);
    (FEEL as { pipePump: number }).pipePump = pump;
    world.free();
    return { speed: -p.vs, peak: Math.max(...out.map(s => wallHeight(hp, s))), stays: out.every(s => s.state === 'pipe') };
  };
  const up = turn(0), low = turn(1);
  say('Return without pump force, radius ' + (half ? 6.5 : 4) + ' m, upright / tucked ' + fmt(up.speed, 3) + ' / ' + fmt(low.speed, 3));
  check(up.stays && low.stays && up.peak === low.peak && up.speed < low.speed && low.speed < 8, 'less drag on the return, same climb, no free speed');
}

say('\n# 12b. Same 60 km/h approach, lower air and an aligned return');
for (const half of [false, true]) {
  const frame = new THREE.Object3D();
  frame.rotation.x = THREE.MathUtils.degToRad(14);
  const floor = half ? 7 : 4, radius = half ? 6.5 : 4;
  const hp = new Halfpipe(frame, 0, -32, 80, floor, radius, { left: half, deck: 2.5, speedCheck: half, captureOpen: 2.5 });
  const ride = (tuck: number, pop = false) => {
    const { world, rider } = setup((_x, z) => -z * Math.tan(frame.rotation.x), 72);
    trimesh(world, pipeWallGeometry(hp).applyMatrix4(frame.matrixWorld));
    rider.pipes = [hp];
    world.step();
    rider.spawn(hp.toWorld(new THREE.Vector3(floor - 4, 0.845, 0)), Math.PI / 2);
    rider.rigidBody!.setLinvel(hp.dirToWorld(new THREE.Vector3(60 / 3.6, 0, 0)), true);
    const pipeState = rider as unknown as { pipe: { vs: number; vz: number } | null };
    let lip = NaN, launch = NaN, peak = 0, incoming = NaN, caught = NaN, foot = NaN, air = 0;
    for (let i = 0; i < 420; i++) {
      const prior = pipeState.pipe;
      const falling = rider.state === 'air' && hp.dirToLocal(rider.velocity).y < 0;
      const returning = falling || Number.isFinite(incoming);
      rider.prePhysics({ steer: 0, brake: 0, tuck: returning ? tuck : 0, jump: pop && !air, grab: false, airY: 0 }, DT);
      if (prior && rider.state === 'air') {
        lip = Math.abs(prior.vs);
        launch = hp.dirToLocal(rider.velocity).y;
      }
      if (falling && pipeState.pipe) {
        // At the catch, velocity is still the incoming one. The pipe
        // already holds the outgoing speed, before gravity and pumping.
        incoming = rider.speed;
        caught = Math.hypot(pipeState.pipe.vs, pipeState.pipe.vz);
      }
      world.step();
      rider.postPhysics();
      if (rider.state === 'bail') break;
      const p = hp.toLocal(rider.position);
      if (rider.state === 'air') {
        air++;
        peak = Math.max(peak, p.y - hp.radius);
      } else if (air && prior && rider.state === 'pipe') {
        if (Math.abs(p.x) <= floor) { foot = rider.speed; break; }
      }
    }
    world.free();
    return { lip, launch, peak, air, incoming, caught, foot };
  };
  const coast = ride(0), tuck = ride(1), pop = ride(0, true);
  const name = half ? 'Halfpipe' : 'Quarterpipe';
  say(`${name}: wall / vertical exit / fall / tucked catch / tucked floor (km/h): ${[tuck.lip,tuck.launch,tuck.incoming,tuck.caught,tuck.foot].map(v => fmt(v * 3.6, 2)).join(' / ')}, peak ${fmt(tuck.peak, 2)} m, air ${tuck.air} ticks, upright floor ${fmt(coast.foot * 3.6, 2)} km/h, pop ${fmt(pop.launch, 3)} m/s`);
  check(Math.abs(coast.launch - coast.lip * 0.8) < 1e-5 && coast.lip < 60 / 3.6 && coast.peak > 0,
    name + ': the original 80% vertical release after gravity and friction');
  check(Math.abs(pop.launch - 0.8 * (pop.lip + 0.7 * (FEEL.popBase + FEEL.popCharged))) < 1e-5
    && pop.peak > coast.peak && pop.foot > 0, name + ': full charge keeps the original pop and lands back inside');
  check(tuck.air === coast.air && tuck.peak === coast.peak && tuck.launch === coast.launch && tuck.caught === coast.caught
    && tuck.caught < tuck.incoming && tuck.caught >= 0.86 * tuck.incoming && tuck.foot > coast.foot,
    name + ': same air, a solid catch without a boost, more speed down the wall in a tuck');
}

say('\n# 12c. First wall, return and opposite climb on the Mountain Run profiles');
{
  function crossing(half: boolean, entry: number, tuck: number, charge: boolean, side = 1, missed = false) {
    const frame = new THREE.Object3D();
    frame.rotation.x = THREE.MathUtils.degToRad(14);
    const floor = half ? 7 : 4, radius = half ? 6.5 : 4, length = half ? 80 : 90;
    const hp = new Halfpipe(frame, 0, -0.4 * length, length, floor, radius, half
      ? { taperIn: 10, deck: 3, speedCheck: true }
      : { left: false, taperIn: 14, taperOut: 14, deck: 2.5, captureOpen: 2.5, speedCheck: false });
    const { world, rider } = setup((_x, z) => -z * Math.tan(frame.rotation.x), 75);
    trimesh(world, pipeWallGeometry(hp).applyMatrix4(frame.matrixWorld));
    rider.pipes = [hp];
    world.step();
    rider.spawn(hp.toWorld(new THREE.Vector3(side * (floor - 4), 0.845, 0)), side * Math.PI / 2);
    rider.rigidBody!.setLinvel(hp.dirToWorld(new THREE.Vector3(side * entry / 3.6, 0, 0)), true);
    const body = rider as unknown as { pipe: { s: number; vs: number; vz: number; z: number } | null; pitch: number };
    const up = [[], []] as number[][];
    let firstAir = false, bottom = NaN, high = 0, bail = false;
    for (let i = 0; i < 580; i++) {
      // Deliberately arrive over-rotated in the missed landing case.
      if (missed && rider.state === 'air' && hp.dirToLocal(rider.velocity).y < 0) body.pitch = 1.4;
      rider.prePhysics({ steer: 0, tuck, brake: 0, jump: charge && !firstAir, grab: false, airY: 0 }, DT);
      const p = body.pipe;
      if (p) {
        const height = hp.profile(p.s, p.z).y / radius;
        const marks = up[p.s * side > 0 ? 0 : 1];
        if (height > 0 && p.s * p.vs > 0 && marks.length < 4 && height >= marks.length / 4) {
          marks.push(3.6 * Math.abs(p.vs));
        }
        if (up[0].length && !height && !Number.isFinite(bottom)) bottom = 3.6 * Math.hypot(p.vs, p.vz);
      }
      world.step();
      rider.postPhysics();
      if (rider.state === 'bail') { bail = true; break; }
      if (rider.state === 'air') {
        firstAir = true;
        if (up[1].length) high = Math.max(high, hp.toLocal(rider.position).y - radius);
      }
      if (rider.state === 'ride' && up[0].length) break;
      if (entry < 30 && Number.isFinite(bottom)) break;
    }
    world.free();
    return { up, bottom, high, bail, firstAir };
  }
  for (const half of [false, true]) {
    const name = half ? 'Halfpipe' : 'Quarterpipe';
    const slow = crossing(half, 24, 0, false), coast = crossing(half, 60, 0, false);
    const charged = crossing(half, 60, 1, true);
    const matches = (row: number[], reference: number[]) =>
      reference.every((v, i) => Math.abs(row[i] - v) < 0.15);
    check(!slow.bail && !slow.firstAir && slow.bottom > 0, name + ': low climb rolls back without a launch');
    check(matches(coast.up[0], half ? [58.67, 52.27, 47.23, 41.65] : [58.67, 54.17, 51.10, 47.72]),
      name + ': coast at the foot, quarter, half and three-quarter heights matches the original');
    check(matches(charged.up[0], half ? [58.67, 56.09, 53.39, 50.57] : [58.83, 56.72, 54.77, 52.94])
      && Math.abs(charged.bottom - (half ? 69.08 : 61.96)) < 0.15 && !charged.bail,
      name + ': charged first wall and tucked speed off the return stay intact');
    check(crossing(half, 60, 0, false, 1, true).bail, name + ': a missed rotation still bails at wall contact');
    if (!half) continue;
    const mirrored = crossing(true, 60, 1, true, -1), fast = crossing(true, 80, 1, true);
    say('Across-wall speed on the second climb (km/h): ' + charged.up[1].map(v => fmt(v, 2)).join(' / '));
    check(matches(charged.up[1], [56.08, 46.07, 40.97, 36.05]) && matches(mirrored.up[1], charged.up[1])
      && charged.high > 1.8 && charged.high < 2.4 && !mirrored.bail, 'both directions settle on the opposite wall, with air still available');
    check(fast.up[1][2] > 40 && fast.up[1][2] < 46 && fast.high > 2 && fast.high < 3 && !fast.bail,
      'fast charged entry keeps a higher second air and clears the exit');
  }
}

say('\n# 13. Spins and flips in the air (off a deck at 10 m/s onto 30° ground; stick held 0.35 s after takeoff)');
for (const [label, inp, top] of [['3 m deck, spin', { steer: 1 }, 3], ['3 m deck, back flip', { brake: 1 }, 3], ['6 m deck, back flip', { brake: 1 }, 6], ['6 m deck, spin', { steer: 1 }, 6], ['3 m deck, no input', {}, 3]] as const) {
  const t = Math.tan((30 * Math.PI) / 180);
  const ground: Height = (_x, z) => (z < 0 ? -0.5 : -Math.max(0, z) * t);
  const { world, rider } = setup(ground);
  world.createCollider(RAPIER.ColliderDesc.cuboid(20, (top + 0.5) / 2, 20).setTranslation(0, (top - 0.5) / 2, -20).setFriction(0.05));
  let result = 'none';
  rider.onTrick = (tr) => { result = `${tr.name || 'straight air'} → ${tr.landing}`; };
  rider.spawn(new THREE.Vector3(0, top + 0.9, -8), 0);
  for (let i = 0; i < 20; i++) {
    rider.prePhysics({ steer: 0, tuck: 0, brake: 0, jump: false, grab: false }, DT);
    rider.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true);
    world.step();
    rider.postPhysics();
  }
  rider.rigidBody!.setLinvel({ x: 0, y: 0, z: 10 }, true);
  let tAir = -1;
  const out = sim(world, rider, 4, (tt) => {
    if (rider.state === 'air' && tAir < 0) tAir = tt;
    return tAir >= 0 && tt - tAir < 0.35 ? inp : {};
  });
  const td = rider.lastTouchdown;
  say(`${label}: ${result}; at touchdown heading off ${td ? fmt(deg(td.yawMis), 0) : '-'}°, nose off the slope ${td ? fmt(deg(td.pitchMis), 0) : '-'}°; ends ${rider.state}`);
  check(rider.state === 'ride' && result.endsWith('clean') && !!td && Math.abs(deg(td.yawMis)) < 15 && Math.abs(deg(td.pitchMis)) < 15, 'lands clean and rides away');
  void out;
}

say('\n# 13b. A grab changes wind-up without adding angular momentum');
{
  const { world, rider } = setup(flat, 48);
  world.step();
  const turn = (pick: 'indy' | 'nose' | 'tail' | 'stale' | 'melon' | undefined, spin: number, flip: number, sw = false) => {
    rider.spawn(new THREE.Vector3(0, 8.85, 0), sw ? Math.PI : 0);
    rider.rigidBody!.setLinvel({ x: 0, y: 1, z: 14 }, true);
    const r = rider as unknown as { spinVel: number; flipVel: number; pitch: number; grabSpin: number; grabFlip: number };
    let angle = 0, rate = 0, tail = 0;
    for (let i = 0; i < 120; i++) {
      const cmd = i > 2 && i <= 28;
      rider.prePhysics({ steer: 0, tuck: 0, brake: 0, jump: false, grab: !!pick && i >= 2 && i < 32, pick,
        airX: cmd ? spin : 0, airY: cmd ? flip : 0 }, DT);
      world.step();
      rider.postPhysics();
      if (rider.state !== 'air') break;
      if (i === 18) {
        angle = spin ? Math.abs(rider.yaw - (sw ? Math.PI : 0)) : Math.abs(r.pitch);
        rate = Math.abs(r.spinVel) + Math.abs(r.flipVel);
      }
      if (i > 42) tail = Math.max(tail, Math.abs(r.grabSpin), Math.abs(r.grabFlip));
    }
    return { angle, rate, tail, state: rider.state, yaw: rider.yaw, pitch: r.pitch, z: rider.position.z };
  };
  for (const sw of [false, true]) for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const plain = turn(undefined, x, y, sw);
    const compact = turn('indy', x, y, sw), long = turn('nose', x, y, sw);
    const grabs = [compact, long, turn('tail', x, y, sw), turn('melon', x, y, sw), turn('stale', x, y, sw)];
    say((sw ? 'Switch' : 'Forward') + ' ' + (x ? 'spin ' + x : 'flip ' + y) + ', Indy / neutral / Nose in degrees: '
      + [compact, plain, long].map(m => fmt(deg(m.angle), 2)).join(' / '));
    check(compact.angle > plain.angle && plain.angle > long.angle && grabs.every(m => m.rate === plain.rate), 'compact turns sooner and a reach turns later at equal momentum');
    check(grabs.every(m => m.tail === 0 && m.state === plain.state && m.z === plain.z
      && Math.abs(m.yaw - plain.yaw) < 1e-8 && Math.abs(m.pitch - plain.pitch) < 1e-8), 'no residual turn, altered flight or changed landing');
  }
  const still = turn('indy', 0, 0);
  check(!still.angle && !still.rate && !still.yaw && !still.pitch && !still.tail, 'a grab alone starts no rotation');
  world.free();
}

say('\n# 14. Touchdown record (one per landing, same numbers the landing is graded on)');
{
  const h: Height = (_x, z) => -0.25 * z;
  const { world, rider } = setup(h);
  const T = rider.touchdown, point = T.point, normal = T.normal;
  const drop = (up: number, steps: number) => {
    rider.spawn(new THREE.Vector3(0, up, 0), 0);
    rider.rigidBody!.setLinvel({ x: 0, y: -4, z: 9 }, true);
    const fresh = T.age === -1 && T.velocity.lengthSq() === 0 && T.point.lengthSq() === 0 && T.impact === 0;
    const before = T.count;
    let graded = 0, landed = -1, right = true;
    rider.onLand = (impact) => {
      graded++;
      const at = rider.position.clone().addScaledVector(rider.contactNormal, -(rider as unknown as { surfaceDist: number }).surfaceDist);
      right &&= T.count === before + graded && T.age === 0 && T.impact === impact && T.normal.equals(rider.contactNormal) && T.point.distanceTo(at) < 1e-9 && T.velocity.dot(T.normal) < -1;
    };
    for (let i = 0; i < steps; i++) {
      rider.prePhysics({ steer: 0, tuck: 0, brake: 0, jump: false, grab: false }, DT);
      if (graded === 1 && landed < 0) landed = i;
      world.step();
      rider.postPhysics();
    }
    return { fresh, graded, right, count: T.count - before, age: T.age, since: steps - 1 - landed };
  };
  const a = drop(2.5, 60), b = drop(2.5, 60), none = drop(30, 10);
  say(`first ride: ${a.graded} landing, record age ${a.age} steps; second ride: ${b.graded} landing; third ride still in the air: age ${none.age}`);
  check(a.graded === 1 && a.count === 1 && b.graded === 1 && b.count === 1, 'one record for each graded landing');
  check(a.right && b.right, 'speed, impact, normal and point are the ones the landing is graded on');
  check(a.age === a.since && b.age === b.since, 'age counts fixed steps since the touchdown');
  check(a.fresh && b.fresh && none.fresh && none.age === -1 && none.count === 0, 'a new ride never shows the last ride\'s touchdown');
  check(T.point === point && T.normal === normal, 'the record is reused, not made again');
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll terrain checks passed');
process.exit(failures ? 1 : 0);
