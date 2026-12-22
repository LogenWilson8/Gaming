# SEND IT — Claude Code Rules

## Always follow

1. `AGENT_GUIDE.md` — session protocol, branches, git, diffs, zero-allocation hot paths, protected features, labs, reporting.
2. `GAME_STATE.md` — 10 bullets: what is live, who is working on what, tests, outstanding work. Details are in `docs/GAME_DETAILS.md`.

Read both at the start of every session (`node scripts/protocol.mjs status` prints `GAME_STATE.md`). Update the 10 bullets after every completed implementation. Never work around a protocol hook (no `--no-verify`): fix what it names, or ask Logen. If this file and `AGENT_GUIDE.md` conflict, this file wins.

## Searching: skip heavy assets

Never open, grep or glob inside these; reference them by path only:

- `public/assets/rider/`, `public/assets/polyhaven/`, `public/icon-512.png`
- Any `.glb`, `.gltf`, `.bin`, `.hdr`, `.jpg`, `.jpeg`, `.png`, `.webp`, `.ktx2`
- Any `.mp3`, `.ogg`, `.wav`, `.m4a` (sound is Web Audio synthesis; no audio files ship)
- `node_modules/`, `dist/`, `.lab/`, `.git/`

Search with `grep -rn --exclude-dir={node_modules,dist,.lab,.git,assets} <pattern> src/` and read only the matching functions.

## File reads

- Always ask Logen before reading more than 3 files at once (in one step or one batch of calls).
- Do not re-read a file you just edited.

## Git

- Never commit, push or open a PR without Logen's explicit approval, after showing `git diff` and the real output of the lab you ran.
- Pushing to `main` or `claude/project-thread-pqpt3y` deploys to GitHub Pages.

## Context reminders

- Remind Logen to run `/compact` when context reaches about 50%.
- Remind Logen to run `/clear` after finishing each task.
