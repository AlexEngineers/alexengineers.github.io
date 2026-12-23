export interface ShadowFrame {
  left: number;
  right: number;
  top: number;
  bottom: number;
  near: number;
  far: number;
  /** How far from the origin to place the light. */
  distance: number;
}

/** Table surface the shadows can fall on reaches about this far from the center. */
const TABLE_REACH = 560;

/**
 * Smallest area a light must see to catch every part that casts a shadow.
 * The parts are bounded by an upright cylinder standing on the table.
 * `direction` points toward the light, which aims at the origin with Y up.
 */
export function shadowFrame(
  direction: readonly [number, number, number],
  radius: number,
  top: number,
): ShadowFrame {
  const sin = direction[1]; // of the light's height above the horizon
  const cos = Math.sqrt(Math.max(0, 1 - sin * sin));
  const margin = 2;
  const nearest = top * sin + radius * cos;
  const distance = nearest + 50;
  return {
    left: -radius - margin,
    right: radius + margin,
    top: top * cos + radius * sin + margin,
    bottom: -radius * sin - margin,
    near: 10,
    far: distance + TABLE_REACH,
    distance,
  };
}
