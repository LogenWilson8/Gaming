import { BADGE, BADGES, type Badge, type RiderRecord } from '../game/xp';

const TRAILS = { run: 'Mountain Run', alpine: 'Alpine Park' }, KINDS = { flip: 'flip', rail: 'rail or box', grab: 'grab', spin: 'spin' };
const VARIETY = 'Variety is two of flip, grab and a 360 without a grab, landed clean, with at least two thirds of all tries clean.';
/** The ones that `have` lacks, in words: "a, b and c". */
const missing = (have: string[], all: Record<string, string>) => Object.keys(all).filter((k) => !have.includes(k)).map((k) => all[k]).join(', ').replace(/, ([^,]*)$/, ' and $1');
const LOCAL = `${BADGE.local.toLocaleString('en-US')} saved XP`;

/** Each badge's name, its whole rule (src/game/xp.ts), what is still missing, and its drawing. */
const TEXT: Record<Badge, { name: string; rule: string; left?: (r: RiderRecord) => string; icon: string }> = {
  first: {
    name: 'First Tracks', rule: 'Finish a run that earns XP.',
    icon: 'M15.5 3.5C6 7 19 11 11.5 14.5 8 16.2 7.5 18.5 9 21M19 4.5c-7 3 3.5 7-3.5 10.8-2.8 1.5-3.2 3.5-2.3 5.7',
  },
  trails: {
    name: 'Both Trails', rule: 'Earn XP on Mountain Run and Alpine Park.', left: (r) => `Still to ride: ${missing(r.ridden, TRAILS)}.`,
    icon: 'M2 19.5 8.5 6.5l4 7.5M10.5 19.5 16 9.5l6 10M6.7 10.2l1.8 1.3 1.7-1.4M14.3 12.7l1.7 1.2 1.9-1.3',
  },
  bag: {
    name: 'Full Bag', rule: 'Land a flip, a rail or box, a grab and a spin clean. Any runs count.', left: (r) => `Still to land: ${missing(r.landed, KINDS)}.`,
    icon: 'M7 8.5C5.6 12 5.4 17 6 20.5c4 .6 8 .6 12 0 .6-3.5.4-8.5-1-12-1-3.7-9-3.7-10 0ZM10 5.6c0-3 4-3 4 0M8.6 14.5c2.3.4 4.5.4 6.8 0M8.6 14.5v3.6h6.8v-3.6M5.8 13c-2 .5-2.2 4-1.8 6M18.2 13c2 .5 2.2 4 1.8 6',
  },
  mixed: {
    name: 'Mixed Line', rule: `In one run, land three of flip, rail or box, grab and spin clean and earn Variety. ${VARIETY}`,
    icon: 'M2.5 18.5c4 .5 4-6 7-6s2.5 4 5 4 2.5-9 7-10M7 6.5l2 2M9 6.5l-2 2M14.5 9.8a1.3 1.3 0 1 0 .1 0M18 14.5l2.8-.2-1.3 2.6Z',
  },
  mountain: {
    name: 'All-Mountain', rule: 'Earn Variety on Mountain Run and Alpine Park.', left: (r) => `Still to do: ${missing(r.varied, TRAILS)}. ${VARIETY}`,
    icon: 'M2 20 11 7.5 20.5 20M11 7.5v-5l5.5 1.8L11 6.2M7.8 12.2l2.2 1.6 1.5-1.7 2.3 1.5',
  },
  local: {
    name: 'Local', rule: `Reach ${LOCAL} in total and earn Full Bag and All-Mountain.`,
    left: (r) => {
      const xp = BADGE.local - r.total, need = (['bag', 'mountain'] as const).filter((b) => !r.got.includes(b)).map((b) => TEXT[b].name);
      return `Still to go: ${[...(xp > 0 ? [`${xp.toLocaleString('en-US')} XP`] : []), ...need].join(', ').replace(/, ([^,]*)$/, ' and $1')}.`;
    },
    icon: 'M12 2.5 7.8 8.5h2L6 14h3l-4.5 4.8h15L15 14h3l-3.8-5.5h2ZM12 18.8v3',
  },
};
export const badgeName = (b: Badge) => TEXT[b].name;
/** The words under the stamps for one badge. */
export function badgeWords(b: Badge, r: RiderRecord): { name: string; text: string } {
  const { name, rule, left } = TEXT[b], got = r.got.includes(b);
  return { name: got ? `${name}, earned` : name, text: got || !left ? rule : `${rule} ${left(r)}` };
}

/** Six stamps in the Stats panel. The words are for the next badge to earn, or for the one the rider picked. */
export class BadgeRow {
  private readonly stamps = {} as Record<Badge, HTMLButtonElement>;
  private record: RiderRecord | null = null;

  constructor(private readonly at: HTMLElement) {
    at.querySelector('.stamps')!.append(...BADGES.map((b) => {
      const stamp = (this.stamps[b] = document.createElement('button'));
      stamp.type = 'button';
      stamp.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${TEXT[b].icon}"/></svg>`;
      stamp.onclick = () => this.pick(b);
      return stamp;
    }));
  }

  /** Only shows what the save says. Nothing here can announce a badge. */
  show(r: RiderRecord) {
    this.record = r;
    for (const b of BADGES) {
      const got = r.got.includes(b);
      this.stamps[b].classList.toggle('got', got);
      this.stamps[b].setAttribute('aria-label', `${TEXT[b].name}, ${got ? 'earned' : 'not earned yet'}`);
    }
    this.at.querySelector('.count')!.textContent = `${r.got.length} of ${BADGES.length}`;
    this.pick(BADGES.find((b) => !r.got.includes(b)) ?? 'local');
  }

  private pick(b: Badge) {
    if (!this.record) return;
    for (const other of BADGES) this.stamps[other].setAttribute('aria-pressed', String(other === b));
    const { name, text } = badgeWords(b, this.record);
    this.at.querySelector('.words b')!.textContent = name;
    this.at.querySelector('.words span')!.textContent = text;
  }
}
