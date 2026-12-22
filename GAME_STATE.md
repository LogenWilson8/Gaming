# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. Two trails (Mountain Run, Alpine Park), Hunter V3 rider, floating stick with JUMP, GRAB and DRIFT.
- **Active agent:** Claude, high-speed handspring recoveries.
- **Subsystem:** Rider and physics, Graphics, Game loop, Build and tests.
- **Branch:** claude/project-thread-vepubp for review against claude/project-thread-pqpt3y.
- **Commit:** Based on live 1ef0cf1 (PR #91).
- **Last change:** Fast snow crashes (9 m/s or more, no flip, no kicker ahead) slide on the belly or the back, whichever side the rider falls toward, then handspring onto the board in 1.82 s with the same exit speed as before. Slow crashes, failed flips and ramp rescues keep the PR #91 snowball. Rail, box and midair bails unchanged.
- **Tests:** Build passed. Snowball and handspring 433 (`npm run snowball:lab`), rail 292, physics 49, controls 88, terrain 61, Alpine 89 each standard and touch.
- **Browser emulation:** Chromium at 1280x720 and 932x430 with touch, frame by frame: both slides, hand plant, flight, landing. Matched stills in docs/handspring. Frame rate not measured.
- **Real device:** Not tested.
- **Outstanding:** Review before publishing. Phone-check handspring feel, snowball steering and FPS on Medium. Older bug, also live: ordinary riding hitches for single steps on the landing after the first Alpine Park jump. Cross gesture remains off.
