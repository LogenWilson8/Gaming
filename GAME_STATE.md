# SEND IT

- **Live:** fb8f51a (PR 148).
- **Active agent:** Claude
- **Subsystem:** Rider and physics, Scoring, Interface, Game loop, Build and tests
- **Branch:** claude/project-thread-w2d2z6
- **Commit:** Based on fb8f51a, retained for rollback.
- **Last change:** The Save, a private test behind `VITE_SAVE=1` on Mountain Run only: a crash hangs the combo up and a JUMP press on the ring wins part of it back. Normal builds play as before.
- **Tests:** Build, save, snowball, impact, rail, physics, controls, lip and terrain labs pass. With the flag off the labs print the live results, apart from the clock noise live shows against itself. The physics lab now gives each ride a simulated clock: its landing arm check failed on slower machines, on fb8f51a too.
- **Browser emulation:** Chromium at 844x390 and 1280x720, touch and keyboard saves, 42 scripted runs with no stuck combo.
- **Real device:** Not tested.
- **Outstanding:** Logen tries the private preview and decides if the Save goes further. Not for release as it stands.
