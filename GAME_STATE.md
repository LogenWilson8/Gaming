# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #109 (M1 main menu) merged as 4e418b233aac75de1a525d53e7dcb0767d5561a9.
- **Active agent:** Claude, H1 riding interface. Logen approved the task; Dot reviews before the commit and before the merge.
- **Subsystem:** Interface, and Build and tests (evidence files in `docs/riding-ui/` only).
- **Branch:** `claude/project-thread-s6tc3x` against `claude/project-thread-pqpt3y`.
- **Commit:** One feature commit on live 4e418b233aac75de1a525d53e7dcb0767d5561a9.
- **Last change:** The ride and all panels share the main menu's magazine look: cut-out navy lettering with a snow edge for score and speed, torn strips for tricks, pencilled touch buttons with a citrus JUMP load, and a torn paper pause sheet. Presentation only: no TypeScript changed, and control positions and sizes are the same.
- **Tests:** Build and all nine lab runs passed (1,544 checks). Eight scripted rides on both trails match live on every frame.
- **Browser emulation:** Chromium at 667×375, 844×390, 932×430 touch and 1280×720 keys: 262 of 262 checks. Evidence: `docs/riding-ui/`.
- **Real device:** Not tested. Check HUD legibility, the pause sheet, notch spacing and frame rate on iPhone Safari.
- **Outstanding:** PR review and release. Main menu and PR #108 flip catches need an iPhone check. Shop waits for coins. Trench and Medium frame rate on iPhone, PR #103 ramp timing, camera branches, glade colliders and cross gesture still need hardware checks.
