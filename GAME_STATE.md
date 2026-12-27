# GAME_STATE.md: SEND IT right now

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`.
- **Active agent:** Astra, riding release.
- **Subsystem:** Rider and physics, Build and tests.
- **Branch:** `claude/riding-release` against `claude/project-thread-pqpt3y`.
- **Commit:** Built on 9d4bdd083ea05f605f6c262a4a408ef2246de046, the rollback point. See the pull request for the tested head.
- **Last change:** Hunter reaches each grab with a distinct pose. A compact grab leads rotation and a long reach trails it. Pipes carry more speed over the lip, keep an aligned tuck through the return, let riders roll off supported tapers and catch rising boards at the wall.
- **Tests:** Build and all ten labs passed, including touch terrain for impact and Alpine Park, plus touch XP. Checks cover short and tall airs, both wall directions, the score rules, old saves, all five grip targets and the existing snowball.
- **Browser emulation:** In Chrome at 1280×720 and 844×390 with touch, both trails started from the menu, showed saved scores and supported a jump, grab and release. Matched Melon screenshots are in `docs/riding-release/`.
- **Real device:** Not tested.
- **Outstanding:** Check grip transitions and wall timing on a phone. Previous outstanding items remain tracked at 9d4bdd0 and in `docs/GAME_DETAILS.md`.
