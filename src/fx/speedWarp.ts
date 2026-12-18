import * as THREE from 'three';

/**
 * Speed / g-force lens warp: the edges of the picture stretch outward from
 * the centre (a radial zoom smear) the faster you go and the harder you load
 * the board, like a camera rushing down the hill. The centre, where the
 * rider is, stays sharp. strength 0 = off.
 */
export const SpeedWarpShader = {
  name: 'SpeedWarp',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    strength: { value: 0 },
    aspect: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float strength;
    uniform float aspect;
    varying vec2 vUv;
    void main() {
      vec2 c = vUv - 0.5;
      float r = length(c * vec2(aspect, 1.0));
      // Clear in the middle, smearing toward the edges.
      float edge = smoothstep(0.22, 0.75, r) * strength;
      vec4 acc = vec4(0.0);
      float wsum = 0.0;
      for (int i = 0; i < 7; i++) {
        float t = float(i) / 6.0;
        float w = 1.0 - t * 0.6;
        acc += texture2D(tDiffuse, 0.5 + c * (1.0 - t * 0.06 * edge)) * w;
        wsum += w;
      }
      vec4 blur = acc / wsum;
      // A hint of colour fringing at the very edges.
      float ca = 0.004 * edge;
      blur.r = mix(blur.r, texture2D(tDiffuse, 0.5 + c * (1.0 + ca)).r, 0.5);
      blur.b = mix(blur.b, texture2D(tDiffuse, 0.5 + c * (1.0 - ca)).b, 0.5);
      gl_FragColor = mix(texture2D(tDiffuse, vUv), blur, clamp(edge * 1.5, 0.0, 1.0));
    }
  `,
};
