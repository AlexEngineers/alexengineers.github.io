import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Replaces UVs with millimeters, projected along each triangle's main direction. */
export function withMillimeterUvs(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const geometry = source.index ? source.toNonIndexed() : source;
  const position = geometry.getAttribute('position');
  const uv = new Float32Array(position.count * 2);
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < position.count; i += 3) {
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, i + 1).sub(a);
    c.fromBufferAttribute(position, i + 2).sub(a);
    const normal = b.cross(c);
    const [x, y, z] = [Math.abs(normal.x), Math.abs(normal.y), Math.abs(normal.z)];
    for (let k = i; k < i + 3; k++) {
      const u = x > y && x > z ? position.getZ(k) : position.getX(k);
      const v = y > x && y > z ? position.getZ(k) : position.getY(k);
      uv.set([u, v], k * 2);
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

/** Block with slightly softened edges, as machined parts have. */
export const block = (w: number, h: number, d: number, edge = 0.8) =>
  withMillimeterUvs(new RoundedBoxGeometry(w, h, d, 3, edge));

/** Shape turned on a lathe around Y, from [radius, height] pairs. Corners stay crisp. */
export function turned(profile: [number, number][]): THREE.BufferGeometry {
  const points = profile.map(([r, y]) => new THREE.Vector2(r, y));
  const geometry = new THREE.LatheGeometry(points, 96).toNonIndexed();
  geometry.computeVertexNormals();
  // Smooth around the axis only: keep each facet's slope, take the direction from the point.
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  for (let i = 0; i < position.count; i++) {
    const radius = Math.hypot(position.getX(i), position.getZ(i));
    if (radius < 1e-4) continue;
    const ny = normal.getY(i);
    const inward =
      normal.getX(i) * position.getX(i) + normal.getZ(i) * position.getZ(i) < 0 ? -1 : 1;
    const flat = (Math.sqrt(Math.max(0, 1 - ny * ny)) * inward) / radius;
    normal.setXYZ(i, position.getX(i) * flat, ny, position.getZ(i) * flat);
  }
  return withMillimeterUvs(geometry);
}

/** Bar hanging from its top pivot, with rounded ends and a slot milled down the middle. */
export function linkBar(lengthMm: number, thickness: number): THREE.BufferGeometry {
  const stadium = (path: THREE.Path, radius: number, top: number, bottom: number) => {
    path.absarc(0, top, radius, 0, Math.PI, false);
    path.absarc(0, bottom, radius, Math.PI, 2 * Math.PI, false);
    path.closePath();
  };
  const bevel = 0.5;
  const shape = new THREE.Shape();
  stadium(shape, 4.6 - bevel, 0, -lengthMm);
  const slot = new THREE.Path();
  stadium(slot, 1.3 + bevel, -9, -lengthMm + 9);
  shape.holes.push(slot);

  const depth = thickness - 2 * bevel;
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 20,
  });
  geometry.translate(0, 0, -depth / 2);
  return withMillimeterUvs(geometry);
}

/** Rubber pad with grip grooves. The gripping face is at x = 0 and the body extends to +x. */
export function groovedPad(height: number, depth: number, thickness: number) {
  const shape = new THREE.Shape();
  const half = height / 2;
  const pitch = 3;
  shape.moveTo(thickness, -half);
  shape.lineTo(0.5, -half);
  for (let y = -half; y < half - 0.01; y += pitch) {
    shape.lineTo(0, y + 0.4);
    shape.lineTo(0, y + pitch - 1.2);
    shape.lineTo(0.9, y + pitch - 0.9);
    shape.lineTo(0.9, Math.min(half, y + pitch - 0.3));
  }
  shape.lineTo(thickness, half);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geometry.translate(0, 0, -depth / 2);
  return withMillimeterUvs(geometry);
}

/** Hex-socket screw head facing +Z, sitting on z = 0. The socket floor is a separate mesh. */
export function screwHead(radius: number, height: number): THREE.BufferGeometry {
  const bevel = radius * 0.12;
  const shape = new THREE.Shape();
  shape.absarc(0, 0, radius - bevel, 0, 2 * Math.PI, false);
  const socket = new THREE.Path();
  for (let i = 0; i < 6; i++) {
    const angle = (-i * Math.PI) / 3;
    const [x, y] = [Math.cos(angle) * radius * 0.55, Math.sin(angle) * radius * 0.55];
    if (i === 0) socket.moveTo(x, y);
    else socket.lineTo(x, y);
  }
  socket.closePath();
  shape.holes.push(socket);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: height - bevel,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 32,
  });
  return withMillimeterUvs(geometry);
}

/**
 * Plate with a grid of threaded holes, top face at y = 0. Hole centers fall on
 * odd multiples of half the pitch, so the grid is centered on the origin.
 */
export function breadboard(columns: number, rows: number, pitch: number) {
  const SIDES = 24;
  const half = pitch / 2;
  // Rings around one hole: [radius, y]. The first ring is the square cell edge.
  const rings: [number, number][] = [
    [0, 0],
    [3.9, 0],
    [3.2, -0.7],
    [3.2, -9],
  ];
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];

  const tile: { p: number[]; n: number[] }[] = [];
  const ringPoint = (ring: number, side: number) => {
    const angle = (side / SIDES) * 2 * Math.PI;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const reach = ring === 0 ? half / Math.max(Math.abs(c), Math.abs(s)) : rings[ring][0];
    return [c * reach, rings[ring][1], s * reach];
  };
  const ringNormal = (surface: number, side: number) => {
    const angle = (side / SIDES) * 2 * Math.PI;
    if (surface === 0) return [0, 1, 0];
    const slope = surface === 1 ? Math.SQRT1_2 : 0;
    const flat = -Math.sqrt(1 - slope * slope);
    return [Math.cos(angle) * flat, slope, Math.sin(angle) * flat];
  };
  for (let surface = 0; surface < rings.length - 1; surface++) {
    for (let side = 0; side < SIDES; side++) {
      const corners: [number, number][] = [
        [surface, side],
        [surface + 1, side],
        [surface + 1, side + 1],
        [surface, side],
        [surface + 1, side + 1],
        [surface, side + 1],
      ];
      for (const [ring, at] of corners) {
        tile.push({ p: ringPoint(ring, at), n: ringNormal(surface, at) });
      }
    }
  }

  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const x0 = (column - (columns - 1) / 2) * pitch;
      const z0 = (row - (rows - 1) / 2) * pitch;
      for (const { p, n } of tile) {
        position.push(p[0] + x0, p[1], p[2] + z0);
        normal.push(...n);
        uv.push(p[0] + x0, p[2] + z0 + p[1]);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geometry;
}

/** One shape made of all the given meshes, in `root`'s coordinates. Positions only. */
export function silhouette(root: THREE.Object3D, meshes: THREE.Mesh[]): THREE.BufferGeometry {
  root.updateWorldMatrix(true, true);
  const toRoot = root.matrixWorld.clone().invert();
  return mergeGeometries(
    meshes.map((mesh) => {
      const source = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', source.getAttribute('position').clone());
      return geometry.applyMatrix4(toRoot.clone().multiply(mesh.matrixWorld));
    }),
  );
}
