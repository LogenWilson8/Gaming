# Menus on a phone held upright (PWA2)

Base and rollback: live 5475623d3cd58ab63ebc20c20e5dec2ac1f866ba. Limits were frozen before the first change. Pictures: `before-after.jpg` (Chromium with touch, 390×844 with a notch, and 844×390).

## What changes

- Live covers everything with the turn-your-phone screen while a phone is upright. Now the main menu, Stats, Settings, Shop, Updates and help work that way too.
- RIDE upright doesn't start the run. It shows the turn-your-phone screen with a way back to the menu, and turning the phone starts the run.
- Upright during a ride: the turn-your-phone screen, as on live.
- Only RIDE asks Android for full screen and landscape, no other tap does (`src/ui/sideways.ts`). Back on the turn screen and the return to the main menu let the screen turn freely again, also when the phone answers late.
- The manifest no longer names an orientation. Name, short name, start address, display, colours and icons are the same, and there was no `id`, so an installed app keeps its identity and its saves. Left out instead of `any`, because `any` is reported to ignore the phone's own rotation lock on Android.
- Coming back to the menu with jump held (Back, or Main menu in a ride) doesn't start or ask again until it is let go.
- The shop's sheet comes from the bottom, and its camera keeps Hunter in the part above.

## Checks, release builds in Chromium

- Upright at 320×568, 360×740, 390×844 and 430×932 with a notch and home bar, and 768×1024, both trails: 116 checks pass at each size. Every page opens, scrolls to its end and closes by touch. Every button is on screen, clear of the notch, not covered and at least 44 px high (Reset controls keeps live's 32 px). Nothing scrolls sideways. No text under 13 px, apart from the shop's 12.5 px note, as on live.
- The same checks turn the phone on open pages, go back from the turn screen, start the run by turning (once, clock at zero), turn upright during the ride, and return to the menu.
- Sideways at 844×390 with touch, 1280×720 and an upright window of 700×1000 on a computer: 10 screens each, the ride and the pause menu included. The same as live, apart from the Updates page (build line, and the new line for PR 129). The top row's text can differ by at most 11 of 255 on its edges, which live also does from one run to the next.
- The iPhone app fix (PR 129): `src/ui/viewport.ts` is unchanged. Its checks and all of its edge cases pass, 387 in all. Two of its Android checks expected the first tap in the menu to lock the screen; they now expect nothing from a tap and one ask from RIDE.
- No draw calls with the menu open, as on live. No new picture, font or dependency.

## Android rotation, played by a stand-in

A stand-in in the page plays the phone: how it is held, its own rotation, full screen and the lock, by the rules of the Screen Orientation standard. 142 checks pass:

- Installed app and browser tab: opens upright, turns both ways in the menus with no ask from any page, RIDE upright and sideways (one ask, one start, held sideways in the ride), main menu (free again, upright with the phone).
- Late answers, also ones granted after Back, and full screen that answers late: never locked in the menu, one start for RIDE, Back, RIDE.
- Lock refused, throwing, never answering, or missing, no `unlock`, `unlock` throwing, no `screen.orientation`, full screen refused: no error, turning the phone by hand starts the run once.
- Gamepad jump held: one ask in 60 pictures, nothing after Back or a turn until it is let go and pressed again, and no hop at the start.

The same checks fail on the first version in the places this corrects.

## Labs

All pass: physics 60, terrain 69, rail 422, controls 89, snowball 503, alpine 126, impact 168, coins 356, gear 17, xp 234, and alpine, impact and xp with `TOUCH=1`. Type check and build pass.

`coins:lab` failed 1 of 356 checks in its first run (saves "unavailable" while several tabs buy and finish runs), then passed 4 of 4. Live passed 8 of 8. The programs it runs are byte for byte the same as live's, so this change can't be the cause: the check itself is unsteady.

## Not tested

A real iPhone or Android phone, and Safari. The rotation of an installed app is only played here, not proven. By Chrome's documentation an installed Android app checks its manifest about once a day and takes the new one later (app closed, charging, on Wi-Fi), so an app installed before this may stay sideways in the menus until then.
