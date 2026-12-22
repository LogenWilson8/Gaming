# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. Two trails (Mountain Run, Alpine Park), Hunter V3 rider, floating stick with JUMP, GRAB and DRIFT.
- **Active agent:** Claude, Phase 10 (Hunter's look and gear).
- **Subsystem:** Rider and physics (Hunter's model, cloth textures and helmet only; no physics file changed), plus the model script and pictures (Build and tests).
- **Branch:** claude/project-thread-a61nat for review against claude/project-thread-pqpt3y.
- **Commit:** Based on live d63ccdd (PR #98, Phase 9 graphics, live and checked on both trails).
- **Last change:** Looks only: jacket and pants panels, seams and cloth folds, fingered gloves with a knuckle guard, cargo pocket flaps, a cream goggle strap, ribbed beanie, a lower helmet that covers the ears, dark lining where white showed under the hem, SEND IT on the back. Same colors, skeleton, boots and poses. Pictures: `docs/hunter-phase10/`.
- **Tests:** All labs pass: controls 88, terrain 61, rail 294, physics 49, snowball 452, Alpine 96 and 96 touch, impact 168 and 168 touch. 164 replays (34,040 frames) match live exactly in position, heading, speed, state and camera. Grab contact 12 of 12, same errors as live. Rider 15,014 triangles (was 15,098), 9,170 vertices (was 9,175), 25 joints; draw calls, shader programs and textures match live in 28 views. Build and protocol pass.
- **Browser emulation:** 62 of 62 checks at 1280x720 and 62 of 62 at 844x390 with touch events, Cinematic and Steady, Medium. 27 poses compared with live, 12 of them also with the helmet.
- **Real device:** Not tested on a phone. No real GPU was available, so there is no FPS figure.
- **Outstanding:** Dot reviews the Phase 10 diff. Drawing the cloth adds about 70 ms once while loading (cloud computer, not a phone). From the chase camera in shade the change is small: mostly the strap, the pocket and the pants folds. Phone-check FPS on Medium, glare and the white speed text on bright snow. Phase 8 frame time on a real GPU is still pending. A trunk pair can still put the lens in the branches for a few frames. Forest trees outside the Alpine glades have no collider. Older bug, also live: ordinary riding hitches for single steps on the landing after the first Alpine Park jump. Cross gesture remains off until Logen approves it. Color choices wait for Phase 11.
