# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. Two trails (Mountain Run, Alpine Park), Hunter V3 rider, floating stick with JUMP, GRAB and DRIFT.
- **Active agent:** Claude, rock hits on faces that lean back.
- **Subsystem:** Rider and physics, Build and tests.
- **Branch:** claude/project-thread-rkglmj for review against claude/project-thread-pqpt3y.
- **Commit:** Based on live 2bff79f (PR #93).
- **Last change:** Rock hits: a face that leans back no longer counts as the rock's top when it takes 3.5 m/s or more of forward speed in one step, so those hits fall like the others instead of leaving the rider standing. Dropping onto the top of a rock is still a landing. Everything else from PR #93 (tree and wall splat, dent, kip-up) is unchanged.
- **Tests:** Build passed. Solid hits 137 each standard and touch (`npm run impact:lab`), snowball and handspring 433, rail 292, physics 49, controls 88, terrain 61, Alpine 89 each standard and touch.
- **Browser emulation:** Chromium at 1280x720, one rock hit frame by frame after this change. Tree, wall and phone-size stills from PR #93 are in docs/splat. Frame rate not measured.
- **Real device:** Not tested.
- **Outstanding:** Review before publishing. Phone-check splat and handspring feel and FPS on Medium. Forest trees outside the Alpine glades have no collider, so riders still pass through them. Breakable trees and camera polish are later phases. Older bug, also live: ordinary riding hitches for single steps on the landing after the first Alpine Park jump. Cross gesture remains off.
