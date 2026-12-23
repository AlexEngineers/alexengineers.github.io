import { MAX_ANGLE_RAD, contactAngleRad, evaluateGrip } from './physics';

/** Timing is for show only. The hold-or-slip result comes from physics.ts. */
const CLOSE_S = 1.2;
const SQUEEZE_S = 0.3;
const RISE_S = 1.6;

export const LIFT_DURATION_S = CLOSE_S + SQUEEZE_S + RISE_S;
/** High enough for slipping pads to clear the top of the box. */
export const LIFT_HEIGHT_MM = 80;

export interface Pose {
  angleRad: number;
  gripperLiftMm: number;
  boxLiftMm: number;
  done: boolean;
}

/** Smooth 0-to-1 progress of a phase, held at its ends outside the phase. */
function progress(timeS: number, startS: number, lengthS: number): number {
  const x = Math.min(1, Math.max(0, (timeS - startS) / lengthS));
  return x * x * (3 - 2 * x);
}

/** Where everything is, `timeS` seconds after "Grab and lift" is pressed. */
export function liftPose(timeS: number, linkMm: number): Pose {
  const contact = contactAngleRad(linkMm);
  const open = 1 - progress(timeS, 0, CLOSE_S);
  const gripperLiftMm = LIFT_HEIGHT_MM * progress(timeS, CLOSE_S + SQUEEZE_S, RISE_S);

  return {
    angleRad: contact + (MAX_ANGLE_RAD - contact) * open,
    gripperLiftMm,
    boxLiftMm: evaluateGrip(linkMm).held ? gripperLiftMm : 0,
    done: timeS >= LIFT_DURATION_S,
  };
}
