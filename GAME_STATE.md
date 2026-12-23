# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #108 (R1 rail and box flip catches) merged as ca939369f903a1b20f2558e9ddf2c88c727dc6df.
- **Active agent:** Claude, M1 main menu rework. Logen approved the task; Dot reviews before the commit and before the merge.
- **Subsystem:** Interface, Game loop, and Build and tests.
- **Branch:** `claude/project-thread-k7qm25` against `claude/project-thread-pqpt3y`.
- **Commit:** One feature commit on live ca939369f903a1b20f2558e9ddf2c88c727dc6df.
- **Last change:** The main menu is a snowboard magazine cover: huge navy SEND IT lettering, the five original pencil backflip drawings jumping it and landing on one citrus RIDE strip, trail names and tools as plain text. Loading and menu panels match. Ride look, controls, physics, snow, camera, rider and renderer are unchanged.
- **Tests:** Build and all nine lab runs passed (1,544 checks). 18 ride and pause captures against live: no difference beyond run-to-run trick tag animation.
- **Browser emulation:** Chromium at 667×375, 844×390, 932×430 touch and 1280×720 keys: 223 of 223 menu and flow checks. Evidence: `docs/main-menu/`.
- **Real device:** Not tested. Check the menu, notch spacing and the slide into the ride on iPhone Safari.
- **Outstanding:** PR review and release. PR #108 flip catches need an iPhone check. Shop waits for coins. Trench and Medium frame rate on iPhone, PR #103 ramp timing, camera branches, glade colliders and cross gesture still need hardware checks.
