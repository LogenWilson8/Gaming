/**
 * The browser half of xp-lab.ts: the real XP save in a real browser's IndexedDB, next to a real coin save. The same
 * file runs as a worker, which stands in for another tab: its own thread and its own database connection.
 */
import { SAVE, payRun } from '../src/game/coins';
import { buy, readWallet } from '../src/game/shop';
import { XP_SAVE, readXp, saveXp, type Earned, type XpAnswer } from '../src/game/xp';

const idOf = (name: string) => Array.from(name, (c) => c.charCodeAt(0).toString(16)).join('').padStart(32, '0');
const EARNED: Earned = { ride: 20, families: ['grab', 'spin'], flow: true, xp: 90 };
const LOW: Earned = { ride: 5, families: [], flow: false, xp: 25 };
const save = (name: string, e = EARNED, trail = 'run') => saveXp(idOf(name), trail, e);

/** Runs to save, or one save that says when it is `gap`. */
type Job = string[] | { gap: 'written' | 'done' };
const worker = typeof document === 'undefined';
if (worker) onmessage = async (e: MessageEvent<Job>) => {
  if ('gap' in e.data) return void hang(e.data.gap);
  postMessage(await Promise.all(e.data.map((name) => save(name))));
};

const results: [boolean, string][] = [];
const check = (ok: boolean, what: string, got?: unknown) => results.push([ok, ok ? what : `${what}: got ${JSON.stringify(got)}`]);
const ask = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const wipe = () => ask(indexedDB.deleteDatabase(XP_SAVE.db));
/** Opens a save by hand, runs `f` on it and closes it again. */
async function by<T>(version: number | undefined, f: (db: IDBDatabase) => T | Promise<T>, upgrade?: (db: IDBDatabase) => void, name = XP_SAVE.db) {
  const open = indexedDB.open(name, version);
  open.onupgradeneeded = () => upgrade?.(open.result);
  const db = await ask(open);
  try { return await f(db); } finally { db.close(); }
}
const make = (db: IDBDatabase) => { db.createObjectStore(XP_SAVE.store, { keyPath: 'id' }); };
const exists = async () => (await indexedDB.databases()).some((d) => d.name === XP_SAVE.db);
const put = (rows: object[]) => by(1, (db) => new Promise<void>((ok, no) => {
  const tx = db.transaction(XP_SAVE.store, 'readwrite');
  for (const r of rows) tx.objectStore(XP_SAVE.store).put(r);
  tx.oncomplete = () => ok(); tx.onabort = () => no(tx.error);
}), make);
/** A whole database as text: its version, stores and every row. */
const dump = (name = XP_SAVE.db) => by(undefined, async (db) => {
  const out: unknown[] = [db.version];
  for (const s of db.objectStoreNames) { const store = db.transaction(s).objectStore(s); out.push([s, store.keyPath, store.autoIncrement, await ask(store.getAllKeys()), await ask(store.getAll())]); }
  return JSON.stringify(out, (_, v) => (typeof v === 'bigint' ? `${v}n` : v));
}, undefined, name);
const row = (name: string, e = EARNED, trail = 'run') => ({ id: `run:${idOf(name)}`, trail, ride: e.ride, families: e.families.join(), flow: e.flow, xp: e.xp });
/** "status xp total runs", for short checks. */
const tell = (a: XpAnswer) => ('total' in a ? `${a.status} ${a.xp} ${a.total} ${a.runs}` : a.status);
const is = async (a: XpAnswer | Promise<XpAnswer>, want: string, what: string) => { const got = tell(await a); check(got === want, what, got); };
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
/** Saves a run and says when its tab is to be killed: with the row written but not kept yet, or just after. */
function hang(gap: 'written' | 'done') {
  const real = IDBObjectStore.prototype.add;
  IDBObjectStore.prototype.add = function (this: IDBObjectStore, ...a) {
    const r = real.apply(this, a);
    if (gap === 'written') { hold(this.transaction, this); r.addEventListener('success', () => postMessage(gap)); }
    else this.transaction.addEventListener('complete', () => postMessage(gap));
    return r;
  };
  void save('killed');
}
const boom = (): never => { throw new DOMException('test', 'InvalidStateError'); };

async function once() {
  await wipe();
  await is(readXp(), 'read 0 0 0', 'no save yet: 0 XP');
  check(!(await exists()), 'and looking makes none');
  await is(save('a'), 'saved 90 90 1', 'a run is saved');
  const was = await dump();
  for (let i = 0; i < 3; i++) await save('a');
  const again = await Promise.all(Array.from({ length: 30 }, () => save('a')));
  check(again.every((a) => tell(a) === 'saved 90 90 1') && await dump() === was, 'the same run 33 more times, 30 of them at once: one row, one answer', again.map(tell));
  for (const [what, a] of [['XP', save('a', LOW)], ['trail', save('a', EARNED, 'alpine')], ['families', save('a', { ...EARNED, families: ['flip', 'grab'] })]] as const) await is(a, 'conflict', `the same run with another ${what} is a conflict`);
  check(await dump() === was, 'and the saved row stays as it was');
  await is(save('b', LOW, 'alpine'), 'saved 25 115 2', 'the next run adds up');
  await is(save('a'), 'saved 90 115 2', 'the first one still pays nothing more');

  const before = await dump(), good = idOf('z');
  const wrong: [string, Parameters<typeof saveXp>][] = [
    ['no id', ['', 'run', EARNED]], ['a short id', ['abc', 'run', EARNED]], ['an id in capitals', ['A'.repeat(32), 'run', EARNED]], ['an unknown trail', [good, 'moon', EARNED]],
    ...([['more XP than it earned', { xp: 9999 }], ['less than it earned', { xp: 20 }], ['negative XP', { xp: -90 }], ['XP that is not a number', { xp: NaN }], ['too little riding', { ride: 3, xp: 73 }], ['too much riding', { ride: 21, xp: 91 }],
      ['half a second', { ride: 5.5, xp: 75.5 }], ['flow with one family', { families: ['grab'], xp: 75 }], ['flow from a grab and a rail', { families: ['rail', 'grab'] }], ['a family twice', { families: ['grab', 'grab'] }], ['families out of order', { families: ['spin', 'grab'] }], ['an unknown family', { families: ['grab', 'luck'] }]] as [string, object][])
      .map(([what, part]): [string, Parameters<typeof saveXp>] => [what, [good, 'run', { ...EARNED, ...part } as Earned]]),
  ];
  for (const [what, args] of wrong) await is(saveXp(...args), 'unavailable', `refused: ${what}`);
  check(await dump() === before, 'none of them changed the save');
}

async function tabs() {
  await wipe();
  const crew = Array.from({ length: 8 }, () => new Worker(import.meta.url, { type: 'module' }));
  const answers = (await Promise.all(crew.map((w, t) => new Promise<XpAnswer[]>((ok) => {
    w.onmessage = (e) => ok(e.data);
    w.postMessage(Array.from({ length: 24 }, (_, i) => (i % 2 ? `tab${t}-${i}` : `shared-${i}`)));
  })))).flat();
  crew.forEach((w) => w.terminate());
  check(answers.length === 192 && answers.every((a) => a.status === 'saved'), '192 saves from 8 threads at once all answer', answers.find((a) => a.status !== 'saved'));
  await is(readXp(), `read 0 ${108 * 90} 108`, '96 runs of their own and 12 they share: 108 rows, none lost, none twice');

  // A tab killed in the middle of its save, twenty times at each point.
  for (const [gap, want] of [['written', 'read 0 90 1'], ['done', 'read 0 180 2']] as const) {
    let right = 0;
    for (let i = 0; i < 20; i++) {
      await wipe(); await save('kept');
      const w = new Worker(import.meta.url, { type: 'module' });
      await new Promise((ok) => { w.onmessage = ok; w.postMessage({ gap }); });
      w.terminate();
      if (tell(await readXp()) === want) right++;
    }
    check(right === 20, gap === 'written' ? 'a tab killed before the browser kept the row: 20 of 20 times no row, save sound' : 'a tab killed just after: 20 of 20 times one whole row', right);
  }
  await is(save('killed'), 'saved 90 180 2', 'asking again after that adds nothing');
  // Killed at any moment.
  let bad = 0, kept = 0;
  await wipe(); await save('kept');
  for (let i = 0; i < 40; i++) {
    const w = new Worker(import.meta.url, { type: 'module' });
    w.postMessage([`any${i}`]);
    await sleep(2 + (i % 20));
    w.terminate();
    const a = await readXp();
    if (a.status !== 'read' || a.total !== a.runs * 90 || a.runs < kept + 1 || a.runs > kept + 2) bad++; else kept = a.runs - 1;
  }
  check(bad === 0, `40 tabs killed at any moment: ${kept} whole rows, ${40 - kept} times none, never part of one`, bad);
}

/** Saves this version must not touch. */
async function shapes() {
  const left = async (want: string, what: string) => {
    const was = await dump(), got = [tell(await readXp()), tell(await save('n')), tell(await save('kept'))];
    check(got.every((g) => g === want) && await dump() === was, `${what}: ${want}, left as it was`, got);
  };
  await wipe();
  await by(2, (db) => ask(db.transaction('runs', 'readwrite').objectStore('runs').add({ ...row('a'), season: 1 })), make);
  await left('newer', 'a save from a newer game');
  const good = row('x');
  const bad: [string, object][] = [
    ...[9999, -90, 90.5, NaN, Infinity, '90', undefined, 90n].map((xp): [string, object] => [`XP ${typeof xp === 'string' ? `"${xp}"` : xp}`, { ...good, xp }]),
    ['no XP', { id: good.id, trail: 'run', ride: 20, families: 'grab,spin', flow: true }], ['an extra field', { ...good, coins: 5 }], ['an unknown trail', { ...good, trail: 'moon' }], ['a short id', { ...good, id: 'run:12' }], ['a numbered id', { ...good, id: 7 }],
    ['an unknown family', { ...good, families: 'grab,luck' }], ['families out of order', { ...good, families: 'spin,grab' }], ['a list of families', { ...good, families: ['grab', 'spin'] }], ['flow it cannot have', { ...good, families: 'grab', xp: 75 }], ['flow "yes"', { ...good, flow: 'yes' }], ['too little riding', { ...good, ride: 3, xp: 73 }],
  ];
  for (const [what, r] of bad) { await wipe(); await save('kept'); await put([r]); await left('damaged', `a row with ${what}`); }
  for (const [what, shape] of [['no store', () => {}], ['a store without its key', (db: IDBDatabase) => db.createObjectStore('runs')], ['another key', (db: IDBDatabase) => db.createObjectStore('runs', { keyPath: 'xp' })],
    ['numbered rows', (db: IDBDatabase) => db.createObjectStore('runs', { keyPath: 'id', autoIncrement: true })], ['a second store', (db: IDBDatabase) => { make(db); db.createObjectStore('more'); }]] as const) {
    await wipe(); await by(1, () => {}, shape);
    await left('damaged', `a save with ${what}`);
  }
  await wipe(); await by(1, () => {}, make);
  await is(save('n'), 'saved 90 90 1', 'an empty save of the right shape is fine');
}

/** Writes that fail, stall or lose their database. Nothing may be reported as failed and then saved. */
async function failures() {
  await wipe(); await save('a');
  const was = await dump();
  let a: XpAnswer = { status: 'unconfirmed' };
  for (const [what, proto, name] of [['open', IDBFactory.prototype, 'open'], ['transaction', IDBDatabase.prototype, 'transaction'], ['objectStore', IDBTransaction.prototype, 'objectStore'], ['getAll', IDBObjectStore.prototype, 'getAll'], ['add', IDBObjectStore.prototype, 'add']] as [string, object, string][]) {
    await broken(proto as Record<string, unknown>, name, () => boom, async () => { a = await save('t'); });
    check(a.status === 'unavailable' && await dump() === was, `${what} throws: unavailable, nothing written`, a);
  }
  await broken(IDBObjectStore.prototype as never, 'add', (real) => function (this: IDBObjectStore, ...x) { const r = real.apply(this, x); this.transaction.abort(); return r; }, async () => { a = await save('t'); });
  check(a.status === 'unavailable' && await dump() === was, 'the browser drops the write, as it does when the disk is full: unavailable, nothing written', a);
  await broken(IDBDatabase.prototype as never, 'transaction', (real) => function (this: IDBDatabase, ...x) { this.close(); return real.apply(this, x); }, async () => { a = await save('t'); });
  check(a.status === 'unavailable' && await dump() === was, 'the database closes just before the write: unavailable, nothing written', a);
  await wipe();
  await broken(IDBDatabase.prototype as never, 'createObjectStore', () => boom, async () => { a = await save('t'); });
  check(a.status === 'unavailable' && !(await exists()), 'the first save cannot be made: nothing left behind to look damaged later', a);
  await is(save('t'), 'saved 90 90 1', 'after all of that the same run can still be saved');

  // Counts what the save asks the browser for: one open and one transaction a run, and no second try after a failure.
  let opens = 0;
  await broken(IDBFactory.prototype as never, 'open', (real) => function (this: IDBFactory, ...x) { opens++; return real.apply(this, x); }, async () => { await save('count'); });
  const once = opens; opens = 0;
  await broken(IDBFactory.prototype as never, 'open', () => () => { opens++; boom(); }, async () => { await save('fail'); await sleep(300); });
  check(once === 1 && opens === 1, 'a save opens the database once, and a failed one never tries again by itself', [once, opens]);

  const { wait, grace } = XP_SAVE;
  Object.assign(XP_SAVE, { wait: 250, grace: 250 });
  // Another tab is still making the save, so the open is blocked.
  await wipe();
  const making = indexedDB.open(XP_SAVE.db, 1);
  let release: () => Promise<unknown> = async () => 0;
  await new Promise<void>((ok) => { making.onupgradeneeded = () => { make(making.result); release = hold(making.transaction!, making.transaction!.objectStore(XP_SAVE.store)); ok(); }; });
  const t = performance.now();
  a = await save('late');
  const ms = performance.now() - t;
  check(a.status === 'unavailable' && ms < 1000, `the open is blocked: unavailable after ${ms.toFixed(0)} ms`, a);
  await release(); making.result.close(); await sleep(150);
  await is(readXp(), 'read 0 0 0', 'and when it opens late the run is not saved behind the player\'s back');

  // The save is being deleted while an old tab has it open, so ours is next in line to make a new one.
  const last = await ask(indexedDB.open(XP_SAVE.db, 1)), gone = wipe();
  a = await save('late');
  last.close(); await gone; await sleep(150);
  check(a.status === 'unavailable' && !(await exists()), 'a new save that could only be made too late is not made', a);
  await by(1, () => {}, make);

  // Another tab holds the store, so the write waits.
  const other = await ask(indexedDB.open(XP_SAVE.db, 1));
  const wall = () => { const tx = other.transaction(XP_SAVE.store, 'readwrite'); return hold(tx, tx.objectStore(XP_SAVE.store)); };
  release = wall();
  a = await save('late');
  await release(); await sleep(150);
  check(a.status === 'unavailable' && tell(await readXp()) === 'read 0 0 0', 'the write never starts in time: unavailable, and nothing later', a);
  // The same, and the browser won't stop it either.
  release = wall();
  await broken(IDBTransaction.prototype as never, 'abort', () => boom, async () => { a = await save('late'); });
  await release(); await sleep(150);
  check(a.status === 'unavailable' && tell(await readXp()) === 'read 0 0 0', 'a job told to stop before it wrote never writes, even if the browser goes on', a);
  other.close();
  // Already writing, and the browser neither stops nor finishes: the only answer that is not a yes or a no.
  let go: () => Promise<unknown> = async () => 0;
  await broken(IDBTransaction.prototype as never, 'abort', () => boom, () => broken(IDBObjectStore.prototype as never, 'add', (real) => function (this: IDBObjectStore, ...x) { const r = real.apply(this, x); go = hold(this.transaction, this); return r; }, async () => { a = await save('open'); }));
  check(a.status === 'unconfirmed', 'a write that can no longer be stopped is unconfirmed, not failed', a);
  await go(); await sleep(150);
  await is(save('open'), 'saved 90 90 1', 'it did get written, once, and asking again shows it');
  // The same write, but the browser does stop it.
  await broken(IDBObjectStore.prototype as never, 'add', (real) => function (this: IDBObjectStore, ...x) { const r = real.apply(this, x); hold(this.transaction, this); return r; }, async () => { a = await save('slow'); });
  check(a.status === 'unavailable' && tell(await readXp()) === 'read 0 90 1', 'a write that takes too long is stopped: unavailable, not saved', a);
  Object.assign(XP_SAVE, { wait, grace });

  // Another tab upgrades or deletes the save in the middle.
  await wipe();
  const saving = Promise.all(Array.from({ length: 6 }, (_, i) => save(`up${i}`))), upgraded = by(2, () => {}, () => {});
  const got = await saving; await upgraded;
  const rows = await by(undefined, (db) => ([...db.objectStoreNames].length ? ask(db.transaction(XP_SAVE.store).objectStore(XP_SAVE.store).count()) : 0));
  check(got.every((g) => g.status === 'saved' || g.status === 'newer') && got.filter((g) => g.status === 'saved').length === rows, 'a newer game takes over during six saves: every one called saved is there, no other', [got.map(tell), rows]);
  await wipe();
  const six = Promise.all(Array.from({ length: 6 }, (_, i) => save(`del${i}`)));
  await wipe();
  check((await six).every((g) => g.status !== 'unconfirmed'), 'the save is deleted during six saves: every one still gets an answer', await six);

  const real = Object.getOwnPropertyDescriptor(self, 'indexedDB')!;
  for (const [what, d] of [['missing', { value: undefined }], ['blocked', { value: { open: boom } }], ['forbidden', { get: boom }]] as const) {
    Object.defineProperty(self, 'indexedDB', { configurable: true, ...d });
    a = await save('g');
    const b = await readXp();
    check(a.status === 'unavailable' && b.status === 'unavailable', `storage ${what}: unavailable, no error`, [a, b]);
  }
  Object.defineProperty(self, 'indexedDB', real);
}

async function years() {
  for (const n of [500, 5000]) {
    await wipe();
    await put(Array.from({ length: n }, (_, i) => row(`old${i}`)));
    const times: number[] = [];
    let a: XpAnswer = { status: 'unconfirmed' };
    for (let i = 0; i < 5; i++) { const t = performance.now(); a = await save(`new${i}`); times.push(performance.now() - t); }
    const ms = times.sort((x, y) => x - y)[2];
    check(tell(a) === `saved 90 ${(n + 5) * 90} ${n + 5}` && ms < 1000, `on top of ${n.toLocaleString('en-US')} runs a save is right (${ms.toFixed(0)} ms, after the run)`, a);
  }
}

/** Everything a player already has, next to the XP save. */
async function others() {
  await wipe(); await ask(indexedDB.deleteDatabase(SAVE.db));
  const text = {
    ...Object.fromEntries([1, 2, 3, 4].flatMap((v) => [[`sendit.best.v${v}`, String(18000 - v * 1000)], [`sendit.friends.v${v}`, JSON.stringify([{ name: 'Ann', score: 9000 - v, trail: 'run' }])]])),
    ...Object.fromEntries([1, 2, 3].map((v) => [`sendit.friends.v${v}.late`, JSON.stringify([{ name: 'Lee', score: 700 + v, trail: 'alpine' }])])), 'sendit.settings': '{"name":"Ann"}',
  };
  for (const [k, v] of Object.entries(text)) localStorage.setItem(k, v);
  const stored = () => JSON.stringify(Object.entries(localStorage).sort());
  const coins = (i: number) => payRun(idOf(`c${i}`), i % 2 ? 'run' : 'alpine', 4000, 73);
  for (const version of [1, 2]) {
    if (version === 1) for (let i = 0; i < 6; i++) await coins(i); else { await buy('night-lap'); await buy('contour'); }
    const was = [stored(), await dump(SAVE.db)];
    for (let i = 0; i < 10; i++) await save(`o${version}${i}`);
    await save(`o${version}0`, LOW); await saveXp('', 'run', EARNED); await readXp();
    check(stored() === was[0] && await dump(SAVE.db) === was[1] && JSON.parse(was[1])[0] === version, version === 1 ? 'scores and friends of versions 1 to 4 and a version 1 coin save: the same, byte for byte' : 'and with a bought outfit and board, a version 2 save, too');
  }
  // The coin and shop code that is live today, with an XP save beside it.
  const xp = await dump();
  const paid = await coins(9), wallet = await readWallet();
  check(paid.status === 'paid' && wallet.status === 'ok' && await dump() === xp, 'coins and the shop work beside it and leave it alone', [paid, wallet]);
  // One of the two saves is broken: the other one still works.
  await wipe(); await by(2, () => {}, make);
  const [p, x] = await Promise.all([coins(10), save('p')]);
  check(p.status === 'paid' && x.status === 'newer', 'an XP save it cannot use never stops the coins', [p, x]);
  await wipe(); await ask(indexedDB.deleteDatabase(SAVE.db)); await by(9, () => {}, () => {}, SAVE.db);
  const [q, y] = await Promise.all([coins(11), save('q')]);
  check(q.status === 'newer' && y.status === 'saved', 'and a coin save it cannot use never stops the XP', [q, y]);
  localStorage.clear(); await ask(indexedDB.deleteDatabase(SAVE.db)); await wipe();
}

if (!worker) {
  addEventListener('error', (e) => check(false, `page error ${e.message}`));
  addEventListener('unhandledrejection', (e) => check(false, `unhandled rejection ${e.reason}`));
  const everything = async () => { for (const part of [once, tabs, shapes, failures, years, others]) await part(); await sleep(100); check(true, 'no error reached the page'); };
  everything().catch((e) => check(false, `stopped by ${e}`)).then(() => fetch('/done', { method: 'POST', body: JSON.stringify(results) }));
}
