import { describe, expect, test } from 'vitest';
import { contactAngleRad, evaluateGrip, openingMm, slipPointMm } from './physics';

const DEG = Math.PI / 180;

describe('opening', () => {
  test('is the 20 mm base gap when the links hang straight down', () => {
    expect(openingMm(50, 0)).toBeCloseTo(20);
  });

  test('grows by one link length when 50 mm links swing to 30 degrees', () => {
    expect(openingMm(50, 30 * DEG)).toBeCloseTo(70);
  });
});

describe('contact angle', () => {
  test('puts the fingers exactly 50 mm apart at every slider position', () => {
    for (let linkMm = 30; linkMm <= 100; linkMm++) {
      expect(openingMm(linkMm, contactAngleRad(linkMm))).toBeCloseTo(50);
    }
  });

  test('is within the 0 to 60 degree travel at every slider position', () => {
    for (let linkMm = 30; linkMm <= 100; linkMm++) {
      expect(contactAngleRad(linkMm)).toBeGreaterThan(0);
      expect(contactAngleRad(linkMm)).toBeLessThan(60 * DEG);
    }
  });
});

describe('grip on the 50 mm, 0.7 kg box', () => {
  test('needs 6.87 N from each finger', () => {
    expect(evaluateGrip(50).requiredForceN).toBeCloseTo(6.867, 3);
  });

  test('holds with 50 mm links at about 10.5 N', () => {
    const grip = evaluateGrip(50);
    expect(grip.forcePerFingerN).toBeCloseTo(10.48, 2);
    expect(grip.held).toBe(true);
  });

  test('slips with 100 mm links at about 5.1 N', () => {
    const grip = evaluateGrip(100);
    expect(grip.forcePerFingerN).toBeCloseTo(5.06, 2);
    expect(grip.held).toBe(false);
  });

  test('holds at the shortest link, 30 mm, at about 19.2 N', () => {
    const grip = evaluateGrip(30);
    expect(grip.forcePerFingerN).toBeCloseTo(19.25, 2);
    expect(grip.held).toBe(true);
  });

  test('changes from held to slips between 74 and 75 mm', () => {
    expect(evaluateGrip(74).held).toBe(true);
    expect(evaluateGrip(75).held).toBe(false);
  });

  test('reports the contact angle in degrees', () => {
    expect(evaluateGrip(30).contactAngleDeg).toBeCloseTo(30);
    expect(evaluateGrip(50).contactAngleDeg).toBeCloseTo(17.46, 2);
  });
});

describe('slip point', () => {
  test('is the 74.3 mm link length where force just equals what the box needs', () => {
    expect(slipPointMm()).toBeCloseTo(74.34, 2);
    const grip = evaluateGrip(slipPointMm());
    expect(grip.forcePerFingerN).toBeCloseTo(grip.requiredForceN, 9);
  });
});

describe('the tradeoff', () => {
  test('maximum opening is 106.6 mm at L = 50 and 193.2 mm at L = 100', () => {
    expect(evaluateGrip(50).maxOpeningMm).toBeCloseTo(106.6, 1);
    expect(evaluateGrip(100).maxOpeningMm).toBeCloseTo(193.2, 1);
  });

  test('every extra millimeter of link opens wider and squeezes less', () => {
    for (let linkMm = 31; linkMm <= 100; linkMm++) {
      const shorter = evaluateGrip(linkMm - 1);
      const longer = evaluateGrip(linkMm);
      expect(longer.maxOpeningMm).toBeGreaterThan(shorter.maxOpeningMm);
      expect(longer.forcePerFingerN).toBeLessThan(shorter.forcePerFingerN);
    }
  });
});
