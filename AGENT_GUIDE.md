# AGENT_GUIDE.md: how any AI agent works in SEND IT

This file is for every agent that touches this repo: Claude, Astra, Codex, or anything else. Read it first, then `GAME_STATE.md` (what is live right now) and `CLAUDE.md` (Logen's rules).

## Read order (keep it short)

1. This file.
2. `GAME_STATE.md`: 10 bullets on what is live, who is working on what, and what is outstanding. Required at the start of every session.
3. `CLAUDE.md`: phase authority and live release rules. Its rules override this file.
4. Only the section of `docs/GAME_DETAILS.md` and the source files the task needs. Name them in one line before you start.

## Session protocol (Claude and Astra)

Keep the phase brief short. Describe the intended player feel, one concrete example, boundaries and what counts as success. Once Logen and Dot confirm it, follow the standing authority in `CLAUDE.md`.

Start:
1. Run `node scripts/protocol.mjs status`. It prints the live `GAME_STATE.md`, the live commit and the open pull requests, and it turns on the git hooks.
2. Name the subsystem you will change. The list is in `.github/protocol.json`.
3. One subsystem has one open pull request at a time. If another one is changing yours, read its diff, settle how the two fit, and run `node scripts/protocol.mjs reconcile <PR> "<how>"`. Put the line it prints in your pull request. Ask Logen if the two changes disagree.
4. If the live branch has newer work on your subsystem, merge it before you edit.

Finish:
1. Run targeted checks while debugging and the usual final checks for the change. For implementation work, replace the 10 bullets in `GAME_STATE.md` in the same commit: agent, subsystem, branch, commit, tests, outstanding work.
2. If the change can be seen, take a before and an after screenshot of the same view and size, and put both in the pull request (or a link to them). If a visual file changed but the look did not, write `Visual change: none, because ...`.
3. Report `Browser emulation` and `Real device` separately. A desktop browser at phone size is emulation. Only a named phone and a named tester count as a real device. Otherwise write "not tested".
4. Keep the PR handoff concise. Include the result, evidence and remaining risks. Publish every completed queued item to the owner-only private beta. Dot notifies Logen directly of each new playtest with the version, private link, concise evidence and alternate scenarios if useful. If privacy is uncertain, hold publication and flag it.

What enforces this:
- `.githooks/` stops a commit or a push that breaks these rules, for every agent.
- `.github/workflows/protocol.yml` checks every pull request, whoever made it.
- `.claude/settings.json` hooks also stop an overlapping edit before it is made, but only where Claude Code trusts the folder. Project threads on claude.ai do not run them.

## Branches and git

- Live game: `claude/project-thread-pqpt3y`. The Pages deploy runs only on that branch (and `main` if it ever exists).
- Work on the branch the task names. If none is named, use a new `claude/<topic>` branch off the live branch.
- Commit with clear messages. Push with `git push -u origin <branch>`.
- Open or update pull requests against the live branch. Never force-push or rewrite history on a branch someone else is using.
- Never push straight to the live branch. Only Logen can instruct you to deploy. Follow the live release rules in `CLAUDE.md`.

## Token and diff rules

- Minimal diffs. Change only what the task needs. Do not reformat files you are not changing.
- One gameplay feature per task. Do not rewrite `src/rider/rider.ts` to fix one issue.
- Read only the function you change, the functions it calls, and the `tuning.ts` constants it uses. Use `grep -n` to find them.
- Do not re-read a file you just edited.
- Skip heavy binary and audio files (see below). They are never needed to change code.
- Match labs to the change. Do not re-run a check if nothing it depends on has changed.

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

Before you change any of these, read the matching section of `docs/GAME_DETAILS.md` and the matching lab.

- Momentum physics: gravity, snow friction, drag, carving, landings, bails (`rider.ts`, `FEEL` in `tuning.ts`).
- Halfpipe and quarterpipe ride the true curved profile (`pipe.ts`). They never switch screen or camera mode.
- Rails and boxes: grinds start only after real contact, no snapping to the centre line, side hits never teleport (`rail:lab`).
- Touch controls: floating left stick (up tuck, down brake, diagonal skid), JUMP hold-to-charge with release to pop, ACTION stick (slide on the snow, both sticks in or out to butter, grab in the air), right side = camera look. Keyboard and gamepad must keep working too (`controls:lab`).
- Landscape phone layout, the ☰ menu (top right), and the settings screen with touch.
- Both trails work: the main mountain (`TestSlope`) and Alpine Park (`src/world/alpinePark.ts`, `alpine:lab`).
- Camera: whole rider in frame, centred behind the rider, low angle on long jumps.

## Verification

- `npm run build` before any commit that touches TypeScript.
- Match the lab to the change: `gear:lab` (outfits and boards, needs Chrome), `rail:lab` (rails, boxes, side hits), `controls:lab` (input), `physics:lab` (physics, also read the numbers), `terrain:lab` (landings, pipes, also read the numbers), `snowball:lab` (snow crashes, also read the numbers), `impact:lab` (trees, walls and rocks), `alpine:lab` (Alpine Park), `coins:lab` (trick scoring, best scores and friend links, coins, their save and shop purchases), `xp:lab` (XP, levels and their save, needs Chrome).
- Never report a test as passing unless you ran it in this session. Say what you did not run.
- Visual and phone changes need a browser check (`npm run dev`) or a real phone. Say which one is still untested.

## Reporting

- Open with the result, then what changed, what passed, and what still needs a phone or browser test.
- State the root cause before you change code for a bug.
- When you change controls, trails, rider or known problems, also update that section of `docs/GAME_DETAILS.md` in the same commit.
