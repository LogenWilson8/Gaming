// Phase 0 scratch repros (not for commit): first jump off a kicker, speed through carves, stray flicks while charging.
const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
(globalThis as Record<string, unknown>).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
const { Rider } = await import('../src/rider/rider');
await RAPIER.init();
const DT = 1 / 60, G = 9.81;
const fmt = (n: number, d = 2) => n.toFixed(d);
type H = (x: number, z: number) => number;
const plane = (deg: number): H => (_x, z) => -Math.tan((deg * Math.PI) / 180) * z;
// Kicker: base slope, a ramp rising from z=zs to a lip at z=zs+L, then dropping back to the base.
const kicker = (deg: number, zs: number, L: number, H: number): H => {
  const base = plane(deg);
  return (x, z) => {
    const b = base(x, z);
    if (z < zs || z > zs + L + 0.02) return b;
    const t = Math.min(1, (z - zs) / L);
    return b + H * Math.pow(t, 1.4) * (1 - 0) + (t >= 1 ? 0 : 0);
  };
};
function world(h: H, z0 = -20, z1 = 120, cell = 0.5) {
  const w = new RAPIER.World({ x: 0, y: -G, z: 0 });
  w.timestep = DT;
  const W = 60, nx = Math.round(W / cell), nz = Math.round((z1 - z0) / cell);
  const verts: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const x = -W / 2 + (W * i) / nx, z = z0 + ((z1 - z0) * j) / nz; verts.push(x, h(x, z), z); }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  w.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(verts), new Uint32Array(idx), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(0.05));
  return w;
}
type In = { steer: number; tuck: number; brake: number; jump: boolean; grab: boolean };
const zero: In = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false };
function spawn(h: H, z: number, v0: number, deg: number) {
  const w = world(h);
  const r = new Rider(new THREE.Scene(), w, RAPIER);
  r.spawn(new THREE.Vector3(0, h(0, z) + 0.9, z), 0);
  for (let i = 0; i < 20; i++) { r.prePhysics(zero, DT); r.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true); w.step(); r.postPhysics(); }
  const s = Math.sin((deg * Math.PI) / 180), c = Math.cos((deg * Math.PI) / 180);
  r.rigidBody!.setLinvel({ x: 0, y: -s * v0, z: c * v0 }, true);
  return { w, r };
}
// ---- A. first jump off a kicker: the press timing vs the ramp, and what the rider did
{
  const deg = 14, zs = 30, L = 6, H = 1.6;
  const h = kicker(deg, zs, L, H);
  console.log('# A. kicker: press JUMP at different points on the approach, 9 m/s');
  for (const [label, pressZ, holdS] of [['tap 0.05 s, 8 m out', zs - 8, 0.05], ['hold 0.35 s, 8 m out', zs - 8, 0.35], ['hold 0.35 s, on the ramp base', zs, 0.35], ['tap 0.05 s, 2 m up the ramp', zs + 2, 0.05], ['hold 0.6 s, 2 m up the ramp', zs + 2, 0.6]] as const) {
    const { w, r } = spawn(h, zs - 12, 9, deg);
    let pops = 0; r.onPop = () => pops++;
    let airSeen = false, pressed = false, pressT = -1, maxY = -9, air = 0, stuck = 0, lastState = '', firstAirT = -1, popCharge = -1;
    r.onPop = (c) => { pops++; popCharge = c; };
    for (let i = 0; i < 300; i++) {
      const z = r.position.z;
      const jump = !pressed && z >= pressZ ? (pressT = i * DT, pressed = true, true) : pressed && i * DT < pressT + holdS;
      r.prePhysics({ ...zero, jump }, DT);
      w.step(); r.postPhysics(); r.update(DT, 1);
      if (r.state === 'air' && firstAirT < 0) firstAirT = i * DT;
      if (r.state === 'air') { air++; maxY = Math.max(maxY, r.position.y); }
      if (r.state === 'ride' && airSeen && r.grounded && r.position.z < zs + L) stuck++;
      if (r.state === 'air') airSeen = true;
      lastState = r.state;
    }
    const hgt = firstAirT >= 0 ? `airborne ${fmt(air * DT, 2)} s` : 'never left the snow';
    console.log(`  ${label}: pops ${pops} (charge ${fmt(popCharge)}), ${hgt}, landed back on the ramp for ${stuck} frames, final state ${lastState}, z ${fmt(r.position.z, 1)}`);
  }
}
// ---- B. speed through carves on 10 degrees, 8 m/s start, 4 s each
{
  const deg = 10;
  const h = plane(deg);
  console.log('# B. speed kept on 10 degrees (8 m/s start, 4 s)');
  const cases: [string, (t: number) => Partial<In>][] = [
    ['straight, no input', () => ({})],
    ['gentle carve (steer 0.4)', (t) => ({ steer: 0.4 * Math.sign(Math.sin(t * 1.6)) })],
    ['hard carve (steer 0.9)', (t) => ({ steer: 0.9 * Math.sign(Math.sin(t * 1.6)) })],
    ['tuck', () => ({ tuck: 1 })],
    ['brake 0.3', () => ({ brake: 0.3 })],
  ];
  for (const [label, inp] of cases) {
    const { w, r } = spawn(h, 0, 8, deg);
    const v0 = r.speed; let zEnd = 0;
    for (let i = 0; i < 240; i++) { r.prePhysics({ ...zero, ...inp(i * DT) }, DT); w.step(); r.postPhysics(); r.update(DT, 1); }
    zEnd = r.position.z;
    console.log(`  ${label}: ${fmt(v0, 2)} → ${fmt(r.speed, 2)} m/s, ${fmt(zEnd, 1)} m down`);
  }
}
// ---- C. stray flicks while charging a jump (the up push during the charge)
{
  console.log('# C. charging a jump on flat snow, with a stick push during the charge');
    const trial = (label: string, inp: (i: number) => Partial<In> & { flick?: { x: number; y: number } | null }) => {
    const { w: w2, r: r2 } = spawn(plane(0), 0, 0, 0);
    const q = r2 as unknown as { preFlip: number; preSpin: number };
    let maxFlip = 0, maxSpin = 0, pops = 0; let wasAir = false; let loaded = { flip: 0, spin: 0 };
    r2.onPop = () => pops++;
    for (let i = 0; i < 24; i++) {
      // flick is consumed by the stick-trick path, passed through prePhysics
      r2.prePhysics({ ...zero, jump: true, ...inp(i) } as any, DT); w2.step(); r2.postPhysics(); r2.update(DT, 1);
      maxFlip = Math.max(maxFlip, Math.abs(q.preFlip)); maxSpin = Math.max(maxSpin, Math.abs(q.preSpin));
      if (i === 24) { /* 0.4 s of hold */ }
    }
    for (let i = 0; i < 60; i++) { r2.prePhysics({ ...zero, jump: false } as any, DT); w2.step(); r2.postPhysics(); r2.update(DT, 1); if (r2.state === 'air' && !wasAir) { wasAir = true; const a = r2 as unknown as { autoFlip: number; autoSpin: number }; loaded = { flip: a.autoFlip, spin: a.autoSpin }; } }
    console.log(`  ${label}: pops ${pops}, loaded flip ${fmt((loaded.flip * 180) / Math.PI, 0)}°, loaded spin ${fmt((loaded.spin * 180) / Math.PI, 0)}°`);
  };
  trial('hold JUMP 0.4 s, no stick', () => ({}));
  trial('hold JUMP 0.4 s, stick pushed up for 0.25 s while charging', (i) => ({ tuck: i > 5 && i < 20 ? 1 : 0 }));
  trial('hold JUMP 0.4 s, stick flicked up once while charging', (i) => ({ flick: i === 10 ? { x: 0, y: -1 } : null }));
  trial('hold JUMP 0.4 s, stick flicked sideways while charging', (i) => ({ flick: i === 10 ? { x: 1, y: 0 } : null }));
}
// ---- A2. trace of the weak tap 8 m out (did it bounce back onto the ramp?)
{
  const deg = 14, zs = 30, L = 6, H = 1.6;
  const h = kicker(deg, zs, L, H);
  const { w, r } = spawn(h, zs - 12, 9, deg);
  let pressed = false, pressT = -1; const rows: string[] = [];
  let lastState = '';
  for (let i = 0; i < 200; i++) {
    const z = r.position.z;
    const jump = !pressed && z >= zs - 8 ? (pressT = i * DT, pressed = true, true) : pressed && i * DT < pressT + 0.05;
    r.prePhysics({ ...zero, jump }, DT); w.step(); r.postPhysics(); r.update(DT, 1);
    if (r.state !== lastState || i % 12 === 0) rows.push(`${fmt(i * DT, 2)} ${r.state.padEnd(5)} z ${fmt(r.position.z, 1)} y ${fmt(r.position.y - h(0, r.position.z), 2)} vy ${fmt(r.velocity.y, 1)} v ${fmt(r.speed, 1)} grounded ${r.grounded}`);
    lastState = r.state;
  }
  console.log('# A2 trace, tap 8 m out');
  console.log(rows.slice(0, 40).join('\n'));
}
