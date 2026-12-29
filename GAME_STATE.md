# SEND IT

- **Live:** Run Check at 63e2091 before this release.
- **Active agent:** Codex
- **Subsystem:** Rider and physics, Controls, Game loop, Scoring, Build and tests
- **Branch:** claude/release-audit-65
- **Commit:** Based on 63e2091, retained for rollback.
- **Last change:** Count airtime by physics step, remove unused rail swipes, signal marker passes without points, play audio on rail catches, and reuse snow samples and the combo display buffer. Keep v4 scores and challenges.
- **Tests:** Candidate regression coverage includes airtime boundaries, playable rail controls, marker passes, contact audio, wipeout recovery and combo snapshots.
- **Browser emulation:** Chrome touch at 844x390 matched recovery and banked 550 on the rail run.
- **Real device:** Not tested.
- **Outstanding:** Verify Pages and trail entry after deployment. Physical phone performance remains unverified.
