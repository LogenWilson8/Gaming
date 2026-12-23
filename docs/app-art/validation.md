# Share picture and app icons: evidence

- Base and rollback: live 3807cc804d4a95d8e3ac0e0ba3213300291615cd. The built script and stylesheet are byte for byte the live ones: `index-C36OI59s.js` (sha256 `77c0e575e881697c40dc781b4e547f31f829d6e5bc4c96a4c638632cc293f2d5`) and `index-CnMNheir.css` (`8cfbb47614d3211f27a2ca23b85d12cf5e8ad9e89ff4957883eba4071d7d99cf`).
- Only pictures, the page's `<head>`, the manifest's icon list and docs changed. There is no new code, package, request or stored data.

## The art

| File | Size | Weight | Was |
| --- | --- | --- | --- |
| `share-v1.jpg` | 1200×630 | 119 KB | no picture |
| `icon-512.png` | 512×512 | 74 KB | 474 KB, old orange art |
| `icon-192.png` | 192×192 | 16 KB | 75 KB, old orange art |
| `apple-touch-icon.png` | 180×180 | 14 KB | the 192 icon |

- The rider is the approved menu drawing `flip2.webp`, only made larger. The lettering uses the menu's own letter shapes, pencil grain and second print. The slab and the map lines are the menu's too. Nothing shows the game screen.
- The icon is the menu's S over the torn slab. The pencil rider was tried first and turned to grey noise below about 64 px.
- The S reaches 36.9% of the icon's width from the centre. Phones may crop to 40%, so no crop touches it. The slab runs off both edges on purpose. No icon has transparency.

## Checks

| What | Result |
| --- | --- |
| Page checks, live and new in turn on one address, at 844×390 and 1280×720 | 32 of 32 |
| Main menu picture, page text and title | identical to live, every pixel |
| Settings, scores, wallet, purchases and worn gear saved by live | unchanged in the new build, and the gear is on |
| Installed app identity, start address, full screen and landscape (Chrome 159) | the same as live. No manifest errors |
| Service workers and caches | none, as before |
| Shop and RIDE from the menu | open and start, no errors, no other hosts |
| The game itself | never downloads the share picture |
| Preview tags in the built page | absolute picture address, the size matches the file, large card, alt text |
| A friend link (`?beat=...`) | keeps its address and still sets the score to beat |

## Pictures

- `icons.jpg`: live and new icons, in the usual crops and down to 16 px.
- `share.jpg`: the share picture down to 120 px. The "before" box is a drawing of an empty preview, not a screenshot of an app.

## Limits

- No messaging app has fetched the preview. The picture's address works only once this is live, so that needs a check after the deploy.
- Apps that crop previews to a square cut off the S and part of the rider.
- Browser emulation only. Not tested on a real iPhone or Android home screen. A game already on a home screen may keep its old icon. Do not remove it to get the new one: on an iPhone, that can delete the coins and gear saved in it.
