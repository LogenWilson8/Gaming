# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #120 (share picture and app icons) merged as 19e77389d18d3f1252aad872fe59886b6ada2a9b.
- **Active agent:** Claude, Coming soon and Updates on the menu. Logen approved the phase; Dot reviews before the commit and before the merge.
- **Subsystem:** Interface (`index.html`, `src/ui/updates.ts`, `src/ui/style.css`), Game loop (menu wiring in `src/main.ts`), and Build and tests (`vite.config.ts`, pictures in `docs/menu-updates/`).
- **Branch:** `claude/project-thread-ld7ejd` against `claude/project-thread-pqpt3y`.
- **Commit:** One commit on live 19e77389d18d3f1252aad872fe59886b6ada2a9b.
- **Last change:** The main menu shows Racing and New trails as disabled Coming soon entries, and a new Updates tab shows the version, the exact build and what shipped lately. Riding, scoring, coins, shop and saves are unchanged.
- **Tests:** Build, `controls:lab`, `coins:lab` and `gear:lab` passed. The other labs were not rerun here; CI runs them all.
- **Browser emulation:** Release build in Chromium against live: 39 of 39 at each of 844×390, 568×320, 1280×720 and 1024×768, across both trails, plus 8 of 8 for trail switching, a friend link and a notch. Evidence: `docs/menu-updates/`.
- **Real device:** Not tested. Ride sound has not been listened to either.
- **Outstanding:** Review of the menu change. After it is live, a separate phase links the results screen to Dot's feedback site. No racing, new trails or scoring audit yet. A real link preview and home screen icon still need a look. The shop needs an iPhone and Safari check, and its repaint time on a phone is unknown. Prices and coin amounts need a few of Logen's real scores. After a purchase, older releases can't pay coins. Coins and gear live only in this browser's storage, which the browser or the player can clear. S1 stages 2 and 3, P1b, the pipe end and the halfpipe taper are parked. Ride sound, S1 stage 1, P1a, A1, C1, V1, H1, main menu, PR #108, trench and Medium frame rate, PR #103 ramp timing, glade cameras and cross gesture still need an iPhone check.
