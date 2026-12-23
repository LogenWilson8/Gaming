/**
 * The browser half of coins-lab.ts: the real ledger and the shop's purchases in a real browser's IndexedDB. The
 * same file runs as a worker, which stands in for another tab: its own thread and its own database connection.
 */
import { COINS, SAVE, payRun, type Payout } from '../src/game/coins';
import { CATALOG, STARTERS, buy, readWallet, wear, type ItemId } from '../src/game/shop';

/** Pays a run by a short name, with a real id made from it. */
const idOf = (name: string) => Array.from(name, (c) => c.charCodeAt(0).toString(16)).join('').padStart(32, '0');
const pay = (name: string, coins = 20, trail = 'run', score = 0) => payRun(idOf(name), trail, score, coins);

/** Runs to pay for, an item to buy or put on, or a first purchase that says when it is `gap` and then hangs. */
type Job = [name: string, coins: number][] | { buy: ItemId } | { wear: ItemId } | { gap: 'charged' | 'done' };
const worker = typeof document === 'undefined';
if (worker) onmessage = async (e: MessageEvent<Job>) => {
  const job = e.data;
  if ('gap' in job) return void hang(job.gap);
  postMessage(Array.isArray(job) ? await Promise.all(job.map(([name, coins]) => pay(name, coins))) : 'buy' in job ? await buy(job.buy) : await wear(job.wear));
};

const results: [boolean, string][] = [];
const check = (ok: boolean, what: string, got?: unknown) => results.push([ok, ok ? what : `${what}: got ${JSON.stringify(got)}`]);

const ask = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const wipe = () => ask(indexedDB.deleteDatabase(SAVE.db));
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** Opens the save by hand, runs `f` on it and closes it again. */
async function by<T>(version: number | undefined, f: (db: IDBDatabase) => T | Promise<T>, upgrade?: (db: IDBDatabase) => void) {
  const open = indexedDB.open(SAVE.db, version);
  open.onupgradeneeded = () => upgrade?.(open.result);
  const db = await ask(open);
  try { return await f(db); } finally { db.close(); }
}
const make = (db: IDBDatabase) => { db.createObjectStore(SAVE.store, { keyPath: 'id' }); };
const read = (db: IDBDatabase) => ask(db.transaction(SAVE.store).objectStore(SAVE.store).getAll()) as Promise<{ id: string; coins: number }[]>;
const rows = () => by(undefined, read);
const total = async () => (await rows()).reduce((n, r) => n + r.coins, 0);
const coins = (p: Payout) => (p.status === 'paid' ? p.total : p.status);
/** Whether there is a save at all, without making one. */
const exists = async () => (await indexedDB.databases()).some((d) => d.name === SAVE.db);
/** Keeps a transaction going until the returned function is called, so everything behind it waits. */
function hold(tx: IDBTransaction, store: IDBObjectStore) {
  let on = true;
  const again = () => { if (on) store.count().onsuccess = again; };
  again();
  return () => { on = false; return new Promise((ok) => tx.addEventListener('complete', ok)); };
}
/** Runs `f` while one browser method is replaced. */
async function broken<K extends string>(proto: Record<K, unknown>, name: K, by: (real: (...a: never[]) => unknown) => (...a: never[]) => unknown, f: () => Promise<void>) {
  const real = proto[name] as (...a: never[]) => unknown;
  proto[name] = by(real);
  try { await f(); } finally { proto[name] = real; }
}
/** Buys Night Lap and stops for good, for its tab to be killed: with everything written but not kept yet, or just after. */
function hang(gap: 'charged' | 'done') {
  const real = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...a) {
    const r = real.apply(this, a);
    if (gap === 'charged') { hold(this.transaction, this); r.addEventListener('success', () => postMessage(gap)); }
    else this.transaction.addEventListener('complete', () => { postMessage(gap); for (;;); });
    return r;
  };
  void buy('night-lap');
}
const boom = (): never => { throw new DOMException('test', 'InvalidStateError'); };

async function ledger() {
  // One run, asked for again and again.
  await wipe();
  const first = await pay('a', 38, 'run', 1375);
  check(JSON.stringify(first) === JSON.stringify({ status: 'paid', coins: 38, bonus: COINS.firstFinish, total: 88 }), 'the first finish on a trail pays the run and the bonus', first);
  for (let i = 0; i < 3; i++) await pay('a', 38, 'run', 1375);
  await Promise.all(Array.from({ length: 20 }, () => pay('a', 38, 'run', 1375)));
  const again = await pay('a', 38, 'run', 1375);
  check(JSON.stringify(again) === JSON.stringify({ status: 'paid', coins: 38, bonus: 0, total: 88 }), 'the same run 24 more times pays nothing and still shows its payout', again);
  for (const [what, p] of [['score', pay('a', 38, 'run', 1380)], ['coins', pay('a', 100, 'run', 1375)], ['trail', pay('a', 38, 'alpine', 1375)]] as const) check((await p).status === 'unavailable', `the same run with another ${what} is refused`, await p);
  check(await total() === 88, 'and changes nothing');
  const alpine = await pay('b', 27, 'alpine', 560);
  check(coins(alpine) === 88 + 27 + 50, 'the other trail has its own first finish bonus', alpine);
  for (let i = 0; i < 40; i++) await pay(`run${i}`);
  check(coins(await pay('a', 38, 'run', 1375)) === 165 + 800, 'the first run is still refused after 41 newer ones', await total());

  // Runs that make no sense never reach the save.
  const before = JSON.stringify(await rows());
  const good = [idOf('z'), 'run', 0, 20] as const;
  const wrong: [string, Parameters<typeof payRun>][] = [
    ['no id', ['', 'run', 0, 20]], ['a short id', ['abc', 'run', 0, 20]], ['an id in capitals', ['A'.repeat(32), 'run', 0, 20]], ['an unknown trail', [good[0], 'moon', 0, 20]],
    ...[NaN, Infinity, -1, 0.5, 2 ** 60].map((n): [string, Parameters<typeof payRun>] => [`score ${n}`, [good[0], 'run', n, 20]]),
    ...[NaN, Infinity, -20, 0, 19, 101, 20.5].map((n): [string, Parameters<typeof payRun>] => [`${n} coins`, [good[0], 'run', 0, n]]),
  ];
  for (const [what, args] of wrong) { const p = await payRun(...args); check(p.status === 'unavailable', `refused: ${what}`, p); }
  check(JSON.stringify(await rows()) === before, 'none of them changed the save');

  // Tabs racing: eight threads, each with 12 runs of its own and 12 that every thread tries to pay.
  await wipe();
  const tabs = Array.from({ length: 8 }, () => new Worker(import.meta.url, { type: 'module' }));
  const answers = await Promise.all(tabs.map((w, t) => new Promise<Payout[]>((ok) => {
    w.onmessage = (e) => ok(e.data);
    w.postMessage(Array.from({ length: 24 }, (_, i) => (i % 2 ? [`tab${t}-${i}`, 30] : [`shared-${i}`, 20])));
  })));
  tabs.forEach((w) => w.terminate());
  const all = answers.flat(), want = 8 * 12 * 30 + 12 * 20 + COINS.firstFinish;
  check(all.every((p) => p.status === 'paid'), '192 payouts from 8 threads at once all get an answer', all.find((p) => p.status !== 'paid'));
  check(await total() === want && (await rows()).length === 8 * 12 + 12 + 1, `they add up to exactly ${want} coins in 109 rows`, [await total(), (await rows()).length]);
  check(all.filter((p) => p.status === 'paid' && p.bonus).length === 1, 'only one of them gets the first finish bonus');
  check(Math.max(...all.map((p) => (p.status === 'paid' ? p.total : 0))) === want, 'the last answer shows the full total');

  // Years of riding.
  await wipe();
  await pay('h');
  await by(1, (db) => new Promise<void>((ok) => {
    const tx = db.transaction(SAVE.store, 'readwrite');
    for (let i = 0; i < 5000; i++) tx.objectStore(SAVE.store).add({ id: `run:${idOf(`old${i}`)}`, coins: 100, trail: 'run', score: 6000 });
    tx.oncomplete = () => ok();
  }));
  const t = performance.now(), p = await pay('i'), ms = performance.now() - t;
  check(coins(p) === 500_090 && ms < 1000, `a payout on top of 5,000 runs is right (${ms.toFixed(0)} ms, off the ride)`, p);
}

/** Saves this version must not touch. */
async function shapes() {
  await wipe();
  await by(3, (db) => ask(db.transaction('gear', 'readwrite').objectStore('gear').add('rust', 'jacket')), (db) => db.createObjectStore('gear'));
  const newer = await pay('c');
  check(newer.status === 'newer', 'a save from a newer game is refused', newer);
  check(await by(undefined, async (db) => db.version === 3 && [...db.objectStoreNames].join() === 'gear' && await ask(db.transaction('gear').objectStore('gear').get('jacket')) === 'rust'), 'and is left as it was');

  const run = { id: `run:${idOf('x')}`, trail: 'run', score: 0, coins: 20 };
  const bad: [string, object][] = [
    ...['900', undefined, NaN, Infinity, 1.5, 0, -120, 101, Number.MAX_SAFE_INTEGER, 20n].map((c): [string, object] => [`coins ${typeof c === 'string' ? `"${c}"` : c}`, { ...run, coins: c }]),
    ['no score', { id: run.id, trail: 'run', coins: 20 }], ['score "many"', { ...run, score: 'many' }], ['score below zero', { ...run, score: -1 }],
    ['an unknown trail', { ...run, trail: 'moon' }], ['a run on a trail with no bonus', { ...run, trail: 'alpine' }], ['an extra field', { ...run, extra: 1 }],
    ['a run id that is too short', { ...run, id: 'run:12' }], ['a numbered id', { ...run, id: 7 }], ['an unknown id', { id: 'gift:1', coins: 50 }],
    ['a purchase', { id: 'buy:jacket', coins: -20 }], ['a bonus with no run', { id: 'first:alpine', coins: 50 }], ['a bonus for an unknown trail', { id: 'first:moon', coins: 50 }],
  ];
  for (const [what, row] of bad) {
    await wipe();
    await pay('d');
    await by(1, (db) => ask(db.transaction(SAVE.store, 'readwrite').objectStore(SAVE.store).add(row)));
    const was = (await rows()).length, p = await pay('e'), now = (await rows()).length;
    check(p.status === 'damaged' && now === was && was === 3, `a row with ${what} stops payouts and is left as it was`, [p, was, now]);
  }
  await wipe();
  await by(1, (db) => ask(db.transaction(SAVE.store, 'readwrite').objectStore(SAVE.store).add({ id: 'first:run', coins: 5000 })), make);
  check((await pay('e')).status === 'damaged' && await total() === 5000, 'a bonus of 5,000 stops payouts');
  for (const [what, shape] of [['no store', () => {}], ['a store without its key', (db: IDBDatabase) => db.createObjectStore(SAVE.store)], ['another key', (db: IDBDatabase) => db.createObjectStore(SAVE.store, { keyPath: 'name' })],
    ['numbered rows', (db: IDBDatabase) => db.createObjectStore(SAVE.store, { keyPath: 'id', autoIncrement: true })], ['a second store', (db: IDBDatabase) => { make(db); db.createObjectStore('gear'); }]] as const) {
    await wipe();
    await by(1, () => {}, shape);
    const p = await pay('f');
    check(p.status === 'damaged', `a save with ${what} is refused`, p);
  }
}

/** Writes that fail, stall or lose their database. Nothing may be reported as failed and then paid. */
async function failures() {
  await wipe();
  await pay('a');
  const before = JSON.stringify(await rows()), same = async () => JSON.stringify(await rows()) === before;

  // Every call the payout makes, throwing.
  const calls: [string, object, string][] = [['open', IDBFactory.prototype, 'open'], ['transaction', IDBDatabase.prototype, 'transaction'], ['objectStore', IDBTransaction.prototype, 'objectStore'], ['getAll', IDBObjectStore.prototype, 'getAll'], ['add', IDBObjectStore.prototype, 'add']];
  for (const [what, proto, name] of calls) {
    let p: Payout | undefined;
    await broken(proto as Record<string, unknown>, name, () => boom, async () => { p = await pay('t', 20, 'alpine'); });
    check(p?.status === 'unavailable' && await same(), `${what} throws: not added, and nothing written`, p);
  }
  let p: Payout | undefined, left = 1;
  await broken(IDBObjectStore.prototype as never, 'add', (real) => function (this: IDBObjectStore, ...a) { if (!left--) boom(); return real.apply(this, a); }, async () => { p = await pay('t', 20, 'alpine'); });
  check(p?.status === 'unavailable' && await same(), 'the second add throws: the first is taken back', p);
  left = 1;
  await broken(IDBObjectStore.prototype as never, 'add', (real) => function (this: IDBObjectStore, ...a) { const r = real.apply(this, a); if (!left--) this.transaction.abort(); return r; }, async () => { p = await pay('t', 20, 'alpine'); });
  check(p?.status === 'unavailable' && await same(), 'the write dies between the run and its bonus: neither is kept', p);
  await broken(IDBDatabase.prototype as never, 'transaction', (real) => function (this: IDBDatabase, ...a) { this.close(); return real.apply(this, a); }, async () => { p = await pay('t', 20, 'alpine'); });
  check(p?.status === 'unavailable' && await same(), 'the database closes just before the write: not added', p);
  check(coins(await pay('t', 20, 'alpine')) === 70 + 70, 'after all of that the same run can still be paid');

  // Making the save fails: no empty save is left behind to look damaged later.
  await wipe();
  await broken(IDBDatabase.prototype as never, 'createObjectStore', () => boom, async () => { p = await pay('n'); });
  check(p?.status === 'unavailable' && !(await exists()), 'the first save cannot be made: not added, nothing left behind', p);
  check(coins(await pay('n')) === 70, 'and the next try makes it');

  const { wait, grace } = SAVE;
  Object.assign(SAVE, { wait: 250, grace: 250 });
  // Another tab is still making the save, so the open waits.
  await wipe();
  const making = indexedDB.open(SAVE.db, 1);
  let release: () => Promise<unknown> = async () => 0;
  await new Promise<void>((ok) => { making.onupgradeneeded = () => { release = hold(making.transaction!, making.result.createObjectStore(SAVE.store, { keyPath: 'id' })); ok(); }; });
  let t = performance.now();
  p = await pay('late');
  let ms = performance.now() - t;
  check(p.status === 'unavailable' && ms < 1000, `the open never answers: not added after ${ms.toFixed(0)} ms`, p);
  await release(); making.result.close(); await sleep(150);
  check((await rows()).length === 0, 'and when it answers late the run is not paid behind the player\'s back', await rows());

  // The save is being deleted, but an old tab still has it open, so ours is next in line to make a new one.
  const last = await ask(indexedDB.open(SAVE.db, 1));
  const gone = wipe();
  p = await pay('late');
  last.close(); await gone; await sleep(150);
  check(p.status === 'unavailable' && !(await exists()), 'a new save that could only be made too late is not made', p);
  await by(1, () => {}, make);

  // Another tab holds the ledger, so the write waits.
  const other = await ask(indexedDB.open(SAVE.db, 1));
  let tx = other.transaction(SAVE.store, 'readwrite');
  release = hold(tx, tx.objectStore(SAVE.store));
  p = await pay('late');
  check(p.status === 'unavailable', 'the write never starts: not added', p);
  await release(); await sleep(150);
  check((await rows()).length === 0, 'and it stays that way once the other tab is done', await rows());

  // The browser neither stops nor finishes in time: the only answer that is not a yes or a no.
  tx = other.transaction(SAVE.store, 'readwrite');
  release = hold(tx, tx.objectStore(SAVE.store));
  await broken(IDBTransaction.prototype as never, 'abort', () => boom, async () => { p = await pay('open'); });
  check(p.status === 'unconfirmed', 'a write that can no longer be stopped is called unconfirmed, not failed', p);
  await release(); await sleep(150); other.close();
  const settled = await pay('open');
  check(JSON.stringify(settled) === JSON.stringify({ status: 'paid', coins: 20, bonus: 0, total: 70 }), 'it did get written, once, and asking again shows it', settled);
  await by(1, (db) => ask(db.transaction(SAVE.store, 'readwrite').objectStore(SAVE.store).add({ id: 'gift:1', coins: 50 })));
  await broken(IDBTransaction.prototype as never, 'abort', () => boom, async () => { p = await pay('g'); });
  check(p.status === 'damaged' && (await rows()).length === 3, 'a damaged save is called damaged even if the browser will not stop', p);
  Object.assign(SAVE, { wait, grace });

  // Another tab upgrades or deletes the save in the middle of payouts.
  await wipe();
  const paying = Promise.all(Array.from({ length: 6 }, (_, i) => pay(`up${i}`)));
  const upgraded = by(3, (db) => db.version, () => {});
  const got = await paying;
  await upgraded;
  const kept = (await rows()).filter((r) => r.id.startsWith('run:')).length;
  check(got.every((g) => g.status === 'paid' || g.status === 'newer') && got.filter((g) => g.status === 'paid').length === kept, 'a newer game takes over during six payouts: every one marked paid is there, no other', [got.map(coins), kept]);
  await wipe();
  const answers = Promise.all(Array.from({ length: 6 }, (_, i) => pay(`del${i}`)));
  await wipe();
  check((await answers).every((g) => g.status !== 'unconfirmed'), 'the save is deleted during six payouts: every one still gets an answer', await answers);

  // No storage.
  const real = Object.getOwnPropertyDescriptor(self, 'indexedDB')!;
  for (const [what, d] of [['missing', { value: undefined }], ['blocked', { value: { open: boom } }], ['forbidden', { get: boom }]] as const) {
    Object.defineProperty(self, 'indexedDB', { configurable: true, ...d });
    p = await pay('g');
    check(p.status === 'unavailable', `storage ${what}: not added, no error`, p);
  }
  Object.defineProperty(self, 'indexedDB', real);
}

const make2 = (db: IDBDatabase) => { make(db); db.createObjectStore(SAVE.gear, { keyPath: 'slot' }); };
/** A sound save with whole runs worth `coins`, at version 1 or 2. */
async function rich(coins: number, version = 1, more: object[] = [], gear: object[] = []) {
  await wipe();
  await by(version, (db) => new Promise<void>((ok, no) => {
    const tx = db.transaction([...db.objectStoreNames], 'readwrite'), ledger = tx.objectStore(SAVE.store);
    ledger.add({ id: 'first:run', coins: COINS.firstFinish });
    for (let left = coins - COINS.firstFinish, n = 0; left > 0; n++) {
      const c = left > 120 ? 100 : left > 100 ? left - 20 : left;
      ledger.add({ id: `run:${idOf(`rich${n}`)}`, coins: c, trail: 'run', score: 0 });
      left -= c;
    }
    for (const row of more) ledger.add(row);
    for (const row of gear) tx.objectStore(SAVE.gear).add(row);
    tx.oncomplete = () => ok(); tx.onabort = () => no(tx.error);
  }), version > 1 ? make2 : make);
}
/** Everything in the save, as text. */
const all = () => by(undefined, async (db) => JSON.stringify([db.version, await read(db), db.version > 1 ? await ask(db.transaction(SAVE.gear).objectStore(SAVE.gear).getAll()) : null]));
const versionNow = () => by(undefined, (db) => db.version);
type Answer = Awaited<ReturnType<typeof buy>>;
/** "status coins outfit board owned", for short checks. */
const tell = (p: Answer) => ('coins' in p ? `${p.status} ${p.coins} ${p.worn.outfit} ${p.worn.board} ${p.owned.filter((id) => CATALOG.find((i) => i.id === id)!.price).join('+') || 'none'}` : p.status);
const is = async (p: Answer | Promise<Answer>, want: string, what: string) => { const got = tell(await p); check(got === want, what, got); };

/** Moving up to version 2, buying and wearing. */
async function shop() {
  const none = `${STARTERS.outfit} ${STARTERS.board} none`;
  // Looking never makes or moves a save.
  await wipe();
  await is(readWallet(), `ok 0 ${none}`, 'no save yet: no coins, starters on');
  await is(buy('night-lap'), `short 0 ${none}`, 'buying with no save is refused');
  await is(wear('sage-day'), `ok 0 ${none}`, 'the starter is already on');
  await is(wear('contour'), `locked 0 ${none}`, 'an item that is not owned cannot be put on');
  check(!(await exists()), 'none of that made a save');

  // Version 1 to 2, with the coins somebody already earned.
  await wipe();
  await pay('a', 38, 'run', 1375); await pay('b', 27, 'alpine', 560);
  for (let i = 0; i < 6; i++) await pay(`more${i}`, 60);
  const old = await rows(), was = await all();
  await is(readWallet(), `ok 525 ${none}`, 'a version 1 save shows its 525 coins');
  await is(wear('ridge-day'), `ok 525 ${none}`, 'putting on a starter there changes nothing');
  check(await all() === was && await versionNow() === 1, 'and it stays at version 1, row for row');
  await is(buy('night-lap'), 'ok 405 night-lap ridge-day night-lap', 'the first purchase takes 120 coins and puts the outfit on');
  const kept = (await rows()).filter((r) => !r.id.startsWith('buy:'));
  check(await versionNow() === 2 && JSON.stringify(kept) === JSON.stringify(old), 'the save is version 2 now, and all 10 old rows are exactly as they were', kept);
  check(JSON.stringify((await rows()).filter((r) => r.id.startsWith('buy:'))) === '[{"id":"buy:night-lap","coins":-120}]', 'the purchase is one row');
  check(coins(await pay('c', 20)) === 425, 'the next run still pays, into the same total');
  check(coins(await pay('a', 38, 'run', 1375)) === 425, 'and an old run still never pays twice');
  await is(buy('last-light'), 'ok 65 night-lap last-light night-lap+last-light', 'a board at 360 leaves 65');
  await is(buy('contour'), 'short 65 night-lap last-light night-lap+last-light', 'one that costs more than is left is refused');
  await is(buy('last-light'), 'owned 65 night-lap last-light night-lap+last-light', 'buying it again charges nothing');
  await is(buy('sage-day'), 'owned 65 night-lap last-light night-lap+last-light', 'a starter cannot be bought');
  await is(wear('sage-day'), 'ok 65 sage-day last-light night-lap+last-light', 'back to the starter outfit, board stays on');
  await is(wear('rust-belt'), 'locked 65 sage-day last-light night-lap+last-light', 'an outfit that is not owned cannot be put on');
  await is(readWallet(), 'ok 65 sage-day last-light night-lap+last-light', 'reading it back shows the same');

  // To the coin.
  await rich(260); await is(buy('rust-belt'), 'ok 0 rust-belt ridge-day rust-belt', 'exactly enough coins: bought, 0 left');
  await rich(259); const short = await all();
  await is(buy('rust-belt'), `short 259 ${none}`, 'one coin short: refused');
  check(await all() === short, 'and the save is untouched, still version 1');
  for (const id of ['', 'jacket', 'toString', '__proto__']) { const p = [await buy(id as ItemId), await wear(id as ItemId)]; check(p.every((x) => x.status === 'unavailable') && await all() === short, `an item called "${id}" is refused`, p); }

  // Tabs racing for the same coins, starting from version 1.
  const race = async (jobs: Job[]) => {
    const tabs = jobs.map(() => new Worker(import.meta.url, { type: 'module' }));
    const got = await Promise.all(tabs.map((w, i) => new Promise<Answer>((ok) => { w.onmessage = (e) => ok(e.data); w.postMessage(jobs[i]); })));
    tabs.forEach((w) => w.terminate());
    return got.map((p) => p.status);
  };
  const tally = (s: string[]) => [...new Set(s)].sort().map((k) => `${s.filter((x) => x === k).length} ${k}`).join(', ');
  await rich(1000);
  let got = tally(await race(Array.from({ length: 8 }, () => ({ buy: 'night-lap' }))));
  check(got === '1 ok, 7 owned' && await total() === 880, 'eight tabs buy the same outfit at once: one charge', [got, await total()]);
  await rich(400);
  got = tally(await race((['night-lap', 'rust-belt', 'contour', 'last-light', 'night-lap', 'rust-belt', 'contour', 'last-light'] as ItemId[]).map((id) => ({ buy: id }))));
  const left = await total(), paid = (await rows()).filter((r) => r.id.startsWith('buy:'));
  check(left >= 0 && left === 400 + paid.reduce((n, r) => n + r.coins, 0) && got.startsWith(`${paid.length} ok`), `eight tabs want more than 400 coins can buy: ${got}, ${left} left`, [got, left, paid]);
  await rich(1000);
  const mixed = await race([{ buy: 'night-lap' }, [['x1', 40], ['x2', 40]], { buy: 'contour' }, [['x1', 40], ['x3', 40]], { wear: 'sage-day' }]);
  check(await total() === 1000 - 300 + 120, 'buying while other tabs finish runs: every coin is accounted for', [mixed, await total()]);
  await rich(1000);
  const same = await Promise.all(Array.from({ length: 12 }, () => buy('contour')));
  check(tally(same.map((p) => p.status)) === '1 ok, 11 owned' && await total() === 820, 'twelve taps in one tab: one charge', same.map(tell));

  // What the save says, checked before it is believed.
  const bought = { id: 'buy:night-lap', coins: -120 };
  for (const [what, gear, want] of [
    ['an item nobody owns', [{ slot: 'outfit', item: 'rust-belt' }], 'sage-day ridge-day'], ['an item that does not exist', [{ slot: 'outfit', item: 'cape' }], 'sage-day ridge-day'],
    ['a board as an outfit', [{ slot: 'outfit', item: 'contour' }], 'sage-day ridge-day'], ['no item', [{ slot: 'board' }], 'sage-day ridge-day'],
    ['a number', [{ slot: 'board', item: 7 }, { slot: 'outfit', item: 'night-lap' }], 'night-lap ridge-day'], ['another slot', [{ slot: 'hat', item: 'night-lap' }], 'sage-day ridge-day'],
  ] as [string, object[], string][]) {
    await rich(200, 2, [bought], gear);
    const before = await all();
    await is(readWallet(), `ok 80 ${want} night-lap`, `worn gear that says ${what}: starter in that place, coins and items kept`);
    check(await all() === before, 'and the save is left as it was');
  }
  await rich(500, 2, [{ id: 'buy:old-cape', coins: -90 }, { id: 'buy:contour', coins: -150 }], [{ slot: 'board', item: 'contour' }]);
  await is(readWallet(), 'ok 260 sage-day contour contour', 'a retired item and an old price stay paid for');
  for (const [what, row] of [['a free purchase', { id: 'buy:contour', coins: 0 }], ['a purchase that pays', { id: 'buy:contour', coins: 180 }], ['half a coin', { id: 'buy:contour', coins: -0.5 }], ['a purchase with no item', { id: 'buy:', coins: -5 }],
    ['more spent than earned', { id: 'buy:contour', coins: -201 }], ['a purchase with a note', { id: 'buy:contour', coins: -180, note: 1 }], ['an unknown row', { id: 'gift:1', coins: 5 }]] as [string, object][]) {
    await rich(200, 2, [row]);
    const before = await all(), p = [await readWallet(), await buy('night-lap'), await wear('sage-day'), await pay('z')].map((x) => x.status);
    check(p.every((x) => x === 'damaged') && await all() === before, `${what} stops everything and is left as it was`, p);
  }
  for (const [what, shape] of [['no gear store', make], ['a gear store without its key', (db: IDBDatabase) => { make(db); db.createObjectStore(SAVE.gear); }], ['a third store', (db: IDBDatabase) => { make2(db); db.createObjectStore('hats'); }]] as const) {
    await wipe(); await by(2, () => {}, shape);
    const p = [await readWallet(), await buy('night-lap'), await pay('z')].map((x) => x.status);
    check(p.every((x) => x === 'damaged'), `version 2 with ${what} is refused`, p);
  }
  await rich(300); await by(1, (db) => ask(db.transaction(SAVE.store, 'readwrite').objectStore(SAVE.store).add({ id: 'gift:1', coins: 500 })));
  let before = await all();
  await is(buy('night-lap'), 'damaged', 'a damaged version 1 save is not moved up');
  check(await all() === before, 'and is left as it was');
  await wipe(); await by(3, () => {}, make2);
  const p3 = [await readWallet(), await buy('night-lap'), await wear('sage-day')].map((x) => x.status);
  check(p3.every((x) => x === 'newer') && await versionNow() === 3, 'a save from a newer game is read by nobody here and changed by nobody', p3);

  // Going back to the last release, which knows version 1 only, and forward again.
  await rich(500); await buy('night-lap'); before = await all();
  const back = await new Promise((ok) => { const o = indexedDB.open(SAVE.db, 1); o.onerror = () => ok(o.error?.name); o.onsuccess = () => ok('opened'); });
  check(back === 'VersionError' && await all() === before, 'an older game is kept out of a version 2 save and changes nothing', back);
  await is(readWallet(), 'ok 380 night-lap ridge-day night-lap', 'and it is all there when the newer game is back');

  // Purchases that fail: all or nothing.
  await rich(500, 2); before = await all();
  for (const [what, proto, name] of [['transaction', IDBDatabase.prototype, 'transaction'], ['add', IDBObjectStore.prototype, 'add'], ['put', IDBObjectStore.prototype, 'put']] as [string, object, string][]) {
    let p: Answer = { status: 'damaged' };
    await broken(proto as Record<string, unknown>, name, () => boom, async () => { p = await buy('night-lap'); });
    check(p.status === 'unavailable' && await all() === before, `${what} throws: not charged, not owned`, p);
  }
  await broken(IDBObjectStore.prototype as never, 'put', (real) => function (this: IDBObjectStore, ...a) { const r = real.apply(this, a); this.transaction.abort(); return r; }, async () => { await is(buy('night-lap'), 'unavailable', 'the write dies after the charge and before the end'); });
  check(await all() === before, 'and the charge is taken back');
  await is(buy('night-lap'), 'ok 380 night-lap ridge-day night-lap', 'after all of that it can still be bought, once');

  const { wait, grace } = SAVE;
  Object.assign(SAVE, { grace: 250 });
  // An older tab that will not let go of version 1.
  await rich(500); before = await all();
  const stuck = await ask(indexedDB.open(SAVE.db, 1)), t = performance.now();
  await is(buy('night-lap'), 'blocked', 'another tab keeps the old version open: not bought');
  check(performance.now() - t < 1500, 'and answered in good time');
  stuck.close(); await sleep(150);
  check(await all() === before, 'once it lets go, nothing is bought behind the player\'s back');
  // One that lets go in time.
  const slow = await ask(indexedDB.open(SAVE.db, 1));
  setTimeout(() => slow.close(), 100);
  await is(buy('night-lap'), 'ok 380 night-lap ridge-day night-lap', 'another tab lets go after a moment: bought');

  // The browser neither stops nor finishes a purchase in time.
  Object.assign(SAVE, { wait: 400 });
  const other = await ask(indexedDB.open(SAVE.db)), tx = other.transaction(SAVE.store, 'readwrite');
  const release = hold(tx, tx.objectStore(SAVE.store));
  await broken(IDBTransaction.prototype as never, 'abort', () => boom, async () => { await is(buy('contour'), 'unconfirmed', 'a purchase that can no longer be stopped is called unconfirmed'); });
  await release(); await sleep(150); other.close();
  await is(buy('contour'), 'owned 200 night-lap contour night-lap+contour', 'it went through once, and trying again charges nothing');
  const busy = await ask(indexedDB.open(SAVE.db)), tx2 = busy.transaction(SAVE.store, 'readwrite'), free = hold(tx2, tx2.objectStore(SAVE.store));
  await is(wear('sage-day'), 'unavailable', 'a change of gear that never starts is not saved');
  await is(readWallet(), 'unavailable', 'reading behind a stuck tab gives up too');
  await free(); await sleep(150); busy.close();
  Object.assign(SAVE, { wait, grace });
  await is(readWallet(), 'ok 200 night-lap contour night-lap+contour', 'and the save is as it was');

  // No storage.
  const real = Object.getOwnPropertyDescriptor(self, 'indexedDB')!;
  Object.defineProperty(self, 'indexedDB', { configurable: true, get: boom });
  const p = [await readWallet(), await buy('contour'), await wear('sage-day')].map((x) => x.status);
  Object.defineProperty(self, 'indexedDB', real);
  check(p.every((x) => x === 'unavailable'), 'storage forbidden: an answer, no error', p);
}

/** What the last release does after a run: it opens the save as version 1 and adds rows. */
const older = async (name: string) => {
  await by(1, (db) => new Promise<void>((ok, no) => {
    const tx = db.transaction(SAVE.store, 'readwrite');
    tx.objectStore(SAVE.store).add({ id: `run:${idOf(name)}`, coins: 20, trail: 'run', score: 0 });
    tx.oncomplete = () => ok(); tx.onabort = () => no(tx.error);
  }));
  return total();
};

/** The first purchase in a version 1 save: the new version, the charge and the gear are one write. */
async function first() {
  const none = `${STARTERS.outfit} ${STARTERS.board} none`, bought = 'ok 380 night-lap ridge-day night-lap';
  let before = '';
  const start = async () => { await rich(500); before = await all(); };
  /** Nothing changed, and the last release can still pay. */
  const whole = async (what: string) => {
    const same = await all() === before && await versionNow() === 1, paid = same && await older('back');
    check(same && paid === 520, `${what}: still version 1, every row the same, and the last release still pays`, [same, paid]);
  };
  type Real = (...a: never[]) => unknown;
  const store = IDBObjectStore.prototype as never, database = IDBDatabase.prototype as never, dealing = IDBTransaction.prototype as never;

  // One transaction does it all.
  await start();
  let extra = 0;
  await broken(database, 'transaction', (real) => function (this: IDBDatabase, ...a) { extra++; return real.apply(this, a); }, async () => { await is(buy('night-lap'), bought, 'a first purchase'); });
  check(extra === 0 && await versionNow() === 2 && await total() === 380, 'is made in the upgrade itself, with no second transaction', extra);

  // Each call it makes, throwing.
  for (const [what, proto, name] of [['open', IDBFactory.prototype, 'open'], ['objectStore', dealing, 'objectStore'], ['getAll', store, 'getAll'], ['createObjectStore', database, 'createObjectStore'], ['add', store, 'add'], ['put', store, 'put']] as [string, object, string][]) {
    await start();
    let p: Answer = { status: 'blocked' };
    await broken(proto as Record<string, unknown>, name, () => boom, async () => { p = await buy('night-lap'); });
    check(['unavailable', 'damaged'].includes(p.status), `${what} throws in a first purchase: not bought`, p);
    await whole(`${what} throws`);
  }
  // Dropped by the browser half way, as a full disk does.
  const abortAfter = (real: Real) => function (this: { transaction?: IDBTransaction }, ...a: never[]) { const r = real.apply(this, a) as IDBRequest & IDBObjectStore; (this.transaction instanceof IDBTransaction ? this.transaction : r.transaction!).abort(); return r; };
  for (const [what, proto, name] of [['the new store', database, 'createObjectStore'], ['the charge', store, 'add'], ['the gear', store, 'put']] as [string, never, never][]) {
    await start();
    await broken(proto, name, abortAfter as never, async () => { await is(buy('night-lap'), 'unavailable', `a first purchase dropped right after ${what}: not bought`); });
    await whole(`dropped after ${what}`);
  }
  await start();
  await broken(store, 'add', (real) => function (this: IDBObjectStore, ...a) { real.apply(this, a); return real.apply(this, a); }, async () => { await is(buy('night-lap'), 'unavailable', 'the browser refuses the row: not bought'); });
  await whole('a refused row');
  await is(buy('night-lap'), 'ok 400 night-lap ridge-day night-lap', 'and after a failure it can still be bought, once');

  // The tab dies.
  const kill = async (gap: 'charged' | 'done') => {
    await start();
    const tab = new Worker(import.meta.url, { type: 'module' });
    await Promise.race([sleep(5000), new Promise((ok) => { tab.onmessage = ok; tab.postMessage({ gap }); })]);
    tab.terminate();
  };
  await kill('charged');
  await whole('the tab dies with the charge and the gear written but not kept');
  await kill('done');
  await is(readWallet(), bought, 'the tab dies right after: bought, charged once and put on');
  await is(buy('night-lap'), 'owned 380 night-lap ridge-day night-lap', 'and buying it again charges nothing');

  // Nothing to write, so nothing moves up.
  await start();
  await is(buy('sage-day'), `owned 500 ${none}`, 'a starter costs nothing');
  await is(buy('ridge-day'), `owned 500 ${none}`, 'and so does the other');
  await whole('buying a starter');
  await start();
  const watching = await ask(indexedDB.open(SAVE.db, 1));
  await is(buy('sage-day'), `owned 500 ${none}`, 'a starter does not wait for another tab either');
  watching.close();
  await rich(100); before = await all();
  await is(buy('night-lap'), `short 100 ${none}`, 'too few coins: refused');
  check(await all() === before && await older('back') === 120, 'still version 1, and the last release still pays');
  await wipe();
  await is(buy('sage-day'), `owned 0 ${none}`, 'a starter with no save');
  check(!(await exists()), 'makes none');

  // Two tabs, two first purchases.
  await rich(500);
  const two = await Promise.all((['night-lap', 'contour'] as ItemId[]).map((id) => new Promise<Answer>((ok) => { const w = new Worker(import.meta.url, { type: 'module' }); w.onmessage = (e) => { ok(e.data); w.terminate(); }; w.postMessage({ buy: id }); })));
  check(two.every((p) => p.status === 'ok') && await total() === 200 && (await rows()).filter((r) => r.id.startsWith('buy:')).length === 2, 'two tabs each make a first purchase: both bought, each charged once', two.map(tell));

  // The opening fails after the purchase is kept: the answer is still yes.
  await start();
  await broken(database, 'createObjectStore', (real) => function (this: IDBDatabase, ...a) { const r = real.apply(this, a); this.close(); return r; }, async () => { await is(buy('night-lap'), bought, 'the save closes under a purchase that was kept: bought'); });
  await is(readWallet(), bought, 'and it is there');

  // Time. Everything has to fit in one wait, plus one grace if the browser will not stop.
  // A write that has to succeed always gets the full time: a busy disk can take most of a second.
  const { wait, grace } = SAVE;
  Object.assign(SAVE, { wait: 600, grace: 400 });
  let release: () => Promise<unknown> = async () => 0;
  const slowPut = (real: Real) => function (this: IDBObjectStore, ...a: never[]) { const r = real.apply(this, a); release = hold(this.transaction, this); return r; };
  const timed = async (f: () => Promise<unknown>) => { const t = performance.now(); await f(); return performance.now() - t; };
  await start();
  let ms = await timed(() => broken(store, 'put', slowPut as never, async () => { await is(buy('night-lap'), 'unavailable', 'a first purchase that takes too long: stopped, not bought'); }));
  check(ms > 550 && ms < 850, `answered after ${ms.toFixed(0)} of 600 ms`, ms);
  void release();
  await whole('a purchase stopped for time');
  // Blocked for a while, then slow: the clock is not started again.
  await start();
  const old = await ask(indexedDB.open(SAVE.db, 1));
  setTimeout(() => old.close(), 300);
  ms = await timed(() => broken(store, 'put', slowPut as never, async () => { await is(buy('night-lap'), 'unavailable', 'blocked first and slow after: not bought'); }));
  check(ms > 550 && ms < 820, `both waits together: ${ms.toFixed(0)} of 600 ms`, ms);
  void release();
  await whole('blocked and then stopped for time');
  // The same for a payout: the opening waits, then the write does, and then the browser will not stop.
  await start();
  Object.assign(SAVE, { wait: 1500 });
  const upgrade = indexedDB.open(SAVE.db, 2);
  let opened: () => Promise<unknown> = async () => 0;
  await new Promise<void>((ok) => { upgrade.onupgradeneeded = () => { opened = hold(upgrade.transaction!, upgrade.result.createObjectStore(SAVE.gear, { keyPath: 'slot' })); ok(); }; });
  setTimeout(() => { void opened(); }, 700);
  const db = ask(upgrade);
  let paid: Payout | undefined;
  ms = await timed(() => broken(dealing, 'abort', () => boom, async () => {
    await broken(store, 'add', slowPut as never, async () => { paid = await pay('slow'); });
  }));
  check(paid?.status === 'unconfirmed' && ms < 2250, `a payout with a slow opening, a slow write and no way to stop: ${ms.toFixed(0)} of 1,900 ms at most`, [paid, ms]);
  await release(); (await db).close();
  check(await total() === 520, 'and it was written once');

  // The browser will not stop the first purchase: never called failed.
  await start();
  Object.assign(SAVE, { wait: 600 });
  ms = await timed(() => broken(dealing, 'abort', () => boom, () => broken(store, 'put', slowPut as never, async () => { await is(buy('night-lap'), 'unconfirmed', 'a first purchase that can no longer be stopped is called unconfirmed'); })));
  check(ms > 950 && ms < 1250, `after ${ms.toFixed(0)} of 1,000 ms`, ms);
  Object.assign(SAVE, { wait, grace });
  const then = readWallet();
  await release();
  await is(then, bought, 'reading the save waits for it and shows how it ended: bought');
  await is(buy('night-lap'), 'owned 380 night-lap ridge-day night-lap', 'and trying again charges nothing');
  await start();
  Object.assign(SAVE, { wait: 600 });
  setTimeout(() => { void release(); }, 800);
  await broken(dealing, 'abort', () => boom, () => broken(store, 'put', slowPut as never, async () => { await is(buy('night-lap'), bought, 'one that ends while it is being stopped is called what it is: bought'); }));
  check(await total() === 380 && await versionNow() === 2, 'and charged once');
  Object.assign(SAVE, { wait, grace });
}

if (!worker) {
  addEventListener('error', (e) => check(false, `page error ${e.message}`));
  addEventListener('unhandledrejection', (e) => check(false, `unhandled rejection ${e.reason}`));
  const everything = async () => { await ledger(); await shapes(); await failures(); await shop(); await first(); await wipe(); await sleep(100); check(true, 'no error reached the page'); };
  everything().catch((e) => check(false, `stopped by ${e}`)).then(() => fetch('/done', { method: 'POST', body: JSON.stringify(results) }));
}
