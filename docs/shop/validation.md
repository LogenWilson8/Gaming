# Coin shop: evidence

- Base and rollback: live 2adf03b0a76b619684e8f20f834512de44f93aa7 (`index-MU5QkC19.js`). This change: `index-C36OI59s.js`, sha256 `77c0e575e881697c40dc781b4e547f31f829d6e5bc4c96a4c638632cc293f2d5`.
- The shop, the save and the menu button changed. No physics, control, camera, scoring, coin formula, sound, trail, model or gear color file changed. There is no new package, asset or request.
- **Correction after review.** The first purchase used to move the save to version 2 first and charge in a second transaction. A failure in between left a version 2 save with no purchase, which the live release can't pay into. Now the new version, the charge and the gear are one browser transaction, and one 10 s limit covers waiting, opening and saving. The new tests fail 16 times on the first version of this patch.
- The correction changed only `src/game/coins.ts`, `src/game/shop.ts` and their test. The save and shop checks below ran again on the final build. The riding, picture, screen size and cost results are from the build before it (`index-CpSqJ5CO.js`), which has the same screen, riding and drawing code.

## The save

| What | Result |
| --- | --- |
| `npm run coins:lab` (real Chrome) | 261 of 261. It also caught 20 of 20 deliberately broken copies |
| Version 1 save with runs and first finish bonuses, then a purchase | every old row is the same, one purchase row is added, and the balance is exact |
| First purchase fails: any call throws, the browser drops it after any of its three writes, or it takes too long | not bought, still version 1, every row the same. For three of these (throws, dropped, too long) a whole run on the real live release then paid (+31, 365 total), and the purchase worked afterwards |
| Browser killed (SIGKILL) 10 times around a first purchase | once with all written but not kept: nothing changed, version 1. Nine times just after: the whole purchase is there |
| First purchase can't be stopped in time | says not confirmed after 13 s at most, then reads the save and shows how it ended. Trying again charges nothing |
| Two tabs each make a first purchase | both bought, each charged once |
| Looking, trying on, earning, "buying" a free starter or having too few coins | the save stays at version 1. A new player who only looks gets no save |
| Four fast taps on Yes, or two tabs buying at once with money for one | one charge, never below zero |
| Newer, damaged, blocked, refused or missing save | nothing written, the shop says why, buying is off, Hunter wears the starters |
| A write that ends unclear | says the purchase isn't confirmed. It is never called failed and then charged |
| Disk really full (small tmpfs), browser killed, then opened again | no room: refused, all 334 coins and rows the same, still version 1, and the purchase works once there is room. Last bytes fit: bought, and still there afterwards |

## Going back and forward

| Step | Result |
| --- | --- |
| Never bought, back to the live release | it reads the save and keeps paying (+41, 141 total) |
| Bought, back to the live release | it says "Not added. Save is from a newer game" and leaves the save as it is. Coins from runs on that release are not paid |
| Forward again | the outfit is owned and worn, with the same coins |

## Riding is unchanged

| What | Result |
| --- | --- |
| 6,400 frames against live (phone and desktop, both trails) | 0 differences in play, camera, scene, powder, sound, text, shared random numbers and 196 drawn pictures |
| 3,200 phone frames after a visit to the shop, against live | 0 differences in play, camera, sound and text. Hunter's idle stance, breath and the clouds start a little differently (up to 4 cm in the arms), as after a longer wait at the menu |
| Two whole runs in bought gear, reloaded from the save | same time, score and final position as live: 36.267 s and 3,330 (phone, Mountain Run), 47.717 s and 3,300 (desktop, Alpine Park) |
| 300 riding frames, and a purchase that finishes during a ride | no repaint. The gear goes on at the next menu |

## Screen

- 78 of 78 checks: touch, keys (Tab, arrows, Escape, focus back on Shop), gamepad, a held jump that must not start a ride, reduced motion, stand-in rider, two tabs, and closing without buying.
- 667×375, 844×390 and 932×430 with notch insets, 1280×720 and 568×320: every button is at least 44 px. The list scrolls when it doesn't fit.
- 61 taps in a second cause 1 repaint. With a tap every 0.1 s, 20 taps cause 6.

## Cost

| Median (worst) | This computer | Slowed 4 times |
| --- | --- | --- |
| Open | 26 (36) ms | 126 (165) ms |
| Try on an outfit | 40 (80) ms | 199 (235) ms |
| Try on a board | 13 (46) ms | 66 (169) ms |
| Close, both back | 34 (46) ms | 221 (246) ms |
| Game code per frame, shop | 1.1 ms | 14.5 ms |
| Game code per frame, riding | 1.8 ms | 15.1 ms |
| Closed menu | 0 ms, 0 draws | 0 ms |

- Graphics memory: one visit adds no texture, buffer or program. Nine visits add one of each, for Hunter's first breath puff, which any slow ride also makes. Memory goes from 76.2 to 77.1 MB. A shop frame is 89 draws.
- Alpine Park ride, taking turns, game code only (1,200 frames each): 1.40 ms median and 2.60 ms at 99% on live, on this change and in new gear.
- With drawing on the software renderer (60 frames each): medians 368, 386 and 402 ms, 95% 698, 719 and 700 ms, 99% 907, 917 and 761 ms. That spread is within its noise, and it is far too slow to stand for a phone.
- The script grows by 14.1 kB, 5.1 kB compressed.

## Pictures

- `before.jpg`: the main menu on live (top) and now (bottom). Only the Shop button differs. Live has no shop screen to compare with.
- `phone.jpg` (844×390, Mountain Run), `small-phone.jpg` (667×375, Alpine Park) and `desktop.jpg` (1280×720, Alpine Park).

## Limits

- Browser emulation only. Not tested on a real iPhone, in Safari or on a real graphics chip. Notches were emulated, and "slowed 4 times" is a browser setting, not a phone.
- Coins and gear live in this browser's storage. The browser or the player can clear them, and nothing is synced.
- A gamepad can't buy, as in the other panels.
- A web page can't ask for a guaranteed disk write on the first purchase, only on later ones. Chrome did flush the save's files during it here. In a browser that doesn't, a power cut in the next moments could undo the purchase, but only all of it: the coins would be back.
- Prices are provisional.
- The starter board's small wordmark still reads backwards, as on live.
