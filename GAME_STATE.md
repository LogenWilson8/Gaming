# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. Two trails (Mountain Run, Alpine Park), Hunter V3 rider, floating stick with JUMP, GRAB and DRIFT.
- **Active agent:** Codex, flip-to-rail catches.
- **Subsystem:** Rider and physics (`src/rider/rider.ts`), Build and tests (`scripts/rail-lab.ts`, `docs/flip-rail`).
- **Branch:** `claude/flip-rail-catch` for review against `claude/project-thread-pqpt3y`.
- **Commit:** This change builds on live `5076805` (PR #87, landing animations).
- **Last change:** Rails accept near-complete flips when the remaining rotation can settle. Box limits, magnet, wipeouts and landing poses are unchanged.
- **Tests:** Build passed. Rail 160, physics 24, controls 88 and terrain 61 passed. Full stick flips now grind at ±3.39 rad/s on flat rails and ±3.34 on 12° rails.
- **Browser emulation:** Headless Chromium, 932×430 at 2×. Same test rail and frame 14, +360° at 3.01 rad/s, bail before and grind after in `docs/flip-rail`.
- **Real device:** Not tested.
- **Outstanding:** Logen review before merge. Check flip catches, landing poses, metal and snow bails and Alpine Park on iPhone. Cross pose remains off pending approval.
