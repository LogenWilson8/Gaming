# Interface theme: checks

Before is live 4d7315f. After is this change on top of it (`index-Ce2CdCUU.js`, `index-C1YTIcw2.css`). Chromium emulation with software rendering (no GPU), Medium graphics, same rider position and random seed. Trick, combo and result numbers in the pictures are staged through the game's own trick and results code. Pressed buttons and the close call text are set directly. Names are placeholders.

- Pictures: `844x390`, `932x430` and `1280x720`, each `-before` and `-after`, both trails, sun and shade. `tags-*` show every trick tag and the pressed buttons. The loading and rotate screens share one picture.
- Raw logs: `labs.txt` and `browser.txt`.
- Riding controls: JUMP, GRAB, DRIFT, speed and the menu button have the same boxes as live at Compact, Standard and Large, in all three sizes.
- Moved or resized on purpose: tabs are 1.5 px wider, Reset controls grew from 22 to 32 px high, and the score plate is shorter when there is no combo.
- Main menu: art and layout unchanged. The only computed difference is an inherited text color on boxes that draw no text.
- Cost: draw calls and triangles are the same. Style, layout and script time per frame are level with live. The 3D drawing was skipped for that timing, so it is not a game frame rate.
- Contrast: cream on the dark plates is 8.4:1 over pure white. Touch button text is 4.9:1 at full opacity. Lower opacity settings reduce it.
- Same as live: the close call message can cover a trick tag that has been moved to the top of a phone screen.

Not verified: a real iPhone, Safari rendering, a physical controller (a simulated one was used), notch safe areas, and frame rate on a GPU.
