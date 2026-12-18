// Primitive meshes with Godot's UV layout (V runs top → bottom, cylinder sides
// only use V 0..0.5), so the ported shaders can use UV exactly as written.
import * as THREE from 'three';

function build(positions, normals, uvs, indices) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  return g;
}

function gridIndices(cols, rows, flip) {
  const idx = [];
  const stride = cols + 1;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * stride + i;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      if (flip) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  }
  return idx;
}

/** Godot CylinderMesh without caps. Axis is +Y, V=0 at the top, V=0.5 at the bottom. */
export function cylinderGeometry({ top = 0.5, bottom = 0.5, height = 2, radial = 64, rings = 4, flip = false } = {}) {
  const pos = [];
  const nor = [];
  const uv = [];
  const ny = (bottom - top) / height;
  const sgn = flip ? -1 : 1;
  for (let j = 0; j <= rings + 1; j++) {
    const v = j / (rings + 1);
    const r = top + (bottom - top) * v;
    const y = height * 0.5 - height * v;
    for (let i = 0; i <= radial; i++) {
      const u = i / radial;
      const x = Math.sin(u * Math.PI * 2);
      const z = Math.cos(u * Math.PI * 2);
      pos.push(x * r, y, z * r);
      const l = Math.hypot(x, ny, z);
      nor.push((sgn * x) / l, (sgn * ny) / l, (sgn * z) / l);
      uv.push(u, v * 0.5);
    }
  }
  return build(pos, nor, uv, gridIndices(radial, rings + 1, flip));
}

/** Godot SphereMesh (an ellipsoid when height ≠ 2·radius). V=0 at the +Y pole. */
export function sphereGeometry({ radius = 0.5, height = 1, radial = 32, rings = 16 } = {}) {
  const pos = [];
  const nor = [];
  const uv = [];
  const hy = height * 0.5;
  for (let j = 0; j <= rings + 1; j++) {
    const v = j / (rings + 1);
    const w = Math.sin(Math.PI * v);
    const y = Math.cos(Math.PI * v);
    for (let i = 0; i <= radial; i++) {
      const u = i / radial;
      const x = Math.sin(u * Math.PI * 2);
      const z = Math.cos(u * Math.PI * 2);
      pos.push(x * radius * w, y * hy, z * radius * w);
      let nx = (x * w) / radius;
      let nyy = y / hy;
      let nz = (z * w) / radius;
      const l = Math.hypot(nx, nyy, nz) || 1;
      nor.push(nx / l, nyy / l, nz / l);
      uv.push(u, v);
    }
  }
  return build(pos, nor, uv, gridIndices(radial, rings + 1, false));
}

/** Godot QuadMesh facing +Z, UV (0,0) at the top-left. */
export function quadGeometry(width = 1, height = 1, offset = [0, 0, 0]) {
  const w = width / 2;
  const h = height / 2;
  const [ox, oy, oz] = offset;
  return build(
    [-w + ox, h + oy, oz, w + ox, h + oy, oz, -w + ox, -h + oy, oz, w + ox, -h + oy, oz],
    [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
    [0, 0, 1, 0, 0, 1, 1, 1],
    [0, 2, 1, 1, 2, 3]
  );
}

/** Godot PlaneMesh/QuadMesh with orientation = FACE_Y (lies on the ground, faces +Y). */
export function groundQuadGeometry(width = 1, depth = 1) {
  const w = width / 2;
  const d = depth / 2;
  return build(
    [-w, 0, -d, w, 0, -d, -w, 0, d, w, 0, d],
    [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
    [0, 0, 1, 0, 0, 1, 1, 1],
    [0, 2, 1, 1, 2, 3]
  );
}
