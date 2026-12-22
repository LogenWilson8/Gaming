# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. Two trails (Mountain Run, Alpine Park), Hunter V3 rider, floating stick with JUMP, GRAB and DRIFT.
- **Active agent:** Codex, Phase 3 landing saves and short flip catches.
- **Subsystem:** Rider and physics, Graphics, Game loop, Build and tests.
- **Branch:** `claude/nose-tail-saves` for review against `claude/project-thread-pqpt3y`.
- **Commit:** Built on live `ab9e414` including PR #87 landing poses and PR #88 rail catches.
- **Last change:** Nose butter or nollie, tail drag and back slide on snow. Stronger brace on sketchy landings and earlier braking on released flips over rails. Box catches and wipeouts unchanged.
- **Tests:** Build passed. Rail 172, physics 47, controls 88, terrain 61, Alpine 89 each standard and touch. Short rail cases improved from 2/12 to 12/12. Saves kept at least 10.04 m/s from 12 m/s.
- **Browser emulation:** Phase 3 baseline screenshots at 960×430 in docs/landing-saves. Combined build not browser tested. Matched CPU renders of the Hunter rig in followup-before.png and followup-after.png.
- **Real device:** Not tested.
- **Outstanding:** Phone-test short flips near 58 km/h, butter direction, nollie timing, tail plume, back slide and readability at 30 fps. Cross gesture remains off.
