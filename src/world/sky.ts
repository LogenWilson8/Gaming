import * as THREE from 'three';

/**
 * One set of sky and light numbers that everything reads, so the sky, the
 * haze, the sun and the snow sparkle always agree. Colours are linear
 * radiance (the post chain tone-maps them).
 */
export const SKY = {
  /** Deep alpine blue straight up. */
  top: new THREE.Color(0x204679),
  /** Cool blue haze at the horizon. */
  horizon: new THREE.Color(0xdcf0ff),
  /** The air between you and a far ridge: bluer than the horizon behind it, so ranges step back in layers. */
  air: new THREE.Color(0x80afe7),
  /** Warm haze looking toward the sun. */
  sunHaze: new THREE.Color(0xffeace),
  /** Raking side light across the fall line. */
  sunDir: new THREE.Vector3(-0.84, 0.34, 0.42).normalize(),
  sunColor: new THREE.Color(0xffefcf),
  /** Cloud cover 0 (clear) .. 1 (overcast). */
  clouds: 0.27,
};

/**
 * Alpine sky: a deep-blue zenith fading to haze at the horizon, a sun disc
 * with a soft glow, and two layers of drifting clouds lit from the sun side.
 * Below the horizon it settles into the same haze the fog uses, so far-off
 * terrain melts into it with no seam.
 */
export function createSky(cloudOctaves = 5): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    defines: { CLOUD_OCT: cloudOctaves },
    uniforms: {
      top: { value: SKY.top },
      twilight: { value: new THREE.Color(0x568dcb) },
      horizon: { value: SKY.horizon },
      sunHaze: { value: SKY.sunHaze },
      sunColor: { value: SKY.sunColor },
      sunDir: { value: SKY.sunDir },
      cover: { value: SKY.clouds },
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
      uniform float cover; uniform float time;
      varying vec3 vDir;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float s = 0.0, a = 0.5;
        for (int i = 0; i < CLOUD_OCT; i++) { s += noise(p) * a; p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
        return s;
      }
      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;
        float sd = max(dot(d, sunDir), 0.0);
        // Sky: zenith blue to horizon haze; the haze band is warmer toward the sun.
        float h = clamp(y, 0.0, 1.0);
        vec3 hz = mix(horizon, sunHaze, pow(sd, 6.0) * 0.55);
        vec3 col = mix(mix(hz, twilight, smoothstep(0.0, 0.27, h)), top, smoothstep(0.18, 0.85, h));
        // Mie glow round the sun plus a crisp disc.
        col += sunColor * (pow(sd, 14.0) * 0.18 + pow(sd, 120.0) * 0.45);
        col += sunColor * smoothstep(0.99955, 0.9998, sd) * 30.0;
        // Clouds on a flat layer high overhead (perspective squashes them toward the horizon).
        if (y > 0.0) {
          vec2 uv = d.xz / (y + 0.12);
          vec2 drift = vec2(time * 0.004, time * 0.0015);
          float n = fbm(uv * 1.6 + drift) * 0.75 + fbm(uv * 4.3 - drift * 1.7 + 7.0) * 0.25;
          float c = smoothstep(1.0 - cover - 0.12, 1.0 - cover + 0.22, n);
          // Wispy high cirrus streaks on a second, slower layer.
          float cirrus = smoothstep(0.5, 0.83, fbm(vec2(uv.x * 1.25, uv.y * 2.7 + n * 1.3) * 1.3 + drift * 0.5 + 3.0)) * 0.48;
          c = max(c, cirrus);
          // Fade into the haze near the horizon.
          c *= smoothstep(0.0, 0.18, y);
          // Lit tops toward the sun, cool grey-blue bellies away from it, a bright silver rim near the sun.
          float thick = smoothstep(0.0, 1.0, n);
          vec3 lit = mix(vec3(0.62, 0.68, 0.8), vec3(1.55, 1.48, 1.38), 0.55 + 0.45 * pow(sd, 2.0) - thick * 0.25);
          lit += sunColor * pow(sd, 18.0) * (1.0 - thick) * 1.4;
          col = mix(col, lit, c * 0.59);
        } else {
          // Below the horizon: the valley haze (only shows where there's no terrain).
          col = mix(hz, hz * vec3(0.86, 0.9, 0.97), smoothstep(0.0, 0.25, -y));
        }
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

/** Light falling snow that follows the camera. */
export class Snowfall {
  readonly points: THREE.Points;
  private velocities: Float32Array;
  private readonly size = 60;

  constructor(count: number) {
    const pos = new Float32Array(count * 3);
    this.velocities = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * this.size;
      pos[i * 3 + 1] = (Math.random() - 0.5) * this.size;
      pos[i * 3 + 2] = (Math.random() - 0.5) * this.size;
      this.velocities[i] = 1 + Math.random() * 1.5;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 32, 32);
    const mat = new THREE.PointsMaterial({
      size: 0.14,
      map: new THREE.CanvasTexture(c),
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
  }

  update(dt: number, center: THREE.Vector3) {
    const attr = this.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    const a = attr.array as Float32Array;
    const half = this.size / 2;
    const t = performance.now() * 0.001;
    for (let i = 0; i < this.velocities.length; i++) {
      a[i * 3 + 1] -= this.velocities[i] * dt;
      a[i * 3] += Math.sin(t + i) * 0.3 * dt;
      // Wrap each flake inside a box around the camera.
      for (let k = 0; k < 3; k++) {
        const c = k === 0 ? center.x : k === 1 ? center.y : center.z;
        let v = a[i * 3 + k] - c;
        if (v < -half) v += this.size;
        else if (v > half) v -= this.size;
        a[i * 3 + k] = v + c;
      }
    }
    attr.needsUpdate = true;
  }
}
