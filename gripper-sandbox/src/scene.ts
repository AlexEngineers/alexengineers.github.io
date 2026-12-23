import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Pose } from './liftSequence';
import { BOX, contactAngleRad, openingMm } from './physics';

/*
 * One scene unit is 1 mm. X is the opening direction and Y is up.
 *
 * Each finger hangs from the palm on two equal, parallel links. That makes a
 * parallelogram, so the finger moves in an arc but never tilts.
 */
const PIVOT_OFFSETS = [12, 30]; // both link pivots, measured outward from the pad face
const PAD_DROP = 35; // from the finger's link pivots down to the pad center
const PAD_CENTER_Y = BOX.widthMm / 2; // height at which the pads meet the box
const LINK_Z = 14; // links sit in front of and behind the palm

const material = (color: number, roughness = 0.55, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

const MATERIALS = {
  palm: material(0x3b4a54, 0.5, 0.2),
  finger: material(0x8e9ca5, 0.45, 0.25),
  link: material(0x1d5fa8, 0.4, 0.2),
  pin: material(0xe4eaed, 0.35, 0.3),
  pad: material(0x22292e, 0.95),
  box: material(0xc4935a, 0.9),
};

function mesh(geometry: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D) {
  const result = new THREE.Mesh(geometry, mat);
  result.castShadow = true;
  result.receiveShadow = true;
  parent.add(result);
  return result;
}

function block(w: number, h: number, d: number, mat: THREE.Material, parent: THREE.Object3D) {
  return mesh(new THREE.BoxGeometry(w, h, d), mat, parent);
}

/** Cylinder along Z, used for pins and the rounded link ends. */
function disc(radius: number, depth: number, mat: THREE.Material, parent: THREE.Object3D) {
  const geometry = new THREE.CylinderGeometry(radius, radius, depth, 28).rotateX(Math.PI / 2);
  return mesh(geometry, mat, parent);
}

/** A bar hanging from its own origin. The far end moves when the length changes. */
class Link {
  readonly group = new THREE.Group();
  private readonly bars: THREE.Mesh[] = [];
  private readonly farEnd = new THREE.Group();

  constructor() {
    for (const z of [-LINK_Z, LINK_Z]) {
      const bar = block(7, 1, 4, MATERIALS.link, this.group);
      bar.position.z = z;
      this.bars.push(bar);
      disc(4.5, 4, MATERIALS.link, this.group).position.z = z;
      disc(4.5, 4, MATERIALS.link, this.farEnd).position.z = z;
    }
    disc(2, 2 * LINK_Z + 7, MATERIALS.pin, this.group);
    disc(2, 2 * LINK_Z + 7, MATERIALS.pin, this.farEnd);
    this.group.add(this.farEnd);
  }

  setLength(mm: number) {
    for (const bar of this.bars) {
      bar.scale.y = mm;
      bar.position.y = -mm / 2;
    }
    this.farEnd.position.y = -mm;
  }
}

/** side is -1 for the left finger and 1 for the right. */
class Finger {
  private readonly links = PIVOT_OFFSETS.map(() => new Link());
  private readonly body = new THREE.Group();

  constructor(private readonly side: -1 | 1, private readonly parent: THREE.Object3D) {
    this.links.forEach((link, i) => {
      link.group.position.x = side * (openingMm(0, 0) / 2 + PIVOT_OFFSETS[i]);
      parent.add(link.group);
    });

    // Body origin: on the pad face, level with the link pivots.
    block(33, 12, 22, MATERIALS.finger, this.body).position.x = side * 20.5;
    block(8, PAD_DROP + 15, 22, MATERIALS.finger, this.body).position.set(
      side * 8,
      -(PAD_DROP + 15) / 2,
      0,
    );
    block(4, 30, 22, MATERIALS.pad, this.body).position.set(side * 2, -PAD_DROP, 0);
    this.parent.add(this.body);
  }

  pose(linkMm: number, angleRad: number) {
    for (const link of this.links) {
      link.setLength(linkMm);
      link.group.rotation.z = this.side * angleRad;
    }
    this.body.position.set(
      (this.side * openingMm(linkMm, angleRad)) / 2,
      -linkMm * Math.cos(angleRad),
      0,
    );
  }
}

export class GripperScene {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(32, 1, 10, 4000);
  private readonly controls: OrbitControls;
  private readonly gripper = new THREE.Group();
  private readonly fingers: Finger[];
  private readonly box: THREE.Mesh;

  constructor(private readonly container: HTMLElement) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    container.append(this.renderer.domElement);

    this.scene.background = new THREE.Color(0xcfdbe0);
    this.addLights();
    this.addTable();

    this.box = block(BOX.widthMm, BOX.widthMm, BOX.widthMm, MATERIALS.box, this.scene);

    // Gripper origin: the palm's link pivots.
    const palmWidth = 2 * (openingMm(0, 0) / 2 + PIVOT_OFFSETS[1] + 8);
    block(palmWidth, 14, 22, MATERIALS.palm, this.gripper);
    mesh(new THREE.CylinderGeometry(11, 11, 34, 36), MATERIALS.palm, this.gripper).position.y = 24;
    mesh(new THREE.CylinderGeometry(20, 20, 6, 36), MATERIALS.finger, this.gripper).position.y = 44;
    this.fingers = [new Finger(-1, this.gripper), new Finger(1, this.gripper)];
    this.scene.add(this.gripper);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 130, 0);
    this.controls.enablePan = false;
    this.controls.minDistance = 250;
    this.controls.maxDistance = 1600;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.03; // stay above the table

    this.resize();
    new ResizeObserver(() => this.resize()).observe(container);
  }

  setPose(linkMm: number, pose: Pose) {
    // The pads swing in an arc, so the palm height is set to bring them
    // level with the middle of the box at the moment of contact.
    const palmY = PAD_CENTER_Y + PAD_DROP + linkMm * Math.cos(contactAngleRad(linkMm));
    this.gripper.position.y = palmY + pose.gripperLiftMm;
    for (const finger of this.fingers) finger.pose(linkMm, pose.angleRad);
    this.box.position.y = BOX.widthMm / 2 + pose.boxLiftMm;
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  private addLights() {
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x9fb0b8, 1.9));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(170, 420, 260);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.normalBias = 0.6;
    const { camera } = key.shadow;
    camera.left = camera.bottom = -260;
    camera.right = camera.top = 260;
    camera.near = 50;
    camera.far = 1000;
    this.scene.add(key);
  }

  private addTable() {
    const top = mesh(new THREE.BoxGeometry(500, 12, 300), material(0xd3dde1, 0.9), this.scene);
    top.position.y = -6;
    const points: number[] = [];
    for (let x = -250; x <= 250; x += 50) points.push(x, 0.15, -150, x, 0.15, 150);
    for (let z = -150; z <= 150; z += 50) points.push(-250, 0.15, z, 250, 0.15, z);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    this.scene.add(
      new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0x9fb2bc })),
    );
  }

  private framed = false;

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.container;
    if (!width || !height) return;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    if (!this.framed) {
      // Back off on narrow screens so the widest opening still fits.
      const distance = 700 * Math.max(1, 1.15 / this.camera.aspect);
      this.camera.position
        .set(0.42, 0.3, 1)
        .normalize()
        .multiplyScalar(distance)
        .add(this.controls.target);
      this.controls.update();
      this.framed = true;
    }
    this.render();
  }
}
