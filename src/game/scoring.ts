import { CLOSE_TRICK, SCORING } from '../config/tuning';
import type { Proximity } from './proximity';
import type { CloseKind, ClosePass } from './closeTrick';
import type { TrickResult } from '../rider/rider';

/** What one landed trick was worth, for the HUD and pop-up. */
export interface TrickScore {
  name: string;
  /** Points after landing bonus / sketchy cut, before the combo multiplier. */
  points: number;
  grade: 'perfect' | 'clean' | 'sketchy' | 'bail';
  /** True if repeats made this trick worth noticeably less than fresh. */
  stale: boolean;
  /** A close pass that paid: its tier and what it multiplied the trick by after fading. */
  close?: { name: string; mult: number };
  skill?: { ticks: number; mult: number; points: number };
}

/** The current combo, for the HUD. */
export interface ComboState {
  points: number;
  multiplier: number;
  tricks: number;
  /** 0..1 how much of the combo window is left (1 while in the air or on a rail). */
  timeLeft: number;
}

export interface RunStats {
  total: number;
  bestTrick: { name: string; points: number } | null;
  bestCombo: number;
  clean: number;
  perfect: number;
  bails: number;
}

/**
 * SEND IT scoring.
 *
 * - Each trick is split into parts (spin, flip, each grab, each grind, hang
 *   time). Every part earns points; a part you've already done this run earns
 *   less each time (60%, 36%, ... down to 5%), so variety pays and spamming doesn't.
 * - Tricks on the snow (butters, presses) are one trick whatever their
 *   direction or size: half value, one shared repeat count that fades to
 *   nothing, and one step of the multiplier per combo. A trick worth nothing
 *   keeps a combo alive but never raises the multiplier.
 * - Scores from before ground tricks changed, before close tricks, and before
 *   sketchy landings stopped raising the multiplier are kept apart: see
 *   `RULES` in challenge.ts. Do the same for the next change that makes scores
 *   incomparable.
 * - Landing grade: Perfect +50%, Clean +20%, Sketchy keeps half and banks the
 *   combo at the multiplier it already had, a bail loses the whole combo.
 * - Close tricks: a clean or perfect trick in the air that passed close to the
 *   snow or something solid multiplies its own spin, flip and grab points
 *   (after repeats and the landing grade), never hang time or grinds. Each
 *   further pass of the same kind this run pays 60% of the last, down to nothing.
 * - Combo: land clean and start your next trick within a couple of seconds
 *   of riding, and the tricks chain. The multiplier goes up only for
 *   *different* tricks. When the window runs out the combo (points x
 *   multiplier) is banked into your run score.
 */
export class Scoring {
  // Run-only practice ledger. No writes to combo, stats, saves or progression.
  skillTotal = 0;
  private readonly decay = new Map<CloseKind, number>();
  skillBonus(weight: number, kind: CloseKind) {
    return (1 - Math.exp(-weight / 8)) * (this.decay.get(kind) ?? 1);
  }

  total = 0;
  private used = new Map<string, number>();
  private comboPoints = 0;
  private comboNames = new Set<string>();
  private comboCount = 0;
  private comboTimer = 0;
  stats: RunStats = this.freshStats();

  /**
   * The Save (private test): a crash hangs the combo up instead of losing it,
   * and `settle` pays back a share once the rider is up. Off in the public game.
   */
  saves = false;
  /** How many combos this run were won back. */
  saved = 0;
  private hung = { points: 0, names: new Set<string>(), count: 0, worth: 0 };

  /** Called when a combo is banked (points already multiplied) or lost. */
  onBank: ((points: number, multiplier: number, tricks: number) => void) | null = null;
  onLose: ((points: number) => void) | null = null;

  private freshStats(): RunStats {
    return { total: 0, bestTrick: null, bestCombo: 0, clean: 0, perfect: 0, bails: 0 };
  }

  reset() {
    this.skillTotal = 0;
    this.decay.clear();
    this.total = 0;
    this.used.clear();
    this.comboPoints = 0;
    this.comboNames.clear();
    this.comboCount = 0;
    this.comboTimer = 0;
    this.saved = 0;
    this.unhang();
    this.stats = this.freshStats();
  }

  get multiplier() {
    return Math.min(SCORING.multMax, 1 + Math.max(0, this.comboNames.size - 1) * SCORING.multPerTrick);
  }

  get combo(): ComboState | null {
    return this.readCombo();
  }

  /** The HUD reuses its buffer. Without one, callers get an independent snapshot. */
  readCombo(out?: ComboState): ComboState | null {
    if (this.comboCount === 0) return null;
    const multiplier = this.multiplier, timeLeft = this.comboTimer / SCORING.comboWindow;
    if (!out) return { points: this.comboPoints, multiplier, tricks: this.comboCount, timeLeft };
    out.points = this.comboPoints;
    out.multiplier = multiplier;
    out.tricks = this.comboCount;
    out.timeLeft = timeLeft;
    return out;
  }

  /** Points for one part, worth less each time it has been used this run. */
  private part(key: string, value: number) {
    const n = this.used.get(key) ?? 0;
    this.used.set(key, n + 1);
    return value * Math.max(key === 'ground' ? 0 : SCORING.repeatFloor, Math.pow(SCORING.repeatFactor, n));
  }

  /** Score a finished trick (called on every landing that reports one). */
  addTrick(t: TrickResult, pass: ClosePass | null = null, clock: Proximity | null = null): TrickScore {
    const S = SCORING;
    const grade: TrickScore['grade'] = t.landing === 'bail' ? 'bail' : t.landing === 'sketchy' ? 'sketchy' : t.perfect ? 'perfect' : 'clean';
    if (grade === 'bail') {
      this.stats.bails++;
      if (this.saves) this.hang();
      else this.lose();
      return { name: t.name, points: 0, grade, stale: false };
    }
    let fresh = 0;
    let pts = 0;
    const add = (key: string, value: number) => {
      if (t.ground) { key = 'ground'; value *= S.groundFactor; }
      fresh += value;
      pts += this.part(key, value);
    };
    if (t.spinDeg >= 180) add(`spin${t.spinDeg}`, (t.spinDeg / 180) * S.spinPer180);
    if (t.flips > 0) add(`flip${t.flips}`, t.flips * S.flip * (1 + (t.flips - 1) * 0.25));
    for (const g of t.grabs) add(`grab:${g.name}`, S.grabBase + Math.min(S.grabMaxSec, g.time) * S.grabPerSec);
    for (const g of t.grinds) add(`grind:${g.name}`, S.grindBase + Math.min(S.grindMaxSec, g.time) * S.grindPerSec);
    const turned = pts;
    // Hang time is pure risk, so it never goes stale.
    const air = Math.max(0, t.airTime - S.airFrom) * S.airPerSec;
    fresh += air;
    pts += air;
    if (!t.name || pts <= 0) {
      // Charge a harmless drop against the existing window. Short hops
      // cannot reset the timer, multiply points or stop an expiring bank.
      if (grade === 'sketchy' && t.linkDrop && !t.name) this.update(t.airTime, true);
      else if (grade === 'sketchy') this.bank();
      return { name: t.name, points: 0, grade, stale: false };
    }
    const land = grade === 'perfect' ? 1 + S.perfectBonus : grade === 'clean' ? 1 + S.cleanBonus : S.sketchyFactor;
    pts *= land;
    const stale = Math.round(pts / 10) * 10 < fresh * 0.75;
    let skill: TrickScore['skill'];
    if (clock && turned > 0 && grade !== 'sketchy' && !t.ground && !t.grinds.length &&
        (clock.bestKind !== 'snow' || (t.flips > 0 && !t.grabs.length))) {
      const kind = clock.bestKind, extra = this.skillBonus(clock.best, kind);
      const points = Math.round(turned * land * extra);
      if (points > 0) {
        this.decay.set(kind, (this.decay.get(kind) ?? 1) * CLOSE_TRICK.fade);
        this.skillTotal += points;
        skill = { points, ticks: clock.bestTicks, mult: 1 + extra };
      }
    }
    let close: TrickScore['close'];
    if (pass && turned > 0 && grade !== 'sketchy' && !t.ground && !t.grinds.length) {
      const key = 'close:' + pass.kind, n = this.used.get(key) ?? 0;
      this.used.set(key, n + 1);
      const more = (pass.mult - 1) * Math.pow(CLOSE_TRICK.fade, n), was = Math.round(pts / 10);
      pts += turned * land * more;
      if (Math.round(pts / 10) > was) close = { name: pass.name, mult: 1 + more };
    }
    pts = Math.round(pts / 10) * 10;
    if (grade === 'perfect') this.stats.perfect++;
    if (grade !== 'sketchy') this.stats.clean++;
    if (!this.stats.bestTrick || pts > this.stats.bestTrick.points) this.stats.bestTrick = { name: t.name, points: pts };

    this.comboPoints += pts;
    if (pts > 0 && grade !== 'sketchy') this.comboNames.add(t.ground ? 'ground' : t.name);
    this.comboCount++;
    this.comboTimer = S.comboWindow;
    if (grade === 'sketchy') this.bank();
    return { name: t.name, points: pts, grade, stale, close, skill };
  }

  /**
   * Called every physics step. `riding` = on the snow between tricks (the
   * combo window only runs down then, not in the air or on a rail).
   */
  update(dt: number, riding: boolean) {
    if (this.comboCount === 0 || !riding) return;
    this.comboTimer -= dt;
    if (this.comboTimer <= 0) this.bank();
  }

  /** Bank the combo into the run score. */
  bank() {
    if (this.comboCount === 0) return;
    const m = this.multiplier;
    const pts = Math.round(this.comboPoints * m);
    this.total += pts;
    this.stats.total = this.total;
    this.stats.bestCombo = Math.max(this.stats.bestCombo, pts);
    this.onBank?.(pts, m, this.comboCount);
    this.clearCombo();
  }

  /** Bailed: the combo's points are lost. */
  lose() {
    if (this.comboCount === 0) return;
    const lost = Math.round(this.comboPoints * this.multiplier);
    this.clearCombo();
    this.onLose?.(lost);
  }

  /** What is hanging on the fall right now, multiplied out. 0 = nothing at stake. */
  get hanging() { return this.hung.worth; }

  private hang() {
    // Down again before riding away: that was the last chance.
    if (this.hung.count) {
      const worth = this.hung.worth + Math.round(this.comboPoints * this.multiplier);
      this.unhang();
      this.clearCombo();
      this.onLose?.(worth);
      return;
    }
    if (!this.comboCount) return;
    const h = this.hung;
    h.points = this.comboPoints;
    h.count = this.comboCount;
    h.worth = Math.round(this.comboPoints * this.multiplier);
    for (const n of this.comboNames) h.names.add(n);
    this.clearCombo();
  }

  /** Riding again: `share` of the hung combo comes back and the line goes on. Returns its worth now. */
  settle(share: number): number {
    const h = this.hung;
    if (!h.count) return 0;
    const points = Math.floor(h.points * share / 10) * 10;
    if (!points) {
      const worth = h.worth;
      this.unhang();
      this.onLose?.(worth);
      return 0;
    }
    this.saved++;
    this.comboPoints += points;
    this.comboCount += h.count;
    for (const n of h.names) this.comboNames.add(n);
    this.comboTimer = SCORING.comboWindow;
    this.unhang();
    return Math.round(points * this.multiplier);
  }

  private unhang() {
    this.hung.points = this.hung.count = this.hung.worth = 0;
    this.hung.names.clear();
  }

  private clearCombo() {
    this.comboPoints = 0;
    this.comboNames.clear();
    this.comboCount = 0;
    this.comboTimer = 0;
  }
}
