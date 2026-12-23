# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #116 (ride sound) merged as 1176fde4b697b1253707f4c07defb8413c52db19.
- **Active agent:** Claude, shop phase 1 (coins only). Logen approved the phase; Dot reviews before the commit and before the merge.
- **Subsystem:** Scoring (`src/game/coins.ts`), Game loop (`src/main.ts`), Interface (`index.html`, `src/ui/style.css`), and Build and tests (`scripts/coins-lab.ts`, `scripts/coins-page.ts`, `package.json`, `tests.yml`, pictures in `docs/coins/`).
- **Branch:** `claude/project-thread-ld7ejd` against `claude/project-thread-pqpt3y`.
- **Commit:** One feature commit on live 1176fde4b697b1253707f4c07defb8413c52db19.
- **Last change:** Finished runs that somebody rode pay 20 to 100 coins, plus 50 once per trail. The results sheet has a Coins row, and both its buttons now fit on one line on small phones. Coins are saved in the browser, once per run, also with several tabs, and every save failure ends in a clear message. SHOP is still disabled. Play, camera, sound and picture are unchanged.
- **Tests:** Build passed. `coins:lab` 137 of 137. The other labs load none of the changed files and run in CI.
- **Browser emulation:** Release build in Chromium. 60 of 60 whole-game coin checks with real browser storage: early exits, reloads, 4 tabs at once, held, cleared, full, damaged and newer saves, rollback. 6,400 frames match live in play, camera, scene, sound, text and pixels on both trails, touch and keys. Evidence: `docs/coins/`.
- **Real device:** Not tested. Ride sound has not been listened to either.
- **Outstanding:** Review of shop phase 1, then phase 2 (gear hooks) and 3 (shop screen), each with its own approval. Coin amounts need a few of Logen's real scores. Coins live only in this browser's storage, which the browser or the player can clear. S1 stages 2 and 3, P1b, the pipe end and the halfpipe taper are parked. Ride sound, S1 stage 1, P1a, A1, C1, V1, H1, main menu, PR #108, trench and Medium frame rate, PR #103 ramp timing, glade cameras and cross gesture still need an iPhone check.
