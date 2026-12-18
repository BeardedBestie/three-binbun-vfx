// Procedural, tileable noise textures standing in for Godot's NoiseTexture2D + FastNoiseLite.
// Everything is generated at runtime so the library ships with no binary assets.
import * as THREE from 'three';

function hash(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed + 1, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const mod = (a, n) => ((a % n) + n) % n;
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

/** Periodic gradient noise in roughly [-1, 1]. */
function perlin(x, y, period, seed) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const g = (ix, iy, dx, dy) => {
    const a = hash(mod(ix, period), mod(iy, period), seed) * Math.PI * 2;
    return Math.cos(a) * dx + Math.sin(a) * dy;
  };
  const u = fade(fx);
  const v = fade(fy);
  const a = g(x0, y0, fx, fy);
  const b = g(x0 + 1, y0, fx - 1, fy);
  const c = g(x0, y0 + 1, fx, fy - 1);
  const d = g(x0 + 1, y0 + 1, fx - 1, fy - 1);
  return (a + (b - a) * u + (c + (d - c) * u - (a + (b - a) * u)) * v) * 1.41;
}

/** Periodic cellular (Worley) F1 distance. */
function cellular(x, y, period, seed, squared) {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  let best = 1e9;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const ix = cx + i;
      const iy = cy + j;
      const wx = mod(ix, period);
      const wy = mod(iy, period);
      const px = ix + 0.5 + (hash(wx, wy, seed) - 0.5) * 0.874;
      const py = iy + 0.5 + (hash(wx, wy, seed + 57) - 0.5) * 0.874;
      const dx = px - x;
      const dy = py - y;
      const d = dx * dx + dy * dy;
      if (d < best) best = d;
    }
  }
  return squared ? best : Math.sqrt(best);
}

const cache = new Map();

/**
 * Build (or fetch from cache) a seamless greyscale noise texture.
 * @param {object} o
 * @param {'simplex'|'cellular'} [o.type] base noise (gradient noise stands in for simplex)
 * @param {number} [o.cells] feature count across the texture (≈ frequency × 512 in Godot)
 * @param {number} [o.octaves]
 * @param {'fbm'|'ridged'} [o.fractal]
 * @param {number} [o.warp] domain-warp amplitude in UV units
 * @param {boolean} [o.squared] cellular: squared euclidean distance
 * @param {number} [o.seed]
 * @param {number} [o.size] texture size in pixels
 */
export function noiseTexture(o = {}) {
  const opts = { type: 'simplex', cells: 5, octaves: 1, fractal: 'fbm', warp: 0, squared: false, seed: 0, size: 256, ...o };
  const key = JSON.stringify(opts);
  if (cache.has(key)) return cache.get(key);
  const { type, cells, octaves, fractal, warp, squared, seed, size } = opts;
  const values = new Float32Array(size * size);
  let min = Infinity;
  let max = -Infinity;
  const base = (x, y, period, s) =>
    type === 'cellular' ? cellular(x, y, period, s, squared) : perlin(x, y, period, s);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let u = i / size;
      let v = j / size;
      if (warp > 0) {
        const wx = perlin(u * 5, v * 5, 5, seed + 101);
        const wy = perlin(u * 5, v * 5, 5, seed + 202);
        u += wx * warp;
        v += wy * warp;
      }
      let sum = 0;
      let amp = 1;
      let period = cells;
      for (let k = 0; k < octaves; k++) {
        let n = base(u * period, v * period, period, seed + k * 17);
        if (fractal === 'ridged') n = 1 - Math.abs(n);
        sum += n * amp;
        amp *= 0.5;
        period *= 2;
      }
      values[j * size + i] = sum;
      if (sum < min) min = sum;
      if (sum > max) max = sum;
    }
  }
  const data = new Uint8Array(size * size * 4);
  const range = max - min || 1;
  for (let k = 0; k < size * size; k++) {
    const b = Math.round(((values[k] - min) / range) * 255);
    data[k * 4] = data[k * 4 + 1] = data[k * 4 + 2] = b;
    data[k * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  cache.set(key, tex);
  return tex;
}

/** Free every cached noise texture (call when tearing the whole FX layer down). */
export function disposeNoiseCache() {
  for (const t of cache.values()) t.dispose();
  cache.clear();
}

// Presets matching the FastNoiseLite resources used by the original scenes.
export const NOISE = {
  /** Godot's default NoiseTexture2D (smooth simplex, 5 fbm octaves) — beam. */
  beam: () => noiseTexture({ type: 'simplex', cells: 5, octaves: 5 }),
  /** Cellular, 1 octave, domain-warped — fire particles and core. */
  fire: () => noiseTexture({ type: 'cellular', cells: 8, octaves: 1, warp: 0.06 }),
  /** Cellular, 3 octaves, low frequency — alternative, chunkier fire. */
  fireSoft: () => noiseTexture({ type: 'cellular', cells: 3, octaves: 3, warp: 0.06 }),
  /** Cellular, 2 octaves — fire overlay. */
  fireOverlay: () => noiseTexture({ type: 'cellular', cells: 5, octaves: 2 }),
  /** Cellular — impact sphere. */
  impactSphere: () => noiseTexture({ type: 'cellular', cells: 10, octaves: 1, seed: 2 }),
  /** Cellular (squared distance), 2 octaves — impact slashes. */
  impactSlash: () => noiseTexture({ type: 'cellular', cells: 4, octaves: 2, squared: true, seed: 12 }),
  /** Ridged simplex — every Elemental Magic effect. */
  elemental: () => noiseTexture({ type: 'simplex', cells: 5, octaves: 1, fractal: 'ridged', seed: 3 }),
};
