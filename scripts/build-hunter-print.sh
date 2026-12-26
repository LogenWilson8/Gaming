#!/bin/sh
# Private review only. Build the regular wardrobe alongside a second, removable
# glTF. Both bodies reuse the starter skeleton and the existing gear slots.
set -eu
VITE_HUNTER_PRINT=1 npm run build
HUNTER_VARIANT=print HUNTER_OUTPUT=dist/assets/rider/hunter-print.glb \
  blender -b --python-exit-code 1 -P scripts/hunter.py
test -s dist/assets/rider/hunter-print.glb
