export interface LightSample {
  /** Unit vector pointing from the scene toward the light. */
  direction: [number, number, number];
  /** Brightness to give a directional light so that many samples average to the real room. */
  color: [number, number, number];
}

const luminance = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** First index whose running total passes `target`, so entries with no weight are never picked. */
function search(totals: Float64Array, start: number, length: number, target: number): number {
  let low = 0;
  let high = length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (totals[start + mid] <= target) low = mid + 1;
    else high = mid;
  }
  return low;
}

/**
 * Picks light directions from a 360 degree room photo, bright areas more often.
 *
 * Averaging many renders, each lit from one of these directions, gives the soft
 * shadows the real room would cast. The photo is equirectangular linear RGBA,
 * bottom row first. Light from below the horizon is skipped: the table blocks it.
 */
export class RoomLight {
  private readonly rowTotals: Float64Array;
  private readonly columnTotals: Float64Array;
  private readonly horizon: number;

  constructor(
    private readonly image: Float32Array,
    private readonly width: number,
    private readonly height: number,
  ) {
    this.horizon = height / 2;
    this.rowTotals = new Float64Array(height - this.horizon);
    this.columnTotals = new Float64Array(width * (height - this.horizon));

    let total = 0;
    for (let row = 0; row < this.rowTotals.length; row++) {
      const solidAngle = this.pixelSolidAngle(row + this.horizon);
      let rowTotal = 0;
      for (let x = 0; x < width; x++) {
        const i = ((row + this.horizon) * width + x) * 4;
        rowTotal += luminance(image[i], image[i + 1], image[i + 2]) * solidAngle;
        this.columnTotals[row * width + x] = rowTotal;
      }
      total += rowTotal;
      this.rowTotals[row] = total;
    }
  }

  /** `u` and `v` are evenly spread numbers from 0 to 1. */
  sample(u: number, v: number): LightSample {
    const { width, height, image } = this;
    const power = this.rowTotals[this.rowTotals.length - 1];
    const row = search(this.rowTotals, 0, this.rowTotals.length, u * power);
    const rowPower = this.columnTotals[row * width + width - 1];
    const x = search(this.columnTotals, row * width, width, v * rowPower);
    const y = row + this.horizon;

    const azimuth = ((x + 0.5) / width - 0.5) * 2 * Math.PI;
    const elevation = ((y + 0.5) / height - 0.5) * Math.PI;
    const i = (y * width + x) * 4;
    const [r, g, b] = [image[i], image[i + 1], image[i + 2]];
    const scale = power / luminance(r, g, b);

    return {
      direction: [
        Math.cos(elevation) * Math.cos(azimuth),
        Math.sin(elevation),
        Math.cos(elevation) * Math.sin(azimuth),
      ],
      color: [r * scale, g * scale, b * scale],
    };
  }

  private pixelSolidAngle(y: number): number {
    const elevation = ((y + 0.5) / this.height - 0.5) * Math.PI;
    return ((2 * Math.PI) / this.width) * (Math.PI / this.height) * Math.cos(elevation);
  }
}

export interface Lamp {
  /** Unit vector pointing from the scene toward the lamp. */
  direction: readonly [number, number, number];
  radiusDeg: number;
  /** Light it adds to the table, compared with everything else in the room. */
  strength: number;
}

/** Paints a round lamp into the photo, so it lights, casts shadows, and shows in reflections. */
export function addLamp(image: Float32Array, width: number, height: number, lamp: Lamp) {
  const [lx, ly, lz] = lamp.direction;
  const edge = Math.cos((lamp.radiusDeg * Math.PI) / 180);
  const covered: number[] = [];
  let roomOnTable = 0;
  let lampOnTable = 0; // for a lamp of brightness 1

  for (let y = height / 2; y < height; y++) {
    const elevation = ((y + 0.5) / height - 0.5) * Math.PI;
    const [sin, cos] = [Math.sin(elevation), Math.cos(elevation)];
    // Solid angle of a pixel, times how directly it faces the table.
    const weight = ((2 * Math.PI) / width) * (Math.PI / height) * cos * sin;
    for (let x = 0; x < width; x++) {
      const azimuth = ((x + 0.5) / width - 0.5) * 2 * Math.PI;
      const i = (y * width + x) * 4;
      roomOnTable += luminance(image[i], image[i + 1], image[i + 2]) * weight;
      const cosine = cos * Math.cos(azimuth) * lx + sin * ly + cos * Math.sin(azimuth) * lz;
      if (cosine < edge) continue;
      covered.push(i);
      lampOnTable += weight;
    }
  }

  const brightness = (lamp.strength * roomOnTable) / lampOnTable;
  const warmth = [1.06, 0.99, 0.9];
  for (const i of covered) {
    for (let c = 0; c < 3; c++) image[i + c] += brightness * warmth[c];
  }
}
