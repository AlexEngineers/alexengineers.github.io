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

## The plot

Two charts share the link length axis: max opening rises while force per finger
falls. The dashed vertical line marks the slip point, 74.3 mm, where the grip
force just equals the 6.87 N each finger needs. Hover to read any length.

## The picture

The room is a real 360 degree photo, which also lights the scene. A round work
lamp, not in the original photo, is added above and behind the gripper because
the room's own light comes evenly from many sides and leaves only faint shadows.

Each picture averages many renders with different light directions and lens
positions, giving soft shadows and depth of field. Every render uses four light
directions, each with its own shadow. It uses a few renders per frame while
things move, then sharpens over a moment when they stop.

Surfaces reflect the other parts and the table as well as the room. For speed,
reflections see each part as a plain box, or a cylinder for the robot wrist, in
a single color. Screws, slots, and the print on the box do not show in them, and
reflections do not contain further reflections.

The robot wrist, table, lamp, and screws are set dressing and are not part of
the model.

Photo assets in `src/assets` are from [Poly Haven](https://polyhaven.com) (CC0):
the "workshop" room and the "concrete_floor_worn_001" surface, used for the table.
All other surface detail is drawn in code.

## Files

- `src/physics.ts`: the math
- `src/liftSequence.ts`: where the parts are at each moment of a lift
- `src/plot.ts`: the opening and force charts
- `src/scene.ts`: builds and poses the 3D view
- `src/geometry.ts`, `src/materials.ts`, `src/textures.ts`: part shapes and surfaces
- `src/photoRenderer.ts`, `src/roomLight.ts`: averaged rendering and light from the photo
- `src/shadowFrame.ts`, `src/reflections.ts`: shadow coverage and reflections between parts
- `src/main.ts`: slider, buttons, and readout
