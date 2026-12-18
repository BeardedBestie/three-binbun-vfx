// Base classes shared by every effect. They mirror the two controller scripts
// of the original packs:
//   VFXControllerBB -> OneShotFX  (play / stop a "main" animation)
//   VFXEmitterBB    -> EmitterFX  (emitting on/off with open / close animations)
import * as THREE from 'three';
import { ease } from './curve.js';
import { FXDefaults } from './shader.js';

/** Minimal keyframe clip. Keys are [time, value, transition] like Godot animation tracks. */
export class Clip {
  /**
   * @param {number} length
   * @param {{set:(v:any)=>void, keys:Array<[number, any, number?]>, discrete?:boolean}[]} tracks
   */
  constructor(length, tracks) {
    this.length = length;
    this.tracks = tracks;
  }
  apply(t, prev) {
    for (const tr of this.tracks) {
      const keys = tr.keys;
      if (tr.discrete) {
        for (const k of keys) if (k[0] > prev && k[0] <= t) tr.set(k[1]);
        continue;
      }
      let v;
      if (t <= keys[0][0]) v = keys[0][1];
      else if (t >= keys[keys.length - 1][0]) v = keys[keys.length - 1][1];
      else {
        let i = 0;
        while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
        const a = keys[i];
        const b = keys[i + 1];
        const c = ease((t - a[0]) / (b[0] - a[0]), a[2] ?? 1);
        v = a[1] + (b[1] - a[1]) * c;
      }
      tr.set(v);
    }
  }
}

export class FX extends THREE.Group {
  /**
   * @param {object} [o]
   * @param {number} [o.speedScale]  playback speed of the whole effect
   * @param {number} [o.intensity]   brightness multiplier (defaults to FXDefaults.intensity)
   */
  constructor(o = {}) {
    super();
    this.isFX = true;
    this.speedScale = o.speedScale ?? 1;
    this.materials = [];
    this.emitters = [];
    this.light = null;
    this.lightEnergy = 0;
    this._lightMult = 1;
    this._time = { value: 0 };
    this._intensity = { value: o.intensity ?? FXDefaults.intensity };
    this._geometries = [];
    this._clip = null;
    this._clipTime = 0;
    this._clipEnd = null;
  }

  get intensity() {
    return this._intensity.value;
  }
  set intensity(v) {
    this._intensity.value = v;
  }

  /** Light multiplier animated by the effect (0-1). */
  get lightMult() {
    return this._lightMult;
  }
  set lightMult(v) {
    this._lightMult = v;
    if (this.light) this.light.intensity = this.lightEnergy * v * FXDefaults.lightScale;
  }

  _mat(m) {
    m.uniforms.TIME = this._time;
    m.uniforms.FX_INTENSITY = this._intensity;
    this.materials.push(m);
    return m;
  }

  _geo(g) {
    this._geometries.push(g);
    return g;
  }

  _emitter(e) {
    this.emitters.push(e);
    return e;
  }

  _addLight(color, energy, range = 5) {
    this.light = new THREE.PointLight(color, 0, range, 2);
    this.lightEnergy = energy;
    this.add(this.light);
    this.lightMult = this._lightMult;
    return this.light;
  }

  /** Set a shader uniform on every material of this effect that declares it. */
  setParam(name, value) {
    for (const m of this.materials) {
      const u = m.uniforms[name];
      if (!u) continue;
      if (u.value && u.value.isColor) u.value.copy(value.isColor ? value : new THREE.Color(value));
      else if (u.value && u.value.isVector2 && Array.isArray(value)) u.value.set(value[0], value[1]);
      else if (u.value && u.value.isVector2) u.value.copy(value);
      else u.value = value;
    }
    return this;
  }

  _playClip(clip, onEnd) {
    this._clip = clip;
    this._clipTime = 0;
    this._clipEnd = onEnd || null;
    clip.apply(0, -1);
  }

  /**
   * Call once per frame.
   * @param {number} dt seconds since the last frame
   * @param {THREE.Camera} camera the camera that will render the effect
   */
  update(dt, camera) {
    dt *= this.speedScale;
    this._time.value += dt;
    if (this._clip) {
      const clip = this._clip;
      const prev = this._clipTime;
      this._clipTime += dt;
      clip.apply(Math.min(this._clipTime, clip.length), prev);
      if (this._clipTime >= clip.length && this._clip === clip) {
        this._clip = null;
        const end = this._clipEnd;
        this._clipEnd = null;
        if (end) end();
      }
    }
    this._update(dt, camera);
    this.updateWorldMatrix(true, true);
    for (const e of this.emitters) e.update(dt, camera);
  }

  _update() {}

  /** Free GPU resources and detach from the scene. */
  dispose() {
    this.removeFromParent();
    for (const m of this.materials) m.dispose();
    for (const g of this._geometries) g.dispose();
    for (const e of this.emitters) e.dispose();
    if (this.light) this.light.dispose();
  }
}

/** Plays a fixed-length burst. Emits `finished` and `stopped` events. */
export class OneShotFX extends FX {
  /**
   * @param {object} [o]
   * @param {boolean} [o.loop]        replay forever
   * @param {boolean} [o.autoplay]    start immediately
   * @param {boolean} [o.autoRemove]  remove from the scene and dispose when finished
   */
  constructor(o = {}) {
    super(o);
    this.loop = !!o.loop;
    this.autoRemove = !!o.autoRemove;
    this.playing = false;
    this._main = null;
    this._autoplay = !!o.autoplay;
  }

  play() {
    this.playing = true;
    this._reset();
    this._playClip(this._main, () => {
      this.dispatchEvent({ type: 'finished' });
      if (this.loop) this.play();
      else {
        this.playing = false;
        if (this.autoRemove) this.dispose();
      }
    });
    return this;
  }

  stop() {
    this._clip = null;
    this.playing = false;
    this._reset();
    for (const e of this.emitters) e._alive.fill(0);
    this.dispatchEvent({ type: 'stopped' });
    return this;
  }

  _reset() {}
}

/** A sustained effect that opens and closes. Emits `opened` and `closed`. */
export class EmitterFX extends FX {
  constructor(o = {}) {
    super(o);
    this._emitting = false;
    this._openClip = null;
    this._closeClip = null;
  }

  get emitting() {
    return this._emitting;
  }
  set emitting(v) {
    if (v) this.open();
    else this.close();
  }

  open() {
    if (this._emitting) return this;
    this._emitting = true;
    this._playClip(this._openClip, () => this.dispatchEvent({ type: 'opened' }));
    return this;
  }

  close() {
    if (!this._emitting) return this;
    this._emitting = false;
    this._playClip(this._closeClip, () => this.dispatchEvent({ type: 'closed' }));
    return this;
  }
}

/** Optional helper that owns a set of effects, updates them and drops finished ones. */
export class FXSystem {
  constructor(scene) {
    this.scene = scene;
    this.effects = new Set();
  }
  /** Add a long-lived effect. */
  add(fx, position) {
    if (position) fx.position.copy(position);
    this.scene.add(fx);
    this.effects.add(fx);
    return fx;
  }
  /** Fire-and-forget: play a one-shot at a position and dispose it when it ends. */
  spawn(fx, position) {
    fx.autoRemove = true;
    fx.loop = false;
    this.add(fx, position);
    fx.play();
    return fx;
  }
  remove(fx) {
    this.effects.delete(fx);
    fx.dispose();
  }
  update(dt, camera) {
    for (const fx of this.effects) {
      if (!fx.parent) {
        this.effects.delete(fx);
        continue;
      }
      fx.update(dt, camera);
    }
  }
  dispose() {
    for (const fx of [...this.effects]) fx.dispose();
    this.effects.clear();
  }
}
