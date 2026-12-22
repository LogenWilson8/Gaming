# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. Two trails (Mountain Run, Alpine Park), Hunter V3 rider, floating stick with JUMP, GRAB and DRIFT.
- **Active agent:** Claude, solid tree, rock and wall wipeouts.
- **Subsystem:** Alpine Park, Mountain Run, Graphics, Rider and physics, Game loop, Build and tests.
- **Branch:** claude/project-thread-rkglmj for review against claude/project-thread-pqpt3y.
- **Commit:** Based on live 23875cf (PR #92).
- **Last change:** A hard square hit on an Alpine glade trunk, a lift tower or a resort building now stops the rider in a splat, leaves a body-shaped dent shaded into the surface for about 8 s, then a flat drop and kip-up give control back in about 1.5 s (JUMP makes it quicker). Hard rock hits fall with the speed the rock left and roll into the snowball only on snow. Colliders, rail and box bails, snowball and handsprings unchanged.
- **Tests:** Build passed. Solid hits 135 each standard and touch (`npm run impact:lab`), snowball and handspring 433, rail 292, physics 49, controls 88, terrain 61, Alpine 89 each standard and touch.
- **Browser emulation:** Chromium at 1280x720 and 932x430 with touch, frame by frame: tree and wall at both sizes, rock at 1280x720 only. Matched stills in docs/splat. Frame rate not measured.
- **Real device:** Not tested.
- **Outstanding:** Review before publishing. Phone-check splat and handspring feel and FPS on Medium. Forest trees outside the Alpine glades have no collider, so riders still pass through them. Breakable trees and camera polish are later phases. Older bug, also live: ordinary riding hitches for single steps on the landing after the first Alpine Park jump. Cross gesture remains off.
