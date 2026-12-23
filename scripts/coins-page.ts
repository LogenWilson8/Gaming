/**
 * The browser half of coins-lab.ts: the real ledger in a real browser's IndexedDB. The same file runs
 * as a worker, which stands in for another tab: its own thread and its own database connection.
 */
import { COINS, SAVE, payRun, type Payout } from '../src/game/coins';

/** Pays a run by a short name, with a real id made from it. */
const idOf = (name: string) => Array.from(name, (c) => c.charCodeAt(0).toString(16)).join('').padStart(32, '0');
const pay = (name: string, coins = 20, trail = 'run', score = 0) => payRun(idOf(name), trail, score, coins);

type Job = [name: string, coins: number][];
const worker = typeof document === 'undefined';
if (worker) onmessage = async (e: MessageEvent<Job>) => postMessage(await Promise.all(e.data.map(([name, coins]) => pay(name, coins))));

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
  return () => { on = false; return new Promise((ok) => { tx.oncomplete = ok; }); };
}
/** Runs `f` while one browser method is replaced. */
async function broken<K extends string>(proto: Record<K, unknown>, name: K, by: (real: (...a: never[]) => unknown) => (...a: never[]) => unknown, f: () => Promise<void>) {
  const real = proto[name] as (...a: never[]) => unknown;
  proto[name] = by(real);
  try { await f(); } finally { proto[name] = real; }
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
  await by(2, (db) => ask(db.transaction('gear', 'readwrite').objectStore('gear').add('rust', 'jacket')), (db) => db.createObjectStore('gear'));
  const newer = await pay('c');
  check(newer.status === 'newer', 'a save from a newer game is refused', newer);
  check(await by(undefined, async (db) => db.version === 2 && [...db.objectStoreNames].join() === 'gear' && await ask(db.transaction('gear').objectStore('gear').get('jacket')) === 'rust'), 'and is left as it was');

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

  // An upgrade that an older tab blocks: the browser's own `blocked` event.
  const old = await ask(indexedDB.open(SAVE.db, 1));
  SAVE.version = 2; SAVE.wait = 60_000;
  t = performance.now();
  p = await pay('late');
  ms = performance.now() - t;
  SAVE.version = 1; SAVE.wait = 250;
  check(p.status === 'unavailable' && ms < 1000, 'the open is blocked by another tab: answered at once', p);
  old.close(); await sleep(150);
  check(await by(undefined, async (db) => db.version === 1 && (await read(db)).length === 0), 'and once unblocked it changes nothing');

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
  const upgraded = by(2, (db) => db.version, () => {});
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

if (!worker) {
  addEventListener('error', (e) => check(false, `page error ${e.message}`));
  addEventListener('unhandledrejection', (e) => check(false, `unhandled rejection ${e.reason}`));
  const all = async () => { await ledger(); await shapes(); await failures(); await wipe(); await sleep(100); check(true, 'no error reached the page'); };
  all().catch((e) => check(false, `stopped by ${e}`)).then(() => fetch('/done', { method: 'POST', body: JSON.stringify(results) }));
}
