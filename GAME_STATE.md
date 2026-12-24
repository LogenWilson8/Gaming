# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #126 (dormant XP foundation) merged as 255bc057414980c235257a25c5021d32f82e713a.
- **Active agent:** Claude, visible XP and rider levels. Logen's brief; Dot reviews before the commit and before the merge.
- **Subsystem:** Scoring (`src/game/xp.ts`), Interface (results sheet, main menu, Stats panel, one Updates line), Game loop (`src/main.ts`), and Build and tests (`xp:lab`, evidence in `docs/xp-levels/`).
- **Branch:** `claude/project-thread-vou4qz` against `claude/project-thread-pqpt3y`.
- **Commit:** One commit on live 255bc057414980c235257a25c5021d32f82e713a.
- **Last change:** Finished runs now earn XP, saved apart from coins. Its own riding counter needs riding spread down the trail, so tap bursts earn nothing. The results sheet shows the XP, why, the level and a level-up; the main menu shows the level. Riding, scores, coins and gear are unchanged.
- **Tests:** Build passed. `xp:lab` 190 (also with `TOUCH=1`), `coins:lab` 356 and `gear:lab` 17 passed. All other labs passed, `impact:lab` and `alpine:lab` also with `TOUCH=1`. XP rules were frozen, then checked on 2,448 new scripted rides; the first frozen version missed one limit and was changed before that set.
- **Browser emulation:** Release builds in Chromium on both trails. Run endings, failed saves, reloads, two tabs, old builds and the same rides on live and new, at 844×390, 568×320 and 1280×800, partly by touch. Evidence: `docs/xp-levels/`.
- **Real device:** Not tested. Ride sound has not been listened to either.
- **Outstanding:** Review of XP and levels. Its numbers come from scripted riders: check them on some of Logen's real runs. A changed number then needs a new XP save version. Milestones and rewards are Logen's decision. No steeze bonus, by Logen's choice. The close tricks need an iPhone check of their frame rate and pop-up. The feedback link needs a tap from a real iPhone home screen. No racing or new trails yet. A real link preview and home screen icon still need a look. The shop needs an iPhone and Safari check, and its repaint time on a phone is unknown. Prices and coin amounts need a few of Logen's real scores. After a purchase, older releases can't pay coins. Coins and gear live only in this browser's storage, which the browser or the player can clear. S1 stages 2 and 3, P1b, the pipe end and the halfpipe taper are parked. Ride sound, S1 stage 1, P1a, A1, C1, V1, H1, main menu, PR #108, trench and Medium frame rate, PR #103 ramp timing, glade cameras and cross gesture still need an iPhone check.
