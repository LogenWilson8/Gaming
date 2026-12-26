/**
 * SEND IT rail and box lab: runs the real Rider class against rails and fun
 * boxes in Node and checks how grinds start, hold and end, and what happens
 * when you hit a feature's side. Every check prints PASS or FAIL; the script
 * exits non-zero if any fail.
 *
 *   npm run rail:lab
 *
 * "Unexplained move" is how far the rider moved in one physics step beyond
 * what their velocity explains: a teleport or snap shows up here.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

// The rider model paints its board graphic on a canvas: give Node a stub.
const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
(globalThis as Record<string, unknown>).document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => ctx }),
};

const { Rider } = await import('../src/rider/rider');
const { WIPEOUT } = await import('../src/rider/wipeout');
const { landingSnow } = await import('../src/fx/landingSnow');
const { ChaseCamera } = await import('../src/camera/chaseCamera');
type RiderT = InstanceType<typeof Rider>;
type Rail = RiderT['rails'][number];
type RideInput = { steer: number; tuck: number; brake: number; jump: boolean; grab: boolean; trick?: { x: number; y: number } | null; trickHold?: boolean };

await RAPIER.init();
const DT = 1 / 60;
const G = 9.81;
const FOOT = 0.85;
const TELEPORT = 0.08; // m: more unexplained movement than this in one step is a snap
const fmt = (n: number, d = 2) => n.toFixed(d);
let failures = 0;
function check(ok: boolean, what: string) {
  if (!ok) failures++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${what}`);
}

/** A test hill tilted `slopeDeg` downhill toward +z, with features in its frame. */
class Hill {
  world = new RAPIER.World({ x: 0, y: -G, z: 0 });
  q: THREE.Quaternion;
  rails: Rail[] = [];
  constructor(slopeDeg = 0) {
    this.world.timestep = DT;
    this.q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (slopeDeg * Math.PI) / 180);
    const c = this.w(0, -0.5, 100);
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(80, 0.5, 220).setTranslation(c.x, c.y, c.z).setRotation(this.q).setFriction(0.05));
  }
  /** Hill-frame point (x across, y up off the snow, z down the hill) to world. */
  w(x: number, y: number, z: number) {
    return new THREE.Vector3(x, y, z).applyQuaternion(this.q);
  }
  /** Hill-frame direction to world. */
  wd(x: number, y: number, z: number) {
    return new THREE.Vector3(x, y, z).applyQuaternion(this.q);
  }
  /** A fun box: `width` × `h` × `length`, starting at hill z = z0. */
  box(x: number, z0: number, width = 4, length = 16, h = 0.7) {
    const c = this.w(x, h / 2, z0 + length / 2);
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(width / 2, h / 2, length / 2).setTranslation(c.x, c.y, c.z).setRotation(this.q).setFriction(0.03));
    const r: Rail = { a: this.w(x, h, z0), b: this.w(x, h, z0 + length), halfWidth: width / 2, kind: 'box' };
    this.rails.push(r);
    return r;
  }
  /** The game's little on-ramp up to a box's start: 2.4 m long, up to height h. */
  ramp(x: number, z0: number, width = 4, h = 0.7) {
    const pts: number[] = [];
    for (const sx of [-width / 2, width / 2])
      for (const [y, z] of [[-0.1, z0 - 2.4], [-0.1, z0], [h, z0]]) pts.push(...this.w(x + sx, y, z).toArray());
    this.world.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array(pts))!.setFriction(0.03));
  }
  /** A rail whose top runs from height h0 at z0 to h1 at z0 + length (0.16 m square bar, like the game's). */
  rail(x: number, z0: number, length: number, h0: number, h1: number) {
    const a = this.w(x, h0, z0), b = this.w(x, h1, z0 + length);
    const dir = b.clone().sub(a).normalize();
    const rq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(rq);
    const c = a.clone().add(b).multiplyScalar(0.5).addScaledVector(up, -0.08);
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(0.08, 0.08, a.distanceTo(b) / 2).setTranslation(c.x, c.y, c.z).setRotation(rq).setFriction(0.02));
    const r: Rail = { a, b, halfWidth: 0.08, kind: 'rail' };
    this.rails.push(r);
    return r;
  }
}

interface Step { rollSpeed: number; t: number; p: THREE.Vector3; v: THREE.Vector3; state: string; yaw: number; pitch: number; spinVel: number; off: number | null; name: string | null; unexplained: number; grounded: boolean; metal: boolean; dive: number; sunk: number; snowball: boolean }

/**
 * Put the rider at hill-frame (x, feetY above the snow, z) moving at `speed`
 * on hill heading `headDeg` (0 = straight down the hill, + = toward +x),
 * board yaw `boardDeg` relative to that heading, plus `vy` up, and run.
 */
function ride(hill: Hill, o: { x: number; z: number; feetY: number; speed: number; headDeg: number; boardDeg?: number; vy?: number; secs: number; pitch?: number; flipVel?: number; spinVel?: number; input?: (t: number, r: RiderT) => Partial<RideInput> }) {
  const r = new Rider(new THREE.Scene(), hill.world, RAPIER);
  r.rails = hill.rails;
  const head = (o.headDeg * Math.PI) / 180;
  const vel = hill.wd(Math.sin(head), 0, Math.cos(head)).multiplyScalar(o.speed);
  vel.y += o.vy ?? 0;
  const yaw = Math.atan2(vel.x, vel.z) + ((o.boardDeg ?? 0) * Math.PI) / 180;
  const at = hill.w(o.x, o.feetY + FOOT, o.z);
  r.spawn(at, yaw);
  const onSnow = o.feetY < 0.05;
  if (onSnow) {
    // Settle onto the snow before the run.
    for (let i = 0; i < 20; i++) {
      r.prePhysics({ steer: 0, tuck: 0, brake: 0, jump: false, grab: false }, DT);
      r.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true);
      hill.world.step();
      r.postPhysics();
    }
  }
  r.rigidBody!.setLinvel({ x: vel.x, y: vel.y, z: vel.z }, true);
  const rr = r as unknown as { pitch: number; flipVel: number; spinVel: number; grind: { off: number; name: string } | null };
  const out: Step[] = [];
  let prevP = r.rigidBody!.translation();
  let prevV = new THREE.Vector3(vel.x, vel.y, vel.z);
  for (let t = 0; t < o.secs; t += DT) {
    const inp = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false, ...(o.input?.(t, r) ?? {}) };
    r.prePhysics(inp, DT);
    // Mid-trick starts are set once the rider has left the snow (takeoff resets rotation).
    if (out.length === 0 && o.pitch !== undefined) rr.pitch = o.pitch;
    if (out.length === 0 && o.flipVel !== undefined) rr.flipVel = o.flipVel;
    if (out.length === 0 && o.spinVel !== undefined) rr.spinVel = o.spinVel;
    hill.world.step();
    r.postPhysics();
    r.update(DT, 1);
    const p = r.rigidBody!.translation();
    const v = r.velocity.clone();
    const dp = new THREE.Vector3(p.x - prevP.x, p.y - prevP.y, p.z - prevP.z);
    const unexplained = Math.min(dp.clone().addScaledVector(prevV, -DT).length(), dp.clone().addScaledVector(v, -DT).length());
    // Metal = the rider's own snow contact is on a rail or box top (its onMetal flag).
    const rw = r as unknown as { grounded: boolean; onMetal: boolean; wipeoutTime: number; visual: THREE.Group; tumble: number; snowballActive: boolean; glide: THREE.Vector3 };
    out.push({ t, p: new THREE.Vector3(p.x, p.y, p.z), v, state: r.state, yaw: r.yaw - r.butter, pitch: rr.pitch, spinVel: rr.spinVel, off: rr.grind?.off ?? null, name: rr.grind?.name ?? null, unexplained,
      rollSpeed: r.rollingFall ? rw.glide.length() : -1, grounded: rw.grounded, metal: rw.grounded && rw.onMetal, dive: rw.wipeoutTime, sunk: Math.max(0, -rw.visual.position.y - rw.tumble * 0.45), snowball: rw.snowballActive });
    prevP = p;
    prevV = v;
  }
  return { out, r };
}

/** Largest one-step turn of the board (rad) and tilt change, inside a range of steps. */
const worstTurn = (out: Step[], from = 1, to = out.length) => {
  let w = 0;
  for (let i = Math.max(1, from); i < to; i++) w = Math.max(w, Math.abs(out[i].yaw - out[i - 1].yaw));
  return w;
};
const worstTilt = (out: Step[], from = 1, to = out.length) => {
  let w = 0;
  for (let i = Math.max(1, from); i < to; i++) w = Math.max(w, Math.abs(out[i].pitch - out[i - 1].pitch));
  return w;
};
const QDEG = (rad: number) => (rad * 180) / Math.PI;
const worstMove = (out: Step[]) => {
  let w = 0, at = 0;
  out.forEach((s, i) => { if (s.unexplained > w) { w = s.unexplained; at = i; } });
  if (process.env.LAB_DEBUG && w > TELEPORT) console.log('    worst at', fmt(out[at].t), out[Math.max(0, at - 1)].state, '->', out[at].state, fmt(w, 3));
  return w;
};
const firstGrind = (out: Step[]) => out.findIndex((s) => s.state === 'grind');
/** Hill-frame x of a world point. */
const hx = (hill: Hill, p: THREE.Vector3) => p.clone().applyQuaternion(hill.q.clone().invert()).x;

/** Feet height to start at, and hill-frame x, so a jump with this sideways speed comes down at `landX`. */
function aim(fallH: number, vlat: number, landX: number) {
  const tf = Math.sqrt((2 * fallH) / G);
  return landX - vlat * tf;
}

for (const slope of [0, 12]) {
  console.log(`\n=========== ${slope === 0 ? 'Flat ground' : `${slope}° slope (like the run)`} ===========`);

  // ------------------------------------------------------------ 1. slide-on rail, straight
  console.log('\n# 1. Straight slide-on rail at 8 m/s (rail rises from the snow, 14 m)');
  {
    const hill = new Hill(slope);
    hill.rail(0, 10, 14, 0.01, 0.9);
    const { out } = ride(hill, { x: 0, z: 4, feetY: 0, speed: 8, headDeg: 0, secs: 3.5 });
    const g = firstGrind(out);
    const exitI = out.findIndex((s, i) => i > g && s.state !== 'grind');
    check(g >= 0, `grind starts (at ${g >= 0 ? fmt(out[g].t) : '-'} s)`);
    check(worstMove(out) < TELEPORT, `no snap: worst unexplained move ${fmt(worstMove(out) * 100, 1)} cm`);
    check(exitI > g && out[exitI].state === 'air', `leaves the end into the air (${exitI > 0 ? out[exitI].state : '-'})`);
    if (g >= 0 && exitI > 0) console.log(`  speed in ${fmt(out[g].v.length())} m/s, out ${fmt(out[exitI].v.length())} m/s`);
  }

  // ------------------------------------------------------------ 2. diagonal jump onto a rail
  console.log('\n# 2. Jump onto a 0.6 m rail on a 20° angle, 9 m/s, coming down 12 cm off its centre');
  {
    const hill = new Hill(slope);
    hill.rail(0, 6, 14, 0.6, 0.6);
    const vlat = 9 * Math.sin((20 * Math.PI) / 180);
    const x0 = aim(0.5, vlat, 0.12);
    const { out } = ride(hill, { x: x0, z: 4, feetY: 1.1, speed: 9, headDeg: 20, secs: 2 });
    const g = firstGrind(out);
    check(g >= 0, `grind starts${g >= 0 ? ` (${out[g].name})` : ''}`);
    if (g > 0) {
      check(Math.abs(-out[g].off! - hx(hill, out[g - 1].p)) < 0.06, `grind starts where the board touched: ${fmt(hx(hill, out[g - 1].p))} m off centre → grinding ${fmt(-out[g].off!)} m off centre`);
    }
    check(worstMove(out) < TELEPORT, `no snap: worst unexplained move ${fmt(worstMove(out) * 100, 1)} cm`);
  }

  // ------------------------------------------------------------ 3. rotating onto a rail
  console.log('\n# 3. Rotated 90° onto the rail (boardslide), 8 m/s straight');
  {
    const hill = new Hill(slope);
    hill.rail(0, 6, 14, 0.6, 0.6);
    const { out } = ride(hill, { x: 0.05, z: 4, feetY: 1.0, speed: 8, headDeg: 0, boardDeg: 90, secs: 1.5 });
    const g = firstGrind(out);
    check(g >= 0 && out[g].name === 'Boardslide', `boardslide starts (${g >= 0 ? out[g].name : 'no grind'})`);
    check(worstMove(out) < TELEPORT, `no snap: worst unexplained move ${fmt(worstMove(out) * 100, 1)} cm`);
  }

  // ------------------------------------------------------------ 4. box top, off centre
  console.log('\n# 4. Land on a 4 m box top 1.3 m off its centre line, 8 m/s straight');
  {
    const hill = new Hill(slope);
    hill.box(0, 6);
    const { out } = ride(hill, { x: 1.3, z: 4, feetY: 1.4, speed: 8, headDeg: 0, secs: 1.5 });
    const g = firstGrind(out);
    check(g >= 0, 'slide starts on the box top');
    if (g >= 0) {
      check(Math.abs(-out[g].off! - 1.3) < 0.08, `keeps its line: ${fmt(-out[g].off!)} m off centre at entry (not moved to 0)`);
      const later = out[Math.min(out.length - 1, g + 40)];
      check(later.off !== null && Math.abs(-later.off - 1.3) < 0.15, `still on that line 0.66 s later: ${later.off !== null ? fmt(-later.off) : '-'} m off centre`);
    }
    check(worstMove(out) < TELEPORT, `no snap: worst unexplained move ${fmt(worstMove(out) * 100, 1)} cm`);
  }

  // ------------------------------------------------------------ 5. box top with sideways drift
  console.log('\n# 5. Land on the box drifting sideways (15° angle, 1 m off centre): slide off its edge');
  {
    const hill = new Hill(slope);
    hill.box(0, 6);
    const { out } = ride(hill, { x: 0.7, z: 4, feetY: 1.4, speed: 9, headDeg: 15, secs: 2.5 });
    const g = firstGrind(out);
    const exitI = out.findIndex((s, i) => i > g && s.state !== 'grind');
    check(g >= 0, 'slide starts on the box top');
    check(exitI > g && Math.abs(hx(hill, out[exitI].p)) > 2, `slides off the side edge (x ${exitI > 0 ? fmt(hx(hill, out[exitI].p)) : '-'} m) instead of being held on`);
    check(worstMove(out) < TELEPORT, `no snap: worst unexplained move ${fmt(worstMove(out) * 100, 1)} cm`);
  }

  // ------------------------------------------------------------ 6. box side, small hop (the old teleport)
  console.log('\n# 6. Hop into the side of a 4 m box (feet below its top): the old teleport case');
  // Pop times keep the feet below the top at the side (since the arcade pop, a
  // later hop at 20° clears the 0.6 m box and lands on top, which is a real grind).
  for (const [ang, sp, pop] of [[35, 9, 0.35], [60, 7, 0.45], [20, 10, 0.15]] as const) {
    const hill = new Hill(slope);
    hill.box(0, 20);
    const z0 = 24 - 5 / Math.tan((ang * Math.PI) / 180);
    const { out } = ride(hill, { x: -5, z: z0, feetY: 0, speed: sp, headDeg: ang, secs: 2.5, input: (t) => ({ jump: t > pop - 0.25 && t < pop }) });
    const grinds = out.filter((s) => s.state === 'grind').length;
    // Inside the box's footprint while below its top = went through or onto its side.
    const inside = out.some((s) => {
      const loc = s.p.clone().applyQuaternion(hill.q.clone().invert());
      return loc.y - FOOT < 0.6 && Math.abs(loc.x) < 2 + 0.35 - 0.06 && loc.z > 20 && loc.z < 36;
    }) ? 1 : 0;
    const outcome = out.some((s) => s.state === 'bail') ? 'knocked down' : 'bumped off';
    check(grinds === 0 && inside === 0 && worstMove(out) < TELEPORT, `${ang}° at ${sp} m/s: no grind (${grinds} steps), never inside the box, worst move ${fmt(worstMove(out) * 100, 1)} cm → ${outcome}`);
  }

  // ------------------------------------------------------------ 7. box side on the snow, speeds × angles
  console.log('\n# 7. Ride into the side of the box on the snow (speed × angle)');
  for (const ang of [20, 45, 80]) {
    const row: string[] = [];
    let ok = true;
    for (const sp of [3, 6, 9, 12]) {
      const hill = new Hill(slope);
      hill.box(0, 20, 4, 30);
      const z0 = 30 - 4 / Math.tan((ang * Math.PI) / 180);
      const { out } = ride(hill, { x: -4, z: z0, feetY: 0, speed: sp, headDeg: ang, secs: 2 });
      const grinds = out.filter((s) => s.state === 'grind').length;
      const bailed = out.some((s) => s.state === 'bail');
      const minGap = Math.min(...out.map((s) => Math.abs(hx(hill, s.p)) - 2));
      if (grinds > 0 || worstMove(out) > TELEPORT || minGap < 0.25) ok = false;
      const vIn = sp * Math.sin((ang * Math.PI) / 180);
      row.push(`${sp} m/s (${fmt(vIn, 1)} into it): ${bailed ? 'down' : 'bump'}`);
    }
    check(ok, `${ang}°: ${row.join(', ')}`);
  }

  // ------------------------------------------------------------ 8. rail side hit
  console.log('\n# 8. Ride into the side of a 0.6 m rail on the snow, 45°, 5 and 10 m/s');
  for (const sp of [5, 10]) {
    const hill = new Hill(slope);
    hill.rail(0, 10, 14, 0.6, 0.6);
    const { out } = ride(hill, { x: -3, z: 17 - 3, feetY: 0, speed: sp, headDeg: 45, secs: 1.5 });
    const grinds = out.filter((s) => s.state === 'grind').length;
    const bailed = out.some((s) => s.state === 'bail');
    check(grinds === 0 && worstMove(out) < TELEPORT, `${sp} m/s: no grind, worst move ${fmt(worstMove(out) * 100, 1)} cm → ${bailed ? 'knocked down' : 'bumped off'}`);
  }

  // ------------------------------------------------------------ 9. failed trick onto a rail
  console.log('\n# 9. Come down on the rail mid-flip (upside down)');
  {
    const hill = new Hill(slope);
    hill.rail(0, 6, 14, 0.6, 0.6);
    const { out } = ride(hill, { x: 0, z: 4, feetY: 0.9, speed: 8, headDeg: 0, secs: 1.5, pitch: Math.PI, flipVel: 0 });
    check(out.some((s) => s.state === 'bail') && !out.some((s) => s.state === 'grind'), 'bails, no grind');
    check(worstMove(out) < TELEPORT, `no snap: worst unexplained move ${fmt(worstMove(out) * 100, 1)} cm`);
  }

  // ------------------------------------------------------------ 10. pop off mid-grind
  console.log('\n# 10. Pop off a box halfway, steering right');
  {
    const hill = new Hill(slope);
    hill.box(0, 6, 4, 16);
    const { out } = ride(hill, { x: 0, z: 4, feetY: 1.4, speed: 8, headDeg: 0, secs: 2.5, input: (t) => ({ jump: t > 0.6 && t < 0.9, steer: t > 0.85 && t < 0.95 ? 1 : 0 }) });
    const g = firstGrind(out);
    const exitI = out.findIndex((s, i) => i > g && s.state !== 'grind');
    check(g >= 0 && exitI > g && out[exitI].state === 'air' && out[exitI].v.y > 1, `pops off into the air (vy ${exitI > 0 ? fmt(out[exitI].v.y) : '-'} m/s)`);
    check(worstMove(out) < TELEPORT, `no snap: worst unexplained move ${fmt(worstMove(out) * 100, 1)} cm`);
  }

  // ------------------------------------------------------------ 11. repeated features
  console.log('\n# 11. Two slide-on rails in a row (repeat entries and exits)');
  {
    const hill = new Hill(slope);
    hill.rail(0, 10, 12, 0.01, 0.6);
    hill.rail(0, 40, 12, 0.01, 0.6);
    const { out } = ride(hill, { x: 0, z: 4, feetY: 0, speed: 9, headDeg: 0, secs: 7, input: () => ({ tuck: 0.6 }) });
    let entries = 0;
    for (let i = 1; i < out.length; i++) if (out[i].state === 'grind' && out[i - 1].state !== 'grind') entries++;
    check(entries === 2, `two separate grinds (${entries})`);
    check(worstMove(out) < TELEPORT, `no snap or jitter: worst unexplained move ${fmt(worstMove(out) * 100, 1)} cm`);
  }

  // ------------------------------------------------------------ 13. spin onto a rail
  console.log('\n# 13. Land on a rail mid-spin (spinning 7 rad/s) and slightly tilted (0.4 rad)');
  {
    const hill = new Hill(slope);
    hill.rail(0, 6, 14, 0.6, 0.6);
    const { out } = ride(hill, { x: 0, z: 4, feetY: 1.0, speed: 8, headDeg: 0, boardDeg: 40, secs: 1.6, spinVel: 7, pitch: 0.4 });
    const g = firstGrind(out);
    check(g >= 0, 'grind starts');
    if (g > 0) {
      const turn = worstTurn(out, g, g + 40), tilt = worstTilt(out, g, g + 40);
      check(turn < 0.2 && tilt < 0.12, `no snap on the rail: biggest turn ${fmt(QDEG(turn), 1)}°/step, tilt ${fmt(QDEG(tilt), 1)}°/step`);
      const end = out[Math.min(out.length - 1, g + 50)];
      const rel = Math.abs(((QDEG(end.yaw) % 90) + 90) % 90);
      check(end.state === 'grind' && (rel < 4 || rel > 86), `spin carries on and settles on a clean way to sit (${fmt(rel, 1)}° off a quarter), ${end.name}`);
    }
  }

  // ------------------------------------------------------------ 14. spin on a box
  console.log('\n# 14. Hold a hard sideways push on a long box: the board keeps going round, then settles');
  {
    const hill = new Hill(slope);
    hill.box(0, 6, 4, 24);
    const { out } = ride(hill, { x: 0, z: 4, feetY: 1.4, speed: 9, headDeg: 0, secs: 2.2, input: (t) => ({ steer: t > 0.5 && t < 1.05 ? 1 : 0 }) });
    const g = firstGrind(out);
    const names = [...new Set(out.map((s) => s.name).filter(Boolean))];
    const big = names.find((n) => /^(180|270|360|450|540) to /.test(n!));
    check(g >= 0 && !!big, `rail spin happens: ${names.join(' → ')}`);
    check(worstTurn(out, g) < 0.3, `smooth turn: biggest ${fmt(QDEG(worstTurn(out, g)), 1)}°/step`);
    const last = out[out.length - 1];
    check(last.state === 'grind', `still grinding after it (${last.state}), speed ${fmt(last.v.length())} m/s`);
    check(worstMove(out) < TELEPORT, `no snap: worst unexplained move ${fmt(worstMove(out) * 100, 1)} cm`);
  }

  // ------------------------------------------------------------ 15. spin off the end
  console.log('\n# 15. Start spinning near the end of a box: the spin carries into the air and lands');
  {
    const hill = new Hill(slope);
    hill.box(0, 6, 4, 12);
    const { out } = ride(hill, { x: 0, z: 4, feetY: 1.4, speed: 9, headDeg: 0, secs: 3, input: (t, r) => ({ steer: r.state === 'grind' && t > 1.0 ? 1 : 0 }) });
    const exitI = out.findIndex((s, i) => i > 0 && out[i - 1].state === 'grind' && s.state !== 'grind');
    check(exitI > 0 && out[exitI].state === 'air' && Math.abs(out[exitI].spinVel) > 1.5, `leaves the box still spinning (${exitI > 0 ? fmt(out[exitI].spinVel) : '-'} rad/s)`);
    check(exitI > 0 && worstTurn(out, exitI - 3, exitI + 3) < 0.3, 'no orientation reset at the end of the box');
    const after = out.slice(exitI + 1);
    const landed = after.find((s) => s.state === 'ride' || s.state === 'bail');
    check(!!landed && landed.state === 'ride', `lands riding (${landed?.state ?? 'still in the air'})`);
  }

  // ------------------------------------------------------------ 16. swipes on a box
  console.log('\n# 16. Swipes on a box: sideways = quarter turn, held = keep going; up held = nose press');
  {
    const run = (inp: (i: number) => Partial<RideInput>) => {
      const hill = new Hill(slope);
      hill.box(0, 6, 4, 24);
      return ride(hill, { x: 0, z: 4, feetY: 1.4, speed: 9, headDeg: 0, secs: 2, input: (t) => inp(Math.round(t * 60)) });
    };
    const names = (out: Step[]) => out.map((s) => s.name).filter((n, i, all) => n && n !== all[i - 1]).join(' → ');
    const a = run((i) => ({ trick: i === 40 ? { x: 1, y: 0 } : null, trickHold: i >= 40 && i < 43 }));
    check(names(a.out) === '50-50 → Boardslide' && worstTurn(a.out) < 0.3, `quick swipe right: ${names(a.out)}`);
    const b = run((i) => ({ trick: i === 40 ? { x: -1, y: 0 } : null, trickHold: i >= 40 && i < 80 }));
    check(/(180|270|360) to /.test(names(b.out)), `swipe left and hold: ${names(b.out)}`);
    const c = run((i) => ({ trick: i === 40 ? { x: 0, y: -1 } : null, trickHold: i >= 40 && i < 80 }));
    check(names(c.out) === '50-50 → Nose press → 50-50', `swipe up and hold: ${names(c.out)}`);
  }

  // ------------------------------------------------------------ 17. the new stick controls on a box
  console.log('\n# 17. Stick controls on a box: a flick turns a quarter (once), a butter onto it keeps its angle');
  {
    const hill = new Hill(slope);
    hill.box(0, 6, 4, 24);
    const names = (out: Step[]) => out.map((s) => s.name).filter((n, i, all) => n && n !== all[i - 1]).join(' → ');
    const a = ride(hill, { x: 0, z: 4, feetY: 1.4, speed: 9, headDeg: 0, secs: 2, input: (t) => {
      const i = Math.round(t * 60);
      return { steer: i >= 40 && i < 44 ? 1 : 0 };
    } });
    check(names(a.out) === '50-50 → Boardslide' && worstTurn(a.out) < 0.3, `flick the stick right on the box: ${names(a.out)}`);
    const hill2 = new Hill(slope);
    hill2.box(0, 10);
    hill2.ramp(0, 10);
    // Holding JUMP on snow no longer butters (only DRIFT does), so the ride goes straight up the ramp.
    const b = ride(hill2, { x: 0, z: 2, feetY: 0, speed: 8, headDeg: 0, secs: 2.4, input: (t) => ({ jump: t < 2.2, steer: 0 }) });
    const g = firstGrind(b.out);
    check(g >= 0 && worstMove(b.out) < TELEPORT && worstTurn(b.out, g) < 0.3,
      `hold JUMP up the on-ramp onto the box (no ground butter): ${names(b.out) || 'no grind'}, worst move ${fmt(worstMove(b.out) * 100, 1)} cm`);
  }

  // ------------------------------------------------------------ 12. ride up the on-ramp onto a box
  console.log('\n# 12. Ride up the on-ramp onto a box, 8 m/s, 0.8 m off centre');
  {
    const hill = new Hill(slope);
    hill.box(0, 10);
    hill.ramp(0, 10);
    const { out } = ride(hill, { x: 0.8, z: 2, feetY: 0, speed: 8, headDeg: 0, secs: 2 });
    const g = firstGrind(out);
    check(g >= 0, 'slide starts on the box top');
    if (g >= 0) check(Math.abs(-out[g].off! - 0.8) < 0.08, `keeps its line: ${fmt(-out[g].off!)} m off centre`);
    check(worstMove(out) < TELEPORT, `no snap: worst unexplained move ${fmt(worstMove(out) * 100, 1)} cm`);
  }
  // ------------------------------------------------------------ 18. wipeouts: metal vs snow
  console.log('\n# 18. Wipeouts: no snow glide, snowball or sink on rail or box metal; snow bails roll');
  const metalBail = (feat: 'rail' | 'box') => {
    const hill = new Hill(slope);
    if (feat === 'rail') hill.rail(0, 6, 14, 0.6, 0.6);
    else hill.box(0, 6, 4, 14);
    // Upside down, coming down on the top: the bail starts in the air and lands on metal.
    return ride(hill, { x: 0, z: feat === 'box' ? 6 : 4, feetY: 1.0, speed: 8, headDeg: 0, secs: 3, pitch: Math.PI, flipVel: 0 }).out;
  };
  for (const feat of ['rail', 'box'] as const) {
    const out = metalBail(feat);
    const metal = out.filter((s) => s.metal);
    const metalDive = metal.filter((s) => s.dive > 0).length;
    const metalSink = metal.filter((s) => s.sunk > 0.002).length;
    const metalBall = metal.filter((s) => s.snowball).length;
    // In the air: no glide or snowball, and the sink never goes down further (a fade-out is fine).
    const airFx = out.filter((s, i) => !s.grounded && (s.dive > 0 || s.snowball || (i > 0 && s.sunk > out[i - 1].sunk + 1e-6))).length;
    check(out.some((s) => s.state === 'bail') && metal.length > 0, `${feat} bail: bails and lands on the ${feat} top (${metal.length} steps on metal)`);
    check(metalDive + metalSink + metalBall === 0 && airFx === 0,
      `${feat} bail: no snow glide (${metalDive}), sink (${metalSink}) or snowball (${metalBall}) on metal, none in the air (${airFx})`);
    check(worstMove(out) < TELEPORT, `${feat} bail: no snap, worst unexplained move ${fmt(worstMove(out) * 100, 1)} cm`);
  }
  {
    // Normal snow bail: hit the side of a box on the snow at speed. The snow effects must still happen.
    const hill = new Hill(slope);
    hill.box(0, 20, 4, 30);
    const ang = 80, sp = 12;
    const z0 = 30 - 4 / Math.tan((ang * Math.PI) / 180);
    const { out } = ride(hill, { x: -4, z: z0, feetY: 0, speed: sp, headDeg: ang, secs: 4 });
    const bails = out.some((s) => s.state === 'bail');
    const dives = out.filter((s) => s.grounded && s.dive > 0).length;
    check(bails && dives > 0, `snow bail keeps its glide on the snow: ${dives} glide steps`);
  }

  // ------------------------------------------------------------ 19. landing style on metal
  console.log('\n# 19. A snow landing style never plays on a rail or box');
  for (const feat of ['rail', 'box'] as const) {
    const hill = new Hill(slope);
    if (feat === 'rail') hill.rail(0, 6, 14, 0.6, 0.6);
    else hill.box(0, 6, 4, 14);
    let grinds = 0, kept = 0, started = 0;
    ride(hill, { x: 0, z: 6, feetY: 1.0, speed: 8, headDeg: 0, secs: 1.2, input: (_t, r) => {
      const s = r as unknown as { state: string; onMetal: boolean; landStyleT: number; landBig: boolean; landSketchy: boolean; startLandStyle(l: string, p: boolean, i: number, a: number): void };
      if (s.state === 'grind') {
        // The style planted on the step before must be gone.
        if (grinds++ && (s.landStyleT >= 0 || s.landBig || s.landSketchy)) kept++;
        // A touchdown on metal starts no style.
        const metal = s.onMetal;
        s.onMetal = true;
        s.startLandStyle('sketchy', false, 8, 1.2);
        s.onMetal = metal;
        if (s.landStyleT >= 0 || s.landBig || s.landSketchy) started++;
        s.landStyleT = 0.1;
        s.landBig = s.landSketchy = true;
      }
      return {};
    } });
    check(grinds > 10 && kept === 0 && started === 0, `${feat}: style kept on ${kept} and started on ${started} of ${grinds} steps`);
  }
  {
    // The touchdown spray, for all three styles, on snow and on a rail, box or rock.
    let puffs = 0;
    const spray = { emit: () => { puffs++; } } as never;
    const land = (snowContact: boolean, landBig: boolean, landSketchy: boolean) => {
      puffs = 0;
      landingSnow({ snowContact, landBig, landSketchy, position: new THREE.Vector3(), groundNormal: new THREE.Vector3(0, 1, 0), physicsAirVelocity: new THREE.Vector3(0, -4, 10), across: new THREE.Vector3(1, 0, 0) }, spray, 6);
      return puffs;
    };
    const styles = [[false, false], [true, false], [false, true]] as const;
    check(styles.every(([b, k]) => land(true, b, k) > 0 && land(false, b, k) === 0), 'touchdown throws snow on snow, and none on a rail, a box or a rock');
  }
  console.log('\n# 20. Flip catches at real rail contact');
  // Seed the final airborne step, after takeoff resets rotation. Rapier supplies
  // the approach, contact and ride-out. No calls to the catch classifier.
  function drop(deg: number, rate: number, board = 0, spin = 0, box = false, x = 0.12, speed = 8) {
    const hill = new Hill(slope);
    if (box) hill.box(0, 6, 4, 14, 0.6);
    else hill.rail(0, 6, 14, 0.6, 0.6);
    return ride(hill, { x, z: 8, feetY: 0.72, vy: -3, speed, headDeg: 0, boardDeg: board, secs: 0.4,
      input: (t, r) => {
        if (t === DT) {
          const a = r as unknown as { pitch: number; flipAccum: number; flipVel: number; spinVel: number; switchTakeoff: boolean };
          a.flipAccum = deg * Math.PI / 180;
          a.pitch = a.switchTakeoff ? -a.flipAccum : a.flipAccum;
          a.flipVel = rate;
          a.spinVel = spin;
        }
        return {};
      } }).out;
  }
  for (const sign of [1, -1]) {
    const out = drop(sign * 360, sign * 3.01);
    check(out[0].state === 'air' && firstGrind(out) === 1, `${sign * 360}° at 3.01 rad/s: ${out[0].state} -> ${out[1].state}`);
  }
  const angle = slope * Math.PI / 180;
  const downhill = new THREE.Vector3(0, -Math.sin(angle), Math.cos(angle));
  for (const [box, deg, rate] of [[false, 335.34, 4.84], [true, 374.18, 6.054]] as const) {
    for (const sign of [1, -1]) for (const board of [0, 180]) {
      const out = drop(sign * deg, sign * rate, board, 0, box, 0.06, 17);
      const s = out[1];
      check(firstGrind(out) === 1 && s.v.dot(downhill) > 15 && Math.abs(s.p.x - 0.06) < 0.01
        && worstMove(out) < TELEPORT && worstTilt(out, 2) < 0.1 && Math.abs(out[5].pitch) < Math.abs(s.pitch)
        && Math.abs(out[5].yaw - s.yaw) < 0.01,
        `${box ? 'box' : 'rail'} ${sign * deg}° at ${sign * rate}, yaw ${board}°: settles without spin or snap`);
    }
  }
  for (const [deg, rate, board, spin, name] of [
    [345, 4, 0, 0, '50-50'], [-345, -4, 180, 0, 'Switch 50-50'],
    [720, 3.2, 0, 0, '50-50'], [-720, -3.2, 90, -3, 'Boardslide'],
    [330, 2, 0, 0, '50-50'],
  ] as const) {
    const out = drop(deg, rate, board, spin);
    const s = out[1];
    const speed = s.v.dot(downhill);
    check(s.name === name && out.at(-1)?.state === 'grind' && (!spin || out[2].yaw > s.yaw),
      `${deg}° at ${rate}: ${s.name}, yaw step ${fmt(out[2].yaw - s.yaw, 3)}`);
    check(s.state === 'grind' && speed > 7 && Math.abs(s.p.x - 0.12) < 0.01 && worstMove(out) < TELEPORT && worstTilt(out, 2) < 0.1,
      `along ${fmt(speed)} m/s, x ${fmt(s.p.x)}, unexplained ${fmt(worstMove(out), 3)} m, tilt step ${fmt(worstTilt(out, 2), 3)}`);
  }
  for (const [deg, rate] of [[180, 0], [285, 3.2], [375, 4], [360, 6.8], [540, 3.2], [10, 3.1]]) {
    const s = drop(deg, rate)[1];
    check(s.state === 'bail', `${deg}° at ${rate} rad/s: ${s.state}`);
  }
  check(drop(360, 3, 0, 0, true)[1].state === 'grind' && drop(360, 3.01, 0, 0, true)[1].state === 'grind',
    'a level box catch survives residual flip speed across 3 rad/s');
  for (const [deg, rate] of [[180, 0], [285, 3.2], [375, 4], [360, 6.8], [540, 3.2], [10, 3.1]]) {
    check(drop(deg, rate, 0, 0, true)[1].state === 'bail', `box rejects ${deg}° at ${rate} rad/s`);
  }

  console.log('\n# 21. Descending near misses with the existing magnet');
  for (const x of [0.45, 0.8]) {
    const hill = new Hill(slope);
    hill.rail(0, 6, 14, 0.6, 0.6);
    const { out } = ride(hill, { x, z: 8, feetY: 1.25, vy: -2, speed: 8, headDeg: 0, secs: 0.6 });
    const i = firstGrind(out);
    check(x < 0.6 ? i > 0 && out[i].p.x > 0.1 && worstMove(out) < TELEPORT : i < 0,
      `x ${x}: ${i < 0 ? 'miss' : 'catch at ' + fmt(out[i].p.x, 3) + ' m'}`);
  }
  {
    const hill = new Hill(slope);
    hill.rail(0, 6, 14, 0.6, 0.6);
    const { out } = ride(hill, { x: -0.65, z: 8, feetY: 0.4, speed: 9, headDeg: 55, secs: 0.5, pitch: 2 * Math.PI, flipVel: 3.1 });
    check(firstGrind(out) < 0 && out.some(s => s.state === 'bail') && worstMove(out) < TELEPORT,
      'below-top airborne side strike bails without a catch or snap');
  }

  console.log('\n# 22. Full stick-driven flips, no seeded rotation');
  for (const direction of [1, -1]) {
    const hill = new Hill(slope);
    hill.rail(0, 6, 20, 0.6, 0.6);
    let rate = 0, pitch = 0;
    const { out } = ride(hill, { x: 0.12, z: 2, feetY: 0.9, vy: 6.4, speed: 8, headDeg: 0, secs: 1.6,
      input: (t, r) => {
        if (r.state === 'air') {
          const a = r as unknown as { pitch: number; flipVel: number };
          rate = a.flipVel;
          pitch = QDEG(a.pitch);
        }
        return t > 0 && t < 0.55 ? (direction > 0 ? { tuck: 1 } : { brake: 1 }) : {};
      } });
    check(direction * rate > 3 && Math.abs(direction * pitch - 360) < 15 && out.at(-1)?.state === 'grind',
      `stick: ${fmt(pitch)}° at ${fmt(rate)} rad/s -> ${out.at(-1)?.state}`);
  }
  console.log('\n# 23. Short, released flips near 58 km/h');
  for (const direction of [1, -1]) for (const vy of [4.8, 6, 6.2]) {
    const hill = new Hill(slope);
    hill.rail(0, 6, 32, 0.6, 0.6);
    let rate = 0, pitch = 0;
    const { out } = ride(hill, { x: 0.12, z: 2, feetY: 0.9, vy, speed: slope ? 14.9 : 16.3,
      headDeg: 0, secs: 1.6, input: (t, r) => {
        if (r.state === 'air') {
          rate = (r as unknown as { flipVel: number }).flipVel;
          pitch = QDEG(r.pitch);
        }
        return t > 0 && t < 0.55 ? (direction > 0 ? { tuck: 1 } : { brake: 1 }) : {};
      } });
    const i = firstGrind(out);
    const speed = i < 0 ? 0 : out[i].v.dot(downhill);
    check(i > 0 && out.at(-1)?.state === 'grind' && speed > 12 && worstMove(out) < TELEPORT
      && Math.abs(direction * pitch - 360) < 20,
      `pop ${vy}: ${fmt(pitch)}° at ${fmt(rate)} rad/s -> ${out.at(-1)?.state}, along ${fmt(speed)} m/s, unexplained ${fmt(worstMove(out), 3)} m`);
  }
  console.log('\n# 24. Ground jumps onto Alpine level/down rails and Mountain ride-on rails');
  for (const direction of [1, -1]) for (const charge of [0.45, 0.65]) for (const hold of [0.55, 1.05, 1.6]) {
    for (const approach of [12, 15, 17]) for (const [length, front, back] of [[12, 0.5, 0.5], [14, 0.55, 0.15], [14, -0.07, 0.9]]) {
      // Keep a controlled short jump as the negative case on the level rail.
      if (charge < 0.5 && (approach !== 15 || length !== 12)) continue;
      const hill = new Hill(slope);
      hill.rail(0, charge * approach + 10, length, front, back);
      let rate = 0, pitch = 0;
      const { out } = ride(hill, { x: 0.06, z: 0, feetY: 0, speed: approach, headDeg: 0, secs: 5.5,
        input: (t, r) => {
          if (r.state === 'air' && t < 1.8) {
            rate = (r as unknown as { flipVel: number }).flipVel;
            pitch = QDEG(r.pitch);
          }
          const flip = t > charge + 0.035 && t < charge + hold;
          return { jump: t < charge, tuck: flip && direction > 0 ? 1 : 0, brake: flip && direction < 0 ? 1 : 0 };
        } });
      const i = firstGrind(out);
      const ball = out.filter(s => s.snowball);
      // A missed catch can scrub almost all of the approach speed on metal.
      // Require the same rolling recovery, and check snow cover independently.
      const roll = out.filter(s => s.dive > 0 && s.rollSpeed >= 0);
      const packed = roll.length && roll[0].rollSpeed >= WIPEOUT.packSpeed;
      const speed = i >= 0 ? out[i].v.dot(downhill) : 0;
      const ok = charge > 0.5
        ? i > 0 && speed > approach * 0.7 && out.every(s => s.state !== 'bail') && worstMove(out) < TELEPORT
        : i < 0 && out.some(s => s.state === 'bail') && roll.length > 30 && roll.every(s => s.grounded && !s.metal)
          && ball.length === (packed ? roll.length : 0) && worstMove(out) < TELEPORT;
      check(ok && out.at(-1)?.state === 'ride',
        `${front}→${back} m, ${approach} m/s, charge ${charge}, hold ${hold}: ${fmt(pitch)}° at ${fmt(rate)} rad/s, grind ${fmt(speed)} m/s, spill ${fmt(roll[0]?.rollSpeed ?? 0)} m/s for ${roll.length} steps, snowball ${ball.length} steps, end ${out.at(-1)?.state}, max delta ${fmt(worstMove(out), 3)} m`);
      hill.world.free();
    }
  }

  console.log('\n# 24b. A spin held through the jump settles along a rail or box whose end is level with the snow');
  for (const [kind, length] of [['rail', 14], ['box', 16]] as const) for (const side of [1, -1]) {
    const bad: string[] = [];
    let turned = 0, worst = 0, tries = 0;
    for (const approach of [9, 12, 15]) for (const gap of [3, 5, 7]) for (const from of [0.58, 0.63]) {
      const hill = new Hill(slope), z0 = 0.65 * approach + gap;
      if (kind === 'rail') hill.rail(0, z0, length, 0.55, 0.15); else hill.box(0, z0, 3, length, 0.35);
      const { out } = ride(hill, { x: 0.05, z: 0, feetY: 0, speed: approach, headDeg: 0, secs: 4,
        input: (t, r) => ({ jump: t < 0.65, steer: t > from && r.state !== 'grind' && t < 2 ? side : 0 }) });
      const i = firstGrind(out);
      if (i > 0) {
        tries++;
        const off = Math.abs(QDEG(Math.atan(Math.tan(out[i].yaw))));
        worst = Math.max(worst, off);
        if (Math.abs(QDEG(out[i - 1].yaw)) > 90) turned++;
        if (off > 30 || out.some((q) => q.state === 'bail') || worstMove(out) > TELEPORT) bad.push(`${approach} m/s, ${gap} m, from ${from} s: ${fmt(off, 0)}° off`);
      }
      hill.world.free();
    }
    check(tries >= 12 && turned >= 12 && !bad.length, `${kind}, ${side > 0 ? 'right' : 'left'}: ${tries} caught, ${turned} turned past 90°, at most ${fmt(worst, 0)}° off along it${bad.length ? `. Failed: ${bad.join('; ')}` : ''}`);
  }
  console.log('\n# 25. Rail and box shots: Cinematic only, eased, clear, and home again');
  {
    const clock = performance.now;
    performance.now = () => 0; // hold the hand-held sway still
    const at = new THREE.Vector3(), was = new THREE.Vector3(), line = new THREE.Vector3(), rel = new THREE.Vector3();
    for (const kind of ['rail', 'box'] as const) for (const [name, x, headDeg, spinVel, flipped, drag] of [
      ['straight', 0, 0, 0, false, false], ['from the left', aim(0.9, 2.5, 0), 13, 0, false, false], ['from the right', aim(0.9, -2.5, 0), -13, 0, false, false],
      ['spinning', 0, 0, 5, false, false], ['line drawn uphill', 0, 0, 0, true, false], ['miss', 3.4, 0, 0, false, false], ['camera dragged', 0, 0, 0, false, true],
    ] as const) for (const dynamic of [0, 1]) {
      const hill = new Hill(slope);
      const made = kind === 'rail' ? hill.rail(0, 6, 14, 0.6, 0.6) : hill.box(0, 6, 3.6, 14, 0.6);
      if (flipped) [made.a, made.b] = [made.b, made.a];
      const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
      let rider: RiderT | null = null;
      const cast = (from: THREE.Vector3, dir: THREE.Vector3, far: number) => {
        ray.origin = { x: from.x, y: from.y, z: from.z };
        ray.dir = { x: dir.x, y: dir.y, z: dir.z };
        return hill.world.castRay(ray, far, true, undefined, undefined, undefined, rider?.rigidBody ?? undefined)?.timeOfImpact ?? null;
      };
      const down = new THREE.Vector3(0, -1, 0);
      const groundAt = (p: THREE.Vector3) => { const d = cast(p.clone().setY(p.y + 30), down, 80); return d === null ? null : p.y + 30 - d; };
      const sight = (a: THREE.Vector3, b: THREE.Vector3) => cast(a, b.clone().sub(a).normalize(), a.distanceTo(b)) ?? a.distanceTo(b);
      const lens = new THREE.PerspectiveCamera(60, 844 / 390, 0.15, 500), other = lens.clone();
      const chase = new ChaseCamera(lens, groundAt), plain = new ChaseCamera(other, groundAt);
      chase.dynamic = plain.dynamic = dynamic;
      chase.clearance = plain.clearance = sight;
      // The same rider with no word of the rail: the shot without this section's framing.
      let blind: RiderT;
      let grinds = 0, early = 0, most = 0, step = 0, jerk = 0, stepWas = 0, angle = 0, blocked = 0, off = 0, since = -1, home = Infinity, side = 0, back = 0, up = 0, zoom = 0;
      ride(hill, { x, z: 1.5, feetY: 1.5, speed: 11, headDeg, spinVel, secs: 4.5, input: (_t, r) => {
        if (!rider) { rider = r; blind = new Proxy(r, { get: (o, k) => (k === 'grindRail' ? null : Reflect.get(o, k, o)) }); return {}; }
        if (drag && r.state === 'grind' && grinds > 10) { chase.look(0.02, 0); plain.look(0.02, 0); }
        const fov = lens.fov - other.fov;
        chase.update(DT, r); plain.update(DT, blind);
        lens.updateMatrixWorld();
        const gap = lens.position.distanceTo(other.position) + Math.abs(lens.fov - other.fov) + Math.abs(lens.quaternion.x - other.quaternion.x)
          + Math.abs(lens.quaternion.y - other.quaternion.y) + Math.abs(lens.quaternion.z - other.quaternion.z) + Math.abs(lens.quaternion.w - other.quaternion.w);
        most = Math.max(most, gap);
        rel.subVectors(lens.position, other.position);
        const move = rel.distanceTo(was);
        step = Math.max(step, move); jerk = Math.max(jerk, Math.abs(move - stepWas)); stepWas = move; was.copy(rel);
        zoom = Math.max(zoom, Math.abs(lens.fov - other.fov - fov));
        const body = r.renderPosition;
        if (r.state === 'grind') {
          grinds++; since = 0;
          line.copy(r.grindDir!).setY(0).normalize();
          side = Math.abs(rel.x * line.z - rel.z * line.x); back = -rel.dot(line); up = rel.y;
          at.subVectors(lens.position, body);
          angle = Math.max(angle, QDEG(Math.abs(Math.atan2(at.x * line.z - at.z * line.x, -at.dot(line)))));
        } else if (grinds) since++;
        else early = Math.max(early, gap);
        if (since === 120) home = rel.length(); // metres, not the mixed gap above
        if (grinds) {
          if (sight(body, lens.position) < body.distanceTo(lens.position) - 0.06) blocked++;
          for (const h of [-0.85, 0.75]) { at.copy(body); at.y += h; at.project(lens); if (Math.abs(at.x) > 0.5 || Math.abs(at.y) > 1) off++; }
        }
        return {};
      } });
      const what = `${kind}, ${name}, ${dynamic ? 'Cinematic' : 'Steady'}`;
      if (!dynamic) check(most === 0 && (name === 'miss') === (grinds === 0), `${what}: ${grinds} steps on it, the shot is exactly the plain one`);
      else if (name === 'miss') check(grinds === 0 && most === 0, `${what}: no catch, no change`);
      else {
        check(grinds > 40 && early === 0 && step < 0.07 && jerk < 0.012 && zoom < 0.1 && home < 0.03,
          `${what}: nothing before the catch, then at most ${fmt(step * 100, 1)} cm a step (${fmt(jerk * 100, 1)} cm sooner or later than the last), ${fmt(home * 100, 1)} cm from home 2 s after the exit`);
        if (drag) check(side + Math.abs(back) + Math.abs(up) < 0.5, `${what}: the player's drag takes the shot back (${fmt(side)} m aside, ${fmt(back)} m back left at the exit)`);
        else {
          check(blocked === 0 && off === 0, `${what}: whole rider in a phone picture with a clear view`);
          check(kind === 'rail' ? side > 0.5 && angle > 12 && angle < 28 : back > 0.6 && up > 0.2 && angle < 15,
            `${what}: at the exit ${fmt(side)} m aside, ${fmt(back)} m back, ${fmt(up)} m up; at most ${fmt(angle, 0)}° off the line`);
        }
      }
      hill.world.free();
    }
    performance.now = clock;
  }

}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll rail and box checks passed');
process.exit(failures ? 1 : 0);
