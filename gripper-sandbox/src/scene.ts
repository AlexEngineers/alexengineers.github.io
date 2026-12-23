import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import workshopUrl from './assets/workshop.exr?url';
import { block, breadboard, groovedPad, linkBar, screwHead, turned } from './geometry';
import type { Pose } from './liftSequence';
import { type Materials, createMaterials } from './materials';
import { PhotoRenderer } from './photoRenderer';
import { BOX, contactAngleRad, openingMm } from './physics';
import { RoomLight } from './roomLight';

/*
 * One scene unit is 1 mm. X is the opening direction and Y is up.
 *
 * Each finger hangs from the palm on two equal, parallel links. That makes a
 * parallelogram, so the finger moves in an arc but never tilts.
 */
const PIVOT_OFFSETS = [12, 30]; // both link pivots, measured outward from the pad face
const PAD_DROP = 35; // from the finger's link pivots down to the pad center
const PAD_CENTER_Y = BOX.widthMm / 2; // height at which the pads meet the box
const DEPTH = 24; // front-to-back size of the palm and fingers
const LINK_THICKNESS = 4;
const LINK_Z = DEPTH / 2 + 0.6 + LINK_THICKNESS / 2; // links run in front of and behind the palm
const ROOM_TURN = 0; // fraction of a full turn applied to the room photo
const EXPOSURE = 1.05;

function add(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material | THREE.Material[],
  x = 0,
  y = 0,
  z = 0,
) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

/** Hex-socket screw whose head faces the group's +Z. */
function screw(parent: THREE.Object3D, materials: Materials, radius: number, height: number) {
  const group = new THREE.Group();
  add(group, screwHead(radius, height), materials.blackSteel);
  const floor = add(
    group,
    new THREE.CircleGeometry(radius * 0.6, 6),
    materials.recess,
    0,
    0,
    height * 0.35,
  );
  floor.castShadow = false;
  parent.add(group);
  return group;
}

class Finger {
  private readonly links: THREE.Group[];
  private readonly farEnds: THREE.Group[];
  private readonly bars: THREE.Mesh[] = [];
  private readonly body = new THREE.Group();

  /** side is -1 for the left finger and 1 for the right. */
  constructor(
    private readonly side: -1 | 1,
    parent: THREE.Object3D,
    materials: Materials,
  ) {
    this.farEnds = PIVOT_OFFSETS.map(() => new THREE.Group());
    this.links = PIVOT_OFFSETS.map((offset, i) => {
      const link = new THREE.Group();
      link.position.x = side * (openingMm(0, 0) / 2 + offset);
      for (const z of [-LINK_Z, LINK_Z]) {
        this.bars.push(add(link, new THREE.BufferGeometry(), materials.link, 0, 0, z));
      }
      link.add(this.farEnds[i]);
      for (const end of [link, this.farEnds[i]]) this.addPin(end, materials);
      parent.add(link);
      return link;
    });

    // Everything below is measured from the pad face, level with the link pivots.
    // It is modeled for the right finger, then turned half way round for the left.
    const { body } = this;
    const plate = PAD_DROP + 16;
    add(body, block(33, 12, DEPTH, 0.6), materials.finger, 20.5);
    add(body, block(8, plate, DEPTH, 0.6), materials.finger, 8, -plate / 2);
    add(body, groovedPad(30, DEPTH - 2, 4), materials.rubber, 0, -PAD_DROP);
    for (const y of [-PAD_DROP - 8, -PAD_DROP + 8]) {
      const head = screw(body, materials, 3, 2.6);
      head.position.set(12, y, 0);
      head.rotation.y = Math.PI / 2;
    }
    if (side < 0) body.rotation.y = Math.PI;
    parent.add(body);
  }

  setLength(linkMm: number, bar: THREE.BufferGeometry) {
    for (const mesh of this.bars) mesh.geometry = bar;
    for (const end of this.farEnds) end.position.y = -linkMm;
  }

  pose(linkMm: number, angleRad: number) {
    for (const link of this.links) link.rotation.z = this.side * angleRad;
    this.body.position.set(
      (this.side * openingMm(linkMm, angleRad)) / 2,
      -linkMm * Math.cos(angleRad),
      0,
    );
  }

  private addPin(parent: THREE.Object3D, materials: Materials) {
    const outer = LINK_Z + LINK_THICKNESS / 2;
    const washer = new THREE.CylinderGeometry(3.9, 3.9, 0.7, 40).rotateX(Math.PI / 2);
    for (const facing of [1, -1]) {
      add(parent, washer, materials.steel, 0, 0, facing * (outer + 0.35));
      const head = screw(parent, materials, 2.9, 2.3);
      head.position.z = facing * (outer + 0.7);
      if (facing < 0) head.rotation.y = Math.PI;
    }
  }
}

function buildPalm(parent: THREE.Object3D, materials: Materials) {
  const width = 2 * (openingMm(0, 0) / 2 + PIVOT_OFFSETS[1] + 8);
  add(parent, block(width, 14, DEPTH, 1), materials.palm);
  add(parent, block(62, 34, 44, 2), materials.palm, 0, 24);
  for (const x of [-25, 25]) {
    for (const y of [13, 35]) screw(parent, materials, 2.6, 2.2).position.set(x, y, 22);
  }

  // Mounting flange, then the robot wrist, which carries on out of the picture.
  const flange: [number, number][] = [
    [0, 41], [30.5, 41], [31.5, 42], [31.5, 49], [30.5, 50], [0, 50],
  ];
  add(parent, turned(flange), materials.finger);
  const wrist: [number, number][] = [
    [0, 50], [33, 50], [35.5, 52.5], [35.5, 66], [34.6, 66.6], [34.6, 68], [35.5, 68.6],
    [36.5, 118], [35.4, 118.8], [35.4, 120.4], [36.5, 121.2], [36.5, 600],
  ];
  add(parent, turned(wrist), materials.paint);
}

function buildBox(materials: Materials): THREE.Group {
  const size = BOX.widthMm;
  const flap = 1.4;
  const box = new THREE.Group();
  const body = block(size, size - flap, size, 0.9);
  add(box, body, materials.cardboard, 0, -flap / 2);

  // Printed sheet just proud of the front face.
  const print = new THREE.PlaneGeometry(size - 2, size - flap - 2);
  const { uv } = print.attributes;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, 1 + uv.getX(i) * (size - 2), 1 + uv.getY(i) * (size - flap - 2));
  }
  add(box, print, materials.printed, 0, -flap / 2, size / 2 + 0.02).castShadow = false;

  // Two top flaps meeting at a seam, held by a strip of tape.
  const half = size / 2 - 0.35;
  for (const z of [-1, 1]) {
    add(box, block(size - 0.6, flap, half, 0.5), materials.cardboard, 0, size / 2 - flap / 2, z * (0.35 + half / 2) - z * 0.15);
  }
  const tapeWidth = 15;
  add(box, block(size + 0.1, 0.12, tapeWidth, 0.05), materials.tape, 0, size / 2 + 0.05);
  for (const x of [-1, 1]) {
    add(box, block(0.12, 11, tapeWidth, 0.05), materials.tape, (x * (size + 0.1)) / 2, size / 2 - 5.5);
  }
  return box;
}

function buildTable(scene: THREE.Scene, materials: Materials) {
  const pitch = 25;
  const [columns, rows] = [36, 24];
  const [width, depth] = [columns * pitch, rows * pitch];
  add(scene, breadboard(columns, rows, pitch), materials.table).castShadow = false;
  add(scene, block(width - 2, 2, depth - 2, 0.5), materials.recess, 0, -10).castShadow = false;
  for (const side of [-1, 1]) {
    add(scene, block(width + 12, 40, 6, 1), materials.table, 0, -20, side * (depth / 2 + 3));
    add(scene, block(6, 40, depth, 1), materials.table, side * (width / 2 + 3), -20, 0);
  }
}

/** Turns the photo around the vertical axis by moving its columns. */
function turnRoom(pixels: Uint16Array, width: number, height: number, turn: number) {
  const shift = Math.round(turn * width) * 4;
  for (let y = 0; y < height; y++) {
    const row = pixels.subarray(y * width * 4, (y + 1) * width * 4);
    const copy = row.slice();
    row.set(copy.subarray(shift));
    row.set(copy.subarray(0, shift), row.length - shift);
  }
}

export class GripperScene {
  private readonly renderer = new THREE.WebGLRenderer({
    antialias: false, // PhotoRenderer smooths edges itself
    powerPreference: 'high-performance',
  });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(32, 1, 20, 6000);
  private readonly light = new THREE.DirectionalLight();
  private readonly controls: OrbitControls;
  private readonly gripper = new THREE.Group();
  private readonly fingers: Finger[];
  private readonly box: THREE.Group;
  private photo: PhotoRenderer | null = null;
  private linkMm = 0;
  private bar: THREE.BufferGeometry | null = null;
  private changed = true;
  private framed = false;

  private constructor(private readonly container: HTMLElement) {
    const { renderer, scene } = this;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = EXPOSURE;

    const materials = createMaterials();
    buildTable(scene, materials);
    this.box = buildBox(materials);
    scene.add(this.box);

    // Gripper origin: the palm's link pivots.
    buildPalm(this.gripper, materials);
    this.fingers = [
      new Finger(-1, this.gripper, materials),
      new Finger(1, this.gripper, materials),
    ];
    scene.add(this.gripper);

    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.target.set(0, 108, 0);
    this.controls.enablePan = false;
    this.controls.minDistance = 250;
    this.controls.maxDistance = 1100;
    this.controls.minPolarAngle = 0.75; // higher up, the robot wrist blocks the view
    this.controls.maxPolarAngle = Math.PI / 2 - 0.05; // stay above the table
    this.controls.addEventListener('change', () => (this.changed = true));
  }

  static async create(container: HTMLElement): Promise<GripperScene> {
    const view = new GripperScene(container);
    await view.lightRoom();
    container.append(view.renderer.domElement);
    view.resize();
    new ResizeObserver(() => view.resize()).observe(container);
    return view;
  }

  setPose(linkMm: number, pose: Pose) {
    if (linkMm !== this.linkMm) {
      this.linkMm = linkMm;
      const bar = linkBar(linkMm, LINK_THICKNESS);
      this.bar?.dispose();
      this.bar = bar;
      for (const finger of this.fingers) finger.setLength(linkMm, bar);
    }
    // The pads swing in an arc, so the palm height is set to bring them
    // level with the middle of the box at the moment of contact.
    const palmY = PAD_CENTER_Y + PAD_DROP + linkMm * Math.cos(contactAngleRad(linkMm));
    this.gripper.position.y = palmY + pose.gripperLiftMm;
    for (const finger of this.fingers) finger.pose(linkMm, pose.angleRad);
    this.box.position.y = BOX.widthMm / 2 + pose.boxLiftMm;
    this.changed = true;
  }

  render(nowMs: number) {
    this.photo?.frame(nowMs, this.changed, this.controls.getDistance());
    this.changed = false;
  }

  /** Lights the scene with a 360 degree photo of a real workshop. */
  private async lightRoom() {
    const photo = await new EXRLoader().loadAsync(workshopUrl);
    const { data, width, height } = photo.image as unknown as {
      data: Uint16Array;
      width: number;
      height: number;
    };
    turnRoom(data, width, height, ROOM_TURN);
    photo.mapping = THREE.EquirectangularReflectionMapping;
    photo.needsUpdate = true;
    this.scene.environment = photo;
    this.scene.background = photo;

    const { light, scene } = this;
    light.castShadow = true;
    light.target.position.set(0, 60, 0);
    light.shadow.mapSize.set(2048, 2048);
    light.shadow.normalBias = 0.35;
    const reach = 330;
    Object.assign(light.shadow.camera, {
      left: -reach, right: reach, top: reach, bottom: -reach, near: 100, far: 1700,
    });
    light.shadow.camera.updateProjectionMatrix();
    scene.add(light, light.target);
    // Light that bounces off the table onto surfaces facing down.
    scene.add(new THREE.HemisphereLight(0x000000, 0x8d8a86, 0.5));

    const linear = Float32Array.from(data, THREE.DataUtils.fromHalfFloat);
    this.photo = new PhotoRenderer(
      this.renderer,
      scene,
      this.camera,
      light,
      new RoomLight(linear, width, height),
    );
  }

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.container;
    if (!width || !height) return;
    this.renderer.setSize(width, height);
    const pixels = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.photo?.setSize(pixels.x, pixels.y);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    if (!this.framed) {
      // Back off on narrow screens so the widest opening still fits.
      const distance = 560 * Math.max(1, 1.15 / this.camera.aspect);
      this.camera.position
        .set(-0.3, 0.2, 1)
        .normalize()
        .multiplyScalar(distance)
        .add(this.controls.target);
      this.controls.update();
      this.framed = true;
    }
    this.changed = true;
  }
}
