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
  private born: THREE.BufferAttribute;
  private clock = { value: 0 };

  update(dt: number) { this.clock.value += dt; }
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
    this.born = new THREE.BufferAttribute(new Float32Array(maxPoints * 2), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('born', this.born);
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
    // Fade in the vertex shader so the CPU never walks the track history.
    mat.onBeforeCompile = shader => {
      shader.uniforms.trackTime = this.clock;
      shader.vertexShader = 'attribute float born; uniform float trackTime;\n' + shader.vertexShader.replace(
        '#include <color_vertex>',
        '#include <color_vertex>\n vColor.a *= 1.0 - smoothstep(4.0, 14.0, trackTime - born);',
      );
    };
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
    const p = i * 6;
    this.pos[p] = at.x - side.x * hw;
    this.pos[p + 1] = at.y - side.y * hw + 0.025;
    this.pos[p + 2] = at.z - side.z * hw;
    this.pos[p + 3] = at.x + side.x * hw;
    this.pos[p + 4] = at.y + side.y * hw + 0.025;
    this.pos[p + 5] = at.z + side.z * hw;
    // A clean carve cuts a narrow, deep groove (dark, shadowed blue); a skid
    // scrapes a wide, shallow scuff (pale). A little jitter along the line so
    // it reads as cut snow, not a painted stripe.
    const narrow = 1 - Math.min(1, Math.max(0, (width - 0.16) / 0.5));
    const jit = (Math.random() - 0.5) * 0.08;
    const a = (0.26 + narrow * 0.48) * (0.65 + depth * 0.35) + jit;
    const c = i * 8;
    this.col[c] = this.col[c + 4] = narrow > 0.5 ? 0.27 : 0.52;
    this.col[c + 1] = this.col[c + 5] = narrow > 0.5 ? 0.42 : 0.67;
    this.col[c + 2] = this.col[c + 6] = narrow > 0.5 ? 0.64 : 0.84;
    this.col[c + 3] = this.col[c + 7] = a;

    // Quad from the previous point to this one.
    const prev = (i - 1 + this.max) % this.max;
    const k = prev * 6;
    if (this.hasLast) {
      const a0 = prev * 2, a1 = prev * 2 + 1, b0 = i * 2, b1 = i * 2 + 1;
      this.index[k] = a0;
      this.index[k + 1] = b0;
      this.index[k + 2] = a1;
      this.index[k + 3] = a1;
      this.index[k + 4] = b0;
      this.index[k + 5] = b1;
    } else {
      this.index.fill(0, k, k + 6);
    }
    // The slot after the head is the oldest point: cut it loose so the ring doesn't join up.
    this.index.fill(0, i * 6, i * 6 + 6);

    this.head = (i + 1) % this.max;
    this.count = Math.min(this.count + 1, this.max);
    this.last.copy(at);
    this.hasLast = true;

    this.born.setX(i * 2, this.clock.value);
    this.born.setX(i * 2 + 1, this.clock.value);
    this.born.needsUpdate = true;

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

/**
 * Snow kicked up by the board's edge. Two kinds of particle, like real spray:
 * crisp grains and clumps that fly fast and fall in an arc, and a fine
 * powder mist that hangs, spreads and fades. Each grain gets its own
 * brightness and each puff its own ragged shape, shaded underneath, so the
 * spray reads as snow instead of one white blob. Nothing is drawn or sent to
 * the GPU while no snow is in the air.
 */
export class SnowSpray {
  readonly points: THREE.Points;
  private readonly n: number;
  private p: Float32Array;
  private v: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private alpha: Float32Array;
  private size: Float32Array;
  private crisp: Float32Array;
  private tone: Float32Array;
  private next = 0;
  /** Set by emit: shapes and brightness only change when a grain is thrown. */
  private thrown = false;
  /** Grains still in the air after the last update. */
  alive = 0;

  constructor(n = 900) {
    this.n = n;
    this.p = new Float32Array(n * 3);
    this.v = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.maxLife = new Float32Array(n).fill(1);
    this.alpha = new Float32Array(n);
    this.size = new Float32Array(n);
    this.crisp = new Float32Array(n);
    this.tone = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('crisp', new THREE.BufferAttribute(this.crisp, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('tone', new THREE.BufferAttribute(this.tone, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { scale: { value: 400 } },
      vertexShader: /* glsl */ `
        attribute float alpha; attribute float size; attribute float crisp; attribute float tone;
        varying float vA; varying float vC; varying float vT; uniform float scale;
        void main() {
          vA = alpha; vC = crisp; vT = tone;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          // Snow passing right by the lens thins out instead of covering the rider.
          vA *= smoothstep(0.5, 2.2, -mv.z);
          gl_PointSize = vA > 0.0 ? size * scale / -mv.z : 0.0;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vA; varying float vC; varying float vT;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d);
          if (r > 0.5) discard;
          // The brightness doubles as the seed of the shape.
          float s = vT * 157.0;
          vec2 q = d + 0.09 * sin(d.yx * 13.0 + s) * (1.0 - 1.6 * r);
          // Grains: a solid lump with a broken rim, lit from above.
          // Mist: three soft lobes, torn at the edge and blue underneath.
          float grain = 1.0 - smoothstep(0.16, 0.46, length(q * vec2(1.0, 1.0 + 0.3 * sin(s * 1.7))));
          vec2 o = 0.13 * vec2(sin(s), cos(s));
          float puff = (1.0 - smoothstep(0.0, 0.34, length(q - o))) + (1.0 - smoothstep(0.0, 0.31, length(q + o)))
            + 0.7 * (1.0 - smoothstep(0.0, 0.27, length(q - 1.4 * o.yx)));
          puff = min(1.0, puff * 0.72) * (1.0 - smoothstep(0.36, 0.5, r));
          float soft = mix(puff, grain, vC);
          float under = smoothstep(-0.3, 0.45, d.y);
          vec3 col = mix(vec3(0.95, 0.97, 1.0), vec3(0.74, 0.83, 0.97), under * mix(0.55, 0.7, vC)) * vT;
          gl_FragColor = vec4(col * 1.25, vA * soft);
          // Same look whether post effects are on (they tone-map at the end) or off (drawn straight to screen).
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
  }

  setScale(viewportHeight: number, fovDeg: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.scale.value =
      viewportHeight / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
  }

  /**
   * Emit `count` particles from `at`, thrown along `dir` with some spread.
   * `mist` = share that are fine powder (the rest are grains and clumps).
   * `along` = half the length of the contact it leaves from (a board edge, a
   * body); without it the snow leaves from a small patch.
   */
  emit(count: number, at: THREE.Vector3, dir: THREE.Vector3, speed: number, mist = 0.3, carry?: THREE.Vector3, along?: THREE.Vector3) {
    if (count > 0) this.thrown = true;
    for (let k = 0; k < count; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.n;
      const j = (Math.random() - 0.5) * 2;
      const base = i * 3;
      const wide = along ? 0.12 : 0.6;
      this.p[base] = at.x + (along ? along.x * j + (Math.random() - 0.5) * wide : j * 0.3);
      this.p[base + 1] = at.y + (along ? along.y * j : 0) + Math.random() * 0.1;
      this.p[base + 2] = at.z + (along ? along.z * j : 0) + (Math.random() - 0.5) * wide;
      const isMist = Math.random() < mist;
      const s = speed * (isMist ? 0.34 + Math.random() * 0.385 : 0.5 + Math.random() * 0.8);
      const up = isMist ? 0.6 + Math.random() * 1.0 : 1.2 + Math.random() * 2.6 + speed * 0.14;
      const spread = isMist ? 1.0 : 1.6;
      this.v[base] = dir.x * s + (Math.random() - 0.5) * spread;
      this.v[base + 1] = up + dir.y * s * 0.5;
      this.v[base + 2] = dir.z * s + (Math.random() - 0.5) * spread;
      if (carry) {
        this.v[base] += carry.x;
        this.v[base + 1] += carry.y;
        this.v[base + 2] += carry.z;
      }
      this.maxLife[i] = this.life[i] = isMist ? 0.9 + Math.random() * 0.9 : 0.45 + Math.random() * 0.55;
      // Grains: 2-7 cm, the odd bigger clump. Mist: wide and faint.
      this.size[i] = isMist ? 0.3 + Math.random() * 0.42 : Math.random() < 0.14 ? 0.08 + Math.random() * 0.08 : 0.025 + Math.random() * 0.045;
      this.crisp[i] = isMist ? 0 : 1;
      this.tone[i] = 0.82 + Math.random() * 0.22;
    }
  }

  update(dt: number) {
    if (!this.alive && !this.thrown) return;
    const drag = Math.exp(-2.2 * dt), mistDrag = Math.exp(-3.5 * dt);
    let alive = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      alive++;
      const mist = this.crisp[i] < 0.5;
      // Grains fly ballistic (little drag, full gravity); mist slows fast and barely falls.
      const dg = mist ? mistDrag : drag;
      this.v[i * 3] *= dg;
      this.v[i * 3 + 2] *= dg;
      this.v[i * 3 + 1] = this.v[i * 3 + 1] * dg - (mist ? 1.2 : 9) * dt;
      this.p[i * 3] += this.v[i * 3] * dt;
      this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt;
      this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      const t = this.life[i] / this.maxLife[i];
      if (mist) {
        this.alpha[i] = Math.min(1, t * 1.4) * Math.min(1, (1 - t) * 6) * 0.22;
        this.size[i] += dt * 0.9; // powder spreads as it hangs
      } else this.alpha[i] = Math.min(1, t * 2.5) * 0.95;
    }
    this.alive = alive;
    this.points.visible = alive > 0;
    const g = this.points.geometry;
    g.getAttribute('position').needsUpdate = true;
    g.getAttribute('alpha').needsUpdate = true;
    g.getAttribute('size').needsUpdate = true;
    if (!this.thrown) return;
    this.thrown = false;
    g.getAttribute('crisp').needsUpdate = true;
    g.getAttribute('tone').needsUpdate = true;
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
    const geo = new THREE.SphereGeometry(1, 9, 6);
    const mat = new THREE.MeshStandardMaterial({ color: 0xe6edf6, roughness: 0.95, metalness: 0, flatShading: false });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, this.m);
    // Only the clumps actually thrown get drawn (none until the first crash).
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  private put(at: THREE.Vector3, size: number) {
    this.q.setFromEuler(this.e.set(Math.random() * 0.6, Math.random() * Math.PI * 2, Math.random() * 0.6));
    this.s.set(size * (0.8 + Math.random() * 0.6), size * (0.45 + Math.random() * 0.35), size * (0.8 + Math.random() * 0.6));
    this.m.compose(at, this.q, this.s);
    this.mesh.setMatrixAt(this.next, this.m);
    this.next = (this.next + 1) % this.max;
    this.mesh.count = Math.min(this.max, Math.max(this.mesh.count, this.next === 0 ? this.max : this.next));
    this.mesh.visible = true;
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
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.next = 0;
  }
}

/** Canvas texture of a body pressed into snow: a soft blue-grey hollow with a bright rim. */
function bodyImprintTexture(): THREE.Texture {
  const W = 256, H = 512;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  const shape = (inset: number) => {
    g.beginPath();
    // Head
    g.ellipse(W / 2, 62, 34 - inset, 40 - inset, 0, 0, Math.PI * 2);
    // Torso
    g.roundRect(W / 2 - 52 + inset, 100 + inset, 104 - inset * 2, 170 - inset * 2, 40);
    // Arms flung out
    for (const s of [-1, 1]) {
      g.save();
      g.translate(W / 2 + s * 46, 120);
      g.rotate(s * -0.55);
      g.roundRect(-16 + inset, -4 + inset, 32 - inset * 2, 150 - inset * 2, 16);
      g.restore();
    }
    // Legs, a bit apart, ending at the board
    for (const s of [-1, 1]) {
      g.save();
      g.translate(W / 2 + s * 26, 250);
      g.rotate(s * -0.12);
      g.roundRect(-24 + inset, 0 + inset, 48 - inset * 2, 200 - inset * 2, 22);
      g.restore();
    }
  };
  // Raised rim of pushed-up snow
  g.filter = 'blur(10px)';
  g.fillStyle = 'rgba(255,255,255,0.75)';
  shape(-10);
  g.fill();
  // The hollow, shadowed blue, deepest in the middle
  g.filter = 'blur(6px)';
  g.fillStyle = 'rgba(120,145,185,0.9)';
  shape(0);
  g.fill();
  g.filter = 'blur(10px)';
  g.fillStyle = 'rgba(85,108,150,0.85)';
  shape(14);
  g.fill();
  // Board slot across the feet
  g.filter = 'blur(5px)';
  g.fillStyle = 'rgba(80,100,140,0.85)';
  g.fillRect(W / 2 - 100, 452, 200, 34);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Body-shaped holes left in the snow where a falling rider slams in and
 * where they come to rest (instead of a flat track).
 */
export class BodyImprints {
  readonly group = new THREE.Group();
  private pool: THREE.Mesh[] = [];
  private next = 0;
  constructor(max = 24) {
    const geo = new THREE.PlaneGeometry(0.95, 1.9);
    geo.rotateX(-Math.PI / 2); // lie flat, long axis along local z
    const mat = new THREE.MeshStandardMaterial({
      map: bodyImprintTexture(),
      transparent: true,
      depthWrite: false,
      roughness: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    for (let i = 0; i < max; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      m.receiveShadow = true;
      this.pool.push(m);
      this.group.add(m);
    }
  }
  /** Press a body into the snow at `at`, lying along `dir`, on a slope with normal `n`. */
  stamp(at: THREE.Vector3, dir: THREE.Vector3, n: THREE.Vector3, scale = 1, spin = 0) {
    const m = this.pool[this.next];
    this.next = (this.next + 1) % this.pool.length;
    const z = dir.clone().addScaledVector(n, -dir.dot(n));
    if (z.lengthSq() < 1e-6) z.set(0, 0, 1).addScaledVector(n, -n.z);
    z.normalize().applyAxisAngle(n, spin);
    const x = new THREE.Vector3().crossVectors(n, z).normalize();
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, n, z));
    m.position.copy(at).addScaledVector(n, 0.02);
    m.scale.setScalar(scale);
    m.visible = true;
  }
  clear() {
    for (const m of this.pool) m.visible = false;
  }
}
