import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * The scene materials put their print colours in an 8-bit target. One final
 * draw inks the visible silhouettes from depth and adds a fixed paper tooth.
 * Depth and stencil share storage: the board can still cut its snow trench.
 * UI is drawn by the DOM afterwards and is never sampled here.
 */
export function alpinePrint(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
  const depth = new THREE.DepthTexture(1, 1, THREE.UnsignedInt248Type);
  depth.format = THREE.DepthStencilFormat;
  const page = new THREE.WebGLRenderTarget(1, 1, {
    depthTexture: depth, stencilBuffer: true, generateMipmaps: false,
  });
  const texel = new THREE.Vector2(), size = new THREE.Vector2();
  const ink = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, toneMapped: false,
    uniforms: {
      image: { value: page.texture }, rangeMap: { value: depth },
      texel: { value: texel }, clipNear: { value: camera.near }, weight: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 st;
      void main() {
        st = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 st;
      uniform sampler2D image, rangeMap;
      uniform float clipNear, weight;
      uniform vec2 texel;
      float paper(vec2 x) {
        vec3 p = fract(vec3(x.xyx) * vec3(.1031,.11369,.13787));
        p += dot(p, p.yzx + 19.19);
        return fract((p.x + p.y) * p.z);
      }
      const vec3 grey = vec3(.24, .66, .10);
      vec2 readPlate(vec2 p) {
        return vec2(1.0 - texture2D(rangeMap,p).r, dot(texture2D(image,p).rgb,grey));
      }
      void main() {
        vec3 color = texture2D(image,st).rgb;
        float l = dot(color,grey);
        float z = 1.0 - texture2D(rangeMap,st).r;
        float distanceM = clipNear / max(z, 0.000006);
        vec2 dx = vec2(texel.x,0.0), dy = vec2(0.0,texel.y);
        vec2 a = readPlate(st-dx), b = readPlate(st+dx);
        vec2 c = readPlate(st-dy), d = readPlate(st+dy);
        // Ink on the nearer side only. Relative depth separates overlapping
        // sleeves, board and legs without tracing the slope's own gradient.
        float jump = z - min(min(a.x,b.x),min(c.x,d.x));
        float rim = smoothstep(.032,.145,jump / max(z,0.000008));
        float far = smoothstep(22.0,255.0,distanceM);
        float detail = max(max(a.y,b.y),max(c.y,d.y)) - l;
        float line = smoothstep(.114,.42,detail) * (1. - .78*smoothstep(.45,.68,l));
        float edge = max(rim * mix(.80,.19,far), line * mix(.48,.14,far));
        // Damp isolated subpixel marks on the far forest and carved lines.
        float mean = (a.y+b.y+c.y+d.y)*.25;
        color += (mean-l)*mix(.19,.46,far);
        vec2 pixel = gl_FragCoord.xy;
        float tooth = paper(floor(pixel))-.5;
        float fibre = paper(floor(pixel*vec2(.47,.78)))-.5;
        // Sparse sloping nib marks, broken by the tooth of the paper.
        float phase = (pixel.x*.82 - pixel.y + fibre*.44) / (4.8*weight);
        float hatch = 1.0 - smoothstep(.035,.22,abs(fract(phase)-.5));
        float halfTone = smoothstep(.14,.33,l)*(1.0-smoothstep(.56,.81,l));
        color -= hatch * halfTone * (.061 + .058*tooth) * mix(1.,.24,far);
        vec3 stroke = mix(vec3(.075,.085,.10),vec3(.21,.27,.30),far);
        color = mix(color, min(stroke,color*.68), edge*(.97+.06*tooth));
        color += vec3(.041*tooth + .021*fibre);
        gl_FragColor = vec4(clamp(color,0.,1.),1.);
      }`,
  });
  const quad = new FullScreenQuad(ink);
  return {
    resize() {
      renderer.getDrawingBufferSize(size);
      if (size.x <= 0 || size.y <= 0) return;
      page.setSize(size.x, size.y);
      const k = THREE.MathUtils.clamp(size.y / 680, 1, 2);
      ink.uniforms.weight.value = k;
      texel.set(k / size.x, k / size.y);
    },
    render() {
      renderer.setRenderTarget(page);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      quad.render(renderer);
    },
  };
}
