import { describe, expect, test } from 'vitest';
import { RoomLight, addLamp } from './roomLight';

const W = 64;
const H = 32;

/** An equirectangular image, bottom row first, filled with one gray level. */
function room(level: number): Float32Array {
  return new Float32Array(W * H * 4).fill(level);
}

function setPixel(image: Float32Array, x: number, y: number, rgb: [number, number, number]) {
  image.set(rgb, (y * W + x) * 4);
}

const samples = (light: RoomLight, count: number) =>
  Array.from({ length: count }, (_, i) => light.sample((i + 0.5) / count, (i * 0.618) % 1));

describe('light sampled from a room photo', () => {
  test('comes from the lamp when the rest of the room is dark', () => {
    const image = room(0);
    setPixel(image, 48, 26, [5, 5, 5]); // three quarters across is +Z, about 59 degrees up
    for (const { direction } of samples(new RoomLight(image, W, H), 20)) {
      expect(direction[1]).toBeGreaterThan(0.6);
      expect(direction[2]).toBeGreaterThan(0.2);
    }
  });

  test('never comes from below the table', () => {
    const image = room(1);
    setPixel(image, 12, 5, [500, 500, 500]);
    for (const { direction } of samples(new RoomLight(image, W, H), 200)) {
      expect(direction[1]).toBeGreaterThanOrEqual(0);
    }
  });

  test('averages to the brightness a table gets under an even white sky (pi)', () => {
    const all = samples(new RoomLight(room(1), W, H), 4000);
    const irradiance = all.reduce((sum, s) => sum + s.color[1] * s.direction[1], 0) / all.length;
    expect(irradiance).toBeCloseTo(Math.PI, 1);
  });

  test('keeps the color of the lamp', () => {
    const image = room(0);
    setPixel(image, 16, 20, [4, 2, 1]);
    const { color } = new RoomLight(image, W, H).sample(0.5, 0.5);
    expect(color[0] / color[2]).toBeCloseTo(4);
    expect(color[1] / color[2]).toBeCloseTo(2);
  });
});

describe('work lamp added to the room photo', () => {
  const lamp = { direction: [0.6, 0.8, 0] as const, radiusDeg: 12, strength: 0.5 };

  test('gives the table the requested share of light, from the lamp direction', () => {
    const image = room(1);
    addLamp(image, W, H, lamp);
    let [fromLamp, total] = [0, 0];
    for (const { direction, color } of samples(new RoomLight(image, W, H), 4000)) {
      const onTable = color[1] * direction[1];
      total += onTable;
      const cosine = direction[0] * 0.6 + direction[1] * 0.8;
      if (cosine > Math.cos((14 * Math.PI) / 180)) fromLamp += onTable;
    }
    // Lamp adds 0.5 to the room's 1. A little room light shares its direction.
    expect(fromLamp / total).toBeGreaterThan(0.32);
    expect(fromLamp / total).toBeLessThan(0.38);
  });

  test('leaves the rest of the room as it was', () => {
    const image = room(1);
    addLamp(image, W, H, lamp);
    expect(image[0]).toBe(1);
    expect(image.filter((value) => value !== 1).length).toBeLessThan(image.length * 0.05);
  });
});
