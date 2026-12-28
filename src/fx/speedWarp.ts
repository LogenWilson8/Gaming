import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/** Integrate the shutter into the linear scene read, before the existing
 * daylight curve. No history texture, extra resolve or first-speed compile. */
export function ridingOutput() {
  const output = new OutputPass();
  const material = output.material;
  const read = /texture2D\(\s*tDiffuse\s*,\s*vUv\s*\)/;
  const speedBlur = { value: 0 };
  if (!read.test(material.fragmentShader) || !material.fragmentShader.includes('void main()')) {
    console.warn('Unrecognized output shader. Motion blur disabled.');
    return { output, speedBlur };
  }
  material.uniforms.speedBlur = speedBlur;
  material.fragmentShader = material.fragmentShader
    .replace(read, 'shutter(vUv)')
    .replace('void main()', /* glsl */ `
      uniform float speedBlur;
      vec4 shutter(vec2 uv) {
        vec4 base = texture2D(tDiffuse, uv);
        if (speedBlur <= .001) return base;
        // Protect the centre lane, the whole rider and the skyline. Spread
        // grows toward the foreground and both sides of the frame.
        vec2 ray = uv - vec2(.5, .555);
        float side = smoothstep(.16, .48, abs(ray.x));
        float rim = max(side, .74 * smoothstep(.31, .54, -ray.y));
        float amount = rim * smoothstep(.09, .22, abs(ray.x))
          * (1. - smoothstep(.44, .77, uv.y)) * speedBlur;
        if (amount < .035) return base;
        // Symmetric exposure. Taper contributions across strong silhouettes
        // so a dark rail or tree cannot bleed across the bright snow.
        const vec3 luma = vec3(.2126, .7152, .0722);
        float y = dot(base.rgb, luma);
        vec3 sum = base.rgb * 1.5;
        float weights = 1.5;
        vec2 stepUV = ray * (.0037 * amount);
        for (int i = -2; i <= 2; ++i) {
          if (i == 0) continue;
          vec3 tap = texture2D(tDiffuse, uv + stepUV * float(i)).rgb;
          float delta = abs(dot(tap, luma) - y);
          float w = (1. - .2 * abs(float(i))) * (1. - .88 * smoothstep(.07, .46, delta));
          sum += tap * w;
          weights += w;
        }
        return vec4(sum / weights, base.a);
      }
      void main()`);
  return { output, speedBlur };
}
