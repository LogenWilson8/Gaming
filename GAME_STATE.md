# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #113 (A1 lively rider animation) merged as a28db253f8cc67ffdca2d253f8d5c8e9a1e8e362, deploy #146.
- **Active agent:** Claude, P1a clean pipe re-entry. Logen approved the task; Dot reviews before the commit and before the merge.
- **Subsystem:** Rider and physics (`pipeAirStep` in `src/rider/rider.ts`, `src/config/tuning.ts`), and Build and tests (`scripts/terrain-lab.ts`, evidence in `docs/pipe-reentry/`).
- **Branch:** `claude/project-thread-x528h0` against `claude/project-thread-pqpt3y`.
- **Commit:** One feature commit on live a28db253f8cc67ffdca2d253f8d5c8e9a1e8e362.
- **Last change:** Dropping back into a pipe over the coping cleanly keeps up to 0.75 m/s more speed. It fades out as you tuck or brake. Launch height, friction, pump, jump and steering are as before.
- **Tests:** Build and all nine lab runs passed (1,671 checks, 3 new). 145 matched rides: every safety gate passed; two late Alpine taper exits now roll out instead of flying off, accepted by Logen.
- **Browser emulation:** Chromium at 844×390 touch and 1280×720 keys on both trails: 32 of 32, plus 20 pipe rides with the same states as live. No graphics card was used, so frame time is not measured. Evidence: `docs/pipe-reentry/`.
- **Real device:** Not tested. Check on iPhone that dropping back into the quarterpipes with no input keeps its flow.
- **Outstanding:** Review and release of P1a. P1b (speed on turns below the lip) needs a design after P1a. A1 animation, C1 cameras, V1 powder cloud, H1 riding interface, main menu and PR #108 flip catches need an iPhone check. Shop waits for coins. Trench and Medium frame rate on iPhone, PR #103 ramp timing, camera branches, glade colliders and cross gesture still need hardware checks.
