import * as THREE from 'three';
import { SKY } from './sky';

/**
 * Aerial perspective for every material in the scene.
 *
 * Three.js fog is a flat fade with distance. Mountains don't look like that:
 * the air is thicker low down, so valleys fill with haze while peaks stay
 * crisp, and the haze glows warm toward the sun and cool blue away from it.
 * This swaps three's fog shader chunks for that model:
 *
 *  - a thin haze everywhere (blue distance on far ranges),
 *  - plus height fog that thins out exponentially with altitude, integrated
 *    exactly along each view ray,
 *  - coloured by the angle to the sun.
 *
 * The scene needs `scene.fog = new THREE.FogExp2(SKY.air, ...)` so three
 * compiles the fog code in; `fogDensity` scales the height fog.
 * Call installAtmosphere() once before any material compiles.
 */
export const ATMO = {
  /** Extinction of the clean air everywhere, per metre. */
  haze: 1 / 12000,
  /** Height fog density at `base`, per metre (this is scene.fog.density). */
  density: 1 / 2600,
  /** World height (m) the height fog is measured from: the valley floor. */
  base: -125,
  /** Height fog halves every ~0.7 x this many metres up. */
  falloff: 185,
};

let installed = false;

export function installAtmosphere() {
  if (installed) return;
  installed = true;
  const f = (n: number) => n.toFixed(6);
  const c = (v: THREE.Color) => `vec3(${f(v.r)}, ${f(v.g)}, ${f(v.b)})`;
  const sd = SKY.sunDir;

  THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `
    #ifdef USE_FOG
      varying vec3 vFogRay;
    #endif`;
  // mvPosition is the view-space position; rotate it back to world axes
  // (view matrix is rigid, so its transpose is its inverse rotation).
  THREE.ShaderChunk.fog_vertex = /* glsl */ `
    #ifdef USE_FOG
      vFogRay = mvPosition.xyz * mat3(viewMatrix);
    #endif`;
  THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `
    #ifdef USE_FOG
      uniform vec3 fogColor;
      varying vec3 vFogRay;
      #ifdef FOG_EXP2
        uniform float fogDensity;
      #else
        uniform float fogNear;
        uniform float fogFar;
      #endif
    #endif`;
  // Three normally mixes fog *after* the output transform. That blends in
  // sRGB on direct-to-screen tiers but linear light in the composer. Apply
  // the same linear air radiance just before tone mapping on both paths.
  THREE.ShaderChunk.fog_fragment = '';
  THREE.ShaderChunk.tonemapping_fragment = /* glsl */ `
    #ifdef USE_FOG
    {
      float dist = length(vFogRay);
      vec3 dir = vFogRay / max(dist, 1e-4);
      #ifdef FOG_EXP2
        float dens = fogDensity;
      #else
        float dens = 1.0 / max(fogFar, 1.0);
      #endif
      // Height fog: density d0 * exp(-(h - base) / H), integrated along the ray.
      float H = ${f(ATMO.falloff)};
      float camH = cameraPosition.y - (${f(ATMO.base)});
      float t = vFogRay.y / H;
      float shape = abs(t) > 1e-3 ? (1.0 - exp(-t)) / t : 1.0 - 0.5 * t;
      // A clear foreground keeps rails and landing dye at full contrast.
      float depth = max(dist - 55.0, 0.0) * (${f(ATMO.haze)} + dens * exp(-max(camH, -200.0) / H) * shape);
      float fogF = 1.0 - exp(-depth);
      float sun = max(dot(dir, vec3(${f(sd.x)}, ${f(sd.y)}, ${f(sd.z)})), 0.0);
      vec3 col = mix(${c(SKY.air)}, ${c(SKY.sunHaze)}, pow(sun, 5.0) * 0.6);
      // Looking down into a valley the haze is a touch denser and bluer.
      col *= mix(vec3(1.0), vec3(0.69, 0.84, 1.0), clamp(0.16 - dir.y * 3.0, 0.0, 1.0));
      gl_FragColor.rgb = mix(gl_FragColor.rgb, col, fogF);
    }
    #endif
    ${THREE.ShaderChunk.tonemapping_fragment}`;
}
