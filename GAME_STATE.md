# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. S2 powder as material is released: PR #106 merged as 56c43efb49ee9f3cf4b928ef93b86703a23a912a and is live (deploy #139, `index-BNPXNvXG.js`).
- **Active agent:** Claude, S2B ride through powder. Logen approved the merge without waiting for Dot.
- **Subsystem:** Graphics, Alpine Park, Mountain Run, Game loop, and Build and tests.
- **Branch:** `claude/project-thread-qamldu` against `claude/project-thread-pqpt3y`.
- **Commit:** One feature commit on live 56c43efb49ee9f3cf4b928ef93b86703a23a912a. Tested bundle: `index-Ds2A0NwE.js`.
- **Last change:** A bed of loose snow lies on both trails, looks only: 5.5 cm on groomed lanes, 13 to 33 cm in drifts elsewhere, bare at rails, boxes, ramps and walls. The board, a body and the snowball cut a real trench through it with raised banks and a bow wave. No physics, collider, control, camera, interface or rider change. S1 contact changes stay rejected.
- **Tests:** Build and all nine lab runs passed (1,516 checks, 24 new in `snowball:lab` section 10). 164 movement replays against live: 34,040 frames, 0 differ.
- **Browser emulation:** Chromium at 844×390 touch and 1280×720 keys, Medium, both trails, software GPU. 62 of 62 play checks on each. Two to three more draw calls than live in matched views. Evidence: `docs/powder-bed/`.
- **Real device:** Not tested. Check iPhone frame rate and the trench under the board on Medium, and Safari.
- **Outstanding:** PR checks and release. Real snow depth or drag is not in this change and needs its own approval. Confirm PR #103 ramp timing and jump feel on hardware, Phase 8 performance, camera branches, glade colliders and cross gesture separately.
