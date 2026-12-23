import type { BoardId, OutfitId } from '../rider/gear';
import { SAVE, useSave, type Save, type Trouble } from './coins';

export type Slot = 'outfit' | 'board';
export interface Look { outfit: OutfitId; board: BoardId }
export type ItemId = OutfitId | BoardId;
export type Item = { name: string; note: string; price: number } & ({ slot: 'outfit'; id: OutfitId } | { slot: 'board'; id: BoardId });

/** Prices are earned coins, and a first guess. A purchase keeps the price it was made at, so these can change. */
export const CATALOG: readonly Item[] = [
  { slot: 'outfit', id: 'sage-day', name: 'Sage Day', note: 'Starter outfit', price: 0 },
  { slot: 'outfit', id: 'night-lap', name: 'Night Lap', note: 'Navy, glacier blue, grey pants', price: 120 },
  { slot: 'outfit', id: 'rust-belt', name: 'Rust Belt', note: 'Rust, bone, charcoal', price: 260 },
  { slot: 'board', id: 'ridge-day', name: 'Ridge Day', note: 'Starter board', price: 0 },
  { slot: 'board', id: 'contour', name: 'Contour', note: 'Map lines on bone white', price: 180 },
  { slot: 'board', id: 'last-light', name: 'Last Light', note: 'Map lines on navy', price: 360 },
];
export const STARTERS: Readonly<Look> = { outfit: 'sage-day', board: 'ridge-day' };

export const itemOf = (id: unknown) => CATALOG.find((i) => i.id === id);
/** The same look with one item changed. */
export const withItem = (look: Look, item: Item): Look => (item.slot === 'outfit' ? { ...look, outfit: item.id } : { ...look, board: item.id });

export interface Wallet {
  /** ok: done. The rest changed nothing: it was owned already, costs more than there is, or isn't owned. */
  status: 'ok' | 'owned' | 'short' | 'locked';
  coins: number;
  owned: ItemId[];
  /** Always real, owned items: anything else in the save counts as the starter. */
  worn: Look;
}

function walletOf({ rows, total, gear }: Save): Wallet {
  const owned = CATALOG.filter((i) => !i.price || rows.some((r) => r.id === `buy:${i.id}`)).map((i) => i.id);
  let worn: Look = STARTERS;
  for (const row of gear as { slot?: unknown; item?: unknown }[]) {
    const item = itemOf(row.item);
    if (item && item.slot === row.slot && owned.includes(item.id)) worn = withItem(worn, item);
  }
  return { status: 'ok', coins: total, owned, worn };
}

/** Coins, owned items and what is worn. Changes nothing, and makes no save where there is none. */
export const readWallet = (): Promise<Wallet | Trouble> => useSave('look', walletOf);

/** Charges for an item once and puts it on, in one write: never one without the other. */
export async function buy(id: ItemId): Promise<Wallet | Trouble> {
  const item = itemOf(id);
  if (!item) return { status: 'unavailable' };
  // Everybody owns the starters: nothing to write, so nothing to move up.
  if (!item.price) return useSave<Wallet>('look', (save) => ({ ...walletOf(save), status: 'owned' }));
  return useSave<Wallet>('buy', (save) => {
    const now = walletOf(save);
    if (now.owned.includes(id)) return { ...now, status: 'owned' };
    if (now.coins < item.price) return { ...now, status: 'short' };
    save.tx!.objectStore(SAVE.store).add({ id: `buy:${id}`, coins: -item.price });
    save.tx!.objectStore(SAVE.gear).put({ slot: item.slot, item: id });
    return { status: 'ok', coins: now.coins - item.price, owned: [...now.owned, id], worn: withItem(now.worn, item) };
  });
}

/** Puts on something that is owned. */
export async function wear(id: ItemId): Promise<Wallet | Trouble> {
  const item = itemOf(id);
  if (!item) return { status: 'unavailable' };
  return useSave<Wallet>('wear', (save) => {
    const now = walletOf(save);
    if (!now.owned.includes(id)) return { ...now, status: 'locked' };
    // Before the first purchase there is nothing but starters, already on, so this never needs a new save.
    if (now.worn[item.slot] === id) return now;
    save.tx!.objectStore(SAVE.gear).put({ slot: item.slot, item: id });
    return { ...now, worn: withItem(now.worn, item) };
  });
}
