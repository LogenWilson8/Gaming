import type { RideInput } from '../input/input';

/**
 * Coins for finished runs, kept on this device. They are fictional: nothing here is bought or sent.
 *
 * The save is an append-only ledger in IndexedDB, one row per payout, and the total is the sum of
 * the rows. A row's id is its key, so the browser itself refuses to pay a run twice, and it runs
 * write transactions from different tabs one after another. The browser or the player can clear it.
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

export type Payout =
  | { status: 'paid'; coins: number; bonus: number; total: number }
  /**
   * Nothing was written: the run or the storage is no good, the save is from a newer game, or it can't be read.
   * 'unconfirmed' is the one open answer: the browser was already writing and never said how it ended.
   */
  | { status: 'unavailable' | 'newer' | 'damaged' | 'unconfirmed' };

interface Row { id: string; coins: number; trail?: string; score?: number }

export const SAVE = {
  db: 'sendit.shop', version: 1, store: 'ledger',
  /** Milliseconds for the whole payout, then for the browser to answer once it is told to stop. */
  wait: 10_000, grace: 3_000,
};

const TRAILS = ['run', 'alpine'];
const isRun = (id: string, trail: unknown, score: unknown, coins: number) =>
  /^run:[0-9a-f]{32}$/.test(id) && TRAILS.includes(trail as string) && isScore(score) && Number.isInteger(coins) && coins >= COINS.finish && coins <= RUN_MAX;

/** Exactly what version 1 writes: whole run rows, and one bonus for each trail that has a run. Anything else needs a new version. */
function isLedger(rows: Row[]): boolean {
  const ids = new Set(rows.map((r) => r.id));
  return rows.every((r) => {
    if (typeof r.id !== 'string') return false;
    const keys = Object.keys(r).sort().join();
    return r.id.startsWith('run:')
      ? keys === 'coins,id,score,trail' && isRun(r.id, r.trail, r.score, r.coins) && ids.has(`first:${r.trail}`)
      : keys === 'coins,id' && r.coins === COINS.firstFinish && TRAILS.some((t) => r.id === `first:${t}` && rows.some((run) => run.trail === t));
  });
}

/**
 * Pays a run once, however often and from however many tabs it is called. Never rejects, and always
 * answers within SAVE.wait + SAVE.grace. A failure is only reported once the run can no longer be paid by this call.
 */
export function payRun(runId: string, trail: string, score: number, coins: number): Promise<Payout> {
  return new Promise((done) => {
    const id = `run:${runId}`;
    if (!isRun(id, trail, score, coins)) return done({ status: 'unavailable' });
    let answered = false, stopping = false, db: IDBDatabase | null = null, tx: IDBTransaction | null = null;
    let paid: Payout | null = null, why: Payout = { status: 'unavailable' };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const answer = (p: Payout) => {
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
      timer = setTimeout(() => answer({ status: 'unconfirmed' }), SAVE.grace);
      try { tx.abort(); } catch { /* already ending */ }
    };
    /** Runs a step of the payout: an error in it ends the payout, never the game. */
    const guard = (step: () => void) => () => { try { step(); } catch { stop(); } };

    timer = setTimeout(stop, SAVE.wait);
    guard(() => {
      const open = indexedDB.open(SAVE.db, SAVE.version);
      open.onblocked = stop;
      open.onerror = () => {
        if (open.error?.name === 'VersionError') why = { status: 'newer' };
        answer(why);
      };
      open.onupgradeneeded = () => {
        try {
          if (answered) throw Error('too late');
          open.result.createObjectStore(SAVE.store, { keyPath: 'id' });
        } catch {
          // Leaves no half-made save, and ends in onerror.
          try { open.transaction?.abort(); } catch { /* already ending */ }
        }
      };
      open.onsuccess = guard(() => {
        db = open.result;
        if (answered) return db.close();
        // Another tab has a newer game: let it in. A write under way still finishes first.
        db.onversionchange = () => db?.close();
        db.onclose = stop;
        if ([...db.objectStoreNames].join() !== SAVE.store) return answer({ status: 'damaged' });
        tx = db.transaction(SAVE.store, 'readwrite', { durability: 'strict' });
        // Paid only once the browser says the whole transaction is on disk.
        tx.oncomplete = () => answer(paid ?? why);
        tx.onabort = () => answer(why);
        const ledger = tx.objectStore(SAVE.store), read = ledger.getAll();
        read.onsuccess = guard(() => {
          const rows: Row[] = read.result;
          if (ledger.keyPath !== 'id' || ledger.autoIncrement || !isLedger(rows)) {
            why = { status: 'damaged' };
            return stop();
          }
          const old = rows.find((r) => r.id === id);
          if (old && (old.trail !== trail || old.score !== score || old.coins !== coins)) return stop();
          const bonus = rows.some((r) => r.id === `first:${trail}`) ? 0 : COINS.firstFinish;
          const total = rows.reduce((sum, r) => sum + r.coins, old ? 0 : coins + bonus);
          if (!Number.isSafeInteger(total)) return stop();
          if (!old) ledger.add({ id, coins, trail, score });
          if (bonus) ledger.add({ id: `first:${trail}`, coins: bonus });
          paid = { status: 'paid', coins, bonus, total };
        });
      });
    })();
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
    case 'unavailable': return "Not added. Couldn't save the coins";
  }
}
