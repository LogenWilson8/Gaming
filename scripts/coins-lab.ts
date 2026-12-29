/**
 * SEND IT coins lab: what tricks score, which scores compare and what a run earns (in Node), then the ledger and the shop's purchases in a real browser (coins-page.ts).
 * Every check prints PASS or FAIL; the script exits non-zero if any fail.
 *
 *   npm run coins:lab        uses google-chrome, or the browser named in CHROME
 */
import { spawn } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import { ActiveRide, coinsFor, coinsText, newRunId, payRun } from '../src/game/coins';
import { OLD_RULES, RULES, beatLine, buildShareUrl, loadFriends, readIncomingChallenge, rememberFriend, type Rules } from '../src/game/challenge';
import { formatTime, loadBest, saveBest } from '../src/game/run';
import { Scoring } from '../src/game/scoring';
import type { CloseKind, ClosePass } from '../src/game/closeTrick';
import { CLOSE_TRICK } from '../src/config/tuning';
import type { RideInput } from '../src/input/input';
import type { TrickResult } from '../src/rider/rider';

let failed = 0, count = 0;
const check = (ok: boolean, what: string) => { count++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); };
check(formatTime(9.96) === '0:10.0' && formatTime(59.98) === '1:00.0' && formatTime(119.94) === '1:59.9', 'run clock rounds before padding and minute rollover');

console.log('What tricks score');
const trick = (name: string, part: Partial<TrickResult> = {}): TrickResult => ({ name, landing: 'clean', airTime: 0, spinDeg: 180, flips: 0, grabs: [], grinds: [], perfect: false, impact: 0, ...part });
const butter = (side: string, spinDeg = 180) => trick(`${side} butter ${spinDeg}`, { spinDeg, ground: true });
const air = (name: string, spinDeg = 180) => trick(name, { spinDeg, airTime: 0.6 });
/** The run score after these tricks, in one combo or each banked on its own. */
function score(tricks: TrickResult[], oneCombo = true) {
  const s = new Scoring();
  for (const t of tricks) { s.addTrick(t); if (!oneCombo) s.bank(); }
  s.bank();
  return s.total;
}
const mixed = [180, 360, 540, 720].flatMap((d) => [butter('Frontside', d), butter('Backside', d)]);
const scores: [string, number, number][] = [
  ['a 180 in the air', score([air('Frontside 180')]), 120],
  ['a butter 180: half of it', score([butter('Frontside')]), 60],
  ['a second butter fades, whatever its side', score([butter('Frontside'), butter('Backside')]), 100],
  ['a second butter fades, whatever its size', score([butter('Frontside'), butter('Frontside', 360)]), 130],
  ['the same butters earn no more in one combo than apart', score(mixed), score(mixed, false)],
  ['a butter does not wear out the 180 in the air', score([butter('Frontside'), air('Frontside 180')], false), 180],
  ['a butter between two jump tricks adds one multiplier step', score([air('Frontside 180'), butter('Frontside'), air('Backside 360', 360)]), 840],
  ['a second butter there adds points but no step', score([air('Frontside 180'), butter('Frontside'), butter('Backside'), air('Backside 360', 360)]), 920],
  ['four different jump tricks reach x2.5', score([180, 360, 540, 720].map((d) => air(`Frontside ${d}`, d))), 3000],
  ['the same jump trick, seven times', score(Array(7).fill(air('Frontside 180')), false), 300],
];
for (const [what, got, want] of scores) check(got === want, `${what}: ${got}${got === want ? '' : `, wanted ${want}`}`);
const worn = new Scoring(); for (let i = 0; i < 12; i++) worn.addTrick(air('Frontside 720', 720));
check(worn.addTrick(air('Frontside 720', 720)).points === 20, 'a jump trick done to death still pays 5%');
const taps = new Scoring(); taps.addTrick(air('Frontside 180')); taps.update(2, true); taps.addTrick(butter('Frontside')); taps.update(2, true);
check(taps.combo?.tricks === 2, 'a butter keeps the combo alive');
// Butters done to death: worth nothing, whatever their size.
const spent = (s: Scoring) => { for (let i = 0; i < 12; i++) { s.addTrick(butter('Frontside', 720)); } s.bank(); return s; };
const idle = spent(new Scoring()), before = idle.total;
for (let i = 0; i < 500; i++) { idle.addTrick(mixed[i % 8]); idle.update(2, true); }
check(idle.combo?.tricks === 500 && idle.multiplier === 1, 'worn-out butters still keep a combo alive');
idle.bank(); check(idle.total === before, '500 of them add no points');
const held = new Scoring(); for (const d of [180, 360, 540, 720, 900, 1080, 1260, 1440, 1620]) held.addTrick(air(`Frontside ${d}`, d));
const full = held.combo!.points; for (let i = 0; i < 500; i++) held.addTrick(mixed[i % 8]);
check(held.multiplier === 5 && held.combo!.points - full <= 600, `500 butters in a x5 combo add ${held.combo!.points - full} points before the multiplier, never more than 600`);
let grew = 0; const dice = (n: number) => Math.floor(Math.random() * n);
for (let k = 0; k < 2000; k++) {
  const plain = spent(new Scoring()), linked = spent(new Scoring());
  for (let i = 0; i < 12; i++) {
    const t = { ...air(`Trick ${dice(5)}`, 180 * (1 + dice(4))), landing: (['clean', 'clean', 'sketchy', 'bail'] as const)[dice(4)] };
    linked.addTrick(mixed[dice(8)]); linked.addTrick(t); plain.addTrick(t);
    if (dice(3) === 0) { plain.bank(); linked.bank(); }
  }
  plain.bank(); linked.bank(); if (plain.total !== linked.total) grew++;
}
check(grew === 0, `a worn-out butter before every trick never changes the score (2,000 random runs, ${grew} changed)`);

console.log('\nClose tricks');
const pass = (tier: number, kind: CloseKind = 'snow'): ClosePass => ({ ...CLOSE_TRICK.tiers[tier], kind });
/** One trick on its own: what it scores, and the tag that shows. */
const alone = (t: TrickResult, p: ClosePass | null) => { const { points, close } = new Scoring().addTrick(t, p); return `${points}${close ? ` ${close.name} ×${Number(close.mult.toFixed(2))}` : ''}`; };
const flip = trick('Back flip', { spinDeg: 0, flips: 1, airTime: 1.1 }), grab = trick('Indy', { spinDeg: 0, airTime: 1.1, grabs: [{ name: 'Indy', time: 1 }] });
const closes: [string, string, string][] = [
  ['a back flip, no close pass: as before', alone(flip, null), '610'],
  ['near', alone(flip, pass(2)), '690 Near ×1.15'],
  ['close', alone(flip, pass(1)), '770 Close ×1.3'],
  ['tight', alone(flip, pass(0)), '880 Tight ×1.5'],
  ['tight and landed perfect', alone({ ...flip, perfect: true }, pass(0)), '1100 Tight ×1.5'],
  ['a grab', alone(grab, pass(0, 'tree')), '740 Tight ×1.5'],
  ['a sketchy landing: no bonus', alone({ ...flip, landing: 'sketchy' }, pass(0)), '260'],
  ['a crash', alone({ ...flip, landing: 'bail' }, pass(0)), '0'],
  ['only hang time: no bonus', alone(trick('Big air', { spinDeg: 0, airTime: 2 }), pass(0)), '230'],
  ['nothing done: no points', alone(trick('', { spinDeg: 0, airTime: 0.6 }), pass(0)), '0'],
  ['a butter: no bonus', alone(butter('Frontside', 720), pass(0)), '240'],
  ['a grind: no bonus', alone(trick('50-50', { spinDeg: 0, grinds: [{ name: '50-50', time: 1 }] }), pass(0)), '340'],
  ['a grind with a spin off it: no bonus', alone(trick('50-50 to Frontside 180', { grinds: [{ name: '50-50', time: 1 }] }), pass(0)), '460'],
];
for (const [what, got, want] of closes) check(got === want, `${what}: ${got}${got === want ? '' : `, wanted ${want}`}`);
const [plainCombo, closeCombo] = [null, pass(0)].map((p) => { const s = new Scoring(); s.addTrick(flip, p); s.addTrick(air('Frontside 180')); return s; });
check(plainCombo.multiplier === closeCombo.multiplier && plainCombo.combo!.tricks === closeCombo.combo!.tricks, 'a close pass adds no combo step');
closeCombo.lose(); closeCombo.bank(); check(closeCombo.total === 0, 'a crash later in the combo loses the bonus with it');
const own = new Scoring(); own.addTrick(flip, pass(0)); const second = own.addTrick(trick('Front flip', { spinDeg: 0, flips: 2 }), pass(0));
check(second.close?.mult === 1.3 && new Scoring().addTrick(flip, pass(0)).close?.mult === 1.5, 'the second pass of a kind pays 60% of the first');
own.addTrick(trick('Frontside 360', { spinDeg: 360 }), pass(0, 'tree')); check(own.addTrick(trick('Backside 540', { spinDeg: 540 }), pass(0, 'rock')).close?.mult === 1.5, 'each kind fades on its own');
own.reset(); check(own.addTrick(flip, pass(0)).close?.mult === 1.5, 'a new run starts fresh');
/** Everything the bonus added over many tricks, each banked alone, against the dearest one. */
const farm = (kind: () => CloseKind, make: (i: number) => TrickResult) => {
  const plain = new Scoring(), paid = new Scoring(); let most = 0, kinds = new Set<CloseKind>();
  for (let i = 0; i < 400; i++) { const t = make(i), k = kind(); kinds.add(k); const p = plain.addTrick(t).points; most = Math.max(most, p); paid.addTrick(t, pass(0, k)); plain.bank(); paid.bank(); }
  return (paid.total - plain.total) / (most * kinds.size);
};
const fresh = (i: number) => trick(`Frontside ${180 * (i + 1)}`, { spinDeg: 720, flips: i % 2 });
check(farm(() => 'snow', () => flip) < 0.7, 'the same flip over the snow 400 times: the bonus adds less than one more flip in all');
check(farm(() => (['snow', 'tree', 'rock', 'wall', 'marker'] as const)[dice(5)], fresh) <= 1.26, 'whatever the tricks, a kind never pays out more than 1.25 times the dearest one');
let same = 0; for (let k = 0; k < 500; k++) { const p = new Scoring(), q = new Scoring(); for (let i = 0; i < 15; i++) { const t = { ...air(`Trick ${dice(6)}`, 180 * dice(5)), landing: (['clean', 'clean', 'sketchy', 'bail'] as const)[dice(4)] }; p.addTrick(t); q.addTrick(t, null); if (!dice(3)) { p.bank(); q.bank(); } } p.bank(); q.bank(); if (p.total === q.total) same++; }
check(same === 500, 'without a close pass every score is what it was');

console.log('\nSketchy landings');
const six = [trick('Frontside 360', { spinDeg: 360, airTime: 1.2 }), trick('Indy', { spinDeg: 0, airTime: 1.2, grabs: [{ name: 'Indy', time: 1 }] }), trick('Back flip', { spinDeg: 0, flips: 1, airTime: 1.2 }),
  trick('Backside 540', { spinDeg: 540, airTime: 1.2 }), trick('Front flip', { spinDeg: 0, flips: 1, airTime: 1.2 }), trick('Backside 360 Melon', { spinDeg: 360, airTime: 1.2, grabs: [{ name: 'Melon', time: 0.8 }] })];
/** n different clean tricks, then a small 180 landed like this, or no 180. */
const closing = (n: number, landing?: TrickResult['landing']) => { const s = new Scoring(); six.slice(0, n).forEach((t) => s.addTrick(t)); if (landing) s.addTrick(trick('Frontside 180', { spinDeg: 180, airTime: 0.9, landing })); s.bank(); return s.total; };
for (const [n, want] of [[2, '1290 1395 2040 0'], [4, '4850 5025 6300 0'], [6, '10395 10640 12520 0']] as const) {
  const got = [closing(n), closing(n, 'sketchy'), closing(n, 'clean'), closing(n, 'bail')].join(' ');
  check(got === want, `${n} clean tricks, then no 180, a sketchy one, a clean one, a crash: ${got}${got === want ? '' : `, wanted ${want}`}`);
}
const shaky = new Scoring(); let banked = ''; shaky.onBank = (p, m, n) => { banked = `${p} x${m} ${n}`; }; six.slice(0, 3).forEach((t) => shaky.addTrick(t)); const had = shaky.multiplier;
const worth = shaky.addTrick(trick('Frontside 180', { spinDeg: 180, airTime: 0.9, landing: 'sketchy' })).points;
check(had === 2 && banked === '3120 x2 4' && worth === 70 && shaky.combo === null, `it keeps half its points and banks all 4 tricks at the x2 the combo had: ${banked}`);
check(shaky.addTrick(trick('Frontside 180', { spinDeg: 180, airTime: 0.9 })).points === 110 && shaky.multiplier === 1, 'the next 180 pays as a repeat, in a new combo that starts at x1');
const last = (t: TrickResult) => { const s = new Scoring(); let m = 0; s.onBank = (_, x) => { m = x; }; s.addTrick(flip); s.addTrick(grab); s.addTrick({ ...t, landing: 'sketchy' }); return m; };
check(last(flip) === 1.5 && last(six[0]) === 1.5 && last(butter('Frontside', 180)) === 1.5, 'a repeated trick, a new one and a butter all close the combo at the same x1.5');
const less = new Scoring(); less.addTrick(flip); less.addTrick(trick('', { spinDeg: 0, landing: 'sketchy', airTime: 0.3 })); check(less.total === 610 && less.combo === null, 'an unlinked sketchy landing still banks the combo');
{
  const line = new Scoring();
  line.addTrick(flip);
  line.addTrick(grab);
  const hud = { points: 0, multiplier: 0, tricks: 0, timeLeft: 0 };
  const before = line.combo!;
  check(line.readCombo(hud) === hud && JSON.stringify(hud) === JSON.stringify(before), 'HUD reuses a matching combo buffer');
  const drop = trick('', { spinDeg: 0, landing: 'sketchy', airTime: 0.35, impact: 3.27, linkDrop: true });
  const pts = line.addTrick(drop).points;
  const after = line.combo!;
  check(line.readCombo(hud) === hud && hud.timeLeft === after.timeLeft && hud.timeLeft < before.timeLeft, 'HUD advances without mutating prior snapshots');
  check(!pts && after.points === before.points && after.tricks === before.tricks
    && after.multiplier === before.multiplier && after.timeLeft < before.timeLeft, 'a small drop spends time without changing the combo');
  for (let i = 0; i < 20; i++) line.addTrick(drop);
  check(!line.combo && line.total === Math.round(before.points * before.multiplier), 'repeated hops still time out and bank exactly once');
  check(line.readCombo(hud) === null, 'banked combo hides the HUD buffer');
  line.reset();
  line.addTrick(flip);
  line.addTrick({ ...drop, landing: 'bail' });
  check(!line.combo && line.total === 0, 'even a short bail loses the combo');
}
let worse = 0, steps = 0; for (let k = 0; k < 3000; k++) {
  const s = new Scoring(), skip = new Scoring(), any = () => { const t = { ...air(`Trick ${dice(9)}`, 180 * dice(6)), perfect: !dice(3) }; return dice(6) ? t : mixed[dice(8)]; }; let m = 0; s.onBank = (_, x) => { m = x; };
  for (let i = dice(12); i > 0; i--) { const t = any(); s.addTrick(t); skip.addTrick(t); }
  const before = s.multiplier; s.addTrick({ ...any(), landing: 'sketchy', perfect: false }); skip.bank(); s.bank();
  if (s.total < skip.total) worse++; if (m > before) steps++;
}
check(worse === 0 && steps === 0, `3,000 random combos closed by a sketchy trick: ${steps} gained a step, ${worse} scored less than without it`);

console.log('\nOld scores and new ones');
const kept = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) }, location: { href: 'https://example.test/Gaming/?beat=5&from=X#top', search: '' } });
const list = (...rows: [string, number, string][]) => JSON.stringify(rows.map(([name, score, trail]) => ({ name, score, trail })));
/** A player's saves from the three older builds, byte for byte. */
const OLD = {
  'sendit.best.v1': '18780', 'sendit.friends.v1': list(['Ann', 9000, 'run'], ['Bo', 4000, 'alpine']), 'sendit.friends.v1.late': list(['Lee', 7000, 'run']),
  'sendit.best.v2': '6200', 'sendit.friends.v2': list(['Ann', 3000, 'run'], ['Eve', 2000, 'alpine']),
  'sendit.best.v3': '5400', 'sendit.friends.v3': list(['Ann', 2500, 'run'], ['Fay', 1500, 'alpine']), 'sendit.friends.v2.late': list(['Lou', 2600, 'run']),
};
for (const [k, v] of Object.entries(OLD)) kept.set(k, v);
const changed = () => Object.entries(OLD).filter(([k, v]) => kept.get(k) !== v).map(([k]) => k).join();
const names = (rules?: Rules) => loadFriends(rules).map((f) => f.name + f.score).join();
const key = (rules: Rules) => (rules === 1 ? 'beat' : `beat${rules}`), oldBests = () => [3, 2, 1].map((r) => loadBest(r as Rules)).join();
check(RULES === 4 && OLD_RULES.join() === '3,2,1', 'version 4 is the one that counts');
check(loadBest() === 0 && oldBests() === '5400,6200,18780', 'all three old bests are kept, and none is the best to beat');
saveBest(1200); check(loadBest() === 1200 && oldBests() === '5400,6200,18780' && !changed(), 'a new best has its own place');
check(names() === '' && names(3) === 'Ann2500,Fay1500' && names(2) === 'Ann3000,Lou2600,Eve2000' && names(1) === 'Ann9000,Lee7000,Bo4000', 'old friend scores are kept, each version apart');
const country = new URL(buildShareUrl(800, 'Di', 'country'));
check(readIncomingChallenge(country.search)?.trail === 'country', 'Countryside challenge keeps its own route');
for (const trail of ['run', 'alpine']) {
  for (const rules of OLD_RULES) {
    const was = readIncomingChallenge(`?${key(rules)}=4321&from=Cy&trail=${trail}`)!;
    check(was.rules === rules && was.score === 4321 && was.from === 'Cy' && was.trail === trail, `a version ${rules} link still opens on its trail (${trail})`);
    check([1, 4321, 99999].every((n) => !beatLine(was, n).won && beatLine(was, n).text.endsWith(`version ${rules} scoring, not compared`)), 'no score beats, ties or trails it');
    for (let i = 0; i < 3; i++) rememberFriend(was);
  }
  const link = new URL(buildShareUrl(800, 'Di', trail)), now = readIncomingChallenge(link.search)!;
  check(now.rules === 4 && now.score === 800 && now.trail === trail && beatLine(now, 801).won && !beatLine(now, 799).won, `a new link compares as before (${trail})`);
  check([...link.searchParams.keys()].join() === 'beat4,from,trail', 'and older builds see no score in it');
  for (let i = 0; i < 3; i++) rememberFriend(now);
}
check(names() === 'Di800,Di800' && names(3) === 'Cy4321,Cy4321,Ann2500,Fay1500' && names(2) === 'Cy4321,Cy4321,Ann3000,Lou2600,Eve2000' && names(1) === 'Ann9000,Lee7000,Cy4321,Cy4321,Bo4000', 'links are listed once each, under their own version');
const lates = 'sendit.friends.v1.late,sendit.friends.v2.late', grown = () => ['v1', 'v2'].every((v) => { const k = `sendit.friends.${v}.late` as keyof typeof OLD; return JSON.parse(OLD[k]).every((f: object) => kept.get(k)!.includes(JSON.stringify(f))); });
check(changed() === lates && grown(), 'only the late lists have changed, and each still holds what it held');
for (const rules of OLD_RULES) rememberFriend({ score: { 1: 9000, 2: 3000, 3: 2500, 4: 0 }[rules], from: 'Ann', trail: 'run', rules });
check(loadFriends(1).length === 5 && loadFriends(2).length === 5 && loadFriends(3).length === 4 && changed() === lates, 'an old link already on its list is not added again');
// Old link opened here, rolled back and opened there, then updated again: both lists hold it, Friends shows it once.
const saved = new Map(kept);
for (const rules of OLD_RULES) {
  kept.clear();
  const own = `sendit.friends.v${rules}`, cy = readIncomingChallenge(`?${key(rules)}=4321&from=Cy&trail=run`)!, near = [{ ...cy, score: 4320 }, { ...cy, trail: 'alpine' }, { ...cy, from: 'Di' }];
  rememberFriend(cy);
  /** What the older build does when it opens the same link. */
  const live = list(['Cy', 4321, 'run']);
  kept.set(own, live); const late = kept.get(`${own}.late`);
  check(JSON.stringify(loadFriends(rules)) === live, `a version ${rules} link opened here, after a rollback there and here again shows once (${loadFriends(rules).length})`);
  rememberFriend(cy); rememberFriend(cy);
  check(kept.size === 2 && kept.get(own) === live && !!late && kept.get(`${own}.late`) === late, 'and neither saved list is changed');
  near.forEach(rememberFriend);
  check(loadFriends(rules).length === 4, 'another score, trail or name is still its own row');
  const many = (from: string) => list(...Array.from({ length: 20 }, (_, i): [string, number, string] => [from, 9000 - i, 'run']));
  kept.set(own, many('Ann')); kept.set(`${own}.late`, many('Bo'));
  check(loadFriends(rules).length === 40 && loadFriends().length === 0, 'two full lists of different scores all show');
}
kept.clear(); for (const [k, v] of saved) kept.set(k, v);
for (let i = 0; i < 40; i++) for (const rules of [1, 2, 3, 4] as const) rememberFriend({ score: 100 + i + rules * 20000 * (4 - rules), from: 'Many', trail: 'run', rules });
check(loadFriends().length === 20 && names(1).includes('Bo4000') && names(2).includes('Eve2000') && names(3).includes('Fay1500') && changed() === lates, 'a flood of links pushes out no score an older build saved');
for (const bad of ['', '?beat=', '?beat2=', '?beat3=', '?beat=-5', '?beat3=NaN', '?beat3=2e9', '?beat4=', '?beat4=NaN', '?beat5=500', '?beat4=x&beat3=700', '?beat3=x&beat2=700', '?beat2=x&beat=700']) check(readIncomingChallenge(bad) === null, `no challenge from "${bad}"`);
for (const [k, v] of [['sendit.best.v4', 'oops'], ['sendit.friends.v4', '{'], ['sendit.friends.v1.late', '7'], ['sendit.friends.v2.late', 'null'], ['sendit.friends.v3.late', '[']]) kept.set(k, v);
check(loadBest() === 0 && names() === '' && names(1) === 'Ann9000,Bo4000' && names(2) === 'Ann3000,Eve2000' && names(3) === 'Ann2500,Fay1500', 'a damaged save reads as empty and leaves the old scores alone');

console.log('\nWhat a run earns');
const run = { score: 1375, time: 40.4, topSpeed: 21.7, length: 584, active: 5 };
const cases: [string, Partial<typeof run>, number][] = [
  ['no points: the finish alone', { score: 0 }, 20],
  ['74 points', { score: 74 }, 20],
  ['75 points', { score: 75 }, 21],
  ['1,375 points', {}, 38],
  ['5,999 points', { score: 5999 }, 99],
  ['6,000 points: the most a run pays', { score: 6000 }, 100],
  ['a billion points', { score: 1e9 }, 100],
  ['the largest exact number', { score: Number.MAX_SAFE_INTEGER }, 100],
  ['the largest number there is', { score: Number.MAX_VALUE }, 0],
  ['a negative score', { score: -500 }, 0],
  ['half a point', { score: 100.5 }, 0],
  ['a score that is not a number', { score: NaN }, 0],
  ['an infinite score', { score: Infinity }, 0],
  ['nobody touched the controls', { active: 0 }, 0],
  ['one stray tap', { active: 0.5 }, 0],
  ['moved to the finish: 584 m in 1 s at 20 m/s', { time: 1, topSpeed: 20 }, 0],
  ['no time on the clock', { time: 0 }, 0],
  ...(['time', 'topSpeed', 'length', 'active'] as const).flatMap((k) => [NaN, Infinity, -5, 0].map((n): [string, Partial<typeof run>, number] => [`${k} is ${n}`, { [k]: n }, 0])),
];
for (const [what, part, want] of cases) { const got = coinsFor({ ...run, ...part }); check(got === want, `${what}: ${got}${got === want ? '' : `, wanted ${want}`}`); }

console.log('\nWho rode it');
const still: RideInput = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false, drift: false };
/** Presses `inp` for `on` seconds out of every `every`, `times` times, at 60 steps a second. */
function ride(inp: Partial<RideInput>, on: number, every = 2, times = 1) {
  const a = new ActiveRide();
  for (let n = 0; n < times; n++) for (let i = 0; i < every * 60; i++) a.step(1 / 60, i < on * 60 ? { ...still, ...inp } : still);
  return coinsFor({ ...run, active: a.seconds }) > 0;
}
check(!ride({}, 0, 40), '40 s with no input earns nothing');
check(!ride({ steer: 0.15, tuck: 0.1, brake: 0.1 }, 40, 40), 'a worn stick that never quite centres earns nothing');
check(!ride({ steer: 1 }, 0.1), 'one stray tap earns nothing');
check(ride({ steer: 0.4 }, 0.12, 2, 2), 'two small steering corrections earn');
for (const [what, inp] of Object.entries({ left: { steer: -1 }, right: { steer: 1 }, tuck: { tuck: 1 }, brake: { brake: 1 }, jump: { jump: true }, grab: { grab: true }, drift: { drift: true } })) check(ride(inp, 0.65), `one 0.65 s hold earns: ${what}`);
const twice = new ActiveRide(); twice.step(9, { ...still, tuck: 1 }); twice.reset();
check(twice.seconds === 0, 'the next run starts from zero');

console.log('\nIds and wording');
const roll = Math.random; Math.random = () => { throw Error('shared random numbers used'); };
const ids = new Set(Array.from({ length: 20000 }, newRunId)); Math.random = roll;
check(ids.size === 20000 && [...ids].every((i) => /^[0-9a-f]{32}$/.test(i)), "20,000 run ids, all different, none from the game's own random numbers");
const says = [coinsText({ status: 'paid', coins: 38, bonus: 50, total: 1088 }), coinsText({ status: 'paid', coins: 38, bonus: 0, total: 126 })];
check(says[0] === '+38, first finish +50 · 1,088 total' && says[1] === '+38 · 126 total', says.join(' | '));

const rng = Object.getOwnPropertyDescriptor(globalThis, 'crypto')!;
for (const [what, value] of [['missing', undefined], ['failing', { getRandomValues() { throw Error('no entropy'); } }]] as const) {
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value });
  const id = newRunId(), p = await payRun(id, 'run', 1375, 38);
  check(id === '' && p.status === 'unavailable', `random numbers ${what}: no error, and the run is not paid`);
}
Object.defineProperty(globalThis, 'crypto', rng);
const texts = (['unavailable', 'newer', 'damaged', 'unconfirmed'] as const).map((status) => coinsText({ status }));
check(new Set(texts).size === 4 && texts.every((t) => t.startsWith('Not ')), texts.join(' | '));

console.log('\nThe ledger, in a browser');
const page = readFileSync(new URL('./coins-page.js', import.meta.url)), profile = fileURLToPath(new URL('./coins-chrome', import.meta.url));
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
setTimeout(() => answer([[false, 'the browser did not answer within 60 s']]), 60_000);
for (const [ok, what] of await answered) check(ok, what);
chrome.kill();

console.log(`\n${count - failed} of ${count} checks passed`);
process.exit(failed ? 1 : 0);
