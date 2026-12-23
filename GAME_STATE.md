# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #110 (H1 riding interface) merged as 072f57965cbebd0077d224e89a2ba74f9f15ab09.
- **Active agent:** Claude, V1 braking powder cloud. Logen approved the task; Dot reviews before the commit and before the merge.
- **Subsystem:** Graphics, Game loop (the brake hook in `src/main.ts`), and Build and tests (`scripts/snowball-lab.ts` and evidence in `docs/brake-cloud/`).
- **Branch:** `claude/project-thread-7wlfv2` against `claude/project-thread-pqpt3y`.
- **Commit:** One feature commit on live 072f57965cbebd0077d224e89a2ba74f9f15ab09.
- **Last change:** Braking throws a low, soft, sunlit cloud of powder with lumps and light flakes. It grows with speed, brake, sideways slip and snow depth, only on snow. Same particle pool and draw call. Looks only.
- **Tests:** Build and all nine lab runs passed (1,557 checks, 13 new). 164 scripted rides on both trails (34,040 frames) match live on every frame. No cloud started off the snow in 40,560 frames with the brake in use.
- **Browser emulation:** Chromium at 844×390 touch and 1280×720 keys: 62 of 62 each. On a desktop AMD card a phone-size median frame is 0.6 ms longer than live and slow frames are no slower. Evidence: `docs/brake-cloud/`.
- **Real device:** Not tested. Check the cloud, frame rate and heat on iPhone Safari while braking in deep powder.
- **Outstanding:** Review and release of V1. H1 riding interface, main menu and PR #108 flip catches need an iPhone check. Shop waits for coins. Trench and Medium frame rate on iPhone, PR #103 ramp timing, camera branches, glade colliders and cross gesture still need hardware checks.
