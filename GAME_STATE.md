# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. Two trails (Mountain Run, Alpine Park), Hunter V3 rider, floating stick with JUMP, GRAB and DRIFT.
- **Active agent:** Claude, rare breakable small trees (Phase 7).
- **Subsystem:** Alpine Park, Graphics, Rider and physics, Audio, Game loop, Build and tests.
- **Branch:** claude/project-thread-k9uerl for review against claude/project-thread-pqpt3y.
- **Commit:** Based on live 4374684 (PR #94).
- **Last change:** 6 of the 36 Alpine Park glade trees are now small and can snap. A square hit at 20 m/s or more into the trunk breaks one: the rider keeps 45% of that speed, stays on the board with full control and shakes their head for 1.1 s. The top falls clear and sinks away, and a restart stands it up again. Slower or glancing hits and all large trees keep the splat. Rocks, walls, snowball, handsprings, rails and boxes are unchanged.
- **Tests:** Build passed. Solid hits 168 each standard and touch (`npm run impact:lab`), snowball and handspring 433, rail 292, physics 49, controls 88, terrain 61, Alpine 89 each standard and touch.
- **Browser emulation:** Chromium at 1280x720 and 844x390 touch, the same hit on live and on this branch, frame by frame. Stills in docs/breakable. Frame rate not measured.
- **Real device:** Not tested.
- **Outstanding:** Dot reviews before merging. Phone-check the snap, splat and handspring feel and FPS on Medium. Forest trees outside the Alpine glades have no collider, so riders still pass through them. Camera polish is a later phase: the chase camera can still pass through a big glade tree. Older bug, also live: ordinary riding hitches for single steps on the landing after the first Alpine Park jump. Cross gesture remains off.
