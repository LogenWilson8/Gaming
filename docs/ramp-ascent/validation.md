# Ramp ascent and lip contact • local review
Base 7ff66210fee49265793aa0a7b9c75946eff8726b, codex/ramp-ascent-continuity. All changes are uncommitted. No changes to gravity, drag, snow friction, rail catches, controls, camera, input buffering, jump strengths, trail geometry or the previous Alpine exit region.

## What happened
On touch terrain at game spawn z=3.95 (5 cm uphill from the default), tuck, hold for 42 ticks, then pop near ramp u=2.02 m. The ascent-only trial reached that release at tick 410 instead of 412. At tick 443, 0.55 s after the trial pop, the centre ray hit snow collider 55 at 1.60904 m, inside the 1.65 m query. The live path was 2.50 cm farther along the ramp after the same 33 ticks and the equivalent ray hit at 1.65875 m, just outside the query. The trial saw the back-face normal (0,0.416566,0.909106). Projecting the hit onto the infinite plane gave an apparent gap of 0.11199 m, under 0.18 m. Rapier contactCollider instead measured 0.64565 m capsule clearance from the finite mesh, with no solver contact. Seventeen vertical samples along the animated board centreline had minimum clearance 0.77355 m. These are board pose samples, not a second collider. The capsule was separating at 12.649 m/s. Pop grace and coyote had both expired, pitch was zero. See trace1.jsonl for collider handles as integer bit patterns, normals, quaternion, board samples and exact phase order.

The erroneous ground test invoked land with zero impact. The landing left velocity intact. ridePhysics projected (0,-1.4225,14.5654) onto the back face, yielding (0,-6.4790,3.5188) before drag and world.step. Only later did the diverted rider run into the base of the transition. This was a false state change before the solver, separate from truncated steps on the approach. The guard requires an airborne snow probe, vertical ray beyond the normal foot reach, velocity away from that face and a forward pass within the existing registered lip bounds. Rapier still resolves actual contacts. With the combined patch tick 443 stays in air. At 146 ticks after launch speed is 19.598 m/s vs live 19.636 and ascent-only 0.106.

## Evidence
- trace1.jsonl compares live and ascent-only. case21.jsonl shows the combined change on the same touch setup. The final summary object's land field in these extended traces is the last sample at +146 ticks. extra0/1 are ground probe events from live bracketing releases. The eight far-shifted first contacts in the matched tests all correspond to separating faces with positive physical clearance. Other real approaching contacts still land.
- grid0/1 hold an initial diagnostic guard experiment and the live control. replay0/1 use the final implementation. These are controlled fixtures. They initialize launch position from the failing replay with along-slope offsets from −24 to +24 cm, forward speed from −0.5 to +0.5 m/s relative to 14.985 m/s, both headings and both meshes. The early diagnostic reversed yaw at launch. The final switch replay starts switch. All 140 final replays have one pop, one landing beyond the lip and speed over 15 m/s at +130 ticks. No fixture initialization code enters the game.
- equal20/21 and ../match/match0/1 compare 96 paired releases at identical ramp distance, world height, incoming speed and vertical speed, with 42 ticks of charge. A controlled fixture initializes the candidate at the live state for the release only, reconstructing forward speed from total and vertical speed on this straight line. Lateral offset and normal history stay natural. Early, middle and near-lip targets use both bracketing ticks. Rise is measured from takeoff. First contact means the first grounded tick, even if it is a false contact on live. No interpolated contact counts.
- natural0/1 show the untweaked approaches with charge durations of 42 and 18 steps, 8- and 9-tick late releases. The clock row here repeats that variant's own lip tick, not a cross-variant time comparison. Separate earlier fixed-time comparisons are in ../match/match0/1. Regular, switch, coast and tuck cover both trails. Holding a charge can change timing relative to an uncharged descent.
- all0/1 and ../ascent/live0/1 give 102 natural runs of the real game physics across all registered kickers. A short step is under 90% of speed divided by 60 on the ramp while grounded and riding. No change to final rider state or pop count. These approaches arrive at different times and can carry different velocities. They are not identical-arc tests. In particular, a desktop Alpine mid-ramp release 5 mm apart had 0.413 m/s different incoming vertical motion, 10 cm more rise and 1.08 m more travel before first contact. Mountain Run's first tucked near-lip pair 6.5 mm apart gained 6.6 cm and 1.07 m. A desktop hip coast landed 2.29 m farther along. The same time-based inputs can now miss a lip. See metrics.json and natural.txt.
- CPU elapsed wall time brackets the world step including the trail dispatch and CCD budget adjustment. Four warm-up pairs then 16 alternating measured pairs per trail/mesh/input (coast or tuck). Samples in timing0/1 are ns converted from performance.now, not ns precision. Compare median, p95, p99 and maxima in metrics.txt. This uses the same candidate rider and the live vs candidate world-step dispatch to isolate ascent overhead. The air-only guard is not part of these grounded measurements. Node 24, cloud AMD EPYC, no browser or other lab workload during measurement. No claim about phone FPS.
- Browser capture uses Space or a touch Drop in through the Alpine menu, then coasts. Low quality, requestAnimationFrame at controlled 60 Hz with camera and input updating each tick, draws only at selected screenshots. Positions at the same time diverge as the stalls disappear. Views use the default spawn. The off-default charged failure is in the physics replays, not these screenshots. No physical phone tested.

## Reproduction
Keep sibling directories Gaming (patched), rampbase (clean 7ff6621), ascent, match and lip (analysis). Install dependencies in each checkout. From Gaming apply the supplied diff on a fresh feature branch if needed. Run node scripts/protocol.mjs status, npm run build, npm run alpine:lab, TOUCH=1 npm run alpine:lab and bash ../lip/labs.sh. The labs directory has all captured logs. No repo writes by these external probes.

From lip, with paths set up once under a clean analysis directory, run

    mkdir -p scripts
    ln -s ../Gaming/node_modules node_modules
    ln -s ../Gaming/src src
    ln -s ../Gaming/src updated
    ln -s ../rampbase/src oldsrc
    ln -s Gaming ../candidate
    bash compile actualcase case2
    bash compile actualgrid replay
    bash compile equal equal2
    bash compile matched natural
    bash reg.sh
    bash cpu.sh
    python metrics.py
    python finalcheck.py
    python naturalcheck.py
    python broad.py all

The candidate directory in the original experiment was an isolated copy with the same production files. The instrumented baseline scripts in baseline-tools run separately with src pointing to the live source and the prefix from the live Alpine lab. Copy them into a separate sibling analysis directory, with scripts and node_modules as above and src pointing to ../rampbase/src. Change ../Gaming to ../rampbase in run.sh and more.sh, then bash run.sh trace and bash more.sh extra. To generate grid control replace cat lip with cat grid in run.sh in that analysis directory and run bash run.sh grid. The raw match and ascent controls are included. To regenerate those earlier controls, in match link src to ../rampbase/src and node_modules to ../Gaming/node_modules, make a scripts directory, change ../Gaming to ../rampbase in run.sh and run bash run.sh. For the ascent control run bash ../ascent/run live from a clean rampbase with dependencies. This last script temporarily creates scripts/approach.ts and moves it back out after bundling. Use a clean checkout without that file.
For screenshots start npm run dev -- --port 5180 in rampbase and npm run dev -- --port 5173 in Gaming. With Python Playwright and /usr/bin/chromium, run python capture.py before and python capture.py after from lip/views and python report.py from lip.

## Proposed PR
Finish ramp travel and reject false back-face landings near kicker lips.

Agent: Astra (Codex)
Tests: Production build and 1,478 lab checks passed. Includes first-ascent and early-pop regressions on both Alpine meshes. Review local measurements and logs.
Browser emulation: Chromium desktop Space and touch Drop in. See matched views, indexed at 14, 32 and 44 ticks.
Real device: Not tested on iPhone.
Visual change: More continuous travel up registered ramps. No art edits.
Outstanding: Independent Dot review. Verify natural takeoff and timing changes with Logen. No permission to commit, publish or deploy in this task.
