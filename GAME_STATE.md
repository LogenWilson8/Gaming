# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. Two trails (Mountain Run, Alpine Park), Hunter V3 rider, floating stick with JUMP, GRAB and DRIFT.
- **Active agent:** Claude, approval rules aligned with Dot's delegated review (docs only, before Phase 9).
- **Subsystem:** None. Only `AGENT_GUIDE.md`, `CLAUDE.md` and this file change.
- **Branch:** claude/project-thread-wmf2q9 for review against claude/project-thread-pqpt3y.
- **Commit:** Based on live 2a878dd (PR #96, Phase 8).
- **Last change:** Rules text only. Dot may approve commits, pushes and PRs for work Logen already approved, and may approve the merge of one exact PR and head SHA once every gate in `CLAUDE.md` passes. Logen keeps scope, pauses and material decisions. No self-approval and no direct live pushes. Hooks, branch protection and CI are unchanged. No game or visual change.
- **Tests:** Protocol checks only: pre-commit check, pre-push guard and a local dry run of the pull request check pass. No lab matches a docs change; CI still runs the build and every lab. Phase 8 lab counts are in PR #96.
- **Browser emulation:** Not run for this docs change. Phase 8 checks are in PR #96 and docs/wipeout-polish.
- **Real device:** Not tested on a phone.
- **Outstanding:** Dot reviews this docs PR; Phase 9 waits for its release. Phase 8 performance is pending: no before/after frame time on a real GPU yet, only the live build was timed on Logen's PC. Phone-check feel and FPS on Medium for the snap, splat, handspring and new camera moves. A trunk pair can still put the lens in the branches for a few frames. Forest trees outside the Alpine glades have no collider, so riders still pass through them. Older bug, also live: ordinary riding hitches for single steps on the landing after the first Alpine Park jump. Cross gesture remains off until Logen approves it.
