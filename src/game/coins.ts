import type { RideInput } from '../input/input';

/**
 * Coins for finished runs, kept on this device. They are fictional: nothing here is bought or sent.
 *
 * The save is an append-only ledger in IndexedDB, one row per payout or purchase, and the total is the
 * sum of the rows. A row's id is its key, so the browser itself refuses to pay a run or charge for an item
 * twice, and it runs write transactions from different tabs one after another. The browser or the player can clear it.
 */
export const COINS = {
  finish: 20,
  pointsPerCoin: 75,
  styleMax: 80,
  /** Once for each trail. */
  firstFinish: 50,
  /** A new push on a control counts as this many seconds of riding... */
  push: 0.4,
  /** ...and a run needs this many: two quick taps, or one hold of 0.6 s. */
  active: 1,
};
const RUN_MAX = COINS.finish + COINS.styleMax;

/** Did somebody ride this run, or did the board just roll down the hill? */
export class ActiveRide {
  seconds = 0;
  private held = 0;

  reset() {
    this.seconds = this.held = 0;
  }

  /** Once per physics step of a timed run. */
  step(dt: number, inp: RideInput) {
    const held = (inp.steer < -0.2 ? 1 : 0) | (inp.steer > 0.2 ? 2 : 0) | (inp.tuck > 0.2 ? 4 : 0) | (inp.brake > 0.2 ? 8 : 0)
      | (inp.jump ? 16 : 0) | (inp.grab ? 32 : 0) | (inp.drift ? 64 : 0);
    if (held) this.seconds += dt;
    if (held & ~this.held) this.seconds += COINS.push;
    this.held = held;
  }
}

export interface FinishedRun {
  score: number;
  /** Seconds, m/s and metres of the timed run. */
  time: number;
  topSpeed: number;
  length: number;
  /** ActiveRide.seconds */
  active: number;
}

const positive = (n: number) => Number.isFinite(n) && n > 0;
const isScore = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0;

/** What a run earns, before the first finish bonus. 0 if nobody rode it or it can't have happened. */
export function coinsFor(r: FinishedRun): number {
  if (!isScore(r.score) || ![r.time, r.topSpeed, r.length, r.active].every(positive)) return 0;
  if (r.active < COINS.active || r.length > r.topSpeed * r.time) return 0;
  return COINS.finish + Math.min(COINS.styleMax, Math.floor(r.score / COINS.pointsPerCoin));
}

/** Not Math.random: the rider and the snow draw from that. Empty if the browser has no random numbers: that run can't be paid. */
export function newRunId(): string {
  try {
    return Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16).padStart(8, '0')).join('');
  } catch {
    return '';
  }
}

/**
 * Why the save could not be used. Nothing was written: the storage is no good, the save is from a newer
 * game or can't be read, or another tab stands in the way of the new version.
 * 'unconfirmed' is the one open answer: the browser was already writing and never said how it ended.
 */
export interface Trouble { status: 'unavailable' | 'newer' | 'damaged' | 'blocked' | 'unconfirmed' }
export type Payout = { status: 'paid'; coins: number; bonus: number; total: number } | Trouble;

export interface Row { id: string; coins: number; trail?: string; score?: number }

export const SAVE = {
  db: 'sendit.shop', store: 'ledger', gear: 'gear',
  /**
   * Version 1 holds payouts. Version 2 adds purchases (rows that take coins) and what is worn.
   * A save stays at 1 until its first purchase, so an older game can still pay into it.
   */
  version: 2,
  /** Milliseconds for the whole job, waiting included, then for the browser to answer once it is told to stop. */
  wait: 10_000, grace: 3_000,
};

const TRAILS = ['run', 'alpine', 'country'];
const isRun = (id: string, trail: unknown, score: unknown, coins: number) =>
  /^run:[0-9a-f]{32}$/.test(id) && TRAILS.includes(trail as string) && isScore(score) && Number.isInteger(coins) && coins >= COINS.finish && coins <= RUN_MAX;
/** Any item at any price: one that is retired or costs something else by now stays paid for. */
const isPurchase = (r: Row) => /^buy:[a-z]+(-[a-z]+)*$/.test(r.id) && Number.isInteger(r.coins) && r.coins < 0 && r.coins >= -1e6;
const sum = (rows: Row[]) => rows.reduce((n, r) => n + r.coins, 0);

/**
 * Exactly what this version writes: whole run rows, one bonus for each trail that has a run and, from
 * version 2, purchases those coins could pay for. Anything else needs a new version.
 */
function isLedger(rows: Row[], version: number): boolean {
  const ids = new Set(rows.map((r) => r.id));
  return rows.every((r) => {
    if (typeof r.id !== 'string') return false;
    const keys = Object.keys(r).sort().join();
    if (r.id.startsWith('run:')) return keys === 'coins,id,score,trail' && isRun(r.id, r.trail, r.score, r.coins) && ids.has(`first:${r.trail}`);
    if (keys !== 'coins,id') return false;
    return (version > 1 && isPurchase(r)) || (r.coins === COINS.firstFinish && TRAILS.some((t) => r.id === `first:${t}` && rows.some((run) => run.trail === t)));
  }) && sum(rows) >= 0;
}

export interface Save {
  rows: Row[];
  total: number;
  /** Rows of the gear store, unchecked: a bad one must not cost anybody their coins. */
  gear: unknown[];
  /** Add rows here. Null if there is no save, or not one this job may write to. */
  tx: IDBTransaction | null;
}

/**
 * The only way into the save. Runs `use` on the checked rows in one transaction and answers with what it
 * returns, once the browser says the transaction is done. Never rejects, and always answers within
 * SAVE.wait + SAVE.grace. A failure is only reported once this call can no longer write.
 *
 * - look: reads only. Never makes a save.
 * - pay: makes a save if there is none, at version 1.
 * - wear: writes to the save there is.
 * - buy: writes if `use` answers 'ok'. In a version 1 save that happens inside the browser's own move to
 *   version 2, so the new version, the charge and the gear are all kept or all dropped.
 */
export function useSave<T extends { status: string }>(job: 'look' | 'pay' | 'wear' | 'buy', use: (save: Save) => T): Promise<T | Trouble> {
  return new Promise((done) => {
    const end = performance.now() + SAVE.wait;
    let answered = false, stopping = false, db: IDBDatabase | null = null, tx: IDBTransaction | null = null;
    /** What the job answers if its write is kept, and what it answers if there is nothing to write. */
    let result: T | null = null, nothing: T | null = null, why: Trouble = { status: 'unavailable' };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const answer = (p: T | Trouble) => {
      if (answered) return;
      answered = true;
      clearTimeout(timer);
      try { db?.close(); } catch { /* already closed */ }
      done(p);
    };
    /** Gives up. A write under way is told to stop, and only its own last event says whether it did. */
    const stop = () => {
      if (!tx) return answer(why);
      if (stopping) return;
      stopping = true;
      clearTimeout(timer);
      timer = setTimeout(() => answer(job === 'look' || !tx ? why : { status: 'unconfirmed' }), SAVE.grace);
      try { tx.abort(); } catch { /* already ending */ }
    };
    /** Gives up after `ms`, and never later than SAVE.wait after the job began. */
    const limit = (ms = SAVE.wait) => {
      clearTimeout(timer);
      timer = setTimeout(stop, Math.min(ms, end - performance.now()));
    };
    /** Runs a step of the job: an error in it ends the job, never the game. */
    const guard = (step: () => void) => () => { try { step(); } catch { stop(); } };
    const sound = (ledger: IDBObjectStore, rows: Row[], version: number) => ledger.keyPath === 'id' && !ledger.autoIncrement && isLedger(rows, version);

    limit();
    guard(() => {
      // Without a version the browser opens the save as it is, and makes a missing one at version 1.
      const open = job === 'buy' ? indexedDB.open(SAVE.db, SAVE.version) : indexedDB.open(SAVE.db);
      // An older tab still has the save open. It is asked to let go, so give it a moment.
      open.onblocked = () => {
        why = { status: 'blocked' };
        limit(SAVE.grace);
      };
      // Also how a dropped upgrade ends: by now the save is what it was before.
      open.onerror = () => {
        if (open.error?.name === 'VersionError') why = { status: 'newer' };
        answer(nothing ?? why);
      };
      open.onupgradeneeded = (e) => {
        const made = open.result, change = open.transaction!;
        /** Leaves the save as it was, or no save at all, and ends in onerror. */
        const undo = () => { try { change.abort(); } catch { /* already ending */ } };
        const step = (f: () => void) => () => { try { if (answered) throw Error('too late'); f(); } catch { undo(); } };
        step(() => {
          if (e.oldVersion === 0) {
            if (job === 'pay') return void made.createObjectStore(SAVE.store, { keyPath: 'id' });
            nothing = use({ rows: [], total: 0, gear: [], tx: null });
            return undo();
          }
          // The first purchase, in a version 1 save. The old rows stay where they are.
          db = made;
          tx = change;
          limit();
          // Not onsuccess: the purchase is made once this transaction is, even if the opening fails after it.
          change.oncomplete = () => answer(result ?? why);
          change.onabort = () => { tx = null; };
          why = { status: 'damaged' };
          if ([...made.objectStoreNames].join() !== SAVE.store) return undo();
          const ledger = change.objectStore(SAVE.store), read = ledger.getAll();
          read.onsuccess = step(() => {
            const rows: Row[] = read.result;
            if (!sound(ledger, rows, 1)) return undo();
            why = { status: 'unavailable' };
            made.createObjectStore(SAVE.gear, { keyPath: 'slot' });
            const bought = use({ rows, total: sum(rows), gear: [], tx: change });
            if (bought.status === 'ok') { result = bought; return; }
            nothing = bought;
            undo();
          });
        })();
      };
      open.onsuccess = guard(() => {
        if (answered) return open.result.close();
        db = open.result;
        limit();
        why = { status: 'unavailable' };
        // Another tab has a newer game: let it in. A write under way still finishes first.
        db.onversionchange = () => db?.close();
        db.onclose = stop;
        const { version } = db;
        if (version > SAVE.version) return answer({ status: 'newer' });
        const stores = version > 1 ? [SAVE.gear, SAVE.store] : [SAVE.store];
        if ([...db.objectStoreNames].join() !== stores.join()) return answer({ status: 'damaged' });
        const now = (tx = db.transaction(stores, job === 'look' ? 'readonly' : 'readwrite', { durability: 'strict' }));
        // Done only once the browser says the whole transaction is on disk.
        now.oncomplete = () => answer(result ?? why);
        now.onabort = () => answer(why);
        const gear = version > 1 ? now.objectStore(SAVE.gear) : null, worn = gear?.getAll();
        const ledger = now.objectStore(SAVE.store), read = ledger.getAll();
        read.onsuccess = guard(() => {
          const rows: Row[] = read.result;
          if (!sound(ledger, rows, version) || (gear && (gear.keyPath !== 'slot' || gear.autoIncrement))) {
            why = { status: 'damaged' };
            return stop();
          }
          result = use({ rows, total: sum(rows), gear: worn?.result ?? [], tx: now });
        });
      });
    })();
  });
}

/** Pays a run once, however often and from however many tabs it is called. */
export async function payRun(runId: string, trail: string, score: number, coins: number): Promise<Payout> {
  const id = `run:${runId}`;
  if (!isRun(id, trail, score, coins)) return { status: 'unavailable' };
  return useSave<Payout>('pay', ({ rows, total: before, tx }) => {
    const old = rows.find((r) => r.id === id);
    if (old && (old.trail !== trail || old.score !== score || old.coins !== coins)) return { status: 'unavailable' };
    const bonus = rows.some((r) => r.id === `first:${trail}`) ? 0 : COINS.firstFinish;
    const total = before + (old ? 0 : coins + bonus), ledger = tx!.objectStore(SAVE.store);
    if (!Number.isSafeInteger(total)) return { status: 'unavailable' };
    if (!old) ledger.add({ id, coins, trail, score });
    if (bonus) ledger.add({ id: `first:${trail}`, coins: bonus });
    return { status: 'paid', coins, bonus, total };
  });
}

/** The Coins row on the results sheet. */
export function coinsText(p: Payout | null): string {
  if (!p) return 'None. Steer, tuck or jump to earn';
  switch (p.status) {
    case 'paid': return `+${p.coins}${p.bonus ? `, first finish +${p.bonus}` : ''} · ${p.total.toLocaleString('en-US')} total`;
    case 'newer': return 'Not added. Save is from a newer game';
    case 'damaged': return "Not added. The coin save can't be read";
    case 'unconfirmed': return 'Not confirmed. See your next total';
    default: return "Not added. Couldn't save the coins";
  }
}
