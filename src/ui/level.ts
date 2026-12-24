import { XP, levelAt, levelOf, readXp, saveXp, type Badge, type Earned, type Family, type XpAnswer } from '../game/xp';
import { BadgeRow, badgeName } from './badges';

/** Where a total stands: its level, how far into it (0 to 1), and what is left. */
export function levelText(total: number): { level: string; next: string; part: number } {
  const n = levelOf(total), from = levelAt(n);
  if (n >= XP.levels) return { level: `Level ${n}`, next: 'Top level', part: 1 };
  const to = levelAt(n + 1);
  return { level: `Level ${n}`, next: `${(to - total).toLocaleString('en-US')} XP to level ${n + 1}`, part: (total - from) / (to - from) };
}

const NAMES: Record<Family, string> = { flip: 'Flip', rail: 'Rail', grab: 'Grab', spin: 'Spin' };
/** Why a run earned its XP, one part at a time. They add up to it. */
export const xpParts = (e: Earned): string[] =>
  [`Finish ${XP.finish}`, `Riding ${e.ride}`, ...e.families.map((f) => `${NAMES[f]} ${XP.family}`), ...(e.flow ? [`Variety ${XP.flow}`] : [])];

/** What the results sheet says when the XP isn't surely saved. */
export function notSaved(status: XpAnswer['status']): string {
  switch (status) {
    case 'newer': return 'Not added. Save is from a newer game';
    case 'damaged': return "Not added. The XP save can't be read";
    case 'conflict': return 'Not added. This run is already saved';
    case 'unconfirmed': return 'Not confirmed. See your next total';
    default: return "Not added. Couldn't save the XP";
  }
}

/** The new badges of a run for the sheet: the hardest one and how many more, and all of them for screen readers. */
export function newBadges(fresh: Badge[]): { label: string; name: string; all: string } {
  const label = fresh.length > 1 ? 'New badges' : 'New badge', last = fresh[fresh.length - 1];
  return { label, name: badgeName(last) + (fresh.length > 1 ? ` +${fresh.length - 1}` : ''), all: `${label}: ${fresh.map(badgeName).join(', ')}` };
}

/** XP on the results sheet, and the level on the main menu and in the Stats panel. The rules and the save: src/game/xp.ts. */
export class RiderLevel {
  private readonly sheet = document.getElementById('resXp')!;
  private readonly panel = document.getElementById('myLevel')!;
  private readonly menu = document.getElementById('mmLevel')!;
  private readonly badges = new BadgeRow(document.getElementById('myBadges')!);
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)');
  /** Questions asked of the save, and the latest one whose answer is on the menu. A later one always knows more. */
  private asked = 0;
  private shown = 0;
  /** The last run on the sheet, so that one can't be shown and celebrated twice. */
  private last = '';

  /** Reads the save again: at the start and whenever the main menu opens. */
  async read() {
    const n = ++this.asked;
    this.showLevel(n, await readXp());
  }

  /**
   * Shows what a finished run earned and saves it. Nothing waits for it. `current` says whether the sheet still
   * shows this run when the save answers: another one may be on it by then.
   */
  async finish(runId: string, trail: string, earned: Earned | null, current: () => boolean) {
    if (runId === this.last) return;
    this.last = runId;
    if (!earned) return this.fill('No XP', 'Steer, tuck, brake or jump more of the way down to earn it');
    this.fill('XP', 'Saving…');
    const n = ++this.asked, a = await saveXp(runId, trail, earned);
    this.showLevel(n, a);
    // Too late: another run is on the sheet, or the sheet is gone. Its news stays quiet for good.
    if (!current() || !this.sheet.offsetParent) return;
    if (a.status !== 'saved') return this.fill('XP', notSaved(a.status));
    this.fill(`+${a.xp} XP`, ...xpParts(earned));
    const before = levelText(a.total - a.xp), now = levelText(a.total), up = before.level !== now.level;
    this.sheet.classList.toggle('up', up);
    this.sheet.querySelector('.gain span')!.textContent = up ? 'Level up!' : '';
    this.level(this.sheet, now);
    if (a.fresh.length) this.badge(a.fresh);
    // From where the run found it, or from the start of the new level. Once: the sheet only fills when a save answers.
    if (!this.still.matches) this.sheet.querySelector('.xpBar i')!.animate([{ transform: `scaleX(${up ? 0 : before.part})` }, { transform: `scaleX(${now.part})` }], { duration: 700, easing: 'ease-out' });
  }

  private fill(gain: string, ...why: string[]) {
    this.sheet.classList.remove('up', 'saved', 'badge');
    this.sheet.querySelector('.gain b')!.textContent = gain;
    this.sheet.querySelector('.gain span')!.textContent = '';
    this.sheet.querySelector('.why')!.replaceChildren(...why.flatMap((text) => {
      const part = document.createElement('span');
      part.textContent = text;
      return [part, ' '];
    }));
  }

  /** Takes the place of the XP to the next level, for this one sheet, so the sheet never grows. A level-up keeps its own words. */
  private badge(fresh: Badge[]) {
    const { label, name, all } = newBadges(fresh), at = this.sheet.querySelector('.level span')!;
    this.sheet.classList.add('badge');
    at.replaceChildren(...[label, name, all].map((text, i) => {
      const part = document.createElement(['small', 'em', 'i'][i]);
      part.textContent = text;
      if (i < 2) part.setAttribute('aria-hidden', 'true');
      return part;
    }));
  }

  private level(at: HTMLElement, { level, next, part }: ReturnType<typeof levelText>) {
    at.classList.add('saved');
    at.querySelector('.level b')!.textContent = level;
    at.querySelector('.level span')!.textContent = next;
    at.querySelector<HTMLElement>('.xpBar i')!.style.transform = `scaleX(${part})`;
  }

  private showLevel(n: number, a: XpAnswer) {
    if (n < this.shown) return;
    this.shown = n;
    const known = 'total' in a, hint = this.panel.querySelector('.hint')!;
    // One failed save says nothing about the level it had: leave that. A save this game can't use has no level to show.
    if (!known && this.panel.classList.contains('saved') && a.status !== 'newer' && a.status !== 'damaged') return;
    this.menu.hidden = !known;
    this.panel.classList.toggle('saved', known);
    if (known) {
      const now = levelText(a.total);
      this.menu.textContent = now.level;
      this.level(this.panel, now);
      this.badges.show(a.record);
      hint.textContent = `${a.total.toLocaleString('en-US')} XP from ${a.runs.toLocaleString('en-US')} ${a.runs === 1 ? 'run' : 'runs'}, saved in this browser only.`;
    } else {
      hint.textContent = a.status === 'newer' ? 'Your level was saved by a newer game. Nothing was changed.' : a.status === 'damaged' ? "Your level can't be read. Nothing was changed." : "This browser isn't letting the game save your level.";
    }
  }
}
