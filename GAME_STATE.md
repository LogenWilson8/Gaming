# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #105 (in-game interface matches the golden ochre menu) merged as 6255fd3f50487279bd2736cb8bef76d21d5f59c3 and is live (deploy #138, `index-Ce2CdCUU.js`).
- **Active agent:** Claude, S2 powder as material. In review by Dot.
- **Subsystem:** Graphics, Alpine Park, Mountain Run, Game loop, and Build and tests.
- **Branch:** `claude/project-thread-2nrgje` against `claude/project-thread-pqpt3y`.
- **Commit:** One feature commit on live 6255fd3f50487279bd2736cb8bef76d21d5f59c3. Tested bundle: `index-BNPXNvXG.js`.
- **Last change:** The snowball gathers snow only where it touches snow (looks only, capped, same rolling radius). Board, body and ball leave a groove with raised banks that follows the path, settles and fades. Ball spray leaves both edges of the furrow. Restart clears old snow. No physics, collider, control, interface or rider change. S1 contact changes stay rejected.
- **Tests:** Build and all nine lab runs passed (1,492 checks, 14 new in `snowball:lab` section 9). 164 movement replays against live: 34,040 frames, 0 differ.
- **Browser emulation:** Chromium at 844×390 touch and 1280×720 keys, Medium, both trails, software GPU. 62 of 62 play checks on each. Draw calls -3 to +1 against live. Evidence: `docs/powder-material/`.
- **Real device:** Not tested. Check iPhone frame rate while the ball fills the screen, and track flicker at a distance.
- **Outstanding:** Dot's review, PR checks and release. Confirm PR #103 ramp timing and jump feel on hardware, Phase 8 performance, camera branches, glade colliders and cross gesture separately.
