# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #114 (P1a clean pipe re-entry) merged as 63eb3157df5fc3c7736d130cd0c7c90d79f2fc1b, deploy #147.
- **Active agent:** Claude, S1 stage 1 touchdown record. Dot approved the stage for Logen; Dot reviews before the commit and before the merge.
- **Subsystem:** Rider and physics (`src/rider/rider.ts`), and Build and tests (`scripts/contact/`, `scripts/terrain-lab.ts`, evidence in `docs/touchdown-record/`).
- **Branch:** `claude/project-thread-6m2lda` against `claude/project-thread-pqpt3y`.
- **Commit:** One feature commit on live 63eb3157df5fc3c7736d130cd0c7c90d79f2fc1b.
- **Last change:** The 18 cm ground probe is now a separate "near" hint for rail and box catches, and each landing writes one reused touchdown record. Nothing reads the record yet, so the game plays, looks and sounds as before.
- **Tests:** Build and all nine lab runs passed (1,676 checks, 5 new). All 856,006 physics steps, 10,348 contact events and every grade match live.
- **Browser emulation:** Chromium at 844×390 touch and 1280×720 keys on both trails: 6,400 frames match live in game state, camera, drawing, powder, sound and page text. No graphics card was used, so frame time is not measured. Evidence: `docs/touchdown-record/`.
- **Real device:** Not tested. This change should feel the same as before on iPhone.
- **Outstanding:** Review and release of S1 stage 1. Stages 2 and 3 (landing at real board contact) are held for a separate safety review. P1b (speed on turns below the lip) is a read-only design. P1a pipe flow, A1 animation, C1 cameras, V1 powder cloud, H1 riding interface, main menu and PR #108 flip catches need an iPhone check. Shop waits for coins. Trench and Medium frame rate on iPhone, PR #103 ramp timing, camera branches, glade colliders and cross gesture still need hardware checks.
