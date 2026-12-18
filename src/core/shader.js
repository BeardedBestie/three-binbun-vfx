// Wraps a ported Godot spatial-shader body in a three.js ShaderMaterial.
//
// Godot built-ins are mapped like this:
//   VERTEX / NORMAL (vertex)  -> object-space in/out of fxVertex()
//   UV                        -> uv, Godot layout (see geometry.js)
//   COLOR                     -> per-particle colour (white for plain meshes)
//   INSTANCE_ID               -> ID
//   NORMAL / VIEW (fragment)  -> view-space, NORMAL flipped on back faces
//   TIME                      -> TIME uniform owned by the effect
//   ALBEDO / ALPHA            -> out params of fxFragment()
import * as THREE from 'three';

const HEAD = /* glsl */ `
#define PI 3.14159265359
#define TAU 6.28318530718
uniform float TIME;
uniform float FX_INTENSITY;
varying vec2 vUv;
varying vec4 vColor;
varying float vId;
varying vec3 vNormalV;
varying vec3 vViewPos;
varying vec3 vWorldPos;
float overlay(float base, float blend){
  float limit = step(0.5, base);
  return mix(2.0 * base * blend, 1.0 - 2.0 * (1.0 - base) * (1.0 - blend), limit);
}
`;

const VERT_MAIN = /* glsl */ `
#ifdef FX_INSTANCED
attribute vec4 aColor;
attribute float aId;
#endif
void main(){
  vUv = uv;
  #ifdef FX_INSTANCED
    vColor = aColor; vId = aId;
  #else
    vColor = vec4(1.0); vId = 0.0;
  #endif
  vec3 P = position;
  vec3 N = normal;
  fxVertex(P, N, uv, vColor);
  mat4 mm = modelMatrix;
  #ifdef USE_INSTANCING
    mm = modelMatrix * instanceMatrix;
  #endif
  vec3 s2 = vec3(dot(mm[0].xyz, mm[0].xyz), dot(mm[1].xyz, mm[1].xyz), dot(mm[2].xyz, mm[2].xyz));
  vec3 wn = normalize(mat3(mm) * (N / max(s2, vec3(1e-8))));
  #ifdef FX_BILLBOARD
    // Camera-facing quad that keeps the object's origin and scale.
    vec3 camX = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camY = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 camZ = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
    vec3 sc = sqrt(s2);
    vec4 wp = vec4(mm[3].xyz + camX * P.x * sc.x + camY * P.y * sc.y + camZ * P.z * sc.z, 1.0);
  #else
    vec4 wp = mm * vec4(P, 1.0);
  #endif
  vWorldPos = wp.xyz;
  vec4 mv = viewMatrix * wp;
  vViewPos = mv.xyz;
  vNormalV = mat3(viewMatrix) * wn;
  gl_Position = projectionMatrix * mv;
}
`;

const FRAG_MAIN = /* glsl */ `
void main(){
  vec3 N = normalize(vNormalV);
  #ifdef FX_DOUBLE_SIDED
    if (!gl_FrontFacing) N = -N;
  #endif
  vec3 V = normalize(-vViewPos);
  vec3 ALBEDO = vec3(1.0);
  float ALPHA = 1.0;
  fxFragment(vUv, vColor, vId, N, V, gl_FrontFacing, ALBEDO, ALPHA);
  gl_FragColor = vec4(ALBEDO * FX_INTENSITY, clamp(ALPHA, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const NOOP_VERTEX = `void fxVertex(inout vec3 VERTEX, in vec3 NORMAL, in vec2 UV, in vec4 COLOR){}`;

/** Library-wide defaults. Lower `intensity` if you render without tone mapping / bloom. */
export const FXDefaults = {
  intensity: 1,
  /** Multiplier from Godot light energy to THREE.PointLight intensity. */
  lightScale: 1,
};

function toUniform(v) {
  if (v && typeof v === 'object' && 'value' in v && Object.keys(v).length === 1) return v;
  if (Array.isArray(v)) {
    if (v.length === 2) return { value: new THREE.Vector2(v[0], v[1]) };
    if (v.length === 3) return { value: new THREE.Vector3(v[0], v[1], v[2]) };
  }
  return { value: v };
}

/**
 * @param {object} o
 * @param {string} o.name
 * @param {object} o.uniforms    plain values; numbers, THREE.Color, [x, y], textures
 * @param {string} o.common      uniform declarations + helpers shared by both stages
 * @param {string} [o.vertex]    `void fxVertex(inout vec3 VERTEX, in vec3 NORMAL, in vec2 UV, in vec4 COLOR)`
 * @param {string} o.fragment    `void fxFragment(in vec2 UV, in vec4 COLOR, in float ID, in vec3 NORMAL, in vec3 VIEW, in bool FRONT_FACING, out vec3 ALBEDO, out float ALPHA)`
 * @param {'mix'|'add'|'opaque'} [o.blend]
 * @param {boolean} [o.doubleSided]
 * @param {boolean} [o.billboard]  shader-side camera-facing (Godot "Billboard Mode: Enabled")
 * @param {boolean} [o.instanced]  material is drawn by a ParticleEmitter
 */
export function fxMaterial(o) {
  const uniforms = { TIME: { value: 0 }, FX_INTENSITY: { value: FXDefaults.intensity } };
  for (const k in o.uniforms) uniforms[k] = toUniform(o.uniforms[k]);
  const defines = {};
  if (o.instanced) defines.FX_INSTANCED = '';
  if (o.billboard) defines.FX_BILLBOARD = '';
  if (o.doubleSided) defines.FX_DOUBLE_SIDED = '';
  const blend = o.blend || 'mix';
  const mat = new THREE.ShaderMaterial({
    name: o.name,
    uniforms,
    defines,
    vertexShader: HEAD + o.common + (o.vertex || NOOP_VERTEX) + VERT_MAIN,
    fragmentShader: HEAD + o.common + o.fragment + FRAG_MAIN,
    transparent: blend !== 'opaque',
    depthWrite: blend === 'opaque',
    blending: blend === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
    side: o.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  });
  return mat;
}

/** Accepts THREE.Color, hex number, css string or [r, g, b] (0-1, sRGB). */
export function toColor(c, fallback) {
  if (c === undefined || c === null) c = fallback;
  if (c && c.isColor) return c.clone();
  if (Array.isArray(c)) return new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
  return new THREE.Color(c);
}
