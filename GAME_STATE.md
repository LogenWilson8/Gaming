# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #121 (Coming soon and Updates on the menu) merged as 149e289fb81a302699bd2352d31ba2824b4f6272.
- **Active agent:** Claude, feedback link on the results sheet. Logen approved the phase; Dot reviews before the commit and before the merge.
- **Subsystem:** Interface (`index.html`, `src/ui/style.css`, `src/ui/updates.ts`), Game loop (results wiring in `src/main.ts`), and Build and tests (pictures in `docs/feedback-link/`).
- **Branch:** `claude/project-thread-ld7ejd` against `claude/project-thread-pqpt3y`.
- **Commit:** One commit on live 149e289fb81a302699bd2352d31ba2824b4f6272.
- **Last change:** The results sheet has an optional Give feedback link to an anonymous form in a new tab, carrying only the trail and the build. The Updates list gained the share picture, late flips onto rails and the menu update. Riding, scoring, coins and saves are unchanged.
- **Tests:** Build, `coins:lab` and `controls:lab` passed. The other labs were not rerun here; CI runs them all.
- **Browser emulation:** Release build in Chromium against live: 15 of 15 at each of 844×390, 568×320, 1280×720 and 1024×768, across both trails, with a finished run and the real form each time. Evidence: `docs/feedback-link/`.
- **Real device:** Not tested. Ride sound has not been listened to either.
- **Outstanding:** Review of the feedback link, then a tap on it from a real iPhone home screen. No racing, new trails or scoring audit yet. A real link preview and home screen icon still need a look. The shop needs an iPhone and Safari check, and its repaint time on a phone is unknown. Prices and coin amounts need a few of Logen's real scores. After a purchase, older releases can't pay coins. Coins and gear live only in this browser's storage, which the browser or the player can clear. S1 stages 2 and 3, P1b, the pipe end and the halfpipe taper are parked. Ride sound, S1 stage 1, P1a, A1, C1, V1, H1, main menu, PR #108, trench and Medium frame rate, PR #103 ramp timing, glade cameras and cross gesture still need an iPhone check.
