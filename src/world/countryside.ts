import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Rail } from '../rider/rider';
import type { SolidKind } from '../rider/splat';
import { landmarks } from './countryLandmarks';
import { buildMountain } from './mountain';
import { buildConifers } from './trees';
import { buildRocks, type RockSpot } from './rocks';
import { buildRiddenLines, gridHeight, makeSnowTextures, SNOW_TILE, timberSkin } from './surfaces';
import { GROUND_ORDER, Powder, trailSnow } from './powder';
import { bakeSnowShade } from './terrainShade';
import { addTriplanarRock, type PhotoAssets } from './photoAssets';
import { fbm, mulberry32 } from './noise';
import { cuts, depth, END, FINISH, HALF, height, logs, openLine, pitch, radius } from './countryTerrain';

const phone = matchMedia('(pointer: coarse)').matches;
type Kernel = typeof RAPIER;

export class Countryside {
  readonly frame = new THREE.Group();
  readonly finishZ = FINISH;
  readonly bottomY = -END * Math.sin(pitch);
  readonly rails: Rail[] = [];
  readonly pipes = [];
  readonly kickers: { start: THREE.Vector3; lip: THREE.Vector3; halfWidth: number }[] = [];
  readonly solids = new Map<number, SolidKind>();
  readonly solidMaterials: THREE.MeshStandardMaterial[] = [];
  readonly snowTex = makeSnowTextures();
  readonly powder: Powder;
  private lift: ReturnType<typeof landmarks>;
  private forest: ReturnType<typeof buildConifers>;
  private snow: THREE.Mesh;
  private ground: (x: number, z: number) => number;

  constructor(scene: THREE.Scene, world: RAPIER.World, R: Kernel) {
    this.frame.rotation.x = pitch;
    scene.add(this.frame);
    this.frame.updateMatrixWorld();
    const geo = new THREE.PlaneGeometry(2 * HALF, END + 20, 2 * HALF, END + 20);
    const pos = geo.getAttribute('position'), uv = geo.getAttribute('uv');
    const bed = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; ++i) {
      const x = i % (2 * HALF + 1) - HALF, z = Math.floor(i / (2 * HALF + 1)) - 20;
      const h = height(x, z);
      pos.setXYZ(i, x, h, z);
      uv.setXY(i, x / SNOW_TILE, z / SNOW_TILE);
      bed[i * 3] = x;
      bed[i * 3 + 1] = h;
      bed[i * 3 + 2] = z;
    }
    // Build the same bed in strips to bound Rapier scratch space. Adjacent
    // strips share a row of vertices, but never duplicate a triangle.
    const stride = 2 * HALF + 1;
    for (let j = 0; j < END + 20; j += 180) {
      const end = Math.min(j + 180, END + 20);
      const verts = bed.subarray(j * stride * 3, (end + 1) * stride * 3);
      const idx = new Uint32Array(geo.index!.array.slice(j * 12 * HALF, end * 12 * HALF));
      for (let k = 0; k < idx.length; ++k) idx[k] -= j * stride;
      world.createCollider(R.ColliderDesc.trimesh(verts, idx, R.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setRotation(this.frame.quaternion).setFriction(.05).setFrictionCombineRule(R.CoefficientCombineRule.Min));
    }
    this.powder = new Powder(geo, pitch, depth, () => 0);
    geo.computeVertexNormals();
    this.powder.shade(geo);
    this.ground = gridHeight(geo);
    this.snow = new THREE.Mesh(geo, trailSnow(this.snowTex));
    this.snow.renderOrder = GROUND_ORDER;
    this.snow.receiveShadow = true;
    this.frame.add(this.snow);
    this.dress(geo, world, R);
    this.lift = landmarks(this.frame, geo, this.ground, world, R, this.solids, this.solidMaterials);
    this.frame.add(buildRiddenLines(this.ground, HALF - 22, FINISH, phone ? 52 : 113));
    this.forest = this.glades(scene, world, R);
    this.skyline(scene, world, R);
  }

  slopeToWorld(x: number, y: number, z: number) {
    return new THREE.Vector3(x, y, z).applyMatrix4(this.frame.matrixWorld);
  }

  worldToSlope(p: THREE.Vector3) { return this.frame.worldToLocal(p.clone()); }
  applyPhotoAssets(assets: PhotoAssets) {
    if (assets.rock) for (const material of this.solidMaterials) addTriplanarRock(material, assets.rock, 3);
  }

  setTreeDetail(ultra: boolean) { this.forest.ultra = ultra; }

  update(dt: number, eye: THREE.Vector3, rider: THREE.Vector3, view?: THREE.Frustum | null) {
    const z = Math.floor(eye.z * Math.cos(pitch) - eye.y * Math.sin(pitch)) + 20;
    const first = Math.max(0, z - (phone ? 135 : 290)), row = 2 * HALF * 6;
    this.snow.geometry.setDrawRange(first * row, (z + (phone ? 480 : 720) - first) * row);
    this.lift(dt, z - 20);
    this.forest.updateLod(eye, dt, rider, view);
  }

  private dress(geo: THREE.PlaneGeometry, world: RAPIER.World, R: Kernel) {
    const color = geo.getAttribute('color');
    // A narrow dye strip follows the same two triangles per cell as the
    // snow. Keep the wild lips bare so they read differently at speed.
    const paint: number[] = [];
    const stripe = (x: number, z: number, dx: number, dz: number, wide: number) => {
      const steps = Math.ceil(Math.hypot(dx, dz) * 4);
      const vx = dz === 0 ? 0 : wide, vz = dx === 0 ? 0 : wide;
      const vertex = (i: number, edge: number) => {
        const a = x + i * dx / steps + vx * edge, b = z + i * dz / steps + vz * edge;
        paint.push(a, this.ground(a, b) + .032, b);
      };
      for (let i = 0; i < steps; i++) {
        vertex(i, -1); vertex(i, 1); vertex(i + 1, 1);
        vertex(i, -1); vertex(i + 1, 1); vertex(i + 1, -1);
      }
    };
    for (const [x, z, len, , w] of cuts) {
      stripe(x - w, z - .45, w * 2, 0, .14);
      for (const side of [-1, 1]) stripe(x + side * w, z - len, 0, len, .085);
      const start = this.slopeToWorld(x, height(x, z - len), z - len);
      const lip = this.slopeToWorld(x, height(x, z), z);
      this.kickers.push({ start, lip, halfWidth: w });
      for (let j = -len; j <= 0; j++) for (let i = -w; i <= w; i++) {
        if (!j || Math.abs(i) === w) color.setXYZ((z + j + 20) * (2 * HALF + 1) + x + i + HALF, .07, .49, .64);
      }
    }
    stripe(-HALF, FINISH, HALF * 2, 0, .42);
    const marks = new THREE.BufferGeometry();
    marks.setAttribute('position', new THREE.Float32BufferAttribute(paint, 3));
    this.frame.add(new THREE.Mesh(marks, new THREE.MeshBasicMaterial({
      color: 0x198ca8, side: THREE.DoubleSide, transparent: true, opacity: .80, depthWrite: false,
    })));
    const bark = new THREE.MeshStandardMaterial({ color: 0x794425, map: timberSkin(), roughness: .94 });
    const wood = new THREE.MeshStandardMaterial({ color: 0xeeb776, map: timberSkin() });
    const log = (x: number, z: number, len: number, y: number, yaw: number, grind: boolean) => {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 14), [bark, wood, wood]);
      mesh.position.set(x, y, z);
      const dx = Math.sin(yaw) * len / 2, dz = Math.cos(yaw) * len / 2;
      const rise = grind ? 0 : this.ground(x + dx, z + dz) - this.ground(x - dx, z - dz);
      mesh.rotation.set(Math.PI / 2 - Math.atan2(rise, len), yaw, 0, 'YXZ');
      mesh.receiveShadow = mesh.castShadow = true;
      this.frame.add(mesh);
      const p = this.slopeToWorld(x, y, z);
      const q = this.frame.quaternion.clone().multiply(mesh.quaternion);
      const body = world.createCollider(R.ColliderDesc.cylinder(len / 2, radius)
        .setTranslation(p.x, p.y, p.z).setRotation(q).setFriction(grind ? .02 : .4));
      if (grind) {
        this.rails.push({ a: this.slopeToWorld(x - dx, y + radius, z - dz),
          b: this.slopeToWorld(x + dx, y + radius, z + dz), halfWidth: .19, kind: 'rail' });
        this.powder.shelter(x, z - len / 2, 1.4, .25, len);
      } else this.solids.set(body.handle, 'tree');
    };
    for (const [x, z, len, dx] of logs) {
      log(x + dx / 2, z + len / 2, Math.hypot(dx, len), height(x, z) - radius, Math.atan2(dx, len), true);
    }

    for (let i = 0; i < 2 * HALF + 1; i++) {
      color.setXYZ((FINISH + 20) * (2 * HALF + 1) + i, .08, .44, .59);
    }
  }

  private glades(scene: THREE.Scene, world: RAPIER.World, R: Kernel) {
    const rocks: RockSpot[] = [], rand = mulberry32(734);
    const positions: THREE.Vector3[] = [];
    const occupied = new Set<number>();
    for (let i = 0; i < 16100; ++i) {
      const x = (rand() * 2 - 1) * (HALF - 5), z = rand() * (FINISH - 60) - 12;
      const grove = fbm(x / 33, z / 95, 3, 807);
      if (openLine(x, z) || grove < (Math.abs(x) > 68 ? .36 : .52) || (z < 64 && Math.abs(x) < 15)) continue;
      const key = Math.floor(z / 5) * 48 + Math.floor(x / 5);
      if (occupied.has(key)) continue;
      occupied.add(key);
      const p = this.slopeToWorld(x, this.ground(x, z) - .14, z);
      if (rand() < .12) {
        const size = .85 + 2.15 * rand();
        rocks.push({ p, size, n: this.powder.up, collide: true });
        this.powder.shelter(x, z, size + 1, .31);
      } else positions.push(p);
    }
    const stone = buildRocks(rocks, world, R, this.solids);
    scene.add(stone.group);
    this.solidMaterials.push(stone.material);
    // Small stands step up past the piste edge, rooted on the same
    // triangles as the return banks. Keep wide sightlines into each bowl.
    for (let i = 0; i < 4900; i++) {
      const side = rand() < .5 ? 1 : -1, z = Math.floor(rand() * FINISH);
      const d = 2 + Math.floor(rand() ** 1.45 * 9);
      if (fbm(side * d * .29, z / 54, 3, 287) < .44) continue;
      const j = Math.floor(z / 10) * 10;
      const key = (side * d + 12) * 10000 + Math.floor(z / 4);
      if (occupied.has(key + 1000000)) continue;
      occupied.add(key + 1000000);
      const y = THREE.MathUtils.lerp(this.flank(side, d * d, j), this.flank(side, d * d, j + 10), (z - j) / 10);
      positions.push(this.slopeToWorld(side * (HALF - 1 + d * d), y - .33, z));
    }
    let i = 0;
    const forest = buildConifers(positions.length, random => {
      if (i === positions.length) return null;
      return { p: positions[i++], scale: .57 + random() * .99 };
    }, 316, HALF, (wells, p, scale) => {
      const local = this.worldToSlope(p);
      this.powder.shelter(local.x, local.z, 3.4 * scale, .31);
      wells.add(p.x, p.y + .14, p.z, scale, 0, -Math.tan(pitch));
    }, (p, r, h) => {
      const desc = R.ColliderDesc.cylinder(h / 2, r).setTranslation(p.x, p.y + h / 2, p.z).setFriction(.5);
      this.solids.set(world.createCollider(desc).handle, 'tree');
    });
    scene.add(forest);
    return forest;
  }

  private flank(side: number, d: number, z: number) {
    const h = height(side * HALF, Math.max(-20, Math.min(END, z)));
    const noise = fbm(d / 240 + side * 15, z / 295, 5, 71);
    const teeth = Math.abs(Math.sin(z / 157 + side * 3.8 + d / 290));
    const rise = (.06 + noise * .71 + .68 * teeth ** 3) * Math.min(d, 650);
    const spur = (fbm(d / 23, z / 47, 3, 911) - .5) * Math.min(d * .58, 75);
    // The old three-metre overlap would leave a trough beside the join.
    // Ease back to the existing flank beyond the first tree rows.
    const blend = THREE.MathUtils.smoothstep(d, 4, 25);
    return h + THREE.MathUtils.lerp(1, rise + spur - d * .24 - 3, blend);
  }

  private skyline(scene: THREE.Scene, world: RAPIER.World, R: Kernel) {
    const distant = buildMountain({ lowDetail: phone, slopeDeg: THREE.MathUtils.radToDeg(pitch) });
    distant.mesh.position.set(0, this.bottomY - 90, FINISH * Math.cos(pitch));
    // Carve the corridor out of the old summit backdrop. Its near ridge
    // otherwise crosses the camera on the long approach to the valley.
    const summit = distant.mesh.geometry.getAttribute('position');
    for (let i = 0; i < summit.count; i++) {
      const z = summit.getZ(i) + distant.mesh.position.z;
      const valley = -Math.tan(pitch) * z - 125 - distant.mesh.position.y;
      const edge = THREE.MathUtils.smoothstep(Math.abs(summit.getX(i)), 340, 1200);
      const weight = (1 - edge) * THREE.MathUtils.smoothstep(z, -950, -200)
        * (1 - THREE.MathUtils.smoothstep(z, FINISH, FINISH + 400));
      summit.setY(i, THREE.MathUtils.lerp(summit.getY(i), Math.min(summit.getY(i), valley), weight));
    }
    distant.mesh.geometry.computeVertexNormals();
    scene.add(distant.mesh);
    // Meet the trail's one-metre edge exactly. A sunken overlap lets a
    // returning rider pass under the trail. Join to the first tree row
    // three metres out, matching its ten-metre triangles on the outside.
    for (const side of [-1, 1]) for (const join of [false, true]) {
      const cols = join ? 1 : 53;
      const geo = new THREE.PlaneGeometry(1, 1, cols, join ? END + 20 : END / 10 + 100);
      const p = geo.getAttribute('position');
      for (let i = 0; i < p.count; ++i) {
        const j = i % (cols + 1), col = side > 0 ? j : cols - j;
        const row = Math.floor(i / (cols + 1));
        if (join) {
          const z = row - 20, start = Math.floor(z / 10) * 10;
          const y = col === 0 ? height(side * HALF, z)
            : THREE.MathUtils.lerp(this.flank(side, 4, start), this.flank(side, 4, start + 10), (z - start) / 10);
          p.setXYZ(i, side * (HALF + col * 3), y, z);
        } else {
          const d = (col + 2) ** 2, z = row * 10 - 500;
          p.setXYZ(i, side * (HALF - 1 + d), this.flank(side, d, z), z);
        }
      }
      geo.computeVertexNormals();
      bakeSnowShade(geo, { cavity: 1.2, toWorld: this.frame.matrixWorld });
      const color = geo.getAttribute('color'), normal = geo.getAttribute('normal');
      for (let i = 0; i < p.count; i++) {
        const crag = THREE.MathUtils.smoothstep(1 - normal.getY(i), .27, .52);
        const light = 1 - crag * (.74 + .13 * Math.sin(p.getY(i) / 6));
        color.setXYZ(i,color.getX(i)*light,color.getY(i)*light,color.getZ(i)*light);
      }
      const wall = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 }));
      this.solidMaterials.push(wall.material);
      wall.receiveShadow = true;
      this.frame.add(wall);
      world.createCollider(R.ColliderDesc.trimesh(p.array as Float32Array, new Uint32Array(geo.index!.array), R.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setRotation(this.frame.quaternion).setFriction(.06));
    }
  }
}
