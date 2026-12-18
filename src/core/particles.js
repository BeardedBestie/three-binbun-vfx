// A small CPU particle emitter modelled on Godot's GPUParticles3D +
// ParticleProcessMaterial. Particle counts in these effects are tiny (1-64),
// so simulating on the CPU and drawing one InstancedMesh is cheap and keeps
// the behaviour (damping, radial pull, curves, draw-time alignment) faithful.
import * as THREE from 'three';

const _m = new THREE.Matrix4();
const _inv = new THREE.Matrix4();
const _camX = new THREE.Vector3();
const _camY = new THREE.Vector3();
const _camZ = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _p = new THREE.Vector3();
const _d = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _rgb = [1, 1, 1];
const UP = new THREE.Vector3(0, 1, 0);
const rand = (a, b) => a + Math.random() * (b - a);
const range = (v, d) => (Array.isArray(v) ? v : v === undefined ? [d, d] : [v, v]);

/**
 * @typedef {object} ProcessOptions
 * @property {{type:'point'}|{type:'sphere',radius:number,scale?:number[]}|{type:'ring',radius:number,height?:number}} [shape]
 * @property {number[]} [direction]      default [1, 0, 0]
 * @property {number} [spread]           degrees, 180 = every direction
 * @property {number|number[]} [velocity]  initial speed or [min, max]
 * @property {number[]} [gravity]
 * @property {number|number[]} [damping]
 * @property {number|number[]} [radialAccel]
 * @property {Curve} [radialAccelCurve]
 * @property {number|number[]} [tangentialAccel]
 * @property {number|number[]} [orbit]   revolutions/sec around local Z (localCoords only)
 * @property {number|number[]} [angle]   degrees
 * @property {number|number[]} [scale]
 * @property {Curve|Curve[]} [scaleCurve]  one curve, or [x, y, z]
 * @property {Curve} [alphaCurve]
 * @property {Gradient} [colorRamp]
 * @property {number} [velocityLimit]
 * @property {boolean} [alignY]          particle_flag_align_y
 */

export class ParticleEmitter extends THREE.InstancedMesh {
  /**
   * @param {THREE.BufferGeometry} geometry
   * @param {THREE.Material} material  built with fxMaterial({ instanced: true })
   * @param {object} o
   * @param {number} [o.amount]
   * @param {number} [o.lifetime]
   * @param {boolean} [o.oneShot]
   * @param {number} [o.explosiveness]
   * @param {boolean} [o.localCoords]
   * @param {'none'|'billboard'|'velocity'|'billboardVelocity'} [o.align]  Godot transform_align
   * @param {ProcessOptions} [o.process]
   */
  constructor(geometry, material, o = {}) {
    const amount = o.amount ?? 8;
    const geo = geometry.clone();
    super(geo, material, amount);
    this.amount = amount;
    this.lifetime = o.lifetime ?? 1;
    this.oneShot = !!o.oneShot;
    this.explosiveness = o.explosiveness ?? 0;
    this.localCoords = !!o.localCoords;
    this.align = o.align || 'none';
    this.process = o.process || {};
    this.frustumCulled = false;
    this.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const n = amount;
    this._pos = new Float32Array(n * 3);
    this._vel = new Float32Array(n * 3);
    this._org = new Float32Array(n * 3);
    this._age = new Float32Array(n);
    this._alive = new Uint8Array(n);
    this._scale = new Float32Array(n);
    this._angle = new Float32Array(n);
    this._damp = new Float32Array(n);
    this._radial = new Float32Array(n);
    this._tang = new Float32Array(n);
    this._orbit = new Float32Array(n);
    this._next = new Float64Array(n);
    this._ws = new Float32Array(n).fill(1);

    this._color = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    this._color.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aColor', this._color);
    const ids = new Float32Array(n);
    for (let i = 0; i < n; i++) ids[i] = i;
    geo.setAttribute('aId', new THREE.InstancedBufferAttribute(ids, 1));

    this._clock = 0;
    this._emitting = false;
    this._zero();
    if (o.emitting) this.emitting = true;
  }

  get emitting() {
    return this._emitting;
  }
  set emitting(v) {
    v = !!v;
    if (v && this.oneShot) this.restart();
    else if (v && !this._emitting) this._schedule(false);
    this._emitting = v;
  }

  /** Kill everything and start a fresh emission cycle. */
  restart() {
    this._alive.fill(0);
    this._schedule(true);
    this._emitting = true;
  }

  /** True while any particle is still on screen. */
  get alive() {
    for (let i = 0; i < this.amount; i++) if (this._alive[i]) return true;
    return false;
  }

  _schedule(resetClock) {
    if (resetClock) this._clock = 0;
    const L = this.lifetime;
    for (let i = 0; i < this.amount; i++) {
      this._next[i] = this._clock + (i / this.amount) * L * (1 - this.explosiveness);
    }
  }

  _zero() {
    _m.makeScale(0, 0, 0);
    for (let i = 0; i < this.amount; i++) this.setMatrixAt(i, _m);
    this.instanceMatrix.needsUpdate = true;
  }

  // World-space emitters ignore their parent's transform when drawing.
  updateMatrixWorld(force) {
    if (this.localCoords) return super.updateMatrixWorld(force);
    this.matrixWorld.identity();
    this.matrixWorldNeedsUpdate = false;
  }
  updateWorldMatrix(updateParents, updateChildren) {
    if (this.localCoords) return super.updateWorldMatrix(updateParents, updateChildren);
    this.matrixWorld.identity();
  }

  _spawn(i, age, em, s) {
    const pr = this.process;
    const shape = pr.shape;
    _p.set(0, 0, 0);
    if (shape && shape.type === 'sphere') {
      // uniform point in a ball
      do _p.set(rand(-1, 1), rand(-1, 1), rand(-1, 1));
      while (_p.lengthSq() > 1);
      _p.multiplyScalar(shape.radius);
      if (shape.scale) _p.set(_p.x * shape.scale[0], _p.y * shape.scale[1], _p.z * shape.scale[2]);
    } else if (shape && shape.type === 'ring') {
      const a = Math.random() * Math.PI * 2;
      _p.set(Math.cos(a) * shape.radius, rand(-0.5, 0.5) * (shape.height || 0), Math.sin(a) * shape.radius);
    }
    // direction within the spread cone
    const dir = pr.direction || [1, 0, 0];
    const spread = pr.spread ?? 45;
    if (spread >= 180) {
      const z = rand(-1, 1);
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      _d.set(r * Math.cos(a), r * Math.sin(a), z);
    } else {
      const cosMax = Math.cos((spread * Math.PI) / 180);
      const z = rand(cosMax, 1);
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.max(0, 1 - z * z));
      _d.set(r * Math.cos(a), r * Math.sin(a), z);
      _x.set(dir[0], dir[1], dir[2]).normalize();
      _q.setFromUnitVectors(_z.set(0, 0, 1), _x);
      _d.applyQuaternion(_q);
    }
    const [v0, v1] = range(pr.velocity, 0);
    _d.multiplyScalar(rand(v0, v1) * s);
    const o3 = i * 3;
    if (em) {
      // world-space: push the spawn point and velocity through the emitter transform
      this._org[o3] = em.elements[12];
      this._org[o3 + 1] = em.elements[13];
      this._org[o3 + 2] = em.elements[14];
      _p.applyMatrix4(em);
      const speed = _d.length();
      _d.transformDirection(em).multiplyScalar(speed);
    } else {
      this._org[o3] = this._org[o3 + 1] = this._org[o3 + 2] = 0;
    }
    this._pos[o3] = _p.x;
    this._pos[o3 + 1] = _p.y;
    this._pos[o3 + 2] = _p.z;
    this._vel[o3] = _d.x;
    this._vel[o3 + 1] = _d.y;
    this._vel[o3 + 2] = _d.z;
    this._age[i] = age;
    this._alive[i] = 1;
    this._ws[i] = s;
    const [s0, s1] = range(pr.scale, 1);
    this._scale[i] = rand(s0, s1);
    const [a0, a1] = range(pr.angle, 0);
    this._angle[i] = (rand(a0, a1) * Math.PI) / 180;
    const [d0, d1] = range(pr.damping, 0);
    this._damp[i] = rand(d0, d1);
    const [r0, r1] = range(pr.radialAccel, 0);
    this._radial[i] = rand(r0, r1);
    const [t0, t1] = range(pr.tangentialAccel, 0);
    this._tang[i] = rand(t0, t1);
    const [b0, b1] = range(pr.orbit, 0);
    this._orbit[i] = rand(b0, b1);
  }

  /**
   * Advance the simulation and rebuild instance transforms.
   * @param {number} dt seconds
   * @param {THREE.Camera} camera needed for billboard alignment
   */
  update(dt, camera) {
    const pr = this.process;
    const L = this.lifetime;
    const n = this.amount;
    let em = null;
    let s = 1;
    if (!this.localCoords) {
      this.updateMatrix();
      em = _m.copy(this.matrix);
      if (this.parent) em.premultiply(this.parent.matrixWorld);
      s = em.getMaxScaleOnAxis();
    }

    // emission
    this._clock += dt;
    let pending = false;
    for (let i = 0; i < n; i++) {
      if (this._clock >= this._next[i]) {
        const late = this._clock - this._next[i];
        if (this._emitting && late < L) this._spawn(i, late, em, s);
        this._next[i] = this.oneShot ? Infinity : this._next[i] + L * Math.max(1, Math.ceil(late / L));
      }
      if (this._next[i] !== Infinity) pending = true;
    }
    if (this.oneShot && !pending) this._emitting = false;

    // camera basis in simulation space
    if (camera) {
      const e = camera.matrixWorld.elements;
      _camX.set(e[0], e[1], e[2]);
      _camY.set(e[4], e[5], e[6]);
      _camZ.set(e[8], e[9], e[10]);
      if (this.localCoords) {
        _inv.copy(this.matrixWorld).invert();
        _camX.transformDirection(_inv);
        _camY.transformDirection(_inv);
        _camZ.transformDirection(_inv);
      }
    }

    const g = pr.gravity || [0, -9.8, 0];
    const pos = this._pos;
    const vel = this._vel;
    const org = this._org;
    const col = this._color.array;
    const out = this.instanceMatrix.array;
    const sc = pr.scaleCurve;
    const xyz = Array.isArray(sc);

    for (let i = 0; i < n; i++) {
      const o3 = i * 3;
      const o16 = i * 16;
      if (this._alive[i]) {
        this._age[i] += dt;
        if (this._age[i] >= L) this._alive[i] = 0;
      }
      if (!this._alive[i]) {
        for (let k = 0; k < 16; k++) out[o16 + k] = 0;
        out[o16 + 15] = 1;
        col[i * 4 + 3] = 0;
        continue;
      }
      const t = this._age[i] / L;
      const ws = this._ws[i];
      let vx = vel[o3] + g[0] * ws * dt;
      let vy = vel[o3 + 1] + g[1] * ws * dt;
      let vz = vel[o3 + 2] + g[2] * ws * dt;
      let rx = pos[o3] - org[o3];
      let ry = pos[o3 + 1] - org[o3 + 1];
      let rz = pos[o3 + 2] - org[o3 + 2];
      const rl = Math.hypot(rx, ry, rz);
      if (rl > 1e-5 && (this._radial[i] !== 0 || this._tang[i] !== 0)) {
        const k = (this._radial[i] * (pr.radialAccelCurve ? pr.radialAccelCurve.sample(t) : 1) * ws * dt) / rl;
        vx += rx * k;
        vy += ry * k;
        vz += rz * k;
        if (this._tang[i] !== 0) {
          _x.set(rx, ry, rz).cross(UP);
          const tl = _x.length();
          if (tl > 1e-5) {
            const kt = (this._tang[i] * ws * dt) / tl;
            vx += _x.x * kt;
            vy += _x.y * kt;
            vz += _x.z * kt;
          }
        }
      }
      let sp = Math.hypot(vx, vy, vz);
      if (this._damp[i] > 0 && sp > 0) {
        const ns = Math.max(0, sp - this._damp[i] * ws * dt);
        const k = ns / sp;
        vx *= k;
        vy *= k;
        vz *= k;
        sp = ns;
      }
      if (pr.velocityLimit !== undefined && sp > pr.velocityLimit * ws) {
        const k = (pr.velocityLimit * ws) / sp;
        vx *= k;
        vy *= k;
        vz *= k;
        sp = pr.velocityLimit * ws;
      }
      if (this._orbit[i] !== 0 && this.localCoords) {
        const a = this._orbit[i] * Math.PI * 2 * dt;
        const c = Math.cos(a);
        const sn = Math.sin(a);
        const nx = rx * c - ry * sn;
        const nyy = rx * sn + ry * c;
        pos[o3] += nx - rx;
        pos[o3 + 1] += nyy - ry;
      }
      pos[o3] += vx * dt;
      pos[o3 + 1] += vy * dt;
      pos[o3 + 2] += vz * dt;
      vel[o3] = vx;
      vel[o3 + 1] = vy;
      vel[o3 + 2] = vz;

      // basis
      const ang = this._angle[i];
      _x.set(Math.cos(ang), 0, -Math.sin(ang));
      _y.set(0, 1, 0);
      _z.set(Math.sin(ang), 0, Math.cos(ang));
      const align = this.align;
      if (align === 'billboard' && camera) {
        _x.copy(_camX);
        _y.copy(_camY);
        _z.copy(_camZ);
      } else if (align === 'billboardVelocity' && camera) {
        _z.copy(_camZ);
        _y.set(vx, vy, vz).addScaledVector(_camZ, -(vx * _camZ.x + vy * _camZ.y + vz * _camZ.z));
        if (_y.lengthSq() < 1e-10) _y.copy(_camY);
        _y.normalize();
        _x.crossVectors(_y, _z).normalize();
      } else if ((align === 'velocity' || pr.alignY) && sp > 1e-6) {
        _y.set(vx / sp, vy / sp, vz / sp);
        _x.crossVectors(_y, _z);
        if (_x.lengthSq() < 1e-8) _x.crossVectors(_y, _d.set(1, 0, 0));
        _x.normalize();
        _z.crossVectors(_x, _y);
      }
      let sx = this._scale[i] * ws;
      let sy = sx;
      let sz = sx;
      if (xyz) {
        sx *= sc[0].sample(t);
        sy *= sc[1].sample(t);
        sz *= sc[2].sample(t);
      } else if (sc) {
        const k = sc.sample(t);
        sx *= k;
        sy *= k;
        sz *= k;
      }
      out[o16] = _x.x * sx;
      out[o16 + 1] = _x.y * sx;
      out[o16 + 2] = _x.z * sx;
      out[o16 + 3] = 0;
      out[o16 + 4] = _y.x * sy;
      out[o16 + 5] = _y.y * sy;
      out[o16 + 6] = _y.z * sy;
      out[o16 + 7] = 0;
      out[o16 + 8] = _z.x * sz;
      out[o16 + 9] = _z.y * sz;
      out[o16 + 10] = _z.z * sz;
      out[o16 + 11] = 0;
      out[o16 + 12] = pos[o3];
      out[o16 + 13] = pos[o3 + 1];
      out[o16 + 14] = pos[o3 + 2];
      out[o16 + 15] = 1;

      if (pr.colorRamp) pr.colorRamp.sample(t, _rgb);
      else _rgb[0] = _rgb[1] = _rgb[2] = 1;
      const o4 = i * 4;
      col[o4] = _rgb[0];
      col[o4 + 1] = _rgb[1];
      col[o4 + 2] = _rgb[2];
      col[o4 + 3] = pr.alphaCurve ? pr.alphaCurve.sample(t) : 1;
    }
    this.instanceMatrix.needsUpdate = true;
    this._color.needsUpdate = true;
  }

  dispose() {
    this.geometry.dispose();
    super.dispose();
  }
}
