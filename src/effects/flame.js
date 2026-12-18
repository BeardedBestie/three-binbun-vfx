// Stylized Flame FX — port of BinbunVFX Vol.2 "FlameFX" (vfx_basic_fire_01.tscn,
// VFXFireBB.gd, fire_particle / fire_core / fire_overlay shaders).
import * as THREE from 'three';
import { EmitterFX, Clip } from '../core/effect.js';
import { fxMaterial, toColor, FXDefaults } from '../core/shader.js';
import { quadGeometry } from '../core/geometry.js';
import { ParticleEmitter } from '../core/particles.js';
import { curve, gradient } from '../core/curve.js';
import { NOISE } from '../core/noise.js';
import { resolveColors } from '../palettes.js';

const FIRE_DEFAULTS = { primary: '#ffb74a', secondary: '#af002e', tertiary: '#4a0014', light: '#ffb74a' };

const particleMaterial = (u) =>
  fxMaterial({
    name: 'fire_particle',
    instanced: true,
    billboard: true,
    uniforms: u,
    common: /* glsl */ `
      uniform vec3 primary_color; uniform vec3 secondary_color; uniform float emission; uniform float color_curve;
      uniform sampler2D noise_texture; uniform vec2 noise_scale; uniform vec2 noise_scroll; uniform float flame_density;
      uniform float wobble_amount; uniform float wobble_frequency; uniform float wobble_scroll;
      uniform float edge_hardness; uniform float edge_position;
      uniform float effect_amount; uniform float speed_scale;`,
    fragment: /* glsl */ `
      void fxFragment(in vec2 UV, in vec4 COLOR, in float ID, in vec3 NORMAL, in vec3 VIEW, in bool FRONT_FACING, out vec3 ALBEDO, out float ALPHA){
        vec3 world_pos = vWorldPos;
        float wobble = sin(world_pos.y * wobble_frequency - (TIME * wobble_scroll * speed_scale)) * (wobble_amount * 0.1);
        vec2 scroll = noise_scroll * TIME * speed_scale;
        float sz = NORMAL.z < 0.0 ? 1.0 : -1.0;
        float sx = NORMAL.x < 0.0 ? 1.0 : -1.0;
        vec2 world_xy_uv = ((world_pos.xy * noise_scale) + vec2(wobble, 0.0) - vec2(NORMAL.x * 0.3, 0.0)) * vec2(sz, 1.0);
        vec2 world_zy_uv = ((world_pos.zy * noise_scale) + vec2(wobble, 0.0) + vec2(NORMAL.z * 0.3, 0.0)) * vec2(sx, 1.0);
        float noise_xy_offset = texture2D(noise_texture, world_xy_uv * 0.5).r * 0.1;
        float noise_zy_offset = texture2D(noise_texture, world_zy_uv * 0.5).r * 0.1;
        float noise_xy = texture2D(noise_texture, world_xy_uv + vec2(0.0, noise_xy_offset) - scroll).r;
        float noise_zy = texture2D(noise_texture, world_zy_uv + vec2(0.0, noise_zy_offset) - scroll).r;
        float noise = mix(noise_xy, noise_zy, abs(NORMAL.x));

        float mask = max((1.0 - length(UV * 2.0 - 1.0)) - (1.0 - COLOR.a), 0.0);
        float value = noise * mask;
        value += pow(mask, (1.0 - flame_density) * 8.0) * pow(COLOR.a, 8.0);
        value -= (1.0 - effect_amount);
        value = clamp(value, 0.0, 1.0);
        float r_edge = mix(1.0, edge_position + 0.01, edge_hardness);
        value = smoothstep(edge_position, r_edge, value);

        vec3 color = mix(primary_color, secondary_color, pow(COLOR.r, color_curve));
        ALBEDO = color * emission * (1.0 - COLOR.r);
        ALPHA = value;
      }`,
  });

const coreMaterial = (u) =>
  fxMaterial({
    name: 'fire_core',
    billboard: true,
    uniforms: u,
    common: /* glsl */ `
      uniform vec3 primary_color; uniform float emission;
      uniform sampler2D noise_texture; uniform vec2 noise_scale; uniform vec2 noise_scroll; uniform vec2 flame_scale;
      uniform float edge_hardness; uniform float edge_position;
      uniform float effect_amount; uniform float speed_scale;`,
    fragment: /* glsl */ `
      void fxFragment(in vec2 UV, in vec4 COLOR, in float ID, in vec3 NORMAL, in vec3 VIEW, in bool FRONT_FACING, out vec3 ALBEDO, out float ALPHA){
        vec2 scroll = noise_scroll * TIME * speed_scale;
        float mask = max(1.0 - length(UV * 2.0 - 1.0), 0.0);
        float noise = texture2D(noise_texture, (UV * flame_scale * noise_scale) - vec2(NORMAL.x * 0.3, 0.0) + scroll).r;
        float value = (mask * 4.0 - (1.0 - noise)) / 4.0;
        value -= (1.0 - effect_amount);
        value = clamp(value, 0.0, 1.0);
        float r_edge = mix(1.0, edge_position + 0.01, edge_hardness);
        value = smoothstep(edge_position, r_edge, value);
        ALBEDO = primary_color * emission;
        ALPHA = value;
      }`,
  });

export class Flame extends EmitterFX {
  /**
   * @param {object} [o]
   * @param {string|object} [o.palette]
   * @param {*} [o.primaryColor]    colour at the core of the flames
   * @param {*} [o.secondaryColor]  colour the flames fade to at the top
   * @param {number} [o.emission]
   * @param {number} [o.colorCurve]
   * @param {THREE.Texture} [o.noiseTexture]
   * @param {number[]} [o.noiseScale]
   * @param {number[]} [o.noiseScroll]   flame speed
   * @param {number} [o.flameDensity]    0.1-1
   * @param {number[]} [o.flameScale]    [width, height] of the flame quads
   * @param {boolean} [o.hideCore]
   * @param {number} [o.particlesAmount]
   * @param {number} [o.lifetime]        longer = taller flames
   * @param {number} [o.wobbleAmount]
   * @param {number} [o.wobbleFrequency]
   * @param {number} [o.wobbleScroll]
   * @param {number} [o.edgeHardness]
   * @param {number} [o.edgePosition]
   * @param {boolean} [o.emitting]       start lit (default true)
   * @param {boolean} [o.light]          add a flickering-free point light
   * @param {number} [o.lightEnergy]
   */
  constructor(o = {}) {
    super(o);
    const c = resolveColors(o, FIRE_DEFAULTS);
    const fs = o.flameScale || [1, 1];
    const U = {
      primary_color: { value: toColor(c.primary) },
      secondary_color: { value: toColor(c.secondary) },
      emission: { value: o.emission ?? 6 },
      color_curve: { value: o.colorCurve ?? 1 },
      noise_texture: { value: o.noiseTexture || NOISE.fire() },
      noise_scale: { value: new THREE.Vector2(...(o.noiseScale || [1, 1])) },
      noise_scroll: { value: new THREE.Vector2(...(o.noiseScroll || [0, 1])) },
      flame_density: { value: o.flameDensity ?? 0.5 },
      flame_scale: { value: new THREE.Vector2(fs[0], fs[1]) },
      wobble_amount: { value: o.wobbleAmount ?? 0 },
      wobble_frequency: { value: o.wobbleFrequency ?? 12 },
      wobble_scroll: { value: o.wobbleScroll ?? 4 },
      edge_hardness: { value: o.edgeHardness ?? 0.9 },
      edge_position: { value: o.edgePosition ?? 0.2 },
      effect_amount: { value: 0 },
      speed_scale: { value: 1 },
    };
    this._U = U;
    const quad = this._geo(quadGeometry(fs[0], fs[1]));

    this.particles = this._emitter(
      new ParticleEmitter(quad, this._mat(particleMaterial(U)), {
        amount: o.particlesAmount ?? 32,
        lifetime: o.lifetime ?? 1,
        process: {
          gravity: [0, 4, 0],
          velocityLimit: 2,
          colorRamp: gradient([0, [0, 0, 0]], [1, [1, 0, 0]]),
          alphaCurve: curve([0, 0, 0, 17.93], [0.0476, 1], [0.431, 1], [1, 0, -2.697, 0]),
        },
      })
    );
    this.add(this.particles);

    this.core = new THREE.Mesh(quad, this._mat(coreMaterial(U)));
    this.core.renderOrder = -1;
    this.core.frustumCulled = false;
    this.core.visible = !o.hideCore;
    this.add(this.core);

    if (o.light) this._addLight(toColor(c.light), o.lightEnergy ?? 5, o.lightRange ?? 5);

    const amount = (v) => (U.effect_amount.value = v);
    const light = (v) => (this.lightMult = v);
    this._openClip = new Clip(0.4, [
      { set: amount, keys: [[0, 0, 0.4], [0.4, 1]] },
      { set: light, keys: [[0, 0, 0.6], [0.4, 1]] },
      { set: (v) => (this.particles.emitting = v), discrete: true, keys: [[0, true]] },
    ]);
    this._closeClip = new Clip(0.5, [
      { set: amount, keys: [[0, 1, 2], [0.5, 0]] },
      { set: light, keys: [[0, 1, 0.4], [0.5, 0]] },
      { set: (v) => (this.particles.emitting = v), discrete: true, keys: [[0, false]] },
    ]);
    this.lightMult = 0;
    if (o.emitting ?? true) this.open();
  }

  get speed() {
    return this._U.speed_scale.value;
  }
  /** Scales flame scrolling/wobble in the shaders (Godot's VFXEmitterBB.speed_scale). */
  set speed(v) {
    this._U.speed_scale.value = v;
  }
}

/**
 * Fire overlay — a shell material that makes any mesh look like it is burning.
 * Draw it on a second mesh that shares the geometry (see addFireOverlay()).
 *
 * Call `material.uniforms.TIME.value = elapsedSeconds` each frame, or use
 * addFireOverlay() which returns an object with an update(dt) method.
 *
 * @param {object} [o]
 * @param {*} [o.primaryColor] @param {*} [o.secondaryColor] @param {string|object} [o.palette]
 * @param {number} [o.emission] @param {number} [o.colorCurve]
 * @param {number[]} [o.noiseScale] @param {number[]} [o.noiseScroll]
 * @param {number} [o.edgeBottom] @param {number} [o.edgeTop]
 * @param {number} [o.wobbleAmount] @param {number} [o.wobbleFrequency] @param {number} [o.wobbleScroll]
 * @param {number} [o.growOffset]       how far the shell sits off the surface
 * @param {number} [o.offsetAnimation]
 */
export function createFireOverlayMaterial(o = {}) {
  const c = resolveColors(o, FIRE_DEFAULTS);
  const m = fxMaterial({
    name: 'fire_overlay',
    doubleSided: true,
    uniforms: {
      primary_color: toColor(c.primary),
      secondary_color: toColor(c.secondary),
      emission: o.emission ?? 4,
      color_curve: o.colorCurve ?? 1,
      noise_texture: o.noiseTexture || NOISE.fireOverlay(),
      noise_scale: o.noiseScale || [1, 1],
      noise_scroll: o.noiseScroll || [0, 0.3],
      edge_bottom: o.edgeBottom ?? 0.1,
      edge_top: o.edgeTop ?? 0.9,
      wobble_amount: o.wobbleAmount ?? 0.4,
      wobble_frequency: o.wobbleFrequency ?? 24,
      wobble_scroll: o.wobbleScroll ?? 4,
      grow_offset: o.growOffset ?? 0.03,
      offset_animation: o.offsetAnimation ?? 0.02,
      speed_scale: 1,
    },
    common: /* glsl */ `
      uniform vec3 primary_color; uniform vec3 secondary_color; uniform float emission; uniform float color_curve;
      uniform sampler2D noise_texture; uniform vec2 noise_scale; uniform vec2 noise_scroll;
      uniform float edge_bottom; uniform float edge_top;
      uniform float wobble_amount; uniform float wobble_frequency; uniform float wobble_scroll;
      uniform float grow_offset; uniform float offset_animation; uniform float speed_scale;
      varying vec3 vWorldNormal;
      float sample_wobble(float gradient){
        return sin(gradient * wobble_frequency - (TIME * wobble_scroll * speed_scale));
      }`,
    vertex: /* glsl */ `
      void fxVertex(inout vec3 VERTEX, in vec3 NORMAL, in vec2 UV, in vec4 COLOR){
        VERTEX += NORMAL * grow_offset;
        vec3 wp = (modelMatrix * vec4(VERTEX, 1.0)).xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * NORMAL);
        VERTEX += NORMAL * (sample_wobble(wp.y) * 0.5 + 0.5) * offset_animation;
      }`,
    fragment: /* glsl */ `
      void fxFragment(in vec2 UV, in vec4 COLOR, in float ID, in vec3 NORMAL, in vec3 VIEW, in bool FRONT_FACING, out vec3 ALBEDO, out float ALPHA){
        vec3 world_pos = vWorldPos;
        vec3 world_normal = normalize(vWorldNormal);
        float wobble = sample_wobble(world_pos.y) * (wobble_amount * 0.1);
        vec2 scroll = noise_scroll * TIME * speed_scale;
        vec2 world_xy_uv = (world_pos.xy * noise_scale) + vec2(wobble, 0.0);
        vec2 world_zy_uv = (world_pos.zy * noise_scale) + vec2(wobble, 0.0);
        float noise_xy = texture2D(noise_texture, world_xy_uv - scroll).r;
        float noise_zy = texture2D(noise_texture, world_zy_uv - scroll).r;
        float noise = max(noise_xy * abs(world_normal.z), noise_zy * abs(world_normal.x));
        float mask = world_normal.y * 0.5 + 0.5;
        mask = smoothstep(edge_bottom, edge_top, mask);
        noise = max(noise - mask, 0.0) + pow(1.0 - mask, 16.0) * 0.2;
        noise = smoothstep(0.1, 0.2, noise);
        float value = max(noise, (1.0 - mask) * 0.3);
        ALBEDO = mix(secondary_color, primary_color, pow(1.0 - mask, color_curve)) * emission;
        ALPHA = value * sqrt(max(dot(NORMAL, VIEW), 0.0));
      }`,
  });
  m.uniforms.FX_INTENSITY.value = o.intensity ?? FXDefaults.intensity;
  return m;
}

/**
 * Wrap a mesh in a burning shell. Returns { mesh, material, update(dt), dispose() }.
 * @param {THREE.Mesh} mesh
 * @param {object} [options] see createFireOverlayMaterial()
 */
export function addFireOverlay(mesh, options) {
  const material = createFireOverlayMaterial(options);
  const shell = new THREE.Mesh(mesh.geometry, material);
  shell.renderOrder = 1;
  mesh.add(shell);
  return {
    mesh: shell,
    material,
    update(dt) {
      material.uniforms.TIME.value += dt;
    },
    dispose() {
      shell.removeFromParent();
      material.dispose();
    },
  };
}
