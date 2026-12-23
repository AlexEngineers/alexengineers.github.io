# Gripper Sandbox

A small browser app that shows the tradeoff in a parallel linkage gripper:
longer links open wider but squeeze with less force.

```sh
npm install
npm run dev     # open the printed address
npm test
```

## Model

Quasi-static, two fingers, link angle theta from 0 to 60 degrees.

- Opening: `w = 20 mm + 2 * L * sin(theta)`
- Force per finger: `F = 0.5 N*m / (L * cos(theta))`, with L in meters
- Held when `2 * 0.5 * F >= 0.7 * 9.81`

Link weight and acceleration are ignored.

## Assumptions

- The first 0.5 in the hold rule is the friction coefficient, and 2 is the number of fingers.
- Required force is shown per finger (6.87 N) so it compares directly with force per finger.
- The box is a 50 mm cube. Only its width was specified.
- The palm height adjusts with L so the pads meet the box at its center.
- When the box slips, the fingers stay 50 mm apart and slide up off it.
- Animation timing is for show and does not affect the result.

## Files

- `src/physics.ts`: the math
- `src/liftSequence.ts`: where the parts are at each moment of a lift
- `src/scene.ts`: the 3D view
- `src/main.ts`: slider, buttons, and readout
