/**
 * SEND IT physics lab: runs the real Rider class on simple test terrain in
 * Node (no browser, no rendering) and prints measurements, so riding physics
 * can be checked with numbers instead of by eye.
 *
 *   npm run physics:lab
 *
 * Terrain is a Rapier trimesh with the same 1.9 m cells and
 * FIX_INTERNAL_EDGES flag as the real run, so facet seams behave the same.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

// The rider model paints its board graphic on a canvas: give Node a stub.
const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
(globalThis as Record<string, unknown>).document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => ctx }),
};

const { Rider } = await import('../src/rider/rider');
const { JumpBuffer } = await import('../src/input/jumpBuffer');
type RideInput = { steer: number; tuck: number; brake: number; jump: boolean; grab: boolean };

await RAPIER.init();
const DT = 1 / 60;
const G = 9.81;
const deg = (r: number) => (r * 180) / Math.PI;

type Height = (x: number, z: number) => number;

/** A trimesh heightfield over x in [-w/2, w/2], z in [z0, z1]. */
function heightMesh(h: Height, w: number, z0: number, z1: number, cell = 1.9) {
  const nx = Math.round(w / cell), nz = Math.round((z1 - z0) / cell);
  const verts: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const x = -w / 2 + (i * w) / nx, z = z0 + (j * (z1 - z0)) / nz;
      verts.push(x, h(x, z), z);
    }
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  return { verts: new Float32Array(verts), idx: new Uint32Array(idx) };
}

interface Sample { t: number; p: THREE.Vector3; v: THREE.Vector3; speed: number; grounded: boolean; state: string; yaw: number; n: THREE.Vector3; leg: number }

function makeWorld(h: Height, w = 120, z0 = -40, z1 = 1400) {
  const world = new RAPIER.World({ x: 0, y: -G, z: 0 });
  world.timestep = DT;
  const m = heightMesh(h, w, z0, z1);
  world.createCollider(RAPIER.ColliderDesc.trimesh(m.verts, m.idx, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(0.05));
  const rider = new Rider(new THREE.Scene(), world, RAPIER);
  return { world, rider };
}

function run(
  h: Height,
  opts: { z?: number; x?: number; yaw?: number; v0?: number; secs: number; input: (t: number, r: InstanceType<typeof Rider>) => Partial<RideInput>; stop?: (s: Sample) => boolean },
) {
  const { world, rider } = makeWorld(h);
  const x = opts.x ?? 0, z = opts.z ?? 0, yaw = opts.yaw ?? 0;
  rider.spawn(new THREE.Vector3(x, h(x, z) + 0.9, z), yaw);
  // Let the rider settle onto the snow, then give the starting speed along the heading.
  for (let i = 0; i < 20; i++) {
    rider.prePhysics({ steer: 0, tuck: 0, brake: 0, jump: false, grab: false }, DT);
    rider.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true);
    world.step();
    rider.postPhysics();
  }
  const v0 = opts.v0 ?? 0;
  const p = rider.rigidBody!.translation();
  const n = new THREE.Vector3(h(p.x - 0.5, p.z) - h(p.x + 0.5, p.z), 1, h(p.x, p.z - 0.5) - h(p.x, p.z + 0.5)).normalize();
  const f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  f.addScaledVector(n, -f.dot(n)).normalize().multiplyScalar(v0);
  rider.rigidBody!.setLinvel({ x: f.x, y: f.y, z: f.z }, true);
  const out: Sample[] = [];
  for (let t = 0; t < opts.secs; t += DT) {
    const inp = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false, ...opts.input(t, rider) };
    rider.prePhysics(inp, DT);
    world.step();
    rider.postPhysics();
    rider.update(DT, 1);
    const s: Sample = {
      t,
      p: rider.position.clone(),
      v: rider.velocity.clone(),
      speed: rider.velocity.length(),
      grounded: rider.grounded,
      state: rider.state,
      yaw: rider.yaw,
      n: rider.groundNormal.clone(),
      leg: rider.legX,
    };
    out.push(s);
    if (opts.stop?.(s)) break;
  }
  return { out, rider };
}

/**
 * Largest single-step change in speed that gravity doesn't explain (m/s):
 * a sudden gain or loss with no physical reason. Direction changes from
 * following the terrain are fine and not counted.
 */
function worstJump(out: Sample[]) {
  let worst = 0;
  for (let i = 1; i < out.length; i++) {
    if (out[i].state !== 'ride' || out[i - 1].state !== 'ride' || out[i].t < 0.2) continue;
    const dir = out[i - 1].v.clone().normalize();
    const expected = -G * dir.y * DT; // gravity's pull along the path
    const j = Math.abs(out[i].speed - out[i - 1].speed - expected);
    if (process.env.LAB_DEBUG && j > 0.15) console.log('jump', i, out[i].t.toFixed(3), j.toFixed(3), out[i - 1].speed.toFixed(2), out[i].speed.toFixed(2));
    worst = Math.max(worst, j);
  }
  return worst;
}
/** Longest single stretch in the air (s) and the highest the board got above the snow then (m). */
function hops(out: Sample[], h: Height, foot = 0.85) {
  let run = 0, longest = 0, high = 0;
  for (const s of out) {
    if (s.state === 'air') {
      run += DT;
      longest = Math.max(longest, run);
      high = Math.max(high, s.p.y - foot - h(s.p.x, s.p.z));
    } else run = 0;
  }
  const legs = out.map((s) => s.leg);
  return `longest hop ${fmt(longest, 2)} s, highest ${fmt(high * 100, 0)} cm; legs fold ${fmt(-Math.min(...legs) * 100, 0)} cm / reach ${fmt(Math.max(...legs) * 100, 0)} cm`;
}
function airSteps(out: Sample[]) {
  return out.filter((s) => s.state === 'air').length;
}
/** Largest step-to-step change in the board's visual up direction (degrees). */
const fmt = (n: number, d = 1) => n.toFixed(d);

const plane = (slopeDeg: number): Height => {
  const t = Math.tan((slopeDeg * Math.PI) / 180);
  return (_x, z) => -z * t;
};
const rolling = (slopeDeg: number, amp = 0.35, wave = 14): Height => {
  const t = Math.tan((slopeDeg * Math.PI) / 180);
  return (x, z) => -z * t + amp * Math.sin((z / wave) * Math.PI * 2) + amp * 0.5 * Math.sin(x / 9 + z / 23);
};

const report: string[] = [];
const say = (s: string) => {
  report.push(s);
  console.log(s);
};

// ---------------------------------------------------------------- 1. flat
say('# Flat ground (0°)');
for (const v0 of [5, 10, 20]) {
  const { out } = run(plane(0), { v0, secs: 60, input: () => ({}), stop: (s) => s.speed < 0.05 });
  const last = out[out.length - 1];
  say(`coast from ${v0} m/s: stops after ${fmt(last.t)} s, ${fmt(last.p.z)} m, air steps ${airSteps(out)}, worst step jump ${fmt(worstJump(out), 3)} m/s`);
}
{
  const { out } = run(plane(0), { v0: 0, secs: 6, input: () => ({ tuck: 1 }) });
  say(`push (tuck) from standstill, 6 s: ${fmt(out[out.length - 1].speed)} m/s`);
}
{
  const { out } = run(plane(0), { v0: 10, secs: 10, input: () => ({ brake: 1 }), stop: (s) => s.speed < 0.05 });
  const last = out[out.length - 1];
  say(`full brake from 10 m/s: stops after ${fmt(last.t, 2)} s, ${fmt(last.p.z)} m`);
}

// ---------------------------------------------------------------- 2. slopes
for (const a of [6, 10, 14, 20]) {
  say(`\n# Straight down a smooth ${a}° slope`);
  const { out } = run(plane(a), { v0: 0, secs: 40, input: () => ({}) });
  const at = (t: number) => out[Math.min(out.length - 1, Math.round(t / DT))].speed;
  say(`speed at 2/5/10/20/40 s: ${[2, 5, 10, 20, 40].map((t) => fmt(at(t) * 3.6, 0)).join(' / ')} km/h, air steps ${airSteps(out)}, worst step jump ${fmt(worstJump(out), 3)} m/s`);
  const { out: tk } = run(plane(a), { v0: 0, secs: 40, input: () => ({ tuck: 1 }) });
  say(`tucked at 40 s: ${fmt(tk[tk.length - 1].speed * 3.6, 0)} km/h`);
}

// ---------------------------------------------------------------- 3. rolling
say('\n# Gentle rollers on a 14° slope (0.15 m bumps every 18 m)');
{
  const hr = rolling(14, 0.15, 18);
  const { out } = run(hr, { v0: 0, secs: 30, input: () => ({}) });
  const { out: flat } = run(plane(14), { v0: 0, secs: 30, input: () => ({}) });
  say(`speed at 30 s: rolling ${fmt(out[out.length - 1].speed * 3.6, 0)} km/h vs smooth ${fmt(flat[flat.length - 1].speed * 3.6, 0)} km/h; air steps ${airSteps(out)} (${hops(out, hr)}); worst step jump ${fmt(worstJump(out), 3)} m/s`);
}
say('\n# Medium rollers, and rollers ridden slower (started at 12 m/s)');
for (const [label, slope, amp, wave, v0] of [['0.25 m bumps every 14 m on a 14° slope', 14, 0.25, 14, 0], ['0.35 m bumps every 14 m on an 8° slope', 8, 0.35, 14, 12], ['0.35 m bumps every 10 m on a 6° slope', 6, 0.35, 10, 12]] as const) {
  const hr = rolling(slope, amp, wave);
  const { out } = run(hr, { v0, secs: 30, input: () => ({}) });
  say(`${label}: ${fmt(out[out.length - 1].speed * 3.6, 0)} km/h at 30 s; air steps ${airSteps(out)} (${hops(out, hr)})`);
}
say('\n# Big rollers on a 14° slope (0.35 m bumps every 14 m: fast enough, they throw you)');
{
  const hr = rolling(14);
  const { out } = run(hr, { v0: 0, secs: 30, input: () => ({}) });
  const { out: flat } = run(plane(14), { v0: 0, secs: 30, input: () => ({}) });
  say(`speed at 30 s: rolling ${fmt(out[out.length - 1].speed * 3.6, 0)} km/h vs smooth ${fmt(flat[flat.length - 1].speed * 3.6, 0)} km/h; air steps ${airSteps(out)} (${hops(out, hr)}); worst step jump ${fmt(worstJump(out), 3)} m/s`);
}

// ---------------------------------------------------------------- 4. carves
say('\n# Carving on a 14° slope from 15 m/s, full edge for 1.5 s (regular stance)');
for (const [label, steer] of [['right turn', 1], ['left turn', -1]] as const) {
  const { out } = run(plane(14), { v0: 15, secs: 1.5, input: () => ({ steer }) });
  const a = out[0], b = out[out.length - 1];
  const turned = deg(Math.abs(b.yaw - a.yaw));
  const velTurn = deg(Math.abs(Math.atan2(b.v.x, b.v.z) - Math.atan2(a.v.x, a.v.z)));
  const slipMax = Math.max(...out.map((s) => deg(Math.abs(Math.atan2(s.v.x, s.v.z) + s.yaw * 0) ) * 0));
  void slipMax;
  let maxSlip = 0;
  for (const s of out) {
    const vy = Math.atan2(s.v.x, s.v.z);
    maxSlip = Math.max(maxSlip, deg(Math.abs(((vy - s.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI)));
  }
  say(`${label}: board turned ${fmt(turned, 0)}°, path turned ${fmt(velTurn, 0)}°, max slip angle ${fmt(maxSlip, 1)}°, speed ${fmt(a.speed)} → ${fmt(b.speed)} m/s`);
}
{
  // S-turns: edge to edge every 1.2 s for 20 s vs straight.
  const { out } = run(plane(14), { v0: 8, secs: 20, input: (t) => ({ steer: Math.sin((t / 2.4) * Math.PI * 2) > 0 ? 0.8 : -0.8 }) });
  const dist = out[out.length - 1].p.z;
  const avg = out.reduce((s, o) => s + o.speed, 0) / out.length;
  say(`S-turns 20 s: ${fmt(dist, 0)} m down the hill, average ${fmt(avg * 3.6, 0)} km/h, worst step jump ${fmt(worstJump(out), 3)} m/s`);
}

// ---------------------------------------------------------------- 5. braking
say('\n# Braking on a 14° slope');
for (const v0 of [10, 20]) {
  const { out } = run(plane(14), { v0, secs: 15, input: () => ({ brake: 1 }), stop: (s) => s.speed < 0.3 });
  const last = out[out.length - 1];
  const peak = Math.max(...out.slice(1).map((s, i) => (out[i].speed - s.speed) / DT));
  say(`full brake from ${v0} m/s: ${last.speed < 0.3 ? `stops after ${fmt(last.t, 2)} s, ${fmt(last.p.z, 1)} m` : `still ${fmt(last.speed)} m/s after 15 s`}; peak decel ${fmt(peak / G, 2)} g`);
}
{
  const { out } = run(plane(14), { v0: 15, secs: 3, input: () => ({ brake: 0.4 }) });
  say(`light brake (0.4) from 15 m/s for 3 s: ${fmt(out[out.length - 1].speed)} m/s`);
}

export { report };

// ---------------------------------------------------------------- input
say('\n# Short jump taps on a 120 Hz screen (physics steps every other frame)');
{
  // A tap that starts and ends inside one frame that runs no physics step:
  // without the buffer the physics never sees it. Holding still pops once on
  // release, and no press never pops.
  const tapRun = (useBuffer: boolean, pressFrames: number[]) => {
    const { world, rider } = makeWorld(plane(0));
    rider.spawn(new THREE.Vector3(0, 0.9, 0), 0);
    let pops = 0;
    rider.onPop = () => pops++;
    const buf = new JumpBuffer();
    let acc = 0, wasDown = false;
    for (let f = 0; f < 240; f++) {
      const down = pressFrames.includes(f);
      if (down && !wasDown) buf.press();
      wasDown = down;
      acc += 1 / 120;
      while (acc >= DT - 1e-9) {
        const jump = useBuffer ? buf.step(down) : down;
        rider.prePhysics({ steer: 0, tuck: 0, brake: 0, jump, grab: false }, DT);
        world.step();
        rider.postPhysics();
        acc -= DT;
      }
    }
    return pops;
  };
  // Frame 40 runs no step (steps land on odd frames).
  say(`8 ms tap between steps: without buffer ${tapRun(false, [40])} pops, with buffer ${tapRun(true, [40])} pops`);
  const hold = Array.from({ length: 30 }, (_, i) => 40 + i);
  say(`0.25 s hold: without buffer ${tapRun(false, hold)} pops, with buffer ${tapRun(true, hold)} pops; no press: ${tapRun(true, [])} pops`);
}

say('\n# Momentum: uphill and hops, from 12 m/s');
{
  const up = run(plane(-8), { v0: 12, secs: 3, input: () => ({}) }).out;
  const v3 = up[up.length - 1].speed;
  const expect = 12 - (9.81 * Math.sin((8 * Math.PI) / 180) + 0.3) * 3;
  say(`uphill 8°: ${fmt(v3, 2)} m/s after 3 s (gravity alone + snow drag about ${fmt(expect, 2)} m/s); air steps ${airSteps(up)}`);
  const smooth = run(plane(6), { v0: 12, secs: 10, input: () => ({}) }).out;
  const bumpy = run(rolling(6, 0.35, 10), { v0: 12, secs: 10, input: () => ({}) }).out;
  say(`6° after 10 s: smooth ${fmt(smooth[smooth.length - 1].speed, 2)} m/s, 0.35 m bumps every 10 m ${fmt(bumpy[bumpy.length - 1].speed, 2)} m/s (air steps ${airSteps(bumpy.length ? bumpy : [])}, ${hops(bumpy, rolling(6, 0.35, 10))})`);
}

// Isolate touchdown from trick timing. The hard drop has almost all its speed
// directed into the snow. Only the lab injects this incoming velocity.
for (const [angle, drop, start] of [[0, false, 12.5], [53, false, 12.5], [127, false, 12.5], [56, false, 12.5], [0, true, 12.5], [0, true, 1.7]] as const) {
  let grade = '';
  const { out } = run(() => 0, { v0: start, secs: 2, input: (t, r) => {
    r.onTrick = tr => { grade = tr.landing; };
    if (!r.grounded && t > 0.4) r.yaw = angle * Math.PI / 180;
    if (drop && !r.grounded && t > 0.7) r.rigidBody!.setLinvel({ x: 0, y: -11.55, z: 1.7 }, true);
    return { jump: t < 0.35 };
  } });
  const i = out.findIndex((s, j) => j > 25 && s.grounded && !out[j - 1].grounded);
  if (i < 0) throw Error('No touchdown');
  const before = out[i - 1].v;
  const after = out[i + 1].v;
  const speed = Math.hypot(after.x, after.z) * 3.6;
  const label = drop ? `hard drop from ${start} m/s` : `${angle}° touchdown`;
  const expected = angle === 56 ? 'bail' : drop || angle ? 'sketchy' : '';
  const ok = grade === expected && (drop ? (start > 2 ? speed > 27 && speed < 31 : speed < 6.2)
    : angle === 56 ? out[i + 1].state === 'bail' : speed > 40 && speed < 42);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label} ${grade || 'straight'}: ${(before.length() * 3.6).toFixed(2)} km/h incoming, ${(Math.hypot(before.x, before.z) * 3.6).toFixed(2)} along snow → ${speed.toFixed(2)} km/h`);
  if (!ok) throw Error(label);
}

// A failed landing should leave the camera above snow and return the same board to Rapier.
const { WIPEOUT: W } = await import('../src/rider/wipeout');
const { Snowball } = await import('../src/fx/snowball');
const shell = new Snowball();
{
  // A slow crossed board can be graded within probe range before the
  // capsule has settled. Measure the actual kinematic steps on the flat.
  const { out } = run(plane(0), { secs: 2.8, input: (t, r) => {
    if (t === 0) {
      r.spawn(new THREE.Vector3(0, 1.94, 0), 1.32);
      r.rigidBody!.setLinvel({ x: 0, y: 0, z: 5.5 }, true);
    }
    return {};
  } });
  const fall = out.filter(x => x.state === 'bail');
  const speed = Math.max(...fall.slice(2, 10).map(x => x.speed));
  if (fall.length < 60 || speed > 5.75) throw Error('Speed spike settling a slow edge catch');
  console.log(`PASS supported slow catch, peak ${speed.toFixed(2)} m/s`);
}
for (const line of ['powder', 'flat', 'edge']) for (const quick of [false, true]) for (const backwards of [false, true]) {
  const roll = line === 'edge', powder = line === 'powder';
  const n = new THREE.Vector3(0, 1, powder ? Math.tan(Math.PI / 15) : 0).normalize();
  let pickup = 0, elapsed = 0;
  let events = '', growing = 0, packed = 0, inverted = 0, angle = 0, width = 0, planted = 0, slapGap = Infinity;
  const board = new THREE.Box3(), glove = new THREE.Vector3();
  const { out, rider } = run(plane(powder ? 12 : 0), { v0: roll ? 9.2 : powder ? 23 : 20, secs: powder ? 2 + W.finish : 4.5, input: (t, r) => {
    if (!t) {
      r.sampleDepth = () => 0.24;
      if (powder) r.sampleSoftness = () => 1;
      r.onBreach = slap => { events += slap ? 'S' : 'B'; };
      if (backwards) r.yaw = Math.PI;
    }
    if (!r.grounded && t > 0.4 && r.state === 'air') {
      if (roll) r.yaw = 56 * Math.PI / 180;
      else r.pitch = 1.04;
    }
    const d = r.wipeoutTime;
    shell.update(r.snowballActive ? d : 0, r.snowballAngle, r.contact, r.groundNormal, r.across, r.velocity, r.snowContact);
    if (shell.visible && !r.snowContact) throw Error('Off-snow shell');
    if (d > 0) {
      elapsed += DT;
      if (r.snowballActive) {
        if (!powder || !r.model.spill.rolling || elapsed < W.gather) throw Error('Shell before a downhill roll');
        if (!pickup) pickup = elapsed - d / (quick ? W.quickRate : 1);
      }
      if (r.snowballActive && d > W.gather + 1e-6 && d < W.burst) {
        if (!shell.visible || r.snowballAngle < angle || shell.width < width || (shell.width === width && width < W.radius * 0.999)) throw Error('Roll interrupted');
        angle = r.snowballAngle;
        width = shell.width;
        if (width >= W.radius * 0.98) packed++;
        else growing++;
      }
      if (!r.rigidBody!.isKinematic() || r.position.dot(n) < 0.8) throw Error('Capsule sank');
      r.object.updateMatrixWorld(true);
      if (!r.model.root.parent!.visible || board.setFromObject(r.object).max.dot(n) < 0) throw Error('Rider disappeared');
      for (const i of [0, 1]) if (r.model.spill.brace[i] > 0.99 && Math.abs(r.model.handWorld(i, glove).dot(n) - W.wrist) < 0.03) planted++;
      if (powder && d >= W.burst && d <= W.slap && glove.set(0, 1, 0).applyQuaternion(r.model.root.parent!.quaternion).y < -0.90) inverted++;
      const down = powder ? W.slap : 1.6;
      if (d >= down && d < down + 0.05) {
        let lowest = Infinity;
        r.model.board.traverse(m => {
          if (!(m instanceof THREE.Mesh)) return;
          const pos = m.geometry.getAttribute('position');
          for (let j = 0; j < pos.count; j++) lowest = Math.min(lowest, glove.fromBufferAttribute(pos, j).applyMatrix4(m.matrixWorld).dot(n));
        });
        slapGap = Math.min(slapGap, Math.abs(lowest));
      }
    }
    return { jump: t < 0.35 || (quick && r.state === 'bail') };
  } });
  const slide = out.filter(s => s.state === 'bail');
  const duration = slide.length * DT;
  const exit = out[out.indexOf(slide[slide.length - 1]) + 1];
  // A hurried roll runs the recovery clock faster than the downhill
  // travel that feeds it. Measure the supported roll separately from the fall.
  const packedTime = quick ? 0.5 : 0.9;
  const escape = rider.model.spill.escape;
  const durationOfGrowth = growing * DT * (quick ? W.quickRate : 1);
  // Only a handspring transfers weight to the gloves on release.
  const pose = !powder ? inverted === 0 && planted >= 5
    : escape === 'spring' ? inverted > 0 && planted >= 2
    : planted === 0 && (escape === 'flip' ? inverted > 0 : inverted === 0);
  const ok = !shell.visible && (!powder ? events === 'S' && !growing && !packed : angle > 2 * Math.PI && durationOfGrowth >= 0.55 && durationOfGrowth <= 0.72 && packed * DT >= packedTime && events === 'BS')
    && pose && slapGap < 0.06 && exit?.v.z > 6 && exit.state === 'ride'
    && (Math.cos(exit.yaw) < 0) === backwards && rider.rigidBody!.isDynamic()
    && Math.abs(duration - pickup - (powder ? W.finish : 1.82) / (quick ? W.quickRate : 1)) < 0.08;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${line} (quick ${quick}, switch ${backwards}) ${growing} growth frames, ${packed} packed, ${inverted} inverted, ${planted} glove frames, deck gap ${slapGap.toFixed(3)} m, ${duration.toFixed(2)} s, exit ${exit?.v.z.toFixed(2)} m/s, yaw ${exit?.yaw.toFixed(2)}, events ${events}`);
  if (!ok) throw Error('Wipeout recovery');
}

for (const start of [0, 4]) {
  let supported = 0, planted = 0;
  const { rider } = run(plane(0), { v0: start, secs: 5, input: (t, r) => {
    if (r.state === 'air' && t > 0.4) r.pitch = -1.04;
    if (r.wipeoutTime > 0 && !r.snowballActive && r.snowContact) supported++;
    if (r.model.spill.brace.some(b => b > 0.99)) planted++;
    return { jump: t < 0.35 };
  } });
  const ok = supported > 100 && planted > 5 && rider.state === 'ride' && rider.velocity.length() <= start + 0.5;
  console.log(`${ok ? 'PASS' : 'FAIL'} slow crash from ${start} m/s: ${supported} supported frames, ${planted} glove frames`);
  if (!ok) throw Error('Slow roll');
}

// ---------------------------------------------------------------- landing style
// Each touchdown must throw only its own snow and hold only its own pose, and
// neither may carry on into the air or a bail (rails and boxes: rail lab 19).
say('# Landing style: ordinary, big, ordinary, sketchy');
{
  const { landingSnow } = await import('../src/fx/landingSnow');
  const { world, rider } = makeWorld(plane(0));
  const r = rider as unknown as {
    landStyleT: number; landPerfect: boolean; landBig: boolean; landSketchy: boolean; landWindmill: boolean; landCross: boolean;
    landTouchVis: number; pose: { cross: number; spread: number; crouch: number }; enterBail(impact: number, kind: 'over' | 'roll'): void;
  };
  const styled = () => r.landStyleT >= 0 || r.landPerfect || r.landBig || r.landSketchy || r.landWindmill || r.landCross;
  // The game's own touchdown snow, counted by its three powder mixes.
  type Land = { air: number; impact: number; cloud: number; skid: number; ring: number };
  const lands: Land[] = [];
  rider.onLand = (impact, air) => {
    const l: Land = { air, impact, cloud: 0, skid: 0, ring: 0 };
    landingSnow(rider, { emit: (n, _at, _dir, _speed, mist) => { l[mist === 0.9 ? 'cloud' : mist === 0.6 ? 'skid' : 'ring'] += n; } }, impact);
    lands.push(l);
  };
  const step = (grab = false) => {
    rider.prePhysics({ steer: 0, tuck: 0, brake: 0, jump: false, grab }, DT);
    world.step();
    rider.postPhysics();
    rider.update(DT, 1);
  };
  const steps = (n: number) => { for (let i = 0; i < n; i++) step(); };
  /** Drop from h metres up and stop on the touchdown step. */
  const drop = (h: number, grab = false) => {
    const before = lands.length;
    rider.rigidBody!.setTranslation({ x: 0, y: 0.9 + h, z: 0 }, true);
    rider.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true);
    for (let i = 0; i < 480 && lands.length === before; i++) step(grab);
    if (lands.length !== before + 1) throw Error(`Drop from ${h} m: ${lands.length - before} touchdowns`);
    return lands[before];
  };
  const verify = (ok: boolean, what: string) => {
    say(`${ok ? 'PASS' : 'FAIL'} ${what}`);
    if (!ok) throw Error('Landing style');
  };
  rider.spawn(new THREE.Vector3(0, 0.9, 0), 0);
  steps(60);
  // Back to back, half a second apart, so every landing starts while the last style is still running.
  for (const [name, h, grab] of [['ordinary', 1.5, false], ['big', 5.2, false], ['ordinary', 1.5, false], ['sketchy', 1.5, true]] as const) {
    const l = drop(h, grab);
    const big = name === 'big', sketchy = name === 'sketchy';
    verify(l.cloud > 0 === big && l.skid > 0 === sketchy && l.ring > 0 && r.landBig === big && r.landSketchy === sketchy && l.air >= 1 === big,
      `${name}: air ${fmt(l.air, 2)} s, impact ${fmt(l.impact)} m/s, snow: ring ${l.ring}, cloud ${l.cloud}, skid ${l.skid}`);
    steps(15);
    if (sketchy) {
      verify(r.pose.spread > 0.75 && r.pose.crouch > 0.7,
        `sketchy at 250 ms: arm spread ${fmt(r.pose.spread, 2)}, crouch ${fmt(r.pose.crouch, 2)}`);
    }
    steps(15);
  }
  // Leaving the snow or bailing in the middle of a style ends it.
  const random = Math.random;
  Math.random = () => 0; // every sketchy landing gets the windmill
  for (const [name, h, grab] of [['perfect', 1.5, false], ['big', 5.2, false], ['sketchy', 1.5, true]] as const) for (const next of ['air', 'bail'] as const) {
    rider.spawn(new THREE.Vector3(0, 0.9, 0), 0);
    steps(60);
    drop(h, grab);
    steps(12);
    const before = styled() && (name === 'perfect' ? r.landPerfect && r.landTouchVis > 0.1 : name === 'big' ? r.landBig : r.landWindmill);
    if (next === 'air') rider.rigidBody!.setTranslation({ x: 0, y: 5, z: 0 }, true);
    else r.enterBail(6, 'over');
    let seen = 0, leaked = 0, snap = 0, touch = r.landTouchVis;
    for (let i = 0; i < 40; i++) {
      step();
      snap = Math.max(snap, Math.abs(r.landTouchVis - touch));
      touch = r.landTouchVis;
      if (rider.state !== next) continue;
      seen++;
      // Flags drop at once; the pose eases out within a quarter second.
      if (styled() || (seen > 15 && (touch > 0.02 || r.pose.cross > 0))) leaked++;
    }
    verify(before && seen > 20 && leaked === 0 && snap < 0.1, `${name} landing, then ${next}: ${leaked} of ${seen} steps keep the style, largest hand step ${fmt(snap, 2)}`);
  }
  Math.random = random;
}

// Real Rapier drops. Prescribe only the incoming pitch, then let the Rider ride out.
say('# Nose and tail saves: 12 m/s approach, 60 Hz');
for (const lead of [1, -1]) {
  for (const [pitch, expected, steer] of [
    [0.499, 'clean', 1], [-0.499, 'clean', -1], [0.501, 'nose', 1], [0.879, 'nose', -1],
    [-0.501, 'tail', 0], [-0.819, 'tail', 0], [-0.821, 'back', 0], [-0.879, 'back', 0],
    [0.881, 'bail', 0], [-0.881, 'bail', 0], [0.68, 'nollie', -1],
  ] as const) {
    const { world, rider } = makeWorld(plane(0), 20, -10, 80);
    const r = rider as unknown as { save: string | null; pose: { tip: number; seat: number; recline: number } };
    const yaw = lead === 1 ? 0 : Math.PI;
    rider.spawn(new THREE.Vector3(0, 3, 0), yaw);
    rider.rigidBody!.setLinvel({ x: 0, y: 0, z: 12 }, true);
    let frame = -1, grade = 'clean', save = '', awards = 0, peak = 0, drag = 0, turn = 0, pops = 0;
    let step = 0, angle = 0, hipStep = 0, speed = Infinity, bootGap = 0;
    rider.onLand = () => { if (frame < 0) { frame = 0; save = r.save ?? ''; } };
    rider.onTrick = tr => { if (frame === 0) grade = tr.landing; if (tr.name) awards++; };
    rider.onPop = () => { pops++; };
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(), hip = new THREE.Vector3();
    for (let i = 0; i < 160; i++) {
      if (frame < 0 && rider.state === 'air') rider.pitch = pitch * lead;
      const jump = expected === 'nollie' && frame >= 1 && frame <= 4;
      rider.prePhysics({ steer: frame <= (expected === 'nollie' ? 5 : 0) ? steer : 0, tuck: 0, brake: 0, jump, grab: false }, DT);
      world.step();
      rider.postPhysics();
      rider.update(DT, 1);
      const board = rider.model.board;
      const next = board.getWorldQuaternion(new THREE.Quaternion());
      if (frame >= 0) {
        step = Math.max(step, pos.distanceTo(rider.position));
        angle = Math.max(angle, q.angleTo(next));
        hipStep = Math.max(hipStep, hip.distanceTo(rider.model.rig.pelvisPos));
        for (const i of [0, 1]) {
          const binding = new THREE.Vector3(-0.045, 0.2, 0).applyQuaternion(rider.model.bindingYaw[i]);
          binding.z += i ? 0.275 : -0.275;
          bootGap = Math.max(bootGap, binding.applyMatrix4(board.matrix).distanceTo(rider.model.rig.foot[i]));
        }
        peak = Math.max(peak, r.pose.recline);
        drag = Math.max(drag, rider.tailDrag);
        turn = Math.max(turn, steer * rider.butter);
        speed = Math.min(speed, rider.velocity.z);
        if (frame++ >= 90 || rider.state === 'bail') break;
      }
      pos.copy(rider.position);
      hip.copy(rider.model.rig.pelvisPos);
      q.copy(next);
    }
    const switched = Math.cos(rider.yaw - yaw) < -0.94;
    const ok = expected === 'bail' ? grade === 'bail' && rider.state === 'bail'
      : grade === (expected === 'clean' ? 'clean' : 'sketchy') && rider.state === 'ride'
      && save === (expected === 'clean' ? '' : expected === 'nollie' ? 'nose' : expected)
      && (expected === 'nollie' ? pops === 1 && awards === 1 && switched : !awards && !pops && switched === (expected === 'nose'))
      && (expected !== 'nose' || turn > 3) && (peak > 0.9) === (expected === 'back')
      && (drag > 0.85) === (expected === 'tail' || expected === 'back') && Math.abs(r.pose.tip) < 0.01
      && bootGap < 1e-5 && step < 0.25 && angle < 0.34 && hipStep < 0.16 && speed > 9;
    say(`${ok ? 'PASS' : 'FAIL'} ${lead > 0 ? 'regular' : 'switch'} ${pitch} ${expected} ${grade} min z ${speed.toFixed(2)} m/s, max step ${step.toFixed(3)} m, board ${angle.toFixed(2)} rad, hips ${hipStep.toFixed(2)} m`);
    if (!ok) throw Error(`Landing save: ${save}, pops ${pops}, awards ${awards}, boot gap ${bootGap}, yaw ${rider.yaw}`);
    world.free();
  }
}

// How the body moves (bodyMotion.ts): drawing only, no locked elbows, legs that work one at a time, switch like regular.
say('# Body motion: weight and follow-through, without touching the ride');
{
  const { BodyMotion } = await import('../src/rider/bodyMotion');
  const { defaultPose, GRAB_TARGETS } = await import('../src/rider/riderModel');
  const check = (ok: boolean, what: string) => { say(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) throw Error(what); };
  /** Angle of a two-bone limb (deg) from how far apart its ends are. */
  const bent = (d: number, a: number, b: number) => deg(Math.acos(THREE.MathUtils.clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1)));
  const random = Math.random;
  interface Cue { from: number; to: number; input: Partial<RideInput> & { pick?: 'indy' | 'melon' } }
  /** Ride and record the body. `still` rides with the layer switched off. */
  const ride = (o: { h: number; v: number; secs: number; stance?: 1 | -1; back?: boolean; cues?: Cue[]; still?: boolean; soft?: boolean }) => {
    let seed = 7;
    Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const { world, rider } = makeWorld(plane(12), 60, -20, 220);
    rider.stance = o.stance ?? 1;
    const m = rider.model, motion = m.motion;
    // BodyMotion draws from its own clock-seeded sequence. Match that too.
    motion.reset(7);
    if (o.soft) rider.sampleSoftness = () => 1;
    if (o.still) motion.update = motion.arm = motion.land = motion.pop = () => {};
    let landed = -1, awards = '';
    rider.onLand = () => { if (landed < 0) landed = frames.length; };
    rider.onTrick = tr => { awards += `${tr.name}:${tr.landing} `; };
    rider.spawn(new THREE.Vector3(0, plane(12)(0, 0) + 0.93 + o.h, 0), o.back ? Math.PI : 0);
    rider.rigidBody!.setLinvel({ x: 0, y: -0.21 * o.v, z: o.v }, true);
    const frames: { elbow: number[]; knee: number[]; hip: number; deck: number; chest: THREE.Quaternion; hand: THREE.Vector3[]; seat: THREE.Vector3; boot: number; grip: number }[] = [];
    const path: number[] = [];
    // The idle sway reads the page's clock. Give each ride its own, or the poses depend on how fast this machine is.
    const clock = performance.now;
    let step = 0;
    performance.now = () => step * 1000 * DT;
    for (let i = 0; i < o.secs / DT; i++) {
      step = i;
      const input = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false };
      for (const c of o.cues ?? []) if (i >= c.from && i < c.to) Object.assign(input, c.input);
      rider.prePhysics(input, DT);
      world.step();
      rider.postPhysics();
      rider.update(DT, 1);
      const R = m.rig, p = m.lastPose!, at = rider.position, v = rider.velocity;
      path.push(at.x, at.y, at.z, v.x, v.y, v.z, rider.yaw, rider.pitch, rider.spinAccum, rider.flipAccum, rider.legX, rider.grounded ? 1 : 0, rider.landPerfect ? 1 : 0, rider.landBig ? 1 : 0, ['ride', 'air', 'grind', 'pipe', 'bail'].indexOf(rider.state));
      const grip = p.grab && p.grabAmount > 0.99 ? GRAB_TARGETS[p.grab] : null;
      frames.push({
        elbow: [0, 1].map(k => bent(R.shoulder[k].distanceTo(R.hand[k]), 0.3, 0.29)),
        knee: [0, 1].map(k => bent(R.hip[k].distanceTo(R.foot[k]), 0.47, 0.47)),
        hip: R.pelvisPos.y - m.board.position.y, deck: m.board.position.y, chest: R.spineQ.clone(),
        hand: R.hand.map(x => x.clone()), seat: R.pelvisPos.clone(),
        boot: Math.max(...[0, 1].map(k => {
          const binding = new THREE.Vector3(-0.045, 0.2, 0).applyQuaternion(m.bindingYaw[k]);
          binding.z += k ? 0.275 : -0.275;
          return binding.applyMatrix4(m.board.matrix).distanceTo(R.foot[k]);
        })),
        grip: grip ? R.hand[grip.hand].distanceTo(grip.point.clone().applyMatrix4(m.board.matrix)) : -1,
      });
    }
    performance.now = clock;
    Math.random = random;
    world.free();
    return { frames, path, landed, awards };
  };
  const rate = (f: { elbow: number[] }[], a = 1) => Math.max(...f.slice(a).map((s, i) => Math.max(...[0, 1].map(k => Math.abs(s.elbow[k] - f[a + i - 1].elbow[k])))));
  const stances = [['regular', {}], ['switch', { back: true }], ['goofy', { stance: -1 }], ['goofy switch', { stance: -1, back: true }]] as const;

  // Turns, a loaded pop with a spin and a grab, and a hard edge: same ride to the last bit with the layer on or off.
  const line: Cue[] = [
    { from: 5, to: 40, input: { steer: 1 } }, { from: 40, to: 80, input: { steer: -1 } }, { from: 95, to: 125, input: { jump: true } },
    { from: 127, to: 150, input: { steer: 1 } }, { from: 128, to: 150, input: { grab: true } }, { from: 230, to: 260, input: { brake: 1 } },
  ];
  for (const [name, o] of stances) {
    const on = ride({ h: 0, v: 14, secs: 5.5, cues: line, ...o }), off = ride({ h: 0, v: 14, secs: 5.5, cues: line, ...o, still: true });
    const same = on.path.every((x, i) => Object.is(x, off.path[i])) && on.path.length === off.path.length && on.awards === off.awards;
    const loose = Math.max(...on.frames.map(f => f.boot)), held = on.frames.filter(f => f.grip >= 0), grip = Math.max(...held.map(f => f.grip));
    const finite = on.frames.every(f => [...f.elbow, ...f.knee, f.hip, ...f.hand[0], ...f.hand[1]].every(Number.isFinite));
    check(same && finite && loose < 1e-5 && held.length > 3 && grip < 0.02 && on.awards.includes('Melon:clean'), `${name}: ${on.path.length} ride values identical with the layer off (${on.awards.trim()}), boots ${fmt(loose * 1000, 3)} mm off their bindings, hand ${fmt(grip * 1000)} mm from its grab over ${held.length} held steps`);
  }

  // One free flip arc, from a rolling approach through a loaded pop
  // and back to an edge. Compare every physical sample and the award.
  for (const airY of [-1, 1]) {
    const cues = [
      { from: 72, to: 115, input: { jump: true } },
      { from: 105, to: 142, input: { airY } },
      { from: 205, to: 233, input: { steer: 1 } },
    ];
    const run = { h: 0, v: 14, secs: 4.5, cues };
    const a = ride(run), b = ride({ ...run, still: true });
    const air = a.frames.slice(115, 171);
    const height = air.map(f => f.hip);
    const travel = Math.max(...height) - Math.min(...height);
    const split = Math.max(...air.map(f => Math.abs(f.hand[0].y - f.hand[1].y)));
    const stride = Math.max(...air.slice(1).map((f, i) => Math.max(
      f.hand[0].distanceTo(air[i].hand[0]), f.hand[1].distanceTo(air[i].hand[1]))));
    const same = a.path.every((x, i) => Object.is(x, b.path[i])) && a.awards === b.awards;
    const step = Math.max(...air.slice(1).map((f, i) => f.seat.distanceTo(air[i].seat)));
    const flip = airY > 0 ? 'Front flip:clean' : 'Back flip:clean';
    check(same && a.awards.includes(flip) && travel > 0.27 && split > 0.25 && step < 0.075 && stride < 0.135 &&
      a.frames.every(f => f.boot < 1e-5), `free flip arc ${airY}: ${a.awards.trim()} hip travel ${fmt(travel * 100)} cm, glove height difference ${fmt(split * 100)} cm, largest steps hip ${fmt(step * 100)} cm and hand ${fmt(stride * 100)} cm, ride identical ${same}`);
  }

  // Open a late Melon on the actual forecast. The late hold must still
  // be graded by the original rules, even as the legs reach for the snow.
  for (const [name, o] of stances) {
    const late = ride({ h: 6, v: 13, secs: 1.8, ...o, cues: [
      { from: 3, to: 23, input: { grab: true, pick: 'indy' } },
      { from: 23, to: 85, input: { grab: true, pick: 'melon' } },
    ] });
    const { frames, landed } = late;
    const turn = Math.max(...frames.slice(2, landed + 1).map((f, i) => deg(f.chest.angleTo(frames[i + 1].chest))));
    const lift = frames[landed].deck;
    check(frames.some(f => f.grip >= 0) && Math.abs(lift) < 0.02 && turn < 13 && frames[landed].grip < 0,
      `${name} late release: ${fmt(lift * 1000)} mm deck offset, chest step ${fmt(turn, 1)} deg`);
  }

  // A tuck lets go progressively. The same input on a charged jump
  // must still get the legs extending on the first few frames.
  const tucked = ride({ h: 0, v: 14, secs: 2, cues: [{ from: 8, to: 68, input: { tuck: 1 } }] }).frames;
  const rise = (n: number) => tucked[67 + n].hip - tucked[67].hip;
  const jump = ride({ h: 0, v: 14, secs: 1.5, cues: [{ from: 8, to: 68, input: { jump: true } }] });
  check(rise(6) > 0.01 && rise(6) < 0.055 && rise(12) > rise(6) && rise(36) > rise(12) + 0.035,
    `tuck release: hips rise ${[6, 12, 36].map(n => fmt(rise(n) * 100)).join(', ')} cm after 100, 200, 600 ms`);
  check(jump.frames[73].hip - jump.frames[67].hip > 0.075, 'charged jump still extends promptly on release');

  const lands: Record<string, ReturnType<typeof ride>> = {};
  for (const [name, o] of stances) {
    const r = lands[name] = ride({ h: 2.4, v: 14, secs: 2.4, ...o }), f = r.frames.slice(r.landed - 2);
    const open = Math.max(...f.flatMap(s => s.elbow)), fast = rate(f), split = Math.max(...f.map(s => Math.abs(s.knee[0] - s.knee[1])));
    const drop = f[0].hip - Math.min(...f.slice(0, 40).map(s => s.hip));
    check(r.landed > 0 && open < 152 && fast < 14 && split > 6 && drop > 0.1, `${name} landing: elbows open to ${fmt(open, 0)} deg at most and move ${fmt(fast)} deg a frame, knees up to ${fmt(split, 0)} deg apart, hips sink ${fmt(drop * 100, 0)} cm`);
  }
  {
    // The arm behind the travel trails off the heel edge, the one in front points over the toes: nose and tail swap in switch.
    const side = (n: string, lead: number) => {
      const f = lands[n].frames.slice(lands[n].landed + 20, lands[n].landed + 45);
      return f.reduce((s, x) => s + x.hand[lead].x - x.hand[1 - lead].x, 0) / f.length;
    };
    const a = side('regular', 1), b = side('switch', 0);
    check(a > 0.1 && b > 0.1, `landing arms follow the travel: leading hand ${fmt(a * 100, 0)} cm ahead of the trailing one across the board in regular, ${fmt(b * 100, 0)} cm in switch`);
  }

  // Through one uninterrupted coast the front and back hands trade balance.
  // The snow depth changes the posture, never the trajectory or boot contact.
  for (const [name, stance] of stances) {
    const run = { h: 0.1, v: 14, secs: 7, ...stance };
    const firm = ride(run), drift = ride({ ...run, soft: true });
    const a = firm.frames.slice(120), b = drift.frames.slice(120);
    const reach = (f: typeof a) => {
      const k = ('back' in stance) !== ('stance' in stance) ? 0 : 1;
      const distances = f.map(x => x.hand[k].y - x.hip);
      return Math.max(...distances) - Math.min(...distances);
    };
    const shift = Math.max(...a.map((x, i) => Math.abs(x.hip - b[i].hip)));
    const boot = Math.max(...a.map(x => x.boot), ...b.map(x => x.boot));
    const stride = Math.max(...a.slice(1).map((x, i) => Math.max(x.hand[0].distanceTo(a[i].hand[0]), x.hand[1].distanceTo(a[i].hand[1]))));
    check(firm.path.every((v, i) => v === drift.path[i]) && boot < 1e-5 && shift > 0.008 && reach(a) > 0.055 && stride < 0.055,
      `${name} cruise: free glove range ${fmt(reach(a) * 100, 1)} cm, step ${fmt(stride * 100, 1)} cm, powder shift ${fmt(shift * 100, 1)} cm, bindings ${fmt(boot * 1000, 3)} mm, ride unchanged`);
  }

  // Anticipate a turn, give a loaded jump priority, then hold and reset.
  {
    const m = new BodyMotion(), p = defaultPose(), line = m.line;
    Object.assign(m.drive, { snow: 1, speed: 0.72 });
    for (let i = 0; i < 120; i++) line.update(DT, m.drive, p, true, 0, 9);
    const straight = line.look;
    for (let i = 0; i < 4; i++) line.update(DT, m.drive, p, true, 1, 9);
    const glance = line.look;
    line.update(0, m.drive, p, true, -1, 9);
    check(line.look === glance && straight - glance > 0.1, 'eyes lead the turn before edge load and hold through pause');
    p.load = 1;
    for (let i = 0; i < 16; i++) line.update(DT, m.drive, p, true, 0, 9);
    check(Math.abs(line.reach) < 0.02, 'loading a jump releases the cruising hands');
    m.reset();
    check(line.weight === 0 && line.look === 0 && line.reach === 0, 'no balance or gaze carry-over on restart');
  }

  // The same second of body motion at different screen rates, then a pause.
  const second = (fps: number) => {
    const m = new BodyMotion(), p = defaultPose(), shoulder = new THREE.Vector3(0, 1.4, -0.2), hand = new THREE.Vector3(), out: number[] = [];
    Object.assign(m.drive, { snow: 1, speed: 0.6 });
    for (let i = 1; i <= fps; i++) {
      if (i - 1 === Math.round(fps * 0.2)) m.land(0.8, 0.5);
      m.drive.turn = i / fps > 0.601 ? 0.7 : 0;
      m.update(p, 1 / fps, 1);
      for (const k of [0, 1]) m.arm(k, shoulder.setZ(k ? 0.2 : -0.2), hand.set(0.12, 0.96, k ? 0.34 : -0.34), 0.59, 0, 1, m.chestYaw, 1 / fps);
      if ((i * 10) % fps === 0) out.push(m.crouch * 0.3, m.hipZ, m.chestPitch, m.chestYaw, hand.x, hand.y, hand.z);
    }
    return { m, p, out, hand };
  };
  const at60 = second(60);
  const off = [30, 120].map(fps => Math.max(...second(fps).out.map((x, i) => Math.abs(x - at60.out[i]))));
  check(off.every(x => x < 0.03), `30 and 120 frames a second stay within ${off.map(x => fmt(x * 100)).join(' and ')} cm or centiradians of 60`);
  const was = [at60.m.crouch, at60.m.hipZ, at60.m.chestYaw];
  at60.m.update(at60.p, 0, 1);
  check([at60.m.crouch, at60.m.hipZ, at60.m.chestYaw].every((x, i) => Math.abs(x - was[i]) < 1e-9), 'a paused game holds the body still');
}

// Getting hyped before the drop (hype.ts): drawing only, short, varied, repeatable, and gone the moment a control is touched.
say('# Hype before the drop: claps, helmet taps, hands at the sky');
{
  const { HYPE, HYPE_MOVES } = await import('../src/rider/hype');
  const check = (ok: boolean, what: string) => { say(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) throw Error(what); };
  const none = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false, drift: false, driftPop: false, airX: 0, airY: 0 };
  /** The start of a run from standing. `on` false is the same ride with no hype. `cue` is held from step `at`. */
  const start = (o: { on: boolean; seed?: number; spawns?: number; stance?: 1 | -1; at?: number; cue?: object; secs?: number; window?: number }) => {
    const { world, rider } = makeWorld(plane(12), 60, -20, 220);
    const H = rider.model.hype;
    H.seed = o.seed ?? 0;
    let step = 0;
    performance.now = () => step * 1000 * DT; // the landing wobble reads the page's clock
    // A sketchy landing windmills the arms on a random roll: both rides of a pair get the same ones.
    const random = Math.random;
    let roll = 1000 + (o.seed ?? 0);
    Math.random = () => (roll = (roll * 16807) % 2147483647) / 2147483647;
    rider.stance = o.stance ?? 1;
    const moves: string[] = [], play = H.play.bind(H);
    H.play = () => { play(); moves.push(H.move); };
    const f: { w: number; hand: THREE.Vector3[]; legs: number[]; ride: number[]; body: number[] }[] = [];
    for (let s = 0; s < (o.spawns ?? 1); s++) {
      rider.spawn(new THREE.Vector3(0, plane(12)(0, 0) + 0.93, 0), 0);
      f.length = 0;
      for (let i = 0; i < (o.secs ?? 2.2) / DT; i++) {
        step++;
        rider.preRun = o.on && i * DT < (o.window ?? 1.45);
        rider.prePhysics({ ...none, ...(o.cue && i >= (o.at ?? 0) ? o.cue : {}) }, DT);
        world.step();
        rider.postPhysics();
        rider.update(DT, 1);
        const R = rider.model.rig, p = rider.position, v = rider.velocity, b = rider.model.board;
        f.push({
          w: H.w, hand: R.hand.map(x => x.clone()),
          legs: [...R.foot[0], ...R.foot[1], ...b.position, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w],
          ride: [p.x, p.y, p.z, v.x, v.y, v.z, rider.yaw, rider.pitch, rider.legX, rider.spinAccum, rider.flipAccum, rider.grounded ? 1 : 0, ['ride', 'air', 'grind', 'pipe', 'bail'].indexOf(rider.state)],
          body: [...R.pelvisPos, ...R.hand[0], ...R.hand[1], ...R.pelvisQ, ...R.spineQ, ...R.headQ],
        });
      }
    }
    Math.random = random;
    world.free();
    return { f, moves };
  };
  const clock = performance.now;
  const same = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

  const order = start({ on: true, seed: 5, spawns: 24, secs: 1.5 }).moves, again = start({ on: true, seed: 5, spawns: 24, secs: 1.5 }).moves;
  check(order.length === 24 && HYPE_MOVES.every(m => order.filter(x => x === m).length >= 4) && order.every((m, i) => m !== order[i - 1]) && order.join() === again.join(),
    `24 starts: ${HYPE_MOVES.map(m => `${m} ${order.filter(x => x === m).length}`).join(', ')}, never the same twice running, and the same order again from the same seed`);

  for (const stance of [1, -1] as const) for (const seed of [0, 1, 2, 3, 4, 5]) {
    const a = start({ on: true, seed, stance }), b = start({ on: false, seed, stance }), c = start({ on: true, seed, stance });
    const on = a.f.filter(x => x.w > 0).length * DT, end = a.f.findLastIndex(x => x.w > 0) + 1;
    const reach = Math.max(...a.f.map((x, i) => Math.max(...[0, 1].map(k => x.hand[k].distanceTo(b.f[i].hand[k])))));
    const jump = Math.max(...a.f.slice(1).map((x, i) => Math.max(...[0, 1].map(k => x.hand[k].distanceTo(a.f[i].hand[k])))));
    check(b.moves.length === 0 && a.f.every((x, i) => same(x.ride, b.f[i].ride) && same(x.legs, b.f[i].legs) && same(x.body, c.f[i].body))
      && a.f.slice(end).every((x, i) => same(x.body, b.f[end + i].body)) && on > 1 && end * DT < 1.42 && reach > 0.45 && jump < 0.2,
      `${stance > 0 ? 'regular' : 'goofy'} ${a.moves[0]}: ${fmt(on, 2)} s, over ${fmt(end * DT, 2)} s after the drop, hands travel ${fmt(reach * 100, 0)} cm and ${fmt(jump * 100, 0)} cm a frame at most; ride, board and boots identical to no hype`);
  }

  // Every control, at every tenth of a second of the move. The ride answers on the same step either way.
  const cues: [string, object][] = [['steer', { steer: 0.1 }], ['tuck', { tuck: 1 }], ['brake', { brake: 1 }], ['JUMP', { jump: true }], ['GRAB', { grab: true }], ['DRIFT', { drift: true }], ['drift pop', { driftPop: true }], ['air stick', { airX: 0.5 }]];
  for (const [name, cue] of cues) {
    let slow = 0, tried = 0;
    for (let at = 0; at < 78; at += 6) {
      const seed = at / 6, a = start({ on: true, seed, at, cue, secs: 1.8 }), b = start({ on: false, seed, at, cue, secs: 1.8 });
      const last = a.f.findLastIndex(x => x.w > 0), plain = last + 1;
      if (!a.f.every((x, i) => same(x.ride, b.f[i].ride) && same(x.legs, b.f[i].legs))) check(false, `${name} at step ${at}: the ride changed`);
      if (!a.f.slice(plain).every((x, i) => same(x.body, b.f[plain + i].body))) check(false, `${name} at step ${at}: the pose kept something`);
      if (at === 0 && a.moves.length) check(false, `${name} held from the start still played a move`);
      slow = Math.max(slow, last < at ? 0 : last - at + 1);
      tried++;
    }
    check(slow * DT <= HYPE.release + 1.01 * DT, `${name}: ${tried} moments, ride identical to no hype from the first step, plain riding pose after ${slow} frames at most`);
  }
  const cut = start({ on: true, window: 0.6 });
  check(cut.f.findLastIndex(x => x.w > 0) * DT < 0.6 + HYPE.release + DT, 'crossing the start line ends a move the same way');
  performance.now = clock;
}

// Contact after the grip has opened, and the board's end pivot on a mirrored rig.
for (const stance of [1, -1]) for (const lead of [1, -1]) {
  for (const [drop, expected] of [[7, 'sketchy'], [16, 'bail'], [3, 'tail']] as const) {
    const { world, rider } = makeWorld(plane(0), 20, -10, 80);
    rider.stance = stance;
    rider.spawn(new THREE.Vector3(0, 0.9 + drop, 0), lead === 1 ? 0 : Math.PI);
    rider.rigidBody!.setLinvel({ x: 0, y: 0, z: 12 }, true);
    let grade = '', hit = 0;
    rider.onTrick = event => { grade = event.landing; hit = event.impact; };
    for (let i = 0; i < 150 && rider.touchdown.age < 4 && rider.state !== 'bail'; i++) {
      if (expected === 'tail' && rider.state === 'air') rider.pitch = -0.62 * lead;
      rider.prePhysics({ steer: 0, tuck: 0, brake: 0, jump: false, grab: expected !== 'tail' }, DT);
      world.step();
      rider.postPhysics();
      rider.update(DT, 1);
    }
    const q = rider.model.board.getWorldQuaternion(new THREE.Quaternion());
    const nose = new THREE.Vector3(0, 0, stance).applyQuaternion(q);
    const ok = expected === 'tail' ? grade === 'sketchy' && nose.y * lead > 0.2 : grade === expected;
    if (!ok) throw Error(`Landing ${stance}/${lead} expected ${expected}, got ${grade} at ${hit} m/s, nose ${nose.y}`);
    say(`PASS stance ${stance} lead ${lead} ${expected} at ${fmt(hit, 2)} m/s`);
    world.free();
  }
}

// A flight can end before a frame draws it. Count launch through the last
// airborne step even with zero, one or two renders between physics steps.
for (const renders of [0, 1, 2]) {
  const { world, rider } = makeWorld(plane(0), 20, -10, 80);
  rider.spawn(new THREE.Vector3(0, 1.5, 0), 0);
  rider.rigidBody!.setLinvel({ x: 0, y: 5, z: 10 }, true);
  let ticks = 0, landed = 0;
  rider.onLand = (_, time) => { landed = time; };
  for (let i = 0; i < 100 && !landed; i++) {
    rider.prePhysics({ steer: 0, tuck: 0, brake: 0, jump: false, grab: false }, DT);
    world.step();
    rider.postPhysics();
    if (rider.state === 'air') ticks++;
    const expected = rider.state === 'air' ? ticks * DT : 0;
    if (rider.airTime !== expected) throw Error(`Flight clock at tick ${ticks}: ${rider.airTime} vs ${expected}`);
    for (let j = 1; j <= renders; j++) rider.update(DT / renders, j / renders);
    if (rider.airTime !== expected) throw Error('Rendering changed airtime');
  }
  if (ticks <= 60 || landed !== ticks * DT || rider.lastAir !== landed) throw Error('Landing lost its airtime');
  say(`PASS ${renders} renders per step: ${ticks} air steps, landed at ${landed} s`);
  world.free();
}
