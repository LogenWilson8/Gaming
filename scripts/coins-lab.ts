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
import { beatLine, buildShareUrl, loadFriends, readIncomingChallenge, rememberFriend } from '../src/game/challenge';
import { loadBest, saveBest } from '../src/game/run';
import { Scoring } from '../src/game/scoring';
import type { RideInput } from '../src/input/input';
import type { TrickResult } from '../src/rider/rider';

let failed = 0, count = 0;
const check = (ok: boolean, what: string) => { count++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); };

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

console.log('\nOld scores and new ones');
const kept = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) }, location: { href: 'https://example.test/Gaming/?beat=5&from=X#top', search: '' } });
const V1 = { 'sendit.best.v1': '18780', 'sendit.friends.v1': '[{"name":"Ann","score":9000,"trail":"run"},{"name":"Bo","score":4000,"trail":"alpine"}]' };
for (const [k, v] of Object.entries(V1)) kept.set(k, v);
const untouched = () => Object.entries(V1).every(([k, v]) => kept.get(k) === v);
check(loadBest() === 0 && loadBest(true) === 18780, 'an old best is kept, and is not the best to beat');
saveBest(1200); check(loadBest() === 1200 && loadBest(true) === 18780 && untouched(), 'a new best has its own place');
check(loadFriends().length === 0 && loadFriends(true).map((f) => f.name).join() === 'Ann,Bo', 'old friend scores are kept, apart from new ones');
for (const trail of ['run', 'alpine']) {
  const was = readIncomingChallenge(`?beat=4321&from=Cy&trail=${trail}`)!;
  check(was.old && was.score === 4321 && was.from === 'Cy' && was.trail === trail, `an old link still opens on its trail (${trail})`);
  check([1, 4321, 99999].every((n) => !beatLine(was, n).won && /old scoring, not compared/.test(beatLine(was, n).text)), 'no score beats, ties or trails it');
  const link = new URL(buildShareUrl(800, 'Di', trail)), now = readIncomingChallenge(link.search)!;
  check(!now.old && now.score === 800 && now.trail === trail && beatLine(now, 801).won && !beatLine(now, 799).won, `a new link compares as before (${trail})`);
  check(!link.searchParams.has('beat') && [...link.searchParams.keys()].join() === 'beat2,from,trail', 'and older builds see no score in it');
  for (let i = 0; i < 3; i++) { rememberFriend(was); rememberFriend(now); }
}
check(loadFriends().map((f) => f.score).join() === '800,800' && loadFriends(true).map((f) => f.score).join() === '9000,4321,4321,4000', 'links are listed once each, on their own side');
rememberFriend({ score: 9000, from: 'Ann', trail: 'run', old: true });
check(loadFriends(true).length === 4 && untouched(), 'an old link already on the list is not added again, and the old saves are unchanged');
// Old link opened here, rolled back and opened there, then updated again: both lists hold it, Friends shows it once.
const saved = new Map(kept); kept.clear();
const cy = readIncomingChallenge('?beat=4321&from=Cy&trail=run')!, near = [{ ...cy, score: 4320 }, { ...cy, trail: 'alpine' }, { ...cy, from: 'Di' }];
rememberFriend(cy);
/** What live 7604101 does when it opens the same link. */
const live = JSON.stringify([...JSON.parse(kept.get('sendit.friends.v1') ?? '[]'), { name: 'Cy', score: 4321, trail: 'run' }]);
kept.set('sendit.friends.v1', live); const late = kept.get('sendit.friends.v1.late');
check(JSON.stringify(loadFriends(true)) === live, `an old link opened here, after a rollback there and here again shows once (${loadFriends(true).length})`);
rememberFriend(cy); rememberFriend(cy);
check(kept.size === 2 && kept.get('sendit.friends.v1') === live && !!late && kept.get('sendit.friends.v1.late') === late, 'and neither saved list is changed');
near.forEach(rememberFriend);
check(loadFriends(true).length === 4, 'another score, trail or name is still its own row');
const many = (n: number, from: string) => JSON.stringify(Array.from({ length: n }, (_, i) => ({ name: from, score: 9000 - i, trail: 'run' })));
kept.set('sendit.friends.v1', many(20, 'Ann')); kept.set('sendit.friends.v1.late', many(20, 'Bo'));
check(loadFriends(true).length === 40, 'two full lists of different scores all show');
kept.clear(); for (const [k, v] of saved) kept.set(k, v);
for (let i = 0; i < 40; i++) { rememberFriend({ score: 100 + i, from: 'Many', trail: 'run', old: false }); rememberFriend({ score: 20000 + i, from: 'Many', trail: 'run', old: true }); }
check(loadFriends().length === 20 && loadFriends(true).some((f) => f.name === 'Bo') && untouched(), 'a flood of links pushes out no old score');
for (const bad of ['', '?beat=', '?beat2=', '?beat=-5', '?beat2=NaN', '?beat2=2e9', '?beat3=500', '?beat2=x&beat=700']) check(readIncomingChallenge(bad) === null, `no challenge from "${bad}"`);
for (const [k, v] of [['sendit.best.v2', 'oops'], ['sendit.friends.v2', '{'], ['sendit.friends.v1.late', '7']]) kept.set(k, v);
check(loadBest() === 0 && loadFriends().length === 0 && loadFriends(true).length === 2, 'a damaged save reads as empty and leaves the old scores alone');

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
