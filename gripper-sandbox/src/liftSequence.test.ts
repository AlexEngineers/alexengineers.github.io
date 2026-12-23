import { describe, expect, test } from 'vitest';
import { LIFT_DURATION_S, LIFT_HEIGHT_MM, liftPose } from './liftSequence';
import { MAX_ANGLE_RAD, contactAngleRad } from './physics';

describe('grab and lift sequence', () => {
  test('starts fully open with everything on the table', () => {
    expect(liftPose(0, 50)).toEqual({
      angleRad: MAX_ANGLE_RAD,
      gripperLiftMm: 0,
      boxLiftMm: 0,
      done: false,
    });
  });

  test('never lifts the gripper before the pads touch the box', () => {
    for (let t = 0; t <= LIFT_DURATION_S; t += 0.02) {
      const pose = liftPose(t, 50);
      if (pose.angleRad > contactAngleRad(50) + 1e-9) expect(pose.gripperLiftMm).toBe(0);
    }
  });

  test('never closes the pads into the box', () => {
    for (let t = 0; t <= LIFT_DURATION_S; t += 0.02) {
      expect(liftPose(t, 100).angleRad).toBeGreaterThanOrEqual(contactAngleRad(100));
    }
  });

  test('raises a held box together with the gripper', () => {
    for (let t = 0; t <= LIFT_DURATION_S; t += 0.02) {
      const pose = liftPose(t, 50);
      expect(pose.boxLiftMm).toBe(pose.gripperLiftMm);
    }
    expect(liftPose(LIFT_DURATION_S, 50).boxLiftMm).toBeCloseTo(LIFT_HEIGHT_MM);
  });

  test('leaves a slipping box on the table while the gripper rises', () => {
    for (let t = 0; t <= LIFT_DURATION_S; t += 0.02) {
      expect(liftPose(t, 100).boxLiftMm).toBe(0);
    }
    expect(liftPose(LIFT_DURATION_S, 100).gripperLiftMm).toBeCloseTo(LIFT_HEIGHT_MM);
  });

  test('stays at its final pose after the sequence ends', () => {
    expect(liftPose(LIFT_DURATION_S + 60, 50)).toEqual(liftPose(LIFT_DURATION_S, 50));
    expect(liftPose(LIFT_DURATION_S, 50).done).toBe(true);
  });
});
