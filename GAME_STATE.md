# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #115 (S1 stage 1 touchdown record) merged as c7e760d1e55d4f7f84ae85a4b6c4cdb2ddcabfc4, deploy #148.
- **Active agent:** Claude, ride sound phase. Logen approved the phase; Dot reviews before the commit and before the merge.
- **Subsystem:** Audio (`src/audio/sound.ts`), Game loop (`src/main.ts`, sound calls only), and Build and tests (`scripts/audio/`, evidence in `docs/ride-sound/`).
- **Branch:** `claude/project-thread-p0dqp0` against `claude/project-thread-pqpt3y`.
- **Commit:** One feature commit on live c7e760d1e55d4f7f84ae85a4b6c4cdb2ddcabfc4.
- **Last change:** Groomed snow scrapes, powder rushes, rails ring and boxes slide lower. Landings thump with snow or metal on top. Pause, the main menu, a hidden tab and mute silence the ride and unplug its loops. Loud pile-ups no longer clip. Sound now has its own random numbers. Play, camera and picture are unchanged.
- **Tests:** Build passed. All nine lab runs passed (1,676 checks) on the first version; the later correction touches only sound code, which no lab loads. Sound captures of 11 rides passed every limit on both trails, touch and keys.
- **Browser emulation:** Unmodified release build in Chromium at 844×390 touch and 1280×720 keys on both trails: 76 of 76 real-time sound checks. 6,400 frames match live in play, camera, scene, powder, text and pixels, with live's sound isolated. Against the real live build play, events and camera match too. Evidence: `docs/ride-sound/`.
- **Real device:** Not tested. Nobody has listened to it yet: it was tuned from measurements, so it needs ears on an iPhone and on headphones. A whispered breath on hard hits is written but off until then.
- **Outstanding:** Review and release of ride sound, then a listening check. S1 stages 2 and 3 (landing at real board contact), P1b and the halfpipe taper are parked. S1 stage 1, P1a pipe flow, A1 animation, C1 cameras, V1 powder cloud, H1 riding interface, main menu and PR #108 flip catches need an iPhone check. Shop waits for coins. Trench and Medium frame rate on iPhone, PR #103 ramp timing, camera branches, glade colliders and cross gesture still need hardware checks.
