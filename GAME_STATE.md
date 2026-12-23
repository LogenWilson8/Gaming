# GAME_STATE.md: SEND IT right now

Exactly these 10 bullets, in this order, one line each. Replace them after every completed task. Details: `docs/GAME_DETAILS.md`.

- **Live:** https://logenwilson8.github.io/Gaming/ deploys from `claude/project-thread-pqpt3y`. PR #103 merged the ramp ascent fix on both trails. The menu is local.
- **Active agent:** Astra (Codex) preparing the approved golden ochre menu for Dot review.
- **Subsystem:** Interface, Game loop (main menu only), and Build and tests (visual evidence), plus documentation.
- **Branch:** `codex/vintage-main-menu` against `claude/project-thread-pqpt3y`.
- **Commit:** Uncommitted, based on live 4bea0f13b7d4f8d7507e78d523c89d948d522862.
- **Last change:** Split the original print into local WebPs and accessible controls. Ride starts the saved trail. Stats opens best and friend scores. Shop is disabled. Skip repeated scene renders while parked behind the print.
- **Tests:** Build, controls (88), Alpine desktop and touch (99 each) passed. Art totals 317,600 bytes. No added WebGL textures.
- **Browser emulation:** Chromium Low at 932×430, 844×390 and 1280×720. Verified both trail launches, touch restart and return, settings, help, stats, keyboard focus, resize and portrait prompt. No console or page errors. Idle render counter stayed still.
- **Real device:** Not tested. Check Safari masks, safe areas, glare, text, first Ride latency and memory on iPhone.
- **Outstanding:** Dot exact-head review before merge or deployment; matched phone and desktop evidence in docs/vintage-menu/ Confirm PR #103 ramp timing and jump feel on hardware, Phase 8 performance, camera branches, glade colliders and cross gesture separately.
