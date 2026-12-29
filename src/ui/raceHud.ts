import { ordinal, POWERS, type Power, type Race } from '../game/race';

/** Drawn like the ride buttons: navy line, citrus where the power is. */
const ICON: Record<Power, string> = {
  rocket: '<path class="hot" stroke-width="4.4" d="M5 47Q14 45 20 40M9 58Q20 56 28 50M4 35Q9 34 13 31"/><g transform="rotate(-38 38 30)"><path stroke-width="3.6" d="M15 23C28 24.5 48 24.5 61 23C70 23 70 37 61 37C48 35.5 28 35.5 15 37C6 37 6 23 15 23Z"/><path stroke-width="3" d="M27 26 25.5 34M49 26 47.5 34"/></g>',
  ice: '<path class="hot" stroke-width="4" d="M32 6V31M21 12 43 25M43 12 21 25"/><path stroke-width="3.6" d="M10 47C10 40 22 37 34 37.5C48 38 56 42 55 48C54 55 42 58 30 57.5C18 57 10 53 10 47Z"/><path stroke-width="3" d="M22 47Q29 43 37 45M31 52Q38 53 44 49"/>',
  snowball: '<path stroke-width="3.8" d="M36 10C50 10 58 21 57 33C56 46 46 55 33 54C20 53 13 43 14 31C15 19 24 10 36 10Z"/><path class="hot" stroke-width="4.4" d="M4 58Q20 62 46 59"/><path stroke-width="3" d="M24 26Q28 18 37 18M43 44Q48 40 48 33M27 41Q31 45 35 45"/>',
  avalanche: '<path stroke-width="3.6" d="M4 54C4 44 12 43 14 45C13 35 24 31 28 38C30 28 43 29 43 39C50 35 60 41 59 54"/><path class="hot" stroke-width="4.4" d="M14 6 30 24M36 5 47 22M4 18 13 29"/><path stroke-width="3" d="M20 52Q22 46 28 47M39 51Q42 46 48 48"/>',
};

const CSS = `
#racePlace { position: fixed; z-index: 1; top: calc(var(--safe-t) + 10px); left: 50%; transform: translateX(-50%) rotate(-2deg); pointer-events: none;
  font-weight: 800; font-style: italic; line-height: .9; font-size: clamp(38px, 9vh, 58px); text-shadow: var(--cut-big); font-variant-numeric: tabular-nums; }
#racePlace small { font-size: .42em; margin-left: 5px; text-shadow: var(--cut); }
#raceSay { position: fixed; z-index: 1; top: calc(var(--safe-t) + clamp(56px, 15vh, 92px)); left: 50%; transform: translateX(-50%); white-space: nowrap; pointer-events: none;
  padding: 2px 14px 4px; border-radius: 3px; background: var(--ink); color: var(--snow); font-weight: 800; font-style: italic; font-size: clamp(17px, 3.4vh, 24px); opacity: 0; transition: opacity .15s; }
#raceSay.on { opacity: 1; }
#raceSay.good { color: var(--citrus); }
#raceCount { position: fixed; z-index: 2; inset: 0 0 auto; padding-top: calc(var(--safe-t) + 13vh); text-align: center; pointer-events: none;
  font-weight: 800; font-style: italic; font-size: clamp(64px, 20vh, 150px); line-height: 1; text-shadow: var(--cut-big); }
#racePower { position: fixed; z-index: 12; right: calc(var(--safe-r) + 206px * var(--ctl-scale, 1)); bottom: calc(var(--safe-b) + 20px); width: calc(82px * var(--ctl-scale, 1)); height: calc(82px * var(--ctl-scale, 1));
  padding: 0; border: 0; border-radius: 50%; display: grid; place-items: center; touch-action: none; cursor: pointer; -webkit-user-select: none; user-select: none; opacity: var(--ctl-alpha, 1);
  background: var(--ring) 0 0 / 100% 100%, rgba(246, 249, 249, .5); color: var(--ink); font-family: var(--font); }
#racePower svg { width: 64%; height: 64%; stroke: currentColor; pointer-events: none; }
#racePower .hot { stroke: var(--citrus); filter: drop-shadow(0 0 .6px var(--ink)) drop-shadow(0 0 .6px var(--ink)); }
#racePower.full { background: var(--ring) 0 0 / 100% 100%, var(--snow); box-shadow: 0 0 0 4px var(--citrus); }
#racePower.new { animation: raceNew .35s cubic-bezier(.2,1.6,.4,1); }
#racePower b { position: absolute; left: 50%; bottom: 100%; transform: translate(-50%, -6px); white-space: nowrap; font-weight: 800; font-style: italic; font-size: 18px; line-height: 1; text-shadow: var(--cut); }
#racePower i { position: absolute; right: -4px; bottom: -2px; min-width: 24px; padding: 2px 6px 3px; border-radius: 4px; background: var(--ink); color: var(--snow); font-weight: 800; font-size: 16px; line-height: 1; font-style: normal; }
#racePower:not(.full) i, #racePower i:empty { display: none; }
body.atMenu :is(#racePlace, #raceSay, #raceCount, #racePower), body.rideOut :is(#racePlace, #raceCount, #racePower), body.turning :is(#racePlace, #raceCount, #racePower) { display: none; }
@media (pointer: coarse) { #racePower { right: calc(var(--safe-r) + 240px * var(--ctl-scale, 1)); } }
@media (prefers-reduced-motion: reduce) { #racePower.new { animation: none; } }
@keyframes raceNew { 0% { transform: scale(.4); } 100% { transform: none; } }`;

/** Place, power-up and callouts of the race (private test, game/race.ts). It adds itself to the page, so the public game carries none of it. */
export class RaceHud {
  private readonly place = document.createElement('div');
  private readonly line = document.createElement('div');
  private readonly beat = document.createElement('div');
  private readonly button = document.createElement('button');
  private shownPlace = 0;
  private shownBeat = '';
  private shownPower: Power | null | undefined;
  private shownKey = '';
  private left = 0;
  private shownGap = 0;
  private go = 0;

  constructor(use: () => void) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.append(style);
    this.place.id = 'racePlace';
    this.line.id = 'raceSay';
    this.line.setAttribute('role', 'status');
    this.beat.id = 'raceCount';
    this.button.id = 'racePower';
    this.button.type = 'button';
    // On the press, not the release, and never keeping keyboard focus from the ride.
    this.button.addEventListener('pointerdown', (e) => { e.preventDefault(); use(); });
    document.body.append(this.place, this.line, this.beat, this.button);
  }

  say(text: string, good: boolean) {
    this.line.textContent = text;
    this.line.classList.toggle('good', good);
    this.line.classList.add('on');
    this.left = 1.9;
  }

  update(dt: number, race: Race, riding: boolean, device: string) {
    if (this.left > 0 && (this.left -= dt) <= 0) this.line.classList.remove('on');
    // Something coming from behind can't be seen, so count it in.
    const gap = riding && race.threat.gap ? Math.max(1, Math.round(race.threat.gap / 2) * 2) : 0;
    if (gap && (gap !== this.shownGap || !this.left)) this.say(`${POWERS[race.threat.what].name} ${gap} m behind you!`, false);
    else if (!gap && this.shownGap) this.left = Math.min(this.left, 0.3);
    this.shownGap = gap;
    const place = race.me.place;
    if (place !== this.shownPlace) {
      this.shownPlace = place;
      this.place.innerHTML = `${ordinal(place)}<small>of ${race.racers.length}</small>`;
    }
    if (race.count > 0) this.go = 0.7;
    else this.go = Math.max(0, this.go - dt);
    const beat = !riding ? '' : race.count > 0 ? String(Math.min(3, Math.ceil(race.count / 0.8))) : this.go > 0 ? 'Drop!' : '';
    if (beat !== this.shownBeat) this.beat.textContent = this.shownBeat = beat;
    const power = race.me.power;
    if (power !== this.shownPower) {
      this.shownPower = power;
      this.button.classList.toggle('full', !!power);
      this.button.classList.remove('new');
      this.button.innerHTML = power ? `<svg viewBox="0 0 64 64" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[power]}</svg><b>${POWERS[power].name}</b><i></i>` : '<b></b>';
      this.button.setAttribute('aria-label', power ? `Use ${POWERS[power].name}` : 'No power-up yet. Land a clean trick to earn one.');
      this.shownKey = '';
      if (power) { void this.button.offsetWidth; this.button.classList.add('new'); }
    }
    const key = !power || device === 'touch' ? '' : device === 'gamepad' ? 'Y / △' : 'E';
    if (key !== this.shownKey) {
      this.shownKey = key;
      const tag = this.button.querySelector('i');
      if (tag) tag.textContent = key;
    }
  }
}
