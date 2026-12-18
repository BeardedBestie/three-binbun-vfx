// three-binbun-vfx — three.js ports of Binbun3D's free Godot VFX packs. See CREDITS.md.
export { FX, OneShotFX, EmitterFX, FXSystem, Clip } from './core/effect.js';
export { ParticleEmitter } from './core/particles.js';
export { fxMaterial, FXDefaults, toColor } from './core/shader.js';
export { Curve, Gradient, curve, linear, gradient, ease } from './core/curve.js';
export { noiseTexture, disposeNoiseCache, NOISE } from './core/noise.js';
export { cylinderGeometry, sphereGeometry, quadGeometry, groundQuadGeometry } from './core/geometry.js';
export { PALETTES } from './palettes.js';

export { Beam } from './effects/beam.js';
export { Flame, createFireOverlayMaterial, addFireOverlay } from './effects/flame.js';
export { HitEffect, HIT_VARIANTS, SpiralDust, createSpiralDustMaterial } from './effects/hit.js';
export { Projectile, Area, Cast } from './effects/elemental.js';
