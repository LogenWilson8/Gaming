# SEND IT

- **Live:** fb8f51a (PR 148).
- **Active agent:** Claude
- **Subsystem:** Rider and physics, Scoring, Controls, Camera, Graphics, Interface, Game loop, Build and tests
- **Branch:** claude/project-thread-w2d2z6
- **Commit:** Based on fb8f51a, retained for rollback.
- **Last change:** Snowball hunt, a private test behind `VITE_HUNT=1` on Mountain Run only, in place of the power-up race: roll riders up as a snowball or crack it as a rider, then the avalanche monster and one gondola seat. The steered falls are part of it. Normal builds play as before.
- **Tests:** Build, hunt, loose, snowball, impact, rail, physics, controls, lip, terrain, alpine and country labs pass.
- **Browser emulation:** Chromium desktop and 844x390 touch, keyboard and an emulated controller, both sides played to the results, no errors. 64 scripted runs in Node. A step costs about 1.2 to 1.4 ms against 0.4 in the plain game on this machine. Draw calls on touch: 254 as the snowball, 314 as a rider with the mirror, 153 plain. Frame time was not measured.
- **Real device:** Not tested.
- **Outstanding:** Logen tries the private hunt and decides if it goes further (online with friends is not started). Not for release as it stands.
