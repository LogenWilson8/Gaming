import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

/**
 * Photo-scanned assets (CC0, from Poly Haven) that replace the code-generated
 * snow, rock and sky when they are present in public/assets/polyhaven/.
 * They are fetched and compressed by scripts/fetch_polyhaven.py, which also
 * writes manifest.json. If the manifest is missing the game keeps its
 * procedural look, so nothing breaks.
 */

export interface PhotoTextureInfo {
  id: string;
  name: string;
  /** Real-world width of one tile, in metres. */
  meters: number;
  diff: string;
  diffLo: string;
  nor: string;
  norLo: string;
  rough: string;
  avg: [number, number, number];
}

export interface PhotoSkyInfo {
  id: string;
  name: string;
  env: string;
  bg: string;
  bgLo: string;
  /** Direction to the sun in the unrotated HDRI (three.js equirect convention). */
  sunDir: [number, number, number];
  /** sRGB colours sampled from the photo, for fog and haze. */
  horizon: [number, number, number];
  zenith: [number, number, number];
  envIntensity?: number;
  bgIntensity?: number;
}

export interface PhotoManifest {
  sky?: PhotoSkyInfo;
  snow?: PhotoTextureInfo;
  /** Second snow scan, blended in patches over the first so the run isn't one repeating texture. */
  snow2?: PhotoTextureInfo;
  rock?: PhotoTextureInfo;
}

export interface PhotoTextureSet {
  info: PhotoTextureInfo;
  map: THREE.Texture;
  normal: THREE.Texture;
  rough: THREE.Texture;
  /** Copies of the set tiled so one tile covers `meters` in a mesh whose UV unit is `uvUnit` metres. */
  tiled(uvUnit: number): { map: THREE.Texture; normal: THREE.Texture; rough: THREE.Texture };
}

export interface PhotoSky {
  info: PhotoSkyInfo;
  background: THREE.Texture;
  envHdr: THREE.DataTexture;
}

export interface PhotoAssets {
  sky?: PhotoSky;
  snow?: PhotoTextureSet;
  snow2?: PhotoTextureSet;
  rock?: PhotoTextureSet;
}

// Read lazily so the module also loads in Node (the labs import the world code).
const baseUrl = () => `${(import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'}assets/polyhaven/`;

export async function loadPhotoAssets(lowRes: boolean, anisotropy: number, opts: { sky?: boolean } = {}): Promise<PhotoAssets | null> {
  let manifest: PhotoManifest;
  try {
    const res = await fetch(baseUrl() + 'manifest.json', { cache: 'no-cache' });
    if (!res.ok) return null;
    manifest = await res.json();
  } catch {
    return null;
  }
  const texLoader = new THREE.TextureLoader();
  const tex = (file: string, srgb: boolean) =>
    texLoader.loadAsync(baseUrl() + file).then((t) => {
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = anisotropy;
      return t;
    });

  const loadSet = async (info: PhotoTextureInfo): Promise<PhotoTextureSet> => {
    const [map, normal, rough] = await Promise.all([
      tex(lowRes ? info.diffLo : info.diff, true),
      tex(lowRes ? info.norLo : info.nor, false),
      tex(info.rough, false),
    ]);
    return {
      info,
      map,
      normal,
      rough,
      tiled(uvUnit) {
        // Clones share the uploaded image, so this costs no extra GPU memory.
        const r = uvUnit / info.meters;
        const c = (t: THREE.Texture) => {
          const k = t.clone();
          k.repeat.set(r, r);
          return k;
        };
        return { map: c(map), normal: c(normal), rough: c(rough) };
      },
    };
  };

  const loadSky = async (info: PhotoSkyInfo): Promise<PhotoSky> => {
    const [background, envHdr] = await Promise.all([
      tex(lowRes ? info.bgLo : info.bg, true),
      new HDRLoader().setDataType(THREE.FloatType).loadAsync(baseUrl() + info.env),
    ]);
    normaliseSky(envHdr);
    background.mapping = THREE.EquirectangularReflectionMapping;
    background.wrapS = THREE.RepeatWrapping;
    background.wrapT = THREE.ClampToEdgeWrapping;
    envHdr.mapping = THREE.EquirectangularReflectionMapping;
    return { info, background, envHdr };
  };

  // Each part is optional; a failed download just keeps that part procedural.
  const settle = async <T>(p: Promise<T> | undefined) => {
    try {
      return await p;
    } catch (e) {
      console.warn('[photo assets]', e);
      return undefined;
    }
  };
  const [sky, snow, snow2, rock] = await Promise.all([
    settle(opts.sky !== false && manifest.sky ? loadSky(manifest.sky) : undefined),
    settle(manifest.snow && loadSet(manifest.snow)),
    settle(manifest.snow2 && loadSet(manifest.snow2)),
    settle(manifest.rock && loadSet(manifest.rock)),
  ]);
  return { sky, snow, snow2, rock };
}

/**
 * The game already has a real directional sun with shadows, so the HDRI's own
 * sun is clamped out of the image-based light (otherwise everything is lit
 * twice and blows out). The sky is also scaled to a known brightness so every
 * panorama sits at the same exposure.
 */
function normaliseSky(tex: THREE.DataTexture) {
  const d = tex.image.data as Float32Array;
  const { width: w, height: h } = tex.image;
  const lums: number[] = [];
  // Sample the upper hemisphere (top half of the equirect).
  for (let y = 0; y < h / 2; y += 4)
    for (let x = 0; x < w; x += 4) {
      const i = (y * w + x) * 4;
      lums.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
    }
  lums.sort((a, b) => a - b);
  const sky = lums[Math.floor(lums.length * 0.5)] || 1;
  const scale = 1 / sky;
  const cap = 3;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i] * scale, g = d[i + 1] * scale, b = d[i + 2] * scale;
    const m = Math.max(r, g, b);
    if (m > cap) {
      const k = cap / m;
      r *= k; g *= k; b *= k;
    }
    d[i] = r; d[i + 1] = g; d[i + 2] = b;
  }
  tex.needsUpdate = true;
}

/** Swap a material's maps for a photo-scanned set. Keeps any shader hooks (e.g. snow sparkle). */
export function applyTextureSet(
  mat: THREE.MeshStandardMaterial,
  set: PhotoTextureSet,
  uvUnit: number,
  opts: { normalScale?: number; roughness?: number; color?: boolean } = {},
) {
  const t = set.tiled(uvUnit);
  if (opts.color !== false) mat.map = t.map;
  mat.normalMap = t.normal;
  mat.normalScale.setScalar(opts.normalScale ?? 1);
  mat.roughnessMap = t.rough;
  if (opts.roughness !== undefined) mat.roughness = opts.roughness;
  mat.needsUpdate = true;
}

/**
 * World-space triplanar rock on vertex-coloured terrain: wherever the vertex
 * colour is dark (exposed rock), the scanned rock texture takes over. Snowy
 * vertices are left alone. Chains with any existing onBeforeCompile hook.
 */
export function addTriplanarRock(mat: THREE.MeshStandardMaterial, rock: PhotoTextureSet, metersPerTile: number) {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  const avg = new THREE.Color().setRGB(...rock.info.avg, THREE.SRGBColorSpace);
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.uniforms.rockMap = { value: rock.map };
    shader.uniforms.rockScale = { value: 1 / metersPerTile };
    shader.uniforms.rockAvg = { value: new THREE.Vector3(avg.r, avg.g, avg.b) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockWorld;\nvarying vec3 vRockNormal;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vRockWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vRockNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRockWorld; varying vec3 vRockNormal;
        uniform sampler2D rockMap; uniform float rockScale; uniform vec3 rockAvg;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        #ifdef USE_COLOR
        {
          float lum = dot(vColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          float rockMask = 1.0 - smoothstep(0.18, 0.45, lum);
          if (rockMask > 0.0) {
            vec3 w = pow(abs(normalize(vRockNormal)), vec3(4.0));
            w /= (w.x + w.y + w.z);
            vec3 p = vRockWorld * rockScale;
            vec3 r = texture2D(rockMap, p.zy).rgb * w.x + texture2D(rockMap, p.xz).rgb * w.y + texture2D(rockMap, p.xy).rgb * w.z;
            // Keep the painted tone (fog-matched) but take the photo's detail.
            vec3 detail = r / max(rockAvg, vec3(0.02));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * detail, rockMask);
          }
        }
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => prevKey() + '|rock-triplanar';
  mat.needsUpdate = true;
}

/**
 * Layer a photo-scanned snow set over a material's own maps instead of replacing
 * them, so the groomed run keeps its corduroy while picking up real snow grain,
 * crust and colour variation. Normals are combined with whiteout blending; the
 * photo colour is applied as a detail ratio around its average, so overall
 * brightness stays where the procedural look put it.
 *
 * `ratio` = how many photo tiles fit in one tile of the material's own maps.
 */
export function addDetailSet(
  mat: THREE.MeshStandardMaterial,
  set: PhotoTextureSet,
  ratio: number,
  opts: { normal?: number; color?: number; roughness?: number; alt?: PhotoTextureSet; altPatch?: number } = {},
) {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  const avg = new THREE.Color().setRGB(...set.info.avg, THREE.SRGBColorSpace);
  const t = set.tiled(1);
  const alt = opts.alt;
  const ta = alt ? alt.tiled(1) : t;
  const altAvg = alt ? new THREE.Color().setRGB(...alt.info.avg, THREE.SRGBColorSpace) : avg;
  // Roughness varies with the scan (icy patches shine, powder stays matte).
  mat.roughnessMap = set.tiled(ratio * set.info.meters).rough;
  if (opts.roughness !== undefined) mat.roughness = opts.roughness;
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.uniforms.detailNormal = { value: t.normal };
    shader.uniforms.detailMap = { value: t.map };
    shader.uniforms.detailRatio = { value: ratio };
    shader.uniforms.detailNormalScale = { value: opts.normal ?? 0.8 };
    shader.uniforms.detailColor = { value: opts.color ?? 0.6 };
    shader.uniforms.detailAvg = { value: new THREE.Vector3(avg.r, avg.g, avg.b) };
    shader.uniforms.altNormal = { value: ta.normal };
    shader.uniforms.altMap = { value: ta.map };
    shader.uniforms.altAvg = { value: new THREE.Vector3(altAvg.r, altAvg.g, altAvg.b) };
    shader.uniforms.altOn = { value: alt ? 1 : 0 };
    shader.uniforms.altPatch = { value: opts.altPatch ?? 0.15 };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D detailNormal; uniform sampler2D detailMap;
        uniform float detailRatio; uniform float detailNormalScale; uniform float detailColor; uniform vec3 detailAvg;
        uniform sampler2D altNormal; uniform sampler2D altMap; uniform vec3 altAvg; uniform float altOn; uniform float altPatch;
        // Smooth value noise: big soft patches where the second snow scan shows
        // through (wind-packed vs fresh), so the run doesn't look like one tile.
        float dHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float dNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(dHash(i), dHash(i + vec2(1, 0)), f.x), mix(dHash(i + vec2(0, 1)), dHash(i + vec2(1, 1)), f.x), f.y);
        }
        float altMask(vec2 uv) {
          vec2 q = uv * altPatch;
          float n = dNoise(q) * 0.65 + dNoise(q * 2.7 + 5.3) * 0.35;
          return altOn * smoothstep(0.42, 0.62, n);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        #ifdef USE_MAP
        {
          vec3 dc = texture2D(detailMap, vMapUv * detailRatio).rgb / max(detailAvg, vec3(0.02));
          vec3 ac = texture2D(altMap, vMapUv * detailRatio * 0.83 + 0.37).rgb / max(altAvg, vec3(0.02));
          // Wind-packed patches read a touch bluer and greyer than fresh snow.
          float am = altMask(vMapUv);
          dc = mix(dc, ac * vec3(0.93, 0.96, 1.02), am);
          // Very broad light/shade drift so the run isn't uniform from afar.
          dc *= 0.97 + 0.06 * dNoise(vMapUv * altPatch * 0.35 + 11.0) * altOn;
          diffuseColor.rgb *= mix(vec3(1.0), dc, detailColor);
        }
        #endif`,
      )
      .replace(
        'normal = normalize( tbn * mapN );',
        `{
          vec3 dn = mix(texture2D(detailNormal, vNormalMapUv * detailRatio).xyz,
                        texture2D(altNormal, vNormalMapUv * detailRatio * 0.83 + 0.37).xyz,
                        altMask(vNormalMapUv)) * 2.0 - 1.0;
          dn.xy *= detailNormalScale;
          mapN = vec3(mapN.xy + dn.xy, mapN.z * dn.z);
        }
        normal = normalize( tbn * mapN );`,
      );
  };
  mat.customProgramCacheKey = () => prevKey() + '|detail-set' + (alt ? '-alt' : '');
  mat.needsUpdate = true;
}
