# iPhone app: navy strip and taps in the wrong place

Base and rollback: live d94d448385dfc6452582ff11117e2acdbe614a1e. Not tested on a real iPhone.

## Cause

- The strip is the page's own navy, 100 of 707 px in the reported screenshot. On a 440 point high iPhone screen that is 62 points.
- This matches WebKit bug 322083 (open): an installed app that turns from portrait to landscape keeps the portrait status bar's height above the page. Reported there: `clientHeight` short by exactly that height, `scrollY` and `visualViewport.pageTop` negative by the same amount, taps off by about as much, and the same after coming back from the background. `position: fixed` parts are still drawn in the right place.
- In the game the canvas was the only visible part that was not `position: fixed`. That is why the mountain moved down and the buttons, menu and results sheet did not.
- The link to that bug is an inference from the matching picture and numbers. Nothing was read on the affected phone.

## Change

- The canvas is `position: fixed` like everything above it, so the page can move without it.
- Renderer, camera, post effects, trick tags and the touch halves use the canvas's own size. A `ResizeObserver` follows it and the next frame resizes, so there is no blank frame and no 350 ms guess after a turn. While the canvas has no size, the last one is kept.
- `src/ui/viewport.ts`: an installed iPhone app that reports the bad state rewrites its viewport tag for 50 ms, the way out reported in the bug (cleared 5 of 5 there, on another iPhone model). At most three tries for each turn or return. Nothing runs in Safari, on Android or on a computer.
- Held buttons are let go only when the picture's size really changes, not on every `resize` event, and their pointer capture is released.
- An installed app no longer asks for full screen on the first tap. Android in the browser still does, and still locks landscape.

## Checks

Release builds in Chromium with the bug's reported numbers copied into the page (a model, not iOS). `bad state` means the page pushed down by the portrait inset, taps landing that much too high.

| Check | Live | Here |
| --- | --- | --- |
| Bad state at 956×440: picture covers the screen | 62 px strip | covers it |
| After a turn, and after coming back: page put back, tap opens Settings | no | yes |
| Stick held with JUMP, GRAB or DRIFT, three button sizes, through a repeated `resize` | all let go | all held |
| First tap in an installed app asks for full screen | yes | no |

- 956×440, 932×430 and 844×390 with the notch on each side, and 568×320: 52 of 52 each. Menu, Stats, Settings, Updates, Shop, pause, results, several fingers, a really smaller screen, portrait and back. 844×390 also with reduced motion.
- Safari, Android in the browser, Android installed, a computer, and an iPhone that does not respond to the repair (gives up, still no strip): 21 of 21.
- A canvas without width, height or both for half a second: the camera's numbers stay valid (on live they don't until the size returns), nothing is resized and the picture is whole after.
- 48 repeated turn, resize, visibility and page events: a healthy page is never rewritten or resized, a bad one is rewritten once. Frozen for 1.5 s in the middle of the rewrite: the tag is back on return. Hidden: left alone until the return.
- Four fingers held through repeated events stay held. After a real size change, or after leaving the app, nothing is held and no pointer capture is left. All four work again at once.
- One browser profile with 700 coins earned, two bought items worn, 24 XP runs and changed settings: live, here with turns and the bad state, browser closed and opened, then live again. Every stored byte is the same. Manifest and icons are the live files.
- Healthy screens on both trails: riding on phone and computer, the phone menu and the computer results give the same pixels as live. The computer menu differs in up to 581 faint pixels (8 of 255 at most), and live differs from itself there in the same way.
- WebKitGTK 2.52.6 on Linux: starts, the picture fits, stays put when the page is pushed down, follows a resized window, and a press survives a repeated `resize`.
- All labs pass.

## Frame time

Phone Medium at 844×390, Alpine Park, the same seeded ride in both, 360 drawn frames each, builds in turn. This is a software GPU (SwiftShader), so it compares the two builds and says nothing about frame rate on a phone.

| | Live | Here |
| --- | --- | --- |
| Drawn frame, p50 / p95 | 292.5 / 297.1 ms | 292.5 / 298.1 ms |
| Script only, p50 / p95 | 1.1 / 1.6 ms | 1.1 / 1.5 ms |
| First three frames after a size change, p50 / p95 | 258.3 / 268.4 ms | 255.9 / 272.4 ms |
| Picture resized for one turn | 3 times | once |
| Picture resized by 5 repeated `resize` and 2 turn events | 7 times | never |

Medium on a phone has no post effects, so nothing to resize there. On a computer at High the effects are resized with the picture: twice for a real change in both, and for the repeated events twice on live and never here.
