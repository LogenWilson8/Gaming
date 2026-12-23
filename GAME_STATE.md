# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #111 (V1 braking powder cloud) merged as 6a54f66dd7a3d53cc8f4dea3f2f7cf7bef7fcbaf.
- **Active agent:** Claude, C1 rail and box cameras. Logen approved the task; Dot reviews before the commit and before the merge.
- **Subsystem:** Camera, Rider and physics (a read-only `grindRail` getter and the `SLIDE` camera numbers in `src/config/tuning.ts`), and Build and tests (`scripts/rail-lab.ts` and evidence in `docs/rail-camera/`).
- **Branch:** `claude/project-thread-qyy3p7` against `claude/project-thread-pqpt3y`.
- **Commit:** One feature commit on live 6a54f66dd7a3d53cc8f4dea3f2f7cf7bef7fcbaf.
- **Last change:** Cinematic camera only. On a rail the shot sweeps a little to one side so the rail and its exit show past the rider. On a box it sits back and higher over the deck and the line ahead. It starts at a real catch, glides in and out, and lets go when the player drags the view. Steady is unchanged.
- **Tests:** Build and all nine lab runs passed (1,657 checks, 100 new). 126 rail and box rides and 164 other rides on both trails match live gameplay on every frame, and the Steady camera is exact.
- **Browser emulation:** Chromium at 844×390 touch and 1280×720 keys: 48 of 48 each. Draw calls on rails and boxes are level with live. No graphics card was used, so frame time is not measured. Evidence: `docs/rail-camera/`.
- **Real device:** Not tested. Check the rail sweep, the box shot and the way back after the exit on iPhone.
- **Outstanding:** Review and release of C1. V1 powder cloud, H1 riding interface, main menu and PR #108 flip catches need an iPhone check. Shop waits for coins. Trench and Medium frame rate on iPhone, PR #103 ramp timing, camera branches, glade colliders and cross gesture still need hardware checks.
