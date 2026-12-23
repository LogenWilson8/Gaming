# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #112 (C1 rail and box cameras) merged as 90803600dd261913798091e70910294f4c75089c, deploy #145.
- **Active agent:** Claude, A1 lively rider animation. Logen approved the task; Dot reviews before the commit and before the merge.
- **Subsystem:** Rider and physics (`src/rider/bodyMotion.ts`, `riderModel.ts`, `riderSkin.ts`, pose code in `rider.ts`), and Build and tests (`scripts/physics-lab.ts` and evidence in `docs/body-motion/`).
- **Branch:** `claude/project-thread-22hk55` against `claude/project-thread-pqpt3y`.
- **Commit:** One feature commit on live 90803600dd261913798091e70910294f4c75089c.
- **Last change:** Hunter's body has weight. Hips sink and rebound, the legs work one at a time, chest, arms, wrists and head follow a beat later, free elbows never lock, and switch mirrors regular. Drawing only: rider, board, boots, tricks, score and camera follow live exactly. Cross gesture stays off.
- **Tests:** Build and all nine lab runs passed (1,668 checks, 11 new). 111 animation rides, 126 rail and box rides and 82 wider rides match live gameplay on every frame, camera included.
- **Browser emulation:** Chromium at 844×390 touch and 1280×720 keys on both trails: 32 of 32. Draw calls and triangles are level with live, and the rider script takes about 0.01 to 0.02 ms more a frame. No graphics card was used, so frame time is not measured. Evidence: `docs/body-motion/`.
- **Real device:** Not tested. Check on iPhone that riding, landings and switch look lively at normal chase distance, and that the frame rate holds.
- **Outstanding:** Review and release of A1. C1 cameras, V1 powder cloud, H1 riding interface, main menu and PR #108 flip catches need an iPhone check. Shop waits for coins. Trench and Medium frame rate on iPhone, PR #103 ramp timing, camera branches, glade colliders and cross gesture still need hardware checks.
