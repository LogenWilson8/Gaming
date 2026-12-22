# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. Two trails (Mountain Run, Alpine Park), Hunter V3 rider, floating stick with JUMP, GRAB and DRIFT.
- **Active agent:** Claude, on landing animation pass 1. Astra has no open pull request.
- **Subsystem:** Rider and physics, Game loop (`src/main.ts`), Build and tests (`docs/landing-pass1` images)
- **Branch:** `claude/landing-animation-1`, local only, nothing pushed.
- **Commit:** built on `b2bd8f4` (PR 86, live). The change is uncommitted for now.
- **Last change:** Landing style, visual only: perfect landings get a low crouch and a hand near the snow, big-air landings squash the board into a snow cloud behind the rider, sketchy landings throw skid spray. A windmill and a rare cross gesture come on some landings. Grading and physics are unchanged.
- **Tests:** Build passes. Rail, physics, terrain, alpine and controls labs pass on this change (2026-12-22).
- **Browser emulation:** Headless Chromium at 932x430, 2x, live build vs this branch: big-air and perfect landings captured at matched moments. Windmill and cross still need a stills check. Not a real device.
- **Real device:** Not tested. No iPhone test of the landing animations yet.
- **Outstanding:** Logen's OK to push and open a PR (merging it deploys the live site). Then an iPhone check of the landings, the windmill and the cross. Also still open: Logen's iPhone test of rail, box and snow bails, and Alpine Park.
