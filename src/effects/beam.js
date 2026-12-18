// Beam VFX — port of BinbunVFX "Godot Beam VFX" (base_beam_vfx.tscn,
// vfx_beam_controller.gd and the beam_* shaders).
//
// The beam fires along the effect's local -Z axis, or towards a target set
// with setTarget(). `openAmount` (0-1) is the single animation parameter, as in
// the original; open() / close() / fire() are small tween helpers added here.
import * as THREE from 'three';
import { FX } from '../core/effect.js';
import { fxMaterial, toColor } from '../core/shader.js';
import { cylinderGeometry, sphereGeometry } from '../core/geometry.js';
import { ParticleEmitter } from '../core/particles.js';
import { curve, ease } from '../core/curve.js';
import { NOISE } from '../core/noise.js';
import { resolveColors } from '../palettes.js';

const VERT_CLOSED = /* glsl */ `
  float closed_offset = UV.y * 4.0 * (1.0 - open_amount);
  VERTEX += NORMAL * closed_offset;
`;

const ballMaterial = (u, instanced) =>
  fxMaterial({
    name: 'beam_ball',
    instanced,
    blend: instanced ? 'mix' : 'opaque',
    uniforms: u,
    common: /* glsl */ `
      uniform vec3 primary_color; uniform vec3 tertiary_color;
      uniform float emission; uniform float flash_amount; uniform float flash_emission;`,
    fragment: /* glsl */ `
      void fxFragment(in vec2 UV, in vec4 COLOR, in float ID, in vec3 NORMAL, in vec3 VIEW, in bool FRONT_FACING, out vec3 ALBEDO, out float ALPHA){
        ALBEDO = mix(tertiary_color * emission, primary_color * flash_emission, flash_amount);
        ALPHA = COLOR.a;
      }`,
  });

const glowParticleMaterial = (u) =>
  fxMaterial({
    name: 'beam_glow_particle',
    instanced: true,
    blend: 'opaque',
    uniforms: u,
    common: `uniform vec3 tertiary_color; uniform float emission;`,
    fragment: /* glsl */ `
      void fxFragment(in vec2 UV, in vec4 COLOR, in float ID, in vec3 NORMAL, in vec3 VIEW, in bool FRONT_FACING, out vec3 ALBEDO, out float ALPHA){
        ALBEDO = tertiary_color * emission * 5.0;
        ALPHA = 1.0;
      }`,
  });

const coreMaterial = (u) =>
  fxMaterial({
    name: 'beam_core',
    doubleSided: true,
    uniforms: u,
    common: /* glsl */ `
      uniform vec3 primary_color; uniform float emission;
      uniform float pulse_speed; uniform float pulse_strength; uniform float pulse_frequency;
      uniform float open_amount;`,
    vertex: /* glsl */ `
      void fxVertex(inout vec3 VERTEX, in vec3 NORMAL, in vec2 UV, in vec4 COLOR){
        ${VERT_CLOSED}
        float pulse = sin((UV.y * pulse_frequency) - TIME * pulse_speed) * pulse_strength;
        VERTEX += NORMAL * pulse;
      }`,
    fragment: /* glsl */ `
      void fxFragment(in vec2 UV, in vec4 COLOR, in float ID, in vec3 NORMAL, in vec3 VIEW, in bool FRONT_FACING, out vec3 ALBEDO, out float ALPHA){
        float fresnel = clamp(dot(VIEW, NORMAL), 0.0, 1.0);
        ALBEDO = mix(primary_color, primary_color * emission, fresnel);
        float open_mask = UV.y * 2.0;
        ALPHA = clamp(1.0 - smoothstep(open_amount - 0.1, open_amount + 0.1, open_mask), 0.0, 1.0);
      }`,
  });

const outerMaterial = (u) =>
  fxMaterial({
    name: 'beam_outer',
    uniforms: u,
    common: /* glsl */ `
      uniform vec3 primary_color; uniform vec3 secondary_color; uniform float emission;
      uniform sampler2D noise_texture; uniform float noise_twist; uniform vec2 scroll_speed; uniform float beam_length;
      uniform float pulse_speed; uniform float pulse_strength; uniform float pulse_frequency;
      uniform float open_amount; uniform float speed_scale; uniform float edge_softness;`,
    vertex: /* glsl */ `
      void fxVertex(inout vec3 VERTEX, in vec3 NORMAL, in vec2 UV, in vec4 COLOR){
        ${VERT_CLOSED}
        float pulse = sin((UV.y * pulse_frequency) - (TIME * speed_scale) * pulse_speed) * pulse_strength;
        VERTEX += NORMAL * pulse;
      }`,
    fragment: /* glsl */ `
      void fxFragment(in vec2 UV, in vec4 COLOR, in float ID, in vec3 NORMAL, in vec3 VIEW, in bool FRONT_FACING, out vec3 ALBEDO, out float ALPHA){
        vec2 uv = UV * vec2(1.0, beam_length);
        uv.x += UV.y * noise_twist;
        uv -= vec2(TIME * speed_scale) * scroll_speed;
        float noise = texture2D(noise_texture, uv).r;
        ALBEDO = mix(primary_color, secondary_color, pow(noise, 0.5)) * emission;
        float alpha = noise;
        float open_mask = clamp(1.0 - smoothstep(open_amount - 0.1, open_amount + 0.1, UV.y), 0.0, 1.0);
        alpha *= open_mask;
        ALPHA = smoothstep(0.7 - (edge_softness * 0.7), 0.7001 + (edge_softness * 0.3), alpha);
      }`,
  });

const flareMaterial = (u) =>
  fxMaterial({
    name: 'beam_flare',
    uniforms: u,
    common: /* glsl */ `
      uniform sampler2D noise_texture; uniform vec2 scroll_speed;
      uniform vec3 secondary_color; uniform vec3 tertiary_color; uniform float emission;
      uniform float open_amount; uniform float edge_softness;`,
    vertex: /* glsl */ `
      void fxVertex(inout vec3 VERTEX, in vec3 NORMAL, in vec2 UV, in vec4 COLOR){
        ${VERT_CLOSED}
      }`,
    fragment: /* glsl */ `
      void fxFragment(in vec2 UV, in vec4 COLOR, in float ID, in vec3 NORMAL, in vec3 VIEW, in bool FRONT_FACING, out vec3 ALBEDO, out float ALPHA){
        vec2 uv = UV - vec2(TIME) * scroll_speed * 0.5;
        float noise = texture2D(noise_texture, uv).r;
        float value = overlay(1.0 - UV.y * 3.0, noise);
        ALBEDO = mix(secondary_color, tertiary_color, clamp(value * value, 0.0, 1.0)) * emission;
        float alpha = smoothstep(0.7 - (edge_softness * 0.7), 0.7001 + (edge_softness * 0.3), value);
        float open_mask = UV.y * 2.0;
        open_mask = clamp(1.0 - smoothstep(pow(open_amount, 2.0), pow(open_amount, 0.8) + 0.0001, open_mask * 1.2), 0.0, 1.0);
        ALPHA = alpha * open_mask;
      }`,
  });

const _m = new THREE.Matrix4();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
const ALT_UP = new THREE.Vector3(1, 0, 0);

export class Beam extends FX {
  /**
   * @param {object} [o]
   * @param {string|object} [o.palette]
   * @param {*} [o.primaryColor]   core colour
   * @param {*} [o.secondaryColor] outer energy colour
   * @param {*} [o.tertiaryColor]  flare / particle colour
   * @param {number} [o.emission]
   * @param {number} [o.length]       length when no target is set
   * @param {number} [o.beamRadius]
   * @param {number} [o.startRadius]
   * @param {number} [o.startFlare]
   * @param {number} [o.edgeSoftness]
   * @param {number} [o.noiseTwist]
   * @param {number[]} [o.scrollSpeed]
   * @param {number} [o.pulseStrength]
   * @param {number} [o.pulseFrequency]
   * @param {number} [o.pulseSpeed]
   * @param {number} [o.openAmount]   initial open amount, 0-1
   * @param {boolean} [o.enableEnd]   show the impact ball + sparks at the far end
   * @param {number} [o.startAmount]  particle count at the muzzle (0 disables)
   * @param {number} [o.endAmount]    particle count at the impact (0 disables)
   * @param {boolean} [o.light]       add point lights at both ends
   */
  constructor(o = {}) {
    super(o);
    const c = resolveColors(o, { primary: '#ffffff', secondary: '#737373', tertiary: '#404040', light: '#ffffff' });
    const emission = o.emission ?? 3;
    this.beamRadius = o.beamRadius ?? 0.2;
    this.startRadius = o.startRadius ?? 0.3;
    this.startFlare = o.startFlare ?? 0.2;
    this.length = o.length ?? 5;
    this.enableEnd = o.enableEnd ?? true;
    this._target = null;
    this._open = -1;
    this._tween = null;
    this._len = this.length;

    const noise = o.noiseTexture || NOISE.beam();
    const colors = {
      primary_color: toColor(c.primary),
      secondary_color: toColor(c.secondary),
      tertiary_color: toColor(c.tertiary),
    };
    // one uniform object per parameter, shared by every material that uses it
    const U = {
      ...Object.fromEntries(Object.entries(colors).map(([k, v]) => [k, { value: v }])),
      emission: { value: emission },
      noise_texture: { value: noise },
      noise_twist: { value: o.noiseTwist ?? 0 },
      scroll_speed: { value: new THREE.Vector2(...(o.scrollSpeed || [0, 2])) },
      beam_length: { value: this.length },
      pulse_speed: { value: o.pulseSpeed ?? 30 },
      pulse_strength: { value: o.pulseStrength ?? 0 },
      pulse_frequency: { value: o.pulseFrequency ?? 30 },
      open_amount: { value: 1 },
      speed_scale: { value: 1 },
      edge_softness: { value: o.edgeSoftness ?? 0.5 },
    };
    const pick = (...names) => Object.fromEntries(names.map((n) => [n, U[n]]));
    this._U = U;

    // start ball
    this._startMat = this._mat(
      ballMaterial({ ...pick('primary_color', 'tertiary_color', 'emission'), flash_amount: 0, flash_emission: 6 }, false)
    );
    this.beamStart = new THREE.Mesh(
      this._geo(sphereGeometry({ radius: this.startRadius, height: this.startRadius * 2 })),
      this._startMat
    );
    this.add(this.beamStart);

    this.pivot = new THREE.Group();
    this.scalor = new THREE.Group();
    this.add(this.pivot);
    this.pivot.add(this.scalor);

    const alongZ = (mesh, z, order) => {
      mesh.rotation.x = Math.PI / 2; // cylinder +Y (top, V=0) -> +Z, so it extends towards -Z
      mesh.position.z = z;
      mesh.renderOrder = order;
      return mesh;
    };
    const r = this.beamRadius;
    this.core = alongZ(
      new THREE.Mesh(
        this._geo(cylinderGeometry({ top: r, bottom: r, height: 1, radial: 32, rings: 64 })),
        this._mat(coreMaterial(pick('primary_color', 'emission', 'pulse_speed', 'pulse_strength', 'pulse_frequency', 'open_amount')))
      ),
      -0.5,
      0
    );
    this.outer = alongZ(
      new THREE.Mesh(
        this._geo(cylinderGeometry({ top: r + 0.05, bottom: r + 0.05, height: 1, radial: 32, rings: 64 })),
        this._mat(outerMaterial(pick('primary_color', 'secondary_color', 'emission', 'noise_texture', 'noise_twist', 'scroll_speed', 'beam_length', 'pulse_speed', 'pulse_strength', 'pulse_frequency', 'open_amount', 'speed_scale', 'edge_softness')))
      ),
      -0.5,
      1
    );
    this.scalor.add(this.core, this.outer);

    const flareU = pick('noise_texture', 'scroll_speed', 'secondary_color', 'tertiary_color', 'emission', 'open_amount', 'edge_softness');
    const sr = this.startRadius;
    this.flare1 = alongZ(
      new THREE.Mesh(
        this._geo(cylinderGeometry({ top: sr, bottom: sr * (1 + this.startFlare), height: 2.1, radial: 64, rings: 4 })),
        this._mat(flareMaterial(flareU))
      ),
      -1,
      2
    );
    this.flare2 = alongZ(
      new THREE.Mesh(
        this._geo(cylinderGeometry({ top: sr, bottom: sr * (1.5 + this.startFlare), height: 1.1, radial: 64, rings: 4 })),
        this._mat(flareMaterial(flareU))
      ),
      -0.5,
      3
    );
    this.pivot.add(this.flare1, this.flare2);

    // muzzle particles, sucked along the beam
    const startAmount = o.startAmount ?? 64;
    if (startAmount > 0) {
      this.particles = this._emitter(
        new ParticleEmitter(
          this._geo(sphereGeometry({ radius: 0.03, height: 0.2, radial: 8, rings: 4 })),
          this._mat(glowParticleMaterial(pick('tertiary_color', 'emission'))),
          {
            amount: startAmount,
            lifetime: 0.5,
            localCoords: true,
            process: {
              alignY: true,
              shape: { type: 'sphere', radius: r + 0.1, scale: [1, 1, 0] },
              angle: [-720, 720],
              direction: [0, 0, -1],
              spread: 15,
              velocity: [4, 8],
              orbit: [-0.5, 0.5],
              gravity: [0, 0, 0],
              radialAccel: -5,
              scaleCurve: curve([0, 0, 0, 7.71], [0.304, 0.944, -1.279, -1.279], [1, 0, -0.391, 0]),
            },
          }
        )
      );
      this.pivot.add(this.particles);
    }

    // far end
    this.endPivot = new THREE.Group();
    this.add(this.endPivot);
    const endU = { ...pick('primary_color', 'tertiary_color', 'emission'), flash_amount: 1, flash_emission: 4 };
    this.beamEnd = new THREE.Mesh(
      this._geo(sphereGeometry({ radius: r + 0.2, height: (r + 0.2) * 2 })),
      this._mat(ballMaterial(endU, false))
    );
    this.endPivot.add(this.beamEnd);
    const endAmount = o.endAmount ?? 64;
    if (endAmount > 0) {
      this.endParticles = this._emitter(
        new ParticleEmitter(
          this._geo(sphereGeometry({ radius: 0.1, height: 1, radial: 8, rings: 6 })),
          this._mat(ballMaterial(endU, true)),
          {
            amount: endAmount,
            lifetime: 0.2,
            localCoords: true,
            align: 'velocity',
            process: {
              direction: [0, 0, 1],
              spread: 90,
              velocity: [5, 10],
              gravity: [0, 0, 0],
              damping: [20, 30],
              scaleCurve: curve([0, 1, 0, -2.37], [1, 0, -0.309, 0]),
              alphaCurve: curve([0, 1, 0, -1.002], [1, 0, -1.213, 0]),
            },
          }
        )
      );
      this.endPivot.add(this.endParticles);
    }

    if (o.light) {
      this._addLight(toColor(c.light), o.lightEnergy ?? 3, 6);
      this.endLight = new THREE.PointLight(toColor(c.light), 0, 6, 2);
      this.endPivot.add(this.endLight);
    }

    this.openAmount = o.openAmount ?? 1;
  }

  /** 0 = closed, 1 = fully open. Animate this to fire the beam. */
  get openAmount() {
    return this._open;
  }
  set openAmount(v) {
    v = Math.min(1, Math.max(0, v));
    if (v === this._open) return;
    this._open = v;
    this._U.open_amount.value = v;
    this._apply();
  }

  /**
   * Aim at a world-space point or a moving object. Pass null to fire straight along -Z.
   * @param {THREE.Vector3|THREE.Object3D|null} target
   */
  setTarget(target) {
    this._target = target || null;
    return this;
  }

  /** Tween openAmount to 1. */
  open(duration = 0.25) {
    return this._tweenTo(1, duration, 0.5);
  }
  /** Tween openAmount to 0. */
  close(duration = 0.25) {
    return this._tweenTo(0, duration, 2);
  }
  /** Open, hold, then close. Emits `finished` when done. */
  fire(hold = 0.6, openTime = 0.2, closeTime = 0.25) {
    this._tweenTo(1, openTime, 0.5, () => {
      this._hold = hold;
      this._afterHold = () => this._tweenTo(0, closeTime, 2, () => this.dispatchEvent({ type: 'finished' }));
    });
    return this;
  }

  _tweenTo(to, duration, curveExp, done) {
    this._hold = 0;
    this._tween = { from: this._open, to, t: 0, duration: Math.max(duration, 1e-4), curveExp, done };
    return this;
  }

  _apply() {
    const open = this._open;
    const len = this._len;
    this.scalor.scale.z = Math.max(len * open, 1e-4);
    this.scalor.visible = open > 0;
    this.flare1.visible = this.flare2.visible = open > 0;
    const s = Math.sqrt(open) || 1e-4;
    this.pivot.scale.x = s;
    this.pivot.scale.y = s;
    if (this.particles) this.particles.emitting = open > 0.8;
    const end = this.enableEnd && open === 1;
    this.beamEnd.visible = end;
    if (this.endParticles) this.endParticles.emitting = end;
    // start ball flashes while the beam opens
    this.beamStart.visible = open > 0;
    const flash = 1 - Math.abs(open * 2 - 1);
    this._startMat.uniforms.flash_amount.value = flash;
    this.beamStart.scale.setScalar(Math.max(open + Math.sqrt(flash), 1e-4));
    this._U.beam_length.value = Math.max(len, 0.01);
    if (this.light) {
      this.lightMult = open;
      this.endLight.intensity = end ? this.light.intensity : 0;
    }
  }

  _update(dt) {
    if (this._tween) {
      const tw = this._tween;
      tw.t += dt;
      const k = ease(tw.t / tw.duration, tw.curveExp);
      this.openAmount = tw.from + (tw.to - tw.from) * k;
      if (tw.t >= tw.duration) {
        this._tween = null;
        if (tw.done) tw.done();
      }
    } else if (this._hold > 0) {
      this._hold -= dt;
      if (this._hold <= 0 && this._afterHold) {
        const f = this._afterHold;
        this._afterHold = null;
        f();
      }
    }

    let len = this.length;
    if (this._target) {
      this.updateWorldMatrix(true, false);
      const t = this._target;
      if (t.isObject3D) t.getWorldPosition(_b);
      else _b.copy(t);
      _a.setFromMatrixPosition(this.matrixWorld);
      const scale = this.matrixWorld.getMaxScaleOnAxis() || 1;
      len = _a.distanceTo(_b) / scale;
      if (len > 1e-5) {
        const up = Math.abs(_a.clone().sub(_b).normalize().dot(UP)) > 0.999 ? ALT_UP : UP;
        _m.lookAt(_a, _b, up); // -Z towards the target, like Godot's look_at()
        _q.setFromRotationMatrix(_m);
        this.getWorldQuaternion(_pq).invert();
        this.pivot.quaternion.copy(_pq).multiply(_q);
      }
      this.endPivot.quaternion.copy(this.pivot.quaternion);
      this.endPivot.position.set(0, 0, -len).applyQuaternion(this.pivot.quaternion);
    } else {
      this.pivot.quaternion.identity();
      this.endPivot.quaternion.identity();
      this.endPivot.position.set(0, 0, -len);
    }
    if (len !== this._len) {
      this._len = len;
      this._apply();
    }
  }
}
