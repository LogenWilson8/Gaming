import type { Proximity } from '../game/proximity';
import type { Scoring, TrickScore } from '../game/scoring';

const FULL = 12; // one fifth of a second, numbers keep counting after the sweep
const times = Array.from({ length: 601 }, (_, i) => (i / 60).toFixed(2) + ' s');
const factors = Array.from({ length: 101 }, (_, i) => '×' + (1 + i / 100).toFixed(2));
const arc = Array.from({ length: FULL + 1 }, (_, i) => String(100 - 100 * i / FULL));

/** The clock is provisional. Only a paid landing can print a bank receipt. */
export class SkillClock {
  private readonly el = document.getElementById('proximity')!;
  private readonly dial = this.el.querySelector<SVGCircleElement>('.sweep')!;
  private readonly time = this.el.querySelector('b')!;
  private readonly label = this.el.querySelector('small')!;
  private readonly factor = this.el.querySelector('strong')!;
  private ticks = 0;
  private rate = -1;
  private hold = 0;

  // Rasterize the rotated SVG, clipped badge and outlined type during the
  // existing menu warmup. Leave the score, timing and private counters alone.
  prime(on: boolean) {
    this.el.hidden = !on;
    this.el.classList.toggle('banked', on);
    this.el.classList.toggle('pop', on);
    if (on) this.el.setAttribute('aria-hidden', 'true');
    else this.el.removeAttribute('aria-hidden');
    this.el.style.opacity = on ? '0.008' : '';
    this.el.style.zIndex = on ? '31' : '';
    this.time.textContent = on ? times[0] : '';
    this.factor.textContent = on ? factors[0] : '';
  }

  hide() {
    if (this.ticks) this.reset();
  }

  reset() {
    this.hold = this.ticks = 0;
    this.rate = -1;
    this.el.hidden = true;
    this.el.className = '';
    this.label.textContent = 'Proximity';
  }

  bank(skill: NonNullable<TrickScore['skill']>, motion: boolean) {
    this.hold = 1.65;
    this.el.classList.toggle('pop', motion);
    this.label.textContent = '+' + skill.points + ' SKILL';
    this.el.classList.add('banked');
    this.draw(skill.ticks, skill.mult - 1);
  }

  update(dt: number, pass: Proximity | null, scoring: Scoring) {
    if (this.hold > 0) {
      this.hold -= dt;
      if (this.hold > 0 && !pass) return;
      this.reset();
    }
    if (!pass) {
      if (this.ticks) this.reset();
      return;
    }
    const active = pass.ticks > 0;
    this.draw(active ? pass.ticks : pass.bestTicks,
      scoring.skillBonus(active ? pass.weight : pass.best, active ? pass.kind : pass.bestKind));
  }

  private draw(ticks: number, extra: number) {
    if (ticks !== this.ticks) {
      if (!this.ticks) this.el.hidden = false;
      this.time.textContent = times[Math.min(ticks, times.length - 1)];
      this.dial.style.strokeDashoffset = arc[Math.min(FULL, ticks)];
      this.el.classList.toggle('full', ticks >= FULL);
      this.el.classList.toggle('warm', ticks >= FULL / 2);
      if (!this.hold) this.el.classList.remove('pop');
      this.ticks = ticks;
    }
    const rate = Math.round(extra * 100);
    if (rate !== this.rate) this.factor.textContent = factors[this.rate = rate];
  }
}
