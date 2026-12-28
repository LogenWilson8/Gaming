import type { Input } from '../input/input';

/** One short line beside the two phone controls, only until the rider has done it twice. */
const LINES = {
  jump: 'Hold the arrow, let go to jump',
  drift: 'Hold and steer to slide',
  butter: 'Both sticks in or out to spin',
  grab: 'Hold to grab · Tap then hold for two',
  lift: 'Lift your thumb, press again',
};
type Skill = 'jump' | 'drift' | 'butter' | 'grab';
type Line = keyof typeof LINES;
const KEY = 'sendit.hints.v1';
/** Times a skill is done before its line is gone for good, and s a hold has to last to count. */
const LEARNED = 2, LONG = 0.5;

export class ControlHints {
  private readonly done: Record<Skill, number> = { jump: 0, drift: 0, butter: 0, grab: 0 };
  private shown: Line | '' = '';
  private readonly held: Record<'drift' | 'butter' | 'grab' | 'lift', number> = { drift: 0, butter: 0, grab: 0, lift: 0 };
  private airT = 0;

  constructor(private readonly el: HTMLElement) {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<Skill, number>>;
      for (const k of ['jump', 'drift', 'butter', 'grab'] as const) if (Number(saved[k]) > 0) this.done[k] = Number(saved[k]);
    } catch { /* no saved hints: show them */ }
  }

  /** A jump worth the name: loaded, not a tap. */
  popped(charge: number) {
    if (charge > 0.25) this.learn('jump');
  }

  /** Show them all again. */
  reset() {
    this.done.jump = this.done.drift = this.done.butter = this.done.grab = 0;
    this.save();
  }

  /** Once per frame. `live`: a touch player is riding, nothing is open or paused. */
  update(dt: number, input: Input, live: boolean, moving: boolean) {
    const a = input.action, flying = input.where === 'air';
    this.airT = flying ? this.airT + dt : 0;
    if (live) {
      this.count('drift', a.drift && Math.abs(input.steer) > 0.25, dt);
      this.count('butter', a.butter !== 0, dt);
      this.count('grab', a.pick !== null, dt);
      this.held.lift = a.held && a.mode === 'spent' && input.where === 'snow' ? this.held.lift + dt : 0;
    }
    const d = this.done;
    let line: Line | '' = '';
    if (!live) line = '';
    else if (this.airT > 0.3) line = d.grab < LEARNED && !a.held ? 'grab' : '';
    else if (flying || input.where !== 'snow') line = '';
    else if (this.held.lift > LONG) line = 'lift';
    else if (a.drift) line = d.drift < 1 ? 'drift' : d.butter < LEARNED ? 'butter' : '';
    else if (!moving || input.jump) line = '';
    else if (d.jump < LEARNED) line = 'jump';
    else if (d.drift < LEARNED) line = 'drift';
    if (line === this.shown) return;
    this.shown = line;
    if (line) this.el.textContent = LINES[line];
    this.el.classList.toggle('on', line !== '');
  }

  private count(what: 'drift' | 'butter' | 'grab', on: boolean, dt: number) {
    const was = this.held[what];
    this.held[what] = on ? was + dt : 0;
    if (was < LONG && this.held[what] >= LONG) this.learn(what);
  }

  private learn(skill: Skill) {
    if (this.done[skill] >= LEARNED) return;
    this.done[skill]++;
    this.save();
  }

  private save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.done));
    } catch { /* storage is off: they come back next time */ }
  }
}
