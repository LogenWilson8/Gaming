# Roll off supported low pipe tapers without a false jump

When the bottom of a taper ends under a rolling board, release to normal riding at the supported position. Keep the existing launch path if contact, angle, speed or jump state rules out a roll.

On the shallow end of a pipe wall, both wall angles must be under 0.08 rad. A downward ray has to confirm snow within 5 cm of the capsule rest height, normal y at least 0.9 and less than 0.5 m/s into or away from it. Registered solids, metal tops, charged jumps and banked pops are excluded. The old airborne path remains for taller edges and unsupported exits.

## Comparison with 9d4bdd0

1,920 tapered and full-height exit comparisons against #138. 332 forced air sequences became continuous rides. No new airborne sequence or bail. Taller-edge fixtures still went airborne.

Chromium touch emulation at 844×390, through Ride. Mountain Run’s low quarterpipe exit returned directly to snow on step 11. The baseline forced air from steps 11 through 20. Both high exits launched on step 29 at 10.479 m/s. Both trail menus and the portrait rotation prompt worked. The private comparison uses a one-time start position and speed after tapping Ride. A scripted input then drives the normal fixed-step simulation for these measurements.

| Live source | Feature |
| --- | --- |
| ![Before](before.webp) | ![After](after.webp) |

Build and 8 lab runs passed. Run `npm run terrain:lab` for the focused checks.

This covers low supported tapers. Steep walls, unsupported gaps and solid side impacts retain live behavior. No real-device results yet.
