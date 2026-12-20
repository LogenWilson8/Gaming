# CLAUDE.md: SEND IT working guide

Read this first in every session. It is the standing rulebook for this repo.

## 1. What this is

SEND IT is a stylized, realistic-leaning 3D snowboarding game (snowboard only, no skiing) that runs in a browser on computer and phone. The focus is movement, physics and tricks first. Menus, scoring, progression and extra environments come after riding feels right.

Owner: Logen (GitHub `LogenWilson8`). Phone play is landscape only.

## 2. Architecture and stack

- TypeScript, Three.js r187 (rendering), `@dimforge/rapier3d-compat` 0.21 (physics, WASM), Vite 8 (dev and build), Web Audio (sound, no audio files).
- No game engine. `src/main.ts` owns the renderer, post chain, and the fixed-step loop: Rapier's `world.step()` runs at a fixed rate and the render interpolates between steps.
- The world is one test mountain (`src/world/testSlope.ts`): a heightfield run with park features (kickers, rails, boxes, a halfpipe, a quarterpipe, down rails), colliders built as Rapier trimesh or box shapes.
- Key files:
  - `src/rider/rider.ts`: all riding physics and state (`ride`, `air`, `grind`, `bail`, `pipe`). About 2,500 lines. Treat it as fragile.
  - `src/rider/pipe.ts`: halfpipe and quarterpipe physics.
  - `src/rider/riderModel.ts`, `partsRig.ts`, `riderSkin.ts`: the rider mesh, procedural IK rig (feet on bindings, board roll) and clothing.
  - `src/config/tuning.ts`: every feel number (`FEEL`, `CAMERA`, `SCORING`, `RUN`). Change numbers here, not in logic.
  - `src/input/input.ts`, `touchStick.ts`, `jumpBuffer.ts`: keyboard, gamepad and touch all become one `RideInput` (steer, tuck, brake, jump, grab, trick swipe, flick).
  - `src/camera/chaseCamera.ts`: chase camera, including the jump and rail shots.
  - `src/game/scoring.ts`, `run.ts`: trick scoring, combos and the timed run. `RUN.enabled` in `tuning.ts` controls the run. Check that value before relying on it.
  - `src/world/` (other files): sky, mountain, trees, rocks, resort, snow texture, photo assets.
  - `src/ui/settings.ts`, `style.css`, `index.html`: HUD, menus, settings.
- Deploy: `.github/workflows/deploy.yml` builds and publishes to GitHub Pages on a push to `main` or `claude/project-thread-pqpt3y`. Other branches build nothing, so a push to a new branch does not update the live game.

## 3. Existing physics (preserve these)

These systems are tuned and tested. Do not rewrite them to fix one isolated problem.

- Momentum, not scripted speed: gravity, Coulomb snow friction (`snowMu`, scaled by board load), quadratic air drag (`dragNormal`, `dragTuck`, `dragBrake`). Tuck only reduces drag. Skating only works at a crawl on gentle ground.
- Carving is grip-limited: `carveG`, `gripFlatG`, `gripEdgeG`. At a crawl the board pivots (`turnRateSlow`). At speed it carves an arc limited by edge grip. Clean carves keep speed (`carveKeep`).
- Heelside and toeside are separate: `toeEdgeRate`, `heelEdgeRate`, `toeGrip`, `heelGrip`.
- Board plane comes from snow samples under the nose, tail and edges. Velocity is turned along the surface, not chopped, when terrain changes.
- Legs: `legCompress`, `legExtend`, `legFreq`, `legDamping`. Small rollers are soaked up; big crests and lips launch you.
- Brake is a skid (`brakeMu`, `skidScrub`). Full brake scrubs speed; at a crawl it stops you.
- Air: ollie with a hold-to-charge pop (`popBase`, `popCharged`, `chargeTime`), `flipPop` assist, kicker pops (`kickerPop`). Spin rate scales with takeoff speed (`spinMax`, `spinFullSpeed`). Flips use `flipAccel` and `flipMax`. The landing assist (`assistWindow`, `assistBoost`) settles the board in the last moments before touchdown.
- Landings: clean, sketchy or bail, from yaw and pitch against the slope (`cleanYaw`, `bailYaw`, `cleanPitch`, `bailPitch`), plus impact speed (`heavyLanding`, `hardLanding`). Perfect landings are graded separately.
- Butters, presses, and the ground tricks (`butterRate`, `pressNamed`) are rate-limited, so the board can't snap around.
- Halfpipe and quarterpipe ride the true curved profile (`pipe.ts`). Pipe riding uses its own simpler numbers (`snowFriction`, `brakeBase`, `pipePump`). It must not change screen or camera mode.
- Bails: `enterBail` tumbles the rider and leaves snow imprints. Landings and side hits can trigger one.
- Known gotcha: trimesh colliders need `TriMeshFlags.FIX_INTERNAL_EDGES`, or the rider loses speed on seams.

## 4. Mobile control requirements

- Landscape only. The HUD, settings and menu button (☰, top right) must work with touch.
- Left thumb: a floating steering stick. Its centre is set wherever the finger first touches down, with a 14% sideways dead zone (`STICK.deadX`), so a resting thumb never steers. Up is tuck, down is brake, and a diagonal down is a skid turn. Changes to stick behaviour must keep these.
- Tricks come from the stick. A quick flick from centre to edge (`FLICK` in `touchStick.ts`) loads a trick while JUMP is held and throws it when JUMP is released. Flips come from flicks only; a slow push up or down is a press, not a flip.
- JUMP button: hold to charge (`FEEL.chargeTime`, 0.65 s), release to pop. A tap is a small jump. No timer and no auto-jump.
- GRAB button: hold in the air to grab. The stick picks the grab name while it is held.
- DRIFT button (bottom right): hold to slide the board. It never jumps on its own. DRIFT held with a stick flick butters into a spin or flip. A single upward swipe on DRIFT pops.
- Hill bomb: JUMP or DRIFT held while pushing down on snow, release for a max pop.
- Right side of the screen: drag to look around only. No taps, swipes, tucks or jumps there.
- Touch no longer produces the old swipe trick (`input.trick`). That path is still in `rider.ts` and the labs feed it directly, so keep it working for them.
- Control size and opacity live in Settings (`controlSize`, `controlOpacity`, Reset controls). Keep every button usable at the compact size.
- Steering and tricks must not interfere. Holding JUMP keeps steering at `windUpSteer`, and a flick must not also steer.
- Make grabs easy to start and easy to hold. Keep flick controls forgiving. Avoid input that needs precise timing on a phone.
- Test changes to touch input with `npm run controls:lab` before shipping, then on a real phone when possible. The current touch model has not yet been phone-tested by Logen.

## 5. Rail and box rules

Logen's rules, settled by the 2026-12-19 audit:

- A grind starts only after real board contact on the top of the rail or box. The rider keeps the entry point. Nothing is snapped to the rail or box centre line.
- Side hits never teleport the rider. A side hit bumps, scrapes or knocks the rider down (`sideHitBail`, `sideHitBounce`, `sideHitScrape`). `sideHit` runs only on the part of a feature that stands above the snow.
- Rail magnet applies to rails only (`railMagnet`), and only for valid contact, not to boxes. Do not add collision resistance to valid rail entries.
- Spins and tricks work while grinding: `railTurnRate`, `railSpinMax`, `railSpinHold`, `railSpinKeep`, `railSpinCarry`. A spin can carry off the end of a rail into the air.
- Smooth entries and exits. No abrupt snapping or sudden position jumps. `rail:lab` checks this (worst unexplained move must stay under the `TELEPORT` threshold, 8 cm).
- Fix a rail or box bug at its cause (physics or contact test). Do not hide it with an animation offset.

## 6. Testing

Run these from the repo root. They are the fast, targeted tests. Run only the ones that match what you changed.

- Full suite: run all the labs below only when a change affects several interconnected gameplay systems (for example a shared change in `rider.ts` that touches rails, landings and pipes) or when Logen explicitly asks. Otherwise run the matching lab only.
- Never report a test as passing unless you actually ran it in this session. If you didn't run it, say that it wasn't run.

- `npm run build`: runs `tsc --noEmit` and `vite build`. Run it before every commit that touches TypeScript.
- `npm run rail:lab`: rail and box checks. Prints PASS or FAIL and exits non-zero on failure. Must pass after any change in `rider.ts` grind, rail, box or side-hit code.
- `npm run controls:lab`: touch stick, smoothing, jump buffer, swipes and flicks. PASS or FAIL. Run after any input or control change.
- `npm run physics:lab`: real rider on test slopes. Prints speeds, stopping distances, carve slip and speed jumps. It prints numbers and does not print PASS or FAIL, so check the output by reading it. Run after any physics change.
- `npm run terrain:lab`: terrain and landing checks for the quarterpipe, banks, halfpipe, ramps and angled landings. It also prints results without PASS or FAIL.
- Labs are Node scripts that load the real `Rider` class. They need no browser.
- For visual changes, run `npm run dev` and check in a browser. Phone changes need a real phone on the same network.

## 7. Token-saving rules

- Start from the files this guide names. Do not scan the whole repo.
- Before starting, name the minimum set of files the task needs, in one line. Do not run repository-wide audits unless Logen explicitly asks for one.
- One gameplay feature per task. Keep each change small.
- Keep explanations of unchanged code short: say what changed and what it depends on, nothing more.
- If blocked, ask one focused question rather than investigating unrelated systems.
- Read only the function you are changing, plus the functions it calls and the tuning constants it uses. Use `grep -n` to find them.
- Do not re-read a file you just edited. Trust the edit tool.
- Re-run only the lab or test that failed while you fix it. Run the full set once at the end only when the full-suite rule in section 6 applies.
- Don't re-run a check if nothing it depends on has changed since it last passed.
- Don't rewrite working systems. Don't reformat files you aren't changing.
- Use `/compact` in long sessions.

## 8. Development process

Follow this for every implementation task, in order:

1. Understand the specific problem and reproduce it if you can. A lab repro is ideal.
2. Inspect only the relevant files.
3. Find the root cause. Say what it is before changing code.
4. Explain the planned change in a short message, including any regression risk (see section 9).
5. Implement the smallest effective fix.
6. Run the relevant tests from section 6.
7. Review the git diff. Make sure nothing outside the task changed.
8. Report what changed, what passed, and what still needs testing on a real phone or in a browser.

Never rewrite the whole snowboard physics controller (`rider.ts`) to fix one gameplay issue.

## 9. Preserve existing functionality

- Regression protection: before changing an established mechanic, identify its current behaviour (from this guide, the code and the labs) and keep it unless Logen's request explicitly requires a change. If a proposed fix could affect another mechanic, explain that risk before implementing it.
- Do not remove or weaken existing safeguards, checks or labs to make a change pass.
- Don't remove or rename a tuning constant without updating every use of it. `tuning.ts` is the single source for feel numbers.
- Keep both the keyboard and touch paths working. Every change to input should be checked against the labs.
- Keep the Pages build passing (`npm run build`). The live game is the `claude/project-thread-pqpt3y` branch.
- Keep the halfpipe, quarterpipe, rails and boxes working after any physics change. Run `rail:lab` and `terrain:lab`.
- Keep the phone layout landscape and the ☰ menu working.
- Don't add scoring, progression, menus or new environments while the feel work is still open. Logen's order: movement, physics and realism first; scoring, combos, finish line and HUD after riding feels good.

## 10. Visual direction and assets

- Realistic mountain look, not cartoony arcade. Carve trails in snow, sparkle, real pines. Trick text and HUD may be arcade-style (Shredders-like, baby blue and white).
- Camera: close and steady when riding, pulls back only at high speed. The rider's whole body stays in frame. On a long jump, holding jump eases into a low angle. Keep the camera centred behind the rider.
- Art assets: Poly Haven textures (CC0) are fetched with `scripts/fetch_polyhaven.py` and listed in `public/assets/polyhaven/manifest.json`. The rider is Mixamo "Remy", dressed by `scripts/dress_remy_blender.py`. Credits are in `CREDITS.md` and the README. Don't use third-party models without a licence check and Logen's approval.

## 11. Git

- Never commit, push, merge, deploy or open a pull request unless Logen explicitly requests that action for the current task. Before asking for approval, show the git diff and report the test results you actually ran.
- Work on the branch the task names. When approved, commit with clear messages and push with `git push -u origin <branch>`.
- When Logen asks, open pull requests for review. Direct pushes to the live branch may be blocked by auto mode.
- Never force-push or rewrite history on a branch someone else is using.

## 12. Agent rules for any AI tool (added 2026-12-20)

These add to sections 7 to 9. They apply to every agent (Claude, Astra, Codex). `AGENT_GUIDE.md` has the full version and `GAME_STATE.md` has the current state of controls, rider and trails. Read both at the start of a session.

- Minimal diffs. Change only what the task needs. No reformatting of untouched code.
- Zero allocation in hot paths. Code run each frame (render loop, fixed-step physics, input smoothing) must not create objects, arrays, closures or strings. Reuse scratch vectors, quaternions and matrices. Allocate only at setup or on events.
- Heavy files are off limits to read. `public/assets/**` models (`.glb`, `.gltf`, `.bin`), HDR and texture files, `public/icon-512.png`, any audio file, `node_modules`, `dist`, `.lab`. Reference them by path. `.claude/settings.json` blocks reads of these for Claude Code.
- Protect existing controls and features. Keyboard, gamepad and touch must all keep working. Do not remove a control, a trail, the ☰ menu or the timed run to make a change pass. Check the matching lab before and after.
- Keep the current control model in `GAME_STATE.md` and section 4 working. Section 4 was rewritten on 2026-12-20 to match the code. Change the two together.
- Update `GAME_STATE.md` in the same commit when controls, trails, rider or branches change.
