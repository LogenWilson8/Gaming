# S1 stage 1, near and touchdown record: evidence

- Base and rollback: live 63eb3157df5fc3c7736d130cd0c7c90d79f2fc1b (`index-DEBWIfLj.js`). This change: `index-BrlC983g.js`, sha256 `f9e73d58f148f9b842c879f903934058b6b919bd62ad5d10c9f174f65ed5c02d`.
- Scope: `src/rider/rider.ts` (46 added lines, one of them a changed condition), five checks in `scripts/terrain-lab.ts`, test tooling in `scripts/contact/`, docs. No split step, no collision, trigger, takeoff guard, catch, grade, score or timing change.
- `near` holds the same value `grounded` had at each of the two places a rail or box catch is tested. `touchdown` is written just before `land()`, from the values `land()` is given. Nothing in the game reads it yet.

## Physics, new against live

| Check | Result |
| --- | --- |
| Physics steps, 11 suites | 856,006 of 856,006 the same |
| Contact events, same order and numbers | 10,348 of 10,348 |
| Landing and trick grades | same in every suite |
| Matrix cases (396, on desktop and phone terrain) | 792 of 792 |
| Record matches what `land()` was given | 2,806 of 2,806 landings |
| Recorder on against off | same in every suite |
| Self-test: one speed changed by 0.000001 m/s | noticed |
| 30 and 120 frames a second against 60 | same physics in all 396 cases |

The matrix has 15 new pipe cases, with six clean re-entries that use the P1a speed. Live was recorded again on this base before the edit.

## Stale records

`spawn` and `despawn` clear the record, so a new ride shows age -1 and zero speed. `count` never goes back, so a reader that keeps the last count cannot miss or repeat a landing. `terrain:lab` section 14 checks this, one record per landing, the age, and that the same objects are reused.

## Drawing, camera, sound and powder

Chromium emulation, 844×390 touch and 1280×720 keys, both trails. Each run goes in through Drop in, then plays eight rides with real touch or keys: turns, close spin, close flip, grab, rail, box, pipe, crash.

| Compared on each of 6,400 frames | Different |
| --- | --- |
| Game state and events | 0 |
| Camera | 0 |
| Every object and Hunter's skeleton | 0 |
| Powder, tracks, mesh and material values | 0 |
| Every sound call and its values | 0 |
| Text on the page | 0 |
| Finished pixels, 196 drawn frames | 0 |

No page errors. On Mountain Run the box ride passed the box without grinding, so the box check there is from the labs; Alpine's box and both rails were ridden. The same 0.000001 m/s self-test is noticed here too. `live-above-new-below.jpg` shows two matched frames, which are the same file byte for byte.

An early run did differ, while the machine was busy with other tests. The page clock had started before the game finished loading. The script now waits for loading, and the check then passed under the same load. Live against live also showed no difference.

## Labs and cost

- Build passed. Nine lab runs: 1,676 passed, 0 failed (5 new).
- Rider step in Node on a cloud CPU, six alternating runs of 60,000 steps with 666 landings: median 0.0107 to 0.0146 ms on live, 0.0114 to 0.0149 ms here. The ranges overlap, so no cost was measurable.
- An ordinary step adds one check and two assignments. The record is made once per rider. No new allocation in the step.

## Limits

- No real phone and no graphics card: feel, frame rate and hitches are not tested.
- The first 16 close-ground cases from the older S1 work are still missing. Sixteen new ones stand in for them.
- Close-ground landings look as they did before. Stages 2 and 3 are on hold.
