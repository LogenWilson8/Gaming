# SEND IT roadmap

SEND IT is a stylized 3D arcade snowboarding game. Snowboarding only: no skiing or other sports.

**Priority rule:** the snowboard movement system, camera, jumping, trick mechanics and landing physics come before menus, progression systems or extra environments.

## Phase 1: core riding (current)

Also done: a realism pass (carve tracks, snow spray, edge-angle physics, carving body movement, sky lighting, snow sparkle, bloom), landscape-first phone layout, and a first graphics pass (sky, lighting, textured snow, forested valley, peaks, falling snow, snowboarder model). Graphics target is an A- look; more polish lands alongside each step.

### Step 1: Foundation and test slope ✅
- Project setup: TypeScript, Three.js, Rapier, Vite
- Grey-box test mountain: three kickers (small, medium, big), two rails, two boxes, a short halfpipe, flat runout
- Placeholder physics rider and follow camera to check the course
- Runs on computer and phone; published to GitHub Pages; installable to the home screen

### Step 2: Riding feel and camera ✅
- Snowboard movement: carving, edge grip, momentum, speed, braking, believable turning
- Smooth chase camera that reads speed and handles air
- Controls for keyboard, gamepad and phone touch

### Step 3: Air, tricks and landings ✅
- Ollie and jump pop, airtime control
- Spins, flips, grabs, rail and box grinds, halfpipe airs
- Landing physics: clean, sketchy or bail

### Step 4: Scoring and a first playable run
- Trick scoring with combos, multipliers and landing bonuses
- One Slopestyle-style run, start to finish

## Phase 2: disciplines

Big Air, Slopestyle, Downhill, Freeride and Halfpipe, each with its own course and scoring rules.

## Phase 3: the mountain

A connected mountain with distinct snowboarding environments, events and challenges, equipment unlocks, character customization, menus and progression, built for replayability.
