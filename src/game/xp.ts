import type { RideInput } from '../input/input';
import type { TrickResult } from '../rider/rider';
import type { FinishedRun } from './coins';

/** Rider XP and levels. How it works: "XP and levels" in docs/GAME_DETAILS.md. */
export const XP = {
  finish: 20,
  /** The most for riding: see RideTime. */
  ride: 20,
  /** The trail in this many equal parts... */
  parts: 10,
  /** ...and the seconds of control in a part for its first point, one ordinary press, and for its second. */
  used: 0.11, ridden: 0.8,
  /** Parts with a point that a run needs. Fewer is a run nobody really rode. Also the fewest points a paid run can have. */
  least: 4,
  /** The first clean landing of each family. */
  family: 15,
  /** Two of flip, grab and a spin of 360 or more landed clean, and at least two thirds of all tries. */
  flow: 20, flowFamilies: 2, flowSpin: 360, flowClean: 2, flowTries: 3,
  /** Seconds a grab, a rail or a box has to last. */
  grab: 0.3, rail: 0.4,
  /** Level 2 costs `step`, and every level after it `grow` more than the one before. */
  levels: 30, step: 100, grow: 25,
};

export const FAMILIES = ['flip', 'rail', 'grab', 'spin'] as const;
export type Family = (typeof FAMILIES)[number];

/** What a run earned, and why. Whole numbers and names only: this is what is saved. */
export interface Earned { ride: number; families: Family[]; flow: boolean; xp: number }

/**
 * How much of the trail somebody really rode. Real seconds with a control held, counted for each part of the trail on
 * its own, so neither a burst of taps nor one long hold makes up for rolling down the rest. Not the coins' ActiveRide,
 * which adds time for every tap. GRAB alone doesn't count: on the snow it does nothing.
 */
export class RideTime {
  private readonly held = new Float64Array(XP.parts);

  reset() {
    this.held.fill(0);
  }

  /** Once per physics step of a timed run. `progress` is 0 to 1 down the trail. */
  step(dt: number, inp: RideInput, progress: number) {
    if (Math.abs(inp.steer) > 0.2 || inp.tuck > 0.2 || inp.brake > 0.2 || inp.jump || inp.drift) {
      this.held[Math.min(XP.parts - 1, Math.floor(progress * XP.parts))] += dt;
    }
  }

  /** 0, or `least` to `ride`. */
  get points(): number {
    let used = 0, ridden = 0;
    for (const sec of this.held) {
      if (sec >= XP.used) used++;
      if (sec >= XP.ridden) ridden++;
    }
    return used < XP.least ? 0 : used + ridden;
  }
}

/**
 * Follows the landings of one run. Call `land` with every trick the rider reports, never per frame.
 *
 * A landing belongs to one family, by what was surely meant. GRAB with the stick held also turns the rider, and
 * people slide off rails half turned, so a landing with metal in it is only ever a rail trick and one with a grab
 * only a grab. That way a rider who repeats one grab doesn't collect spins and flips on the side.
 */
export class RunTricks {
  private got = new Set<Family>();
  private tries = 0;
  private clean = 0;
  /** Landed a clean 360 or more, with no grab. Short hops with a grab button held still land plain 180s. */
  private fullSpin = false;

  reset() {
    this.got.clear();
    this.tries = this.clean = 0;
    this.fullSpin = false;
  }

  /** The family this landing opened, if any. Butters don't count. */
  land(t: TrickResult): Family | null {
    const tried = t.spinDeg >= 180 || t.flips > 0 || t.grabs.length > 0 || t.grinds.length > 0;
    if (t.ground || (!tried && t.landing !== 'bail')) return null;
    this.tries++;
    if (t.landing !== 'clean') return null;
    this.clean++;
    const family = familyOf(t);
    if (family === 'spin' && t.spinDeg >= XP.flowSpin) this.fullSpin = true;
    if (!family || this.got.has(family)) return null;
    this.got.add(family);
    return family;
  }

  get families(): Family[] {
    return FAMILIES.filter((f) => this.got.has(f));
  }
  get flow(): boolean {
    const varied = this.families.filter((f) => f !== 'rail' && (f !== 'spin' || this.fullSpin)).length;
    return varied >= XP.flowFamilies && this.clean * XP.flowTries >= this.tries * XP.flowClean;
  }
}

function familyOf(t: TrickResult): Family | null {
  // Turning on a rail starts a new entry, so the ride counts as a whole.
  if (t.grinds.length) return t.grinds.reduce((sec, g) => sec + g.time, 0) >= XP.rail ? 'rail' : null;
  if (t.grabs.length) return t.grabs.some((g) => g.time >= XP.grab) ? 'grab' : null;
  return t.flips > 0 ? 'flip' : t.spinDeg >= 180 ? 'spin' : null;
}

const inAir = (families: readonly Family[]) => families.filter((f) => f !== 'rail').length;
const amount = (ride: number, families: readonly Family[], flow: boolean) => XP.finish + ride + XP.family * families.length + (flow ? XP.flow : 0);

/** What a finished run earns. Null if nobody rode it or it can't have happened. Points never count. */
export function xpFor(r: Pick<FinishedRun, 'time' | 'topSpeed' | 'length'>, riding: RideTime, tricks: RunTricks): Earned | null {
  if (![r.time, r.topSpeed, r.length].every((n) => Number.isFinite(n) && n > 0) || r.length > r.topSpeed * r.time) return null;
  const ride = riding.points, { families, flow } = tricks;
  if (!ride) return null;
  return { ride, families, flow, xp: amount(ride, families, flow) };
}

/** The XP a level starts at. */
export const levelAt = (level: number) => (level - 1) * XP.step + (XP.grow * (level - 1) * (level - 2)) / 2;
/** Always worked out from the total, never saved. */
export function levelOf(total: number): number {
  let level = 1;
  while (level < XP.levels && total >= levelAt(level + 1)) level++;
  return level;
}

/** One finished run in the save. Its id is the store's key, so the browser itself refuses to add it twice. */
export interface XpRow { id: string; trail: string; ride: number; families: string; flow: boolean; xp: number }

/** Permanent badges, in the order they are shown. They pay nothing, and are worked out from the saved runs, never saved. */
export const BADGES = ['first', 'trails', 'bag', 'mixed', 'mountain', 'local'] as const;
export type Badge = (typeof BADGES)[number];
/** Fixed on purpose: a badge can't be taken back, so these may get easier but never harder. A new trail, kind or level curve doesn't move them. */
export const BADGE = {
  trails: ['run', 'alpine'], kinds: ['flip', 'rail', 'grab', 'spin'] as Family[],
  /** Kinds of trick in one varied run for Mixed Line. Two can be luck: a missed grab still lands a plain 360. */
  mixed: 3,
  /** Saved XP in total for Local, whatever level that is. */
  local: 1800,
};
/** What the saved runs show, which is all a badge can depend on. Rows have no order and no date. */
export interface RiderRecord { got: Badge[]; ridden: string[]; varied: string[]; landed: Family[]; total: number }

export function recordOf(rows: readonly Pick<XpRow, 'trail' | 'families' | 'flow' | 'xp'>[]): RiderRecord {
  const ridden = new Set<string>(), varied = new Set<string>(), landed = new Set<Family>();
  let total = 0, mixed = false;
  for (const r of rows) {
    const families = familiesOf(r.families);
    ridden.add(r.trail);
    for (const f of families) landed.add(f);
    if (r.flow) varied.add(r.trail);
    if (r.flow && families.length >= BADGE.mixed) mixed = true;
    total += r.xp;
  }
  const bag = BADGE.kinds.every((f) => landed.has(f)), mountain = BADGE.trails.every((t) => varied.has(t));
  const has: { [b in Badge]: boolean } = { first: rows.length > 0, trails: BADGE.trails.every((t) => ridden.has(t)), bag, mixed, mountain, local: total >= BADGE.local && bag && mountain };
  return { got: BADGES.filter((b) => has[b]), ridden: [...ridden], varied: [...varied], landed: FAMILIES.filter((f) => landed.has(f)), total };
}

/** Its own database: the coin save has a strict shape of its own and is never opened from here. */
export const XP_SAVE = {
  db: 'sendit.rider', store: 'runs', version: 1,
  /** Milliseconds for the whole job, waiting included, then for the browser to answer once it is told to stop. */
  wait: 10_000, grace: 3_000,
};

/**
 * saved: on disk, now or by an earlier call. Everything else added nothing, except the last one.
 * `fresh` has the badges this very call added its run for, so no tab and no later call can report them again.
 * - conflict: the save has this run with other facts. The saved row stays.
 * - newer, damaged: the save is not one this version may touch. It is left exactly as it is.
 * - unavailable: no storage, no room, no answer in time, or a run that makes no sense.
 * - unconfirmed: the browser was already writing and never said how it ended. Nothing asks again by itself.
 */
export type XpAnswer = { status: 'saved' | 'read'; xp: number; total: number; runs: number; record: RiderRecord; fresh: Badge[] } | { status: 'conflict' | 'newer' | 'damaged' | 'unavailable' | 'unconfirmed' };

const familiesOf = (s: string) => FAMILIES.filter((f) => s.split(',').includes(f));
/** Exactly a row this version writes. */
function isRow(r: XpRow): boolean {
  if (!r || Object.keys(r).sort().join() !== 'families,flow,id,ride,trail,xp') return false;
  if (typeof r.id !== 'string' || !/^run:[0-9a-f]{32}$/.test(r.id) || !(r.trail === 'run' || r.trail === 'alpine' || r.trail === 'country')) return false;
  if (!Number.isInteger(r.ride) || r.ride < XP.least || r.ride > XP.ride || typeof r.families !== 'string' || typeof r.flow !== 'boolean') return false;
  const families = familiesOf(r.families);
  return families.join() === r.families && (!r.flow || inAir(families) >= XP.flowFamilies) && r.xp === amount(r.ride, families, r.flow);
}

/**
 * The only way into the save. Checks every row in one transaction, adds `row` if its run isn't there, and answers
 * once the browser says the transaction is done. Never rejects, never tries again, and always answers within
 * wait + grace. Without a row it only reads, and never makes a save.
 */
function useXpSave(row: XpRow | null): Promise<XpAnswer> {
  return new Promise((done) => {
    const end = performance.now() + XP_SAVE.wait;
    let answered = false, stopping = false, db: IDBDatabase | null = null, tx: IDBTransaction | null = null;
    /** What to answer if the transaction is kept, and if it isn't. */
    let result: XpAnswer | null = null, why: XpAnswer = { status: 'unavailable' };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const answer = (a: XpAnswer) => {
      if (answered) return;
      answered = true;
      clearTimeout(timer);
      try { db?.close(); } catch { /* already closed */ }
      done(a);
    };
    /** Gives up. A write under way is told to stop, and only its own last event says whether it did. */
    const stop = () => {
      if (!tx) return answer(why);
      if (stopping) return;
      stopping = true;
      clearTimeout(timer);
      timer = setTimeout(() => answer(result?.status === 'saved' ? { status: 'unconfirmed' } : why), XP_SAVE.grace);
      try { tx.abort(); } catch { /* already ending */ }
    };
    /** Runs a step of the job: an error in it ends the job, never the game. */
    const guard = (step: () => void) => () => { try { step(); } catch { stop(); } };

    timer = setTimeout(stop, XP_SAVE.wait);
    guard(() => {
      if (row && !isRow(row)) return answer(why);
      // Without a version the browser opens the save as it is, and makes a missing one at version 1.
      const open = indexedDB.open(XP_SAVE.db);
      open.onupgradeneeded = () => {
        try {
          if (answered) throw Error('too late');
          if (!row) { why = { status: 'read', xp: 0, total: 0, runs: 0, record: recordOf([]), fresh: [] }; throw Error('nothing to read'); }
          open.result.createObjectStore(XP_SAVE.store, { keyPath: 'id' });
        } catch {
          // No save at all rather than an empty one. Ends in onerror.
          try { open.transaction!.abort(); } catch { /* already ending */ }
        }
      };
      open.onerror = () => answer(why);
      open.onsuccess = guard(() => {
        if (answered) return open.result.close();
        db = open.result;
        // Another tab has a newer game: let it in. A write under way still finishes first.
        db.onversionchange = () => db?.close();
        db.onclose = stop;
        clearTimeout(timer);
        timer = setTimeout(stop, end - performance.now());
        if (db.version > XP_SAVE.version) return answer({ status: 'newer' });
        if ([...db.objectStoreNames].join() !== XP_SAVE.store) return answer({ status: 'damaged' });
        const now = (tx = db.transaction(XP_SAVE.store, row ? 'readwrite' : 'readonly', { durability: 'strict' }));
        // Done only once the browser says the whole transaction is on disk.
        now.oncomplete = () => answer(result ?? why);
        now.onabort = () => answer(why);
        const store = now.objectStore(XP_SAVE.store), read = store.getAll();
        read.onsuccess = guard(() => {
          // Told to stop, but the browser went on: add nothing any more.
          if (stopping) return;
          const rows: XpRow[] = read.result;
          if (store.keyPath !== 'id' || store.autoIncrement || !rows.every(isRow)) {
            why = { status: 'damaged' };
            return stop();
          }
          const old = row && rows.find((r) => r.id === row.id);
          if (row && old && (Object.keys(row) as (keyof XpRow)[]).some((k) => old[k] !== row[k])) {
            why = { status: 'conflict' };
            return stop();
          }
          const before = recordOf(rows), added = row && !old;
          if (added) { store.add(row); rows.push(row); }
          const record = added ? recordOf(rows) : before;
          result = { status: row ? 'saved' : 'read', xp: row?.xp ?? 0, total: record.total, runs: rows.length, record, fresh: record.got.filter((b) => !before.got.includes(b)) };
        });
      });
    })();
  });
}

/** Saves a run once, however often and from however many tabs it is called. `runId` is the coin payout's id. */
export const saveXp = (runId: string, trail: string, e: Earned): Promise<XpAnswer> =>
  useXpSave({ id: `run:${runId}`, trail, ride: e.ride, families: e.families.join(), flow: e.flow, xp: e.xp });

/** The total and the number of runs. Changes nothing, and makes no save where there is none. */
export const readXp = (): Promise<XpAnswer> => useXpSave(null);
