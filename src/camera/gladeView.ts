import * as THREE from 'three';

/** Keep the shadow and collision shapes intact. The bark and bough meshes
 * have different origins, so reconstruct their common foot in slope space. */
export function gladeView(trunk: THREE.MeshStandardMaterial, crown: THREE.MeshStandardMaterial) {
  const focus = { value: new THREE.Vector4(0, 0, 0, 0) };
  for (const mat of [trunk, crown]) {
    const before = mat.onBeforeCompile, key = mat.customProgramCacheKey();
    const base = mat === trunk ? '-1.6' : '0.0';
    mat.alphaToCoverage = true;
    mat.onBeforeCompile = (shader, renderer) => {
      before.call(mat, shader, renderer);
      shader.uniforms.gladeFocus = focus;
      shader.vertexShader = 'uniform vec4 gladeFocus;\nvarying float gladeCut;\n' + shader.vertexShader.replace(
        '#include <project_vertex>', `#include <project_vertex>
        gladeCut = 0.;
        #ifdef USE_INSTANCING
          vec3 foot = (instanceMatrix * vec4(0., ${base}, 0., 1.)).xyz;
          vec2 span = gladeFocus.xz - cameraPosition.xz;
          vec2 delta = (modelMatrix * vec4(foot, 1.)).xz - cameraPosition.xz;
          float range = max(.01, length(span));
          vec2 dir = span / range;
          float along = dot(delta, dir);
          float side = abs(dot(delta, vec2(-dir.y, dir.x)));
          // Only foreground trees. Leave obstacles ahead fully readable.
          float crossed = smoothstep(.0, .9, range - along);
          float nearby = smoothstep(-2.2, -.65, along);
          gladeCut = gladeFocus.w * crossed * nearby * (1. - smoothstep(1.24, 2.24, side));
        #endif`);
      shader.fragmentShader = 'varying float gladeCut;\n' + shader.fragmentShader.replace(
        '#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if (abs(gladeCut) >= .999) discard;
        // Single-sample targets (including Ultra AO) need a stable fallback.
        if (gladeCut < 0. && fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584)))) < -gladeCut) discard;`)
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>
          if (gladeCut > 0.) gl_FragColor.a *= 1. - gladeCut;`);
    };
    mat.customProgramCacheKey = () => key + '|gladeView' + base;
  }
  return focus.value;
}
