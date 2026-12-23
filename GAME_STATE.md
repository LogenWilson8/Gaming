# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #117 (shop phase 1, coins) merged as b43506786835b05c4c6f5214dfbba911f9f55fd8.
- **Active agent:** Claude, shop phase 2 (gear looks only). Logen approved the phase; Dot reviews before the commit and before the merge.
- **Subsystem:** Rider and physics (looks only: `src/rider/gear.ts`, `mapBoard.ts`, `hunterFabric.ts`, `riderSkin.ts`, `riderModel.ts`), and Build and tests (`scripts/gear-lab.ts`, `scripts/gear-page.ts`, `package.json`, `tests.yml`, pictures in `docs/gear/`).
- **Branch:** `claude/project-thread-ld7ejd` against `claude/project-thread-pqpt3y`.
- **Commit:** One feature commit on live b43506786835b05c4c6f5214dfbba911f9f55fd8.
- **Last change:** Hunter can wear two new outfits (Night Lap, Rust Belt) and ride two new boards (Contour, Last Light), through code only. Nothing in the game shows or saves them yet, and SHOP is still disabled. The starters, riding, camera, sound, score and coins are unchanged.
- **Tests:** Build passed. `gear:lab` 17 of 17, `coins:lab` 137 of 137. Rail, controls, physics, terrain, snowball, impact and alpine labs passed; the two `TOUCH=1` runs are left to CI.
- **Browser emulation:** Release build in Chromium. Starters match live byte for byte in textures and in 12 matched pictures. 6,400 frames match live in play, camera, scene, sound, text and pixels on both trails; 3,200 more in new gear differ only in looks. 60 gear changes leak nothing. Evidence: `docs/gear/`.
- **Real device:** Not tested. Ride sound has not been listened to either.
- **Outstanding:** Review of shop phase 2, then phase 3 (shop screen), with its own approval. Gear repaint time on a phone is unknown. Coin amounts need a few of Logen's real scores, and coins need an iPhone check. Coins live only in this browser's storage, which the browser or the player can clear. S1 stages 2 and 3, P1b, the pipe end and the halfpipe taper are parked. Ride sound, S1 stage 1, P1a, A1, C1, V1, H1, main menu, PR #108, trench and Medium frame rate, PR #103 ramp timing, glade cameras and cross gesture still need an iPhone check.
