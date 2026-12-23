# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #102 fixed the first Alpine landing exit. The ramp changes are local.
- **Active agent:** Astra (Codex) on ramp physics for Dot review. Menu work remains separate.
- **Subsystem:** Alpine Park, Rider and physics, Game loop, Build and tests. Both trails use the registered ramp bounds.
- **Branch:** `codex/ramp-ascent-continuity` against `claude/project-thread-pqpt3y`.
- **Commit:** Uncommitted, based on live 7ff66210fee49265793aa0a7b9c75946eff8726b.
- **Last change:** Let Rapier finish grounded steps on registered ramps. Reject a distant back-face ground probe when moving away over a kicker lip. The first Alpine exit fix stays in place.
- **Tests:** Build passed. Alpine 99 per grid, physics 49, terrain 61, rail 294, controls 88, snowball 452 and impact 168 per grid passed. 102 approaches had 1,259 short steps before and zero after. 140 controlled launch replays cleared the lip. Rise differed by under 5 mm in 96 matched release tests.
- **Browser emulation:** Chromium Low at 1280×720 with Space and 844×390 with touch Drop in. First Alpine ascent short steps went from 11 and 8 to zero on both. Controlled timing, no FPS measurement.
- **Real device:** Logen reported uphill glitches after PR #102. Candidate not tested on iPhone. Check ascent, pop timing and frame time on hardware.
- **Outstanding:** Dot review before commit or publication. Earlier arrivals affect timed releases and natural launch velocities. A hip coast landed 2.29 m farther along. Confirm jump feel on both trails. Prior checks remain for phone glare, text and Phase 8 performance. Camera branches, glade colliders and cross gesture remain unchanged.
