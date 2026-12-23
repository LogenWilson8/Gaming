# Sound tests

Test tooling only; none of it ships in the game. Results: `docs/ride-sound/`. All of it needs Playwright's Chromium, and `metrics.py` needs numpy (and Pillow for pictures). Every script takes the normal, unmodified build of the game.

- `live.cjs <dist> <phone|desktop> <run|alpine>`: real time: first tap or key, pause, mute, volume, hidden tab, rapid resets, suspend and resume, music, main menu, a real jump.
- `capture.cjs <dist> <phone|desktop> <run|alpine> <out folder>`: rides the game with real touch or keys on a stepped clock, and records what it plays through an offline renderer. Writes a WAV and every frame's rider state. It fixes the clock `Sound` takes its seed from, so the same build gives the same samples.
- `metrics.py <live folder> <new folder> [pictures folder]`: checks both captures rode the same line, compares level and tone, applies the limits, draws spectrograms.
- `stress.cjs <game folder with node_modules> [live]`: the `Sound` class alone: loudest pile-up, voice limit, cost, and an error if it touches `Math.random`.
- `../contact/browser.cjs <A> <B> ...`: gameplay, camera, scene, powder, text, pixels and the count of shared random numbers. With `SILENT=1` build B gets no Web Audio, so giving it the same build twice shows whether sound changes anything else.

Builds up to c7e760d drew the sound's random numbers from `Math.random`, so a different number of sounds shifts their snow. For an exact picture comparison with one of those, make a scratch copy with only its sound isolated:
`sed -i 's/Math\.random()/(globalThis as any).__sr()/g' src/audio/sound.ts`. Never do this to the new build.
