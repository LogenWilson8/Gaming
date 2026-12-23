# Feedback link: evidence

- Base and rollback: live 149e289fb81a302699bd2352d31ba2824b4f6272.
- A plain link on the results sheet, and three new lines in the Updates list. Riding, scoring, coins, shop and saves have no changed code. No new package or stored data.

## Checks

New build against live, side by side, with a whole run finished on each: 844×390 touch on Alpine Park, 568×320 touch and 1280×720 on Mountain Run, 1024×768 on Alpine Park. 15 of 15 each.

| What | Result |
| --- | --- |
| Results sheet | same size, words, numbers and button places as live, also with a friend's score to beat |
| Give feedback | in view without scrolling on every size, 97×44 tap area, clear of the heading |
| Address | only `trail` and `version`, for example `?trail=Alpine+Park&version=0.1.0-149e289` |
| Before a tap | nothing is asked of the feedback site |
| After a tap | the real form opens in a new tab with the trail picked and an empty message. It gets no link back to the game and no referrer. Nothing is sent |
| Closing the form and coming back a minute and a half later | same results, coins paid once |
| Opening it twice more, once with Enter | the run does not restart, results stay, coins paid once |
| Share score, Ride again, Enter to restart | as before. The shared link is the same as live |
| Reload | the coins are the same |
| Updates list | 19 of 19 lines: pull requests merged into live, on that day in California |
| `coins:lab`, `controls:lab` | 261 of 261, and all passed |

One marked test message was sent by hand from the real form with `version=test`, starting `[INTERNAL QA TEST]`. The form accepted it (201).

## Limits

- Not tested on a real phone or in Safari. How a home screen app shows the new tab is up to the phone.
- The form accepted `version=test`. A real build name such as `0.1.0-149e289` was not sent, so the first real message should be checked for it.
- The pictures show a `+` after the build because the work was not committed yet.

Pictures: `results.jpg`.
