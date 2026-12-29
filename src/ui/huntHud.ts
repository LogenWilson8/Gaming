import { HUNT, ROLES, type Hunt, type Role } from '../game/hunt';

/** Drawn like the ride buttons: navy line, citrus where the power is. */
const ICON: Record<Hunt['button'], string> = {
  throw: '<path class="hot" stroke-width="4.4" d="M4 44Q14 40 21 31M8 56Q22 52 30 42"/><path stroke-width="3.8" d="M44 9C55 9 60 18 59 26C58 35 50 41 41 40C32 39 27 31 28 23C29 14 35 9 44 9Z"/><path stroke-width="3" d="M36 21Q39 16 45 16M50 32Q53 29 53 25"/>',
  rocket: '<path stroke-width="3.8" d="M56 8C42 8 30 16 22 30L34 42C48 34 56 22 56 8ZM22 30 10 33 18 38M34 42 31 54 26 46"/><circle stroke-width="3" cx="42" cy="22" r="4"/><path class="hot" stroke-width="4.6" d="M18 46 6 58M12 42 5 48M22 52 16 59"/>',
  tnt: '<path stroke-width="3.8" d="M10 26H22V56H10ZM26 26H38V56H26ZM42 26H54V56H42ZM8 36H56M8 46H56"/><path class="hot" stroke-width="4.6" d="M32 24Q32 12 42 12M48 6 52 10M50 16H56M42 4V5"/>',
  glove: '<path stroke-width="3.8" d="M20 40C10 34 10 12 30 8C48 5 56 18 52 30C50 37 46 40 44 42H20ZM20 26Q30 30 32 20M20 42V52H44V42"/><path class="hot" stroke-width="4.6" d="M20 58H44"/>',
  grab: '<path stroke-width="3.8" d="M18 58V44L8 30Q12 26 16 30L22 36V14Q26 10 29 14V30M29 30V9Q33 5 36 9V30M36 30V12Q40 8 43 12V32M43 32V18Q47 15 50 19V42Q50 50 44 58"/><path class="hot" stroke-width="4.6" d="M8 12 14 17M4 22H11"/>',
  wall: '<path stroke-width="3.8" d="M4 56 16 34 24 42 36 18 46 38 52 30 60 56ZM30 30 36 34 41 28"/><path class="hot" stroke-width="4.6" d="M14 22V8M8 14 14 7 20 14"/>',
  gap: '<path stroke-width="3.8" d="M4 22H24L20 32 27 42 22 58M60 22H42L38 32 45 42 40 58"/><path class="hot" stroke-width="4.6" d="M33 6V20M27 14 33 21 39 14"/>',
  slab: '<path stroke-width="3.8" d="M12 24 24 12H46L54 24 46 38H20ZM24 12 30 24 20 38M30 24H54"/><path class="hot" stroke-width="4.6" d="M20 48V58M33 46V60M46 48V58"/>',
  none: '<path stroke-width="3.8" stroke-dasharray="5 7" d="M32 10C44 10 54 20 54 32C54 44 44 54 32 54C20 54 10 44 10 32C10 20 20 10 32 10Z"/>',
};
const VERB: Record<Hunt['button'], string> = { throw: 'Throw', rocket: 'Fire', tnt: 'Drop', glove: 'Drop', grab: 'Grab', wall: 'Wall', gap: 'Gap', slab: 'Slab', none: 'No weapon' };
const ORDER = Object.keys(ROLES) as Role[];

const CSS = `
#huntCount { position: fixed; z-index: 1; top: calc(var(--safe-t) + 10px); left: 50%; transform: translateX(-50%) rotate(-2deg); pointer-events: none; white-space: nowrap; text-align: center;
  font-weight: 800; font-style: italic; line-height: .95; font-size: clamp(26px, 6.4vh, 44px); text-shadow: var(--cut-big); font-variant-numeric: tabular-nums; }
#huntCount small { display: block; font-size: .5em; text-shadow: var(--cut); }
#huntSay { position: fixed; z-index: 1; top: calc(var(--safe-t) + clamp(66px, 17vh, 100px)); left: 50%; transform: translateX(-50%); white-space: nowrap; pointer-events: none;
  padding: 2px 14px 4px; border-radius: 3px; background: var(--ink); color: var(--snow); font-weight: 800; font-style: italic; font-size: clamp(17px, 3.4vh, 24px); opacity: 0; transition: opacity .15s; }
#huntSay.on { opacity: 1; }
#huntSay.good { color: var(--citrus); }
#huntBeat { position: fixed; z-index: 2; inset: 0 0 auto; padding-top: calc(var(--safe-t) + 26vh); text-align: center; pointer-events: none;
  font-weight: 800; font-style: italic; font-size: clamp(64px, 20vh, 150px); line-height: 1; text-shadow: var(--cut-big); }
#huntUse { position: fixed; z-index: 12; right: calc(var(--safe-r) + 206px * var(--ctl-scale, 1)); bottom: calc(var(--safe-b) + 20px); width: calc(82px * var(--ctl-scale, 1)); height: calc(82px * var(--ctl-scale, 1));
  padding: 0; border: 0; border-radius: 50%; display: grid; place-items: center; touch-action: none; cursor: pointer; -webkit-user-select: none; user-select: none; opacity: .5;
  background: var(--ring) 0 0 / 100% 100%, var(--snow); color: var(--ink); font-family: var(--font); }
#huntUse[hidden] { display: none; }
#huntUse.ready { opacity: 1; box-shadow: 0 0 0 4px var(--citrus); }
#huntUse svg { width: 64%; height: 64%; stroke: currentColor; pointer-events: none; }
#huntUse .hot { stroke: var(--citrus); filter: drop-shadow(0 0 .6px var(--ink)) drop-shadow(0 0 .6px var(--ink)); }
#huntUse b { position: absolute; white-space: nowrap; left: 50%; bottom: 100%; transform: translate(-50%, -6px); font-weight: 800; font-style: italic; font-size: 18px; line-height: 1; text-shadow: var(--cut); }
#huntUse i { position: absolute; right: -4px; bottom: -2px; min-width: 24px; padding: 2px 6px 3px; border-radius: 4px; background: var(--ink); color: var(--snow); font-weight: 800; font-size: 16px; line-height: 1; font-style: normal; }
#huntUse i:empty { display: none; }
@media (pointer: coarse) { #huntUse { right: calc(var(--safe-r) + 240px * var(--ctl-scale, 1)); } }
body.atMenu :is(#huntCount, #huntSay, #huntBeat, #huntUse), body.filming :is(#huntCount, #huntUse, #touchButtons, #speedo), body.rideOut :is(#huntBeat, #huntUse), body.turning :is(#huntCount, #huntBeat, #huntUse) { display: none; }
body.hunt #lineScore, body.hunt #results :is(dl, #resBest, #resSkill, #resXp, #resShare) { display: none; }
body.hunt #results .big { font-size: clamp(34px, 8vh, 56px); }
body.asBall #actionBtn, body.asBall #trick { display: none; }
#huntMirror { position: fixed; z-index: 1; left: calc(var(--safe-l, 0px) + 12px); top: calc(var(--safe-t) + 12px); width: clamp(190px, 27vw, 380px); aspect-ratio: 2.4; pointer-events: none; border: 3px solid var(--ink); outline: 2px solid var(--snow); border-radius: 6px; }
#huntMirror[hidden], body.atMenu #huntMirror, body.turning #huntMirror { display: none; }
#mainMenu .huntRoles { left: calc(28 * var(--u)); gap: 14px; }
#mainMenu .huntRoles p { display: none; }
#mainMenu .huntRoles button { font-size: 1.15em; border-bottom: 3px solid transparent; opacity: .7; }
.huntRoles button.on, #mainMenu .huntRoles button.on { opacity: 1; border-bottom-color: var(--citrus); }
#results .huntRoles { display: flex; align-items: baseline; gap: 14px; margin: 28px 0 6px; white-space: nowrap; }
#results .huntRoles span { font-size: 17px; font-weight: 600; font-style: italic; }
#results .huntRoles p { display: none; }
#results .huntRoles button { min-height: 40px; padding: 2px 4px; border: 0; background: none; color: var(--ink); font: italic 700 21px var(--font); cursor: pointer; opacity: .7; border-bottom: 3px solid transparent; }
#results .huntRoles button.on { opacity: 1; border-bottom-color: var(--citrus); }`;

/** Counts, callouts, the extra button and the role picker of the snowball hunt (private test, game/hunt.ts). It adds itself to the page, so the public game carries none of it. */
export class HuntHud {
  private readonly tally = document.createElement('div');
  private readonly line = document.createElement('div');
  private readonly beat = document.createElement('div');
  private readonly button = document.createElement('button');
  private readonly picks: HTMLElement[] = [];
  private role: Role = 'ball';
  private shown = '';
  private shownBeat = '';
  private shownUse = '';
  private shownKey = '';
  private left = 0;
  private go = 0;

  constructor(use: () => void, private pick: (role: Role) => void) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.append(style);
    document.body.classList.add('hunt');
    this.tally.id = 'huntCount';
    this.line.id = 'huntSay';
    this.line.setAttribute('role', 'status');
    this.beat.id = 'huntBeat';
    this.button.id = 'huntUse';
    this.button.type = 'button';
    this.button.hidden = true;
    // On the press, not the release, and never keeping keyboard focus from the ride.
    this.button.addEventListener('pointerdown', (e) => { e.preventDefault(); use(); });
    document.body.append(this.tally, this.line, this.beat, this.button);
    const top = this.picker();
    top.classList.add('soon');
    document.querySelector('#mainMenu .soon')!.replaceWith(top);
    document.querySelector('#results .actions')!.before(this.picker());
    this.choose('ball');
  }

  private picker() {
    const box = document.createElement('div');
    box.className = 'huntRoles';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Play as');
    box.innerHTML = `<span>Play as</span>${ORDER.map((r) => `<button type="button" data-role="${r}">${ROLES[r].name}</button>`).join('')}<p></p>`;
    box.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (!b) return;
      b.blur();
      this.choose(b.dataset.role as Role);
    });
    this.picks.push(box);
    return box;
  }
  private choose(role: Role) {
    this.role = role;
    this.pick(role);
    for (const box of this.picks) {
      for (const b of box.querySelectorAll('button')) {
        b.classList.toggle('on', b.dataset.role === role);
        b.setAttribute('aria-pressed', String(b.dataset.role === role));
      }
      box.querySelector('p')!.textContent = ROLES[role].does;
    }
  }
  /** The next role, for a controller on the results. */
  next() { this.choose(ORDER[(ORDER.indexOf(this.role) + 1) % ORDER.length]); }

  results(h: Hunt) {
    const w = h.winner, me = h.me, ball = h.role === 'ball';
    document.querySelector('#results .head')!.textContent = h.won ? 'You win!' : w ? `${w.name} got the seat` : 'The snow wins';
    document.getElementById('resScore')!.textContent = h.phase === 'ball' ? ball ? 'You rolled everyone up' : 'It rolled everyone up'
      : ball ? `You ate ${h.caught} of ${h.out.length}` : w === me ? 'The rest got eaten' : me.grabs ? `Eaten, but you pulled ${me.grabs} in with you` : 'You got eaten';
    const beat = document.getElementById('resBeat')!;
    beat.hidden = false;
    beat.textContent = `Runs won: Snow ${h.tally.ball}, Riders ${h.tally.riders}`;
    beat.classList.toggle('won', h.won);
  }

  say(text: string, good: boolean) {
    this.line.textContent = text;
    this.line.classList.toggle('good', good);
    this.line.classList.add('on');
    this.left = 2;
  }

  update(dt: number, h: Hunt, riding: boolean, device: string) {
    if (this.left > 0 && (this.left -= dt) <= 0) this.line.classList.remove('on');
    const ball = h.role === 'ball', gap = ball || h.me.stuck || !h.playing || h.phase === 'break' ? '' : h.gap < 0 ? 'past you' : `${Math.round(h.gap / 2) * 2} m behind`;
    const text = `${h.phase}|${h.cracks}|${h.caught}|${h.out.length}|${gap}|${h.charge}`;
    if (text !== this.shown) {
      this.shown = text;
      const it = h.phase === 'ball' ? 'Snowball' : 'Avalanche';
      this.tally.innerHTML = (h.phase === 'ball' ? `Cracks ${h.cracks} of ${HUNT.hits}` : ball ? 'You are the avalanche' : 'One seat left!')
        + `<small>${gap ? `${it} ${gap}` : `${h.phase === 'ball' ? 'Caught' : 'Eaten'} ${h.caught} of ${h.out.length}`}${h.charge ? ', next hit x2' : ''}</small>`;
    }
    document.body.classList.toggle('asBall', (h.role === 'ball' || h.me.stuck) && !!riding);
    document.body.classList.toggle('filming', !!h.film);
    if (h.count > 0) this.go = 0.7;
    else this.go = Math.max(0, this.go - dt);
    const beat = !riding ? '' : h.count > 0 ? String(Math.min(3, Math.ceil(h.count / (HUNT.count / 3)))) : this.go > 0 ? 'Go!' : '';
    if (beat !== this.shownBeat) this.beat.textContent = this.shownBeat = beat;
    const does = h.button;
    if (does !== this.shownUse) {
      this.shownUse = does;
      this.button.hidden = false;
      this.shownKey = '-';
      this.button.innerHTML = `<svg viewBox="0 0 64 64" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[does]}</svg><b>${VERB[does]}</b><i></i>`;
      this.button.setAttribute('aria-label', VERB[does]);
    }
    this.button.classList.toggle('ready', h.playing && h.ready >= 1);
    const key = device === 'touch' ? '' : device === 'gamepad' ? 'Y / △' : 'E';
    if (key !== this.shownKey) this.button.querySelector('i')!.textContent = this.shownKey = key;
  }
}
