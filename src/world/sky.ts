import * as THREE from 'three';

/** Direction and radiance shared by the painted sky, slopes and distance wash. */
export const SKY = {
  /** The air between you and a far ridge: bluer than the horizon behind it, so ranges step back in layers. */
  air: new THREE.Color(0xb4c7c9),
  /** Warm haze looking toward the sun. */
  sunHaze: new THREE.Color(0xffeace),
  /** Raking side light across the fall line. */
  sunDir: new THREE.Vector3(-0.84, 0.34, 0.42).normalize(),
  sunColor: new THREE.Color(0xffe1b0),
};

/** A band of warm horizon under blue ink and slowly drifting banks of cloud. */
export function createSky(cloudOctaves = 5): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    defines: { CLOUD_OCT: cloudOctaves },
    uniforms: {
      sunColor: { value: SKY.sunColor },
      sunDir: { value: SKY.sunDir },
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
      uniform vec3 sunColor; uniform vec3 sunDir;
      uniform float time;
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
        // A soft graduated wash, strongest at the upper edge, with two
        // cut-paper cloud banks that follow the sky as the camera turns.
        float h = smoothstep(.166,.326,y);
        vec3 col = mix(vec3(1.,.786,.599),vec3(.99,.908,.78),smoothstep(.125,.225,y));
        col = mix(col,vec3(.114,.248,.366),h);
        col += sunColor*pow(sd,9.)*.155;
        vec2 uv = d.xz / max(.28, y+.115);
        float cloud = fbm(uv*vec2(2.7,1.32)+time*vec2(.003,.0009)) - h*.09;
        float bank = smoothstep(.584,.598,cloud);
        col = mix(col,vec3(.956,.922,.822),bank*.7);
        col -= .11*(1.0-smoothstep(.000,.007,abs(cloud-.59)));
        gl_FragColor = vec4(col, 1.0);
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
