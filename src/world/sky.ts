import * as THREE from 'three';

export const SKY = {
  top: new THREE.Color(0x2a6fd6),
  horizon: new THREE.Color(0xd6e9ff),
  sunDir: new THREE.Vector3(-0.4, 0.78, 0.28).normalize(),
};

/** Stylized gradient sky dome with a soft sun glow. Cheap enough for phones. */
export function createSky(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: SKY.top },
      horizon: { value: SKY.horizon },
      sunDir: { value: SKY.sunDir },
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
      uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 col = mix(horizon, top, pow(h, 0.55));
        float s = max(dot(normalize(vDir), sunDir), 0.0);
        col += vec3(1.0, 0.92, 0.75) * (pow(s, 400.0) * 1.6 + pow(s, 12.0) * 0.18);
        // Slight warm haze right at the horizon.
        col = mix(col, vec3(1.0, 0.95, 0.9), smoothstep(0.08, 0.0, abs(vDir.y)) * 0.25);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 16), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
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
