/**
 * SEND IT XP lab: what a run earns, who rode it, the levels and the badges (in Node), real rail and box rides on both trails with
 * the real Rider, then the XP save in a real browser (xp-page.ts).
 * Every check prints PASS or FAIL; the script exits non-zero if any fail.
 *
 *   npm run xp:lab        uses google-chrome, or the browser named in CHROME
 */
import { spawn } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { ActiveRide, COINS } from '../src/game/coins';
import { BADGES, FAMILIES, RideTime, RunTricks, XP, levelAt, levelOf, readXp, recordOf, saveXp, xpFor, type Badge, type Family } from '../src/game/xp';
import type { RideInput } from '../src/input/input';
import type { TrickResult } from '../src/rider/rider';
import { badgeWords } from '../src/ui/badges';
import { levelText, newBadges, notSaved, xpParts } from '../src/ui/level';

let failed = 0, count = 0;
const check = (ok: boolean, what: string) => { count++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); };
const equal = (got: unknown, want: unknown, what: string) => check(got === want, `${what}: ${got}${got === want ? '' : `, wanted ${want}`}`);

const trick = (part: Partial<TrickResult> = {}): TrickResult => ({ name: 'x', landing: 'clean', airTime: 1, spinDeg: 0, flips: 0, grabs: [], grinds: [], perfect: false, impact: 0, ...part });
const spin = (spinDeg: number) => trick({ spinDeg }), flip = trick({ flips: 1 });
const grab = (time = 0.6, part: Partial<TrickResult> = {}, name: TrickResult['grabs'][number]['name'] = 'Indy') => trick({ grabs: [{ name, time }], ...part });
const rail = (times: number[] = [1], part: Partial<TrickResult> = {}) => trick({ grinds: times.map((time, i) => ({ name: i % 2 ? 'Boardslide' : '50-50', time })), ...part });
const sketchy = (t: TrickResult): TrickResult => ({ ...t, landing: 'sketchy' }), crash = trick({ landing: 'bail' });
const run = { time: 40, topSpeed: 21, length: 584 };
const still: RideInput = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false, drift: false };
/** A 40 s run down the trail at an even speed, with the controls `press` holds at each second. */
const ridden = (press: (t: number) => Partial<RideInput>, reset = new RideTime()) => { for (let i = 0; i < 2400; i++) reset.step(1 / 60, { ...still, ...press(i / 60) }, i / 2400); return reset; };
const well = ridden(() => ({ tuck: 1 }));
/** The XP of a well-ridden run with these landings, and why. */
const earns = (...tricks: TrickResult[]) => { const r = new RunTricks(); tricks.forEach((t) => r.land(t)); const e = xpFor(run, well, r)!; return `${e.xp} ${e.families.join('+') || 'none'}${e.flow ? ' flow' : ''}`; };

console.log('What a run earns');
const melon = (spinDeg: number) => grab(0.6, { spinDeg }, 'Melon');
const cases: [string, string, string][] = [
  ['a ridden run with no tricks', earns(), '40 none'],
  ['one clean 180', earns(spin(180)), '55 spin'],
  ['one clean 180, twenty times', earns(...Array(20).fill(spin(180))), '55 spin'],
  ['one grab, twenty times', earns(...Array(20).fill(grab())), '55 grab'],
  ['a melon that turns the rider 180, 360 and 540', earns(melon(180), melon(360), melon(540)), '55 grab'],
  ['and lands a plain 180 when the grab came too late', earns(melon(180), melon(360), spin(180)), '70 grab+spin'],
  ['a nose grab that flips by itself', earns(grab(0.6, {}, 'Nose grab'), grab(0.6, { flips: 1 }, 'Nose grab')), '55 grab'],
  ['half turns off a rail', earns(rail(), rail([1], { spinDeg: 180 }), rail([1], { spinDeg: 360, flips: 1 })), '55 rail'],
  ['everything in one lucky landing', earns(trick({ spinDeg: 720, flips: 2, grabs: [{ name: 'Indy', time: 2 }], grinds: [{ name: '50-50', time: 2 }] })), '55 rail'],
  ['a grab and a 360', earns(grab(), spin(360)), '90 grab+spin flow'],
  ['a flip and a grab', earns(flip, grab()), '90 flip+grab flow'],
  ['a flip and a 180: no flow for a half turn', earns(flip, spin(180)), '70 flip+spin'],
  ['a 180 first and the 360 later', earns(spin(180), flip, spin(360)), '90 flip+spin flow'],
  ['a rail and a grab: flow needs two in the air', earns(rail(), grab()), '70 rail+grab'],
  ['all four', earns(spin(360), grab(), rail(), flip), '120 flip+rail+grab+spin flow'],
  ['all four, over and over', earns(...Array.from({ length: 40 }, (_, i) => [spin(360 + 180 * (i % 9)), grab(), rail(), flip][i % 4])), '120 flip+rail+grab+spin flow'],
  ['a grab of 0.29 s', earns(grab(0.29)), '40 none'],
  ['a grab of 0.3 s', earns(grab(0.3)), '55 grab'],
  ['a rail for 0.39 s', earns(rail([0.39])), '40 none'],
  ['a rail for 0.4 s', earns(rail([0.4])), '55 rail'],
  ['turning on the rail: three times 0.2 s', earns(rail([0.2, 0.2, 0.2])), '55 rail'],
  ['butters', earns(...Array(20).fill(trick({ spinDeg: 720, ground: true }))), '40 none'],
  ['only hang time', earns(trick({ airTime: 3 })), '40 none'],
  ['sketchy tricks', earns(sketchy(spin(360)), sketchy(flip), sketchy(grab()), sketchy(rail())), '40 none'],
  ['crashes take nothing away', earns(crash, crash, crash, crash), '40 none'],
  ['two clean, one crash: still flow', earns(grab(), flip, crash), '90 flip+grab flow'],
  ['two clean, two crashes: no flow', earns(grab(), flip, crash, crash), '70 flip+grab'],
  ['two clean, two sketchy: no flow', earns(grab(), flip, sketchy(flip), sketchy(spin(180))), '70 flip+grab'],
  ['butters are no tries', earns(grab(), flip, ...Array(9).fill(sketchy(trick({ spinDeg: 180, ground: true })))), '90 flip+grab flow'],
];
for (const [what, got, want] of cases) equal(got, want, what);
const said = new RunTricks();
equal([grab(), grab(), spin(180), spin(360), crash].map((t) => said.land(t)).join(), 'grab,,spin,,', 'each landing says which family it opened');
said.reset(); equal(`${said.families.length} ${said.flow} ${said.land(flip)}`, '0 false flip', 'a new run starts fresh');

// Every number of riding points a paid run can have.
const rides = Array.from({ length: XP.ride - XP.least + 1 }, (_, k) => ridden((t) => { const part = Math.floor(t / 4), n = Math.min(10, 4 + k), two = Math.max(0, k - 6); return part < n && t % 4 < (part < two ? 1 : 0.3) ? { steer: 1 } : {}; }));
equal(rides.map((r) => r.points).join(), Array.from({ length: 17 }, (_, k) => k + 4).join(), 'riding points a paid run can have');
let over = 0, unlike = 0, less = 0, top = 0, low = 999; const dice = (n: number) => Math.floor(Math.random() * n);
for (let k = 0; k < 20000; k++) {
  const any = () => trick({ landing: (['clean', 'clean', 'sketchy', 'bail'] as const)[dice(4)], spinDeg: 180 * dice(6), flips: dice(3), ground: !dice(6), perfect: !dice(2), airTime: dice(4), impact: dice(20), grabs: dice(2) ? [{ name: 'Indy', time: Math.random() * 2 }] : [], grinds: dice(3) ? [] : [{ name: '50-50', time: Math.random() }] });
  const tricks = Array.from({ length: dice(30) }, any), a = new RunTricks(), b = new RunTricks(), r = rides[dice(rides.length)]; let was = 0;
  // The points side of a trick must not matter: name, Perfect, hang time and impact are changed for b.
  for (const t of tricks) { a.land(t); b.land({ ...t, name: `${dice(9)}`, perfect: !t.perfect, airTime: dice(9), impact: 0 }); const now = xpFor(run, r, a)!; const base = now.xp - (now.flow ? XP.flow : 0); if (base < was) less++; was = base; }
  const e = xpFor(run, r, a)!; if (JSON.stringify(e) !== JSON.stringify(xpFor(run, r, b))) unlike++; if (e.xp > 120 || e.xp < 24 || !Number.isInteger(e.xp)) over++; top = Math.max(top, e.xp); low = Math.min(low, e.xp);
}
check(over === 0 && top === 120 && low === 24, `20,000 random runs earn ${low} to ${top} XP, whole numbers`);
check(unlike === 0, 'the same landings always earn the same, whatever their name, Perfect, hang time or impact');
check(less === 0, 'no landing ever takes a family or its XP away');

console.log('\nWho rode it');
/** `n` taps of `on` seconds, one every `every` seconds, from second `from`. */
const taps = (n: number, on: number, every: number, from = 1, inp: Partial<RideInput> = { steer: 0.6 }) => (t: number) => (t >= from && t < from + n * every && (t - from) % every < on ? inp : {});
const none = new RunTricks(), paid = (press: (t: number) => Partial<RideInput>) => xpFor(run, ridden(press), none)?.xp ?? 0;
const whole = { tuck: 1 };
for (const [what, press, want] of [
  ['no input', () => ({}), 0], ['two taps, then idle', taps(2, 0.15, 1), 0], ['four taps, then idle', taps(4, 0.12, 1), 0],
  ['twelve quick taps, then idle', taps(12, 0.05, 0.1), 0], ['a hundred quick taps, then idle', taps(100, 0.05, 0.1), 0], ['a burst of taps at the start, in the middle and at the end', (t: number) => ({ ...taps(20, 0.05, 0.1)(t), ...taps(20, 0.05, 0.1, 18)(t), ...taps(20, 0.05, 0.1, 37)(t) }), 0],
  ['a quick tap every 2 s all the way down, the least that earns', taps(20, 0.05, 2), 24], ['one 3 s hold, then idle', taps(1, 3, 40, 1, whole), 0], ['one 10 s hold, then idle', taps(1, 10, 40, 0, whole), 0], ['GRAB held all the way', () => ({ grab: true }), 0],
  ['a worn stick that never quite centres', () => ({ steer: 0.15, tuck: 0.1, brake: 0.1 }), 0],
  ['a beginner who nudges the board for 0.45 s every 4 s', taps(10, 0.45, 4, 1, { steer: 0.4 }), 30], ['one who taps a key for 0.1 s once a second', taps(40, 0.1, 1, 0), 30], ['one who steers a third of the time', taps(14, 1, 3, 0, { steer: 0.4 }), 40], ['half the trail, then idle', taps(1, 20, 40, 0, whole), 40 - 10], ['tucking all the way', () => whole, 40],
] as [string, (t: number) => Partial<RideInput>, number][]) equal(paid(press), want, what);
const burst = new ActiveRide(); for (let i = 0; i < 2400; i++) burst.step(1 / 60, { ...still, ...taps(12, 0.05, 0.1)(i / 60) });
check(burst.seconds > 5 && COINS.active === 1 && COINS.push === 0.4, `the coins' own counter is as it was: it calls those twelve taps ${burst.seconds.toFixed(1)}`);
const stuck = new RideTime(); for (let i = 0; i < 36000; i++) stuck.step(1 / 60, { ...still, steer: 1 }, 0.35); equal(stuck.points, 0, 'ten minutes of steering on one spot');
const back = new RideTime(); for (const p of [-1, 0, 1, 1.5]) back.step(1, { ...still, steer: 1 }, Math.max(0, Math.min(1, p))); equal(back.points, 0, 'the very top and bottom of the trail are parts like the others');
equal(ridden(() => ({}), (() => { const r = ridden(() => whole); r.reset(); return r; })()).points, 0, 'a new run starts at nothing');
const odd: [string, Partial<typeof run>][] = [
  ['moved to the finish: 584 m in 1 s at 20 m/s', { time: 1, topSpeed: 20 }],
  ...(['time', 'topSpeed', 'length'] as const).flatMap((k) => [NaN, Infinity, -5, 0].map((n): [string, Partial<typeof run>] => [`${k} is ${n}`, { [k]: n }])),
];
for (const [what, part] of odd) check(xpFor({ ...run, ...part }, well, none) === null, `nothing for ${what}`);
equal(paid((t) => (t < 16 && t % 4 < 0.12 ? { steer: 1 } : {})), 24, 'one ordinary press in four of the ten parts, the least that earns');
equal(paid((t) => (t < 12 && t % 4 < 3 ? { steer: 1 } : {})), 0, 'three parts, however long');

console.log('\nLevels');
equal([1, 2, 3, 5, 10, 20, 30].map(levelAt).join(), '0,100,225,550,1800,6175,13050', 'levels 1, 2, 3, 5, 10, 20 and 30 start at');
let wrong = 0; for (let n = 2; n <= XP.levels; n++) if (levelOf(levelAt(n)) !== n || levelOf(levelAt(n) - 1) !== n - 1) wrong++;
check(wrong === 0, 'every level starts exactly there');
let fell = 0; for (let t = 1; t < 15000; t++) if (levelOf(t) < levelOf(t - 1) || levelOf(t) > levelOf(t - 1) + 1) fell++;
check(fell === 0, 'more XP never lowers a level or skips one');
equal([0, 13050, 1e9, Number.MAX_SAFE_INTEGER].map(levelOf).join(), '1,30,30,30', 'level 30 is the last');
check((await readXp()).status === 'unavailable' && (await saveXp('0'.repeat(32), 'run', xpFor(run, well, none)!)).status === 'unavailable', 'no browser storage at all: no error');

console.log('\nBadges');
type Row = Parameters<typeof recordOf>[0][number];
/** A saved run: trail, families, Variety and riding points. */
const saved = (trail: 'run' | 'alpine', families = '', flow = false, ride = 20): Row => ({ trail, families, flow, xp: XP.finish + ride + XP.family * (families ? families.split(',').length : 0) + (flow ? XP.flow : 0) });
const plain = (total: number): Row[] => { const rows: Row[] = []; for (let left = total; left > 0;) { const xp = left <= 40 ? left : Math.min(40, left - 24); rows.push(saved('run', '', false, xp - XP.finish)); left -= xp; } return rows; };
const badges = (...rows: Row[]) => recordOf(rows).got.join() || 'none', every = 'flip,rail,grab,spin';
for (const [what, rows, want] of [
  ['First Tracks, no run', [], 'none'], ['First Tracks, one run', [saved('run', '', false, 4)], 'first'],
  ['Both Trails, ten runs on one trail', Array(10).fill(saved('alpine')), 'first'], ['Both Trails, one on each', [saved('alpine'), saved('run')], 'first,trails'],
  ['Full Bag, three kinds', [saved('run', 'flip,rail'), saved('run', 'grab')], 'first'], ['Full Bag, the fourth kind in another run', [saved('run', 'flip,rail'), saved('run', 'grab'), saved('run', 'spin')], 'first,bag'],
  ['Mixed Line, Variety with two kinds', [saved('run', 'grab,spin', true)], 'first'], ['Mixed Line, three kinds without Variety', [saved('run', 'rail,grab,spin')], 'first'],
  ['Mixed Line, three kinds over two varied runs', [saved('run', 'grab,spin', true), saved('run', 'flip,grab', true)], 'first'], ['Mixed Line, Variety with three kinds', [saved('run', 'rail,grab,spin', true)], 'first,mixed'],
  ['All-Mountain, Variety on one trail', [saved('run', 'grab,spin', true), saved('alpine', 'grab,spin')], 'first,trails'], ['All-Mountain, Variety on both', [saved('run', 'grab,spin', true), saved('alpine', 'flip,grab', true)], 'first,trails,mountain'],
] as [string, Row[], string][]) equal(badges(...rows), want, what);
const both = [saved('run', every, true), saved('alpine', every, true)], five = 'first,trails,bag,mixed,mountain';
equal(`${recordOf([...both, ...plain(1559)]).total} ${badges(...both, ...plain(1559))}`, `1799 ${five}`, 'Local, 1,799 XP');
equal(`${recordOf([...both, ...plain(1560)]).total} ${badges(...both, ...plain(1560))}`, `1800 ${five},local`, 'Local, 1,800 XP');
equal(badges(saved('run', 'flip,grab,spin', true), saved('alpine', 'flip,grab,spin', true), ...plain(5000)), 'first,trails,mixed,mountain', 'Local, plenty of XP without Full Bag');
equal(badges(saved('run', every, true), saved('alpine', every), ...plain(5000)), 'first,trails,bag,mixed', 'Local, plenty of XP without All-Mountain');
// Another level curve moves the levels, not the badge.
const curve = { step: XP.step, grow: XP.grow }, at1799 = [...both, ...plain(1559)], at1800 = [...both, ...plain(1560)];
for (const [step, grow] of [[1000, 500], [1, 0]]) {
  Object.assign(XP, { step, grow });
  check(levelOf(1799) !== 9 && !badges(...at1799).includes('local') && badges(...at1800).includes('local'), `Local stays at 1,800 XP when that is level ${levelOf(1800)}`);
}
Object.assign(XP, curve);
let lost = 0, order = 0, ends = 0; const seenBadges = new Set<string>();
for (let k = 0; k < 20000; k++) {
  const rows = Array.from({ length: dice(k % 4 ? 12 : 45) }, () => { const families = FAMILIES.filter(() => dice(2)); return saved(dice(2) ? 'run' : 'alpine', families.join(), families.filter((f) => f !== 'rail').length >= 2 && !!dice(2), 4 + dice(17)); });
  let was: Badge[] = [];
  for (let n = 1; n <= rows.length; n++) { const now = recordOf(rows.slice(0, n)).got; if (was.some((b) => !now.includes(b))) lost++; was = now; }
  for (let i = rows.length - 1; i > 0; i--) { const j = dice(i + 1); [rows[i], rows[j]] = [rows[j], rows[i]]; }
  if (recordOf(rows).got.join() !== was.join()) order++;
  was.forEach((b) => seenBadges.add(b)); if (was.length === 6) ends++;
}
check(lost === 0 && seenBadges.size === 6, `20,000 random saves, run by run: no badge is ever lost, ${ends} saves reach all six`);
check(order === 0, 'and the order of the runs never matters');

console.log('\nRails and boxes, ridden for real');
const ctx = new Proxy({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }) } as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : () => ({ addColorStop() {} })), set: () => true });
Object.assign(globalThis, { document: { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) }, matchMedia: () => ({ matches: process.env.TOUCH === '1' }) });
const { Rider } = await import('../src/rider/rider');
const { AlpinePark, stepTrailPhysics } = await import('../src/world/alpinePark');
const { TestSlope } = await import('../src/world/testSlope');
await RAPIER.init();
const DT = 1 / 60, idle = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false };
for (const alpine of [false, true]) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); world.timestep = DT;
  const slope = alpine ? new AlpinePark(new THREE.Scene(), world, RAPIER) : new TestSlope(new THREE.Scene(), world, RAPIER);
  const r = new Rider(new THREE.Scene(), world, RAPIER);
  r.rails = slope.rails; r.pipes = slope.pipes; r.kickers = slope.kickers;
  const step = (jump: boolean) => { r.prePhysics({ ...idle, jump }, DT); stepTrailPhysics(world, r, alpine); r.postPhysics(); r.update(DT, 1); };
  const at = () => slope.worldToSlope(r.position).z;
  // A kinked box is two rails end to end: one ride.
  const parts = slope.rails.map((m) => ({ a: slope.worldToSlope(m.a), b: slope.worldToSlope(m.b), kind: m.kind }));
  const features = parts.filter((p) => !parts.some((q) => q.b.distanceTo(p.a) < 0.5)).map((p) => ({ ...p, b: (parts.find((q) => q.a.distanceTo(p.b) < 0.5) ?? p).b }));
  for (const { a, b, kind } of features) {
    let full = 0, clean = 0, paid = 0, tries = 0, least = 99;
    for (const speed of [7, 9, 11, 13, 16]) for (const early of [0.2, 0.3, 0.4]) for (const hold of [6, 14, 24]) {
      r.spawn(slope.slopeToWorld(a.x, 1, a.z - 10), 0);
      for (let i = 0; i < 20; i++) { r.prePhysics(idle, DT); r.rigidBody!.setLinvel({ x: 0, y: 0, z: 0 }, true); stepTrailPhysics(world, r, alpine); r.postPhysics(); }
      const v = slope.downhill.multiplyScalar(speed);
      r.rigidBody!.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
      const tricks = new RunTricks(); let slipped = false, landed: TrickResult | null = null, opened: Family | null = null, from = Infinity, to = -Infinity, press = -1;
      r.onRailSlip = () => { slipped = true; };
      r.onTrick = (raw) => { const t = slipped && raw.landing === 'clean' ? { ...raw, landing: 'sketchy' as const } : raw; slipped = false; if (landed || !t.grinds.length) return; landed = t; opened = tricks.land(t); };
      for (let i = 0; i < 480 && !landed && r.state !== 'bail' && at() < b.z + 25; i++) {
        if (press < 0 && at() >= a.z - speed * (early + hold * DT)) press = i;
        step(press >= 0 && i - press < hold);
        if (r.state === 'grind') { from = Math.min(from, at()); to = Math.max(to, at()); }
      }
      tries++;
      const t = landed as TrickResult | null;
      if (from > a.z + (b.z - a.z) * 0.4 || to < b.z - 1) continue;
      full++;
      if (t?.landing !== 'clean') continue;
      clean++; least = Math.min(least, t.grinds.reduce((n, g) => n + g.time, 0));
      if (opened === 'rail') paid++;
    }
    check(clean > 0 && paid === clean, `${alpine ? 'Alpine Park' : 'Mountain Run'}, ${kind} at ${a.z.toFixed(0)} m, ${(b.z - a.z).toFixed(0)} m long: ${full} of ${tries} jumps ride it to the end, ${clean} land clean, ${paid} count. Shortest ${least.toFixed(2)} s`);
  }
}

console.log('\nWhat the player reads');
const seen = (total: number) => { const l = levelText(total); return `${l.level}, ${l.next}, ${l.part.toFixed(2)}`; };
for (const [total, want] of [[0, 'Level 1, 100 XP to level 2, 0.00'], [99, 'Level 1, 1 XP to level 2, 0.99'], [100, 'Level 2, 125 XP to level 3, 0.00'], [13049, 'Level 29, 1 XP to level 30, 1.00'], [13050, 'Level 30, Top level, 1.00'], [99999, 'Level 30, Top level, 1.00']] as const) equal(seen(total), want, `at ${total} XP`);
const all = new RunTricks(); [spin(360), grab(), rail(), flip].forEach((t) => all.land(t));
equal(xpParts(xpFor(run, well, all)!).join(', '), 'Finish 20, Riding 20, Flip 15, Rail 15, Grab 15, Spin 15, Variety 20', 'the parts of a full run');
let sum = 0; for (const r of rides) for (let k = 0; k < 16; k++) { const t = new RunTricks(); [spin(360), grab(), rail(), flip].forEach((x, i) => { if (k & (1 << i)) t.land(x); }); const e = xpFor(run, r, t)!; if (xpParts(e).reduce((n, p) => n + Number(p.split(' ')[1]), 0) !== e.xp) sum++; }
check(sum === 0, 'the parts always add up to the XP');
const words = (b: Badge, ...rows: Row[]) => { const w = badgeWords(b, recordOf(rows)); return `${w.name}. ${w.text}`; };
for (const [got, want] of [
  [words('first'), 'First Tracks. Finish a run that earns XP.'], [words('first', saved('run')), 'First Tracks, earned. Finish a run that earns XP.'],
  [words('trails', saved('alpine')), 'Both Trails. Finish a run that earns XP on each trail. Still to ride: Mountain Run.'],
  [words('bag'), 'Full Bag. Land a flip, a rail or box, a grab and a spin clean. Any runs count. Still to land: flip, rail or box, grab and spin.'],
  [words('bag', saved('run', 'flip,grab,spin')), 'Full Bag. Land a flip, a rail or box, a grab and a spin clean. Any runs count. Still to land: rail or box.'],
  [words('local', saved('run', 'grab')), 'Local. Reach 1,800 saved XP in total and earn Full Bag and All-Mountain. Still to go: 1,745 XP, Full Bag and All-Mountain.'],
  [words('local', ...at1799), 'Local. Reach 1,800 saved XP in total and earn Full Bag and All-Mountain. Still to go: 1 XP.'],
  [words('local', saved('run', every, true), ...plain(2000)), 'Local. Reach 1,800 saved XP in total and earn Full Bag and All-Mountain. Still to go: All-Mountain.'],
  [words('local', ...at1800), 'Local, earned. Reach 1,800 saved XP in total and earn Full Bag and All-Mountain.'],
]) equal(got, want, 'a badge says');
check(/three of flip, rail or box, grab and spin clean and earn Variety/.test(words('mixed')) && /two of flip, grab and a 360 without a grab, landed clean, with at least two thirds of all tries clean/.test(words('mixed') && words('mountain')) && /Still to do: Alpine Park\./.test(words('mountain', saved('run', 'grab,spin', true))), 'Mixed Line and All-Mountain say what Variety is and what is missing');
equal([['bag'], ['trails', 'local'], [...BADGES]].map((f) => { const n = newBadges(f as Badge[]); return `${n.label} ${n.name}`; }).join('; '), 'New badge Full Bag; New badges Local +1; New badges Local +5', 'new badges on the results sheet');
const said2 = (['newer', 'damaged', 'conflict', 'unavailable', 'unconfirmed'] as const).map(notSaved);
check(new Set(said2).size === 5 && said2.every((t, i) => t.startsWith(i < 4 ? 'Not added.' : 'Not confirmed.')), 'every save that failed says so, and an uncertain one says that');

console.log('\nIn the game');
const root = fileURLToPath(new URL('..', import.meta.url)), source = (f: string) => readFileSync(`${root}/src/${f}`, 'utf8');
check(!/requestAnimationFrame|setInterval|localStorage/.test(source('game/xp.ts') + source('ui/level.ts') + source('ui/badges.ts')), 'XP has no loop, no timer that repeats and no place in the score storage');
check(['game/coins.ts', 'game/scoring.ts', 'game/shop.ts', 'game/run.ts', 'game/challenge.ts', 'rider/rider.ts'].every((f) => !/\/xp'|\/level'|\/badges'|sendit\.rider/.test(source(f))), 'coins, scoring, the shop, the clock, friend links and the rider know nothing of XP');

console.log('\nThe save, in a browser');
const page = readFileSync(new URL('./xp-page.js', import.meta.url)), profile = fileURLToPath(new URL('./xp-chrome', import.meta.url));
rmSync(profile, { recursive: true, force: true });
let answer: (r: [boolean, string][]) => void;
const answered = new Promise<[boolean, string][]>((ok) => (answer = ok));
const server = createServer(async (q, r) => {
  if (q.url === '/done') { let body = ''; for await (const part of q) body += part; r.end(); return answer(JSON.parse(body)); }
  r.setHeader('content-type', q.url === '/page.js' ? 'text/javascript' : 'text/html');
  r.end(q.url === '/page.js' ? page : '<!doctype html><script type="module" src="/page.js"></script>');
});
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
const chrome = spawn(process.env.CHROME ?? 'google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', `--user-data-dir=${profile}`, `http://127.0.0.1:${(server.address() as AddressInfo).port}/`], { stdio: 'ignore' });
chrome.on('error', (e) => answer([[false, `no browser: ${e.message}. Set CHROME to a Chrome or Chromium program`]]));
setTimeout(() => answer([[false, 'the browser did not answer within 90 s']]), 90_000);
for (const [ok, what] of await answered) check(ok, what);
chrome.kill();

console.log(`\n${count - failed} of ${count} checks passed. Families: ${FAMILIES.join(', ')}`);
process.exit(failed ? 1 : 0);
