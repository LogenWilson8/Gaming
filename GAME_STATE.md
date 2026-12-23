# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. Mountain Run and Alpine Park include Phase 9B environment detail. The landing change is local only.
- **Active agent:** Astra (Codex) on landing physics for Dot review. Logen is refining menu artwork. Claude is on break.
- **Subsystem:** Alpine Park, Game loop, Build and tests. No menu, art or global tuning changes.
- **Branch:** `codex/alpine-landing-continuity` against `claude/project-thread-pqpt3y`.
- **Commit:** Uncommitted, based on live dfcb13c0c53554ff5f3e5ec5674f92d30539a34c (PR #101).
- **Last change:** On the curved exit of the first Alpine landing, allow up to eight Rapier CCD substeps while riding snow. A single collision could cut 32.64 cm of travel to 1.04 cm without a visible speed loss.
- **Tests:** Build passed. Alpine 97 desktop and 97 touch, physics 49, terrain 61, rail 294, controls 88, snowball 452, impact 168 desktop and 168 touch passed. In 20 traces, riding steps below 90% of expected travel fell from 392 to zero. First-jump air positions and velocities matched exactly.
- **Browser emulation:** Chromium Low, 1280×720 Space and 844×390 touch Drop in. Matched before and after runs with controlled timing. No device FPS measurement.
- **Real device:** Not tested on iPhone. Check runout feel, frame times and loading on Medium.
- **Outstanding:** Dot review and separate approval before commit, push or PR. Check phone glare, speed text, rails, signs, distant snow repetition and Phase 8 performance. A trunk pair can obscure the camera. Alpine trees outside glades lack colliders. Cross gesture stays off pending Logen approval. Menu work and customization remain separate.
