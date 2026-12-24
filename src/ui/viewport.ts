/** Opened from the Home Screen or installed: there is no browser bar to hide, so never ask for full screen. */
export function installed(): boolean {
  return (navigator as { standalone?: boolean }).standalone === true
    || matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
}

/** Page height still short, or the page resting above its own top: what iOS reports while it is in the state below. */
const adrift = () => document.documentElement.clientHeight < innerHeight - 1
  || scrollY < 0 || (window.visualViewport?.pageTop ?? 0) < 0;

/**
 * An installed iPhone app that turns from portrait to landscape, or comes back
 * from the background, can keep the portrait status bar's height as an empty
 * strip above the page (WebKit bug 322083). Taps then land that much too high.
 * Rewriting the viewport tag makes iOS lay the page out again. Only runs on an
 * installed iPhone app that reports that state, and gives up after three tries.
 */
export function healViewport(healed: () => void) {
  if ((navigator as { standalone?: boolean }).standalone !== true) return;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!meta) return;
  const content = meta.content;
  let tries = 0;
  let timers: number[] = [];
  const look = () => {
    if (tries >= 3 || document.hidden || !adrift()) return;
    tries++;
    meta.content = content.replace('viewport-fit=cover', 'viewport-fit=auto');
    setTimeout(() => {
      meta.content = content;
      healed();
    }, 50);
  };
  // The bad state settles about a second after the turn, so look more than once.
  const watch = () => {
    tries = 0;
    timers.forEach(clearTimeout);
    timers = [350, 1100, 2000, 3500].map((ms) => window.setTimeout(look, ms));
  };
  addEventListener('orientationchange', watch);
  addEventListener('pageshow', watch);
  document.addEventListener('visibilitychange', watch);
  watch();
}
