import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import type { Reflections } from './reflections';
import type { RoomLight } from './roomLight';
import { shadowFrame } from './shadowFrame';

/** Renders averaged into the finished still picture. */
const STILL_SAMPLES = 192;
/** Fewest renders averaged per moving frame, even on slow graphics cards. */
const MIN_SAMPLES = 3;
/** Light directions in each render. Every one casts its own shadow. */
const LIGHTS = 4;
/** Upright cylinder that holds every moving part, with the arm. */
const PARTS_RADIUS_MM = 145;
const PARTS_TOP_MM = 900;
/** Lens opening radius. Larger blurs the background more. */
const LENS_RADIUS_MM = 5;

/** Evenly spread, repeatable number from 0 to 1 (Halton sequence). */
function spread(index: number, base: number): number {
  let result = 0;
  let fraction = 1 / base;
  for (let i = index; i > 0; i = Math.floor(i / base)) {
    result += (i % base) * fraction;
    fraction /= base;
  }
  return result;
}

const FULL_SCREEN = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4( position.xy, 1.0, 1.0 );
  }`;

/**
 * Works like a camera exposure: each picture is the average of many renders,
 * each with a different light direction, lens position, and sub-pixel shift.
 * That gives soft shadows, depth of field, and smooth edges. While things move
 * it averages a few renders per frame. Once still, it refines and then stops.
 */
export class PhotoRenderer {
  private readonly sample = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  private readonly average = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
  });
  private readonly blend: THREE.ShaderMaterial;
  private readonly develop: THREE.ShaderMaterial;
  private readonly lights: THREE.DirectionalLight[];
  private readonly quad = new FullScreenQuad();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();

  /** Renders averaged into the current picture so far. */
  private samples = 0;
  private samplesPerFrame = 6;
  private maxSamplesPerFrame = 12;
  private lastFrameMs = 0;
  private wasMoving = false;
  private renders = 0;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly room: RoomLight,
    private readonly reflections: Reflections,
  ) {
    this.lights = Array.from({ length: LIGHTS }, () => {
      const light = new THREE.DirectionalLight();
      light.castShadow = true;
      light.shadow.mapSize.set(1024, 1024);
      light.shadow.normalBias = 0.5;
      light.shadow.bias = -0.0004;
      scene.add(light, light.target);
      return light;
    });
    this.blend = new THREE.ShaderMaterial({
      uniforms: { picture: { value: this.sample.texture }, weight: { value: 1 } },
      vertexShader: FULL_SCREEN,
      // The clamp keeps a few very bright glints from leaving speckles.
      fragmentShader: /* glsl */ `
        uniform sampler2D picture;
        uniform float weight;
        varying vec2 vUv;
        void main() {
          gl_FragColor = vec4( clamp( texture2D( picture, vUv ).rgb, 0.0, 24.0 ), weight );
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.develop = new THREE.ShaderMaterial({
      uniforms: { picture: { value: this.average.texture }, seed: { value: 0 } },
      vertexShader: FULL_SCREEN,
      fragmentShader: /* glsl */ `
        uniform sampler2D picture;
        uniform float seed;
        varying vec2 vUv;
        float grain( vec2 p ) {
          return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) + seed ) * 43758.5453 );
        }
        void main() {
          vec2 off = vUv - 0.5;
          float vignette = 1.0 - 0.42 * dot( off, off );
          vec3 whiteBalance = vec3( 1.05, 0.965, 1.0 ); // the workshop light is slightly green
          gl_FragColor = vec4( texture2D( picture, vUv ).rgb * whiteBalance * vignette, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor.rgb += ( grain( gl_FragCoord.xy ) - 0.5 ) * 0.022;
        }`,
      depthTest: false,
      depthWrite: false,
    });
  }

  setSize(width: number, height: number) {
    this.sample.setSize(width, height);
    this.average.setSize(width, height);
    this.samples = 0;
  }

  /** Call every animation frame. `moving` means the scene or camera changed. */
  frame(nowMs: number, moving: boolean, focusMm: number) {
    if (moving) {
      // Starting over at sample 1 repeats the same few light directions in every
      // moving frame, so shadows glide instead of flickering.
      if (this.wasMoving) this.adaptToSpeed(nowMs - this.lastFrameMs);
      this.samples = 0;
    }
    // Too few renders are averaged in motion to smooth out widely scattered reflections.
    this.reflections.uniforms.raySpread.value = moving ? 0.08 : 1;
    this.wasMoving = moving;
    this.lastFrameMs = nowMs;
    if (this.samples >= STILL_SAMPLES) return;

    for (let i = 0; i < this.samplesPerFrame; i++) {
      this.samples++;
      this.renderSample(this.samples, focusMm);
      this.blend.uniforms.weight.value = 1 / this.samples;
      this.draw(this.blend, this.average);
    }
    this.develop.uniforms.seed.value = this.samples % 89;
    this.draw(this.develop, null);
  }

  private renderSample(n: number, focusMm: number) {
    const { camera } = this;

    this.lights.forEach((light, i) => {
      const k = (n - 1) * LIGHTS + i + 1;
      const { direction, color } = this.room.sample(spread(k, 2), spread(k, 3));
      const { distance, ...frame } = shadowFrame(direction, PARTS_RADIUS_MM, PARTS_TOP_MM);
      light.position.set(...direction).multiplyScalar(distance);
      light.color.setRGB(...color).multiplyScalar(1 / LIGHTS);
      Object.assign(light.shadow.camera, frame).updateProjectionMatrix();
    });
    // Unlike the lights, this keeps changing during motion, where it reads as film grain.
    this.renders++;
    this.reflections.uniforms.raySeed.value.set(
      (this.renders * 0.7548776662) % 1,
      (this.renders * 0.5698402910) % 1,
    );

    // Move across the lens, then shift the picture so the focus distance stays put.
    const radius = LENS_RADIUS_MM * Math.sqrt(spread(n, 5));
    const angle = 2 * Math.PI * spread(n, 7);
    const [dx, dy] = [radius * Math.cos(angle), radius * Math.sin(angle)];
    const home = camera.position.clone();
    camera.matrixWorld.extractBasis(this.right, this.up, new THREE.Vector3());
    camera.position.addScaledVector(this.right, dx).addScaledVector(this.up, dy);

    const halfHeight = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    camera.updateProjectionMatrix();
    const m = camera.projectionMatrix.elements;
    m[8] += (2 * spread(n, 11) - 1) / this.sample.width - dx / (focusMm * halfHeight * camera.aspect);
    m[9] += (2 * spread(n, 13) - 1) / this.sample.height - dy / (focusMm * halfHeight);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    this.renderer.setRenderTarget(this.sample);
    this.renderer.render(this.scene, camera);
    camera.position.copy(home);
    camera.updateMatrixWorld();
  }

  private draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    const { autoClear } = this.renderer;
    this.renderer.autoClear = false;
    this.renderer.setRenderTarget(target);
    this.quad.material = material;
    this.quad.render(this.renderer);
    this.renderer.autoClear = autoClear;
  }

  /** Uses as many samples as the graphics card manages without dropping frames. */
  private adaptToSpeed(frameMs: number) {
    if (frameMs > 24 && this.samplesPerFrame > MIN_SAMPLES) {
      this.samplesPerFrame--;
      this.maxSamplesPerFrame = this.samplesPerFrame;
    } else if (frameMs < 18 && this.samplesPerFrame < this.maxSamplesPerFrame) {
      this.samplesPerFrame++;
    }
  }
}
