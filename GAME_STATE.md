# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. Two trails (Mountain Run, Alpine Park), Hunter V3 rider, floating stick with JUMP, GRAB and DRIFT.
- **Active agent:** Codex, rail catches and rolling snow recovery.
- **Subsystem:** Rider and physics, Graphics, Game loop, Build and tests.
- **Branch:** claude/rail-flip-rollout for review against claude/project-thread-pqpt3y.
- **Commit:** Local changes based on live 06f7f6f (PR #89).
- **Last change:** Rail braking now works for held flips during landing assist and slight overshoot. Snow crashes tumble into the rolling shell. Removed sink and crater animation. Metal contact and box catch limits unchanged.
- **Tests:** Build passed. Rail 292, physics 49, controls 88, terrain 61, Alpine 89 each standard and touch. 108 full-charge catches, 12 unfinished flip bails with snow recovery. Worst full-charge unexplained movement 4.4 cm.
- **Browser emulation:** Not tested. Chromium unavailable. Matched CPU renders of Hunter and the rolling shell in docs/rail-roll (held catch, tumble, shell, exit).
- **Real device:** Not tested.
- **Outstanding:** Review before publishing. Phone-check held flips at different speeds, late release, slow tumbles, rail-to-snow transition and snowball breakout. Cross gesture remains off.
