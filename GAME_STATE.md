# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. Two trails (Mountain Run, Alpine Park), Hunter V3 rider, floating stick with JUMP, GRAB and DRIFT.
- **Active agent:** Claude, on landing animation pass 1 (PR 87). Astra has no open pull request.
- **Subsystem:** Rider and physics, Graphics (`src/fx/landingSnow.ts`), Game loop (`src/main.ts`), Build and tests (physics and rail labs, `docs/landing-pass1` images)
- **Branch:** `claude/landing-animation-1`, open as PR 87 into the live branch. Not merged.
- **Commit:** landing-order fix on top of `309e1d5`; built on `b2bd8f4` (PR 86, live).
- **Last change:** Landing effects now read the current touchdown, not the previous one, and the landing style ends in the air, on rails and boxes, in pipes and in bails. Big landings no longer push the board under the snow. Windmill on about 20% of sketchy landings. The cross gesture is off until Logen approves its pose. Grades and physics are unchanged.
- **Tests:** Build passes. Physics, rail, controls, terrain and alpine labs pass (2026-12-22). New: landing style checks in the physics lab and rail lab 19.
- **Browser emulation:** Headless Chromium at 932x430, 2x, stepped to matched frames: big air, the landing after a big one, sketchy spray and windmill, in `docs/landing-pass1`. Not a real device.
- **Real device:** Not tested. No iPhone test of the landing animations yet.
- **Outstanding:** Logen's review of PR 87 (merging it deploys the live site) and a decision on the cross pose. Then an iPhone check of the landings. Also still open: Logen's iPhone test of rail, box and snow bails, and Alpine Park.
