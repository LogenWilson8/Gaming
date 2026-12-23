# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #118 (shop phase 2, gear looks) merged as 2adf03b0a76b619684e8f20f834512de44f93aa7.
- **Active agent:** Claude, shop phase 3 (the coin shop). Logen approved the phase; Dot reviews before the commit and before the merge.
- **Subsystem:** Scoring (`src/game/coins.ts`, `shop.ts`), Interface (`src/ui/shop.ts`, `shopView.ts`, `style.css`, `index.html`), Game loop (`src/main.ts`), and Build and tests (`scripts/coins-lab.ts`, `coins-page.ts`, pictures in `docs/shop/`).
- **Branch:** `claude/project-thread-ld7ejd` against `claude/project-thread-pqpt3y`.
- **Commit:** One feature commit on live 2adf03b0a76b619684e8f20f834512de44f93aa7.
- **Last change:** SHOP opens from the main menu: try on two outfits and two boards on Hunter, buy them with earned coins, and wear them on both trails. The save moves to version 2 at the first purchase and keeps every coin. Riding, camera, sound, score and coin pay are unchanged.
- **Tests:** Build passed. `coins:lab` 261 of 261, `gear:lab` 17 of 17. Rail, controls, physics, terrain, snowball, impact and alpine labs passed; the two `TOUCH=1` runs are left to CI.
- **Browser emulation:** Release build in Chromium. 78 shop checks passed (touch, keys, gamepad, tabs, save errors). 6,400 frames match live on both trails. A first purchase that fails or is killed half way leaves the save at version 1, and the live release still pays into it. Going back and forward again after a purchase keeps coins and gear. A really full disk charges nothing it can't save. Evidence: `docs/shop/`.
- **Real device:** Not tested. Ride sound has not been listened to either.
- **Outstanding:** Review of shop phase 3. The shop needs an iPhone and Safari check, and its repaint time on a phone is unknown. Prices and coin amounts need a few of Logen's real scores. After a purchase, older releases can't pay coins. Coins and gear live only in this browser's storage, which the browser or the player can clear. S1 stages 2 and 3, P1b, the pipe end and the halfpipe taper are parked. Ride sound, S1 stage 1, P1a, A1, C1, V1, H1, main menu, PR #108, trench and Medium frame rate, PR #103 ramp timing, glade cameras and cross gesture still need an iPhone check.
