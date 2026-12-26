/**
 * SEND IT impact lab: rides the real Rider into the real tree trunks, lodge
 * walls, lift towers and rocks of both trails in Node with Rapier (no browser)
 * and prints the speed in m/s before the hit, after it and back on the board.
 *
 *   npm run impact:lab            (TOUCH=1 for the phone terrain)
 *
 * Exits 1 if a check fails. LAB_REPORT=1 prints the numbers only, so the same
 * file can measure an older commit.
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
Math.random = () => 0.3;

const { Rider } = await import('../src/rider/rider');
const { TestSlope } = await import('../src/world/testSlope');
const { AlpinePark } = await import('../src/world/alpinePark');
type RiderT = InstanceType<typeof Rider>;
type RideInput = { steer: number; tuck: number; brake: number; jump: boolean; grab: boolean };

await RAPIER.init();
const DT = 1 / 60, G = 9.81;
const zero: RideInput = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false };
const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : '-');
let failures = 0;
function check(ok: boolean, what: string) {
  if (process.env.LAB_REPORT) return;
  if (!ok) failures++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${what}`);
}

const newWorld = () => { const w = new RAPIER.World({ x: 0, y: -G, z: 0 }); w.timestep = DT; return w; };
const park = newWorld();
const alpineScene = new THREE.Scene();
const alpine = new AlpinePark(alpineScene, park, RAPIER);
const hill = newWorld();
const runScene = new THREE.Scene();
const run = new TestSlope(runScene, hill, RAPIER);
park.step();
hill.step();

/** The real obstacles, found by the shape of their colliders. */
function find(world: RAPIER.World, ok: (c: RAPIER.Collider) => boolean) {
  const out: RAPIER.Collider[] = [];
  world.forEachCollider((c) => { if (ok(c)) out.push(c); });
  return out;
}
const cuboid = (c: RAPIER.Collider) => (c.shape.type === RAPIER.ShapeType.Cuboid ? (c.shape as RAPIER.Cuboid).halfExtents : null);
const trees = find(park, (c) => { const h = cuboid(c); return !!h && Math.abs(h.x - 0.22) < 1e-3 && Math.abs(h.y - 1.6) < 1e-3; });
// The designated breakable trees (24 cm trunks). None on an older commit.
const small = find(park, (c) => { const h = cuboid(c); return !!h && Math.abs(h.x - 0.12) < 1e-3 && Math.abs(h.y - 1.1) < 1e-3; });
const walls = find(hill, (c) => { const h = cuboid(c); return !!h && h.x > 3 && h.y > 2 && h.z > 2; });
const towers = find(hill, (c) => c.shape.type === RAPIER.ShapeType.Cylinder);
const rocks = find(hill, (c) => c.shape.type === RAPIER.ShapeType.ConvexPolyhedron);
/** A rock's hull is stored in world space, so its middle comes from its points. */
function middle(c: RAPIER.Collider) {
  if (c.shape.type !== RAPIER.ShapeType.ConvexPolyhedron) return new THREE.Vector3().copy(c.translation() as THREE.Vector3);
  const v = (c.shape as RAPIER.ConvexPolyhedron).vertices, b = new THREE.Box3(), p = new THREE.Vector3();
  for (let i = 0; i < v.length; i += 3) b.expandByPoint(p.set(v[i], v[i + 1], v[i + 2]));
  return b.getCenter(new THREE.Vector3());
}
console.log(`found ${trees.length} solid glade trunks, ${small.length} small breakable ones, ${walls.length} buildings, ${towers.length} lift towers, ${rocks.length} solid rocks`);

interface Sample { t: number; p: THREE.Vector3; v: THREE.Vector3; speed: number; state: string; grounded: boolean; clock: number; ball: boolean; splat: number; snow: boolean; yaw: number; low: number; move: number }

interface Snap { impact: number; at: number; before: number }

const down = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
/** Snow height under a point, ignoring the obstacle itself. */
function snowAt(world: RAPIER.World, x: number, y: number, z: number, skip?: RAPIER.Collider) {
  down.origin = { x, y: y + 30, z };
  const hit = world.castRayAndGetNormal(down, 80, true, undefined, undefined, skip);
  return hit ? { y: y + 30 - hit.timeOfImpact, n: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z) } : null;
}

/** Straight down the fall line, as a rider comes through a glade. */
const FALL = 0;

/** Ride (or fly) at a collider along `heading`, passing its middle by `off` metres. */
function hit(world: RAPIER.World, slope: { rails: unknown; pipes: unknown; kickers: unknown }, target: RAPIER.Collider, heading: number, speed: number, o: {
  off?: number; dist?: number; secs?: number; air?: number; props?: unknown; input?: (t: number, r: RiderT) => Partial<RideInput>; aim?: THREE.Vector3; setup?: (r: RiderT) => void; each?: (r: RiderT) => void;
} = {}) {
  const c = o.aim ?? middle(target);
  const d = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const at = c.clone().addScaledVector(d, -(o.dist ?? 5)).add(new THREE.Vector3(d.z, 0, -d.x).multiplyScalar(o.off ?? 0));
  const ground = snowAt(world, at.x, c.y, at.z, target);
  if (!ground) return null;
  at.y = ground.y + 0.9 + (o.air ?? 0);
  const r = new Rider(new THREE.Scene(), world, RAPIER);
  Object.assign(r, { rails: slope.rails, pipes: slope.pipes, kickers: slope.kickers, solids: (slope as { solids?: unknown }).solids ?? new Map(), smallTrees: (slope as { smallTrees?: unknown }).smallTrees ?? null });
  if (o.props) Object.assign(r, { closeCallProps: o.props });
  o.setup?.(r);
  r.spawn(at, heading);
  const inner = r as unknown as { wipeoutClock: number };
  const v = d.clone();
  if (!o.air) v.addScaledVector(ground.n, -v.dot(ground.n)).normalize();
  v.multiplyScalar(speed);
  r.rigidBody!.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
  const out: Sample[] = [], hits: { kind: string; impact: number; at: number; normal: THREE.Vector3; point: THREE.Vector3; v: THREE.Vector3 }[] = [];
  const events: string[] = [];
  let bails = 0;
  r.onSolidHit = (kind: string, impact: number) => { hits.push({ kind, impact, at: out.length, normal: r.solidNormal.clone(), point: r.solidPoint.clone(), v: r.velocity.clone() }); };
  const snaps: Snap[] = [];
  r.onTreeSnap = (impact, before) => { snaps.push({ impact, at: out.length, before: before.length() }); };
  r.onBail = () => { bails++; };
  r.onBailHit = () => { events.push(`thud ${r.snowContact ? 'snow' : 'dry'}`); };
  const boot = new THREE.Vector3();
  let prevP = at.clone(), prevV = v.clone();
  for (let t = 0; t < (o.secs ?? 4); t += DT) {
    r.prePhysics({ ...zero, ...o.input?.(t, r) }, DT);
    world.step();
    r.postPhysics();
    r.update(DT, 1);
    o.each?.(r);
    const p = r.physicsPosition.clone();
    const lv = r.rigidBody!.linvel();
    const vel = r.rigidBody!.isKinematic() ? p.clone().sub(prevP).divideScalar(DT) : new THREE.Vector3(lv.x, lv.y, lv.z);
    // Lowest of the head and the board's two ends above the snow, on the drawn rider.
    let low = Infinity;
    if (r.splatting && r.grounded) for (const z of [-0.75, 0.75, NaN]) {
      if (Number.isNaN(z)) r.model.headWorld(boot);
      else boot.set(0, 0.03, z).applyMatrix4(r.model.board.matrixWorld);
      low = Math.min(low, boot.sub(r.contact).dot(r.groundNormal));
    }
    const step = p.clone().sub(prevP);
    // A hit ends somewhere between the old and the new velocity. Movement outside that range = a snap.
    const dv = vel.clone().sub(prevV).multiplyScalar(DT), from = step.clone().addScaledVector(prevV, -DT);
    const move = from.addScaledVector(dv, -THREE.MathUtils.clamp(from.dot(dv) / (dv.lengthSq() || 1), 0, 1)).length();
    out.push({ t, p, v: vel, speed: vel.length(), state: r.state, grounded: r.grounded, clock: inner.wipeoutClock, ball: r.snowballActive, splat: r.splatTime, snow: r.snowContact, yaw: r.yaw, low, move });
    prevP = p;
    prevV = vel;
  }
  r.despawn();
  return { r, out, hits, bails, events, snaps };
}

if (process.env.LAB_REPORT) {
  const show = (name: string, c: ReturnType<typeof hit>) => {
    if (!c) return console.log(`${name}: no snow there`);
    let k = 1;
    let drop = 0, at = -1;
    for (; k < c.out.length; k++) { const dv = c.out[k - 1].speed - c.out[k].speed; if (dv > drop) { drop = dv; at = k; } }
    const a = c.out[Math.max(0, at - 1)], b = c.out[Math.min(c.out.length - 1, at + 3)];
    const states = c.out.filter((s, i) => !i || s.state !== c.out[i - 1].state).map((s) => `${s.state}@${fmt(s.t, 1)}`).join(' ');
    const later = (n: number) => c.out[Math.min(c.out.length - 1, at + n)];
    console.log(`${name}: ${fmt(a.speed)} -> ${fmt(b.speed)} m/s at ${fmt(a.t)} s; +1 s ${fmt(later(60).speed)} (${later(60).state}), +2 s ${fmt(later(120).speed)}, moved ${fmt(later(120).p.distanceTo(b.p))} m in 2 s; states ${states}`);
  };
  for (const speed of [4, 8, 14]) show(`tree head on ${speed}`, hit(park, alpine, trees[3], 0, speed, { props: alpine.closeCallProps }));
  show('tree glancing 14', hit(park, alpine, trees[3], 0, 14, { off: 0.45 }));
  show('tree in the air 12', hit(park, alpine, trees[3], 0, 12, { air: 1.2 }));
  for (const speed of [4, 8, 14]) show(`lodge wall ${speed}`, hit(hill, run, walls[0], 0.12 + Math.PI, speed, { dist: 13 }));
  show('lodge wall 45deg 14', hit(hill, run, walls[0], 0.12 + Math.PI * 0.75, 14, { dist: 15 }));
  show('lift tower 12', hit(hill, run, towers[5], 0, 12));
  // Every rock from eight directions: the ones that stop you.
  const found: string[] = [];
  rocks.forEach((rock, i) => {
    for (let k = 0; k < 8; k++) {
      const c = hit(hill, run, rock, k * Math.PI / 4, 12, { dist: 6, secs: 2 });
      if (!c) continue;
      let drop = 0;
      for (let j = 1; j < c.out.length; j++) drop = Math.max(drop, c.out[j - 1].speed - c.out[j].speed);
      if (drop > 2) found.push(`${i}@${k * 45}:${fmt(drop, 1)}`);
    }
  });
  console.log(`rock hits at 12 m/s that take more than 2 m/s in one step (rock@heading:drop): ${found.length} of ${rocks.length * 8}\n  ${found.join(' ')}`);
  for (const f of found.slice(0, 12)) {
    const [i, k] = f.split(/[@:]/).map(Number);
    show(`rock ${i} from ${k}`, hit(hill, run, rocks[i], k * Math.PI / 180, 12, { dist: 6 }));
  }
  process.exit(0);
}

type Hit = NonNullable<ReturnType<typeof hit>>;
/** From the hit to riding again, and how it went. */
function story(name: string, c: Hit) {
  const h = c.hits[0];
  if (!h) return null;
  // The step the solver stopped the rider in is the one before the game reacts.
  const before = c.out[Math.max(0, h.at - 2)], after = c.out[h.at];
  const back = c.out.findIndex((s, i) => i > h.at && s.state === 'ride');
  const secs = back < 0 ? NaN : (back - h.at) * DT;
  const at = (n: number) => c.out[Math.min(c.out.length - 1, back + n)];
  const wall = Math.min(...c.out.slice(h.at + 5, back < 0 ? undefined : back).map((s) => s.p.clone().sub(h.point).dot(h.normal)));
  console.log(`${name}: ${fmt(before.speed)} -> ${fmt(after.speed)} m/s, on the board after ${fmt(secs)} s, then ${fmt(at(60).speed)} m/s at +1 s and ${fmt(at(120).speed)} at +2 s`);
  return { h, before, after, back, secs, at, wall };
}
function splatChecks(name: string, c: Hit | null, o: { maxSecs?: number; flat?: boolean } = {}) {
  const s = c && story(name, c);
  if (!c || !s) return check(false, `${name}: the hit counts`);
  const down = c.out.slice(s.h.at, s.back);
  check(s.after.speed < 0.2 && s.before.speed > 4, 'stops dead on the hit');
  check(s.secs < (o.maxSecs ?? 1.65), `back in control in under ${o.maxSecs ?? 1.65} s`);
  check(s.wall > 0.3, `never goes into the obstacle (closest ${fmt(s.wall)} m, capsule 0.35 m)`);
  // Up to the hit itself the solver places the rider against the surface; from there on it is the game.
  const snap = Math.max(...c.out.slice(s.h.at - 1, s.back + 60).map((x) => x.move));
  check(snap < 0.05, `no teleport (largest unexplained step ${fmt(snap, 3)} m)`);
  check(!down.some((x) => x.ball || x.clock > 0), 'no snowball or slide');
  check(c.bails === 0 && c.events.filter((e) => e.startsWith('thud')).length === 1, 'no snow crater on the hit, one thud when the back lands');
  const low = Math.min(...down.map((x) => x.low));
  check(low > -0.12, `head and board stay above the snow (lowest ${fmt(low)} m)`);
  check(c.hits.every((h, i) => !i || h.point.distanceTo(s.h.point) > 1.5), 'does not hit it again on the way out');
  if (!o.flat) check(s.at(120).speed > 2 && s.at(120).p.distanceTo(s.h.point) > 2, `rides away without help (${fmt(s.at(120).p.distanceTo(s.h.point))} m off after 2 s)`);
}

// Match every visible instance (including the far side of the valley) to
// exactly one upright collision trunk. Shadow-only copies are never solid.
for (const [scene, world, trail] of [[alpineScene, park, alpine], [runScene, hill, run]] as const) {
  const wood = find(world, c => c.parent()?.isFixed() === true && trail.solids.get(c.handle) === 'tree');
  const trees: { p: THREE.Vector3; radius: number; collider: RAPIER.Collider }[] = [];
  let matched = 0, drawn = 0, solid = 0, bridges = 0, group = 0;
  const v = new THREE.Vector3(), mat = new THREE.Matrix4();
  scene.traverse(forest => {
    if (!forest.children.some(c => c.userData.forest)) return;
    // The order of the scene's groups may differ from the order of registration.
    const meshes = forest.children.filter((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh && o.layers.isEnabled(0) && o.userData.forest);
    const count = meshes.reduce((n, mesh) => n + mesh.count, 0);
    const collider = wood.find(c => c.vertices().length === count * 48)!;
    const vertices = collider.vertices(), indices = collider.indices();
    solid += vertices.length / 48;
    group++;
    let local = 0;
    for (const mesh of meshes) {
      const trunk = mesh.userData.trunk as THREE.BufferGeometry;
      const pos = trunk.getAttribute('position');
      for (let i = 0; i < mesh.count; i++, local++) {
        mesh.getMatrixAt(i, mat);
        const p = new THREE.Vector3().setFromMatrixPosition(mat);
        const radius = 0.23 * Math.hypot(mat.elements[0], mat.elements[2]);
        trees.push({ p, radius, collider });
        drawn++;
        let same = true;
        for (let j = 0; j < 16; j++) {
          const at = local * 48 + j * 3;
          v.fromBufferAttribute(pos, j).applyMatrix4(mat);
          if (Math.hypot(v.x - vertices[at], v.y - vertices[at+1], v.z - vertices[at+2]) > 0.001 ||
              Math.abs(Math.hypot(v.x - p.x, v.z - p.z) - radius) > 0.001) same = false;
        }
        for (let j = 0; j < 48; j++) if (indices[local * 48 + j] !== local * 16 + trunk.index!.getX(j)) bridges++;
        if (same) matched++;
      }
    }
  });
  check(drawn > 5000 && matched === drawn && solid === drawn && group === wood.length && !bridges,
    `${matched}/${drawn} forest trunks match visible roots and width, no extra barriers`);
  for (const outer of [false, true]) {
    // Test isolated trunks over real snow. Include fast central hits and
    // a 20 cm clearance beyond the rider capsule, so shading or a broad crown cannot stop a ride.
    let tested = 0, stopped = 0, clear = 0;
    for (const tree of trees) {
      const { p, radius, collider } = tree;
      if (!(outer ? Math.abs(p.x) > 210 && Math.abs(p.x) < 650 : Math.abs(p.x) < 80) || p.z < 50 || p.z > 500) continue;
      if (trees.some(t => t !== tree && (t.p.x - p.x) ** 2 + (t.p.z - p.z) ** 2 < 25)) continue;
      const n = snowAt(world, p.x, p.y, p.z, collider);
      if (!n || n.n.y < 0.92 || Math.abs(n.y - p.y) > 0.55) continue;
      const speed = tested % 2 ? 22 : 12;
      const direct = hit(world, trail, collider, 0, speed, { aim: p, dist: 2.6, secs: 0.35 });
      const miss = hit(world, trail, collider, 0, speed, { aim: p, dist: 2.6, secs: 0.35, off: radius + 0.55 });
      const h = direct?.hits[0];
      if (h?.kind === 'tree' && direct!.out[h.at].speed < 0.2 && Math.hypot(h.point.x - p.x, h.point.z - p.z) < radius + 0.02) stopped++;
      if (miss && !miss.hits.length && miss.out.at(-1)!.p.z > p.z) clear++;
      if (++tested === 4) break;
    }
    check(tested === 4 && stopped === tested && clear === tested,
      `${outer ? 'Outer' : 'Side'} forest: ${stopped}/${tested} real stops, ${clear}/${tested} clean passes`);
  }
}

// ================================================================= 1. trees
console.log('\n# 1. Alpine Park glade trunks');
for (const speed of [6, 10, 16, 22]) splatChecks(`head on at ${speed}`, hit(park, alpine, trees[3], 0, speed));
splatChecks('0.3 m off centre at 14', hit(park, alpine, trees[3], 0, 14, { off: 0.3 }));
splatChecks('in the air at 12', hit(park, alpine, trees[3], 0, 12, { air: 1.6 }), { maxSecs: 2.1 });
splatChecks('riding switch at 12', hit(park, alpine, trees[3], 0, 12, { setup: (r) => { const f = r.spawn.bind(r); r.spawn = (p, y) => f(p, (y ?? 0) + Math.PI); } }));
splatChecks('goofy at 12', hit(park, alpine, trees[3], 0, 12, { setup: (r) => { r.stance = -1; } }));
splatChecks('holding JUMP at 12', hit(park, alpine, trees[3], 0, 12, { input: (_t, r) => ({ jump: r.state === 'bail' }) }), { maxSecs: 1.15 });
{
  let bad = 0, worst = 0, again = 0, stuck = 0;
  for (const t of trees) {
    const c = hit(park, alpine, t, 0, 12, { dist: 2.5, secs: 5, input: (_t, r) => ({ tuck: r.state === 'ride' ? 1 : 0 }) });
    const h = c?.hits[0];
    if (!c || !h) { bad++; continue; }
    const back = c.out.findIndex((s, i) => i > h.at && s.state === 'ride');
    worst = Math.max(worst, back < 0 ? 9 : (back - h.at) * DT);
    if (c.hits.some((x, i) => i && x.point.distanceTo(h.point) < 1.5)) again++;
    // Some trunks stand by a flat hollow, so what counts is getting clear of the trunk.
    if (c.out[c.out.length - 1].p.distanceTo(h.point) < 1.5) stuck++;
  }
  console.log(`all ${trees.length} trunks at 12: no reaction ${bad}, slowest recovery ${fmt(worst)} s, hit again ${again}, stuck ${stuck}`);
  // Control is back at once: hands off until the board is down, then the stick one way or the other.
  const turned = [-1, 1].map((steer) => {
    let up = -1;
    const c = hit(park, alpine, trees[3], 0, 12, { input: (t, r) => { if (up < 0 && t > 1 && r.state === 'ride') up = t; return { steer: up >= 0 ? steer : 0 }; } })!;
    const back = c.out.findIndex((s, i) => i > c.hits[0].at && s.state === 'ride');
    return c.out[back + 30].yaw - c.out[back].yaw;
  });
  check(turned[0] - turned[1] > 0.3, `the stick steers from the first moment (${fmt(turned[0])} and ${fmt(turned[1])} rad after 0.5 s)`);
  check(!bad && worst < 1.65 && !again && !stuck, 'every trunk stops the rider once and lets them ride away');
}

{
  // Crash on the snow first, then roll or slide into the trunk.
  for (const [name, recovery] of [['snowball', 'ball'], ['belly slide', 'belly']]) {
    let down = false, rolled = false;
    const c = hit(park, alpine, trees[8], -0.457, 11, { dist: 9, secs: 7, input: (t, r) => {
      if (!down && t > 0.1) { down = true; (r as unknown as { enterBail(i: number, k: string, how: string): void }).enterBail(4, 'roll', recovery); }
      rolled ||= r.snowballActive || (r as unknown as { wipeoutClock: number }).wipeoutClock > 0;
      return {};
    } })!;
    const crash = c.out.findIndex((s) => s.state === 'bail'), near = Math.min(...c.out.map((s) => Math.hypot(s.p.x - middle(trees[8]).x, s.p.z - middle(trees[8]).z)));
    const back = c.out.findIndex((s, i) => i > crash && s.state === 'ride');
    const snap = Math.max(...c.out.slice(crash + 2, back).map((s) => s.move));
    console.log(`${name} into a trunk: ${c.hits.length ? `splat at ${fmt(c.hits[0].impact)} m/s` : 'no hard hit'}, riding again ${fmt((back - crash) * DT)} s after the crash, closest ${fmt(near)} m from the middle of the trunk`);
    check(rolled && back > 0 && (back - crash) * DT < 4.5 && near > 0.5 && snap < 0.12, `${name}: stops at the trunk, never passes through, and gets up`);
  }
}

// ======================================================= 1b. small breakable trees
console.log('\n# 1b. The few small breakable glade trees');
{
  const wood = alpine.smallTrees;
  const mesh = (n: 'trunks' | 'crowns' | 'logs') => (wood as unknown as Record<string, THREE.InstancedMesh>)[n];
  const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), K = new THREE.Vector3();
  const part = (n: 'trunks' | 'crowns' | 'logs', i: number) => { mesh(n).getMatrixAt(i, M); M.decompose(P, Q, K); K.setFromMatrixScale(M); return { p: P.clone(), k: K.clone(), up: new THREE.Vector3(0, 1, 0).applyQuaternion(Q) }; };
  /** Is what is drawn what can be hit? Standing: full trunk where the collider is, collider on. Broken: a 0.1 m stump, collider off. */
  const agrees = (k: number) => {
    const t = wood.items[k], trunk = part('trunks', t.instance), tall = trunk.k.y * 3.2;
    if (t.broken) return !t.collider.isEnabled() && tall < 0.11;
    const at = alpine.frame.localToWorld(trunk.p.clone());
    return t.collider.isEnabled() && Math.abs(tall - 2.2) < 1e-3 && Math.abs(trunk.k.x * 0.44 - 0.24) < 1e-3 && at.distanceTo(new THREE.Vector3().copy(t.collider.translation() as THREE.Vector3)) < 1e-3;
  };
  const all = () => wood.items.every((_t, k) => agrees(k));
  check(small.length === 6 && small.length + trees.length === 36 && wood.items.length === 6, `only ${small.length} of 36 glade trees are breakable`);
  check(all(), 'every small tree starts standing, with its collider matching the drawn trunk');
  const reset = () => { wood.reset(); park.step(); };
  const flat = (v: THREE.Vector3) => Math.hypot(v.x, v.z);

  /** A hit that must snap the tree: prints it and checks what the rider keeps. */
  function snapped(name: string, k: number, speed: number, o: Parameters<typeof hit>[5] = {}) {
    reset();
    let near = Infinity, shaking = 0, badLook = 0;
    let t = 0;
    const c = hit(park, alpine, small[k], FALL, speed, { dist: 3, secs: 5, ...o, each: (r) => {
      wood.update(DT);
      t += DT;
      if (r.shaking) shaking += DT;
      const w = wood.items[k];
      if (!agrees(k)) badLook++;
      // Once the rider is past the break, the falling top must be out of the way.
      if (w.broken && w.age > 0.3 && w.age < 2.4) {
        const local = alpine.frame.worldToLocal(r.physicsPosition.clone()), up = new THREE.Vector3(0, 1, 0).applyAxisAngle(w.axis, w.angle);
        const along = THREE.MathUtils.clamp(local.clone().sub(w.foot).dot(up), 0, 2.1);
        near = Math.min(near, local.distanceTo(w.foot.clone().addScaledVector(up, along)));
      }
    } })!;
    const s = c.snaps[0];
    if (!s) { console.log(`${name}: no snap (hits ${c.hits.map((h) => fmt(h.impact)).join(' ')})`); check(false, `${name}: snaps`); return null; }
    const a = c.out[s.at], after = c.out.slice(s.at, s.at + 90);
    const jump = Math.max(...after.map((x, i) => (i ? x.speed - after[i - 1].speed : 0)));
    const gain = Math.max(...after.map((x) => x.speed));
    const move = Math.max(...after.map((x) => x.move));
    const clear = c.out[Math.min(c.out.length - 1, s.at + 60)];
    console.log(`${name}: ${fmt(s.before)} -> ${fmt(a.speed)} m/s, controls never locked, head shake over after ${fmt(shaking)} s, ${fmt(clear.speed)} m/s at +1 s, top passes ${fmt(near)} m from the rider`);
    return { c, s, a, jump, gain, move, near, shaking, badLook };
  }
  type Result = NonNullable<ReturnType<typeof snapped>>;
  const good = (x: Result) => x.a.speed < x.s.before * 0.55 && x.gain < x.s.before && x.jump < 0.35 && x.move < 0.05 && x.badLook === 0
    && x.shaking > 0.9 && x.shaking < 1.2 && x.near > 0.9 && x.c.snaps.length === 1 && x.c.bails === 0
    && !x.c.out.slice(x.s.at, x.s.at + 60).some((q) => q.state === 'bail');
  const why = (x: Result) => `keeps ${fmt(x.a.speed / x.s.before * 100, 0)}%, biggest one-step gain ${fmt(x.jump)} m/s, unexplained step ${fmt(x.move, 3)} m`;

  // Every designated tree, just above and just below the limit.
  for (let k = 0; k < small.length; k++) {
    const x = snapped(`tree ${k + 1} at 22`, k, 22);
    if (x) check(good(x), `snaps once, over half the speed gone, stays on the board, mesh and collider agree (${why(x)})`);
    reset();
    const slow = hit(park, alpine, small[k], FALL, 18, { dist: 3, secs: 5 })!, h = slow.hits[0];
    const back = h ? slow.out.findIndex((q, i) => i > h.at && q.state === 'ride') : -1;
    console.log(`tree ${k + 1} at 18: ${fmt(slow.out[(h?.at ?? 2) - 2].speed)} -> ${fmt(slow.out[h?.at ?? 0].speed)} m/s, splat, on the board after ${fmt((back - (h?.at ?? 0)) * DT)} s`);
    check(!slow.snaps.length && !!h && slow.out[h.at].speed < 0.2 && back > 0 && (back - h.at) * DT < 1.65 && agrees(k) && !wood.items[k].broken, 'under the limit it is an ordinary solid trunk');
  }
  // Where exactly it gives.
  {
    const gives: string[] = [];
    let wrong = 0;
    for (let v = 19; v <= 21.01; v += 0.25) {
      reset();
      const c = hit(park, alpine, small[0], FALL, v, { dist: 1.2, secs: 0.6 })!;
      const into = c.snaps[0]?.impact ?? c.hits[0]?.impact ?? NaN;
      // The solver's own reading can differ by one step of gravity and drag.
      if ((Math.abs(into - 20) > 0.05 && into > 20 !== c.snaps.length > 0) || !(c.snaps.length + c.hits.length)) wrong++;
      gives.push(`${fmt(into)}${c.snaps.length ? ' snaps' : ' splat'}`);
    }
    console.log(`speed into the trunk: ${gives.join(', ')}`);
    check(wrong === 0, 'the limit is 20 m/s into the trunk, with no gap between splat and snap');
  }
  // Across the trunk: square ones snap, off-centre ones splat or bump, none slip through.
  {
    const line: string[] = [];
    let bad = 0;
    for (let off = -0.7; off < 0.701; off += 0.05) {
      reset();
      const c = hit(park, alpine, small[1], FALL, 24, { dist: 2, secs: 1.2, off })!;
      const what = c.snaps.length ? 'snap' : c.hits.length ? 'splat' : c.out.some((q, i) => i > 0 && c.out[i - 1].speed - q.speed > 1) ? 'bump' : 'clear';
      line.push(`${fmt(off)}:${what}`);
      if (Math.abs(off) < 0.2 && what !== 'snap') bad++;
      if (Math.abs(off) > 0.4 && what === 'snap') bad++;
      if (Math.abs(off) < 0.4 && what === 'clear') bad++;
      if (c.snaps.length > 1 || (c.snaps.length && c.hits.length && c.hits[0].at - c.snaps[0].at < 10)) bad++;
    }
    console.log(`metres off centre at 24: ${line.join(' ')}`);
    check(bad === 0, 'only a square hit snaps it; a glancing one keeps the solid tree');
  }
  // Fast into the big ones: always solid.
  {
    let broke = 0, solid = 0;
    for (const t of trees) {
      const c = hit(park, alpine, t, FALL, 26, { dist: 2, secs: 0.4 })!;
      if (c.snaps.length) broke++;
      if (c.hits.length && c.out[c.hits[0].at].speed < 0.2) solid++;
    }
    console.log(`large trees at 26 m/s: ${solid} of ${trees.length} stop the rider dead, ${broke} break`);
    check(!broke && solid === trees.length, 'large trees never break');
  }
  // Stances, steering out, in the air, holding JUMP.
  const ways: [string, Parameters<typeof hit>[5]][] = [
    ['riding switch at 23', { setup: (r) => { const f = r.spawn.bind(r); r.spawn = (p, y) => f(p, (y ?? 0) + Math.PI); } }],
    ['goofy at 23', { setup: (r) => { r.stance = -1; } }],
    ['goofy switch at 23', { setup: (r) => { r.stance = -1; const f = r.spawn.bind(r); r.spawn = (p, y) => f(p, (y ?? 0) + Math.PI); } }],
    ['in the air at 23', { air: 1.1 }],
    ['tucked at 23', { input: () => ({ tuck: 1 }) }],
  ];
  for (const [name, o] of ways) {
    const x = snapped(name, 1, 23, o);
    if (x) check(good(x), `same result (${why(x)})`);
  }
  {
    const turned = [-1, 1].map((steer) => {
      let hitAt = -1;
      reset();
      const c = hit(park, alpine, small[1], FALL, 22, { dist: 3, secs: 2, input: (_t, r) => { if (r.shaking) hitAt = 1; return { steer: hitAt > 0 ? steer : 0 }; } })!;
      return c.out[c.snaps[0].at + 30].yaw - c.out[c.snaps[0].at].yaw;
    });
    let popped = false, held = 0;
    reset();
    hit(park, alpine, small[1], FALL, 22, { dist: 3, secs: 2, input: (_t, r) => { if (r.shaking) held++; return { jump: held > 0 && held < 12 }; }, each: (r) => { if (held >= 12 && held < 25 && r.state === 'air') popped = true; } });
    check(turned[0] - turned[1] > 0.3 && popped, `the stick steers (${fmt(turned[0])} and ${fmt(turned[1])} rad after 0.5 s) and JUMP pops during the head shake`);
  }
  // Nothing left to hit: ride the same line again, then restart and hit it again.
  {
    const x = snapped('first run at 22', 1, 22)!;
    let far = 0;
    const again = hit(park, alpine, small[1], FALL, 22, { dist: 3, secs: 0.6, aim: middle(small[1]), each: () => { wood.update(DT); far++; } })!;
    const slowest = Math.min(...again.out.map((q) => q.speed));
    console.log(`second pass over the stump: slowest ${fmt(slowest)} m/s, hits ${again.hits.length + again.snaps.length}`);
    check(!again.hits.length && !again.snaps.length && slowest > 21 && agrees(1), 'the broken tree has no collider left behind');
    const t = wood.items[1];
    check(part('crowns', t.instance).k.y === 0 && part('logs', 1).k.y === 0, 'the fallen top is gone from the snow, only the stump is left');
    reset();
    check(all() && !mesh('logs').visible, 'a restart stands every tree up again');
    const y = snapped('after a restart at 22', 1, 22)!;
    check(Math.abs(y.a.speed - x.a.speed) < 1e-3 && Math.abs(y.s.impact - x.s.impact) < 1e-3, 'and it breaks exactly the same way');
    // Restart while the top is still falling, and two trees down at once.
    reset();
    hit(park, alpine, small[1], FALL, 22, { dist: 3, secs: 0.4, each: () => wood.update(DT) });
    hit(park, alpine, small[4], FALL, 22, { dist: 3, secs: 0.4, each: () => wood.update(DT) });
    check(wood.items.filter((q) => q.broken).length === 2 && all(), 'two broken at once, both agree with their colliders');
    reset();
    for (let i = 0; i < 30; i++) wood.update(DT);
    check(all() && wood.items.every((q) => !q.broken && Math.abs(part('crowns', q.instance).up.y - 1) < 1e-6), 'a restart in mid-fall leaves nothing lying or half broken');
  }
  // Real approaches: tucked from 40 m up the hill at 15 or 19 m/s, steering for the tree, terrain and jumps included.
  {
    const got: string[] = [], inv = alpine.frame.matrixWorld.clone().invert(), here = new THREE.Vector3(), go = new THREE.Vector3();
    let reached = 0, both = 0;
    for (let k = 0; k < small.length; k++) {
      const base = wood.items[k].base;
      let snap = 0, splat = 0;
      const speeds: number[] = [];
      for (const dx of [-9, -6, -3, 0, 3, 6, 9]) for (const v0 of [15, 19]) {
        reset();
        const from = alpine.slopeToWorld(base.x + dx, 1, base.z - 40), aim = alpine.slopeToWorld(base.x, 1, base.z).sub(from).normalize().multiplyScalar(v0);
        const r = new Rider(new THREE.Scene(), park, RAPIER);
        Object.assign(r, { rails: alpine.rails, pipes: alpine.pipes, kickers: alpine.kickers, solids: alpine.solids, smallTrees: wood });
        let ended = false;
        r.onSolidHit = () => { ended = true; if (r.physicsPosition.distanceTo(wood.items[k].center) < 2.5) splat++; };
        r.onTreeSnap = (impact) => { ended = true; if (wood.items[k].broken) { snap++; speeds.push(impact); } };
        r.spawn(from, Math.atan2(-dx, 40));
        r.rigidBody!.setLinvel({ x: aim.x, y: aim.y, z: aim.z }, true);
        for (let i = 0; i < 240 && !ended; i++) {
          here.copy(r.physicsPosition).applyMatrix4(inv);
          go.copy(r.velocity).transformDirection(inv);
          if (here.z > base.z + 2) break;
          const steer = THREE.MathUtils.clamp((Math.atan2(go.x, go.z) - Math.atan2(base.x - here.x, base.z - here.z)) * 4, -0.4, 0.4);
          r.prePhysics({ ...zero, steer, tuck: 1 }, DT);
          park.step();
          r.postPhysics();
          r.update(DT, 1);
        }
        r.despawn();
      }
      if (snap) reached++;
      if (splat) both++;
      got.push(`tree ${k + 1}: ${snap} snaps (${speeds.length ? `${fmt(Math.min(...speeds), 1)} to ${fmt(Math.max(...speeds), 1)}` : '-'}), ${splat} splats`);
    }
    console.log(`14 tucked runs at each from 40 m uphill: ${got.join('; ')}`);
    check(reached === small.length && both === small.length, 'every small tree can be snapped by a real run, and a slower one still splats on it');
  }
  // Long rides after the hit: nobody ends up stuck.
  {
    let stuck = 0, fastest = 0;
    for (let k = 0; k < small.length; k++) for (const speed of [20.5, 24, 28]) for (const off of [-0.2, 0, 0.2]) {
      reset();
      const c = hit(park, alpine, small[k], FALL, speed, { dist: 2, secs: 4, off })!, s = c.snaps[0];
      if (!s) continue;
      const end = c.out[c.out.length - 1];
      if (end.p.distanceTo(c.out[s.at].p) < 5) stuck++;
      fastest = Math.max(fastest, ...c.out.slice(s.at, s.at + 30).map((q) => flat(q.v) / s.before));
    }
    console.log(`54 more hits (20.5 to 28 m/s, 0.2 m either side): stuck ${stuck}, most speed kept in the first half second ${fmt(fastest * 100, 0)}%`);
    check(!stuck && fastest < 0.65, 'everyone rides away, no speed gained');
  }
  reset();
}

// ================================================================= 2. walls
console.log('\n# 2. Lodge walls and lift towers on Mountain Run');
for (const speed of [8, 14, 22]) splatChecks(`lodge wall at ${speed}`, hit(hill, run, walls[0], 0.12 + Math.PI, speed, { dist: 13 }), { flat: true });
splatChecks('lodge wall at 45° and 14', hit(hill, run, walls[0], 0.12 + Math.PI * 0.75, 14, { dist: 15 }), { flat: true });
splatChecks('lift tower at 12', hit(hill, run, towers[5], 0, 12));

// ============================================================ 3. soft and glancing
console.log('\n# 3. Soft and glancing hits keep the old bump');
{
  const soft = hit(park, alpine, trees[3], 0, 1.5, { dist: 0.9, secs: 2 })!;
  check(!soft.hits.length && soft.out.every((s) => s.state === 'ride'), 'nudging a trunk at walking pace is only a bump');
  const graze = hit(hill, run, walls[0], 0.12 + Math.PI * 0.6, 12, { dist: 10, secs: 2, aim: middle(walls[0]).add(new THREE.Vector3(Math.sin(0.12), 0, Math.cos(0.12)).multiplyScalar(7.15)) })!;
  const slow = Math.min(...graze.out.slice(0, 120).map((s) => s.speed));
  check(!graze.hits.length, `scraping along the lodge at a shallow angle rides on (slowest ${fmt(slow)} m/s)`);
  const miss = hit(park, alpine, trees[3], 0, 14, { off: 0.8, secs: 0.5 })!;
  check(!miss.hits.length && miss.out.every((s) => s.state !== 'bail'), 'passing a trunk by a hand\'s width is no hit');
}

// ================================================================= 4. rocks
console.log('\n# 4. Solid rocks on Mountain Run (every rock, eight directions, 12 m/s)');
{
  let n = 0, balls = 0, dry = 0, wrong = 0, snaps = 0, lost = 0, slowest = 0, gain = 0, never = 0, stood = 0, fall = 0;
  const before: number[] = [], after: number[] = [];
  rocks.forEach((rock) => {
    for (let k = 0; k < 8; k++) {
      const c = hit(hill, run, rock, k * Math.PI / 4, 12, { dist: 6, secs: 7 });
      const h = c?.hits[0];
      // Stopped by the rock in one step, and still standing on the board? (A knock under
      // the limit that hops the rider up and over keeps most of its speed: not a stop.)
      const flat = (s: Sample) => Math.hypot(s.v.x, s.v.z);
      if (c?.out.some((s, j) => j > 0 && s.t < 1.2 && s.state !== 'bail' && c.out[j - 1].state !== 'bail' && c.out[j + 1]?.state !== 'bail' && flat(c.out[j - 1]) - flat(s) > 4 && c.out[j - 1].speed - s.speed > 4)) stood++;
      if (!c || !h || h.at > 120) continue; // later ones are a second rock down the hill
      n++;
      before.push(c.out[h.at - 2]?.speed ?? 0);
      after.push(c.out[h.at].speed);
      // The step that ends the hit: what the solver left is what the rider keeps.
      const pre = c.out[h.at - 1], post = c.out[h.at];
      lost = Math.max(lost, Math.abs(post.speed - pre.speed));
      gain = Math.max(gain, post.speed - pre.speed);
      fall = Math.max(fall, Math.abs(h.v.length() - pre.speed));
      const rest = c.out.slice(h.at);
      if (rest.some((s) => s.ball)) balls++; else dry++;
      if (rest.some((s) => s.ball && !s.snow)) wrong++;
      const back = rest.findIndex((s) => s.state === 'ride' || s.state === 'air');
      if (Math.max(...rest.slice(0, back < 0 ? undefined : back + 30).map((s) => s.move)) > 0.2) snaps++;
      if (back < 0) never++; else slowest = Math.max(slowest, back * DT);
    }
  });
  console.log(`${n} hard hits: ${balls} rolled into the snowball, ${dry} got up without one; slowest back on the board ${fmt(slowest)} s; the fall changes the speed the rock left by ${fmt(fall)} m/s; the next step, still scraping the rock, by at most ${fmt(lost)}`);
  const mid = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1] ?? 0;
  console.log(`middle hit: ${fmt(mid(before))} -> ${fmt(mid(after))} m/s`);
  check(n > 40, 'plenty of rock hits to judge');
  check(stood === 0, `nobody stays standing after a rock takes over 4 m/s (${stood})`);
  // Dropping onto the top of a flat-topped rock is a landing.
  let tops = 0, knocked = 0;
  for (const rock of rocks) {
    const m = middle(rock), top = snowAt(hill, m.x, m.y, m.z);
    if (!top || top.n.y < 0.85 || !rock.containsPoint({ x: m.x, y: top.y - 0.05, z: m.z })) continue;
    tops++;
    if (hit(hill, run, rock, 0, 0.5, { dist: 0, air: top.y - (snowAt(hill, m.x, m.y, m.z, rock)?.y ?? top.y) + 1, secs: 0.8 })?.hits.length) knocked++;
  }
  check(tops > 5 && knocked === 0, `dropping onto the top of a rock is a landing, not a hit (${knocked} of ${tops})`);
  check(wrong === 0, 'the snowball only ever turns on snow, never on rock or in the air');
  check(balls > n * 0.6, 'most falls off a rock end in the snowball');
  check(fall < 0.01 && gain < 0.6 && lost < 1.5, 'the fall keeps the speed the rock left and adds none');
  check(snaps === 0, 'no teleports');
  check(never === 0 && slowest < 5, 'always gets up again');
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll impact checks passed');
process.exit(failures ? 1 : 0);
