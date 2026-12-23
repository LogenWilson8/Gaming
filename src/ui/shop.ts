import { OUTFITS, type BoardId, type Outfit } from '../rider/gear';
import { CATALOG, STARTERS, buy, itemOf, readWallet, wear, withItem, type Item, type ItemId, type Look, type Slot, type Wallet } from '../game/shop';
import type { Trouble } from '../game/coins';

export interface ShopHost {
  /** Repaints Hunter and the board. Takes tens of milliseconds, so the shop asks seldom. */
  dress(look: Look): void;
  /** Outfits and boards are looked at from different places. */
  view(slot: Slot): void;
  /** Turns to the other side. */
  turn(): void;
  /** Drags the view round by some pixels. */
  drag(px: number): void;
  opened(): void;
  closed(): void;
}

/** At most one repaint in this many milliseconds, however fast the rows are tapped. The last one wins. */
const REPAINT = 350;
/** A second tap this soon after Buy is the same tap, not a yes. */
const SETTLE = 450;

const COIN = '<svg class="coin" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6C17.4 2.4 21.5 6.7 21.4 12C21.3 17.5 17.2 21.5 11.8 21.4C6.4 21.3 2.5 17.2 2.6 11.9C2.7 6.6 6.7 2.8 12 2.6ZM6.2 15.4L10.3 8.9L12.6 12.3L14.3 10.2L17.8 15.3"/></svg>';
const LOCK = '<svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 11.2L19.2 10.8L18.7 20.6L5.4 21ZM8 11C7.6 5.6 9.3 3.5 12.2 3.5C15 3.5 16.5 5.8 16.1 10.8"/></svg>';
const jacket = (o: Outfit) => `<svg class="thing" viewBox="0 0 48 44" aria-hidden="true"><path fill="${o.main}" d="M16 4L4 11L1 27L10 29.5L11 23V41H37V23L38 29.5L47 27L44 11L32 4C29 9 19 9 16 4Z"/><path fill="${o.yoke}" stroke="none" d="M16 4L4 11L2.5 18.5H45.5L44 11L32 4C29 9 19 9 16 4Z"/><path d="M16 4L4 11L1 27L10 29.5L11 23V41H37V23L38 29.5L47 27L44 11L32 4C29 9 19 9 16 4ZM24 7.5V41M2.5 18.5H45.5M11 23V17M37 23V17"/></svg>`;
const deck = (id: BoardId, ground: string, art: string) => `<svg class="thing" viewBox="0 0 48 44" aria-hidden="true"><g transform="rotate(28 24 22)"><clipPath id="deck-${id}"><rect x="17" y="0" width="14" height="44" rx="7"/></clipPath><g clip-path="url(#deck-${id})" stroke="none"><path fill="${ground}" d="M16 0H32V44H16Z"/>${art}</g><rect x="17" y="0" width="14" height="44" rx="7"/></g></svg>`;
const lines = (color: string) => `<path fill="none" stroke="${color}" stroke-width="1.1" d="M16 6Q21 9 25 6T33 7M16 10Q21 13 25 10T33 11M16 14Q21 17 25 14T33 15M16 30Q21 33 25 30T33 31M16 34Q21 37 25 34T33 35M16 38Q21 41 25 38T33 39"/>`;
/** Small drawings for the rows, from the same colors as the real thing. */
const PICTURES: Record<ItemId, string> = {
  'sage-day': jacket(OUTFITS['sage-day']),
  'night-lap': jacket(OUTFITS['night-lap']),
  'rust-belt': jacket(OUTFITS['rust-belt']),
  'ridge-day': deck('ridge-day', '#f4f3ee', '<path fill="#e0355f" d="M16 13H32V17H16Z"/><path fill="#f59a23" d="M16 17H32V21H16Z"/><path fill="#1f9e8f" d="M16 21H32V25H16Z"/><path fill="#2456c7" d="M16 25H32V29H16Z"/>'),
  contour: deck('contour', '#ece8dd', `${lines('#10233a')}<path fill="#a9c6d5" d="M16 22L21 18L26 21L32 17V25L26 28L16 26Z"/><path fill="none" stroke="#ffbe14" stroke-width="2.6" d="M20 0C27 13 20 28 28 44"/>`),
  'last-light': deck('last-light', '#10233a', `${lines('#8fb2c5')}<path fill="#ffbe14" d="M16 17H32V20H16Z"/><path fill="#f08a4b" d="M16 20H32V22H16Z"/><path fill="#eef2f3" d="M16 28L20 22L23 25L27 20L32 27V29H16Z"/>`),
};

const TROUBLE: Record<Trouble['status'], string> = {
  unavailable: "This browser can't use the coin save right now, so buying is off.",
  newer: 'Your coins and gear were saved by a newer version of the game. They are safe, but this version can\'t use them.',
  damaged: "The coin save can't be read. It was left exactly as it is.",
  blocked: 'Another SEND IT tab is holding the save. Close it, then try again.',
  unconfirmed: "The browser didn't confirm that in time. An item is never charged twice.",
};
const num = (n: number) => n.toLocaleString('en-US');

/**
 * The shop on the main menu. Tapping a row tries the item on, buying spends coins and wears it, and
 * leaving puts back what is worn. The save decides: this screen only shows its last answer.
 */
export class Shop {
  isOpen = false;
  /** What the save says is worn. */
  worn: Look = STARTERS;
  private look: Look = STARTERS;
  private slot: Slot = 'outfit';
  private wallet: Wallet | null = null;
  private trouble: Trouble['status'] | null = null;
  private step: 'browse' | 'confirm' | 'saving' = 'browse';
  private asked = 0;
  private painted = -1e9;
  private painting: ReturnType<typeof setTimeout> | undefined;
  private reading = 0;
  private readonly el = document.getElementById('shop')!;
  private readonly at = <T extends HTMLElement>(part: string) => this.el.querySelector<T>(`.${part}`)!;
  private readonly tabs = [...this.el.querySelectorAll<HTMLButtonElement>('[role=tab]')];
  private readonly rows = new Map<ItemId, HTMLButtonElement>();

  constructor(private readonly host: ShopHost, private readonly opener: HTMLElement) {
    for (const item of CATALOG) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'thingRow';
      b.innerHTML = `${PICTURES[item.id]}<span class="what"><b>${item.name}</b><small>${item.note}</small></span><span class="state"></span>`;
      b.addEventListener('click', () => this.tryOn(item));
      this.rows.set(item.id, b);
      this.at('list').append(b);
    }
    opener.addEventListener('click', () => this.open());
    this.at('close').addEventListener('click', () => this.close());
    this.at('turn').addEventListener('click', () => host.turn());
    this.at('go').addEventListener('click', () => this.go());
    this.at('yes').addEventListener('click', () => { if (performance.now() - this.asked > SETTLE) this.save(); });
    this.at('no').addEventListener('click', () => this.cancel());
    for (const t of this.tabs) t.addEventListener('click', () => this.show(t.dataset.slot as Slot));
    // Drag the picture to look round Hunter. One finger at a time, and it never reaches the game under it.
    const stage = this.at('stage');
    let finger: number | null = null, x = 0;
    stage.addEventListener('pointerdown', (e) => {
      if (finger !== null) return;
      finger = e.pointerId; x = e.clientX;
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', (e) => { if (e.pointerId === finger) { host.drag(e.clientX - x); x = e.clientX; } });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) stage.addEventListener(end, (e) => { if (e.pointerId === finger) finger = null; });
    // Every key belongs to the shop while it is open, wherever the focus is: nothing may start or steer a ride.
    document.addEventListener('keydown', (e) => {
      if (!this.isOpen) return;
      e.stopPropagation();
      if (e.code === 'Escape') {
        e.preventDefault();
        if (e.repeat) return;
        if (this.step === 'confirm') this.cancel();
        else this.close();
      } else if (/^Arrow(Left|Right)$/.test(e.code) && this.tabs.includes(e.target as HTMLButtonElement)) {
        const other = this.tabs.find((t) => t.dataset.slot !== this.slot)!;
        this.show(other.dataset.slot as Slot);
        other.focus();
      }
    }, true);
    // Another tab may have earned, bought or changed something.
    document.addEventListener('visibilitychange', () => { if (this.isOpen && !document.hidden && this.step !== 'saving') this.refresh(); });
    this.show('outfit');
  }

  /** Reads what is worn, for the start of the game. Starters if the save can't say. */
  async load() {
    this.take(await readWallet());
  }

  /** Puts on what is worn, or what is being tried on. Free if it is on already. */
  dress() {
    this.host.dress(this.isOpen ? this.look : this.worn);
  }

  open() {
    if (this.isOpen) return;
    this.isOpen = true;
    if (this.step === 'confirm') this.step = 'browse';
    this.look = this.worn;
    this.el.classList.remove('hidden');
    document.body.classList.add('atShop');
    this.host.opened();
    this.say('');
    this.show('outfit');
    this.tabs[0].focus({ preventScroll: true });
    if (this.step !== 'saving') this.refresh();
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    if (this.step === 'confirm') this.step = 'browse';
    clearTimeout(this.painting);
    this.look = this.worn;
    this.host.dress(this.worn);
    this.el.classList.add('hidden');
    document.body.classList.remove('atShop');
    this.host.closed();
    this.opener.focus({ preventScroll: true });
  }

  private get item(): Item { return itemOf(this.look[this.slot])!; }

  /** Takes an answer from the save. What it can't read isn't shown as coins. */
  private take(p: Wallet | Trouble) {
    if ('coins' in p) {
      this.wallet = p;
      this.trouble = null;
      this.worn = p.worn;
    } else {
      this.trouble = p.status;
      if (p.status !== 'blocked') this.wallet = null;
    }
  }

  private async refresh() {
    const n = ++this.reading, before = this.worn;
    const p = await readWallet();
    // A purchase or a later read knows better.
    if (n !== this.reading) return;
    this.take(p);
    if (this.step === 'confirm') this.step = 'browse';
    // Still looking at what was worn: follow it. Trying something on: leave it on.
    if (this.isOpen && this.look.outfit === before.outfit && this.look.board === before.board) { this.look = this.worn; this.repaint(); }
    this.render();
  }

  private show(slot: Slot) {
    this.slot = slot;
    this.host.view(slot);
    if (this.step === 'confirm') this.step = 'browse';
    this.render();
  }

  private tryOn(item: Item) {
    if (this.step === 'saving') return;
    this.step = 'browse';
    this.look = withItem(this.look, item);
    this.say('');
    this.render();
    this.rows.get(item.id)!.scrollIntoView({ block: 'nearest' });
    this.repaint();
  }

  /** Dresses Hunter after the tapped row has lit up, and not more often than REPAINT. */
  private repaint() {
    clearTimeout(this.painting);
    this.painting = setTimeout(() => {
      this.host.dress(this.look);
      this.painted = performance.now();
    }, Math.max(20, this.painted + REPAINT - performance.now()));
  }

  private go() {
    if (this.step !== 'browse') return;
    if (this.trouble) { this.say(''); this.refresh(); return; }
    if (this.wallet?.owned.includes(this.item.id)) return void this.save();
    this.step = 'confirm';
    this.asked = performance.now();
    this.render();
    this.at('no').focus({ preventScroll: true });
  }

  private cancel() {
    this.step = 'browse';
    this.render();
    this.at('go').focus({ preventScroll: true });
  }

  /** Buys the item that was asked about, or puts on one that is owned. */
  private async save() {
    if (this.step === 'saving') return;
    const item = this.item, owned = this.wallet?.owned.includes(item.id);
    this.step = 'saving';
    this.reading++;
    this.say(owned ? 'Saving…' : `Buying ${item.name}…`);
    this.render();
    const p = await (owned ? wear : buy)(item.id);
    this.take(p);
    let words = p.status === 'ok' ? (owned ? `${item.name} is on.` : `${item.name} is yours. ${num((p as Wallet).coins)} coins left.`)
      : p.status === 'owned' ? `You already own ${item.name}. Nothing was charged.`
      : p.status === 'short' ? 'You have fewer coins than this screen showed. Nothing was charged.'
      : p.status === 'locked' ? `${item.name} isn't yours in this save.`
      : TROUBLE[p.status];
    if (p.status === 'unconfirmed') {
      // The save itself knows how it ended, once it can be read.
      this.take(await readWallet());
      if (!this.trouble) {
        const done = owned ? this.worn[item.slot] === item.id : this.wallet!.owned.includes(item.id);
        words = done ? `It went through. ${item.name} is yours.` : `${words} This screen shows what is saved now.`;
      }
    }
    this.step = 'browse';
    // The shop may have been closed, or closed and opened again, while the browser was writing.
    if (this.worn[item.slot] === item.id) this.look = withItem(this.look, item);
    this.dress();
    if (!this.isOpen) return;
    this.say(words);
    this.render();
    if (!this.at('go').hidden) this.at('go').focus({ preventScroll: true });
    else this.rows.get(this.item.id)!.focus({ preventScroll: true });
  }

  private say(words: string) {
    this.at('say').textContent = words;
  }

  private render() {
    const { wallet, slot, item, step } = this, riding = slot === 'board' ? 'Riding' : 'Wearing';
    const owned = !!wallet?.owned.includes(item.id), on = this.worn[slot] === item.id;
    const short = wallet && !owned ? item.price - wallet.coins : 0;
    this.at('balance').innerHTML = wallet ? `${COIN}<span aria-hidden="true">${num(wallet.coins)}</span><span class="sr">You have ${num(wallet.coins)} coins</span>` : '';
    for (const t of this.tabs) {
      const me = t.dataset.slot === slot;
      t.setAttribute('aria-selected', String(me));
      t.tabIndex = me ? 0 : -1;
    }
    this.at('list').setAttribute('aria-labelledby', `shopTab-${slot}`);
    for (const i of CATALOG) {
      const b = this.rows.get(i.id)!;
      b.hidden = i.slot !== slot;
      if (b.hidden) continue;
      b.setAttribute('aria-pressed', String(i.id === item.id));
      const has = wallet ? wallet.owned.includes(i.id) : !i.price, far = !!wallet && !has && wallet.coins < i.price;
      b.querySelector('.state')!.innerHTML = this.worn[slot] === i.id ? riding : has ? 'Owned' : `${far ? LOCK : COIN}<span class="sr">${far ? 'Locked, ' : ''}costs </span>${num(i.price)}<span class="sr"> coins</span>`;
      b.classList.toggle('far', far);
    }
    this.at('tryName').textContent = item.name;
    this.at('tryWord').textContent = on ? riding : 'Trying on';
    // The foot: one thing to do, or the reason there is none.
    const go = this.at<HTMLButtonElement>('go'), fact = this.at('fact');
    const word = this.trouble ? 'Try again' : on ? '' : owned ? (slot === 'board' ? 'Ride this' : 'Wear this') : wallet && short <= 0 ? `Buy for ${num(item.price)}` : '';
    go.hidden = step === 'confirm' || !word;
    go.classList.toggle('plain', !!this.trouble);
    go.querySelector('span')!.textContent = step === 'saving' ? 'Saving…' : word;
    go.setAttribute('aria-disabled', String(step === 'saving'));
    fact.hidden = step === 'confirm' || !!word;
    fact.innerHTML = on ? `<b>You're ${riding.toLowerCase()} this</b>` : short > 0 ? `<b>Earn ${num(short)} more</b><small>Finish runs to earn coins</small>` : '';
    this.at('ask').hidden = step !== 'confirm';
    this.at('note').hidden = step === 'confirm';
    if (step === 'confirm') this.at('askWords').textContent = `Buy ${item.name} for ${num(item.price)}? You'll have ${num(wallet!.coins - item.price)} left.`;
    this.el.classList.toggle('busy', step === 'saving');
    if (this.trouble && step === 'browse' && !this.at('say').textContent) this.say(TROUBLE[this.trouble]);
  }
}
