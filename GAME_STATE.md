# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. Two trails (Mountain Run, Alpine Park), Hunter V3 rider, floating stick with JUMP, GRAB and DRIFT.
- **Active agent:** Claude. Astra has no open pull request.
- **Subsystem:** Build and tests
- **Branch:** `claude/project-thread-sejr2o`
- **Commit:** built on `57b4e40` (PR 84). This change's own commits are in its pull request.
- **Last change:** The commit and push rules of the shared protocol now run as git hooks, because project threads ignore Claude Code hooks. No gameplay change.
- **Tests:** Build passes. rail 94, controls 88, physics 14, terrain 61, alpine 89, alpine with `TOUCH=1` 89. All pass, 0 failures (2026-12-22).
- **Browser emulation:** Not needed, no file in the game changed. Last checked on PR 81's build, both trails, phone and desktop sizes, no errors.
- **Real device:** Not tested. There is no recorded iPhone test of the current controls (PR 45 and later) or of Alpine Park.
- **Outstanding:** Logen's iPhone test of Alpine Park (FPS on Medium, flips in both stances, missed buttons). Then fix the worst item found.
