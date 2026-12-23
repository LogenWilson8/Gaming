# Coming soon, version and updates: evidence

- Base and rollback: live 19e77389d18d3f1252aad872fe59886b6ada2a9b.
- Interface only. Riding, scoring, coins, shop and saves have no changed code. No new package, request, stored data or image in the game.

## Checks

| What | Result |
| --- | --- |
| New build against live, side by side: 844×390 touch on Alpine Park, 1280×720 on Mountain Run, 568×320 touch on Mountain Run, 1024×768 on Alpine Park | 39 of 39 each |
| Everything already on the main menu | same place, size and tap area. The only pixels that change visibly are the new Updates button and the Coming soon row |
| Mountain Run's tap area on the smallest screen, 568×320 | unchanged |
| Tapping Racing or New trails | does nothing: no page load, no panel, no saved data |
| Updates tab | opens from the main menu and the pause menu, by tap, click, Enter and Space. Focus goes to the tab and back to the button |
| Tabs | left and right arrows, tap and click. Each tab names its panel for screen readers |
| Long list | scrolls with a finger and with the down arrow, last line readable, nothing runs off sideways |
| Shown version | matches `package.json` and git, and is the same after a reload |
| Friends, Settings and How to play panels | same layout and words as live |
| Shop | opens. Saved data is untouched |
| Same ride on both builds, with a pause in it | same time, speed, score and position |
| Trail picker, both ways, and a friend link with a score | the right trail loads, and the friend's score shows |
| Notch and home bar (simulated insets) | nothing is covered |
| Each line in the list | 16 of 16: its pull requests are merged into live, on that day in California |
| `controls:lab`, `coins:lab`, `gear:lab` | passed |

## Limits

- Not tested on a real phone or in Safari.
- The pictures show `Build 19e7738+`. The plus means a build with uncommitted changes. A build of a clean commit shows only the commit, checked in a separate clone.
- The version is still 0.1.0, because nobody has ever changed it. The build is what tells two releases apart.

Pictures: `phone.jpg`, `desktop.jpg`.
