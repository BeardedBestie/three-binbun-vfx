// Contact-sheet definitions: one entry per looping demo.
// Each `setup(c)` builds its effects through the small context `c` (see main.js)
// and returns the buttons shown under the cell.
import * as THREE from 'three';
import {
  Beam, Flame, addFireOverlay, HitEffect, SpiralDust, Projectile, Area, Cast, PALETTES,
} from 'three-binbun-vfx';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

function dummy(c, x, z = 0, color = 0x3a3f4b) {
  const m = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.32, 0.9, 6, 16),
    new THREE.MeshStandardMaterial({ color, roughness: 0.85 })
  );
  m.position.set(x, 0.77, z);
  c.scene.add(m);
  return m;
}

function leafTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  g.translate(32, 32);
  g.rotate(-0.5);
  g.fillStyle = '#fff';
  g.beginPath();
  g.moveTo(0, -28);
  g.bezierCurveTo(22, -12, 22, 14, 0, 28);
  g.bezierCurveTo(-22, 14, -22, -12, 0, -28);
  g.fill();
  return new THREE.CanvasTexture(cv);
}

// ------------------------------------------------------------------ Hit FX

const hitCell = (variant, title, desc, period, cam) => ({
  id: variant,
  title,
  tag: 'one-shot · play()',
  desc,
  cam,
  code: `const fx = new HitEffect({ variant: '${variant}', light: true });
fx.position.copy(hitPoint);
scene.add(fx);
fx.play();                       // replay any time
fx.addEventListener('finished', () => fx.dispose());`,
  setup(c) {
    const fx = c.add(new HitEffect({ variant, light: true }), V(0, 1.1, 0));
    c.every(period, () => fx.play());
    return { Play: () => fx.play(), Stop: () => fx.stop() };
  },
});

const HIT = [
  hitCell('hit1', 'Hit 01', 'Light strike: star flash, radial streaks and a soft flare.', 1.2, [V(0, 1.3, 5), V(0, 1.1, 0)]),
  hitCell('hit2', 'Hit 02', 'Sharper strike with falling sparks instead of the flare.', 1.2, [V(0, 1.3, 5), V(0, 1.1, 0)]),
  hitCell('impact1', 'Impact 01', 'Dissolving shock sphere, spikes and slashes thrown outward.', 1.5, [V(0, 1.5, 6.5), V(0, 1.1, 0)]),
  hitCell('impact2', 'Impact 02', 'Slashes curl back in; dense spark burst.', 1.6, [V(0, 1.5, 6.5), V(0, 1.1, 0)]),
  hitCell('bigImpact1', 'Big Impact 01', 'Wide flare first, then a delayed sphere and long slashes.', 1.9, [V(0, 1.6, 8), V(0, 1.1, 0)]),
  hitCell('bigImpact2', 'Big Impact 02', 'Sparks are drawn inward (charge) before the blast.', 1.9, [V(0, 1.6, 8), V(0, 1.1, 0)]),
  {
    id: 'hit-palettes',
    title: 'Palettes',
    tag: 'option · palette',
    desc: 'The same impact recoloured per element. Cycles ice, poison, arcane, holy, blood.',
    cam: [V(0, 1.5, 6.5), V(0, 1.1, 0)],
    code: `import { HitEffect, PALETTES } from 'three-binbun-vfx';

new HitEffect({ variant: 'impact2', palette: 'ice' });
// or explicit colours
new HitEffect({ variant: 'impact2', primaryColor: '#fff',
  secondaryColor: '#4cc3ff', tertiaryColor: '#1a3fb0' });`,
    setup(c) {
      const names = ['ice', 'poison', 'arcane', 'holy', 'blood'];
      let i = 0;
      const fire = () => c.system.spawn(new HitEffect({ variant: 'impact2', palette: names[i++ % names.length], light: true }), V(0, 1.1, 0));
      c.every(1.5, fire);
      return { Next: fire };
    },
  },
  {
    id: 'hit-combo',
    title: 'Combo string',
    tag: 'pattern · FXSystem.spawn()',
    desc: 'Fire-and-forget spawns at hit points: jab, jab, finisher. Each disposes itself when done.',
    cam: [V(2.6, 1.9, 5.6), V(0, 1, 0)],
    code: `const fx = new FXSystem(scene);

function onHit(point, heavy) {
  fx.spawn(new HitEffect({ variant: heavy ? 'bigImpact1' : 'hit1' }), point);
}
// game loop
fx.update(dt, camera);`,
    setup(c) {
      const d = dummy(c, 0);
      const base = d.position.clone();
      let shake = 0;
      const hit = (variant, x, y) => {
        c.system.spawn(new HitEffect({ variant, light: true }), V(x, y, 0.45));
        shake = variant.startsWith('big') ? 0.25 : 0.12;
      };
      const combo = [[0, () => hit('hit1', -0.15, 1.25)], [0.35, () => hit('hit2', 0.15, 0.95)], [0.85, () => hit('bigImpact1', 0, 1.1)]];
      c.sequence(2.8, combo);
      c.onTick((dt) => {
        shake = Math.max(0, shake - dt);
        d.position.set(base.x + (Math.random() - 0.5) * shake * 0.5, base.y, base.z - shake * 0.6);
      });
      return { 'Light hit': () => hit('hit1', 0, 1.2), Finisher: () => hit('bigImpact1', 0, 1.1) };
    },
  },
  {
    id: 'hit-slowmo',
    title: 'Slow motion',
    tag: 'property · speedScale',
    desc: 'Big Impact 02 at 30% speed, handy for reading the timing or for hit-stop.',
    cam: [V(0, 1.6, 8), V(0, 1.1, 0)],
    code: `const fx = new HitEffect({ variant: 'bigImpact2', loop: true });
fx.speedScale = 0.3;   // change at any time
fx.play();`,
    setup(c) {
      const fx = c.add(new HitEffect({ variant: 'bigImpact2', light: true, loop: true, speedScale: 0.3 }), V(0, 1.1, 0));
      fx.play();
      return { '0.3×': () => (fx.speedScale = 0.3), '1×': () => (fx.speedScale = 1), '2×': () => (fx.speedScale = 2) };
    },
  },
  {
    id: 'hit-options',
    title: 'Shape options',
    tag: 'options · hideCore, edgeHardness, flashPinch',
    desc: 'Left: core hidden, soft edges. Right: hard toon edges and pinched slashes.',
    cam: [V(0, 1.5, 8), V(0, 1.1, 0)],
    code: `new HitEffect({ variant: 'impact1', hideCore: true, edgeHardness: 0 });
new HitEffect({ variant: 'impact1', edgeHardness: 1, flashPinch: 1,
  flashNoiseScale: [1.4, 0.2], emission: 1.5 });`,
    setup(c) {
      const a = c.add(new HitEffect({ variant: 'impact1', hideCore: true, edgeHardness: 0 }), V(-1.7, 1.1, 0));
      const b = c.add(new HitEffect({ variant: 'impact1', edgeHardness: 1, flashPinch: 1, flashNoiseScale: [1.4, 0.2], emission: 1.5 }), V(1.7, 1.1, 0));
      const play = () => { a.play(); b.play(); };
      c.every(1.6, play);
      return { Play: play };
    },
  },
  {
    id: 'hit-dust',
    title: 'Spiral dust ring',
    tag: 'bonus material · SpiralDust',
    desc: 'The spiral_dust shader ships in the pack but no scene uses it; here it is as a ground shockwave under an impact.',
    cam: [V(0, 3.2, 6.5), V(0, 0.5, 0)],
    code: `const ring = new SpiralDust({ size: 5, duration: 0.9 });
scene.add(ring);
ring.play();
// or just the material:
createSpiralDustMaterial({ palette: 'ice' });`,
    setup(c) {
      const ring = c.add(new SpiralDust({ size: 5, duration: 0.9 }), V(0, 0, 0));
      const hit = c.add(new HitEffect({ variant: 'impact1', light: true }), V(0, 0.7, 0));
      const play = () => { ring.play(); hit.play(); };
      c.every(1.6, play);
      return { Play: play };
    },
  },
];

// ---------------------------------------------------------------- Flame FX

function logs(c, x = 0, z = 0) {
  const mat = new THREE.MeshStandardMaterial({ color: 0x2a1c14, roughness: 1 });
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.9, 8), mat);
    m.rotation.order = 'YXZ';
    m.rotation.set(Math.PI / 2, (i * Math.PI) / 3, 0);
    m.position.set(x, 0.07, z);
    c.scene.add(m);
  }
}

const FLAME = [
  {
    id: 'flame-steady',
    title: 'Basic fire',
    tag: 'emitter · always on',
    desc: 'Billboarded particles sampling noise in world space, plus a stable core at the root.',
    cam: [V(0, 1.4, 5), V(0, 1, 0)],
    code: `const fire = new Flame({ light: true });
fire.position.set(0, 0.45, 0);
scene.add(fire);
// game loop
fire.update(dt, camera);`,
    setup(c) {
      logs(c);
      const f = c.add(new Flame({ light: true }), V(0, 0.45, 0));
      return { Extinguish: () => f.close(), Ignite: () => f.open() };
    },
  },
  {
    id: 'flame-toggle',
    title: 'Ignite / extinguish',
    tag: 'emitter · open() / close()',
    desc: 'Setting emitting plays the open and close animations (0.4 s in, 0.5 s out) and fades the light.',
    cam: [V(0, 1.4, 5), V(0, 1, 0)],
    code: `const fire = new Flame({ emitting: false, light: true });
fire.open();            // or fire.emitting = true
fire.close();           // or fire.emitting = false
fire.addEventListener('closed', () => {});`,
    setup(c) {
      logs(c);
      const f = c.add(new Flame({ light: true, emitting: false }), V(0, 0.45, 0));
      c.sequence(3.6, [[0.2, () => f.open()], [2.2, () => f.close()]]);
      return { Ignite: () => f.open(), Extinguish: () => f.close() };
    },
  },
  {
    id: 'flame-overlay',
    title: 'Fire overlay',
    tag: 'material · addFireOverlay(mesh)',
    desc: 'A shell material that sets any mesh alight, with flames licking up from upward-facing surfaces.',
    cam: [V(0, 1.8, 5.5), V(0, 1.2, 0)],
    code: `const burning = addFireOverlay(mesh, { palette: 'ember' });
// game loop
burning.update(dt);
// later
burning.dispose();`,
    setup(c) {
      const mesh = new THREE.Mesh(
        new THREE.TorusKnotGeometry(0.62, 0.24, 160, 24),
        new THREE.MeshStandardMaterial({ color: 0x4a4038, roughness: 0.7 })
      );
      mesh.position.y = 1.3;
      c.scene.add(mesh);
      const light = new THREE.PointLight(0xffb74a, 6, 6);
      light.position.set(0, 2.4, 1);
      c.scene.add(light);
      let burning = addFireOverlay(mesh);
      c.onTick((dt) => {
        mesh.rotation.y += dt * 0.5;
        if (burning) burning.update(dt);
        light.visible = !!burning;
      });
      return {
        Douse: () => { if (burning) { burning.dispose(); burning = null; } },
        Ignite: () => { if (!burning) burning = addFireOverlay(mesh); },
      };
    },
  },
  {
    id: 'flame-palettes',
    title: 'Palettes',
    tag: 'option · palette',
    desc: 'Ice, poison and arcane flames from the built-in palette table.',
    cam: [V(0, 1.4, 6.5), V(0, 1, 0)],
    code: `new Flame({ palette: 'ice' });
new Flame({ palette: 'poison' });
new Flame({ primaryColor: '#f6dcff', secondaryColor: '#b04cff' });`,
    setup(c) {
      ['ice', 'poison', 'arcane'].forEach((p, i) => {
        logs(c, (i - 1) * 1.8);
        c.add(new Flame({ palette: p, light: true, lightEnergy: 3 }), V((i - 1) * 1.8, 0.45, 0));
      });
      return {};
    },
  },
  {
    id: 'flame-size',
    title: 'Torch to bonfire',
    tag: 'options · flameScale, lifetime',
    desc: 'flameScale sets quad size; lifetime sets how high the flames climb.',
    cam: [V(0, 1.9, 7.5), V(0, 1.4, 0)],
    code: `// torch
new Flame({ flameScale: [0.45, 0.45], lifetime: 0.55, particlesAmount: 16 });
// bonfire
new Flame({ flameScale: [2.2, 2.2], lifetime: 1.6, noiseScale: [0.6, 0.6] });`,
    setup(c) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.3, 8), new THREE.MeshStandardMaterial({ color: 0x2a1c14 }));
      pole.position.set(-2, 0.65, 0);
      c.scene.add(pole);
      c.add(new Flame({ flameScale: [0.45, 0.45], lifetime: 0.55, particlesAmount: 16, light: true, lightEnergy: 2 }), V(-2, 1.45, 0));
      logs(c, 1);
      c.add(new Flame({ flameScale: [2.2, 2.2], lifetime: 1.6, noiseScale: [0.6, 0.6], light: true, lightEnergy: 8 }), V(1, 0.9, 0));
      return {};
    },
  },
  {
    id: 'flame-style',
    title: 'Edge and wobble',
    tag: 'options · edgeHardness, wobbleAmount, flameDensity',
    desc: 'Left to right: soft painterly edges, default, hard toon edges with strong wobble.',
    cam: [V(0, 1.4, 6.5), V(0, 1, 0)],
    code: `new Flame({ edgeHardness: 0.15, flameDensity: 0.3 });
new Flame();
new Flame({ edgeHardness: 1, wobbleAmount: 1, flameDensity: 0.8 });`,
    setup(c) {
      c.add(new Flame({ edgeHardness: 0.15, flameDensity: 0.3 }), V(-1.8, 0.45, 0));
      c.add(new Flame(), V(0, 0.45, 0));
      c.add(new Flame({ edgeHardness: 1, wobbleAmount: 1, flameDensity: 0.8 }), V(1.8, 0.45, 0));
      return {};
    },
  },
  {
    id: 'flame-moving',
    title: 'Carried torch',
    tag: 'behaviour · world-space particles',
    desc: 'Parent a flame to anything that moves. Particles stay in the world, so the fire trails behind.',
    cam: [V(0, 2.6, 7), V(0, 1, 0)],
    code: `const torch = new Flame({ flameScale: [0.6, 0.6], lifetime: 0.7 });
hand.add(torch);          // follows the hand
torch.update(dt, camera); // trail is automatic`,
    setup(c) {
      const hand = new THREE.Group();
      c.scene.add(hand);
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.7, 8), new THREE.MeshStandardMaterial({ color: 0x2a1c14 }));
      stick.position.y = -0.45;
      hand.add(stick);
      const f = new Flame({ flameScale: [0.6, 0.6], lifetime: 0.7, light: true, lightEnergy: 4 });
      hand.add(f);
      c.track(f);
      c.onTick((dt, t) => hand.position.set(Math.cos(t * 1.6) * 2, 1.2 + Math.sin(t * 3.2) * 0.15, Math.sin(t * 1.6) * 1.2));
      return {};
    },
  },
];

// ---------------------------------------------------------------- Beam VFX

const beamAt = (c, opts, y = 1.1, x = -2.6) => {
  const b = c.add(new Beam(opts), V(x, y, 0));
  b.rotation.y = -Math.PI / 2; // -Z -> +X
  return b;
};

const BEAM = [
  {
    id: 'beam-sustained',
    title: 'Sustained beam',
    tag: 'property · openAmount = 1',
    desc: 'The original greyscale defaults: bright core, scrolling outer energy, muzzle flare and impact sparks.',
    cam: [V(0, 1.8, 7), V(0, 1.1, 0)],
    code: `const beam = new Beam({ length: 5 });
beam.position.copy(muzzle);
scene.add(beam);          // fires along local -Z
beam.update(dt, camera);`,
    setup(c) {
      const b = beamAt(c, { length: 5.2 });
      return { Close: () => b.close(), Open: () => b.open() };
    },
  },
  {
    id: 'beam-fire',
    title: 'Charge and fire',
    tag: 'helper · fire(hold)',
    desc: 'fire() tweens openAmount up, holds, then closes. The start ball flashes while opening, as in the Godot controller.',
    cam: [V(0, 1.8, 7), V(0, 1.1, 0)],
    code: `const beam = new Beam({ palette: 'arcane', openAmount: 0, light: true });
beam.fire(0.8);           // open → hold 0.8 s → close
beam.addEventListener('finished', () => {});`,
    setup(c) {
      const b = beamAt(c, { palette: 'arcane', openAmount: 0, length: 5.2, light: true });
      c.every(2.2, () => b.fire(0.8), 0.3);
      return { Fire: () => b.fire(0.8) };
    },
  },
  {
    id: 'beam-track',
    title: 'Track a target',
    tag: 'method · setTarget(object)',
    desc: 'Give it a Vector3 or an Object3D; length and aim follow every frame.',
    cam: [V(0, 2.4, 8), V(0, 1.3, 0)],
    code: `beam.setTarget(enemy);          // Object3D
beam.setTarget(hit.point);      // or a world position
beam.setTarget(null);           // back to straight ahead`,
    setup(c) {
      const target = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1), new THREE.MeshStandardMaterial({ color: 0x556070, roughness: 0.6, flatShading: true }));
      c.scene.add(target);
      const b = c.add(new Beam({ palette: 'ice', light: true }), V(-2.8, 1.2, 0));
      b.setTarget(target);
      c.onTick((dt, t) => target.position.set(1.6 + Math.cos(t * 0.9) * 1.4, 1.4 + Math.sin(t * 1.7) * 0.9, Math.sin(t * 0.9) * 2));
      return { Track: () => b.setTarget(target), Release: () => b.setTarget(null) };
    },
  },
  {
    id: 'beam-palettes',
    title: 'Palettes',
    tag: 'option · palette',
    desc: 'Fire, poison and shadow. Three colours drive every layer: core, outer energy, flare and particles.',
    cam: [V(0, 1.8, 8), V(0, 1.4, 0)],
    code: `new Beam({ palette: 'fire' });
new Beam({ primaryColor: '#eaff8a', secondaryColor: '#58d61f',
  tertiaryColor: '#0f5a1c' });`,
    setup(c) {
      ['fire', 'poison', 'shadow'].forEach((p, i) => beamAt(c, { palette: p, beamRadius: 0.13, startRadius: 0.22, length: 5.2 }, 0.5 + i * 0.95));
      return {};
    },
  },
  {
    id: 'beam-pulse',
    title: 'Pulse and twist',
    tag: 'options · pulseStrength, noiseTwist, edgeSoftness',
    desc: 'A travelling bulge along the beam and a spiralling noise pattern with soft edges.',
    cam: [V(0, 1.8, 7), V(0, 1.1, 0)],
    code: `new Beam({ palette: 'holy', pulseStrength: 0.05, pulseFrequency: 30,
  pulseSpeed: 30, noiseTwist: 3, edgeSoftness: 1 });`,
    setup(c) {
      beamAt(c, { palette: 'holy', pulseStrength: 0.05, noiseTwist: 3, edgeSoftness: 1, length: 5.2 });
      return {};
    },
  },
  {
    id: 'beam-size',
    title: 'Needle to cannon',
    tag: 'options · beamRadius, startRadius, enableEnd',
    desc: 'Top: thin ray with no impact cap. Bottom: wide cannon with a big muzzle flare.',
    cam: [V(0, 1.9, 8.5), V(0, 1.4, 0)],
    code: `new Beam({ beamRadius: 0.05, startRadius: 0.12, enableEnd: false,
  startAmount: 16 });
new Beam({ beamRadius: 0.45, startRadius: 0.6, startFlare: 0.5 });`,
    setup(c) {
      beamAt(c, { palette: 'blood', beamRadius: 0.05, startRadius: 0.12, enableEnd: false, startAmount: 16, length: 5.2 }, 2.4);
      beamAt(c, { palette: 'storm', beamRadius: 0.45, startRadius: 0.6, startFlare: 0.5, length: 5.2 }, 1);
      return {};
    },
  },
  {
    id: 'beam-sweep',
    title: 'Sweep',
    tag: 'behaviour · rotate the effect',
    desc: 'It is an ordinary Object3D: rotate it, parent it to a turret or a staff tip.',
    cam: [V(0, 4.5, 7), V(0, 0.8, 0)],
    code: `turret.add(beam);
turret.rotation.y += dt;    // beam follows`,
    setup(c) {
      const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 0.9, 12), new THREE.MeshStandardMaterial({ color: 0x3a3f4b, roughness: 0.8 }));
      turret.position.y = 0.45;
      c.scene.add(turret);
      const b = new Beam({ palette: 'fire', length: 3.6, beamRadius: 0.12, startRadius: 0.2, light: true });
      b.position.y = 0.55;
      turret.add(b);
      c.track(b);
      c.onTick((dt) => (turret.rotation.y += dt * 0.9));
      return {};
    },
  },
  {
    id: 'beam-scrub',
    title: 'Manual scrub',
    tag: 'property · openAmount 0 → 1',
    desc: 'Drive openAmount yourself, from a charge meter, an animation track or input pressure.',
    cam: [V(0, 1.8, 7), V(0, 1.1, 0)],
    code: `beam.openAmount = chargeMeter;   // 0..1, every frame`,
    setup(c) {
      const b = beamAt(c, { palette: 'nature', openAmount: 0, length: 5.2 });
      c.onTick((dt, t) => {
        const k = (t % 3) / 3;
        b.openAmount = Math.min(1, Math.max(0, k < 0.5 ? k * 2.4 : (1 - k) * 2.4));
      });
      return {};
    },
  },
];

// --------------------------------------------------------- Elemental Magic

const ELEMENTAL = [
  {
    id: 'el-projectile',
    title: 'Fire projectile',
    tag: 'emitter · flies along +X',
    desc: 'Two flame cores, a noise tail, spiral streaks and world-space sparks left behind.',
    cam: [V(0, 1.6, 7), V(0, 1.2, 0)],
    code: `const bolt = new Projectile({ light: true });
bolt.position.copy(staffTip);
bolt.launch(direction, 12);   // aims +X along direction, moves each update
scene.add(bolt);`,
    setup(c) {
      const p = c.add(new Projectile({ light: true }), V(-5, 1.2, 0));
      p.velocity.set(4.5, 0, 0);
      c.onTick(() => { if (p.position.x > 6) p.position.x = -6; });
      return {};
    },
  },
  {
    id: 'el-projectile-toggle',
    title: 'Open / close',
    tag: 'emitter · open() / close()',
    desc: 'Each layer grows on its own curve over 0.5 s; close before disposing for a clean fizzle.',
    cam: [V(-0.8, 1.5, 5.5), V(-0.8, 1.2, 0)],
    code: `bolt.close();
bolt.addEventListener('closed', () => bolt.dispose());`,
    setup(c) {
      const p = c.add(new Projectile({ light: true, emitting: false }), V(0.6, 1.2, 0));
      c.sequence(3.2, [[0.2, () => p.open()], [2, () => p.close()]]);
      return { Open: () => p.open(), Close: () => p.close() };
    },
  },
  {
    id: 'el-area',
    title: 'Fire area',
    tag: 'emitter · open() / close()',
    desc: 'Ground ring, two flame walls and rising embers. Use it for auras, traps and burning ground.',
    cam: [V(0, 3.4, 7), V(0, 0.8, 0)],
    code: `const zone = new Area({ areaRadius: 1.4, light: true });
zone.position.copy(groundPoint);
scene.add(zone);
setTimeout(() => zone.close(), 4000);`,
    setup(c) {
      const a = c.add(new Area({ light: true, emitting: false }), V(0, 0, 0));
      c.sequence(4.4, [[0.2, () => a.open()], [3, () => a.close()]]);
      return { Open: () => a.open(), Close: () => a.close() };
    },
  },
  {
    id: 'el-cast',
    title: 'Fire cast',
    tag: 'one-shot · play()',
    desc: 'A 0.8 s muzzle burst of three nested flares, pointing along +X.',
    cam: [V(2.2, 1.8, 6.5), V(1.4, 1.2, 0)],
    code: `const cast = new Cast({ autoRemove: true });
cast.position.copy(staffTip);
cast.pointAlong(direction);
scene.add(cast);
cast.play();`,
    setup(c) {
      dummy(c, -0.5);
      const k = c.add(new Cast({ light: true }), V(0, 1.2, 0));
      c.every(1.5, () => k.play());
      return { Play: () => k.play() };
    },
  },
  {
    id: 'el-spell',
    title: 'Full spell',
    tag: 'pattern · cast → projectile → impact + area',
    desc: 'All four packs chained: cast burst, travelling bolt, big impact on arrival and burning ground.',
    cam: [V(0, 3, 9.5), V(0, 1, 0)],
    code: `fx.spawn(new Cast().pointAlong(dir), from);
const bolt = fx.add(new Projectile(), from).launch(dir, 9);
// on arrival
bolt.close();
fx.spawn(new HitEffect({ variant: 'bigImpact1', palette: 'fire' }), to);
const zone = fx.add(new Area(), groundBelow(to));`,
    setup(c) {
      dummy(c, -3.6);
      const victim = dummy(c, 3.4, 0, 0x4b3a3a);
      const zone = c.add(new Area({ areaRadius: 1.1, light: true, emitting: false }), V(3.4, 0, 0));
      let bolt = null;
      const castIt = () => {
        c.system.spawn(new Cast({ light: true }), V(-3.1, 1.2, 0));
        if (bolt) bolt.dispose();
        bolt = c.add(new Projectile({ light: true }), V(-2.8, 1.2, 0));
        bolt.velocity.set(9, 0, 0);
      };
      c.sequence(5, [[0.3, castIt], [3.4, () => zone.close()]]);
      c.onTick(() => {
        if (bolt && bolt.velocity.x > 0 && bolt.position.x >= 3) {
          bolt.velocity.set(0, 0, 0);
          bolt.close();
          c.system.spawn(new HitEffect({ variant: 'bigImpact1', palette: 'fire', light: true }), V(3.2, 1.1, 0.3));
          zone.open();
        }
        victim.rotation.z = zone.emitting ? Math.sin(performance.now() / 40) * 0.03 : 0;
      });
      return { Cast: castIt };
    },
  },
  {
    id: 'el-palettes',
    title: 'Palettes',
    tag: 'option · palette',
    desc: 'Ice, poison and arcane bolts. Three colours recolour every layer and the sparks.',
    cam: [V(-0.8, 1.6, 7), V(-0.8, 1.4, 0)],
    code: `new Projectile({ palette: 'ice' });
new Area({ palette: 'poison' });
new Cast({ palette: 'arcane' });`,
    setup(c) {
      ['ice', 'poison', 'arcane'].forEach((p, i) => c.add(new Projectile({ palette: p }), V(0.8, 0.5 + i * 0.95, 0)));
      return {};
    },
  },
  {
    id: 'el-toon',
    title: 'Hard edges',
    tag: 'option · edgeHardness: 1',
    desc: 'The same effects with banded colour and crisp alpha, for cel-shaded games.',
    cam: [V(0, 3, 7.5), V(0, 1, 0)],
    code: `new Projectile({ edgeHardness: 1, edgePosition: 0.3 });
new Area({ edgeHardness: 1 });`,
    setup(c) {
      c.add(new Projectile({ edgeHardness: 1, edgePosition: 0.3 }), V(1.2, 2.2, 0));
      c.add(new Area({ edgeHardness: 1 }), V(0, 0, 0));
      return {};
    },
  },
  {
    id: 'el-nature',
    title: 'Icon particles',
    tag: 'options · iconTexture, steppedAnimation',
    desc: 'Swap the spark blobs for any alpha texture (leaves here) and step the flame animation to 8 fps.',
    cam: [V(0, 3.4, 7), V(0, 0.8, 0)],
    code: `new Area({ palette: 'nature', iconTexture: leafTexture,
  steppedAnimation: 1, animationSteps: 8 });`,
    setup(c) {
      const a = c.add(new Area({ palette: 'nature', iconTexture: leafTexture(), steppedAnimation: 1, animationSteps: 8, light: true }), V(0, 0, 0));
      return { Open: () => a.open(), Close: () => a.close() };
    },
  },
  {
    id: 'el-volley',
    title: 'Aimed volley',
    tag: 'method · launch(direction, speed)',
    desc: 'Five bolts fanned out with launch(); each closes at range and is disposed.',
    cam: [V(0, 6.5, 7.5), V(0, 0.6, -0.5)],
    code: `for (const dir of fan) {
  const bolt = fx.add(new Projectile({ palette: 'arcane' }), origin);
  bolt.launch(dir, 7);
}`,
    setup(c) {
      dummy(c, 0, 2.6);
      let bolts = [];
      const volley = () => {
        for (let i = -2; i <= 2; i++) {
          const a = i * 0.32;
          const b = c.add(new Projectile({ palette: 'arcane', particlesAmount: 32 }), V(0, 1.1, 2.2));
          b.launch(V(Math.sin(a), 0, -Math.cos(a)), 7);
          bolts.push(b);
        }
      };
      c.every(2.6, volley);
      c.onTick(() => {
        for (const b of bolts) {
          if (b.emitting && b.position.z < -3.6) {
            b.velocity.multiplyScalar(0.25);
            b.close();
            b.addEventListener('closed', () => c.remove(b));
          }
        }
        bolts = bolts.filter((b) => b.parent);
      });
      return { Fire: volley };
    },
  },
];

export const TABS = [
  { id: 'hit', label: 'Hit FX', source: 'Stylized Hit FX', cells: HIT },
  { id: 'flame', label: 'Flame FX', source: 'Stylized Flame FX', cells: FLAME },
  { id: 'beam', label: 'Beam VFX', source: 'Godot Beam VFX', cells: BEAM },
  { id: 'elemental', label: 'Elemental Magic', source: 'Elemental Magic FX', cells: ELEMENTAL },
];

export { PALETTES };
