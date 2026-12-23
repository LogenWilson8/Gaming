# Ride sound: evidence

- Base and rollback: live c7e760d1e55d4f7f84ae85a4b6c4cdb2ddcabfc4 (`index-BrlC983g.js`, sha256 `f9e73d58…c02d`, the file recorded for PR #115, built again here).
- This change: `index-CQAHMSd-.js`, sha256 `5a1e27de6ee158c43c151cec45a5620a87e3b524a204cbdf963753899d3dd345`. **Every browser result below uses this normal, unmodified build.**
- Scope: `src/audio/sound.ts`, and the sound calls in `src/main.ts`. No physics, trick, rider, camera, control, visual, FX or scoring code. `scripts/contact/browser.cjs` (test only) counts shared random numbers and waits for late finger moves.
- No audio files, no requests, no new packages.

## Random numbers

`Sound` has its own small generator. Live's sound drew from `Math.random`, the same stream the rider's windmill and the snow use.

| 6,400 frames each: 8 rides, two trails, touch and keys | Play and events | Camera | Scene | Powder | Text | 196 drawn pictures | Shared random calls |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Release with sound, against the same release with no Web Audio at all | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Release, against **live with only its sound isolated** (test copy of live) | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Release, against the **actual live build** | 0 | 0 | 4,748 | 4,570 | 0 | 63 | 6,400 |

Numbers are frames that differ. Row 1: turning the sound on changes nothing else, so the release's sound draws no shared random number. Row 2: with live's own sound kept out of that stream, every picture is the same. Row 3: input, physics, events and camera match the real live game. Only the random snow lands differently, because live's sound uses up shared numbers and this one does not. The `Sound` class alone also runs with `Math.random` set to throw.

## Lifecycle, real time, 19 checks in each of four setups: 76 of 76

| Check | Result |
| --- | --- |
| First tap (phone) or key (desktop) | nothing before it, running after it |
| Pause menu, mute, volume 0, hidden tab, main menu | silent, 0 loops connected, and the ride comes back |
| 500 rapid crash resets, the first 100 in one go | 24 real sources at most (4 loops and 20 one-shots, fading ones included), none left over |
| Building while full | the 100 in one go built 52 nodes, then nothing |
| Suspended by the system, 50 hits | 0 sources and 0 nodes made; the next tap or key resumes with no burst |
| Local music, a 1 kHz tone made in the test | plays on in the pause menu, through riding and a restart; follows mute and volume |
| Main menu and back in | silent, then heard again |
| Real jump, page errors, outside requests | pop and landing play, 0, 0 |

The main menu check found a fault in the first version: the menu stops the frame loop, which left loops connected at a very low level. Fixed.

## Same rides, before and after

Real touch or keys, stepped clock, offline renderer. Rider state is the same on all 7,440 frames, and every limit passed. "Live" here is the copy with its sound isolated. Full table: `metrics.txt`. Picture: `live-above-new-below.png`.

| Alpine, keys | Live | New |
| --- | --- | --- |
| Rail: strongest tone over the hiss | 4.9 dB | 8.0 dB |
| Rail, box: centre of the sound | 1,525, 1,384 Hz | 2,842, 1,358 Hz |
| Powder landing: centre of the sound | 365 Hz | 167 Hz |
| Pause menu | -23 dB | silent |

- Loudest pile-up at full volume: peak 0.98, 0 clipped samples. Live clips.
- A steady ride sets 0 sound parameters a frame (live: 5).

## Labs

Build passed. The nine lab runs (1,676 checks) passed on the first version of this phase. They were not run again: the correction only touches `sound.ts` and sound lines in `main.ts`, and no lab loads either file.

## Limits

- Nobody has listened to it. It was tuned from level and tone measurements. The breath on hard hits is off (`BREATH` in `sound.ts`).
- No real phone, Safari, headphones or speaker test. Suspension was tested in Chromium by suspending the audio, not with a real iOS call.
- With 20 one-shots already sounding, a new hit is dropped until one ends.
- Mountain Run's box ride misses the box, as on live. Alpine's box ride covers it.
