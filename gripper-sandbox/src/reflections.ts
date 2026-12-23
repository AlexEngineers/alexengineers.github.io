import * as THREE from 'three';

/*
 * Lets every surface reflect the other parts. Each part has a simple stand-in,
 * a box or the round arm, and each pixel follows one reflected ray into them.
 * The surfaces are satin rather than mirrors, so stand-ins are enough detail.
 */

/** How many box stand-ins the shader expects. */
const BOX_COUNT = 18;

export interface Finish {
  /** Linear color of the diffuse or, for metal, the reflected light. */
  color: THREE.Color;
  metal: boolean;
}

interface StandIn {
  parent: THREE.Object3D;
  center: THREE.Vector3;
}

export class Reflections {
  /** Shared by every material, so one update reaches them all. */
  readonly uniforms = {
    partFromWorld: { value: Array.from({ length: BOX_COUNT }, () => new THREE.Matrix4()) },
    partHalfSize: { value: Array.from({ length: BOX_COUNT }, () => new THREE.Vector3()) },
    partFinish: { value: Array.from({ length: BOX_COUNT }, () => new THREE.Vector4()) },
    /** Radius, bottom, and top of the round arm. */
    arm: { value: new THREE.Vector3(36, 0, 0) },
    /** Changes with every render so the ray directions average out. */
    raySeed: { value: new THREE.Vector2() },
    /** Share of the surface's roughness that ray directions use, from 0 to 1. */
    raySpread: { value: 1 },
  };
  private readonly boxes: StandIn[] = [];
  private readonly shift = new THREE.Matrix4();

  /** Adds a box given in its parent's own millimeters. Returns its number for `resize`. */
  addBox(
    parent: THREE.Object3D,
    center: [number, number, number],
    size: [number, number, number],
    finish: Finish,
  ): number {
    const index = this.boxes.length;
    if (index >= BOX_COUNT) throw new Error(`Reflections allow ${BOX_COUNT} boxes`);
    this.boxes.push({ parent, center: new THREE.Vector3(...center) });
    this.uniforms.partHalfSize.value[index].set(...size).multiplyScalar(0.5);
    const { r, g, b } = finish.color;
    this.uniforms.partFinish.value[index].set(r, g, b, finish.metal ? 1 : 0);
    return index;
  }

  resize(index: number, center: [number, number, number], size: [number, number, number]) {
    this.boxes[index].center.set(...center);
    this.uniforms.partHalfSize.value[index].set(...size).multiplyScalar(0.5);
  }

  /** Call after parts move and their world matrices are up to date. */
  update(armBottom: number, armTop: number) {
    this.uniforms.arm.value.y = armBottom;
    this.uniforms.arm.value.z = armTop;
    this.boxes.forEach(({ parent, center }, i) => {
      this.uniforms.partFromWorld.value[i]
        .copy(parent.matrixWorld)
        .multiply(this.shift.makeTranslation(center))
        .invert();
    });
  }
}

/** Shader code placed before main(). */
export const REFLECTION_FUNCTIONS = /* glsl */ `
#define BOX_COUNT ${BOX_COUNT}
uniform mat4 partFromWorld[ BOX_COUNT ];
uniform vec3 partHalfSize[ BOX_COUNT ];
uniform vec4 partFinish[ BOX_COUNT ];
uniform vec3 arm;
uniform vec2 raySeed;
uniform float raySpread;

const float MISS = 1e6;
const vec3 TABLE_COLOR = vec3( 0.093, 0.095, 0.089 );
const vec3 ARM_COLOR = vec3( 0.64, 0.65, 0.64 );

vec3 roomLight( vec3 direction, float blur ) {
  return textureLod( envMap, envMapRotation * direction, roughnessToMip( blur ) ).rgb * envMapIntensity;
}

/** Distance along the ray to the arm, which stands upright above the origin. */
float armDistance( vec3 from, vec3 ray ) {
  float a = dot( ray.xz, ray.xz );
  float b = dot( from.xz, ray.xz );
  float c = dot( from.xz, from.xz ) - arm.x * arm.x;
  float root = b * b - a * c;
  if ( c <= 0.0 || root <= 0.0 || a < 1e-6 ) return MISS;
  float t = ( - b - sqrt( root ) ) / a;
  float y = from.y + ray.y * t;
  return t > 0.05 && y > arm.y && y < arm.z ? t : MISS;
}

/** Distance to a box. A ray that starts inside is skipped, so parts never hit themselves. */
float boxDistance( int i, vec3 from, vec3 ray, out vec3 normal ) {
  vec3 o = ( partFromWorld[ i ] * vec4( from, 1.0 ) ).xyz;
  mat3 turn = mat3( partFromWorld[ i ] );
  vec3 d = turn * ray;
  d += vec3( equal( d, vec3( 0.0 ) ) ) * 1e-6;
  vec3 inverse = 1.0 / d;
  vec3 middle = inverse * o;
  vec3 reach = abs( inverse ) * partHalfSize[ i ];
  vec3 enter = - middle - reach;
  vec3 leave = - middle + reach;
  float near = max( max( enter.x, enter.y ), enter.z );
  float far = min( min( leave.x, leave.y ), leave.z );
  if ( near > far || near < 0.05 ) return MISS;
  normal = ( - sign( d ) * step( enter.yzx, enter.xyz ) * step( enter.zxy, enter.xyz ) ) * turn;
  return near;
}

/** Quick check: could this ray touch any box? All of them stay close to the vertical axis. */
bool nearParts( vec3 from, vec3 ray ) {
  const float RADIUS = 145.0;
  float a = max( dot( ray.xz, ray.xz ), 1e-6 );
  float b = dot( from.xz, ray.xz );
  float c = dot( from.xz, from.xz ) - RADIUS * RADIUS;
  float root = b * b - a * c;
  if ( root <= 0.0 ) return false;
  root = sqrt( root );
  float leave = ( root - b ) / a;
  if ( leave < 0.0 ) return false;
  float enter = max( 0.0, ( - b - root ) / a );
  // The boxes end where the arm begins.
  float top = arm.y + 1.0;
  return min( from.y + ray.y * enter, from.y + ray.y * leave ) < top;
}

bool blocked( vec3 from, vec3 ray ) {
  if ( armDistance( from, ray ) < MISS ) return true;
  if ( ! nearParts( from, ray ) ) return false;
  vec3 unused;
  for ( int i = 0; i < BOX_COUNT; i ++ )
    if ( boxDistance( i, from, ray, unused ) < MISS ) return true;
  return false;
}

/** Pattern that is spread evenly between neighboring pixels. */
float pixelNoise( vec2 at ) {
  return fract( 52.9829189 * fract( dot( at, vec2( 0.06711056, 0.00583715 ) ) ) );
}

/**
 * Follows one ray off a satin surface. Returns the light coming back from the
 * part it hits in rgb, with 1 in alpha, or all zeros if it reaches the room.
 */
vec4 reflectedPart( vec3 from, vec3 normal, float blur, vec3 towardLight ) {
  vec3 view = normalize( from - cameraPosition );

  // Tilt the surface by a random amount that matches how rough it is.
  vec2 random = fract( raySeed + vec2(
    pixelNoise( gl_FragCoord.xy ), pixelNoise( gl_FragCoord.yx + 71.0 ) ) );
  random.x *= raySpread;
  float alpha = blur * blur;
  float cosTilt = sqrt( ( 1.0 - random.x ) / ( 1.0 + ( alpha * alpha - 1.0 ) * random.x ) );
  float sinTilt = sqrt( max( 0.0, 1.0 - cosTilt * cosTilt ) );
  float around = 6.2831853 * random.y;
  vec3 side = normalize( abs( normal.y ) < 0.9 ? cross( normal, vec3( 0, 1, 0 ) ) : cross( normal, vec3( 1, 0, 0 ) ) );
  vec3 facet = normalize( normal * cosTilt
    + ( side * cos( around ) + cross( normal, side ) * sin( around ) ) * sinTilt );
  vec3 ray = reflect( view, facet );
  if ( dot( ray, normal ) <= 0.0 ) ray = reflect( view, normal );

  float distance = MISS;
  vec4 finish = vec4( 0.0 );
  vec3 hitNormal = vec3( 0, 1, 0 );
  if ( ray.y < 0.0 && from.y > 0.05 ) {
    float t = - from.y / ray.y;
    vec2 at = abs( from.xz + ray.xz * t );
    if ( at.x < 456.0 && at.y < 306.0 ) {
      distance = t;
      finish = vec4( TABLE_COLOR, 0.0 );
    }
  }
  float t = armDistance( from, ray );
  if ( t < distance ) {
    distance = t;
    finish = vec4( ARM_COLOR, 0.0 );
    hitNormal = normalize( vec3( 1, 0, 1 ) * ( from + ray * t ) );
  }
  if ( nearParts( from, ray ) ) {
    for ( int i = 0; i < BOX_COUNT; i ++ ) {
      vec3 boxNormal;
      t = boxDistance( i, from, ray, boxNormal );
      if ( t < distance ) {
        distance = t;
        finish = partFinish[ i ];
        hitNormal = boxNormal;
      }
    }
  }
  if ( distance >= MISS ) return vec4( 0.0 );

  // Light the point that was hit, including the shadow it may lie in.
  vec3 hit = from + ray * distance + hitNormal * 0.1;
  float lit = dot( hitNormal, towardLight ) > 0.0 && blocked( hit, towardLight ) ? 0.15 : 1.0;
  vec3 light = finish.a > 0.5
    ? roomLight( reflect( ray, hitNormal ), 0.5 )
    : roomLight( hitNormal, 1.0 );
  return vec4( finish.rgb * light * lit, 1.0 );
}
`;

/** Shader code placed right after the room's own reflection is looked up. */
export const REFLECTION_LOOKUP = /* glsl */ `
#if defined( USE_ENVMAP ) && NUM_DIR_LIGHTS > 0
  vec3 worldPoint = cameraPosition + ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz;
  if ( worldPoint.y < - 0.3 ) {
    radiance *= 0.12; // inside a table hole
  } else {
    vec4 part = reflectedPart(
      worldPoint,
      transformNormalByInverseViewMatrix( geometryNormal, viewMatrix ),
      material.roughness,
      transformDirectionByInverseViewMatrix( directionalLights[ 0 ].direction, viewMatrix ) );
    radiance = mix( radiance, part.rgb, part.a );
    #ifdef USE_CLEARCOAT
      clearcoatRadiance = mix( clearcoatRadiance, part.rgb, part.a );
    #endif
  }
#endif
`;
