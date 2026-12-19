# SEND IT technical audit (2026-12-18)

A snapshot of how SEND IT is built before the Shredders-quality overhaul, what works, what doesn't, and which file owns each system.

## Stack

- **Engine:** no game engine. TypeScript + **Three.js r187** (WebGL renderer) + **Rapier 0.21** physics (WASM, `rapier3d-compat`) + **Vite 8**. Hosted on GitHub Pages, deployed on push by `.github/workflows/deploy.yml`.
- **Rendering:** `src/main.ts` sets up a WebGLRenderer (ACES tone mapping, PCF shadows, one sun shadow map that follows the rider), an EffectComposer chain (Render → Unreal bloom → speed warp → Output) and the fixed 60 Hz game loop.

## Systems and their files

| # | System | How it works now | Files |
|---|---|---|---|
| 1 | Engine / renderer | Three.js + Rapier, fixed-step sim, interpolated render, post chain | `src/main.ts` |
| 2 | 3D environment | One 610 m run built in a frame tilted 14°, flanked by two 140 m "valley walls"; past those, a flat white disc and 22 noise-ridged cones 1.5 to 2.2 km away; procedural gradient sky dome; a Poly Haven HDRI of a flat snowy field used as background and lighting | `src/world/testSlope.ts`, `scenery.ts`, `sky.ts`, `photoAssets.ts` |
| 3 | Terrain | `runHeight()` heightfield (fbm hills, rollers, fine noise) eased flat around park features (`FLAT_ZONES`) with dug landings (`LANDINGS`); walls from `wallHeight()`; Rapier trimesh colliders with `FIX_INTERNAL_EDGES` | `src/world/testSlope.ts`, `scenery.ts` |
| 4 | Rider model + rig | Mixamo "Remy" (proper Mixamo skeleton and skin weights), dressed by `scripts/dress_remy_blender.py` into jacket, pants, gloves, boots; beanie, goggles and hood added in code. Driven every frame from a procedural IK rig. Fallbacks: v2 parts model, Onirix, X Bot | `public/assets/rider/remy_rider.glb`, `src/rider/riderSkin.ts`, `src/rider/riderModel.ts` |
| 5 | Board attachment | Board is part of the procedural rig; feet are IK'd to the bindings; the board rolls on the engaged edge (up to ~55°) | `src/rider/riderModel.ts` |
| 6 | Riding physics | Rapier capsule (rotation locked) with a custom velocity solve each step: grip-limited carving (`carveG`), edge roll-in, slip scrub vs clean carve, tuck/push, progressive brake, drag, steep-slope washout, lip/knuckle launch detection | `src/rider/rider.ts`, `src/config/tuning.ts` (`FEEL`) |
| 7 | Carving, jumping, tricks | Hold jump to load an ollie; hold jump + stick to wind up spins/flips; momentum-based air rotation scaled by takeoff speed; 5 directional grabs; landing grades perfect / clean / sketchy / bail with a short landing assist; rails/boxes via a magnet + grind state; analytic halfpipe; tumbling bails | `src/rider/rider.ts`, `src/rider/pipe.ts` |
| 8 | Camera | Chase camera smoothed in the rider's frame, two-stage filtering, terrain floor ray, line-of-sight ray, kicker approach shots, rule-of-thirds framing, near-miss slow-mo, landing punch, speed lens warp | `src/camera/chaseCamera.ts`, `src/fx/speedWarp.ts`, `CAMERA` in tuning |
| 9 | Snow FX | Board track ribbon (ring buffer, width/depth from carve vs skid), spray points off the edge, landing puffs, snow clumps and body imprints on bails, sun sparkle shader, falling snow | `src/fx/snowTrail.ts`, `src/world/sparkle.ts`, `src/world/sky.ts` |
| 10 | UI | HTML/CSS overlay: main menu, ☰ menu with Play / Settings / How to play, Shredders-style trick tags, line score, speed. Settings saved to localStorage | `index.html`, `src/ui/style.css`, `src/ui/settings.ts` |
| 11 | Input | One `Input` class feeding steer/tuck/brake/jump/grab from keyboard, gamepad and a left-thumb touch stick + JUMP/GRAB buttons. One shared physics system for every device | `src/input/input.ts` |
| 12 | Scoring | Trick parts, repeat decay, combos and multipliers, timed run with results screen. Built but switched off (`RUN.enabled = false`) | `src/game/scoring.ts`, `src/game/run.ts` |
| — | Audio | Synthesised with Web Audio: carve hiss, wind, rail scrape, pop, landing, bail, cheer | `src/audio/sound.ts` |

## What's working well

- Riding feel: grip-limited carving, edge pivot, momentum, switch riding, landing assist and halfpipe are mature and heavily tuned with Logen.
- One shared physics system for desktop and phone; auto quality steps down when frames drop.
- The rider is a genuinely rigged human (Mixamo skeleton), not rotated parts.
- Board tracks, spray, bail imprints and sound already respond to the ride.

## What needs improvement (biggest first)

1. **The world reads as a test corridor.** Past the walls there is a flat white disc and cone-shaped "traffic cone" mountains. No mid-distance terrain, no ridgelines, no valleys, no resort.
2. **Sky and atmosphere.** The HDRI is a flat farm field (no mountains, no clouds); fog is a plain linear fade, so distance has no haze, height or sun scattering.
3. **Snow looks uniform.** Same material everywhere, visible tiling, no groomed vs powder difference, no blue in hollows, no AO.
4. **Lighting.** No ambient occlusion; one 80 m shadow box so distant trees don't ground themselves.
5. **Terrain design.** One wide lane with the park in the middle; walls have no side hits, rocks, tree lines or alternative routes.
6. **Park variety.** Rails are all straight; no flat-down rail, wall ride or tabletop.
7. **Rider kit.** Beanie instead of a helmet; gear is code-tinted.
8. **Scoring is off,** so tricks give no feedback beyond tags.

## Performance notes

- One 5.2 MB JS bundle (1.9 MB gzipped) including Rapier's WASM.
- Rider GLB 3.8 MB; Poly Haven textures ~5 MB; HDRI 1.3 MB + 0.9 MB background JPEG.
- Forest: ~1,400 instanced conifers grouped by stretch with a far LOD (was ~2M triangles before grouping).
- Shadow pass and fill rate (bloom + warp) are the main phone costs; auto quality lowers pixel ratio, shadows and bloom.
- Fallback rider files are only downloaded if Remy fails to load.

## Performance pass (2026-12-19)

Measured in headless Chromium at 1280x720, High quality, after the rider loads (`sendIt.gfx` exposes the composer, AO, bloom, sun and `setQuality(n)` for this).

| | Before | After |
|---|---|---|
| Draw calls a frame | 702 | 308 |
| Triangles a frame (incl. shadow pass) | 2.07 M | 1.11 M |
| Rider file | 3.8 MB | 2.25 MB |

- **N8AO transparency mode was re-rendering the scene and the sun's shadow map twice more every frame** (it switches itself on when any material is transparent). Off now: `autoDetectTransparency = false`.
- **Trees: one draw per batch.** Bark, needles and snow share one material and atlas (bark is a solid strip at the bottom of the atlas; snow back faces are discarded in the shader so undersides stay green). Was three.
- **Tree shadows come from snow-less stand-ins** on `SHADOW_LAYER` (only `sun.shadow.camera` has that layer), sharing the visible trees' instance matrices.
- **Tree distance detail:** near-run trees are batched in 120 m stretches; a stretch more than 55 m from the camera (to its nearest edge) swaps to the lighter model (`forest.updateLod`, called from `TestSlope.update`).
- **Snow clumps** only draw the clumps that have been thrown (was 420 hidden ones every frame, shadow pass included).
- **Shadows snap to whole texels** as the shadow box follows the rider, so edges don't shimmer.
- **Low quality draws straight to the screen** (no composer). Custom shaders (sky, snow spray) include the tone-mapping and colour-space chunks so both paths look the same.
- **Auto quality** softens resolution first (down to 1 pixel per CSS pixel on sharp screens), then drops a tier; it sharpens back up when there's headroom and locks if that makes it slow again. Tab switches don't count as slow frames.
- **Rider GLB:** the 1.7 MB PNG (diffuse + opacity) is WebP now (`gltf-transform webp --pattern "*Opacity*" --quality 92`).
