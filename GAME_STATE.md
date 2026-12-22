# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. Two trails (Mountain Run, Alpine Park), Hunter V3 rider, floating stick with JUMP, GRAB and DRIFT.
- **Active agent:** Claude, Phase 9 (mobile-safe alpine graphics).
- **Subsystem:** Graphics, with color and light values in Mountain Run, Alpine Park and Game loop (`src/main.ts`), plus pictures (Build and tests).
- **Branch:** claude/project-thread-s62bvw for review against claude/project-thread-pqpt3y.
- **Commit:** Based on live b6d9ab4 (PR #97, docs only; the game on it is Phase 8, PR #96).
- **Last change:** Looks only, 14 value lines: warmer and stronger sun, bluer and dimmer sky fill, slightly thinner and bluer haze, subtle grain in the existing snow texture, deeper teal jump lips and pipe edges, bluer packed features and box sides. No geometry, collider, physics, control, camera, rider or menu change. Pictures: `docs/alpine-light/`.
- **Tests:** All labs pass: controls 88, terrain 61, rail 294, physics 49, snowball 452, Alpine 96 and 96 touch, impact 168 and 168 touch. 164 replays (34,040 frames) match live exactly in position, heading, speed, state and camera. Shader code, textures, materials, draw calls and triangles match live, apart from number values. Build and protocol pass.
- **Browser emulation:** 62 of 62 checks at 1280x720 and 62 of 62 at 844x390 with touch events, Cinematic and Steady, Medium.
- **Real device:** Not tested on a phone. No real GPU was available, so there is no FPS figure.
- **Outstanding:** Dot reviews the Phase 9 diff. Phone-check glare and the white speed text on the brighter snow (contrast 1.56, was 1.81, before its shadow), and FPS on Medium. Phase 8 frame time on a real GPU is still pending. A trunk pair can still put the lens in the branches for a few frames. Forest trees outside the Alpine glades have no collider. Older bug, also live: ordinary riding hitches for single steps on the landing after the first Alpine Park jump. Cross gesture remains off until Logen approves it.
