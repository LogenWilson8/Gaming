### Phase 4 private beta — proximity stopwatch

On Mountain Run, start at slope z 67.8 m and 16 m/s. Coast two steps, load JUMP for 25, release with up for 18 and neutralise. The approach and clearance are real. The clock counts 16 fixed steps (0.27 s). Remove the stick input and the clock stays off. A 180 past the first Alpine marker also qualifies.

The timer observes the rider once per 60 Hz physics step. It runs during rotation or a grab at 6 m/s or faster, with the helmet inverted within 90 cm of snow or the capsule within 1.5 m of a solid. Snow uses the existing conservative helmet and lean envelope and excludes grabbed flights. An award needs three consecutive ticks, a gap that closes and reopens by 30 cm, a flight of at least 0.7 s and a clean or perfect landing. A 5 cm safety margin, contact and rail checks guard against overlapping geometry. Timed passes never combine. A new collider cannot complete the previous pass.

Each tick contributes 2 raised to the power of minus clearance in metres divided by 0.25. A 25 cm reduction doubles its value. The largest uninterrupted confirmed sum W earns an extra (1 − exp(−W/8)) share of graded, repeat-adjusted spin, flip and grab points. That gives a 2× ceiling before a further 0.6 decay per paid encounter of that kind. No airtime, ground, grind or combo multiplication. A later crash can still lose the ordinary combo.

Skill points are a separate, run-only beta total. The original v4 tier, line score, PB, friend links, coins and XP stay on the old calculation. No save migration. A future decision to mix skill into the main score would require a new comparison version.

Run `npm exec -- rolldown scripts/proximity-lab.ts -d .lab -p node -f esm && node .lab/proximity-lab.js` and `npm run alpine:lab`. Compare `docs/proximity-watch/before.png`, `after.png` and `landing.png`. The private replay supplies scripted controls after Ride. Practice only places the rider on approach.
