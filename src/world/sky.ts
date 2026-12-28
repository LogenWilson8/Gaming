import * as THREE from 'three';
import { fbm, mulberry32 } from './noise';

/**
 * One set of sky and light numbers that everything reads, so the sky, the
 * haze, the sun and the snow sparkle always agree. Colours are linear
 * radiance (the post chain tone-maps them).
 */
export const SKY = {
  /** Deep alpine blue straight up. */
  top: new THREE.Color(0x133d80),
  /** Cool blue haze at the horizon. */
  horizon: new THREE.Color(0xcee7ff),
  /** The air between you and a far ridge: bluer than the horizon behind it, so ranges step back in layers. */
  air: new THREE.Color(0x84b5ee),
  /** Warm haze looking toward the sun. */
  sunHaze: new THREE.Color(0xffeace),
  /** Raking side light across the fall line. */
  sunDir: new THREE.Vector3(-0.84, 0.34, 0.42).normalize(),
  sunColor: new THREE.Color(0xfff2e1),
};

// A single, non-repeating hemisphere shared by the sky and its reflection.
// Bake once at load. R holds soft cloud banks, G the high wind-stretched veil.
let cloudMap: THREE.DataTexture | undefined;
function cloudLayers() {
  if (cloudMap) return cloudMap;
  const size = 768;
  const data = new Uint8Array(size * size * 2);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = (i + 0.5) / size - 0.5, z = (j + 0.5) / size - 0.5;
      const rough = fbm(34 * x, 51 * z, 4, 37);
      const bank = fbm(9 * x, 23 * z + rough * 0.5, 5, 105);
      const streak = fbm(11 * x, 88 * z + 14 * x + bank * 5 + rough * 1.6, 4, 81);
      const k = (i + j * size) * 2;
      data[k] = 255 * THREE.MathUtils.smoothstep(bank + 0.32 * rough, 0.674, 1.065);
      data[k + 1] = 255 * THREE.MathUtils.smoothstep(streak + bank * 0.3, 0.565, 1.025);
    }
  }
  cloudMap = new THREE.DataTexture(data, size, size, THREE.RGFormat);
  cloudMap.generateMipmaps = true;
  cloudMap.magFilter = THREE.LinearFilter;
  cloudMap.minFilter = THREE.LinearMipmapLinearFilter;
  cloudMap.needsUpdate = true;
  return cloudMap;
}

/**
 * Alpine sky: a deep-blue zenith fading to haze at the horizon, a sun disc
 * with a soft glow, and two layers of drifting clouds lit from the sun side.
 * Below the horizon it settles into the same haze the fog uses, so far-off
 * terrain melts into it with no seam.
 */
export function createSky(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: SKY.top },
      twilight: { value: new THREE.Color(0x4277b8) },
      horizon: { value: SKY.horizon },
      sunHaze: { value: SKY.sunHaze },
      sunColor: { value: SKY.sunColor },
      sunDir: { value: SKY.sunDir },
      layers: { value: cloudLayers() },
      time: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * p;
        gl_Position.z = gl_Position.w; // always behind everything
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 twilight; uniform vec3 top; uniform vec3 horizon; uniform vec3 sunHaze; uniform vec3 sunColor; uniform vec3 sunDir;
      uniform sampler2D layers; uniform float time;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;
        float sd = max(dot(d, sunDir), 0.0);
        // Sky: zenith blue to horizon haze; the haze band is warmer toward the sun.
        float h = clamp(y, 0.0, 1.0);
        vec3 hz = mix(horizon, sunHaze, pow(sd, 4.0) * 0.86);
        vec3 col = mix(mix(hz, twilight, smoothstep(0.0, 0.32, h)), top, smoothstep(0.21, 0.82, h));
        // Mie glow round the sun plus a crisp disc.
        col += sunColor * (pow(sd, 14.0) * 0.18 + pow(sd, 120.0) * 0.45);
        // Clouds on a flat layer high overhead (perspective squashes them toward the horizon).
        if (y > 0.0) {
          // Stereographic projection has no seam at north or at the zenith.
          // Leave space around the rim for a gentle, bounded drift.
          vec2 uv = 0.5 + 0.458 * d.xz / (1.0 + y);
          vec2 drift = vec2(0.03, 0.009) * sin(time * 0.023);
          float bank = texture2D(layers, uv + drift).r;
          float veil = texture2D(layers, uv + drift * 0.46).g;
          float sunward = texture2D(layers, uv + drift + sunDir.xz * 0.009).r;
          float edge = smoothstep(-0.66, 0.72, 0.13 + bank - sunward - 0.14 * bank);
          float band = smoothstep(0.03, 0.18, y) * (1.0 - smoothstep(0.42, 0.69, y));
          vec3 lit = mix(vec3(0.63, 0.70, 0.79), vec3(1.71, 1.63, 1.5), edge);
          lit += sunColor * pow(sd, 12.0) * (1.0 - sunward);
          col = mix(col, vec3(0.94, 1.04, 1.18), veil * smoothstep(0.06, 0.28, y) * 0.29);
          col = mix(col, lit, bank * band * 0.78);
        } else {
          // Below the horizon: the valley haze (only shows where there's no terrain).
          col = mix(hz, hz * vec3(0.86, 0.9, 0.97), smoothstep(0.0, 0.25, -y));
        }
        col += sunColor * smoothstep(0.99982, 0.99994, sd) * 30.0;
        gl_FragColor = vec4(col, 1.0);
        // Same look whether post effects are on (they tone-map at the end) or off (drawn straight to screen).
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 24), mat);
  mesh.frustumCulled = false;
  // The dome sits at the far plane. Draw it after opaque terrain so depth
  // testing can reject the cloud shader everywhere except visible sky.
  mesh.renderOrder = 10;
  return mesh;
}

/** Fixed lighting looks share the direction baked into the mountain relief.
 * The environment is a single neutral reflection probe, independent of the
 * chosen hour. No changes to shadow coverage or in-game time. */
export const LIGHT = {
  morning: { top: 0x254977, sky: 0x6689ac, horizon: 0xe5ecf6, haze: 0xffe4c8, sun: 0xfff1e1, fill: 0xd6dce4, key: 8.15, bounce: 1.26, air: 0xa7bacd },
  midday:  { top: 0x145295, sky: 0x478fc5, horizon: 0xc9e7fb, haze: 0xfff6df, sun: 0xfffdf7, fill: 0xdedfe0, key: 8.65, bounce: 1.33, air: 0x9cb9cf },
  golden:  { top: 0x383d78, sky: 0xa07c96, horizon: 0xffd4ae, haze: 0xffb36b, sun: 0xffcb91, fill: 0xe3d8d2, key: 8.95, bounce: 1.23, air: 0xe9bba8 },
};

/** Three nested volumes of flakes anchored in the world. The GPU moves
 * them and wraps them behind a soft outer fade as the camera travels. */
export class Snowfall {
  readonly points: THREE.Points;
  private readonly time = { value: 0 };
  private readonly speed = { value: 0 };
  private readonly pixels = { value: 1 };

  constructor(count: number, rider: THREE.Vector3) {
    const seeds = new Float32Array(count * 3), rand = mulberry32(72839);
    for (let i = 0; i < seeds.length; i++) seeds[i] = rand();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: {
        seconds: this.time, speed: this.speed, pixels: this.pixels,
        rider: { value: rider }, light: { value: SKY.sunColor },
      },
      vertexShader: /* glsl */ `
        uniform vec3 rider;
        uniform float seconds, speed, pixels;
        varying vec3 flake;
        varying vec2 direction;
        void main() {
          float layer = mod(float(gl_VertexID), 3.);
          float span = 22. + 13. * layer + 5. * layer * layer;
          float seed = position.x * 93. + position.z * 37.;
          float gust = sin(.94 * seconds + seed);
          vec3 offset = vec3(1.24 + position.x * .7, -1.04 - position.z, .35) * seconds;
          offset.xz += vec2(.32 * gust, .37 * cos(.65 * seconds + seed));
          vec3 delta = (fract(position + (offset - cameraPosition) / span) - .5) * span;
          vec3 eye = mat3(viewMatrix) * delta;
          float z = max(.1, -eye.z);
          float d = length(delta);
          float fade = smoothstep(max(3., span * .13), span * .22, d) * (1. - smoothstep(.39, .5, d / span));
          // Reserve the rider's image even when the chase lens pulls away.
          vec3 body = (viewMatrix * vec4(rider + vec3(0., .38, 0.), 1.)).xyz;
          vec2 gap = eye.xy * max(.1, -body.z) / z - body.xy;
          fade *= smoothstep(1.32, 1.90, length(gap * vec2(1., .86)));
          float trail = smoothstep(5., 30., speed);
          direction = normalize(vec2(.2, 1.) + vec2(-eye.x, eye.y) * trail);
          flake = vec3(fade * (.46 + .37 * position.y), .6 + .4 * gust, 1. + .9 * trail);
          gl_PointSize = clamp(max(560., pixels) * (.038 + .019 * position.z) / z, 2.05, 6.) * flake.z;
          gl_Position = projectionMatrix * vec4(eye, 1.);
          if (fade < .01 || z < 1.) gl_Position = vec4(2., 2., 2., 1.);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 flake;
        varying vec2 direction;
        uniform vec3 light;
        void main() {
          vec2 p = gl_PointCoord * 2. - 1.;
          p += (flake.z - 1.) * (p - dot(p, direction) * direction);
          float alpha = flake.x * (1. - smoothstep(.08, 1., dot(p,p)));
          gl_FragColor = vec4(vec3(.72) + light * (1.3 + flake.y * 1.75), alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.points.visible = false;
  }

  update(dt: number, speed: number, height: number) {
    this.time.value += dt;
    this.speed.value = speed;
    this.pixels.value = height;
  }
}
