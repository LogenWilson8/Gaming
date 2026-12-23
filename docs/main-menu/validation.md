# M1 main menu rework: evidence

- Base: live ca939369f903a1b20f2558e9ddf2c88c727dc6df (PR #108 included, untouched). Rollback is the same commit.
- Captures: same build settings, size, trail and seed, twice the pixel density, software GPU. `*-before.jpg` is live, `*-after.jpg` is this change.
- `browser.txt`: 223 checks on real taps, clicks, keys and a simulated gamepad. `labs.txt`: nine lab runs, 1,544 checks.
- Ride check: 18 ride, pause, settings, trick and results captures (844×390 and 1280×720) against live. Every one matched pixel for pixel in at least one of two runs. In the other run the 18 px tip of the trick tag, caught mid-animation, varied in up to three of them; two runs of live vary the same way.
- Art loaded by the menu: 233 KB of WebP plus a 32 KB SVG (13 KB zipped), against 318 KB before.
- Contrast, worst case: quiet text 4.5:1, main text 10.9:1, RIDE 9.5:1.
- Emulated notch (47 px sides, 21 px bottom), 1024×768 and 2560×1080 looked at by eye.
- Not tested: a real phone, Safari, and real frame rate of the slide into the ride.
