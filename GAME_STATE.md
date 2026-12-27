# GAME_STATE.md: SEND IT right now

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`.
- **Active agent:** Astra, private pipe comparison.
- **Subsystem:** Rider and physics, Build and tests.
- **Branch:** `claude/pipe-return` against `claude/project-thread-pqpt3y`.
- **Commit:** Built on 0a3c674645be87e075116ba0051db3bcbb24708f, the live version and rollback point.
- **Last change:** This beta restores the original vertical takeoff on quarterpipes and halfpipes. It keeps the aligned catch, lower drag in a tuck on the descent, supported wall exits, halfpipe contact and grab changes from #145.
- **Tests:** Build and all ten labs passed, including touch impact and Alpine Park. At 60 km/h, air above the lip returned to 4.97 m on the quarterpipe and 3.29 m on the halfpipe. Both caught the wall and reached the floor faster tucked than upright.
- **Browser emulation:** Chrome at 1280x720 and 844x390 with touch. Checked menu starts on both trails, saved scores, jump and grab.
- **Real device:** Not tested.
- **Outstanding:** Compare both pipes on a phone before a release decision. Live remains at #145. Earlier issues are tracked in `docs/GAME_DETAILS.md`.
