# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #119 (shop phase 3, the coin shop) merged as 3807cc804d4a95d8e3ac0e0ba3213300291615cd.
- **Active agent:** Claude, share picture and app icons. Logen approved the phase; Dot reviews before the commit and before the merge.
- **Subsystem:** Interface (`index.html` head, `public/share-v1.jpg`, icons, `manifest.webmanifest`), and Build and tests (pictures in `docs/app-art/`).
- **Branch:** `claude/project-thread-ld7ejd` against `claude/project-thread-pqpt3y`.
- **Commit:** One commit on live 3807cc804d4a95d8e3ac0e0ba3213300291615cd.
- **Last change:** Links to the game show a magazine-style picture with the menu's drawn rider, and the app icons are the menu's S over the torn slab instead of the old orange art. The game itself is unchanged: the built script and stylesheet are byte for byte the live ones.
- **Tests:** Build passed. No code changed, so the labs were not rerun here; CI runs them all.
- **Browser emulation:** Release build in Chromium against live on one address: 32 of 32. Main menu identical at 844×390 and 1280×720, saves and installed app identity unchanged. Evidence: `docs/app-art/`.
- **Real device:** Not tested. Ride sound has not been listened to either.
- **Outstanding:** Review of the share picture and icons, then a look at a real link preview and home screen once live. The shop needs an iPhone and Safari check, and its repaint time on a phone is unknown. Prices and coin amounts need a few of Logen's real scores. After a purchase, older releases can't pay coins. Coins and gear live only in this browser's storage, which the browser or the player can clear. S1 stages 2 and 3, P1b, the pipe end and the halfpipe taper are parked. Ride sound, S1 stage 1, P1a, A1, C1, V1, H1, main menu, PR #108, trench and Medium frame rate, PR #103 ramp timing, glade cameras and cross gesture still need an iPhone check.
