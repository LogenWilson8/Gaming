/**
 * SEND IT coins lab: what a run earns (in Node), then the ledger and the shop's purchases in a real browser (coins-page.ts).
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
import type { RideInput } from '../src/input/input';

let failed = 0, count = 0;
const check = (ok: boolean, what: string) => { count++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); };

console.log('What a run earns');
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
