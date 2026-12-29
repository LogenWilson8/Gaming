# SEND IT

- **Live:** fb8f51a (PR 148).
- **Active agent:** Claude
- **Subsystem:** Rider and physics, Scoring, Controls, Camera, Graphics, Interface, Game loop, Build and tests
- **Branch:** claude/project-thread-w2d2z6
- **Commit:** Based on fb8f51a, retained for rollback.
- **Last change:** Power-up race, a private test behind `VITE_RACE=1` on Mountain Run only: race computer riders, land clean tricks to earn a power-up (ice patch, rocket board, snowball, avalanche). The steered falls are part of it. Normal builds play as before.
- **Tests:** Build, race, loose, snowball, impact, rail, physics, controls, lip, terrain, alpine and country labs pass.
- **Browser emulation:** Chromium desktop and 844x390 touch, keyboard and an emulated controller. 24 whole races by scripted riders, no errors. The race costs about 1.2 ms a step against 0.4 in the plain game on this machine, and 60 more draw calls on touch. Frame time was not measured.
- **Real device:** Not tested.
- **Outstanding:** Logen tries the private race and decides if it goes further (online with friends is not started). Not for release as it stands.
