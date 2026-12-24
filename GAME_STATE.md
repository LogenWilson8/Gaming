# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #125 (sketchy landing rule) merged as 1c7f4c11114f8ae377ce7810b81ce4a59c6c384d.
- **Active agent:** Claude, dormant XP foundation. Logen's brief; Dot approved this slice and reviews before the commit and before the merge.
- **Subsystem:** Scoring (`src/game/xp.ts`, not used by the game yet), Interface (one line in `src/ui/updates.ts`), and Build and tests (`xp:lab`, evidence in `docs/xp-foundation/`).
- **Branch:** `claude/project-thread-vou4qz` against `claude/project-thread-pqpt3y`.
- **Commit:** One commit on live 1c7f4c11114f8ae377ce7810b81ce4a59c6c384d.
- **Last change:** Rules for XP and levels, and their own save on the device. Nothing in the game imports them, so no run earns XP and no save is made. The Updates tab lists the sketchy landing rule. Riding, scores, coins, gear and the rest of the screens are unchanged.
- **Tests:** Build passed. `xp:lab` 172 (also with `TOUCH=1`) and `coins:lab` 356 passed. The other labs were not run here; CI runs them. XP was tuned on scripted rides, then checked on 1,392 new ones with the rules frozen.
- **Browser emulation:** Release builds in Chromium. The game's bundle differs from live only by the Updates line. Old, live and new builds beside a full XP save, on both trails: 7 of 7 each. Updates tab compared at 844×390 and 568×320. Evidence: `docs/xp-foundation/`.
- **Real device:** Not tested. Ride sound has not been listened to either.
- **Outstanding:** Review of the XP foundation. XP starts counting only in a later slice (results row and level), which needs its own approval; tune the numbers on some of Logen's real runs before that. No steeze bonus, by Logen's choice. The close tricks need an iPhone check of their frame rate and pop-up. The feedback link needs a tap from a real iPhone home screen. No racing or new trails yet. A real link preview and home screen icon still need a look. The shop needs an iPhone and Safari check, and its repaint time on a phone is unknown. Prices and coin amounts need a few of Logen's real scores. After a purchase, older releases can't pay coins. Coins and gear live only in this browser's storage, which the browser or the player can clear. S1 stages 2 and 3, P1b, the pipe end and the halfpipe taper are parked. Ride sound, S1 stage 1, P1a, A1, C1, V1, H1, main menu, PR #108, trench and Medium frame rate, PR #103 ramp timing, glade cameras and cross gesture still need an iPhone check.
