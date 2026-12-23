/**
 * Board contact recorder (S1). It wraps the real Rider from outside and only
 * reads. See README.md for what each field means.
 *   REC=off  only the per-tick digest (the control run)
 *   REC=on   digest plus contact records
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import fs from 'node:fs';
import { createHash } from 'node:crypto';

// Same clock and random numbers in every run, so two runs can be compared.
let seed = 0x5e4d17;
Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
let clock = 0;
performance.now = () => (clock += 0.01);

const ON = process.env.REC !== 'off';
const DT = 1 / 60, G = 9.81, FOOT = 0.85, HALF = 0.5, RAD = 0.35, NEAR = 0.18;
const UP = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0);
/** Board base in the rider's frame: nose L/R, tail L/R, then the points between them. */
export const CORNERS = [[-0.14, 0.62], [0.14, 0.62], [-0.14, -0.62], [0.14, -0.62]].map(([x, z]) => new THREE.Vector3(x, -FOOT, z));
const BETWEEN = [[0, 0], [-0.14, 0], [0.14, 0], [0, 0.31], [0, -0.31], [0, 0.62], [0, -0.62]].map(([x, z]) => new THREE.Vector3(x, -FOOT, z));
const r5 = (n: number | null) => (n === null || !Number.isFinite(n) ? null : Math.round(n * 1e5) / 1e5);
const arr = (v: { x: number; y: number; z: number }) => [r5(v.x), r5(v.y), r5(v.z)];

export const out = { case: '', events: [] as any[], ticks: 0 };
const hash = createHash('sha256');
const f64 = new Float64Array(16);
/** Digest of the current case only (matrix use). */
let caseHash = createHash('sha256');
export const newCase = (id: string) => { out.case = id; caseHash = createHash('sha256'); };
export const caseDigest = () => caseHash.copy().digest('hex').slice(0, 16);

function attitude(r: any, dt: number) {
  return new THREE.Quaternion().setFromUnitVectors(UP, r.airUp)
    .multiply(new THREE.Quaternion().setFromAxisAngle(UP, r.yaw - r.spinVel * dt))
    .multiply(new THREE.Quaternion().setFromAxisAngle(X, r.pitch + (r.switchTakeoff ? -1 : 1) * r.flipVel * dt));
}
/** Real collider straight under a world point: signed clearance along that facet's normal. */
function under(r: any, p: THREE.Vector3, lift = 0.6) {
  const ray = new RAPIER.Ray({ x: p.x, y: p.y + lift, z: p.z }, { x: 0, y: -1, z: 0 });
  const h = r.world.castRayAndGetNormal(ray, 6, true, undefined, undefined, r.collider);
  if (!h) return null;
  const kind = r.solids.get(h.collider.handle) ?? (r.onRailTop.call({ rails: r.rails, railLocal: r.railLocal, metalBox: false }, new THREE.Vector3(p.x, p.y + lift - h.timeOfImpact, p.z)) ? 'metal' : 'snow');
  return { gap: (h.timeOfImpact - lift) * h.normal.y, n: [h.normal.x, h.normal.y, h.normal.z], kind, collider: h.collider.handle, feature: h.featureId ?? null };
}
const at = (c: THREE.Vector3, q: THREE.Quaternion, l: THREE.Vector3) => l.clone().applyQuaternion(q).add(c);
const lowest = (r: any, c: THREE.Vector3, q: THREE.Quaternion, pts: THREE.Vector3[]) => {
  let g = Infinity, i = -1;
  pts.forEach((l, k) => { const u = under(r, at(c, q, l)); if (u && u.gap < g) { g = u.gap; i = k; } });
  return { g, i };
};
/** Distance the real capsule can move along -n before it touches anything (0 = touching or inside). */
function capsuleSweep(r: any, c: THREE.Vector3, n: THREE.Vector3) {
  const h = r.world.castShape(c, { x: 0, y: 0, z: 0, w: 1 }, { x: -n.x, y: -n.y, z: -n.z }, r.collider.shape, 0, 3, true, undefined, undefined, r.collider);
  return h ? h.time_of_impact ?? h.timeOfImpact ?? h.toi : null;
}
/** When something first touches if the rider simply flew on: engine-style ticks, rotation at its present rate. */
function flyOn(r: any, touch: (c: THREE.Vector3, t: number) => boolean, max = 0.4) {
  const c = r.position.clone(), v = r.velocity.clone();
  if (touch(c, 0)) return 0;
  for (let k = 0; k * DT < max; k++) {
    v.y -= G * DT;
    const here = (s: number) => c.clone().addScaledVector(v, s);
    // Four looks per tick so a facet crossed inside the tick isn't missed, then bisect.
    for (let j = 1; j <= 4; j++) {
      if (!touch(here((DT * j) / 4), k * DT + (DT * j) / 4)) continue;
      let a = (DT * (j - 1)) / 4, b = (DT * j) / 4;
      for (let i = 0; i < 14; i++) { const m = (a + b) / 2; touch(here(m), k * DT + m) ? (b = m) : (a = m); }
      return k * DT + b;
    }
    c.addScaledVector(v, DT);
  }
  return null;
}
/** Board corners as drawn, before main.ts's cosmetic sink. Reads transforms, writes none. */
function drawn(r: any) {
  const m = new THREE.Matrix4(), one = new THREE.Matrix4();
  for (const o of [r.object, r.visual, r.model.root, r.model.board]) m.multiply(one.compose(o.position, o.quaternion, o.scale));
  let g = Infinity;
  for (const l of CORNERS) { const u = under(r, new THREE.Vector3(l.x, 0, l.z).applyMatrix4(m)); if (u) g = Math.min(g, u.gap); }
  return g;
}

export function attach(Rider: any) {
  const P = Rider.prototype, S = new WeakMap<object, any>();
  const st = (r: any) => { let s = S.get(r); if (!s) S.set(r, (s = { tick: 0, near: false, follow: null, input: null, spanned: false })); return s; };
  const wrap = (name: string, f: (orig: any) => any) => { P[name] = f(P[name]); };

  wrap('postPhysics', o => function (this: any) {
    o.call(this);
    if (!this.body) return;
    // Self-test: NUDGE=1 changes one velocity by a millionth, once. The digest must notice.
    if (process.env.NUDGE && out.ticks === 100) { const w = this.body.linvel(); this.body.setLinvel({ x: w.x + 1e-6, y: w.y, z: w.z }, true); }
    const t = this.body.translation(), v = this.body.linvel();
    [t.x, t.y, t.z, v.x, v.y, v.z, this.yaw, this.pitch, this.spinVel, this.flipVel, this.spinAccum, this.flipAccum, this.legX, this.charge, this.surfaceDist, this.butter].forEach((x, i) => (f64[i] = x));
    const tag = `${this.state}|${+this.grounded}${+this.onMetal}${+this.onRock}|${this.grab}|${this.save}`;
    for (const h of [hash, caseHash]) { h.update(new Uint8Array(f64.buffer)); h.update(tag); }
    out.ticks++;
  });
  wrap('reportTrick', o => function (this: any, landing: string, perfect = false, impact = 0) {
    for (const h of [hash, caseHash]) h.update(`${landing}|${perfect}|${impact}`);
    const s = st(this); if (s.open) { s.open.grade = landing; s.open.perfect = perfect; s.open.trick = { spin: r5(this.spinAccum), flip: r5(this.flipAccum) }; }
    return o.call(this, landing, perfect, impact);
  });
  if (ON) {
    wrap('prePhysics', o => function (this: any, input: any, dt: number) {
      const s = st(this); s.tick++; s.input = input; s.was = this.state; s.near = false; s.done = false; s.why = '';
      const res = o.call(this, input, dt);
      // The 18 cm probe fired in the air but nothing came of it.
      if (s.was === 'air' && s.near && !s.done) out.events.push({ type: 'near-ignored', case: out.case, tick: s.tick, probe: s.nearGap, cleared: s.why || 'pop or takeoff guard', p: arr(this.position), v: arr(this.velocity) });
      if (s.follow && this.body) {
        const F = s.follow;
        const c = this.body.translation(), n = F.n;
        F.k++;
        if (this.state !== 'ride') { F.rec.settle.ended = this.state; s.follow = null; }
        else {
          const g = this.surfaceDist - (HALF * this.contactNormal.y + RAD);
          if (F.k <= 12) F.rec.settle.capsule.push(r5(g));
          if (F.rec.settle.reachedMs === null && g < 0.005) F.rec.settle.reachedMs = Math.round((F.k - 1) * DT * 1e3);
          if (F.k > 120) s.follow = null;
        }
        void c; void n;
      }
      return res;
    });
    wrap('probeGround', o => function (this: any) {
      o.call(this);
      const s = st(this);
      if (this.state === 'air' && this.grounded) { s.near = true; s.nearGap = r5(this.surfaceDist - (HALF * this.contactNormal.y + RAD)); }
    });
    wrap('clearAboveFeature', o => function (this: any) { const w = o.call(this); if (w) st(this).why = 'clear above rail or box'; return w; });
    wrap('tryGrind', o => function (this: any, v: THREE.Vector3) {
      const s = st(this), was = this.state, near = this.grounded, feet = this.position.clone(); feet.y -= FOOT;
      const look = was === 'air' ? this.rails.map((rail: any) => {
        const a = this.railLocal(rail, feet, { t: 0, off: 0, d: 0 }), b = this.railLocal(rail, this.feetPrev, { t: 0, off: 0, d: 0 });
        const dir = rail.b.clone().sub(rail.a), len = dir.length(); dir.normalize();
        const along = v.dot(dir), rise = v.y - along * dir.y;
        return { rail, len, ...a, prevD: b.d, along, rise, swept: a.d + Math.min(0, rise) * DT <= 0.05, held: near && a.d <= 0.2 };
      }).filter((a: any) => a.t * a.len > -0.45 && a.t * a.len < a.len + 0.45 && Math.abs(a.off) < a.rail.halfWidth + 0.5 && a.d > -0.5 && a.d < 0.35) : [];
      const pitch = this.pitch, flipVel = this.flipVel;
      const w = o.call(this, v);
      if (w) s.done = true;
      for (const a of look) {
        const mine = w && (this.grind ? this.grind.rail === a.rail : this.ignoreRail === a.rail);
        out.events.push({ type: 'feature', case: out.case, tick: s.tick, kind: a.rail.kind, result: mine ? (this.state === 'grind' ? 'grind' : 'bail') : 'none', by: a.swept ? 'reach' : a.held ? 'near-only' : 'neither',
          t: r5(a.t), off: r5(a.off), d: r5(a.d), prevD: r5(a.prevD), along: r5(a.along), rise: r5(a.rise), near, ignored: !mine && this.ignoreRail === a.rail, pitch: r5(pitch), flipVel: r5(flipVel), p: arr(this.position), v: arr(v), name: this.grind?.name ?? null });
      }
      return w;
    });
    wrap('pipeAirStep', o => function (this: any, ...a: any[]) {
      const s = st(this), p = arr(this.position), v = arr(this.velocity), rec: any = { type: 'pipe-reentry', case: out.case, tick: s.tick, p, v, pitch: r5(this.pitch), grade: null };
      s.open = rec;
      const w = o.apply(this, a);
      s.open = null;
      if (w) { s.done = true; out.events.push(Object.assign(rec, { after: this.state, vs: r5(this.pipe?.vs ?? null) })); }
      return w;
    });
    wrap('land', o => function (this: any, v: THREE.Vector3) {
      const s = st(this); s.done = true;
      const c = this.position.clone(), n = this.contactNormal.clone(), q = attitude(this, 0), vel = this.velocity.clone();
      const corners = CORNERS.map(l => { const w = at(c, q, l), u = under(this, w); return { p: arr(w), gap: u ? r5(u.gap) : null, n: u ? u.n.map(r5) : null, kind: u?.kind ?? null, collider: u?.collider ?? null, feature: u?.feature ?? null }; });
      const all = [...CORNERS, ...BETWEEN];
      const four = (cc: THREE.Vector3, t: number) => lowest(this, cc, attitude(this, t), CORNERS).g <= 0;
      const base = (cc: THREE.Vector3, t: number) => lowest(this, cc, attitude(this, t), all).g <= 0;
      const d = this.surfaceDist;
      const plane = (cc: THREE.Vector3, t: number) => { const qq = attitude(this, t); let m = -9; for (const l of CORNERS) m = Math.max(m, -l.clone().applyQuaternion(qq).dot(n)); return d + cc.clone().sub(c).dot(n) - m <= 0; };
      const body = (cc: THREE.Vector3) => (capsuleSweep(this, cc, n) ?? 9) <= 1e-4;
      const facet = Math.max(...corners.map(k => (k.n ? THREE.MathUtils.radToDeg(Math.acos(Math.min(1, k.n[0]! * n.x + k.n[1]! * n.y + k.n[2]! * n.z))) : 0)));
      const ms = (t: number | null) => (t === null ? null : Math.round(t * 1e6) / 1e3);
      const i = s.input;
      const rec: any = { type: 'touchdown', case: out.case, tick: s.tick, state: { before: this.state, grounded: this.grounded, metal: this.onMetal, rock: this.onRock, airTicksSinceTakeoff: Math.round(this.sinceTakeoff / DT) },
        input: { steer: i.steer, tuck: i.tuck, brake: i.brake, jump: !!i.jump, grab: !!i.grab, drift: !!i.drift },
        p: arr(c), v: arr(vel), n: arr(n), boardQ: [q.x, q.y, q.z, q.w].map(r5), yaw: r5(this.yaw), pitch: r5(this.pitch), airUp: arr(this.airUp), spinVel: r5(this.spinVel), flipVel: r5(this.flipVel),
        vn: r5(-vel.dot(n)), capsuleProbe: r5(d - (HALF * n.y + RAD)), capsuleReal: r5(capsuleSweep(this, c, n)), corners, board: r5(Math.min(...corners.map(k => k.gap ?? 9))), baseAll: r5(lowest(this, c, q, all).g), upright: r5(UP.clone().applyQuaternion(q).dot(n)), facetDeg: r5(facet),
        boardMs: ms(flyOn(this, four)), baseMs: ms(flyOn(this, base)), planeMs: ms(flyOn(this, plane)), capsuleMs: ms(flyOn(this, body)),
        grade: null, perfect: false, drawn: [], settle: { capsule: [], reachedMs: null } };
      // Stage 1: the game's own record must agree with what land() is given.
      const T = this.touchdown;
      if (T) {
        const near = (a: THREE.Vector3, b: THREE.Vector3) => a.distanceTo(b) < 1e-9;
        const count = s.count ?? T.count - 1; s.count = T.count;
        rec.game = { ok: T.count === count + 1 && T.age === 0 && near(T.velocity, v) && near(T.normal, n) && near(T.point, c.clone().addScaledVector(n, -d)) && T.metal === this.onMetal && T.rock === this.onRock && Math.abs(T.clearance - (d - (HALF * n.y + RAD))) < 1e-9 && T.impact === Math.max(0, -this.lastAirVel.dot(n)) };
      }
      const tin = vel.clone().addScaledVector(n, -vel.dot(n)).length();
      s.open = rec;
      const w = o.call(this, v);
      s.open = null;
      rec.after = { state: this.state, stays: w, impact: r5(this.lastTouchdown?.impact ?? null), yawMis: r5(this.lastTouchdown?.yawMis ?? null), pitchMis: r5(this.lastTouchdown?.pitchMis ?? null), rollMis: r5(this.lastTouchdown?.rollMis ?? null), alongIn: r5(tin), alongOut: r5(v.length()), save: this.save };
      out.events.push(rec);
      s.follow = w ? { rec, n, k: 0 } : null; s.draw = rec;
      return w;
    });
    wrap('update', o => function (this: any, dt: number, alpha: number) {
      o.call(this, dt, alpha);
      const s = st(this);
      if (s.draw && this.body && dt > 0) { if (this.state !== 'ride' || s.draw.drawn.length >= 12) s.draw = null; else s.draw.drawn.push(r5(drawn(this))); }
    });
  }
}
export function finish(name: string, extra: object = {}) {
  const f = process.env.TRACE;
  if (f) fs.writeFileSync(f, JSON.stringify({ name, ticks: out.ticks, digest: hash.digest('hex'), ...extra, events: out.events }));
}
