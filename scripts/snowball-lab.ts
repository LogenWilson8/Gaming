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
const { TestSlope, runHeight } = await import('../src/world/testSlope');
const { AlpinePark, parkHeight } = await import('../src/world/alpinePark');
const { POWDER } = await import('../src/world/powder');
const { Snowball } = await import('../src/fx/snowball');
const { boardTrackWidth, BILLOW, SnowClumps, SnowSpray, SnowTrail } = await import('../src/fx/snowTrail');
const { WipeoutSnow, BRAKE } = await import('../src/fx/wipeoutSnow');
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
  secs?: number; falls?: number; backwards?: boolean; impact?: number; setup?: (r: RiderT) => void; input?: (t: number, r: RiderT, clock: number) => Partial<RideInput>; stop?: (s: Sample) => boolean;
} = {}) {
  const r = new Rider(new THREE.Scene(), world, RAPIER);
  r.sampleDepth = () => 0.24;
  o.setup?.(r);
  const heading = Math.atan2(vel.x, vel.z) + (o.backwards ? Math.PI : 0);
  r.spawn(at, heading);
  (r as unknown as { falls: number }).falls = o.falls ?? 0;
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
  inner.enterBail(o.impact ?? 4, 'roll');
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
    shell.update(r.snowballActive ? r.wipeoutTime : 0, r.snowballAngle, r.contact, r.groundNormal, r.across, r.velocity, r.snowContact);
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
  const first = roll[1], cover = roll.find((s) => s.clock >= W.cover), breach = roll.find((s) => s.clock >= W.burst);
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
  // Watch the actual planted hand and board. An airborne flip after
  // breakout, a hovering glove or a discontinuous spin will fail here.
  const box = new THREE.Box3(), hand = new THREE.Vector3(), last = new THREE.Quaternion();
  for (const backwards of [false, true]) for (const speed of [0, 6, 14, 20]) {
    let low = Infinity, turn = 0, gap = 0, planted = 0, base = 0, wristTravel = 0;
    const c = onPlane(0, speed, { backwards, secs: 2.8, input: (_t, r) => {
      const t = r.wipeoutTime, vis = r.model.root.parent!;
      if (t > 0) {
        r.object.updateMatrixWorld(true);
        const h = box.setFromObject(r.model.board).min.y;
        low = Math.min(low, h);
        if (t > DT) turn = Math.max(turn, last.angleTo(vis.quaternion) / DT);
        if (t >= (r.snowballActive ? W.slap : 1.6)) base = Math.max(base, Math.abs(h));
        for (const i of [0,1]) if (r.model.spill.brace[i] > 0.99) {
          planted++;
          gap = Math.max(gap, Math.abs(r.model.handWorld(i, hand).y - W.wrist));
        }
        wristTravel = Math.max(wristTravel, Math.abs(r.model.rig.hand[0].y - r.model.rig.hand[1].y));
      }
      last.copy(vis.quaternion);
      return {};
    } });
    const active = c.out.filter(x => x.shell);
    console.log(`${speed} m/s, switch ${backwards}, ${active.length} shell steps, ${planted} plants, glove gap ${fmt(gap*100,1)} cm, deck ${fmt(low*100,1)} to ${fmt(base*100,1)} cm, peak ${fmt(turn,2)} rad/s`);
    check((!active.length && c.events === 'S')
      && c.out.every(x => x.seen && (!x.shell || x.grounded)), 'flat ground cannot pack, even at speed, rider stays in the scene');
    check(planted >= 5 && gap < 0.03 && wristTravel > 0.12, 'uneven reach and a sustained glove plant within 3 cm');
    check(turn < 16 && low > -0.06 && base < 0.06, 'continuous turn, ends weighted on the board');
  }
}

// Real air controls, including the input latch on takeoff. Do not start
// with an injected pitch, landing grade, snowball or recovery state.
for (const depth of [POWDER.groomed, 0.24]) for (const height of [9, 11, 12]) for (const speed of [19, 23]) {
  const w = newWorld(), angle = Math.PI / 15;
  snow(w, plane(12));
  const r = new Rider(new THREE.Scene(), w, RAPIER);
  r.sampleDepth = () => depth;
  r.sampleSoftness = () => THREE.MathUtils.smoothstep(depth, POWDER.groomed, POWDER.thin);
  r.spawn(new THREE.Vector3(0, height, 0), 0);
  r.rigidBody!.setLinvel({ x: 0, y: -speed * Math.sin(angle), z: speed * Math.cos(angle) }, true);
  let bail = false, shell = false, supported = 0, early = false, tricks = 0;
  r.onTrick = () => tricks++;
  for (let i = 0; i < 420; i++) {
    r.prePhysics({ ...zero, tuck: bail || i < 5 ? 0 : 1 }, DT);
    w.step(); r.postPhysics(); r.update(DT, 1);
    bail ||= r.state === 'bail';
    const s = r.model.spill;
    supported = s.active && s.touching && r.snowContact ? supported + DT : 0;
    if (!shell && r.snowballActive) {
      early = supported + 1e-6 < W.gather || !s.rolling;
      shell = true;
    }
    if (i > 110 && r.state === 'ride') break;
  }
  const angleAtHit = r.lastTouchdown?.flip ?? 0;
  check(tricks === 1 && r.state === 'ride' && !early && angleAtHit > Math.PI * 2
    && (height === 9 ? !bail && !shell : bail && shell && angleAtHit > 7.5),
    'held front flip at ' + speed + ' m/s on ' + depth + ' m, ' + fmt(deg(angleAtHit), 0) + ' degrees, shell ' + shell);
  w.free();
}

// Compare the actual poses as well as their names. Falls at the same
// speed must return to the same line without spinning the scoring state.
{
  const moves = new Set<string>(), poses = new Set<string>();
  let clean = true;
  for (let falls = 0; falls < 45 && moves.size < 6; ++falls) {
    let move = '', trace = '', plant = false;
    const c = onPlane(0, 6, { falls, secs: 2.1, input: (_t, r, clock) => {
      const s = r.model.spill;
      if (clock > 0.74 && clock < 1.48) {
        move = s.recoveryMove;
        trace += s.frame.toArray().map(x => Math.round(10 * x)).join(',');
        plant ||= s.touching && Math.max(...s.brace) > 0.9 && r.slideHands;
      }
      return {};
    } });
    if (moves.has(move)) continue;
    moves.add(move);
    poses.add(trace);
    clean &&= plant && c.events === 'S' && c.out.at(-1)!.state === 'ride'
      && c.out.every(x => !x.shell && !x.spin && !x.flip);
  }
  check(clean && moves.size === 6 && poses.size === 6, 'six supported saves without shell or trick credit: ' + [...moves].join(', '));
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

// =============================================================== 6. edge catches
console.log('\n# 6. Edge catches: slide, brace and ride (speeds in m/s)');
const H = await import('../src/rider/handspring');
/** Jump, cross the board in the air, and crash for real on landing. */
function edgeCatch(d: number, v0: number, cross: number, o: { backwards?: boolean; goofy?: boolean; steer?: number; flip?: boolean; hurry?: boolean; falls?: number; world?: (w: RAPIER.World) => void; setup?: (r: RiderT) => void; secs?: number } = {}) {
  const world = newWorld();
  if (o.world) o.world(world); else snow(world, plane(d), -40, 300);
  const r = new Rider(new THREE.Scene(), world, RAPIER);
  r.sampleDepth = () => 0.24;
  if (o.goofy) r.stance = -1;
  o.setup?.(r);
  r.spawn(new THREE.Vector3(0, 0.95, 0), o.backwards ? Math.PI : 0);
  const a = (d * Math.PI) / 180;
  (r as unknown as { falls: number }).falls = o.falls ?? 0; // later falls get other small variations
  for (let i = 0; i < 20; i++) { r.prePhysics(zero, DT); r.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true); world.step(); r.postPhysics(); }
  r.rigidBody!.setLinvel({ x: 0, y: -Math.sin(a) * v0, z: Math.cos(a) * v0 }, true);
  const inner = r as unknown as { wipeoutClock: number; flipAccum: number; recovery?: string; surfaceDist: number; groundNormal: THREE.Vector3; onMetal: boolean };
  let events = '', kind = '', bails = 0, plants = 0;
  r.onBreach = (slap: boolean, lip?: boolean) => { events += slap ? 'S' : lip ? 'L' : 'B'; };
  (r as unknown as { onHandPlant: () => void }).onHandPlant = () => { plants++; events += 'H'; };
  r.onBail = () => { bails++; };
  const box = new THREE.Box3(), foot = new THREE.Vector3(), prevQ = new THREE.Quaternion(), at = new THREE.Vector3(), was = new THREE.Vector3(), up = new THREE.Vector3();
  let acrossAngle = 0, chest = 0, both = 0, packed = false, direction = 0;
  let incoming = 0, first = NaN, exit = NaN, begin = -1, end = -1, low = Infinity, high = 0, palms = 0, palmGap = 0, legs = 0, arms = 0, turn = 0, drawn = 0, gain = 0, worst = 0, before = 0, airSpray = 0, inverted = false, exitYaw = 0, spin = 0;
  const p0 = new THREE.Vector3(), v0v = new THREE.Vector3();
  for (let i = 0; i < (o.secs ?? 6) * 60; i++) {
    const t = i * DT;
    if (r.state === 'air' && !bails && t > 0.45) {
      r.yaw = (o.backwards ? Math.PI : 0) + (cross * Math.PI) / 180;
      if (o.flip) inner.flipAccum = 1;
    }
    if (r.state === 'air' && !bails) { const lv = r.rigidBody!.linvel(); incoming = Math.hypot(lv.x, lv.z / Math.cos(a)); }
    p0.copy(r.physicsPosition);
    const kin = r.rigidBody!.isKinematic();
    r.prePhysics({ ...zero, jump: t < 0.3 || (!!o.hurry && r.state === 'bail'), steer: bails && r.state === 'bail' ? o.steer ?? 0 : 0 }, DT);
    world.step(); r.postPhysics(); r.update(DT, 1);
    r.object.updateMatrixWorld(true);
    const v = r.physicsPosition.clone().sub(p0).divideScalar(DT), speed = v.length(), clock = inner.wipeoutClock;
    if (bails && begin < 0 && clock > 0) { begin = i; kind = inner.recovery ?? 'ball'; }
    if (begin >= 0 && end < 0) {
      const n = r.groundNormal, vis = r.model.root.parent!;
      if (i === begin + 1) first = speed;
      if (i > begin + 1 && kin && r.state === 'bail') { gain = Math.max(gain, speed - before); }
      if (i > begin + 1 && kin) worst = Math.max(worst, v.clone().sub(v0v).length() * DT); // the first step is the hit itself
      vis.getWorldPosition(at);
      if (i > begin + 1) { turn = Math.max(turn, 2 * Math.acos(Math.min(1, Math.abs(prevQ.dot(vis.quaternion))))); drawn = Math.max(drawn, at.clone().sub(was).addScaledVector(v, -DT).length()); }
      const snowAt = r.physicsPosition.clone().addScaledVector(n, -inner.surfaceDist);
      if (clock > 0) {
        // Drawn body against the snow plane under it.
        for (const part of [r.model.board, ...r.model.root.children]) {
          part.traverse((m) => {
            const mesh = m as THREE.Mesh;
            if (!mesh.isMesh) return;
            const g = mesh.geometry.getAttribute('position');
            for (let k = 0; k < g.count; k += 7) low = Math.min(low, foot.fromBufferAttribute(g, k).applyMatrix4(mesh.matrixWorld).sub(snowAt).dot(n));
          });
        }
        high = Math.max(high, at.clone().sub(snowAt).dot(n));
        up.set(0, 1, 0).applyQuaternion(vis.quaternion);
        if (up.dot(n) < -0.95) inverted = true;
        if (up.dot(n) < -0.8 && r.model.spill.brace.every(b => b > 0.9)) both++;
        if (up.dot(n) < -0.8 && !direction) direction = foot.set(1, 0, 0).applyQuaternion(r.model.root.quaternion).applyQuaternion(vis.quaternion).dot(n);
        packed ||= r.snowballActive;
        if (i === begin + 17) {
          // Measure the actual edge pivot, including stance, while the
          // shoulders and board are still recoiling from the impact.
          chest = foot.set(1, 0, 0).applyQuaternion(r.model.root.quaternion).applyQuaternion(vis.quaternion).dot(n);
          acrossAngle = foot.set(0, 0, 1).applyQuaternion(vis.quaternion).dot(n);
        }
        const rig = r.model.rig as unknown as { hip: THREE.Vector3[]; foot: THREE.Vector3[]; shoulder: THREE.Vector3[]; hand: THREE.Vector3[] };
        for (let k = 0; k < 2; k++) {
          legs = Math.max(legs, rig.hip[k].distanceTo(rig.foot[k]));
          if (r.model.spill.brace[k] > 0.99) {
            arms = Math.max(arms, rig.shoulder[k].distanceTo(rig.hand[k]));
            palmGap = Math.max(palmGap, Math.abs(foot.copy(rig.hand[k]).applyMatrix4(r.model.root.matrixWorld).sub(snowAt).dot(n) - W.wrist));
            palms++;
          }
        }
        const live = r as unknown as { slideBody: number; slideHands: boolean };
        if (clock >= H.SLIDE.push + (kind === 'ball' ? W.slap - H.SLIDE.land : 0) && (live.slideBody > 0 || live.slideHands)) airSpray++;
      }
      prevQ.copy(vis.quaternion); was.copy(at);
      if (r.state !== 'bail') { end = i; exit = speed; exitYaw = r.yaw - Math.atan2(v.x, v.z); spin = Math.atan2(v.x, v.z); }
    }
    v0v.copy(v); before = speed;
    if (end >= 0 && i > end + 40) break;
  }
  const state = r.state;
  world.free();
  return { kind, both, packed, direction, chest, acrossAngle, incoming, first, exit, secs: (end - begin) * DT, low, high, palms, palmGap, legs, arms, turn, drawn, gain, worst, events, plants, airSpray, inverted, state, bails, switched: Math.cos(exitYaw) < 0, heading: deg(spin) };
}
const quick = (name: string, c: ReturnType<typeof edgeCatch>) =>
  console.log(`${name}: ${c.kind} | incoming ${fmt(c.incoming)} | on the snow ${fmt(c.first)} | exit ${fmt(c.exit)} after ${fmt(c.secs)} s${c.palms ? ` | body ${fmt(c.low * 100, 1)} cm at lowest, ${fmt(c.high)} m at highest, hands off the snow by ${fmt(c.palmGap * 100, 1)} cm, fastest turn ${fmt(c.turn / DT, 1)} rad/s` : ''}, events ${c.events}`);
for (const goofy of [false, true]) {
  const c = edgeCatch(12, 22, 80, { setup: r => { r.sampleSoftness = () => 1; }, goofy, hurry: true, steer: goofy ? -0.4 : 0.4 });
  quick('JUMP on powder ' + (goofy ? 'goofy' : 'regular'), c);
  console.log('exit', c.state, c.inverted, c.bails, 'rotation', c.turn / DT, 'root step', c.drawn, 'low', c.low, 'travel error', c.worst);
  check(c.kind === 'tumble' && c.packed && c.bails === 1 && c.state === 'ride' && c.secs < 2.5,
    'hurrying the powder exit returns steering without forcing a somersault');
  check(c.low > -0.09 && c.worst < 0.03 && c.turn / DT < 16 && c.drawn < 0.2 && c.exit > c.first * 0.8,
    'hurried recovery is supported and continuous with downhill carry');
}
for (const [d, v0] of [[0, 13], [12, 13], [12, 20], [25, 13]] as const) for (const cross of [80, -80]) {
  const c = edgeCatch(d, v0, cross);
  quick(`${d}° at ${v0}, board ${cross}°`, c);
  check(c.kind === (cross < 0 ? 'belly' : 'back') && !c.packed, 'a catching edge on firm snow stays out of the shell');
  console.log('both hands at inversion, steps', c.both, 'chest direction', fmt(c.direction));
  check(c.inverted && c.both >= 2 && (cross > 0 ? c.chest > 0.2 && c.direction > 0 : c.chest < -0.65 && c.direction < 0),
    'contact first, then a two-handed inversion in the direction of the catch');
  check(c.state === 'ride' && c.bails === 1 && c.secs < 2 && c.plants === 1 && c.events === 'HS', 'one brace, one board landing, quick return to riding');
  check(c.palms >= 5 && c.palmGap < 0.03 && c.arms < 0.585 && c.legs < 0.935, 'braces through the glove, elbows and knees within reach, boots on the board');
  check(c.low > -0.09 && c.high < 1.5, 'stays on top of the snow and never floats off');
  check(c.turn / DT < 16 && c.drawn < 0.2, 'no snap in the drawn body');
  check(c.gain <= G * Math.sin((d * Math.PI) / 180) * DT + 1e-3 && c.exit <= c.first + G * Math.sin((d * Math.PI) / 180) * c.secs && c.worst < 0.03, 'no free speed and no teleport');
  check(c.exit > c.first * 0.8 && c.airSpray === 0, 'keeps its momentum, no spray once the hands leave');
}
for (const [name, cross, o, kind, switched] of [
  ['switch, toes', 80, { backwards: true }, 'belly', true], ['switch, heels', -80, { backwards: true }, 'back', true],
  ['goofy, toes', 80, { goofy: true }, 'belly', false], ['goofy, heels', -80, { goofy: true }, 'back', false],
  ['goofy switch, toes', -80, { goofy: true, backwards: true }, 'belly', true], ['goofy switch, heels', 80, { goofy: true, backwards: true }, 'back', true],
] as const) {
  const c = edgeCatch(12, 13, cross, o);
  quick(name, c);
  check(c.kind === kind && c.inverted && c.both >= 2 && (kind === 'belly' ? c.direction < 0 : c.direction > 0) && c.switched === switched && c.state === 'ride' && c.palmGap < 0.03 && c.low > -0.09, 'right side down, same stance after');
}
for (const cross of [80, -80]) {
  const c = edgeCatch(12, 13, cross, { hurry: true });
  quick(`holding JUMP, board ${cross}°`, c);
  check(c.secs < 1.4 && c.inverted && c.palmGap < 0.03 && c.plants === 1 && c.state === 'ride' && c.turn / DT < 22 && c.drawn < 0.25, 'JUMP still hurries it along, with the same moves');
}
{
  const l = edgeCatch(12, 13, 80, { steer: -1 }), r = edgeCatch(12, 13, 80, { steer: 1 });
  console.log(`steering a slide: left ${fmt(l.heading, 1)}°, right ${fmt(r.heading, 1)}°, exits ${fmt(l.exit)} and ${fmt(r.exit)} m/s`);
  check(l.heading > 4 && r.heading < -4 && Math.abs(l.heading + r.heading) < 1, 'the stick still turns it a little, both ways alike');
  const slow = edgeCatch(12, 6, 80), flip = edgeCatch(12, 13, 80, { flip: true });
  quick('slow', slow); quick('failed flip', flip);
  check(slow.kind === 'tumble' && flip.kind === 'tumble' && slow.events === 'HS' && flip.events === 'HS' && slow.state === 'ride' && flip.state === 'ride', 'a slow catch and a moderate missed flip brace without a shell');
  check(slow.palmGap < 0.03 && flip.palmGap < 0.03, 'loaded wrists stay on the snow through the low-speed save and missed flip');
  const lip = new THREE.Vector3(0, -8, 38);
  const near = edgeCatch(12, 13, 80, { setup: (x) => { x.kickers = [{ start: new THREE.Vector3(0, -8, 30), lip, halfWidth: 4 }]; } });
  quick('kicker ahead', near);
  check(near.kind === 'tumble', 'the ramp rescue line alone cannot trigger a snowball');
}
for (const at of [20, 24, 28, 32]) {
  const c = edgeCatch(0, 13, 80, { world: (w) => { snow(w, (_x, z) => -3 - Math.max(0, z - at) * Math.tan(Math.PI / 12), -40, 300); block(w, 0, -1.5, at / 2 - 20, 20, 1.5, at / 2 + 20); } });
  quick(`3 m ledge at ${at} m`, c);
  check(c.exit > 0 && c.state !== 'bail' && c.airSpray === 0 && c.turn / DT < 40 && c.drawn < 0.3, 'falls off it and recovers below');
}

// =============================================================== 7. variations
console.log('\n# 7. Every fall looks a little different, and the same fall always looks the same');
for (const cross of [80, -80]) {
  // Fix the breathing phase on the approach for exact replay comparisons.
  const clock = performance.now;
  performance.now = () => 500;
  const runs = Array.from({ length: 16 }, (_, falls) => edgeCatch(0, 13, cross, { falls }));
  const again = edgeCatch(0, 13, cross, { falls: 3 });
  performance.now = clock;
  const kind = runs[0].kind, low = Math.min(...runs.map((c) => c.low));
  console.log(`${kind}: ${new Set(runs.map((c) => c.acrossAngle)).size} different falls of ${runs.length}, lowest ${fmt(low * 100, 1)} cm`);
  check(new Set(runs.map((c) => c.acrossAngle)).size > 4, `${kind}: falls vary`);
  check(low > -0.09, `${kind}: no variation digs the board or the body into the snow`);
  check(runs.every((c) => c.kind === kind && c.exit === runs[0].exit && c.secs === runs[0].secs), `${kind}: a variation never changes the speed, the time or the kind of fall`);
  check(again.acrossAngle === runs[3].acrossAngle && again.low === runs[3].low && again.turn === runs[3].turn && again.high === runs[3].high, `${kind}: the same fall repeats exactly`);
}

// =============================================================== 8. what the powder costs a phone
console.log('\n# 8. Powder: a cheap shader and no more snow than before the wipeout polish (PR #95)');
{
  const pool = new SnowSpray(360), shader = pool.points.material as THREE.ShaderMaterial;
  const uses = (word: string) => shader.fragmentShader.split(`${word}(`).length - 1;
  check(uses('sin') + uses('cos') === 0 && uses('length') === 1 && uses('smoothstep') === 2, 'grain shader: one soft falloff per pixel, no waves');
  const up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), v = new THREE.Vector3(0, 0, 15), side = new THREE.Vector3(1, 0, 0);
  for (const touch of [true, false]) {
    let grains = 0, fine = 0;
    const snow = new WipeoutSnow({ billow: (_kind: number, n: number) => { grains += n; }, emit: (n: number, _at: THREE.Vector3, _dir: THREE.Vector3, _speed: number, mist = 0.3) => { grains += n; fine += n * mist; } } as unknown as SnowSpray, touch);
    const thrown = (f: () => void) => { grains = fine = 0; f(); return { grains, fine }; };
    const name = touch ? 'touch' : 'desktop';
    let slamOk = true, edgeOk = true;
    for (let i = 0; i <= 10; i++) {
      const s = i / 10, t = thrown(() => snow.slam(at, up, s, v)), was = Math.round(30 + s * 90);
      slamOk &&= t.grains <= was && t.fine <= was * 0.3 + 1e-6;
      const amount = 0.06 + s * 1.9, powder = 0.35 + 0.36 * s;
      const e = thrown(() => { for (let k = 0; k < 60; k++) snow.edge(amount, powder, DT, at, side, side, 15, v); }), before = 60 * Math.ceil(amount * 560 * DT);
      edgeOk &&= e.grains <= before && e.fine <= before * powder;
    }
    check(slamOk, `${name}: a slam throws no more grains or powder than before`);
    check(edgeOk, `${name}: a loaded edge throws no more grains or powder than before`);
    // Braking: the cloud takes over most of the edge's spray, so the pool is no fuller than it was.
    const made = [0, 0, 0, 0, 0];
    let biggest = 0;
    const cloud = new WipeoutSnow({ emit: (n: number) => { made[0] += n; }, billow: (kind: number, n: number, _a: unknown, _d: unknown, _s: number, _r: number, size: number) => { made[kind] += n; if (kind === 2 && n) biggest = size; } } as unknown as SnowSpray, touch);
    /** Four seconds of braking: grains thrown in all, puffs and how big they swell. */
    const brake = (load: number, bed: number, speed: number, quality = 1, slide = 0) => {
      made.fill(0);
      biggest = 0;
      const go = new THREE.Vector3(0, 0, speed);
      for (let k = 0; k < 240; k++) {
        const c = cloud.brake(load, slide, bed, DT, quality, at, up, side, go);
        cloud.edge(Math.min(1, speed / 6) * (1 - 0.75 * c), 0.71, DT, at, side, side, speed, go);
      }
      return { all: made.reduce((a, b) => a + b), puffs: made[2], lumps: made[3], flakes: made[4], size: biggest };
    };
    const full = brake(1, 0.3, 16), high = brake(1, 0.3, 16, 2, 1), most = BRAKE[touch ? 'touch' : 'desktop'];
    console.log(`${name}: a full brake in deep snow throws ${full.all / 4} grains a second (${full.puffs / 4} puffs of ${fmt(full.size)} m, ${full.lumps / 4} lumps, ${full.flakes / 4} flakes), on high ${high.all / 4}`);
    check(full.puffs > 0 && full.lumps > 0 && full.flakes > 0, `${name}: braking throws puffs, lumps and flakes`);
    check(full.all <= 480 * 4 && high.puffs <= most.puff[2] * 4 + 1 && high.lumps <= most.clump[2] * 4 + 1 && high.flakes <= most.flake[2] * 4 + 1, `${name}: a full brake throws no more grains than before, and high quality stays in its budget`);
    if (touch) check(high.all <= 480 * 4, 'touch: nor does it on high quality');
    check(brake(1, 0.3, 16, 0).puffs < full.puffs && full.puffs < high.puffs, `${name}: lower graphics quality, fewer puffs`);
    const thin = brake(1, 0.05, 16), soft = brake(0.4, 0.3, 16), slow = brake(1, 0.3, 5);
    check([thin, soft, slow].every((c) => c.puffs > 0 && c.puffs < full.puffs && c.size < full.size && c.lumps < full.lumps), `${name}: thin snow, a light brake or low speed each make a smaller cloud`);
    check([brake(0, 0.3, 16), brake(1, 0.3, 0.8)].every((c) => c.puffs + c.lumps + c.flakes === 0), `${name}: no cloud without the brake or at a standstill`);
    const ring = touch ? 36 : 72;
    for (const [label, slap, lip, count, mist] of [['tumble out', false, false, ring, ring * 0.18], ['slap', true, false, ring, ring * 0.38], ['ramp lip', false, true, ring * 2, ring * 0.63]] as const) {
      const b = thrown(() => snow.burst(at, up, slap, v, lip));
      check(b.grains <= count && b.fine <= mist + 1e-6, `${name}: ${label} burst keeps its ${count} grains`);
    }
  }
}

{
  // A phone's pool is full in a long skid. The cloud must fade out in it, not be cut off.
  const pool = new SnowSpray(360), at = new THREE.Vector3(), side = new THREE.Vector3(1, 0, 0), go = new THREE.Vector3(0, 0, 14);
  const kind = pool.points.geometry.getAttribute('crisp').array, tone = pool.points.geometry.getAttribute('tone').array, alpha = pool.points.geometry.getAttribute('alpha').array;
  let cut = 0, puffs = 0, seed = 1;
  // Every grain its own brightness here, to tell a new one from the one before it.
  const still = Math.random;
  Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 600; k++) {
    const was = Array.from(kind), old = Array.from(tone), seen = Array.from(alpha);
    if (k % 2) pool.billow(BILLOW.puff, 1, at, go, 1.5, 1, 1, go, side);
    pool.emit(12, at, side, 4);
    for (let i = 0; i < 360; i++) if (tone[i] !== old[i]) { if (kind[i] === BILLOW.puff) puffs++; if (was[i] === BILLOW.puff && seen[i] > 0.02) cut++; }
    pool.update(DT);
  }
  Math.random = still;
  console.log(`a pool overrun by twice its size: ${puffs} puffs thrown, ${cut} cut off while showing`);
  check(puffs === 300 && cut === 0, 'puffs keep their place in a full pool until they have faded');
  pool.clear();
  pool.update(DT);
  check(pool.alive === 0 && !pool.points.visible, 'a restart clears the cloud');
}

// =============================================================== 9. powder as a material
console.log('\n# 9. Snow sticks only where the ball touches it, and tracks end cleanly');
{
  const up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), axis = new THREE.Vector3(1, 0, 0), v = new THREE.Vector3(0, 0, 8);
  for (const fps of [30, 60, 120]) {
    const ball = new Snowball();
    let angle = 0, last = 0, largest = 0, increases = 0, full = 0;
    for (let i = 1; i <= Math.floor(W.burst * fps); i++) {
      const t = i / fps;
      angle += 18 / (W.radius * fps);
      ball.update(t, angle, at, up, axis, v, true);
      if (ball.width > last) increases++;
      if (ball.width >= W.radius * 0.98) full++;
      largest = Math.max(largest, ball.width - last);
      if (ball.width < last || ball.children.length !== 1 || ball.children[0].children.length !== 1) throw Error('shell split or shrank');
      last = ball.width;
    }
    check(full >= fps * 0.4, 'at least four tenths at full size before shedding');
    // At 18 m/s the R7 shell closes in about 0.65 s of supported roll.
    // Check the duration and maximum radial velocity independently of FPS.
    check(increases >= 0.61 * fps && increases <= 0.70 * fps && largest * fps < 2.2 && last <= W.radius && last > W.radius * 0.97,
      `one smooth shell at ${fps} Hz, ${increases} increases, largest ${fmt(largest*100, 1)} cm`);
    ball.update(0, 0, at, up, axis, v);
    check(!ball.visible && ball.gathered === 0 && !ball.width, 'a clean restart');
    ball.update(0.4, 7, at, up, axis, v, false);
    ball.update(0.72, 7, at, up, axis, v, true);
    check(!ball.visible && ball.gathered === 0, 'no growth in the air, on metal, or stationary');
  }
  let turns = 0;
  const still = onPlane(0, 0, { impact: 13, setup: r => { r.sampleSoftness = () => 1; },
    input: (_t, r, clock) => {
      if (clock && r.model.spill.localUp.y < 0.99) turns++;
      return {};
    } });
  check(turns > 5 && still.out.every(x => !x.shell && x.p.distanceTo(still.start) < 0.05),
    'a stationary crash rotates on deep snow without a shell or a launch');
  // A slow start, an uphill cartwheel and a traverse
  // cannot pack, even on a steep bed of deep snow.
  for (const [speed, heading] of [[0, 0], [24, Math.PI], [24, Math.PI / 2]]) {
    const test = onPlane(12, speed, { setup: r => { r.sampleSoftness = () => 1; } }, heading);
    check(!test.out.some(x => x.shell), 'no shell without a fast descent at heading ' + fmt(heading));
  }
  // Replay a fast downhill spiral across the depth threshold.
  for (const depth of [0, W.packDepth - 0.001, POWDER.groomed, 0.13, 0.24]) {
    const c = onPlane(12, 22, { setup: r => { r.sampleSoftness = () => 1; r.sampleDepth = () => depth; } });
    check(c.out.some(x => x.shell) === (depth >= W.packDepth), `22 m/s on ${depth} m, requires a snow bed and a real roll`);
  }
  let tipped = false, badPickup = false, rollingSteps = 0;
  const spiral = onPlane(12, 22, { setup: r => { r.sampleSoftness = () => 1; },
    input: (_t, r) => {
      const s = r.model.spill;
      if (s.active && s.touching) rollingSteps++;
      else rollingSteps = 0;
      if (s.active && s.localUp.y < -0.7) tipped = true;
      if (r.snowballActive && (!tipped || !s.rolling || rollingSteps * DT < W.gather)) badPickup = true;
      return {};
    } });
  check(!badPickup && spiral.out.some(x => x.shell) && spiral.events === 'BS',
    'fast downhill spiral inverts and holds snow contact before gathering once');
  // Exercise real contact and the rendered joints at each breakout.
  const exits = new Set<string>();
  for (let count = 0; count < 40 && exits.size < 7; ++count) {
    let escape = '', turn = 0, peak = 0, cheer = 0, hands = 0, yaw = 0;
    const delta = new THREE.Quaternion(), normal = new THREE.Vector3(0, 1, Math.tan(Math.PI / 15)).normalize();
    const last = new THREE.Quaternion();
    const run = onPlane(12, 22, { setup: r => {
      r.sampleSoftness = () => 1;
    }, input: (_t, r) => {
      const s = r.model.spill;
      if (r.snowballActive) {
        const t = r.wipeoutTime;
        if (escape && t > W.burst) peak = Math.max(peak, s.frame.angleTo(last) / DT);
        if (escape && t < W.full) turn += s.frame.angleTo(last);
        if (escape && t >= W.burst - 0.07 && t <= W.slap + DT) {
          delta.copy(s.frame).multiply(last.invert());
          yaw += 2 * Math.atan2(delta.x * normal.x + delta.y * normal.y + delta.z * normal.z, delta.w);
        }
        escape = s.escape;
        cheer = Math.max(cheer, s.cheer);
        if (t > W.burst && s.brace.every(b => b > 0.9)) hands++;
        last.copy(s.frame);
      }
      return {};
    }, falls: count });
    if (!escape || exits.has(escape)) continue;
    exits.add(escape);
    if (escape === 'front360' || escape === 'back360') {
      check(Math.abs(yaw - (escape === 'front360' ? 2 : -2) * Math.PI) < 0.07,
        escape + ' signed rotation ' + fmt(deg(yaw), 1) + ' degrees');
    }
    check(turn > 6 && peak < 12 && run.events === 'BS' && run.out.at(-1)!.state === 'ride'
      && (escape === 'cheer' ? cheer > 0.95 : cheer === 0) && (escape === 'spring' ? hands > 0 : hands === 0),
      escape + ' rolls through cover and reconnects on the travelling board');
  }
  check(exits.size === 7, 'all seven powder exits are reachable');
  let reads = 0, conversions = 0;
  const shared = onPlane(12, 22, { setup: r => {
    r.sampleDepth = () => { reads++; return 0.24; };
    r.depthToSoftness = depth => { conversions++; return depth / 0.24; };
    r.sampleSoftness = () => 1;
  } });
  check(reads > 0 && reads === conversions && shared.out.some(x => x.shell), 'one bed read serves softness and packing on deep snow');
  let samples = 0;
  const patch = onPlane(12, 22, { setup: r => { r.sampleDepth = () => ++samples < 4 ? 0.24 : 0; } });
  check(samples >= 4 && !patch.out.some(x => x.shell) && patch.events === 'S', 'a short drift ends before sustained pickup');
  const bounce = (softness: number, impact = 9, speed = 11) => {
    const peaks: number[] = [];
    let last = 0, rising = false;
    const ride = onPlane(12, speed, { impact, secs: 2.8,
      setup: r => { r.sampleSoftness = () => softness; },
      input: (_t, r) => {
        const y = r.model.spill.skip;
        // Contact can fall between samples, so count the change of
        // direction at each apex rather than waiting for a zero height.
        if (y < last && rising) peaks.push(last);
        rising = y > last;
        last = y;
        return {};
      },
    });
    return { peaks, out: ride.out };
  };
  const hard = bounce(0), drift = bounce(1);
  check(hard.peaks.length === 2 && hard.peaks[0] < 0.42 && hard.peaks[0] > 0.24
    && hard.peaks[1] < hard.peaks[0] * 0.2 && drift.peaks[0] < hard.peaks[0] * 0.05,
    `hard contact ${hard.peaks.map(h => fmt(h * 100, 2)).join(' then ')} cm, powder ${fmt(drift.peaks[0] * 100, 2)} cm`);
  check(hard.out.every((s, i) => s.p.equals(drift.out[i].p) && s.v.equals(drift.out[i].v) && s.state === drift.out[i].state),
    'recoil adds no speed and changes no contact or recovery step');
  const light = bounce(0, 5), fast = bounce(0, 9, 14);
  check(light.peaks[0] < hard.peaks[0] * 0.65 && fast.peaks[0] > hard.peaks[0],
    `same slope: light ${fmt(light.peaks[0])} m, hard ${fmt(hard.peaks[0])} m, faster ${fmt(fast.peaks[0])} m`);
  for (const depth of [0.03, 0.08, 0.26]) {
    let contact = -1, time = 0;
    const bank = onPlane(12, 22, { impact: 9, secs: 4,
      setup: r => {
        r.sampleDepth = () => time > 0.3 ? depth : 0;
        r.sampleSoftness = () => time > 0.3 ? 0.92 : 0;
      },
      input: (t, r) => {
        time = t;
        if (r.model.spill.strike && contact < 0) contact = t;
        return {};
      },
    });
    const first = bank.out.find(x => x.shell);
    check(contact > 0.3 && (depth < W.packDepth ? !first : !!first && first.t >= contact + W.gather - DT)
      && bank.out.at(-1)!.state === 'ride' && bank.events === (first ? 'BS' : 'S'),
      `skip lands after ${fmt(contact)} s in ${depth} m, pickup ${fmt(first?.t)} s, one recovery`);
  }
  const packed = new Snowball(), loose = new Snowball();
  for (let i = 1; i < 50; i++) {
    packed.update(i * DT, i * 18 * DT / W.radius, at, up, axis, v, true, 0);
    loose.update(i * DT, i * 18 * DT / W.radius, at, up, axis, v, true, 1);
  }
  check(loose.width > packed.width && packed.width > 0, 'the same fast roll picks up more in a drift');
  // Read the pressed floor on both sides of the centre, excluding the banks.
  for (const pitch of [0, 6, 28]) {
    const theta = THREE.MathUtils.degToRad(pitch);
    const normal = new THREE.Vector3(0, Math.cos(theta), Math.sin(theta));
    const strip = new SnowTrail(new THREE.Texture(), 60, () => 0);
    const points = strip.mesh.geometry.getAttribute('position');
    let row = 0;
    for (const edge of [0, .05, .32, -.75, .75, 0]) {
      const smear = row === 5 ? 1 : 0;
      const centre = new THREE.Vector3(0, -row * normal.z, row * normal.y);
      strip.add(centre, axis, normal, boardTrackWidth(edge, smear), Math.abs(edge), .005, edge);
      strip.update(DT);
      const i = row * 9 + 4;
      const width = Math.abs(points.getX(i + 1) - points.getX(i - 1));
      if (row > 0) check(smear ? width > .6 : Math.abs(edge) > .6 ? width < .06 && width > .04
        : edge > .1 ? width > .1 && width < .21 : width > .25 && width < .28,
        `track at ${pitch} degrees, edge ${edge}, skid ${smear}: ${fmt(width * 100, 1)} cm floor`);
      row++;
    }
  }
  // Tracks: what is really drawn, read back from the faces.
  const max = 60, side = axis, texture = new THREE.Texture();
  const track = new SnowTrail(texture, max, () => 0), geo = track.mesh.geometry;
  const pos = geo.getAttribute('position'), tint = geo.getAttribute('color'), index = geo.getIndex()!;
  const drawn = () => {
    let far = 0, high = 0, faces = 0;
    if (track.mesh.visible) for (let i = geo.drawRange.start; i < Math.min(index.count, geo.drawRange.start + geo.drawRange.count); i += 3) {
      const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      if (a === b && b === c) continue;
      faces++;
      far = Math.max(far, Math.abs(pos.getZ(a) - pos.getZ(b)), Math.abs(pos.getZ(b) - pos.getZ(c)));
      for (const k of [a, b, c]) if (tint.getW(k) > 0) high = Math.max(high, pos.getY(k));
    }
    return { far, high, faces };
  };
  const ride = (from: number, to: number, secs = 0) => { for (let z = from; z <= to; z += 0.12) { track.add(at.set(0, 0, z), side, up, 0.78, 0.9, 0.17); track.update(secs); } };
  ride(0, 6);
  track.update(0.2);
  const line = drawn();
  check(line.faces > 0 && line.far < 0.5 && line.high > 0.12 && line.high < 0.36, `a furrow has raised banks (${fmt(line.high * 100, 0)} cm) in slices of at most ${fmt(line.far, 2)} m`);
  track.break();
  ride(9, 12);
  check(drawn().far < 0.5, 'leaving the snow and landing 3 m on leaves a gap, not a bridge');
  ride(40, 42);
  check(drawn().far < 0.5, 'a respawn far away never draws a line across the map');
  ride(42, 90);
  check(drawn().far < 0.5 && track.length < max && drawn().faces <= max * 16, 'a long ride reuses the same slices without joining the ends');
  track.break();
  let ends = 0;
  for (let i = 0; i < pos.count; i += 9) { let a = 0; for (let k = 0; k < 9; k++) a += tint.getW(i + k); if (a === 0 && Math.abs(pos.getZ(i) - 90) < 0.2) ends++; }
  check(ends > 0, 'the end of a line tapers to nothing');
  track.update(29);
  check(track.length > 0 && track.mesh.visible, 'desktop track remains visible for 29 seconds');
  track.update(1.1);
  check(track.length === 0 && !track.mesh.visible, 'desktop track gone after 30 seconds');
  ride(0, 3);
  track.clear();
  track.update(DT);
  check(!track.mesh.visible && drawn().faces === 0, 'a restart clears it at once');
  // A box or a drop on the right: no bank on that side.
  const half = new SnowTrail(texture, max, (p) => (p.x > 0 ? NaN : 0));
  for (let z = 0; z < 3; z += 0.12) half.add(at.set(0, 0, z), side, up, 0.78, 0.9, 0.17);
  const spot = half.mesh.geometry.getAttribute('position'), seen = half.mesh.geometry.getAttribute('color');
  let left = 0, right = 0;
  for (let i = 0; i < spot.count; i++) if (seen.getW(i) > 0) { if (spot.getX(i) > 0) right = Math.max(right, spot.getY(i)); else left = Math.max(left, spot.getY(i)); }
  check(left > 0.1 && right < 0.05, 'no bank hangs over an edge or stands in a box');
  const lumps = new SnowClumps(20);
  for (let k = 0; k < 5; k++) lumps.bank(at.set(0, 0, k), side, 0.6);
  lumps.crater(at, 0.5, 4);
  for (let k = 0; k < 29 * 60; k++) lumps.update(DT);
  let bank = 0, crater = 0;
  for (let i = 0; i < 14; i++) { const m = lumps.mesh.instanceMatrix.array, size = Math.hypot(m[i * 16], m[i * 16 + 1], m[i * 16 + 2]); if (i < 10) bank += size; else crater += size; }
  check(bank === 0 && crater > 0.2, 'loose lumps along a track go with it');
}

// =============================================================== 10. loose snow on the ground
console.log('\n# 10. Loose snow is only drawn: the ground under it, the lips and the rails stay as they were');
for (const [name, Trail, height] of [['Mountain Run', TestSlope, runHeight], ['Alpine Park', AlpinePark, parkHeight]] as const) {
  const world = newWorld(), slope = new Trail(new THREE.Scene(), world, RAPIER), bed = slope.powder, p = new THREE.Vector3();
  slope.root.updateMatrixWorld(true);
  // The ground collider is the trimesh whose points all lie on the trail's own height function.
  let best = Infinity;
  world.forEachCollider((c) => {
    if (c.shapeType() !== RAPIER.ShapeType.TriMesh) return;
    const v = c.vertices();
    if (v.length < 9000) return;
    let off = 0;
    for (let i = 0; i < v.length; i += 3) { slope.frame.worldToLocal(p.set(v[i], v[i + 1], v[i + 2])); if (Math.abs(p.x) < 39.9) off = Math.max(off, Math.abs(p.y - height(p.x, p.z))); }
    best = Math.min(best, off);
  });
  check(best < 0.002, `${name}: what you ride on is still the trail's own ground (${fmt(best * 1000, 1)} mm at most)`);
  let most = 0, deep = 0, all = 0, low = 0;
  for (let z = 10; z < 580; z += 2) for (let x = -34; x <= 34; x += 2) {
    const d = bed.at(slope.slopeToWorld(x, height(x, z), z));
    most = Math.max(most, d); low = Math.min(low, d); all++; if (d > 0.12) deep++;
  }
  check(low >= 0 && most > 0.24 && most <= POWDER.max + 1e-3 && deep / all > 0.35, `${name}: ${fmt((deep / all) * 100, 0)}% of the trail has deep snow, ${fmt(most * 100, 0)} cm at most`);
  // Rails, boxes and lips: nothing may hide them or stand in front of the landing on them.
  let metal = 0, lips = 0;
  for (const r of slope.rails) for (let t = 0; t <= 1; t += 0.05) for (const s of [-1, 0, 1]) {
    slope.frame.worldToLocal(p.lerpVectors(r.a, r.b, t)); p.x += s * (r.halfWidth + 0.3); p.y = height(p.x, p.z);
    metal = Math.max(metal, bed.at(slope.frame.localToWorld(p)));
  }
  for (const k of slope.kickers) for (let t = 0; t <= 1.1; t += 0.05) for (const s of [-1, 0, 1]) {
    slope.frame.worldToLocal(p.lerpVectors(k.start, k.lip, t)); p.x += s * k.halfWidth * 0.9; p.y = height(p.x, p.z);
    lips = Math.max(lips, bed.at(slope.frame.localToWorld(p)));
  }
  check(metal < 0.02 && lips < 0.02, `${name}: bare round every rail and box (${fmt(metal * 100, 1)} cm) and on every ramp (${fmt(lips * 100, 1)} cm)`);

  // A trench, read back from what is drawn.
  const max = 90, track = new SnowTrail(new THREE.Texture(), max, () => 0, bed, 20), geo = track.mesh.geometry, pos = geo.getAttribute('position'), tint = geo.getAttribute('color'), index = geo.getIndex()!;
  const cut = track.group.children[0] as THREE.Mesh, mouth = cut.geometry.getIndex()!;
  const travel = slope.downhill, across = new THREE.Vector3(), n = bed.up.clone(), at = new THREE.Vector3();
  across.crossVectors(n, travel).normalize();
  const press = { travel, long: 0.8, wide: 0.17, wave: 0.1, round: false };
  const lane = name === 'Alpine Park' ? -24 : 14, start = name === 'Alpine Park' ? 296 : 236;
  // On the mesh, not on the smooth height it was made from.
  const stand = (z: number) => { at.copy(slope.slopeToWorld(lane, height(lane, z), z)); bed.sample(at); return at.addScaledVector(n, bed.rise); };
  const ride = (from: number, to: number) => { for (let z = from; z <= to; z += 0.2) { track.add(stand(z), across, n, 0.2, 0.3, 0.02, 0, press); track.update(DT); } };
  const read = () => {
    let long = 0, faces = 0, holes = 0, ends = 0, wall = 0;
    if (track.mesh.visible) for (let i = geo.drawRange.start; i < Math.min(index.count, geo.drawRange.start + geo.drawRange.count); i += 3) {
      const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      if (a === b && b === c) continue;
      faces++;
      long = Math.max(long, Math.abs(pos.getZ(a) - pos.getZ(b)));
      if (a % 9 === 4 && tint.getW(a) === 0) ends++;
      if (a % 9 === 2) { bed.sample(p.set(pos.getX(a), pos.getY(a), pos.getZ(a)), 1); wall = Math.max(wall, -bed.rise); }
    }
    if (cut.visible) for (let i = 0; i < mouth.count; i += 3) if (mouth.getX(i) !== mouth.getX(i + 1)) holes++;
    return { long, faces, holes, ends, wall };
  };
  // First kicker approach: the drawn snow thins through deck height before the bare run-in.
  const runIn = name === 'Alpine Park' ? 48 : 68;
  const centre = (z: number) => {
    at.copy(slope.slopeToWorld(0, height(0, z), z));
    bed.sample(at);
    return at.addScaledVector(n, bed.rise);
  };
  const shallow = bed.at(centre(runIn));
  for (let z = runIn; z < runIn + 0.6; z += 0.2) {
    track.add(centre(z), across, n, 0.2, 0.3, 0.02, 0, press);
    track.update(DT);
  }
  check(shallow > 0.013 && shallow < 0.03 && read().holes > 0,
    `${name}: the board opens a track in ${fmt(shallow * 1000, 1)} mm of snow above the 13 mm deck`);
  const pressIn = (point: THREE.Vector3, gap: number) => bed.boardRise(p.copy(point).addScaledVector(n, gap));
  check(Math.abs(pressIn(centre(runIn), -0.02) - 0.02) < 1e-5 && pressIn(centre(runIn), 0.02) === 0
    && Math.abs(pressIn(centre(runIn - 10), -0.03) - 0.03) < 1e-5,
    `${name}: a compressed board meets the shallow and groomed floor without pulling a raised deck down`);
  check(pressIn(centre(runIn + 4), -0.02) === 0 && pressIn(stand(start + 8), -0.02) === 0,
    `${name}: bare run-ins and deep drifts keep their original pose`);
  track.clear();
  ride(start, start + 8);
  const line = read(), here = bed.at(at);
  check(line.holes > 40 && line.wall > here && line.wall < POWDER.max + 0.25, `${name}: the board cuts a trench whose banks stand ${fmt(line.wall * 100, 0)} cm over the riding surface in ${fmt(here * 100, 0)} cm of snow`);
  // The slice under the board is on the riding surface, so nothing is raised or sunk to fit.
  let under = Infinity;
  for (let i = 4; i < pos.count; i += 9) if (tint.getW(i) > 0) under = Math.min(under, p.set(pos.getX(i), pos.getY(i), pos.getZ(i)).distanceTo(at));
  check(under < 0.005, `${name}: its floor is where the board rides`);
  track.break();
  ride(start + 12, start + 16);
  check(read().long < 1.3, `${name}: a jump leaves a gap in it, not a bridge`);
  track.break();
  const ends = read().ends;
  ride(start + 16.6, start + 18);
  check(read().long < 1.3 && read().ends === ends, `${name}: a small bounce goes on in the same trench`);
  // Over a bare patch and straight back into the deep snow.
  for (let k = 0; k < 3; k++) track.add(stand(start + 18.2 + k * 0.2), across, n, 0.2, 0.3, 0.02);
  ride(start + 18.8, start + 20);
  check(read().long < 1.3, `${name}: crossing a bare patch never joins the wrong slices`);
  ride(start + 20, start + 60);
  check(read().long < 1.3 && track.length < max && read().faces <= max * 16, `${name}: a long ride reuses the same slices`);
  // Off the loose snow: on a box, in the air above it, on bare ground.
  const before = read().holes;
  check(bed.at(at.clone().addScaledVector(n, 0.5)) === 0 && bed.at(at.clone().addScaledVector(n, -3)) === 0, `${name}: anything not standing on that ground has no loose snow under it`);
  track.break();
  track.update(19);
  check(track.length > 0 && cut.visible && track.mesh.visible, name + ': touch trench remains after 19 seconds');
  track.update(1.1);
  check(before > 0 && track.length === 0 && !cut.visible && !track.mesh.visible, `${name}: touch trench closes and is gone after 20 seconds`);
  ride(start, start + 3);
  track.clear();
  track.update(DT);
  check(!cut.visible && !track.mesh.visible && read().faces === 0, `${name}: a restart closes it at once`);
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll snowball checks passed');
process.exit(failures ? 1 : 0);
