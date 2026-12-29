/**
 * The Save (private test, off in the public game): a fall is won back by
 * pressing JUMP on the beat, the moment the hands plant or the snowball bursts.
 * Times are seconds on the wipeout's own clock.
 */
export const SAVE = {
  /** How long before the beat the ring starts to close. */
  lead: 0.75,
  /** Furthest from the beat a press may be for perfect, good and scrappy. */
  windows: [0.07, 0.14, 0.24],
  /** After a hit the rest of the wipeout plays this much faster. A miss plays out in full. */
  rate: 1.7,
  /** With no snow slide (metal, a ledge) the beat is this share of the time to stand up, and midair time stops at `air`. */
  stand: 0.8,
  air: 0.35,
  /** Share of the combo kept, by grade: missed, scrappy, good, perfect. */
  keep: [0, 0.25, 0.5, 0.75],
  /** Out of the snowball it is worth less: it is the later, second chance. */
  ballKeep: [0, 0.2, 0.35, 0.5],
  /** Each further save in a run keeps this much of the last one's share. */
  fade: 0.7,
} as const;

/** 0 missed, 1 scrappy, 2 good, 3 perfect. */
export type SaveGrade = 0 | 1 | 2 | 3;
export type SaveHow = 'feet' | 'ball' | 'lip';

export class FallSave {
  /** Set once by the game. Off, every wipeout is exactly the public game's. */
  on = false;
  phase: 'none' | 'open' | 'hit' | 'missed' | 'lip' = 'none';
  grade: SaveGrade = 0;
  how: SaveHow = 'feet';
  /** Seconds left to the beat (below 0 just after it), or Infinity with no ring to show. */
  wait = Infinity;
  private held = true;

  start() {
    if (!this.on) return;
    this.phase = 'open';
    this.grade = 0;
    this.how = 'feet';
    this.wait = Infinity;
    // A JUMP held from before the fall is not a press.
    this.held = true;
  }

  clear() {
    this.phase = 'none';
    this.wait = Infinity;
  }

  /** The loose tumble packed into a snowball: a later, harder chance, also after a miss. */
  packed() {
    if (this.phase === 'hit' || this.phase === 'none') return;
    this.phase = 'open';
    this.how = 'ball';
    this.wait = Infinity;
  }

  /** One physics step of a wipeout on snow. `left` = seconds to the beat. */
  step(left: number, jump: boolean) {
    const pressed = jump && !this.held;
    this.held = jump;
    if (this.phase !== 'open') return;
    this.wait = left <= SAVE.lead ? left : Infinity;
    const miss = Math.abs(left);
    if (left < -SAVE.windows[2]) this.end(0);
    // Before the ring shows, a press is nothing. After that there is one try.
    else if (pressed && left <= SAVE.lead) {
      this.end(miss <= SAVE.windows[0] ? 3 : miss <= SAVE.windows[1] ? 2 : miss <= SAVE.windows[2] ? 1 : 0);
    }
  }

  private end(grade: SaveGrade) {
    this.grade = grade;
    this.phase = grade ? 'hit' : 'missed';
    this.wait = Infinity;
  }
}

/** Share of the combo a save keeps. Bursting off a kicker counts as the snowball's: it has to be landed. */
export function saveShare(grade: SaveGrade, how: SaveHow, earlier: number) {
  return (how === 'feet' ? SAVE.keep : SAVE.ballKeep)[grade] * SAVE.fade ** earlier;
}
