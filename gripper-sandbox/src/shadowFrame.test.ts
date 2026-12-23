import { describe, expect, test } from 'vitest';
import { shadowFrame } from './shadowFrame';

const RADIUS = 145;
const TOP = 900;

/** Direction toward a light, from its height above the horizon and compass angle. */
function toward(elevationDeg: number, azimuthDeg: number): [number, number, number] {
  const [e, a] = [elevationDeg, azimuthDeg].map((deg) => (deg * Math.PI) / 180);
  return [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)];
}

/** Where a point lands in the light's own view: sideways, up, and distance along the beam. */
function inLightView(point: number[], [x, y, z]: number[]) {
  const flat = Math.hypot(x, z);
  const right = [z / flat, 0, -x / flat];
  const up = [(-x * y) / flat, flat, (-z * y) / flat];
  const dot = (v: number[]) => v[0] * point[0] + v[1] * point[1] + v[2] * point[2];
  return { side: dot(right), up: dot(up), towardLight: dot([x, y, z]) };
}

describe('area covered by a shadow', () => {
  test.each([[3, 0], [20, 250], [45, 100], [88, 10]])(
    'takes in the whole gripper and arm for a light %d degrees up',
    (elevation, azimuth) => {
      const direction = toward(elevation, azimuth);
      const frame = shadowFrame(direction, RADIUS, TOP);
      for (let turn = 0; turn < 360; turn += 10) {
        for (const y of [0, TOP]) {
          const angle = (turn * Math.PI) / 180;
          const point = [RADIUS * Math.cos(angle), y, RADIUS * Math.sin(angle)];
          const seen = inLightView(point, direction);
          expect(Math.abs(seen.side)).toBeLessThanOrEqual(frame.right);
          expect(seen.up).toBeLessThanOrEqual(frame.top);
          expect(seen.up).toBeGreaterThanOrEqual(frame.bottom);
          expect(frame.distance - seen.towardLight).toBeGreaterThan(frame.near);
          expect(frame.distance - seen.towardLight).toBeLessThan(frame.far);
        }
      }
    },
  );

  test('stays tight around the parts so shadow edges keep their detail', () => {
    const frame = shadowFrame(toward(20, 0), RADIUS, TOP);
    expect(frame.right - frame.left).toBeLessThan(2.1 * RADIUS);
    expect(frame.top - frame.bottom).toBeLessThan(TOP + 0.8 * RADIUS);
  });
});
