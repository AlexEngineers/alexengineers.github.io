import * as THREE from 'three';

/*
 * Surface detail drawn in code: fine grain, smudges, scratches, and cardboard.
 * Everything tiles, and a fixed seed keeps it the same on every visit.
 */

function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tiling cloud noise from about 0 to 1. Cells may be stretched to make brushed grain. */
function noise(size: number, cellsX: number, cellsY: number, octaves: number, seed: number) {
  const random = randomFrom(seed);
  const out = new Float32Array(size * size);
  let weight = 0.5;
  let totalWeight = 0;
  for (let octave = 0; octave < octaves; octave++) {
    const nx = Math.min(size, cellsX << octave);
    const ny = Math.min(size, cellsY << octave);
    const grid = Float32Array.from({ length: nx * ny }, random);
    for (let y = 0; y < size; y++) {
      const gy = (y / size) * ny;
      const y0 = Math.floor(gy);
      const fy = (gy - y0) ** 2 * (3 - 2 * (gy - y0));
      const rowA = (y0 % ny) * nx;
      const rowB = ((y0 + 1) % ny) * nx;
      for (let x = 0; x < size; x++) {
        const gx = (x / size) * nx;
        const x0 = Math.floor(gx);
        const fx = (gx - x0) ** 2 * (3 - 2 * (gx - x0));
        const xa = x0 % nx;
        const xb = (x0 + 1) % nx;
        const a = grid[rowA + xa] * (1 - fx) + grid[rowA + xb] * fx;
        const b = grid[rowB + xa] * (1 - fx) + grid[rowB + xb] * fx;
        out[y * size + x] += (a * (1 - fy) + b * fy) * weight;
      }
    }
    totalWeight += weight;
    weight *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= totalWeight;
  return out;
}

/** Repeats once every `tileMm`, matching the millimeter UVs in geometry.ts. */
function finish<T extends THREE.Texture>(texture: T, tileMm: number, color = false): T {
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1 / tileMm, 1 / tileMm);
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function normalMap(height: Float32Array, size: number, strength: number, tileMm: number) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = height[y * size + ((x + 1) % size)] - height[y * size + ((x + size - 1) % size)];
      const dy =
        height[((y + 1) % size) * size + x] - height[((y + size - 1) % size) * size + x];
      const nx = -dx * strength;
      const ny = -dy * strength;
      const length = Math.hypot(nx, ny, 1);
      const i = (y * size + x) * 4;
      data[i] = (nx / length) * 127.5 + 127.5;
      data[i + 1] = (ny / length) * 127.5 + 127.5;
      data[i + 2] = 127.5 / length + 127.5;
      data[i + 3] = 255;
    }
  }
  return finish(new THREE.DataTexture(data, size, size), tileMm);
}

function canvasOf(size: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  return { canvas, context };
}

/** Photo scan of a real surface. */
export async function scanned(url: string, tileMm: number, color = false) {
  return finish(await new THREE.TextureLoader().loadAsync(url), tileMm, color);
}

/** Fine bead-blasted grain. */
export function blastedNormals(tileMm: number, strength: number) {
  return normalMap(noise(512, 128, 128, 2, 11), 512, strength, tileMm);
}

/** Fine lines along V, like brushed or drawn metal. */
export function brushedNormals(tileMm: number, strength: number) {
  return normalMap(noise(512, 160, 4, 2, 23), 512, strength, tileMm);
}

/**
 * Roughness with handling marks. Values multiply the material's own roughness.
 * Smudges read as cloudy patches and scratches as thin shinier lines.
 */
export function wornRoughness(tileMm: number, seed: number, scratches: number) {
  const size = 1024;
  const { canvas, context } = canvasOf(size);
  const cloudy = noise(size, 5, 5, 6, seed);
  const pixels = context.createImageData(size, size);
  for (let i = 0; i < cloudy.length; i++) {
    const value = 205 + (cloudy[i] - 0.5) * 190;
    pixels.data.set([value, value, value, 255], i * 4);
  }
  context.putImageData(pixels, 0, 0);

  const random = randomFrom(seed + 1);
  for (let n = 0; n < scratches; n++) {
    const x = random() * size;
    const y = random() * size;
    const angle = random() * Math.PI * 2;
    const length = 12 + random() ** 3 * 220;
    const shade = random() < 0.7 ? 110 : 250;
    context.strokeStyle = `rgba(${shade},${shade},${shade},${0.12 + random() * 0.4})`;
    context.lineWidth = 0.6 + random() * 0.9;
    context.beginPath();
    context.moveTo(x, y);
    context.quadraticCurveTo(
      x + Math.cos(angle) * length * 0.5 + random() * 8,
      y + Math.sin(angle) * length * 0.5 + random() * 8,
      x + Math.cos(angle) * length,
      y + Math.sin(angle) * length,
    );
    context.stroke();
  }
  return finish(new THREE.CanvasTexture(canvas), tileMm);
}

/** Kraft paper: warm fibers, flecks, and the faint ridges of the corrugation below. */
function drawCardboard(size: number, tileMm: number, seed: number) {
  const { canvas, context } = canvasOf(size);
  const blotches = noise(size, 4, 4, 5, seed);
  const fibers = noise(size, 24, 200, 2, seed + 1);
  const pixels = context.createImageData(size, size);
  const ridge = (2 * Math.PI * Math.round(tileMm / 2.5)) / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const light =
        1 + (blotches[i] - 0.5) * 0.2 + (fibers[i] - 0.5) * 0.16 + Math.sin(x * ridge) * 0.013;
      pixels.data.set([186 * light, 145 * light, 99 * light, 255], i * 4);
    }
  }
  context.putImageData(pixels, 0, 0);

  const random = randomFrom(seed + 2);
  for (let n = 0; n < size * 5; n++) {
    const dark = random() < 0.55;
    const alpha = 0.05 + random() * 0.17;
    context.strokeStyle = dark ? `rgba(92,60,32,${alpha})` : `rgba(236,208,168,${alpha})`;
    context.lineWidth = 0.5 + random() * 0.8;
    const x = random() * size;
    const y = random() * size;
    const angle = (random() - 0.5) * 1.3;
    const length = 3 + random() * 16;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
    context.stroke();
  }
  return { canvas, context };
}

export function cardboardColor(tileMm: number, seed: number) {
  return finish(new THREE.CanvasTexture(drawCardboard(1024, tileMm, seed).canvas), tileMm, true);
}

export function cardboardNormals(tileMm: number) {
  const size = 512;
  const paper = noise(size, 40, 120, 3, 77);
  const ridge = (2 * Math.PI * Math.round(tileMm / 2.5)) / size;
  for (let i = 0; i < paper.length; i++) paper[i] += Math.sin((i % size) * ridge) * 0.22;
  return normalMap(paper, size, 0.55, tileMm);
}

/** The front of the box, printed with its weight. Covers one face, `faceMm` across. */
export function printedCardboard(faceMm: number) {
  const size = 1024;
  const { canvas, context } = drawCardboard(size, faceMm, 5);
  const mm = size / faceMm;
  const print = canvasOf(size);
  const ink = print.context;
  ink.fillStyle = ink.strokeStyle = '#2b211a';
  ink.font = `700 ${7.2 * mm}px Arial, Helvetica, sans-serif`;
  ink.fillText('0.7 kg', 5.5 * mm, 43 * mm);

  // "This way up" arrows
  for (const x of [34.5, 41]) {
    ink.beginPath();
    ink.moveTo((x + 2) * mm, 31.5 * mm);
    ink.lineTo((x + 4.6) * mm, 35.5 * mm);
    ink.lineTo((x + 2.9) * mm, 35.5 * mm);
    ink.lineTo((x + 2.9) * mm, 41 * mm);
    ink.lineTo((x + 1.1) * mm, 41 * mm);
    ink.lineTo((x + 1.1) * mm, 35.5 * mm);
    ink.lineTo((x - 0.6) * mm, 35.5 * mm);
    ink.fill();
  }
  ink.lineWidth = 0.8 * mm;
  ink.beginPath();
  ink.moveTo(34 * mm, 43 * mm);
  ink.lineTo(45.5 * mm, 43 * mm);
  ink.stroke();

  // Stamped ink never covers evenly.
  const wear = noise(size, 90, 90, 3, 91);
  const pixels = ink.getImageData(0, 0, size, size);
  for (let i = 0; i < wear.length; i++) {
    pixels.data[i * 4 + 3] *= Math.min(1, Math.max(0.35, 1.9 - wear[i] * 2));
  }
  ink.putImageData(pixels, 0, 0);
  context.globalAlpha = 0.86;
  context.drawImage(print.canvas, 0, 0);
  return finish(new THREE.CanvasTexture(canvas), faceMm, true);
}
