import * as THREE from 'three';

/**
 * Adds sun glints to a snow material: tiny ice crystals that catch the sun
 * and flash as the camera moves, fading out with distance so they never
 * turn into noise. Works on MeshStandardMaterial via onBeforeCompile.
 */
export function addSnowSparkle(mat: THREE.MeshStandardMaterial, sunDir: THREE.Vector3, density = 26, strength = 5) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.sparkleSun = { value: sunDir };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSparkleWorld;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvSparkleWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vSparkleWorld;
        uniform vec3 sparkleSun;
        float sparkleHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          // Large soft patches (wind-packed vs fresh snow) so tiling never shows.
          vec2 q = vSparkleWorld.xz * 0.045;
          vec2 i = floor(q); vec2 f = fract(q); f = f * f * (3.0 - 2.0 * f);
          float a = sparkleHash(vec3(i, 1.0)), b = sparkleHash(vec3(i + vec2(1.0, 0.0), 1.0));
          float c = sparkleHash(vec3(i + vec2(0.0, 1.0), 1.0)), d = sparkleHash(vec3(i + 1.0, 1.0));
          float n = mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
          diffuseColor.rgb *= mix(vec3(0.9, 0.93, 0.98), vec3(1.0), n);
        }`,
      )
      .replace(
        '#include <tonemapping_fragment>',
        `{
          vec3 cell = floor(vSparkleWorld * ${density.toFixed(1)});
          float r = sparkleHash(cell);
          vec3 facet = normalize(vec3(sparkleHash(cell + 1.7), sparkleHash(cell + 4.3) + 0.6, sparkleHash(cell + 9.1)) - vec3(0.5, 0.5, 0.5));
          vec3 V = normalize(cameraPosition - vSparkleWorld);
          vec3 H = normalize(V + sparkleSun);
          float glint = step(0.975, r) * pow(max(dot(facet, H), 0.0), 90.0);
          float dist = length(cameraPosition - vSparkleWorld);
          float fade = 1.0 - smoothstep(6.0, 40.0, dist);
          // Only where the sun actually reaches (dimmed in shadow).
          float lit = clamp(dot(normal, normalize((viewMatrix * vec4(sparkleSun, 0.0)).xyz)), 0.0, 1.0);
          gl_FragColor.rgb += vec3(1.0, 0.98, 0.94) * glint * fade * lit * ${strength.toFixed(1)};
        }
        #include <tonemapping_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => 'snow-sparkle';
  return mat;
}
