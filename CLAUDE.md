# SEND IT — Claude Code Rules

Read GAME_STATE.md at session start. Read AGENT_GUIDE.md only before editing physics, controls, or rails.

## Map & Stack

- TS, Three.js r187, @dimforge/rapier3d-compat 0.21, Vite 8, procedural Web Audio. Live branches: `main`, `claude/project-thread-pqpt3y`.
- `src/main.ts` (loop) | `src/rider/rider.ts` (~2,500 lines, fragile — never rewrite whole file) | `pipe.ts`, `riderModel.ts`, `partsRig.ts`, `riderSkin.ts` | `src/config/tuning.ts` (all feel numbers) | `src/input/input.ts`, `touchStick.ts`, `jumpBuffer.ts` | `src/camera/chaseCamera.ts` | `src/world/testSlope.ts` | `src/game/scoring.ts`, `run.ts` | `src/ui/settings.ts`.

## Strict Rules

- **Priority:** Movement, physics & realism first; no new menus/scoring/environments while feel work is open.
- **Token Discipline:** Read only target functions via `grep -n` (max 3 files without asking). Never re-read edited files or reformat untouched code.
- **Zero-Allocation Hot Paths:** No new objects, arrays, closures, or strings in render, fixed-step physics, or input smoothing loops.
- **Protect Systems:** Keep keyboard, gamepad, touch (`input.trick` included), rails (no center snap, <8 cm move), pipes, and `TriMeshFlags.FIX_INTERNAL_EDGES` intact.
- **Git:** Never commit/push/PR without explicit approval after showing `git diff` and actual test output. Update GAME_STATE.md on control/trail/rider/branch changes.

## Labs & Flow

1. Name target files (1 line) → inspect → state root cause & regression risk → apply smallest diff.
2. Run matching lab only (never claim PASS unless run): `npm run build` (all TS commits), `npm run rail:lab`, `npm run controls:lab`, `npm run physics:lab`, `npm run terrain:lab`.
3. Remind Logen to `/compact` at 50% context and `/clear` after each task.
