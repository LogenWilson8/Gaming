import * as THREE from 'three';

/**
 * Track the board leaves in the snow. A ribbon of quads laid along the
 * board's path: thin and crisp when carving on edge, wide and scuffed when
 * skidding. Stored in a ring buffer so old track simply gets overwritten.
 */
export class SnowTrail {
  readonly mesh: THREE.Mesh;
  private readonly max: number;
  private pos: Float32Array;
  private col: Float32Array;
  private index: Uint32Array;
  private head = 0;
  private count = 0;
  private last = new THREE.Vector3();
  private hasLast = false;
  private posAttr: THREE.BufferAttribute;
  private colAttr: THREE.BufferAttribute;
  private idxAttr: THREE.BufferAttribute;

  constructor(maxPoints = 2400) {
    this.max = maxPoints;
    this.pos = new Float32Array(maxPoints * 2 * 3);
    this.col = new Float32Array(maxPoints * 2 * 4);
    this.index = new Uint32Array(maxPoints * 6);
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.idxAttr = new THREE.BufferAttribute(this.index, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('color', this.colAttr);
    geo.setIndex(this.idxAttr);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const mat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 1;
  }

  /** Stop the current line (rider left the ground or respawned). */
  break() {
    this.hasLast = false;
  }

  /**
   * Add track under the board.
   * @param at     point on the snow under the board centre
   * @param side   unit vector across the track (in the snow plane)
   * @param width  track width in metres
   * @param depth  0..1, how strongly it shows (deeper carve / harder skid)
   */
  add(at: THREE.Vector3, side: THREE.Vector3, width: number, depth: number) {
    if (this.hasLast && at.distanceToSquared(this.last) < 0.3 * 0.3) return;
    const i = this.head;
    const hw = width / 2;
    this.pos.set([at.x - side.x * hw, at.y - side.y * hw + 0.015, at.z - side.z * hw], i * 6);
    this.pos.set([at.x + side.x * hw, at.y + side.y * hw + 0.015, at.z + side.z * hw], i * 6 + 3);
    // Groove colour: shadowed blue-grey snow; edges fade softly.
    const a = 0.45 + depth * 0.4;
    const c = [0.4, 0.48, 0.64];
    this.col.set([...c, a, ...c, a], i * 8);

    // Quad from the previous point to this one.
    const prev = (i - 1 + this.max) % this.max;
    const k = prev * 6;
    if (this.hasLast) {
      const a0 = prev * 2, a1 = prev * 2 + 1, b0 = i * 2, b1 = i * 2 + 1;
      this.index.set([a0, b0, a1, a1, b0, b1], k);
    } else {
      this.index.fill(0, k, k + 6);
    }
    // The slot after the head is the oldest point: cut it loose so the ring doesn't join up.
    this.index.fill(0, i * 6, i * 6 + 6);

    this.head = (i + 1) % this.max;
    this.count = Math.min(this.count + 1, this.max);
    this.last.copy(at);
    this.hasLast = true;

    this.posAttr.addUpdateRange(i * 6, 6);
    this.colAttr.addUpdateRange(i * 8, 8);
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.idxAttr.needsUpdate = true;
  }

  clear() {
    this.index.fill(0);
    this.idxAttr.needsUpdate = true;
    this.count = 0;
    this.hasLast = false;
  }
}

/** Snow kicked up by the board's edge: soft puffs that fly, fall and fade. */
export class SnowSpray {
  readonly points: THREE.Points;
  private readonly n: number;
  private p: Float32Array;
  private v: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private alpha: Float32Array;
  private size: Float32Array;
  private next = 0;

  constructor(n = 900) {
    this.n = n;
    this.p = new Float32Array(n * 3);
    this.v = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.maxLife = new Float32Array(n).fill(1);
    this.alpha = new Float32Array(n);
    this.size = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { scale: { value: 400 } },
      vertexShader: /* glsl */ `
        attribute float alpha; attribute float size; varying float vA; uniform float scale;
        void main() {
          vA = alpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * scale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vA;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d);
          if (r > 0.5) discard;
          float soft = smoothstep(0.5, 0.0, r);
          gl_FragColor = vec4(vec3(0.97, 0.98, 1.0), vA * soft);
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
  }

  setScale(viewportHeight: number, fovDeg: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.scale.value =
      viewportHeight / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
  }

  /** Emit `count` particles from `at`, thrown along `dir` with some spread. */
  emit(count: number, at: THREE.Vector3, dir: THREE.Vector3, speed: number) {
    for (let k = 0; k < count; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.n;
      const j = (Math.random() - 0.5) * 2;
      this.p.set([at.x + j * 0.3, at.y + Math.random() * 0.1, at.z + (Math.random() - 0.5) * 0.6], i * 3);
      const s = speed * (0.4 + Math.random() * 0.7);
      this.v.set(
        [dir.x * s + (Math.random() - 0.5) * 1.5, 1.2 + Math.random() * 2.2 + speed * 0.12, dir.z * s + (Math.random() - 0.5) * 1.5],
        i * 3,
      );
      this.maxLife[i] = this.life[i] = 0.5 + Math.random() * 0.7;
      this.size[i] = 0.12 + Math.random() * 0.22;
    }
  }

  update(dt: number) {
    const drag = Math.exp(-2.2 * dt);
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      this.v[i * 3] *= drag;
      this.v[i * 3 + 2] *= drag;
      this.v[i * 3 + 1] = this.v[i * 3 + 1] * drag - 6 * dt;
      this.p[i * 3] += this.v[i * 3] * dt;
      this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt;
      this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      const t = this.life[i] / this.maxLife[i];
      this.alpha[i] = Math.min(1, t * 1.6) * 0.75;
      this.size[i] += dt * 0.5; // puffs expand as they drift
    }
    const g = this.points.geometry;
    g.getAttribute('position').needsUpdate = true;
    g.getAttribute('alpha').needsUpdate = true;
    g.getAttribute('size').needsUpdate = true;
  }
}

/**
 * Lumps of snow thrown up and left lying around by wipeouts: a rim around
 * the impact crater, banks either side of the furrow your body ploughs, and
 * a pile where you stop. Instanced, recycled oldest-first.
 */
export class SnowClumps {
  readonly mesh: THREE.InstancedMesh;
  private next = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly e = new THREE.Euler();

  constructor(private max = 420) {
    const geo = new THREE.IcosahedronGeometry(1, 1);
    // Knobbly, not perfectly round.
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const f = 0.8 + Math.random() * 0.35;
      pos.setXYZ(i, pos.getX(i) * f, pos.getY(i) * f, pos.getZ(i) * f);
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0xe6edf6, roughness: 0.95, metalness: 0, flatShading: true });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, this.m);
  }

  private put(at: THREE.Vector3, size: number) {
    this.q.setFromEuler(this.e.set(Math.random() * 0.6, Math.random() * Math.PI * 2, Math.random() * 0.6));
    this.s.set(size * (0.8 + Math.random() * 0.6), size * (0.45 + Math.random() * 0.35), size * (0.8 + Math.random() * 0.6));
    this.m.compose(at, this.q, this.s);
    this.mesh.setMatrixAt(this.next, this.m);
    this.next = (this.next + 1) % this.max;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** A ring of lumps around a crater where the body slammed in. */
  crater(at: THREE.Vector3, radius: number, count: number) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const r = radius * (0.75 + Math.random() * 0.5);
      this.p.set(at.x + Math.cos(a) * r, at.y + 0.02, at.z + Math.sin(a) * r);
      this.put(this.p, 0.1 + Math.random() * 0.16);
    }
  }

  /** Banks of snow pushed aside either side of a furrow. */
  bank(at: THREE.Vector3, across: THREE.Vector3, halfWidth: number) {
    for (const sgn of [-1, 1]) {
      const w = halfWidth * (0.9 + Math.random() * 0.4);
      this.p.copy(at).addScaledVector(across, sgn * w);
      this.p.y += 0.02;
      this.put(this.p, 0.06 + Math.random() * 0.1);
    }
  }

  /** A heap pushed up in front of the body where it comes to rest. */
  pile(at: THREE.Vector3, dir: THREE.Vector3, count: number) {
    for (let i = 0; i < count; i++) {
      this.p.copy(at).addScaledVector(dir, 0.45 + Math.random() * 0.4);
      this.p.x += (Math.random() - 0.5) * 0.8;
      this.p.z += (Math.random() - 0.5) * 0.8;
      this.p.y += 0.03 + Math.random() * 0.08;
      this.put(this.p, 0.1 + Math.random() * 0.14);
    }
  }

  clear() {
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < this.max; i++) this.mesh.setMatrixAt(i, this.m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
