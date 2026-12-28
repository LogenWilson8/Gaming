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

  // Shared by OutputPass and direct materials. A shallow shoulder preserves
  // specular whites while opening the very darkest folds on bark and kit.
  THREE.ShaderChunk.tonemapping_pars_fragment += /* glsl */ `
    vec3 finishDaylight(vec3 radiance) {
      vec3 x = ACESFilmicToneMapping(radiance);
      return x + x * (1.0 - x) * (.045 - .103 * x);
    }
    #define ACESFilmicToneMapping finishDaylight
  `;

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
      float path = max(dist - 55.0, 0.0);
      // Leave a little more definition in the near ridges. The far peaks
      // still meet the original horizon through a continuous depth gradient.
      float middle = smoothstep(55.0, 700.0, dist);
      float wall = smoothstep(700.0, 2450.0, dist);
      float peaks = smoothstep(2450.0, 6200.0, dist);
      float depth = path * (${f(ATMO.haze)} + dens * exp(-max(camH, -200.0) / H) * shape);
      depth += 0.021 * middle + 0.118 * wall + 0.59 * peaks;
      // A low bank on the valley floor, beyond the approach to the finish.
      float mist = smoothstep(120.0, 700.0, path) * (1.0 - smoothstep(-155.0, -92.0, cameraPosition.y + vFogRay.y));
      float fogF = 1.0 - exp(-depth - 0.24 * mist);
      float sun = max(dot(dir, vec3(${f(sd.x)}, ${f(sd.y)}, ${f(sd.z)})), 0.0);
      // Three uploads fogColor in output space. Bring both paths back to
      // linear light before blending, including the direct mobile path.
      vec3 air = fogColor;
      #ifdef TONE_MAPPING
        air = sRGBTransferEOTF(vec4(air, 1.)).rgb;
      #endif
      vec3 col = mix(air, vec3(0.62, 0.74, 0.91), 0.48 * peaks + 0.29 * mist);
      col = mix(col, ${c(SKY.sunHaze)}, pow(sun, 5.0) * 0.56);
      #if defined(USE_CSM) && defined(SHADOWMAP_TYPE_PCF) && defined(STANDARD)
        // Only the distant part of the ray scatters light. Six taps in the
        // outer tree cascade pick out gaps between trunks, with no extra pass.
        if (path > 0.0 && sun > 0.15) {
          float segment = min(path, 48.0);
          vec3 start = (directionalShadowMatrix[2] * vec4(cameraPosition + 55.0 * dir, 1.0)).xyz;
          vec3 stride = mat3(directionalShadowMatrix[2]) * dir * (segment / 6.0);
          float openSky = 0.0;
          for (int tap = 0; tap < 6; ++tap) {
            openSky += texture(directionalShadowMap[2], start + (float(tap) + 0.5) * stride);
          }
          col += vec3(1.0, 0.8, 0.52) * (openSky - 4.0) * 0.065 * smoothstep(0.15, 0.92, sun) * (segment / 48.0);
        }
      #endif
      // Optical falloff fades into the air. The centre and sky stay clear.
      float rim = 1. - smoothstep(.57, .91, -(mat3(viewMatrix) * dir).z);
      gl_FragColor.rgb = mix(gl_FragColor.rgb * (1. - .058 * rim), col, fogF);
    }
    #endif
    ${THREE.ShaderChunk.tonemapping_fragment}`;
}
