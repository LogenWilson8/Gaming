# SEND IT

- **Live:** fb8f51a (PR 148).
- **Active agent:** Claude
- **Subsystem:** Rider and physics, Controls, Camera, Graphics, Interface, Game loop, Build and tests
- **Branch:** claude/project-thread-w2d2z6
- **Commit:** Based on fb8f51a, retained for rollback.
- **Last change:** Falls you steer, a private test behind `VITE_LOOSE=1` on Mountain Run only: steer a fall, hold ACTION to roll on as a growing snowball, roll off a jump to ride again. The timed ring (PR 149) is taken out. Normal builds play as before.
- **Tests:** Build, loose, snowball, impact, rail, physics, controls, lip, terrain, alpine and country labs pass. The physics lab now gives each ride a simulated clock: its landing arm check failed on slower machines, on fb8f51a too.
- **Browser emulation:** Chromium touch and keyboard, pictures at 844x390, 56 scripted runs over four riding styles.
- **Real device:** Not tested.
- **Outstanding:** Logen tries the private preview and decides if it goes further. Not for release as it stands.
