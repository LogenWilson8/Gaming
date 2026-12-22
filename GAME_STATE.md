# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. Two trails (Mountain Run, Alpine Park), Hunter V3 rider, floating stick with JUMP, GRAB and DRIFT.
- **Active agent:** Claude, on rail and box wipeouts. Astra has no open pull request.
- **Subsystem:** Rider and physics, Game loop (`src/main.ts`), Build and tests (`scripts/rail-lab.ts`)
- **Branch:** `claude/project-thread-5uswwq`, committed locally, nothing pushed.
- **Commit:** built on `4bbffc2` (PR 85). Committed locally as `72a59b9`, not pushed; no PR yet.
- **Last change:** Rail and box bails: no snow glide, sink, snowball or crater on metal or in midair. Rail bail reaches for balance and slides off; box bail braces the back hand on the box, then spills off the edge. Snow bails keep their effects.
- **Tests:** Build passes. Rail 108 (new section 18 included) re-run on top of PR 85: all pass, 0 failures. Physics 14, terrain 61, alpine 89, controls 88 passed before the sync (2026-12-22).
- **Browser emulation:** Headless Chromium at 932x430, 2x: box, rail and snow bail stills in /mnt/project-files/wipeout/stills. Box still checked by eye. Not a real device.
- **Real device:** Not tested. No iPhone test of the rail, box or snow bails yet.
- **Outstanding:** Logen's OK to push and open a PR (merging it deploys the live site). Then one iPhone run of a rail bail, a box bail and a snow bail. Also still open: Logen's iPhone test of Alpine Park.
