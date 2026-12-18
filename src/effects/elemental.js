// Elemental Magic FX — port of BinbunVFX Vol.2 "ElementalMagicFX": projectile,
// area and cast effects with their controller scripts and shaders.
//
// As in the original, the projectile and the cast point along local +X.
// Use pointAlong(direction) to aim them.
import * as THREE from 'three';
import { EmitterFX, OneShotFX, Clip } from '../core/effect.js';
import { fxMaterial, toColor } from '../core/shader.js';
import { quadGeometry, sphereGeometry, cylinderGeometry, groundQuadGeometry } from '../core/geometry.js';
import { ParticleEmitter } from '../core/particles.js';
import { curve, gradient } from '../core/curve.js';
import { NOISE } from '../core/noise.js';
import { resolveColors } from '../palettes.js';

const SIG = `in vec2 UV, in vec4 COLOR, in float ID, in vec3 NORMAL, in vec3 VIEW, in bool FRONT_FACING, out vec3 ALBEDO, out float ALPHA`;
const COLORS3 = `uniform vec3 primary_color; uniform vec3 secondary_color; uniform vec3 tertiary_color; uniform float emission;`;
const EDGE_ALPHA = (v) => `smoothstep(edge_hardness * edge_position, 1.01 - edge_hardness * (1.0 - edge_position), ${v})`;
const FIRE = { primary: '#ffb54e', secondary: '#ff661a', tertiary: '#811409', light: '#ffb54e' };
const X_AXIS = new THREE.Vector3(1, 0, 0);
const _v = new THREE.Vector3();

// ---------------------------------------------------------------- materials

const projectileCore = (u) =>
  fxMaterial({
    name: 'projectile_core',
    blend: 'add',
    doubleSided: true,
    uniforms: u,
    common: /* glsl */ `${COLORS3}
      uniform float color_curve; uniform sampler2D noise_texture; uniform vec2 noise_scale; uniform vec2 noise_scroll;
      uniform float noise_curve; uniform float grow_amount;
      uniform float wave_scale; uniform float wave_offset; uniform float wave_speed; uniform float wave_noise; uniform float wave_detail; uniform float wave_twist;
      uniform float spiral_amount; uniform float spiral_scale; uniform float spiral_count; uniform float spiral_speed;
      uniform float edge_hardness; uniform float edge_position;
      float wave(vec2 uv, float offset){
        float x_wave = sin(uv.x * TAU * wave_detail + (uv.y * TAU * wave_twist)) * 0.2;
        float tiled_y = fract((uv.y * 2.0 - TIME * wave_speed) * wave_scale + offset * wave_noise + x_wave);
        float front = tiled_y / wave_offset;
        float back = (1.0 - tiled_y) / (1.0 - wave_offset);
        return min(front, back);
      }`,
    vertex: /* glsl */ `
      void fxVertex(inout vec3 VERTEX, in vec3 NORMAL, in vec2 UV, in vec4 COLOR){
        float noise = textureLod(noise_texture, UV * noise_scale + (TIME * noise_scroll), 0.0).r;
        float w = wave(UV, noise);
        VERTEX += NORMAL * pow(w, 0.4) * 0.1 * UV.y;
        float spiral = sin(UV.y * spiral_scale + (UV.x * TAU * spiral_count) - TIME * spiral_speed) * smoothstep(0.2, 0.4, UV.y);
        VERTEX += NORMAL * spiral * 0.1 * spiral_amount;
      }`,
    fragment: /* glsl */ `
      void fxFragment(${SIG}){
        float noise = 1.0 - texture2D(noise_texture, UV + vec2(TIME * 0.5, 0.0)).r;
        float w = pow(wave(UV, noise), noise_curve);
        float fade_tail = max(((1.0 - UV.y) + w * 0.1) - 0.4, 0.0);
        fade_tail = smoothstep(1.0 - grow_amount, 0.5001 + (1.0 - grow_amount) * 0.5, fade_tail);
        float tail_color_mix = mix(w, floor(w * 2.0) / 2.0, edge_hardness);
        vec3 tail_color = mix(tertiary_color, secondary_color, tail_color_mix);
        float color_mix = mix(pow(fade_tail, color_curve), floor(pow(fade_tail, 4.0) * 2.0) / 2.0, edge_hardness);
        ALBEDO = mix(tail_color, primary_color, color_mix) * emission;
        ALPHA = ${EDGE_ALPHA('fade_tail')};
      }`,
  });

const projectileTail = (u) =>
  fxMaterial({
    name: 'projectile_tail',
    blend: 'add',
    uniforms: u,
    common: /* glsl */ `${COLORS3}
      uniform sampler2D noise_texture; uniform vec2 noise_scroll; uniform float tail_length; uniform float grow_amount;
      uniform float edge_hardness; uniform float edge_position;`,
    fragment: /* glsl */ `
      void fxFragment(${SIG}){
        float noise = texture2D(noise_texture, UV + (TIME * noise_scroll)).r;
        float value = noise;
        value -= (1.0 - UV.y) * (1.0 + (1.0 - tail_length));
        value *= grow_amount;
        value = smoothstep(0.0, 0.5, max(value, 0.0));
        ALBEDO = mix(secondary_color, primary_color, value);
        ALPHA = ${EDGE_ALPHA('value')};
      }`,
  });

const projectileStreaks = (u) =>
  fxMaterial({
    name: 'projectile_streaks',
    blend: 'add',
    doubleSided: true,
    uniforms: u,
    common: /* glsl */ `${COLORS3}
      uniform sampler2D noise_texture; uniform vec2 noise_scale; uniform float grow_amount; uniform float streaks_width;
      uniform float spiral_scale; uniform float spiral_count; uniform float spiral_speed; uniform float spiral_noise;
      uniform float edge_hardness;`,
    fragment: /* glsl */ `
      void fxFragment(${SIG}){
        float noise = texture2D(noise_texture, UV * noise_scale).r;
        vec2 uv = UV + noise * spiral_noise;
        float spiral = sin(uv.y * spiral_scale + (uv.x * TAU * spiral_count) - TIME * spiral_speed) * 0.5 + 0.5;
        float gradient = pow(UV.y / 0.5, streaks_width);
        spiral = max(spiral - gradient, 0.0);
        spiral *= grow_amount;
        spiral = smoothstep(0.02 * edge_hardness, 0.1 * (1.0 - edge_hardness * 0.8) + 0.001, spiral);
        ALBEDO = primary_color * emission;
        ALPHA = spiral;
      }`,
  });

const sparkParticles = (u) =>
  fxMaterial({
    name: 'projectile_particles',
    instanced: true,
    blend: 'add',
    doubleSided: true,
    uniforms: u,
    common: /* glsl */ `
      uniform vec3 secondary_color; uniform vec3 tertiary_color;
      uniform sampler2D noise_texture; uniform vec2 noise_scale;
      uniform float use_icon; uniform sampler2D icon_texture;`,
    fragment: /* glsl */ `
      void fxFragment(${SIG}){
        float value = 1.0;
        if (use_icon < 0.5) {
          float id_offset = ID / TAU;
          float noise = texture2D(noise_texture, UV * noise_scale * 0.3 + id_offset).r;
          float gradient = max(1.0 - length(UV * 2.0 - 1.0), 0.0);
          value = overlay(gradient, noise) - (1.0 - COLOR.a);
          value = smoothstep(0.6, 0.8, value);
        } else {
          value = texture2D(icon_texture, vec2(UV.x, 1.0 - UV.y)).a * COLOR.a;
        }
        ALBEDO = mix(secondary_color, tertiary_color, COLOR.r) * 2.0;
        ALPHA = value;
      }`,
  });

const areaGround = (u) =>
  fxMaterial({
    name: 'area_ground',
    uniforms: u,
    common: /* glsl */ `${COLORS3}
      uniform float color_curve; uniform sampler2D noise_texture; uniform float grow_amount;
      uniform float edge_hardness; uniform float edge_position;`,
    fragment: /* glsl */ `
      void fxFragment(${SIG}){
        // radial gradient texture of the original: a soft ring peaking at 66-73% of the radius
        vec2 dir = UV - 0.5;
        float radius = length(dir) * 2.0;
        float ring = radius < 0.6613 ? radius / 0.6613 : (radius < 0.7316 ? 1.0 : max(1.0 - (radius - 0.7316) / 0.2684, 0.0));
        float gradient = pow(ring * grow_amount, 8.0);
        vec2 noise_uv = vec2(radius, atan(dir.y, dir.x) / PI) - vec2(TIME * 0.2, 0.0);
        float noise = texture2D(noise_texture, noise_uv).r;
        gradient = mix(overlay(gradient, noise), gradient, 0.5);
        float value = mix(gradient, floor(gradient * 3.0) / 3.0, edge_hardness);
        ALBEDO = mix(secondary_color, primary_color, pow(max(value, 0.0), color_curve)) * emission;
        ALPHA = ${EDGE_ALPHA('gradient')};
      }`,
  });

const areaGlow = (u) =>
  fxMaterial({
    name: 'area_glow',
    uniforms: u,
    common: /* glsl */ `${COLORS3}
      uniform float color_curve; uniform sampler2D noise_texture; uniform vec2 noise_scale; uniform vec2 noise_scroll;
      uniform float shape_curve; uniform float grow_amount; uniform float stepped_animation; uniform float animation_steps;
      uniform float edge_hardness; uniform float edge_position;`,
    vertex: /* glsl */ `
      void fxVertex(inout vec3 VERTEX, in vec3 NORMAL, in vec2 UV, in vec4 COLOR){
        float offset = pow(UV.y * 2.0, 8.0);
        VERTEX.xz *= 1.0 + offset * 0.1;
      }`,
    fragment: /* glsl */ `
      float layer(float noise_mask, float noise, float wave_x){
        float noise_wave = sin(noise_mask * 8.0 + TIME * 20.0) * 0.5 + 0.5;
        float value = overlay(noise_mask, max(noise - (noise_wave * wave_x * 0.5), 0.0));
        value = smoothstep(0.2, 1.0, value);
        return mix(value, floor(value * 3.0) / 2.0, edge_hardness);
      }
      void fxFragment(${SIG}){
        float wave_x = sin((UV.x + TIME * 0.1) * PI * 12.0) * 0.5 + 0.5;
        vec2 scroll = mix(TIME * noise_scroll, floor(TIME * noise_scroll * animation_steps) / animation_steps, stepped_animation);
        vec2 noise_uv = UV * noise_scale + scroll;
        float noise = texture2D(noise_texture, noise_uv).r;
        float noise2 = texture2D(noise_texture, noise_uv * 2.0).r;
        noise = pow(clamp(overlay(noise, noise2), 0.0, 1.0), shape_curve);
        float gradient = (UV.y * 2.0) - (1.0 - grow_amount);
        float value1 = layer((gradient - (wave_x * 0.1)) * 2.0 - 1.0, noise, wave_x);
        float value2 = layer((gradient - (wave_x * 0.1)) * 2.0 - 0.6, noise, wave_x);
        float alpha = max(max(value1, value2), pow(max(gradient, 0.0), 3.0));
        ALPHA = ${EDGE_ALPHA('alpha')};
        vec3 layer1_color = mix(secondary_color, primary_color, value1);
        vec3 layer2_color = mix(tertiary_color, secondary_color, pow(max(value2, 0.0), color_curve));
        ALBEDO = mix(layer2_color, layer1_color, clamp(value1, 0.0, 1.0)) * emission;
      }`,
  });

const castFlare = (u) =>
  fxMaterial({
    name: 'cast_flare',
    blend: 'add',
    doubleSided: true,
    uniforms: u,
    common: /* glsl */ `
      uniform vec3 primary_color; uniform vec3 secondary_color; uniform float emission; uniform float color_curve;
      uniform sampler2D noise_texture; uniform vec2 noise_scale; uniform vec2 noise_scroll;
      uniform float shape_curve; uniform float grow_amount; uniform float edge_hardness; uniform float edge_position;`,
    fragment: /* glsl */ `
      void fxFragment(${SIG}){
        vec2 scroll = TIME * noise_scroll;
        float noise = pow(texture2D(noise_texture, UV * noise_scale + scroll).r, shape_curve);
        float fade_gradient = max(UV.y * 4.0 - 3.0, 0.0);
        float wave = sin((fade_gradient + (grow_amount - 0.5) * 2.0) * PI);
        wave = max(wave * fade_gradient, 0.0);
        float value = smoothstep(0.2, 0.8, noise * wave);
        value *= cos(UV.x * TAU * 4.0) * 0.5 + 0.5;
        float glow = pow(max((UV.y - 0.8) / 0.2, 0.0), 2.0);
        glow *= max(sin(grow_amount * PI * 1.5), 0.0);
        vec3 color = mix(secondary_color, primary_color, pow(value, color_curve));
        color += primary_color * min(glow * 20.0, 1.0);
        ALBEDO = color * emission;
        float alpha = min(value + glow, 1.0);
        ALPHA = ${EDGE_ALPHA('alpha')};
      }`,
  });

function colorUniforms(c, emission) {
  return {
    primary_color: { value: toColor(c.primary) },
    secondary_color: { value: toColor(c.secondary) },
    tertiary_color: { value: toColor(c.tertiary) },
    emission: { value: emission },
  };
}

function aim(object, direction) {
  _v.copy(direction).normalize();
  object.quaternion.setFromUnitVectors(X_AXIS, _v);
  return object;
}

// ---------------------------------------------------------------- projectile

export class Projectile extends EmitterFX {
  /**
   * @param {object} [o]
   * @param {string|object} [o.palette] @param {*} [o.primaryColor] @param {*} [o.secondaryColor] @param {*} [o.tertiaryColor]
   * @param {number} [o.emission] @param {number} [o.colorCurve]
   * @param {number[]} [o.noiseScale] @param {number[]} [o.noiseScroll] @param {number} [o.noiseCurve]
   * @param {number} [o.waveScale] @param {number} [o.waveSpeed] @param {number} [o.waveDetail] @param {number} [o.waveTwist]
   * @param {number} [o.tailLength]     0-1, how far the fade reaches
   * @param {number} [o.streaksWidth]
   * @param {number} [o.spiralAmount] @param {number} [o.spiralScale] @param {number} [o.spiralCount] @param {number} [o.spiralSpeed] @param {number} [o.spiralNoise]
   * @param {number} [o.particlesAmount] @param {number} [o.lifetime]
   * @param {THREE.Texture} [o.iconTexture]  draw sparks with this texture's alpha instead of noise blobs
   * @param {number} [o.edgeHardness]   0 = soft, 1 = toon-banded
   * @param {number} [o.edgePosition]
   * @param {boolean} [o.emitting]      start open (default true)
   * @param {boolean} [o.light] @param {number} [o.lightEnergy]
   */
  constructor(o = {}) {
    super(o);
    const c = resolveColors(o, FIRE);
    const noise = o.noiseTexture || NOISE.elemental();
    const base = {
      ...colorUniforms(c, o.emission ?? 2),
      noise_texture: { value: noise },
      edge_hardness: { value: o.edgeHardness ?? 0 },
      edge_position: { value: o.edgePosition ?? 0.2 },
    };
    const spiral = {
      spiral_amount: { value: o.spiralAmount ?? 0.3 },
      spiral_scale: { value: o.spiralScale ?? 20 },
      spiral_count: { value: o.spiralCount ?? 8 },
      spiral_speed: { value: o.spiralSpeed ?? 20 },
    };
    const scroll = { value: new THREE.Vector2(...(o.noiseScroll || [0, 1])) };
    const nscale = { value: new THREE.Vector2(...(o.noiseScale || [1, 1])) };

    this._core = this._mat(
      projectileCore({
        ...base, ...spiral,
        color_curve: o.colorCurve ?? 4, noise_scale: nscale, noise_scroll: scroll, noise_curve: o.noiseCurve ?? 1, grow_amount: 0,
        wave_scale: o.waveScale ?? 2, wave_offset: 0.6, wave_speed: o.waveSpeed ?? 1, wave_noise: 0.6, wave_detail: o.waveDetail ?? 3, wave_twist: o.waveTwist ?? 2,
      })
    );
    this._tail = this._mat(projectileTail({ ...base, noise_scroll: scroll, tail_length: o.tailLength ?? 0.7, grow_amount: 0 }));
    this._streaks = this._mat(
      projectileStreaks({ ...base, ...spiral, noise_scale: nscale, grow_amount: 0, streaks_width: o.streaksWidth ?? 0.1, spiral_noise: o.spiralNoise ?? 0 })
    );

    // Ellipsoids laid along X. "front" puts the mesh's top pole (V = 0) at +X.
    const lay = (radius, height, x, front, mat, roll = 0) => {
      const m = new THREE.Mesh(this._geo(sphereGeometry({ radius, height, radial: 32, rings: 24 })), mat);
      m.rotation.set(roll, 0, front ? -Math.PI / 2 : Math.PI / 2);
      m.position.x = x;
      this.add(m);
      return m;
    };
    this.flames1 = lay(0.2, 2, -0.5, true, this._core);
    this.flames2 = lay(0.13, 2.6, -0.8, true, this._core, Math.PI);
    this.tail = lay(0.14, 3.6, -1.3, false, this._tail);
    this.streaks = lay(0.35, 3, -1, true, this._streaks);

    this.sparks = this._emitter(
      new ParticleEmitter(
        this._geo(quadGeometry(0.3, 0.9)),
        this._mat(
          sparkParticles({
            secondary_color: base.secondary_color, tertiary_color: base.tertiary_color, noise_texture: base.noise_texture,
            noise_scale: [0.4, 0.4], use_icon: o.iconTexture ? 1 : 0, icon_texture: o.iconTexture || noise,
          })
        ),
        {
          amount: o.particlesAmount ?? 64,
          lifetime: o.lifetime ?? 1,
          process: {
            alignY: true,
            shape: { type: 'sphere', radius: 0.2 },
            direction: [-1, 0, 0],
            spread: 10,
            velocity: [1, 3],
            gravity: [0, 0, 0],
            tangentialAccel: [-0.5, 0.5],
            scale: [0.25, 1],
            scaleCurve: curve([0, 0, 0, 5.291], [0.6, 1], [1, 1]),
            colorRamp: gradient([0, [0, 0, 0]], [1, [1, 1, 1]]),
            alphaCurve: curve([0, 1], [1, 0.2, -1.482, 0]),
          },
        }
      )
    );
    this.add(this.sparks);

    if (o.light) this._addLight(toColor(c.light), o.lightEnergy ?? 5, o.lightRange ?? 5);
    this.lightMult = 0;

    /** Optional constant velocity (world units / second) applied in update(). */
    this.velocity = new THREE.Vector3();

    const grow = (m) => (v) => (m.uniforms.grow_amount.value = v);
    const light = (v) => (this.lightMult = v);
    const emit = (v) => (this.sparks.emitting = v);
    this._openClip = new Clip(0.5, [
      { set: grow(this._core), keys: [[0, 0, 0.3], [0.5, 1]] },
      { set: grow(this._tail), keys: [[0, 0, 2], [0.5, 1]] },
      { set: grow(this._streaks), keys: [[0, 0, 2], [0.5, 1]] },
      { set: emit, discrete: true, keys: [[0, false], [0.2, true]] },
      { set: light, keys: [[0, 0], [0.5, 1]] },
    ]);
    this._closeClip = new Clip(0.5, [
      { set: grow(this._core), keys: [[0, 1, 1], [0.5, 0]] },
      { set: grow(this._tail), keys: [[0, 1, 0.5], [0.5, 0]] },
      { set: grow(this._streaks), keys: [[0, 1, 0.2], [0.5, 0]] },
      { set: emit, discrete: true, keys: [[0, false]] },
      { set: light, keys: [[0, 1], [0.5, 0]] },
    ]);
    if (o.emitting ?? true) this.open();
  }

  /** Rotate the projectile so it flies along `direction` (world space, if unparented). */
  pointAlong(direction) {
    return aim(this, direction);
  }

  /** Aim along `direction` and move at `speed` units per second. */
  launch(direction, speed) {
    aim(this, direction);
    this.velocity.copy(direction).normalize().multiplyScalar(speed);
    return this;
  }

  _update(dt) {
    if (this.velocity.lengthSq() > 0) this.position.addScaledVector(this.velocity, dt);
  }
}

// ---------------------------------------------------------------------- area

export class Area extends EmitterFX {
  /**
   * @param {object} [o]
   * @param {string|object} [o.palette] @param {*} [o.primaryColor] @param {*} [o.secondaryColor] @param {*} [o.tertiaryColor]
   * @param {number} [o.emission] @param {number} [o.colorCurve]
   * @param {number[]} [o.noiseScale] @param {number[]} [o.noiseScroll] @param {number} [o.shapeCurve]
   * @param {number} [o.steppedAnimation]  0-1 blend towards a stepped (low-fps) look
   * @param {number} [o.animationSteps]
   * @param {number} [o.areaRadius]
   * @param {number} [o.particlesAmount] @param {number} [o.lifetime]
   * @param {THREE.Texture} [o.iconTexture]
   * @param {number} [o.edgeHardness] @param {number} [o.edgePosition]
   * @param {boolean} [o.emitting]
   * @param {boolean} [o.light] @param {number} [o.lightEnergy]
   */
  constructor(o = {}) {
    super(o);
    const c = resolveColors(o, { primary: '#ffcc33', secondary: '#ff661a', tertiary: '#991a0d', light: '#ffb54e' });
    const noise = o.noiseTexture || NOISE.elemental();
    const R = o.areaRadius ?? 1.4;
    const k = R / 1.4;
    const base = {
      ...colorUniforms(c, o.emission ?? 3),
      color_curve: { value: o.colorCurve ?? 1 },
      noise_texture: { value: noise },
      edge_hardness: { value: o.edgeHardness ?? 0 },
      edge_position: { value: o.edgePosition ?? 0.2 },
    };
    this._groundMat = this._mat(areaGround({ ...base, grow_amount: 0 }));
    this._glowMat = this._mat(
      areaGlow({
        ...base, grow_amount: 0,
        noise_scale: o.noiseScale || [2, 1], noise_scroll: o.noiseScroll || [0.1, 0.3], shape_curve: o.shapeCurve ?? 1,
        stepped_animation: o.steppedAnimation ?? 0, animation_steps: o.animationSteps ?? 20,
      })
    );

    this.ground = new THREE.Mesh(this._geo(groundQuadGeometry(R * 3, R * 3)), this._groundMat);
    this.ground.position.y = 0.01;
    this.glow1 = new THREE.Mesh(
      this._geo(cylinderGeometry({ top: R + 0.2, bottom: R, height: 1.6, radial: 32, rings: 16 })),
      this._glowMat
    );
    this.glow1.position.y = 0.8;
    this.glow1.renderOrder = 1;
    this.glow2 = new THREE.Mesh(
      this._geo(cylinderGeometry({ top: R, bottom: R, height: 2.4, radial: 32, rings: 16, flip: true })),
      this._glowMat
    );
    this.glow2.position.y = 1.2;
    this.glow2.rotation.y = Math.PI / 2;
    this.add(this.ground, this.glow2, this.glow1);

    this.particles = this._emitter(
      new ParticleEmitter(
        this._geo(quadGeometry(0.3, 0.6)),
        this._mat(
          sparkParticles({
            secondary_color: base.secondary_color, tertiary_color: base.tertiary_color, noise_texture: base.noise_texture,
            noise_scale: [2, 1], use_icon: o.iconTexture ? 1 : 0, icon_texture: o.iconTexture || noise,
          })
        ),
        {
          amount: o.particlesAmount ?? 64,
          lifetime: o.lifetime ?? 2,
          process: {
            alignY: true,
            shape: { type: 'ring', radius: R, height: 0.1 },
            angle: [-720, 720],
            velocity: 0,
            gravity: [0, 1, 0],
            scale: [0.7 * Math.max(k, 0.5), 1.5 * Math.max(k, 0.5)],
            scaleCurve: curve([0, 1], [1, 0.509, -1.777, 0]),
            colorRamp: gradient([0.385, [0, 0, 0]], [1, [1, 0, 0]]),
            alphaCurve: curve([0, 0, 0, 9.6], [0.294, 1], [1, 0, -4.434, 0]),
          },
        }
      )
    );
    this.particles.position.y = 0.2;
    this.add(this.particles);

    if (o.light) {
      this._addLight(toColor(c.light), o.lightEnergy ?? 4, R * 4);
      this.light.position.y = 0.6;
    }
    this.lightMult = 0;

    const glow = (v) => (this._glowMat.uniforms.grow_amount.value = v);
    const ground = (v) => (this._groundMat.uniforms.grow_amount.value = v);
    const emit = (v) => (this.particles.emitting = v);
    const light = (v) => (this.lightMult = v);
    this._openClip = new Clip(0.7, [
      { set: glow, keys: [[0, 0, 0.5], [0.7, 1]] },
      { set: ground, keys: [[0, 0, 0.5], [0.3, 1]] },
      { set: emit, discrete: true, keys: [[0, false], [0.1, true]] },
      { set: light, keys: [[0, 0], [0.5, 1]] },
    ]);
    this._closeClip = new Clip(0.7, [
      { set: glow, keys: [[0, 1, 0.5], [0.7, 0]] },
      { set: ground, keys: [[0, 1, 0.5], [0.7, 0]] },
      { set: emit, discrete: true, keys: [[0, false]] },
      { set: light, keys: [[0, 1], [0.7, 0]] },
    ]);
    if (o.emitting ?? true) this.open();
  }
}

// ---------------------------------------------------------------------- cast

export class Cast extends OneShotFX {
  /**
   * @param {object} [o]
   * @param {string|object} [o.palette] @param {*} [o.primaryColor] @param {*} [o.secondaryColor]
   * @param {number} [o.emission] @param {number} [o.colorCurve]
   * @param {number[]} [o.noiseScale] @param {number[]} [o.noiseScroll] @param {number} [o.shapeCurve]
   * @param {number} [o.edgeHardness] @param {number} [o.edgePosition]
   * @param {boolean} [o.loop] @param {boolean} [o.autoplay] @param {boolean} [o.autoRemove]
   */
  constructor(o = {}) {
    super(o);
    const c = resolveColors(o, { primary: '#ffcc33', secondary: '#ff661a', tertiary: '#991a0d', light: '#ffb54e' });
    this._flare = this._mat(
      castFlare({
        primary_color: toColor(c.primary),
        secondary_color: toColor(c.secondary),
        emission: o.emission ?? 4,
        color_curve: o.colorCurve ?? 1,
        noise_texture: o.noiseTexture || NOISE.elemental(),
        noise_scale: o.noiseScale || [1, 2],
        noise_scroll: o.noiseScroll || [0.1, 0.3],
        shape_curve: o.shapeCurve ?? 1,
        grow_amount: 0,
        edge_hardness: o.edgeHardness ?? 0.5,
        edge_position: o.edgePosition ?? 0.2,
      })
    );
    const lay = (radius, height, rings, x, roll) => {
      const m = new THREE.Mesh(this._geo(sphereGeometry({ radius, height, radial: 24, rings })), this._flare);
      m.rotation.set(roll, 0, -Math.PI / 2);
      m.position.x = x;
      m.frustumCulled = false;
      this.add(m);
      return m;
    };
    this.flares = [
      lay(1.6, 3, 16, 1.5, 0),
      lay(1.4, 5, 24, 2.5, Math.PI / 3),
      lay(1.2, 8, 24, 4, -Math.PI / 3),
    ];
    if (o.light) this._addLight(toColor(c.light), o.lightEnergy ?? 4, 6);
    this.lightMult = 0;
    const tracks = [
      { set: (v) => (this._flare.uniforms.grow_amount.value = v), keys: [[0, 0, 2], [0.1, 0.296, 0.5], [0.2, 0.604, 2], [0.8, 1]] },
    ];
    if (o.light) tracks.push({ set: (v) => (this.lightMult = v), keys: [[0, 0, 0.5], [0.15, 1, 2], [0.6, 0]] });
    this._main = new Clip(0.8, tracks);
    if (o.autoplay) this.play();
  }

  _reset() {
    this._flare.uniforms.grow_amount.value = 0;
    this.lightMult = 0;
  }

  /** Rotate the cast burst so it points along `direction`. */
  pointAlong(direction) {
    return aim(this, direction);
  }
}
