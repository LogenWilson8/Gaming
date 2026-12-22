# AGENT_GUIDE.md: how any AI agent works in SEND IT

This file is for every agent that touches this repo: Claude, Astra, Codex, or anything else. Read it first, then `CLAUDE.md` (the full rulebook) and `GAME_STATE.md` (what is live right now).

## Read order (keep it short)

1. This file.
2. `GAME_STATE.md`: current controls, rider, trails, branches, known problems.
3. `CLAUDE.md`: physics, rail, control and testing rules. Its rules override this file.
4. Only the source files the task needs. Name them in one line before you start.

## Branches and git

- Live game: `claude/project-thread-pqpt3y`. The Pages deploy runs only on that branch (and `main` if it ever exists).
- Work on the branch the task names. If none is named, use a new `claude/<topic>` branch off the live branch.
- Commit with clear messages. Push with `git push -u origin <branch>`.
- Open pull requests into the live branch for review. Never force-push or rewrite history on a branch someone else is using.
- Do not merge, deploy or push straight to the live branch unless the owner asks for that step in this task.

## Token and diff rules

- Minimal diffs. Change only what the task needs. Do not reformat files you are not changing.
- One gameplay feature per task. Do not rewrite `src/rider/rider.ts` to fix one issue.
- Read only the function you change, the functions it calls, and the `tuning.ts` constants it uses. Use `grep -n` to find them.
- Do not re-read a file you just edited.
- Skip heavy binary and audio files (see below). They are never needed to change code.
- Run only the lab that matches the change. Do not re-run a check if nothing it depends on has changed.

## Hot paths: zero allocation

The render loop and the fixed-step physics loop run every frame. In any code they call:

- Do not create new objects, arrays, closures or strings per frame (`new Vector3()`, `[...list]`, `.map(...)`, template strings, `{...obj}`).
- Reuse preallocated scratch vectors, quaternions and matrices at module or class level.
- Do not allocate inside `requestAnimationFrame` callbacks or inside `world.step()` wrappers.
- Only allocate in setup, on events (a crash, a menu click), or in code that runs once per run.

If a change adds a per-frame allocation, say so in the reply and justify it.

## Heavy files: do not read or edit

These are large. Do not open them to understand code. Reference them by path only.

- `public/assets/**/*.glb`, `*.gltf`, `*.bin` (rider and world models)
- `public/assets/polyhaven/**` (textures and `.hdr` environment)
- `public/assets/**/*.jpg|png|webp|ktx2` and `public/icon-512.png`
- Any audio file (`.mp3`, `.ogg`, `.wav`, `.m4a`). Sound is Web Audio synthesis; the game ships no audio files.
- `node_modules/`, `dist/`, `.lab/`, `.git/`

`.claude/settings.json` blocks reads of these for Claude Code. Other agents should follow the same rule by hand.

## Protected features (do not break)

Before you change any of these, read `CLAUDE.md` sections 3 to 5 and the matching lab.

- Momentum physics: gravity, snow friction, drag, carving, landings, bails (`rider.ts`, `FEEL` in `tuning.ts`).
- Halfpipe and quarterpipe ride the true curved profile (`pipe.ts`). They never switch screen or camera mode.
- Rails and boxes: grinds start only after real contact, no snapping to the centre line, side hits never teleport (`rail:lab`).
- Touch controls: floating left stick (up tuck, down brake, diagonal skid), JUMP hold-to-charge with release to pop, GRAB in the air, DRIFT slide and butter, right side = camera look. Keyboard and gamepad must keep working too (`controls:lab`).
- Landscape phone layout, the ☰ menu (top right), and the settings screen with touch.
- Both trails work: the main mountain (`TestSlope`) and Alpine Park (`src/world/alpinePark.ts`, `alpine:lab`).
- Camera: whole rider in frame, centred behind the rider, low angle on long jumps.

## Verification

- `npm run build` before any commit that touches TypeScript.
- Match the lab to the change: `rail:lab` (rails, boxes, side hits), `controls:lab` (input), `physics:lab` (physics, also read the numbers), `terrain:lab` (landings, pipes, also read the numbers), `alpine:lab` (Alpine Park).
- Never report a test as passing unless you ran it in this session. Say what you did not run.
- Visual and phone changes need a browser check (`npm run dev`) or a real phone. Say which one is still untested.

## Reporting

- Open with the result, then what changed, what passed, and what still needs a phone or browser test.
- State the root cause before you change code for a bug.
- When you finish a task that changes current state (controls, trails, rider, branches), update `GAME_STATE.md` in the same commit.
