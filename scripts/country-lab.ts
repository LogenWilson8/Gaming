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
const { Countryside } = await import('../src/world/countryside');
const { cuts, pillows, logs, caves, gaps, height, HALF, FINISH, lines, lineAt } = await import('../src/world/countryTerrain');
const { stepTrailPhysics } = await import('../src/world/alpinePark');
const { RunTimer } = await import('../src/game/run');
await RAPIER.init();
function check(ok: boolean, message: string) {
  if (!ok) throw Error(message);
}

const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
const dt = world.timestep = 1 / 60;
const scene = new THREE.Scene();
const slope = new Countryside(scene, world, RAPIER);
const r = new Rider(scene, world, RAPIER);
r.rails = slope.rails;
r.kickers = slope.kickers;
r.solids = slope.solids;
r.sampleDepth = () => slope.powder.sample(r.physicsPosition, 2) ? slope.powder.depth : 0;
r.sampleSoftness = () => THREE.MathUtils.smoothstep(r.sampleDepth!(), .055, .13);
console.log(slope.solids.size, 'solid props');
function step(steer = 0, tuck = 0) {
  r.prePhysics({ steer, tuck, jump: false, brake: 0, grab: false }, dt);
  stepTrailPhysics(world, r, false, true);
  r.postPhysics();
  r.update(dt, 1);
  return slope.worldToSlope(r.physicsPosition);
}

world.step();
const rocks = [...slope.solids.values()].filter(kind => kind === 'rock').length;
check(rocks > 100 && slope.solids.size - rocks > 1000, 'Missing solid trees or rocks');
check(slope.rails.length === logs.length && slope.kickers.length === cuts.length, 'Feature count');
const down = slope.powder.up.clone().negate();
let error = 0, samples = 0;
for (let z = 0; z < FINISH + 100; z += 7) for (let x = -HALF + 1; x < HALF - 1; x += 5) {
  // Stay inside a triangle, clear of the shared edges tested by the solver.
  const y = .5 * height(x, z) + .22 * height(x + 1, z) + .28 * height(x, z + 1);
  const ray = new RAPIER.Ray(slope.slopeToWorld(x + .22, y + 3, z + .28), down);
  const hit = world.castRay(ray, 5, true, undefined, undefined, undefined, undefined,
    c => c.shapeType() === RAPIER.ShapeType.TriMesh && !slope.solids.has(c.handle));
  if (!hit) throw Error('Missing bed at ' + [x, z]);
  error = Math.max(error, Math.abs(hit.timeOfImpact - 3));
  samples++;
}
console.log('Bed rays', samples, 'max error (m)', error);
check(error < .005, 'Bed mismatch');

// A tucked rider returned under the left bank near 1782 m. The outer
// surface must reach both bed edges, even between coarse flank rows.
for (const side of [-1, 1]) for (let z = 2; z < FINISH; z += 10) {
  const y = height(side * HALF, z);
  const ray = new RAPIER.Ray(slope.slopeToWorld(side * (HALF + .01), y + 2, z), down);
  const hit = world.castRay(ray, 4, true, undefined, undefined, undefined, undefined,
    c => c.shapeType() === RAPIER.ShapeType.TriMesh && !slope.solids.has(c.handle));
  check(!!hit && Math.abs(hit.timeOfImpact - 2) < .08, 'Open bank at ' + [side, z]);
}

// Probe the ceiling and both walls independently of the underlying snow.
for (const [x, z, length] of caves) {
  const mid = z + Math.floor(length / 2);
  const origin = slope.slopeToWorld(x, height(x, mid) + 3, mid);
  for (const dir of [slope.powder.up, new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0)]) {
    const hit = world.castRay(new RAPIER.Ray(origin, dir), 18, true, undefined, undefined, undefined, undefined,
      c => c.shapeType() === RAPIER.ShapeType.TriMesh && slope.solids.get(c.handle) === 'rock');
    check(!!hit && hit.timeOfImpact > 5, 'Cave clearance ' + z);
  }
}
console.log('Cave rays', caves.length * 3);

// Check that the incoming cut is already present at the start of
// its blend. A late insertion made a one-metre step near the first col.
for (const [x,z,len] of cuts) {
  for (let j = z - len - 71; j < z - len - 10; j++) {
    check(Math.abs(height(x,j+1) - height(x,j)) < 1, 'Abrupt approach ' + j);
  }
}
for (const track of [2, 0, 1]) {
  r.spawn(slope.slopeToWorld(0, 1, 4), 0);
  const run = new RunTimer();
  run.finishZ = FINISH;
  let air = 0, rail = 0, last = '', far = 0;
  const falls: string[] = [];
  for (let i = 0; i < 60 * 250 && run.phase !== 'finished'; i++) {
    const p = slope.worldToSlope(r.physicsPosition);
    const vx = r.rigidBody!.linvel().x;
    const aim = track === 2 ? 0 : lineAt(lines[track], p.z + r.speed * .9);
    const steer = r.state === 'ride' ? THREE.MathUtils.clamp(-.06 * (aim - p.x) + .128 * vx, -1, 1) : 0;
    const q = step(steer, track === 2 && r.state === 'ride' ? 1 : 0);
    if (r.state !== last && r.state === 'bail') falls.push(q.x.toFixed(1) + '/' + q.z.toFixed(1));
    if (r.state !== last && r.state === 'air') air++;
    if (r.grindRail) rail++;
    far = Math.max(far, Math.abs(q.x));
    last = r.state;
    run.update(dt, q.z, r.speed);
    if (Math.abs(q.x)>HALF || q.y < -55) break;
  }
  console.log({ track, time: run.time, finish: run.phase, air, rail, far, falls, end: slope.worldToSlope(r.physicsPosition).toArray() });
  check(run.phase === 'finished' && run.time >= 120 && run.time <= 240, 'Full run outside 2–4 minutes');
  check(!falls.length && (track === 2 || (rail > 10 && air > 5 && far > 55)), 'Line obstructed');
  for (let j = 0; j < 84; j++) step();
  check(r.state === 'ride' && r.grounded, 'Unstable runout');
}
for (const f of [...logs, ...cuts]) {
  const [x, z, len] = f, lift = f.length === 5;
  const start = z - (lift ? len + 10 : 20);
  r.spawn(slope.slopeToWorld(x, height(x, start) + 1, start), 0);
  for (let i = 0; i < 25; i++) step();
  const v = new THREE.Vector3(0, 0, 23).applyQuaternion(slope.frame.quaternion);
  r.rigidBody!.setLinvel(v, true);
  let air = 0, rail = 0, bail = false;
  const gap = gaps.some(g => g[1] === z);
  let cleared = false;
  for (let i = 0; i < 300; i++) {
    const p = step();
    if (r.state === 'air') air++;
    if (r.grindRail) rail++;
    if (r.state === 'bail') bail = true;
    if (gap && p.z >= z + 18 && p.z < z + 19 && r.state === 'air') cleared = true;
    if (p.z > z + (lift ? 63 : len + (f[3] ? 45 : 10))) break;
  }
  check(!gap || cleared, 'Short on gap ' + z);
  check(!bail && (lift ? air > 30 : rail > 20 && (!f[3] || air > 40)) && r.grounded, 'Feature failed at ' + z);
  console.log(lift ? 'kicker' : 'log', x, z, air, rail, bail);
}

// Ride the inside shoulder at each red flag, leaving the gap untouched.
for (const [x,z] of gaps) {
  const bypass = x - Math.sign(x) * 17, start = z - 31;
  r.spawn(slope.slopeToWorld(bypass, height(bypass,start)+1, start), 0);
  for (let i = 0; i < 25; ++i) step();
  r.rigidBody!.setLinvel(new THREE.Vector3(0,0,21).applyQuaternion(slope.frame.quaternion),true);
  let end = start, bail = false, closest = 99;
  for (let i = 0; i < 320 && end < z + 32; i++) {
    const p = slope.worldToSlope(r.physicsPosition);
    const steer = THREE.MathUtils.clamp(.06 * (p.x - bypass) + .128 * r.rigidBody!.linvel().x, -1, 1);
    const q = step(r.state === 'ride' ? steer : 0);
    end = q.z;
    if (end >= z && end <= z + 20) closest = Math.min(closest,Math.abs(q.x-x));
    if (r.state === 'bail') bail = true;
  }
  console.log('Bypass', z, closest, end, bail);
  check(!bail && end >= z + 32 && closest >= 14, 'Bypass blocked ' + z);
}

// Compare actual displacement to the velocity sent to Rapier. With one
// CCD subdivision a tick can lose almost all its travel but retain speed.
const previous = world.integrationParameters.maxCcdSubsteps;
for (const speed of [15, 20, 25]) for (const turn of [0, .14]) {
  let minimum = 1, measured = 0, uphill = 0, downhill = 0, maxLoss = 0;
  for (const [x, lip, len] of pillows) {
    const start = lip - len - 10;
    r.spawn(slope.slopeToWorld(x, height(x, start) + 1, start), 0);
    for (let i = 0; i < 25; i++) step();
    r.rigidBody!.setLinvel(new THREE.Vector3(0, 0, speed).applyQuaternion(slope.frame.quaternion), true);
    let z = start;
    for (let i = 0; i < 220 && z < lip + 1; i++) {
      const steer = z < lip - len ? 0 : turn * Math.sign(x);
      r.prePhysics({ steer, tuck: 0, jump: false, brake: 0, grab: false }, dt);
      const p = r.physicsPosition.clone(), v = r.rigidBody!.linvel();
      const before = Math.hypot(v.x, v.y, v.z);
      stepTrailPhysics(world, r, false, true);
      check(world.integrationParameters.maxCcdSubsteps === previous, 'CCD limit leaked');
      r.postPhysics();
      r.update(dt, 1);
      z = slope.worldToSlope(r.physicsPosition).z;
      if (r.state !== 'ride' || !r.snowContact) continue;
      const w = r.rigidBody!.linvel(), loss = before - Math.hypot(w.x, w.y, w.z);
      const ratio = p.distanceTo(r.physicsPosition) / (before * dt);
      check(ratio > .95 && loss < .2, 'Wind lip catch at ' + lip + ' on ' + z + ', speed ' + speed + ', turn ' + turn);
      minimum = Math.min(minimum, ratio);
      maxLoss = Math.max(maxLoss, loss);
      if (v.y > 1 && loss > 0) uphill++;
      if (v.y < -1 && loss < 0) downhill++;
      measured++;
    }
    check(z >= lip + 1 && r.state !== 'bail', 'Wind lip blocked at ' + lip);
  }
  console.log({ speed, turn, measured, minimum, maxLoss, uphill, downhill });
  check(minimum > .95 && maxLoss < .2 && measured > 900, 'Wind lip catch');
  check(uphill > 0 && downhill > 0, 'Missing grade response');
}
