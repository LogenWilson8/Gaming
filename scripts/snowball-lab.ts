/**
 * SEND IT snowball lab: crashes the real Rider into the rolling snowball on
 * flat snow, slopes, real kickers and ledges in Node with Rapier (no browser),
 * and prints the speed in m/s at every stage of the wipeout.
 *
 *   npm run snowball:lab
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
(globalThis as Record<string, unknown>).matchMedia = () => ({ matches: false });
Math.random = () => 0.3;

const { Rider } = await import('../src/rider/rider');
const { WIPEOUT: W } = await import('../src/rider/wipeout');
const { TestSlope } = await import('../src/world/testSlope');
const { AlpinePark } = await import('../src/world/alpinePark');
const { Snowball } = await import('../src/fx/snowball');
type RiderT = InstanceType<typeof Rider>;
type RideInput = { steer: number; tuck: number; brake: number; jump: boolean; grab: boolean };

await RAPIER.init();
const DT = 1 / 60, G = 9.81;
const zero: RideInput = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false };
const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : '-');
const deg = (r: number) => (r * 180) / Math.PI;
let failures = 0;
function check(ok: boolean, what: string) {
  if (process.env.LAB_REPORT) return;
  if (!ok) failures++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${what}`);
}

type Height = (x: number, z: number) => number;
const plane = (d: number): Height => (_x, z) => -z * Math.tan((d * Math.PI) / 180);

function newWorld() {
  const world = new RAPIER.World({ x: 0, y: -G, z: 0 });
  world.timestep = DT;
  return world;
}
/** Snow with the run's own cell size and mesh flags. */
function snow(world: RAPIER.World, h: Height, z0 = -40, z1 = 200, w = 120, cell = 1.9) {
  const nx = Math.round(w / cell), nz = Math.round((z1 - z0) / cell);
  const v: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = -w / 2 + (i * w) / nx, z = z0 + (j * (z1 - z0)) / nz;
    v.push(x, h(x, z), z);
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  world.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(v), new Uint32Array(idx), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(0.05));
}
const block = (world: RAPIER.World, x: number, y: number, z: number, hx: number, hy: number, hz: number) =>
  world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(0.05));

interface Sample {
  t: number; p: THREE.Vector3; v: THREE.Vector3; speed: number; state: string; grounded: boolean; metal: boolean;
  clock: number; yaw: number; spin: number; flip: number; dv: number; move: number; shell: boolean; seen: boolean;
}

/** Ride straight at `heading`, crash after 0.25 s, then hand over the input. */
function crash(world: RAPIER.World, at: THREE.Vector3, vel: THREE.Vector3, o: {
  secs?: number; backwards?: boolean; setup?: (r: RiderT) => void; input?: (t: number, r: RiderT, clock: number) => Partial<RideInput>; stop?: (s: Sample) => boolean;
} = {}) {
  const r = new Rider(new THREE.Scene(), world, RAPIER);
  o.setup?.(r);
  const heading = Math.atan2(vel.x, vel.z) + (o.backwards ? Math.PI : 0);
  r.spawn(at, heading);
  const tick = (inp: Partial<RideInput>) => {
    r.prePhysics({ ...zero, ...inp }, DT);
    world.step();
    r.postPhysics();
    r.update(DT, 1);
  };
  for (let i = 0; i < 20; i++) {
    r.prePhysics(zero, DT);
    r.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true);
    world.step();
    r.postPhysics();
  }
  r.rigidBody!.setLinvel({ x: vel.x, y: vel.y, z: vel.z }, true);
  for (let i = 0; i < 15; i++) tick({});
  const entry = r.velocity.clone();
  let events = '';
  r.onBreach = (slap: boolean, lip?: boolean) => { events += slap ? 'S' : lip ? 'L' : 'B'; };
  const shell = new Snowball();
  const inner = r as unknown as { enterBail(impact: number, kind: string): void; wipeoutClock: number; onMetal: boolean; spinAccum: number; flipAccum: number };
  inner.enterBail(4, 'roll');
  const out: Sample[] = [];
  const at0 = r.physicsPosition.clone();
  let prevP = at0.clone(), prevV = r.velocity.clone();
  for (let t = 0; t < (o.secs ?? 6); t += DT) {
    tick(o.input?.(t, r, inner.wipeoutClock) ?? {});
    const p = r.physicsPosition.clone();
    const lv = r.rigidBody!.linvel();
    const clock = inner.wipeoutClock;
    // Before the solver reports it, a kinematic body's speed is its motion.
    const v = r.rigidBody!.isKinematic() ? p.clone().sub(prevP).divideScalar(DT) : new THREE.Vector3(lv.x, lv.y, lv.z);
    shell.update(r.snowballActive ? r.wipeoutTime : 0, r.snowballAngle, r.contact, r.groundNormal, r.across, r.velocity);
    // Movement neither the old nor the new velocity explains = a snap.
    const d = p.clone().sub(prevP);
    const move = Math.min(d.clone().addScaledVector(prevV, -DT).length(), d.clone().addScaledVector(v, -DT).length());
    const s: Sample = {
      t, p, v, speed: v.length(), state: r.state, grounded: r.grounded, metal: r.grounded && inner.onMetal, clock, yaw: r.yaw,
      spin: inner.spinAccum, flip: inner.flipAccum, dv: v.length() - prevV.length(), move, shell: shell.visible, seen: r.model.root.parent!.visible,
    };
    out.push(s);
    prevP = p;
    prevV = v;
    if (o.stop?.(s)) break;
  }
  return { r, out, entry, start: at0, events };
}

/** Steady rolling speeds: at first snow contact, full cover, breakout and back on the board. */
function stages(c: ReturnType<typeof crash>) {
  const roll = c.out.filter((s) => s.clock > 0);
  const first = roll[1], cover = roll.find((s) => s.clock >= W.cover), breach = roll.find((s) => s.clock >= W.breach);
  const exitI = c.out.findIndex((s) => s.state === 'ride' || s.state === 'air');
  const exit = c.out[exitI];
  return { entry: c.entry.length(), first: first?.speed ?? NaN, cover: cover?.speed ?? NaN, breach: breach?.speed ?? NaN, exit: exit?.speed ?? NaN, exitS: exit, exitI, secs: exitI >= 0 ? (exitI + 1) * DT : NaN, roll };
}
const row = (name: string, s: ReturnType<typeof stages>, more = '') =>
  console.log(`${name}: entry ${fmt(s.entry)} | rolling ${fmt(s.first)} -> ${fmt(s.cover)} -> ${fmt(s.breach)} | exit ${fmt(s.exit)} m/s, ${fmt(s.secs)} s${more}`);

function onPlane(d: number, v0: number, o: Parameters<typeof crash>[3] = {}, heading = 0) {
  const world = newWorld();
  const h = plane(d);
  snow(world, h, -40, 300);
  const n = new THREE.Vector3(0, 1, Math.tan((d * Math.PI) / 180)).normalize();
  const v = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  v.addScaledVector(n, -v.dot(n)).normalize().multiplyScalar(v0);
  const c = crash(world, new THREE.Vector3(0, h(0, 0) + 0.9, 0), v, o);
  world.free();
  return c;
}

// =============================================================== 1. straight
console.log('\n# 1. Straight rolls: speed at each stage (m/s)');
for (const d of [0, 6, 12, 20, 30]) for (const v0 of d ? [6, 14] : [4, 8, 14, 20]) {
  const c = onPlane(d, v0);
  const s = stages(c);
  // The same slope on the board, for comparison.
  const world = newWorld();
  snow(world, plane(d), -40, 300);
  const r = new Rider(new THREE.Scene(), world, RAPIER);
  r.spawn(new THREE.Vector3(0, 0.9, 0), 0);
  for (let i = 0; i < 20; i++) { r.prePhysics(zero, DT); r.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true); world.step(); r.postPhysics(); }
  const a = (d * Math.PI) / 180;
  r.rigidBody!.setLinvel({ x: 0, y: -Math.sin(a) * v0, z: Math.cos(a) * v0 }, true);
  for (let i = 0; i < 15 + Math.round(s.secs * 60); i++) { r.prePhysics(zero, DT); world.step(); r.postPhysics(); }
  const riding = new THREE.Vector3().copy(r.rigidBody!.linvel() as THREE.Vector3).length();
  world.free();
  row(`${d}° at ${v0}`, s, `, on the board instead ${fmt(riding)}`);
  // Gravity along the slope is the most any step may add.
  const gain = Math.max(...s.roll.slice(2).map((x) => x.dv));
  check(s.exitS?.state === 'ride' && s.secs < 2.7, 'back on the board in under 2.7 s');
  check(gain <= G * Math.sin(a) * DT + 1e-3, `no step gains more than gravity gives (${fmt(gain, 4)} of ${fmt(G * Math.sin(a) * DT, 4)} m/s)`);
  check(s.exit <= Math.max(riding, s.entry) + 0.05, 'never quicker than riding the same slope');
  check(d === 0 ? s.exit > s.first * 0.8 : d < 12 ? s.exit > s.first * 0.85 : s.exit > s.first, d < 12 ? 'keeps its momentum' : 'gathers speed downhill');
  const spin = c.out.slice(s.exitI, s.exitI + 60);
  check(spin.every((x) => x.state === 'ride') && Math.max(...spin.map((x) => Math.abs(x.dv))) < 0.35, 'rides away with no jolt or second crash');
}

{
  // The last roll out of the shell: forward only, eases to a stop, board and body above the snow.
  const box = new THREE.Box3(), up = new THREE.Vector3();
  for (const backwards of [false, true]) {
    let low = Infinity, fastest = 0, was: number | null = null, turned = 0, back = 0;
    onPlane(0, 13, { backwards, secs: 2.6, input: (_t, r) => {
      if (r.wipeoutTime > W.burst + 0.08 && r.wipeoutTime < W.finish) {
        r.object.updateMatrixWorld(true);
        low = Math.min(low, box.setFromObject(r.model.board).min.y);
        up.set(0, 1, 0).applyQuaternion(r.model.root.parent!.quaternion);
        const lean = Math.atan2(up.z, up.y);
        if (was !== null) {
          const d = Math.atan2(Math.sin(lean - was), Math.cos(lean - was));
          fastest = Math.max(fastest, Math.abs(d) / DT);
          turned += d;
          back = Math.min(back, d);
        }
        was = lean;
      }
      return {};
    } });
    console.log(`tumble out${backwards ? ', switch' : ''}: turns ${fmt(deg(turned), 0)}° onto the board, fastest ${fmt(fastest, 1)} rad/s, lowest point of the board ${fmt(low * 100, 1)} cm`);
    check(turned > 1 && back > -0.03 && fastest < 16 && low > -0.06, 'one smooth forward tumble that stays above the snow');
  }
}

// =============================================================== 2. steering
console.log('\n# 2. Steering while rolling (left stick)');
for (const d of [0, 12]) for (const v0 of [6, 14]) {
  const straight = stages(onPlane(d, v0));
  const line = [1, 0.5, 0, -0.5, -1].map((steer) => {
    const c = onPlane(d, v0, { input: (_t, _r, clock) => (clock ? { steer } : {}) });
    const s = stages(c);
    const at = c.out[s.exitI];
    let rate = 0, jerk = 0, was = 0;
    for (let i = 2; i < s.roll.length; i++) {
      const a = s.roll[i - 1].v, b = s.roll[i].v;
      const w = (Math.atan2(b.x, b.z) - Math.atan2(a.x, a.z)) / DT;
      rate = Math.max(rate, Math.abs(w));
      jerk = Math.max(jerk, Math.abs(w - was));
      was = w;
    }
    const turn = deg(Math.atan2(at.v.x, at.v.z));
    console.log(`${d}° at ${v0}, stick ${steer}: entry ${fmt(s.entry)} | rolling ${fmt(s.cover)} -> ${fmt(s.breach)} | exit ${fmt(s.exit)} m/s, sideways ${fmt(at.p.x)} m, heading ${fmt(turn, 1)}°, fastest turn ${fmt(deg(rate), 0)}°/s`);
    return { steer, x: at.p.x, turn, rate, jerk, s, c };
  });
  const [r1, r5, mid, l5, l1] = line;
  check(r1.x < r5.x && r5.x < mid.x && mid.x < l5.x && l5.x < l1.x, 'stick right goes right, left goes left, half stick turns less');
  check(Math.abs(r1.x + l1.x) < 0.15 && Math.abs(mid.x) < 0.05, 'left and right match, centred goes straight');
  check(Math.abs(r1.turn) > 12 && r1.rate < 0.75 && r1.jerk < 0.06, `a real turn that builds smoothly (largest step ${fmt(r1.jerk, 3)} rad/s)`);
  // Across the hill there is less drop to gain from; on the flat a turn is free.
  check(r1.s.exit > straight.exit * (d ? 0.92 : 0.99) && r1.s.exit < straight.exit + 0.05, 'turning costs almost no speed and never adds any');
  const board = r1.c.out[r1.s.exitI];
  check(Math.abs(Math.atan2(Math.sin(board.yaw - Math.atan2(board.v.x, board.v.z)), Math.cos(board.yaw - Math.atan2(board.v.x, board.v.z)))) < 0.05, 'stands up pointing along the new line');
}
{
  const c = onPlane(12, 14, { backwards: true, input: (_t, _r, clock) => (clock ? { steer: 1 } : {}) });
  const s = stages(c), e = s.exitS;
  row('switch, stick 1', s);
  check(Math.cos(e.yaw - Math.atan2(e.v.x, e.v.z)) < -0.99, 'a switch rider steers the ball and still stands up switch');
}

// =============================================================== 3. real kickers
console.log('\n# 3. Crash on the way to a real kicker (Mountain Run and Alpine Park)');
const parks = [['Mountain', TestSlope], ['Alpine', AlpinePark]] as const;
for (const [name, Park] of parks) {
  const world = newWorld();
  const slope = new Park(new THREE.Scene(), world, RAPIER);
  for (let k = 0; k < slope.kickers.length; k++) for (const [v0, label, input, backwards] of [
    [15, 'hands off', undefined, false],
    [15, 'switch', undefined, true],
    [15, 'stick held right', (_t: number, _r: RiderT, clock: number) => (clock > 1.2 ? { steer: 0.3 } : {}), false],
    [15, 'JUMP held', (t: number) => ({ jump: t < 1.6 }), false],
    [15, 'half-grown shell', undefined, false],
    [4, 'slow', undefined, false],
  ] as const) {
    if (label !== 'hands off' && label !== 'half-grown shell' && label !== 'slow' && k) continue;
    const kick = slope.kickers[k];
    const line = kick.lip.clone().sub(kick.start).setY(0).normalize();
    // Start so that a formed ball reaches the lip.
    const back = v0 < 8 ? 6 : label === 'JUMP held' ? 14 : label === 'half-grown shell' ? 11 : 19;
    const at = kick.lip.clone().addScaledVector(line, -back);
    world.step();
    const ray = world.castRay(new RAPIER.Ray({ x: at.x, y: at.y + 30, z: at.z }, { x: 0, y: -1, z: 0 }), 80, true);
    at.y += 30 - (ray?.timeOfImpact ?? 30) + 0.95;
    const down = slope.downhill;
    const v = line.clone().setY((down.y / Math.hypot(down.x, down.z)) * line.dot(down.clone().setY(0).normalize())).normalize().multiplyScalar(v0);
    let now = 0;
    const pops: number[] = [];
    const c = crash(world, at, v, { secs: 7, backwards, input: (t, r, clock) => { now = t; return input?.(t, r, clock) ?? {}; }, setup: (r) => {
      r.rails = slope.rails; r.pipes = slope.pipes; r.kickers = slope.kickers; r.closeCallProps = 'closeCallProps' in slope ? slope.closeCallProps : [];
      r.onPop = () => { pops.push(now); };
    } });
    const s = stages(c);
    const lip = c.out.findIndex((x) => x.p.clone().sub(kick.lip).dot(line) > 0.05);
        const air = c.out.findIndex((x, i) => i >= lip - 6 && i <= lip + 6 && x.state === 'air');
    const L = c.out[air < 0 ? lip : air], before = c.out[(air < 0 ? lip : air) - 1];
    const land = air < 0 ? -1 : c.out.findIndex((x, i) => i > air && x.state !== 'air');
    const flight = air < 0 ? [] : c.out.slice(air, land < 0 ? undefined : land);
    const last = c.out.at(-1)!;
    console.log(`${name} kicker ${k + 1}, ${label}: entry ${fmt(s.entry)} | rolling ${fmt(s.cover)} | lip ${fmt(before?.speed)} -> ${fmt(L?.speed)} m/s at ${fmt(before?.clock)} s, ${L?.state} (${fmt(flight.length * DT)} s in the air)${land > 0 ? `, lands ${c.out[land].state} at ${fmt(c.out[land].speed)} m/s` : ''}, events ${c.events}, ends ${last.state} ${fmt(last.speed)} m/s`);
    if (label === 'slow') {
      check(!c.events.includes('L') && last.state === 'ride', 'too slow for a burst: tips over the lip and still recovers');
    } else if (air < 0) check(false, 'launches off the lip with control');
    else {
      check(before.clock > W.lipFrom && c.events.includes('L') && !c.events.slice(c.events.indexOf('L') + 1).includes('B'), 'one powder burst at the lip, straight into the air with control');
      check(Math.abs(c.out[air].speed - c.out[air - 1].speed) < 0.35, `carries its momentum off the lip (${fmt(c.out[air].speed - c.out[air - 1].speed)} m/s)`);
      check(flight.every((x) => Math.abs(x.spin) < 0.05 && Math.abs(x.flip) < 0.05) && !pops.some((t) => t < c.out[land]?.t - DT / 2), 'no automatic trick and no second jump');
      check(flight.every((x) => !x.shell && x.seen), 'no snowball in the air, rider in view');
      check(c.out[land]?.state === 'ride' && c.out.slice(land, land + 90).every((x) => x.state !== 'bail'), 'lands it and rides on');
      const e = c.out[air];
      check((Math.cos(e.yaw - Math.atan2(e.v.x, e.v.z)) < 0) === backwards, `${backwards ? 'switch' : 'regular'} stance kept`);
    }
    const fall = c.out.findIndex((x, i) => i > lip && !x.grounded);
    const touch = land > 0 ? land : c.out.findIndex((x, i) => i > fall && x.grounded);
    const worst = Math.max(...c.out.slice(1, touch).map((x) => x.move));
    if (process.env.LAB_DEBUG) console.log('pops', pops.map((x) => fmt(x)).join(' '), 'lands', fmt(c.out[touch]?.t), 'worst at', c.out.slice(1).filter((x) => x.move > 0.06).map((x) => `${fmt(x.t)} ${x.state} ${fmt(x.move)}`).join(', '));
    check(worst < 0.06, `no teleport before touchdown (largest unexplained move ${fmt(worst * 100, 1)} cm)`);
    c.r.despawn();
  }
  world.free();
}
{
  // The player's trick, only when asked for.
  const world = newWorld();
  const slope = new TestSlope(new THREE.Scene(), world, RAPIER);
  for (const [label, trick] of [['spin', { steer: 1 }], ['back flip', { brake: 1 }], ['grab', { grab: true }]] as const) {
    const kick = slope.kickers[2];
    const line = kick.lip.clone().sub(kick.start).setY(0).normalize();
    const at = kick.lip.clone().addScaledVector(line, -19);
    world.step();
    const ray = world.castRay(new RAPIER.Ray({ x: at.x, y: at.y + 30, z: at.z }, { x: 0, y: -1, z: 0 }), 80, true);
    at.y += 30 - ray!.timeOfImpact + 0.95;
    const d = slope.downhill;
    let since = -1, trickName = '', grabbed = false;
    const c = crash(world, at, d.multiplyScalar(17), { secs: 7, setup: (r) => { r.rails = slope.rails; r.kickers = slope.kickers; r.onTrick = (t) => { trickName ||= t.name; }; },
      input: (_t, r) => {
        since = r.state === 'air' ? since + 1 : -1;
        grabbed ||= r.grabAmount > 0.5;
        return since > 2 && since < 36 ? trick : {};
      } });
    const f = c.out.filter((x) => x.state === 'air');
    const spin = Math.max(0, ...f.map((x) => Math.abs(x.spin))), flip = Math.max(0, ...f.map((x) => Math.abs(x.flip)));
    console.log(`burst then ${label}: "${trickName}", spin ${fmt(deg(spin), 0)}°, flip ${fmt(deg(flip), 0)}°, ends ${c.out.at(-1)!.state}`);
    check(label === 'spin' ? spin > 2.8 : label === 'grab' ? grabbed && /indy|melon|grab/i.test(trickName) : flip > 5.5, `${label} answers the stick straight after the burst`);
    c.r.despawn();
  }
  world.free();
}

// =============================================================== 4. ledges
console.log('\n# 4. Ledges (not kickers): the fall follows gravity');
for (const [drop, v0, runUp] of [[0.6, 8, 8], [1.5, 8, 8], [3, 8, 8], [3, 14, 16], [3, 14, 6], [5, 14, 16]] as const) {
  const world = newWorld();
  snow(world, (_x, z) => -drop - Math.max(0, z) * Math.tan(Math.PI / 12), -40, 200);
  block(world, 0, -drop / 2, -20, 20, drop / 2, 20);
  const c = crash(world, new THREE.Vector3(0, 0.9, -runUp - v0 * 0.25), new THREE.Vector3(0, 0, v0), { secs: 6 });
  const s = stages(c);
  // Whole flight: from the last snow under the ledge to the first below it.
  const off = c.out.findIndex((x) => x.p.z > 0.5 && !x.grounded);
  const down = c.out.findIndex((x, i) => i > off && x.grounded);
  const flight = c.out.slice(off, down);
  let g = 0;
  for (let i = 1; i < flight.length; i++) g = Math.max(g, Math.abs(flight[i].v.y - flight[i - 1].v.y + G * DT));
  const worst = Math.max(...c.out.slice(1).map((x) => x.move));
  const free = Math.sqrt((2 * drop) / G);
  const last = c.out.at(-1)!;
  console.log(`${drop} m at ${v0}, crash ${runUp} m before: entry ${fmt(s.entry)} | at the edge ${fmt(c.out[off - 1]?.speed)} (clock ${fmt(c.out[off - 1]?.clock)}) | ${fmt(flight.length * DT)} s falling (free fall onto flat ${fmt(free)}), lands ${fmt(c.out[down]?.speed)} | exit ${fmt(s.exit)} m/s after ${fmt(s.secs)} s, off gravity by ${fmt(g, 3)} m/s a step, largest unexplained move ${fmt(worst * 100, 1)} cm, events ${c.events}, ends ${last.state}`);
  check(g < 0.02, 'falls at 9.81 m/s²');
  check(worst < 0.06, 'no teleport');
  check(!c.events.includes('L') && c.out.every((x) => !(x.shell && !x.grounded)), 'no powder burst and no snowball in the air');
  check(last.state === 'ride' && s.secs < 3.6, 'recovers on the snow below');
  world.free();
}
{
  // A knuckle: 5° rolls over to 28° in one crease.
  const world = newWorld();
  const h: Height = (_x, z) => (z < 0 ? -z * Math.tan(5 * Math.PI / 180) : -z * Math.tan(28 * Math.PI / 180));
  snow(world, h, -57, 200);
  const c = crash(world, new THREE.Vector3(0, h(0, -20) + 0.9, -20), new THREE.Vector3(0, -Math.sin(5 * Math.PI / 180), Math.cos(5 * Math.PI / 180)).multiplyScalar(14), { secs: 5 });
  const s = stages(c);
  const worst = Math.max(...c.out.slice(1).map((x) => x.move));
  let gain = 0;
  for (let i = 2; i < c.out.length; i++) gain = Math.max(gain, c.out[i].dv - G * DT);
  row('knuckle at 14', s, `, largest unexplained move ${fmt(worst * 100, 1)} cm, gain beyond gravity ${fmt(gain, 3)} m/s, ends ${c.out.at(-1)!.state}`);
  check(worst < 0.06 && gain < 0.02 && c.out.at(-1)!.state === 'ride', 'rolls or flies over it with no snap and no free speed');
  world.free();
}

// =============================================================== 5. solid things
console.log('\n# 5. Steering into something solid');
{
  const world = newWorld();
  snow(world, plane(0));
  block(world, 0, 1, 8.5, 3, 1, 0.5);
  const c = crash(world, new THREE.Vector3(0, 0.9, -4), new THREE.Vector3(0, 0, 10), { secs: 5 });
  const through = c.out.some((x) => x.p.z > 8 && Math.abs(x.p.x) < 3);
  const worst = Math.max(...c.out.slice(1).map((x) => x.move));
  console.log(`wall across the path at 10 m/s: ${through ? 'goes through it' : 'stopped by it'}, furthest z ${fmt(Math.max(...c.out.map((x) => x.p.z)))} m (wall face 8), ends ${c.out.at(-1)!.state}`);
  check(!through && worst < 0.06 && c.out.at(-1)!.state === 'ride', 'the wall stops the ball, no passing through');
  world.free();
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll snowball checks passed');
process.exit(failures ? 1 : 0);
