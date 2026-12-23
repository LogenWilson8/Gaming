/** Board contact matrix (S1) on the real Rider. Needs CASES=cases.json; TRACE=file saves the records. */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import fs from 'node:fs';
const ctx: any = new Proxy({ createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), measureText: () => ({ width: 10 }) } as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : () => ({ addColorStop() {} })), set: () => true });
(globalThis as any).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
(globalThis as any).matchMedia = () => ({ matches: process.env.TOUCH === '1' });
const rec = await import('./recorder');
const { Rider } = await import('../../src/rider/rider');
rec.attach(Rider);
const { AlpinePark, stepTrailPhysics, ALL_KICKERS } = await import('../../src/world/alpinePark');
const { TestSlope } = await import('../../src/world/testSlope');
await RAPIER.init();
const DT = 1 / 60, cases: any[] = JSON.parse(fs.readFileSync(process.env.CASES!, 'utf8'));
// Rendered updates per physics step, as a repeating pattern of [seconds, alpha].
const CADENCE: Record<string, [number, number][][]> = { '60': [[[DT, 1]]], '30': [[], [[2 * DT, 1]]], '120': [[[DT / 2, 0.5], [DT / 2, 1]]] };
const cadence = CADENCE[process.env.FPS ?? '60'];

const cache = new Map<string, any>();
function place(w: any) {
  const key = JSON.stringify(w);
  // Trails are costly to build and hold no moving bodies except the rider: reuse them.
  if ((w.kind === 'alpine' || w.kind === 'run') && cache.has(key)) return cache.get(key);
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); world.timestep = DT;
  let q = new THREE.Quaternion(), rails: any[] = [], extra: any = {}, to = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(q);
  if (w.kind === 'plane' || w.kind === 'jib') {
    q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), ((w.deg ?? 14) * Math.PI) / 180);
    const box = (hx: number, hy: number, hz: number, x: number, y: number, z: number, f: number) => { const c = to(x, y, z); world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(c.x, c.y, c.z).setRotation(q).setFriction(f)); };
    box(80, 0.5, 220, 0, -0.5, 100, 0.05);
    if (w.jib) { const hw = w.jib === 'box' ? 2 : 0.08, hy = w.jib === 'box' ? 0.35 : 0.08; box(hw, hy, 8, 0, 0.7 - hy, 20, 0.02); rails = [{ a: to(0, 0.7, 12), b: to(0, 0.7, 28), halfWidth: hw, kind: w.jib }]; }
  } else if (w.kind === 'mesh') {
    const H = (x: number, z: number) => { const s = -0.25 * z; return w.shape === 'seam' ? s + (Math.round(x / 1.9) + Math.round(z / 1.9)) % 2 * 0.12 : w.shape === 'knuckle' ? s - Math.max(0, z) * 0.35 : s + Math.max(0, x) ** 2 * 0.09; };
    const v: number[] = [], i: number[] = [], N = 60, c = 1.9;
    for (let b = 0; b <= N; b++) for (let a = 0; a <= N; a++) { const x = (a - N / 2) * c, z = (b - N / 2) * c; v.push(x, H(x, z), z); }
    for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) { const p = b * (N + 1) + a; i.push(p, p + N + 1, p + 1, p + 1, p + N + 1, p + N + 2); }
    world.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(v), new Uint32Array(i), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(0.05));
  } else {
    const slope: any = w.kind === 'alpine' ? new AlpinePark(new THREE.Scene(), world, RAPIER) : new TestSlope(new THREE.Scene(), world, RAPIER);
    q = slope.frame.getWorldQuaternion(new THREE.Quaternion()); rails = slope.rails; extra = slope; to = (x, y, z) => slope.slopeToWorld(x, y, z);
  }
  const r: any = new Rider(new THREE.Scene(), world, RAPIER);
  r.rails = rails;
  for (const k of ['pipes', 'kickers', 'closeCallProps', 'solids']) if (extra[k]) r[k] = extra[k];
  world.step();
  const out = { world, q, r, to, alpine: w.kind === 'alpine' };
  cache.set(key, out);
  return out;
}
const zero = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false };
const results: any[] = [];
for (const c of cases) {
  const { world, q, r, to, alpine } = place(c.world);
  let n = 0;
  // The rider object is reused on trails: clear the few fields spawn() leaves alone.
  Object.assign(r, { pipe: null, pipeAir: null, pipeDir: null, pipeLipAir: false, grindCooldown: 0, sideHitCooldown: 0, jumpHeld: false, spinRemaining: 0, flipRemaining: 0, sinceTakeoff: 0, approachSpeed: 0, pushIn: 0, slip: 0, carveAccel: 0, turnLead: 0, incline: 0, visLift: 0, edgeSwap: 0, absorbGap: 0, switchTakeoff: false, surfaceDist: 0.85, grounded: false, onMetal: false });
  r.lastAirVel.set(0, 0, 0); r.velocity.set(0, 0, 0); r.contactNormal.set(0, 1, 0); r.groundNormal.set(0, 1, 0);
  const step = (inp: any) => { r.prePhysics({ ...zero, ...inp }, DT); if (c.world.kind === 'alpine' || c.world.kind === 'run') stepTrailPhysics(world, r, alpine); else world.step(); r.postPhysics(); for (const [dt, a] of cadence[n++ % cadence.length]) r.update(dt, a); };
  const down = (p: THREE.Vector3) => { const h = world.castRay(new RAPIER.Ray({ x: p.x, y: p.y + 12, z: p.z }, { x: 0, y: -1, z: 0 }), 60, true, undefined, undefined, r.collider ?? undefined); return p.clone().setY(p.y + 12 - h!.timeOfImpact); };
  r.despawn(); world.step();
  rec.newCase(c.id);
  let v: THREE.Vector3, k: any = null, along = (_: any) => 0;
  if (c.mode === 'ramp') { k = ALL_KICKERS[c.kicker]; const a = k.ang ?? 0; v = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)).multiplyScalar(k.speed * c.speed).applyQuaternion(q); const inv = q.clone().invert(), o = to(k.x, 0, k.z); along = p => { const l = p.clone().sub(o).applyQuaternion(inv); return l.x * Math.sin(a) + l.z * Math.cos(a) - k.L; }; c.x = k.x - 20 * Math.sin(a); c.z = k.z - 20 * Math.cos(a); c.yaw = a; }
  else { v = new THREE.Vector3(...(c.v as [number, number, number])).applyQuaternion(q); if (c.mode === 'lane') { const inv = q.clone().invert(), o = to(0, 0, c.lip); along = p => p.clone().sub(o).applyQuaternion(inv).z; } }
  if (c.mode === 'air') {
    const g = c.world.kind === 'plane' || c.world.kind === 'jib' ? to(c.x, 0, c.z) : down(to(c.x, 0, c.z)), nn = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    r.spawn(g.addScaledVector(nn, 0.85 + c.clear), c.yaw);
    r.rigidBody.setLinvel(v, true); r.sync(); r.takeoff();
    r.airUp.copy(nn).applyAxisAngle(new THREE.Vector3(0, 0, 1).applyQuaternion(q), c.edge);
    Object.assign(r, { sinceTakeoff: 0.5, airTime: 0.5, approachSpeed: Math.hypot(v.x, v.z), switchTakeoff: c.switch, pitch: c.pitch, spinVel: c.spinVel, flipVel: c.flipVel, spinAccum: c.spinAccum, flipAccum: c.flipAccum });
    r.lastAirVel.copy(v);
  } else {
    r.spawn(down(to(c.x, 0, c.z)).add(new THREE.Vector3(0, 0.9, 0)), c.yaw);
    for (let i = 0; i < 20; i++) { r.prePhysics(zero, DT); r.rigidBody.setLinvel({ x: 0, y: 0, z: 0 }, true); world.step(); r.postPhysics(); }
    r.rigidBody.setLinvel(v, true);
  }
  const path: string[] = [], from = rec.out.events.length;
  for (let i = 0; i < c.ticks; i++) {
    const inp: any = {};
    for (const s of c.inputs) if (i >= s.from && i < s.to) for (const key of ['jump', 'grab', 'steer', 'tuck', 'brake', 'flick']) if (key in s) inp[key] = s[key];
    if (c.jump) { const b = r.rigidBody.translation(); inp.jump = along(new THREE.Vector3(b.x, b.y, b.z)) < -0.5; } // the body, not r.position: that one also moves on rendered frames
    step(inp);
    if (path.at(-1)?.split('@')[0] !== r.state) path.push(`${r.state}@${i}`);
  }
  const ev = rec.out.events.slice(from), t = r.rigidBody.translation();
  results.push({ id: c.id, group: c.group, digest: rec.caseDigest(), path: path.join(' '), touchdowns: ev.filter(e => e.type === 'touchdown').length, reentries: ev.filter(e => e.type === 'pipe-reentry').length, end: [t.x, t.y, t.z].map((x: number) => +x.toFixed(4)), speed: +r.speed.toFixed(4) });
}
rec.finish('matrix', { results });
if (process.env.RESULTS) fs.writeFileSync(process.env.RESULTS, JSON.stringify(results.map(({ id, digest, path }) => ({ id, digest, path }))));
console.log('matrix', results.length, 'cases,', rec.out.ticks, 'ticks');
