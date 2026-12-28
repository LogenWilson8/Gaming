/** Ice crystals anchored to the slope. Only the sun's direct contribution
 * lights them. Fade the subpixel ones before they start to crawl. */
export const snowGlints = `
  vec2 crystal = snowAt * 7.2;
  vec2 seed = fract(floor(crystal) * vec2(0.1031, 0.11369));
  seed += dot(seed, seed.yx + 19.19);
  float facet = fract(seed.x * seed.y);
  vec2 offset = fract(crystal) - 0.5;
  float flash = smoothstep(0.94, 0.99, facet) * max(0.0, 1.0 - 48.0 * dot(offset, offset));
  reflectedLight.directSpecular += vec3(1.0, 0.96, 0.86) * reflectedLight.directDiffuse
    * flash * (1.0 - smoothstep(0.12, 0.42, footprint)) * min(1.0, sparkleQuality) * .85;
`;
