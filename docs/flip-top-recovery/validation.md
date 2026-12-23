# Flip catches on rails and boxes

Compared with live PR #107 at `d7b63f0ff9e1ef7d1bffc43c27a15d63b0562fff`. Both Alpine Park approaches used Chromium Low at 844×390 with emulated touch. After Ride, the harness set a 15 m/s approach, held JUMP for 39 ticks and flicked up three ticks after release. Positions matched through contact. Both screenshots in each pair show tick 113, before the deliberate right input. Real iPhone testing is pending.

| Feature | Before | After | Contact | Speed in → grind → exit |
| --- | --- | --- | --- | --- |
| Rail | ![Rail bail](beforerail.png) | ![Rail 50-50](afterrail.png) | Tick 99, 335.34°, 4.84 rad/s | 17.38 → 16.29 → 16.99 m/s |
| Box | ![Box bail](beforebox.png) | ![Box 50-50](afterbox.png) | Tick 106, 374.18°, 6.05 rad/s | 17.56 → 16.19 → 16.92 m/s |

The [browser trace](browser.txt) records both transitions back to riding. Speeds above come from corresponding neutral-input fixed-step runs. In 69 matched approaches, 27 bails became catches. All 28 previous catches and four misses held. Ten bails remained, including a held 330° rail approach outside the completion window. Eight spin-only controls preserved position and yaw. All 16 physical ramp cases caught successfully.

The [focused lab output](rail-checks.txt) covers both stances and directions. The box test now expects a level full turn at 3.01 rad/s to catch. It also checks the same invalid entries as rails.

Local build and 1,544 checks passed. Run `npm run build` and the lab commands in `.github/workflows/tests.yml`. Counts were 322 rail, 88 controls, 49 physics, 61 terrain, 490 snowball, 168 impact per grid and 99 Alpine per grid. Dot independently verified the build at `index-DZyoz3vF.js` with SHA-256 `74e39020c12f96034140035f6e9857981dc745ce3b04f7329f3dad8a29a3dc87`.
