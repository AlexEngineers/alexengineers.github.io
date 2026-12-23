import * as THREE from 'three';
import plateColorUrl from './assets/plate-color.jpg';
import plateNormalsUrl from './assets/plate-normals.jpg';
import plateRoughnessUrl from './assets/plate-roughness.jpg';
import * as textures from './textures';

/**
 * Splits lighting so nothing is counted twice: the sampled directional light
 * supplies diffuse light and shadows, and the room photo supplies reflections.
 * Reflections are dimmed where the sampled light is blocked.
 */
function withRoomLighting<T extends THREE.MeshPhysicalMaterial>(material: T): T {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <lights_fragment_maps>',
        THREE.ShaderChunk.lights_fragment_maps.replace(
          'irradiance += getIBLIrradiance( geometryNormal );',
          '',
        ),
      )
      .replace(
        'vec3 totalSpecular = reflectedLight.directSpecular + reflectedLight.indirectSpecular;',
        /* glsl */ `
        float openness = 1.0;
        #if NUM_DIR_LIGHTS > 0
          if ( dot( geometryNormal, directLight.direction ) > 0.0 )
            openness = mix( 0.12, 1.0, directLight.color.g / max( directionalLights[ 0 ].color.g, 1e-6 ) );
        #endif
        #ifdef USE_CLEARCOAT
          clearcoatSpecularDirect = vec3( 0.0 );
          clearcoatSpecularIndirect *= openness;
        #endif
        vec3 totalSpecular = reflectedLight.indirectSpecular * openness;`,
      );
  };
  return material;
}

const make = (options: THREE.MeshPhysicalMaterialParameters) =>
  withRoomLighting(new THREE.MeshPhysicalMaterial(options));

export async function createMaterials() {
  const [plateColor, plateNormals, plateRoughness] = await Promise.all([
    textures.scanned(plateColorUrl, 420, true),
    textures.scanned(plateNormalsUrl, 420),
    textures.scanned(plateRoughnessUrl, 420),
  ]);
  const blasted = textures.blastedNormals(24, 1.1);
  const brushed = textures.brushedNormals(30, 0.9);
  const handled = textures.wornRoughness(70, 3, 260);
  const cardboardNormals = textures.cardboardNormals(50);
  const grain = new THREE.Vector2(0.35, 0.35);

  const cardboard = {
    color: 0xffffff,
    roughness: 0.88,
    normalMap: cardboardNormals,
    normalScale: new THREE.Vector2(0.5, 0.5),
    specularIntensity: 0.6,
  };

  return {
    /** Black hard-anodized aluminum. */
    palm: make({
      color: 0x1c1d20,
      roughness: 0.5,
      roughnessMap: handled,
      normalMap: blasted,
      normalScale: grain,
    }),
    /** Bead-blasted clear aluminum. */
    finger: make({
      color: 0xc4c6c8,
      metalness: 1,
      roughness: 0.5,
      roughnessMap: handled,
      normalMap: blasted,
      normalScale: grain,
    }),
    /** Blue anodized aluminum, brushed along its length. */
    link: make({
      color: 0x1f5fb4,
      metalness: 1,
      roughness: 0.42,
      roughnessMap: handled,
      normalMap: brushed,
      normalScale: new THREE.Vector2(0.25, 0.25),
    }),
    steel: make({ color: 0xb9b6b0, metalness: 1, roughness: 0.3, roughnessMap: handled }),
    blackSteel: make({ color: 0x4a4846, metalness: 1, roughness: 0.42, roughnessMap: handled }),
    recess: make({ color: 0x050505, roughness: 0.9 }),
    rubber: make({
      color: 0x17171a,
      roughness: 0.85,
      normalMap: blasted,
      normalScale: new THREE.Vector2(0.6, 0.6),
    }),
    /** Painted robot wrist. */
    paint: make({
      color: 0xd2d3d1,
      roughness: 0.5,
      clearcoat: 0.6,
      clearcoatRoughness: 0.22,
      normalMap: blasted,
      normalScale: new THREE.Vector2(0.06, 0.06),
    }),
    cardboard: make({ ...cardboard, map: textures.cardboardColor(50, 41) }),
    printed: make({ ...cardboard, map: textures.printedCardboard(50) }),
    tape: make({
      color: 0xa9793f,
      roughness: 0.24,
      transparent: true,
      opacity: 0.72,
      normalMap: cardboardNormals,
      normalScale: new THREE.Vector2(0.14, 0.14),
    }),
    /** Worn gray fixture plate, from a photo scan of a real surface. */
    table: make({
      map: plateColor,
      roughnessMap: plateRoughness,
      normalMap: plateNormals,
      normalScale: new THREE.Vector2(0.6, 0.6),
    }),
  };
}

export type Materials = Awaited<ReturnType<typeof createMaterials>>;
