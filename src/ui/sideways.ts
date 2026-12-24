import { installed } from './viewport';

/** Not every browser has these, and TypeScript doesn't list `lock`. */
type Turnable = { lock?: (to: 'landscape') => Promise<void>; unlock?: () => void } | undefined;
const turnable = () => screen.orientation as unknown as Turnable;

let riding = false;
let ask = 0;

function letGo() {
  try {
    turnable()?.unlock?.();
  } catch {
    /* the page is hidden, or this browser can't: it had no lock to hold either */
  }
}

/**
 * Riding is played sideways. Android can turn and hold the screen once the game fills it; iPhone can't, so nothing may
 * wait for this. Browsers answer late or not at all, and the player can be back in the menu by then.
 */
export async function holdSideways() {
  riding = true;
  const mine = ++ask;
  try {
    if (!installed() && !document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    }
    if (mine !== ask) return;
    await turnable()?.lock?.('landscape');
    if (!riding) letGo();
  } catch {
    /* not supported on this device, or not allowed: fine */
  }
}

/** Back in the menus, which work both ways up. */
export function turnFreely() {
  if (!riding) return;
  riding = false;
  ask++;
  letGo();
}
