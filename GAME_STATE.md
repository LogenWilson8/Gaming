# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. Two trails (Mountain Run, Alpine Park), Hunter V3 rider, floating stick with JUMP, GRAB and DRIFT.
- **Active agent:** Claude, snowball steering and ramp rescue.
- **Subsystem:** Rider and physics, Graphics, Game loop, Build and tests.
- **Branch:** claude/project-thread-vepubp for review against claude/project-thread-pqpt3y.
- **Commit:** Based on live 7fd0a17 (PR #90).
- **Last change:** The left stick steers the rolling snowball. On snow the last roll eases out onto the board. At a kicker lip at 6 m/s or more the shell bursts into a normal jump with the momentum kept. Ledges stay under plain gravity, and a wall now stops the ball. Downhill pull is 5/7 of gravity (was 0.38). PR #90 rail catches and metal bails unchanged.
- **Tests:** Build passed. Snowball 362 (new `npm run snowball:lab`, m/s at every stage), rail 292, physics 49, controls 88, terrain 61, Alpine 89 each standard and touch.
- **Browser emulation:** Chromium at 1280x720 and 932x430 with touch, frame by frame: roll, steer, tumble out, lip burst, landing. Matched stills in docs/snowball-steer. Frame rate not measured.
- **Real device:** Not tested.
- **Outstanding:** Review before publishing. Phone-check steering feel, burst timing and FPS on Medium. Older bug, also live: ordinary riding hitches for single steps on the landing after the first Alpine Park jump. Cross gesture remains off.
