# SEND IT · Mountain light

Compared with live `edbe909084d44713b18e0430b97e1956c6631bda` (#136). The production builds ran from the game’s own menu in Chromium with WebGL 2. Each pair has the same rider position, camera, field of view, graphics tier and viewport. The camera was locked for comparison using the existing test hooks. The rider and HUD are in the frame. Clouds drift with render time.

| View | Before | After |
| --- | --- | --- |
| Mountain Run · touch Medium | ![Original view down Mountain Run](before-run.webp) | ![Side light and valley shadows](after-run.webp) |
| Rail · touch Medium | ![Original approach to steel rail](before-rail.webp) | ![Revised rail approach](after-rail.webp) |
| Alpine Park · touch Medium | ![Original approach to jump lip](before-jump.webp) | ![Revised jump approach](after-jump.webp) |
| Mountain Run · desktop High | ![Original desktop view](before-desktop.webp) | ![Revised desktop view](after-desktop.webp) |

In the original 844×390 lossless captures, the local luminance contrast ratio rose from 2.22 to 2.59 at the Alpine lip and eased from 4.10 to 3.87 at the thin rail. Check that rail in motion on iPhone. These are spot checks. For each column in a feature window, use its darkest pixel and the snow ten pixels below it, then compare median linear luminances as (snow + 0.05) / (feature + 0.05). Rail window x 391–409, y 169–190. Lip window x 310–394, y 140–148.

## What changed

The same sun lights the sky, terrain, snow and rider. Distant terrain samples the existing polar grid towards the sun at load. One extra float per mountain vertex attenuates direct light where a ridge blocks the sun. Sky light still reaches those faces. The haze is blended before tone mapping on both render paths and leaves the first 55 m clear.

The existing snow normal map stores a broad wind pattern in alpha. A rotated read breaks up the repetition of the groomer passes without adding a texture fetch. The far sky draws after opaque terrain. No new render target, pass, gameplay-loop allocation or collision geometry was added.

| Tier | Phone | Desktop |
| --- | --- | --- |
| Low | Direct, contact shadow | Direct, contact shadow |
| Medium | Direct, 1024 shadow map, no tree shadow pass | 2048 shadows with trees, bloom |
| High | 2048 shadows with trees, bloom, no AO | 4096 shadows with trees, bloom, half-resolution AO and SMAA |

Auto still starts on Medium for touch and High on desktop. The softer bloom stays on the existing postprocessing tiers. The existing close-call vignette and camera speed response stay as shipped. Speed smear stays off to keep the edges of jumps and rails sharp.

## Snow cover

The requested 8% is relative to the original snow-covered area on the surrounding mountain mesh. For each triangle, subdivide each edge into five, evaluate the snow fraction (one minus the shader’s cliff blend) at the 25 subtriangle centroids and weight by true 3D surface area. Sample the procedural relief with bilinear filtering at mip level zero. This estimates material coverage independent of the camera, before visibility, lighting or screen-space filtering. The bias is calibrated separately for the two grids.

| Terrain | Baseline | Candidate | Relative change |
| --- | ---: | ---: | ---: |
| Mountain Run, touch | 59.19% | 63.86% | +7.89% |
| Alpine Park, touch | 58.53% | 63.26% | +8.08% |
| Mountain Run, desktop | 54.06% | 58.31% | +7.87% |
| Alpine Park, desktop | 53.40% | 57.72% | +8.10% |

## Render cost

Chromium used ANGLE Vulkan SwiftShader on the CPU. The values below include software rasterization and a synchronous one-pixel readback for frame pacing. They cannot estimate iPhone or hardware GPU frame rate. For a paired sample, start Mountain Run, tap RIDE, then use the existing paused test hook to restart and advance 0.5 s tucked. Use slope coordinates (0.29, 1.02, 0.6) looking at (0, 1.28, 5.1) with 60° vertical FOV. Use DPR and render scale 1. Time renderer or composer draws with `EXT_disjoint_timer_query_webgl2` and measure elapsed wall time between completed frames after four warm-up frames and two discarded queries. Runs were sequential. No disjoint events or GL errors.

| View | Frames | GPU query median / p95 ms | Frame median / p95 ms | Calls | Triangles |
| --- | ---: | ---: | ---: | ---: | ---: |
| Touch 844×390 Medium · before | 18 | 1,049.3 / 1,600.7 | 1,056.2 / 1,609.0 | 175–176 | 758,086–758,088 |
| Touch 844×390 Medium · after | 18 | 2,480.4 / 6,802.3 | 2,534.4 / 6,822.8 | 174–175 | 756,646–756,648 |
| Desktop 1280×720 High · before | 10 | 2,802.3 / 3,204.8 | 2,840.3 / 3,215.6 | 234 | 1,215,261 |
| Desktop 1280×720 High · after | 10 | 2,664.7 / 3,241.2 | 2,709.4 / 3,284.0 | 230–231 | 1,211,341–1,211,343 |

The first touch comparison showed a large slowdown. I therefore kept both builds loaded, suspended the inactive renderer and measured eight blocks in the order candidate, baseline, baseline, candidate, baseline, candidate, candidate, baseline. Each block discarded the first two queries and timed five draws. The separate menu test was ending during the first candidate block.

| Alternating touch Medium | Frames | GPU query median / p95 ms | Frame median / p95 ms | Calls | Triangles |
| --- | ---: | ---: | ---: | ---: | ---: |
| Before | 20 | 1,779.8 / 2,422.6 | 1,794.8 / 2,430.5 | 175–176 | 758,086–758,088 |
| After | 20 | 1,244.8 / 2,873.3 | 1,255.9 / 2,879.1 | 174–175 | 756,646–756,648 |

These are short, fixed-view rendering samples. Timing includes host scheduling noise. This check excludes the one-time terrain bake. Phone acceptance still needs sustained riding, real touch response and a 16.7 ms frame budget on hardware.

## Checks and rollback

- Build, terrain, rail and both Alpine Park labs (default and TOUCH=1) passed.
- Browser emulation used the actual RIDE button, the real trail loader and release bundles on both trails. Removed the locked camera and checked forward motion after each capture.
- On the candidate, switching through Low, Medium and High on both browser profiles produced forward motion and no GL errors. The development server check selected Alpine Park at 390×844, tapped RIDE, emulated rotation to 844×390 and confirmed a moving rider.
- Real device testing remains open. On iPhone, check Auto and Medium through the trees, the first jump and a rail approach on both trails. Look for shimmer, detached shadows, control lag and frame drops after several minutes.
- The baseline is the rollback. No save migration or data change is required.
