# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. Two trails (Mountain Run, Alpine Park), Hunter V3 rider, floating stick with JUMP, GRAB and DRIFT.
- **Active agent:** Claude, wipeout animation, camera and powder polish (Phase 8).
- **Subsystem:** Rider and physics (pose only), Camera, Graphics, Alpine Park, Game loop, Build and tests.
- **Branch:** claude/project-thread-qm4ydj for review against claude/project-thread-pqpt3y.
- **Commit:** Based on live 1e2bcc6 (PR #95).
- **Last change:** Looks only. Falls, splats, handsprings, ramp rescues and landings now vary by cause and speed, and the same fall always looks the same. Cinematic gets a short shake and a small move of the camera for special wipeouts; Steady gets none. In both modes the camera slides round the Alpine glade tree crowns. Powder leaves from the loaded edge, body or palm in coarse and fine layers with the old cheap shader and fewer grains, and never from metal, rock or midair. Speed, physics, controls, tricks and recovery times are unchanged.
- **Tests:** Build passed. Solid hits 168 each standard and touch (`npm run impact:lab`), snowball and handspring 452, rail 294, physics 49, controls 88, terrain 61, Alpine 96 each standard and touch.
- **Browser emulation:** Chromium at 1280x720 with keys and 844x390 with touch, live against this branch. 33 replays each in Cinematic, Steady and touch: rider path, speed and state identical. 62 checks each in Chromium on desktop and touch, both camera modes. Stills in docs/wipeout-polish. Powder covers no more of a touch screen than live in 18 scenes, both camera modes (calculated from the real grains and camera).
- **Real device:** Not tested on a phone.
- **Outstanding:** Dot reviews before merging. Performance is pending: no before/after frame time on a real GPU yet, only the live build was timed on Logen's PC. Phone-check feel and FPS on Medium for the snap, splat, handspring and new camera moves. A trunk pair can still put the lens in the branches for a few frames. Forest trees outside the Alpine glades have no collider, so riders still pass through them. Older bug, also live: ordinary riding hitches for single steps on the landing after the first Alpine Park jump. Cross gesture remains off until Logen approves it.
