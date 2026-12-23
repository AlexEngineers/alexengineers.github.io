/**
 * Quasi-static math for a two-finger parallel linkage gripper.
 *
 * The links swing outward from straight down by an angle theta (0 to 60 degrees).
 * Link weight and acceleration are ignored.
 */

export const LINK_MM = { min: 30, max: 100, initial: 50 } as const;
export const MAX_ANGLE_RAD = Math.PI / 3;
export const BOX = { widthMm: 50, massKg: 0.7 } as const;

const BASE_GAP_MM = 20;
const TORQUE_PER_FINGER_NM = 0.5;
const FRICTION = 0.5;
const FINGERS = 2;
const GRAVITY = 9.81;

export interface Grip {
  maxOpeningMm: number;
  contactAngleDeg: number;
  forcePerFingerN: number;
  /** Smallest force each finger needs for friction to carry the box. */
  requiredForceN: number;
  held: boolean;
}

/** Distance between the two pads. */
export function openingMm(linkMm: number, angleRad: number): number {
  return BASE_GAP_MM + 2 * linkMm * Math.sin(angleRad);
}

/** Link angle at which both pads touch the box. */
export function contactAngleRad(linkMm: number): number {
  return Math.asin((BOX.widthMm - BASE_GAP_MM) / (2 * linkMm));
}

const requiredForcePerFingerN = (BOX.massKg * GRAVITY) / (FINGERS * FRICTION);

export function evaluateGrip(linkMm: number): Grip {
  const angleRad = contactAngleRad(linkMm);
  const linkM = linkMm / 1000;
  const forcePerFingerN = TORQUE_PER_FINGER_NM / (linkM * Math.cos(angleRad));

  return {
    maxOpeningMm: openingMm(linkMm, MAX_ANGLE_RAD),
    contactAngleDeg: (angleRad * 180) / Math.PI,
    forcePerFingerN,
    requiredForceN: requiredForcePerFingerN,
    held: forcePerFingerN >= requiredForcePerFingerN,
  };
}

/** Link length at which the grip force just equals what the box needs. Longer links slip. */
export function slipPointMm(): number {
  // At contact, L * cos(theta) is the lever arm and L * sin(theta) is half the
  // extra opening, so the two are the legs of a right triangle with hypotenuse L.
  const leverMm = (TORQUE_PER_FINGER_NM / requiredForcePerFingerN) * 1000;
  return Math.hypot(leverMm, (BOX.widthMm - BASE_GAP_MM) / 2);
}
