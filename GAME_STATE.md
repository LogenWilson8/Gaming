# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #107 released the visual powder bed on both trails. R1 awaits release review.
- **Active agent:** Astra (Codex), R1 flip catches for Dot review.
- **Subsystem:** Rider and physics, Build and tests, documentation.
- **Branch:** `codex/flip-top-recovery` against `claude/project-thread-pqpt3y`.
- **Commit:** Single R1 feature commit based on live d7b63f0ff9e1ef7d1bffc43c27a15d63b0562fff.
- **Last change:** Rails and boxes share flip recovery at top entry. A bounded braking estimate allows near-complete rotations to settle into existing grind pitch easing. Air input, spin control, geometry, snow and powder are unchanged.
- **Tests:** Build and 1,544 checks passed. Rail/box 322, controls 88, physics 49, terrain 61, snowball 490, impact 168 per grid and Alpine 99 per grid. Of 69 matched approaches, 27 bails became catches, 28 catches held, 10 bails and four misses remained. Eight spin-only controls and 16 physical ramp cases checked separately.
- **Browser emulation:** Chromium Low 844×390, touch Ride and JUMP with controlled approaches on Alpine Park. Reported rail and box cases both switched from a spinning bail to a 50-50 and rode away.
- **Real device:** Not tested on the candidate. Verify both catches and deliberate grind controls on iPhone.
- **Outstanding:** Dot completed precommit review. Required CI and independent PR review pending. Held or combined flips outside the completion and braking limits still bail. S1 snow touchdown is on hold. Confirm PR #103 ramp timing, S2B performance and powder depth on hardware.
