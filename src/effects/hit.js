// Stylized Hit FX — port of BinbunVFX Vol.2 "StylizedHitFX": six one-shot
// effects (hit 01/02, impact 01/02, big impact 01/02), VFXImpactBB.gd and the
// glow / streaks / flare / four_point_star / impact_* / spiral_dust shaders.
import * as THREE from 'three';
import { OneShotFX, Clip } from '../core/effect.js';
import { fxMaterial, toColor } from '../core/shader.js';
import { quadGeometry, sphereGeometry, groundQuadGeometry } from '../core/geometry.js';
import { ParticleEmitter } from '../core/particles.js';
import { curve, gradient } from '../core/curve.js';
import { NOISE } from '../core/noise.js';
import { resolveColors } from '../palettes.js';

const SIG = `in vec2 UV, in vec4 COLOR, in float ID, in vec3 NORMAL, in vec3 VIEW, in bool FRONT_FACING, out vec3 ALBEDO, out float ALPHA`;
const COLORS = `uniform vec3 primary_color; uniform vec3 secondary_color; uniform float emission; uniform float emission_mult;`;
const EDGE = /* glsl */ `
  float l_edge = mix(0.0, edge_position, edge_hardness);
  float r_edge = mix(1.0, edge_position + 0.01, edge_hardness);
`;

// ---------------------------------------------------------------- materials

const glowMaterial = (u, instanced) =>
  fxMaterial({
    name: 'hit_glow',
    instanced,
    blend: 'add',
    uniforms: u,
    common: COLORS,
    fragment: /* glsl */ `
      void fxFragment(${SIG}){
        float fresnel = pow(clamp(dot(NORMAL, VIEW), 0.0, 1.0), 8.0);
        ALBEDO = (mix(secondary_color, primary_color, fresnel) * COLOR.a) * emission * emission_mult;
        ALPHA = fresnel;
      }`,
  });

const streaksMaterial = (u) =>
  fxMaterial({
    name: 'hit_streaks',
    instanced: true,
    blend: 'add',
    uniforms: u,
    common: /* glsl */ `${COLORS}
      uniform float streaks1_count; uniform float streaks2_count; uniform float streaks_fade;
      uniform float streaks_thickness; uniform float center_radius; uniform float fade_radius;`,
    fragment: /* glsl */ `
      void fxFragment(${SIG}){
        vec2 centered_uv = UV - 0.5;
        float angle = atan(centered_uv.x, centered_uv.y);
        float radius = length(centered_uv) * 2.0;
        float view_offset = NORMAL.x * 0.5 + 0.5;
        if (NORMAL.z > 0.0) view_offset = 1.0 - view_offset;
        view_offset *= TAU;
        float streaks1 = sin(angle * streaks1_count + view_offset + TIME);
        float streaks2 = sin(angle * streaks2_count - view_offset - TIME);
        float value = overlay(streaks1, streaks2);
        value -= (1.0 - radius) * streaks_fade;
        value *= 1.0 - (radius - value * streaks_thickness);
        float mask = max(1.0 - radius, 0.0);
        value *= mask;
        value = min(value, mask);
        value = smoothstep(0.1, 1.0, value);
        value *= pow(clamp((radius - center_radius) / (fade_radius - center_radius), 0.0, 1.0), 4.0);
        ALBEDO = mix(secondary_color, primary_color, value) * COLOR.rgb * emission * emission_mult;
        ALPHA = value * COLOR.a;
      }`,
  });

const flareMaterial = (u) =>
  fxMaterial({
    name: 'hit_flare',
    instanced: true,
    blend: 'add',
    doubleSided: true,
    uniforms: u,
    common: /* glsl */ `${COLORS}
      uniform float streaks_amount; uniform float variance1_amplitude; uniform float variance2_amplitude;
      uniform float edge_hardness; uniform float edge_position;`,
    fragment: /* glsl */ `
      void fxFragment(${SIG}){
        // radial gradient texture of the original: 0 at the centre, 1 at r = 0.9, 0 at the rim
        float r = length(UV - 0.5) * 2.0;
        float flare = r < 0.9 ? r / 0.9 : max(1.0 - (r - 0.9) / 0.1, 0.0);
        flare = pow(flare, 8.0) * 0.8;
        vec2 centered_uv = UV - 0.5;
        float angle = atan(centered_uv.x, centered_uv.y);
        float id_offset = ID;
        float streaks = pow(cos((angle + id_offset) * streaks_amount) * 0.5 + 0.5, 16.0);
        float variance1 = sin((angle + id_offset) * variance1_amplitude) * 0.5 + 0.5;
        streaks *= variance1;
        float value = overlay(flare, streaks);
        value = max(value, flare * 0.5);
        float variance2 = sin((angle + id_offset) * variance2_amplitude + id_offset) * 0.5 + 0.5;
        value *= (0.5 + variance2 * 0.5);
        ${EDGE}
        value = smoothstep(l_edge, r_edge, value);
        ALBEDO = (mix(secondary_color, primary_color, value) * COLOR.rgb) * emission * COLOR.a * emission_mult;
        ALPHA = value;
      }`,
  });

const starMaterial = (u) =>
  fxMaterial({
    name: 'hit_four_point_star',
    instanced: true,
    blend: 'add',
    uniforms: u,
    common: `${COLORS} uniform float star_shape; uniform float star_smoothness;`,
    fragment: /* glsl */ `
      void fxFragment(${SIG}){
        vec2 uv = max(abs(UV * 2.0 - 1.0), vec2(1e-4));
        float decay = COLOR.a;
        float value = clamp(pow(uv.x, star_shape * decay) + pow(uv.y, star_shape * decay), 0.0, 2.0);
        value = 1.0 - smoothstep(0.95 - star_smoothness, 0.95, value);
        ALBEDO = mix(secondary_color, primary_color, value) * COLOR.rgb * emission * emission_mult;
        ALPHA = value;
      }`,
  });

const sphereMaterial = (u) =>
  fxMaterial({
    name: 'hit_impact_sphere',
    instanced: true,
    blend: 'add',
    doubleSided: true,
    uniforms: u,
    common: /* glsl */ `${COLORS}
      uniform sampler2D noise_texture; uniform vec2 scroll;
      uniform float edge_hardness; uniform float edge_position;
      uniform float noise_displacement; uniform float displacement;
      float pole(vec2 uv){
        float pole_mask = max(uv.y, 1.0 - uv.y) * 2.0 - 1.0;
        return 1.0 - pow(pole_mask, 8.0);
      }`,
    vertex: /* glsl */ `
      void fxVertex(inout vec3 VERTEX, in vec3 NORMAL, in vec2 UV, in vec4 COLOR){
        float factor = COLOR.a;
        float noise = min(textureLod(noise_texture, UV + (scroll * TIME), 0.0).r, 1.0) * pole(UV);
        VERTEX += (NORMAL * noise * noise_displacement) * factor;
        VERTEX += NORMAL * displacement * factor;
      }`,
    fragment: /* glsl */ `
      void fxFragment(${SIG}){
        float noise = min(texture2D(noise_texture, UV + (scroll * TIME)).r, 1.0) * pole(UV);
        float factor = COLOR.a;
        noise += (1.0 - factor) * 2.0 - 1.0;
        float value = clamp(noise, 0.0, 1.0);
        ${EDGE}
        value = smoothstep(l_edge, r_edge, value);
        ALPHA = value;
        vec3 color = mix(secondary_color, primary_color, value) * emission * emission_mult;
        if (!FRONT_FACING) color = secondary_color;
        ALBEDO = color * emission;
      }`,
  });

const slashMaterial = (u) =>
  fxMaterial({
    name: 'hit_impact_slash',
    instanced: true,
    uniforms: u,
    common: /* glsl */ `${COLORS}
      uniform float pinch_amount; uniform sampler2D noise_texture; uniform vec2 noise_scale; uniform float edge_hardness;`,
    fragment: /* glsl */ `
      void fxFragment(${SIG}){
        float factor = COLOR.a;
        vec2 scaled_uv = (1.0 - UV - vec2(0.5, 0.0)) * vec2(2.0, 1.0);
        float r = length(scaled_uv);
        float gradient = sqrt(max(1.0 - UV.y, 0.0)) * 2.0;
        r /= (1.0 - pinch_amount) + gradient * pinch_amount;
        float id_offset = ID / PI;
        vec2 noise_uv = (UV + vec2(0.0, factor) + id_offset) * noise_scale;
        float noise = texture2D(noise_texture, noise_uv).r;
        float shape = (r - noise * 0.5) * 2.0;
        float wave_offset = (factor * 4.0) - 1.0;
        float value = 1.0 - abs(shape * 2.0 - wave_offset);
        float mask = clamp(1.0 - (shape * shape * shape), 0.0, 1.0) * gradient;
        value *= mask;
        value *= pow(max(factor, 0.0), 0.1);
        value *= min(UV.y * 8.0, 1.0);
        float l_edge = mix(0.0, 0.2 - 0.01, edge_hardness);
        float r_edge = mix(1.0, 0.2, edge_hardness);
        value = smoothstep(l_edge, r_edge, value);
        ALBEDO = (mix(secondary_color, primary_color, value) * COLOR.rgb) * emission * emission_mult;
        ALPHA = value;
      }`,
  });

const coreMaterial = (u) =>
  fxMaterial({
    name: 'hit_impact_core',
    instanced: true,
    uniforms: u,
    common: /* glsl */ `${COLORS}
      uniform float streak_amount; uniform float clearance; uniform float variance_amplitude; uniform float variance_strength;
      uniform float edge_hardness; uniform float edge_position;`,
    fragment: /* glsl */ `
      void fxFragment(${SIG}){
        vec2 centered_uv = UV * 2.0 - 1.0;
        float radius = length(centered_uv);
        float angle = atan(centered_uv.x, centered_uv.y);
        float factor = COLOR.a * 4.0 - 1.0;
        float offset = (abs(sin(angle * (streak_amount * 0.5) + TIME)) * radius) + clearance;
        offset += (sin(angle * variance_amplitude) * radius) * variance_strength;
        radius += offset * 0.5;
        float value = 1.0 - abs(radius * 2.0 - factor);
        value *= pow(max(1.0 - radius, 0.0), 0.1);
        ${EDGE}
        value = smoothstep(l_edge, r_edge, value);
        ALBEDO = (mix(secondary_color, primary_color, value) * COLOR.rgb) * emission * emission_mult;
        ALPHA = value;
      }`,
  });

/**
 * Spiral dust ring. The shader ships with the original pack but is not used by
 * any of its scenes; it is exposed here as a standalone material.
 * COLOR.a (or `grow_factor` when not instanced) drives the expansion.
 */
export function createSpiralDustMaterial(o = {}, instanced = false) {
  const c = resolveColors(o, { primary: '#ffffff', secondary: '#ffcc66' });
  return fxMaterial({
    name: 'hit_spiral_dust',
    instanced,
    blend: 'add',
    doubleSided: true,
    uniforms: {
      primary_color: toColor(c.primary),
      secondary_color: toColor(c.secondary),
      emission: o.emission ?? 4,
      emission_mult: 1,
      grow_factor: o.growFactor ?? 0.5,
      streak_count: o.streakCount ?? 3,
      streak_twist: o.streakTwist ?? 3,
      streak_exponent: o.streakExponent ?? 2,
      streak_scroll: o.streakScroll ?? 3,
      noise_texture: o.noiseTexture || NOISE.impactSlash(),
      noise_scroll: o.noiseScroll ?? 0.2,
      noise_twist: o.noiseTwist ?? 2,
      spiral_noise_scale: o.noiseScale || [1, 1],
      edge_hardness: o.edgeHardness ?? 0,
      edge_position: o.edgePosition ?? 0.5,
    },
    common: /* glsl */ `${COLORS}
      uniform float grow_factor; uniform float streak_count; uniform float streak_twist; uniform float streak_exponent; uniform float streak_scroll;
      uniform sampler2D noise_texture; uniform float noise_scroll; uniform float noise_twist; uniform vec2 spiral_noise_scale;
      uniform float edge_hardness; uniform float edge_position;`,
    fragment: /* glsl */ `
      void fxFragment(${SIG}){
        vec2 centered_uv = UV * 2.0 - 1.0;
        float angle = atan(centered_uv.x, centered_uv.y);
        float radius = clamp(length(centered_uv), 0.0, 1.0);
        vec2 noise_uv = vec2((angle + radius * noise_twist) / TAU, radius - TIME * noise_scroll);
        float noise = texture2D(noise_texture, noise_uv * spiral_noise_scale).r;
        float spiral = abs(sin((angle * (streak_count * 0.5) + ID) + (radius * streak_twist) - TIME * streak_scroll));
        spiral = pow(spiral, streak_exponent);
        #ifdef FX_INSTANCED
          float factor = COLOR.a;
        #else
          float factor = grow_factor;
        #endif
        float mask = radius + (1.0 - spiral) * 0.05;
        mask = max(1.0 - abs(mask * 2.0 - factor * 3.0), 0.0) * max(1.0 - mask, 0.0);
        mask = clamp(sqrt(mask), 0.0, 1.0);
        noise *= mask;
        noise *= spiral;
        noise = pow(noise, 4.0) * 10.0;
        ${EDGE}
        noise = smoothstep(l_edge, r_edge, noise);
        ALPHA = sqrt(noise) * COLOR.a;
        ALBEDO = mix(secondary_color, primary_color, noise) * COLOR.rgb * emission * emission_mult;
      }`,
  });
}

// ------------------------------------------------------------------- curves

const C = {
  fade: curve([0, 1, 0, -0.99], [1, 0, -0.95, 0]),
  fadeLate: curve([0, 1], [1, 0, -1.826, 0]),
  fadeSlow: curve([0, 1], [1, 0, -0.105, 0]),
  fadeFast: curve([0, 1, 0, -2.44], [1, 0, -0.225, 0]),
  rise: curve([0, 0, 0, 2.745], [1, 1, 0.049, 0]),
  riseLin: curve([0, 0, 0, 1.623], [1, 1, -0.149, 0]),
  slashAlpha: curve([0.005, 0, 0, 0.174], [0.243, 0.191, 2.272, 2.272], [1, 1, 0.049, 0]),
  one: curve([0, 1], [1, 1]),
  half: curve([0, 1, 0, -0.477], [1, 0.5, -0.48, 0]),
  sphereAlpha: curve([0.182, 0, -1.825, 2.033], [1, 1]),
  spikesAlpha: curve([0, 0, 0, 9.006], [0.2, 0.6], [0.5, 1, 1.109, 0]),
  spikesScale: curve([0, 1], [0.4, 1], [1, 1.6, 2.31, 0]),
  starScale: curve([0, 0, 0, 23.39], [1e-5, 0.9, -2.954, -2.954], [0.1, 0.6], [0.7, 0.6], [1, 1, 2.324, 0]),
  starAlpha: curve([0, 1, 0, -2.496], [0.2, 0.7], [0.5, 0.7], [1, 0, -3.932, 0]),
};
const SLASH_SCALE = [C.half, C.fade, C.half];
const SLASH_SCALE_2 = [C.one, C.fade, C.one];
const SPIKE_RAMP = gradient([0, [1, 1, 1]], [0.6645, [1, 0.828, 0.799]]);

// ------------------------------------------------------------------ presets

const P = (o) => o; // readability only
const PRESETS = {
  hit1: {
    length: 1.6,
    glow: { from: 3, to: 0, end: 0.3, tr: 0.5 },
    light: { energy: 2, range: 3, keys: [[0, 1], [0.5, 0]] },
    parts: [
      P({ id: 'streaks', mat: 'streaks', u: { streaks1_count: 7, streaks2_count: 15 }, quad: [2, 2], at: [0, 0.3],
        amount: 1, lifetime: 0.3, explosiveness: 0.9, align: 'billboard',
        process: { scaleCurve: curve([0, 0.764, 0, 0.824], [1, 1]), alphaCurve: C.fadeSlow } }),
      P({ id: 'flare', mat: 'flare', u: { emission: 0.5, streaks_amount: 3, variance1_amplitude: 1, variance2_amplitude: 10, edge_hardness: 0 }, quad: [0.5, 0.5], at: [0, 0.3],
        amount: 2, lifetime: 0.7, explosiveness: 0.5, align: 'billboard',
        process: { scale: [2, 3], scaleCurve: curve([0, 0.371, 0, 1.034], [1, 1]), alphaCurve: curve([0, 0, 0, 1.017], [0.331, 0.562, 0.05, 0.05], [1, 0, -0.149, 0]) } }),
      P({ id: 'core', mat: 'star', quad: [0.5, 0.5], at: [0, 0.3],
        amount: 2, lifetime: 0.6, explosiveness: 1, align: 'billboardVelocity',
        process: { spread: 180, velocity: 0.01, scale: [3, 5], scaleCurve: C.starScale, alphaCurve: C.starAlpha } }),
    ],
  },
  hit2: {
    length: 1.6,
    glow: { from: 3, to: 0, end: 0.2, tr: 0.5 },
    light: { energy: 2, range: 3, keys: [[0, 1], [0.2, 0, 0.5]] },
    parts: [
      P({ id: 'sparks', mat: 'glow', sphere: [0.05, 0.6], at: [0, 0.1],
        amount: 8, lifetime: 0.3, explosiveness: 1, align: 'velocity',
        process: { spread: 180, velocity: [4, 7], gravity: [0, -10, 0], scale: [0.7, 1.3], scaleCurve: C.fadeFast } }),
      P({ id: 'streaks', mat: 'streaks', u: { streaks1_count: 15, streaks2_count: 21 }, quad: [2, 2], at: [0, 0.1],
        amount: 1, lifetime: 0.3, explosiveness: 0.9, align: 'billboard',
        process: { scaleCurve: curve([0, 0.764, 0, 0.824], [1, 1]), alphaCurve: C.fadeSlow } }),
      P({ id: 'core', mat: 'star', quad: [0.5, 0.5], at: [0, 0.1],
        amount: 2, lifetime: 0.6, explosiveness: 1, align: 'billboardVelocity',
        process: { spread: 180, velocity: 0.01, scale: [3, 5], scaleCurve: C.starScale, alphaCurve: C.starAlpha } }),
    ],
  },
  impact1: {
    length: 2,
    glow: { from: 3, to: 0, end: 0.4, tr: 0.5 },
    light: { energy: 4, keys: [[0, 1], [0.25, 0]] },
    parts: [
      P({ id: 'flashes', mat: 'slash', quad: [0.4, 0.8, 0.1], at: [0.1, 0.3],
        amount: 8, lifetime: 0.6, explosiveness: 0.9, align: 'billboardVelocity',
        process: { spread: 180, velocity: [3, 5], damping: 2, scale: [0.3, 1.5], scaleCurve: SLASH_SCALE, flash: true, alphaCurve: C.slashAlpha } }),
      P({ id: 'flashes2', mat: 'slash', quad: [0.8, 0.4, 0.2], at: [0.1, 0.3],
        amount: 16, lifetime: 0.6, explosiveness: 0.9, align: 'billboardVelocity',
        process: { spread: 180, velocity: [1.5, 2], scale: [0.5, 1.5], scaleCurve: SLASH_SCALE, flash: true, alphaCurve: C.slashAlpha } }),
      P({ id: 'core', mat: 'sphere', u: { scroll: [0.2, 0.2], edge_position: 0.51, noise_displacement: 0.2, displacement: 0.2 }, sphere: [0.4, 0.8, 32], at: [0, 0.3],
        amount: 1, lifetime: 0.6, process: { alphaCurve: C.sphereAlpha } }),
      P({ id: 'spikes', mat: 'core', quad: [1.2, 1.2], at: [0, 0.2],
        amount: 1, lifetime: 0.3, explosiveness: 1, align: 'billboard',
        process: { scaleCurve: C.spikesScale, colorRamp: SPIKE_RAMP, alphaCurve: C.spikesAlpha } }),
      P({ id: 'sparks', mat: 'glow', sphere: [0.05, 0.4], at: [0.1, 0.25],
        amount: 8, lifetime: 0.5, explosiveness: 1, align: 'velocity',
        process: { spread: 180, velocity: [-10, 10], gravity: [0, -10, 0], scaleCurve: C.fadeLate, alphaCurve: C.fade } }),
    ],
  },
  impact2: {
    length: 2,
    glow: { from: 3, to: 0, end: 0.4, tr: 0.5 },
    light: { energy: 5, keys: [[0, 1], [0.25, 0]] },
    parts: [
      P({ id: 'flashes', mat: 'slash', quad: [0.6, 0.6, 0.1], at: [0.1, 0.3],
        amount: 8, lifetime: 1, explosiveness: 0.9, localCoords: true, align: 'billboardVelocity',
        process: { spread: 180, velocity: [1, 1.5], radialAccel: -10, radialAccelCurve: curve([0, -1, 0, 3.697], [1, 1]), scale: [0.1, 1.5], scaleCurve: C.fadeFast, flash: true, alphaCurve: C.rise } }),
      P({ id: 'flashes2', mat: 'slash', quad: [0.6, 0.6, 0.2], at: [0.1, 0.3],
        amount: 16, lifetime: 0.6, explosiveness: 0.9, align: 'billboardVelocity',
        process: { spread: 180, velocity: [2, 4], scale: [0.5, 1.5], scaleCurve: SLASH_SCALE_2, flash: true, alphaCurve: C.rise } }),
      P({ id: 'core', mat: 'sphere', u: { scroll: [0.1, 1], edge_position: 0.5, noise_displacement: 0.1, displacement: 0.4 }, sphere: [0.4, 0.8, 32], at: [0, 0.3],
        amount: 1, lifetime: 0.6, process: { alphaCurve: C.sphereAlpha } }),
      P({ id: 'spikes', mat: 'core', quad: [1.2, 1.2], at: [0, 0.2],
        amount: 1, lifetime: 0.3, explosiveness: 1, align: 'billboard',
        process: { scaleCurve: C.spikesScale, colorRamp: SPIKE_RAMP, alphaCurve: C.spikesAlpha } }),
      P({ id: 'sparks', mat: 'glow', sphere: [0.2, 0.6], at: [0.1, 0.25],
        amount: 64, lifetime: 0.3, explosiveness: 0.7, align: 'velocity',
        process: { spread: 180, velocity: [5, 10], gravity: [0, -2, 0], damping: [10, 20], scaleCurve: C.fadeFast, alphaCurve: C.fade } }),
    ],
  },
  bigImpact1: {
    length: 2,
    glow: { from: 3, to: 0, end: 0.25, tr: 0.5 },
    light: { energy: 4, keys: [[0.05, 1], [0.75, 0]] },
    parts: [
      P({ id: 'flashes', mat: 'slash', quad: [0.6, 0.6, 0.1], at: [0.3, 0.6],
        amount: 24, lifetime: 1, explosiveness: 0.9, align: 'billboardVelocity',
        process: { spread: 180, velocity: [2, 3], damping: 2, scale: [0.2, 2], scaleCurve: SLASH_SCALE, flash: true, alphaCurve: C.slashAlpha } }),
      P({ id: 'core', mat: 'sphere', u: { scroll: [0.2, 0.2], edge_position: 0.51, noise_displacement: 0.2, displacement: 0.2 }, sphere: [0.6, 1.2, 32], at: [0.3, 0.6],
        amount: 1, lifetime: 0.6, process: { alphaCurve: C.sphereAlpha } }),
      P({ id: 'spikes', mat: 'core', quad: [1.2, 1.2], at: [0, 0.2],
        amount: 1, lifetime: 0.6, explosiveness: 1, align: 'billboard',
        process: { scaleCurve: curve([0, 2, 0, -3.23], [0.239, 0, 0.293, 0]), colorRamp: SPIKE_RAMP, alphaCurve: C.spikesAlpha } }),
      P({ id: 'sparks', mat: 'glow', sphere: [0.05, 0.4], at: [0.15, 0.3],
        amount: 8, lifetime: 0.5, explosiveness: 1, align: 'velocity',
        process: { spread: 180, velocity: [-10, 10], gravity: [0, -10, 0], scaleCurve: C.fadeLate, alphaCurve: C.fade } }),
      P({ id: 'flare', mat: 'flare', u: { emission: 2, streaks_amount: 8, variance1_amplitude: 27, variance2_amplitude: 15, edge_hardness: 0.5 }, quad: [4, 3], at: [0.05, 0.25],
        amount: 2, lifetime: 0.5, explosiveness: 0.7, align: 'velocity',
        process: { shape: { type: 'sphere', radius: 0.01 }, direction: [1, 1, 1], spread: 180, velocity: [-0.01, 0.01], scale: [0.6, 1.4], scaleCurve: curve([0, 1, 0, -0.111], [0.779, 0]), alphaCurve: C.riseLin } }),
    ],
  },
  bigImpact2: {
    length: 2,
    glow: { from: 4, to: 0, end: 0.6, tr: 0.6 },
    light: { energy: 4, keys: [[0.2, 1], [0.45, 0]] },
    parts: [
      P({ id: 'flashes', mat: 'slash', quad: [0.6, 0.6, 0.2], at: [0.4, 0.6],
        amount: 16, lifetime: 1, explosiveness: 0.9, align: 'billboardVelocity',
        process: { spread: 180, velocity: [2, 3], scale: [0.5, 1.5], scaleCurve: SLASH_SCALE_2, flash: true, alphaCurve: C.rise } }),
      P({ id: 'core', mat: 'sphere', u: { scroll: [0.1, 1], edge_position: 0.5, noise_displacement: 0.1, displacement: 0.4 }, sphere: [0.6, 1.2, 32], at: [0.2, 0.7],
        amount: 1, lifetime: 0.6, process: { alphaCurve: C.sphereAlpha } }),
      P({ id: 'spikes', mat: 'core', quad: [1.2, 1.2], at: [0.35, 0.55],
        amount: 1, lifetime: 0.3, explosiveness: 1, align: 'billboard',
        process: { scaleCurve: C.spikesScale, colorRamp: SPIKE_RAMP, alphaCurve: C.spikesAlpha } }),
      // sparks are pulled inwards first: the "charge" before the blast
      P({ id: 'sparks', mat: 'glow', sphere: [0.05, 0.5], at: [0, 0.15],
        amount: 64, lifetime: 0.4, explosiveness: 0.7, align: 'velocity',
        process: { shape: { type: 'sphere', radius: 2 }, spread: 180, velocity: 0, gravity: [0, -2, 0], radialAccel: [-30, -20], damping: [10, 20],
          scaleCurve: curve([0, 0, 0, 1.794], [0.648, 1], [1, 0, -6.701, 0]), alphaCurve: curve([0, 0, 0, 1.95], [0.488, 1], [1, 0, -0.95, 0]) } }),
    ],
  },
};

const MATERIAL_DEFAULTS = {
  glow: { emission: 2 },
  streaks: { emission: 4, streaks1_count: 7, streaks2_count: 15, streaks_fade: 0.72, streaks_thickness: 0, center_radius: 0, fade_radius: 0.39 },
  flare: { emission: 2, streaks_amount: 4, variance1_amplitude: 12, variance2_amplitude: 5, edge_hardness: 0.5, edge_position: 0.1 },
  star: { emission: 2, star_shape: 0.6, star_smoothness: 0.1 },
  sphere: { emission: 2, scroll: [0.2, 0.2], edge_hardness: 0.5, edge_position: 0.5, noise_displacement: 0.2, displacement: 0.2 },
  slash: { emission: 2, pinch_amount: 0.4, noise_scale: [0.8, 0.2], edge_hardness: 0.5 },
  core: { emission: 6, streak_amount: 9, clearance: 0, variance_amplitude: 10, variance_strength: 0, edge_hardness: 0.5, edge_position: 0.3 },
};
const MATERIAL_BUILDERS = {
  glow: (u) => glowMaterial(u, true),
  streaks: streaksMaterial,
  flare: flareMaterial,
  star: starMaterial,
  sphere: sphereMaterial,
  slash: slashMaterial,
  core: coreMaterial,
};

export const HIT_VARIANTS = Object.keys(PRESETS);

export class HitEffect extends OneShotFX {
  /**
   * @param {object} [o]
   * @param {'hit1'|'hit2'|'impact1'|'impact2'|'bigImpact1'|'bigImpact2'} [o.variant]
   * @param {string|object} [o.palette]
   * @param {*} [o.primaryColor]    the most prominent colour
   * @param {*} [o.secondaryColor]  the colour the effect fades into at its edges
   * @param {*} [o.tertiaryColor]   end colour of the flying slashes
   * @param {number} [o.emission]
   * @param {number} [o.flashPinch]         shape of the slashes flying off impacts (0-1)
   * @param {number[]} [o.flashNoiseScale]
   * @param {boolean} [o.hideCore]          hides the glowing ball (impacts) or the star (hits)
   * @param {number} [o.edgeHardness]       overrides every part's edge hardness
   * @param {boolean} [o.light] @param {*} [o.lightColor] @param {number} [o.lightEnergy]
   * @param {boolean} [o.loop] @param {boolean} [o.autoplay] @param {boolean} [o.autoRemove]
   */
  constructor(o = {}) {
    super(o);
    const preset = PRESETS[o.variant || 'hit1'];
    if (!preset) throw new Error(`Unknown hit variant "${o.variant}". Use one of: ${HIT_VARIANTS.join(', ')}`);
    this.variant = o.variant || 'hit1';
    const c = resolveColors(o, { primary: '#ffffff', secondary: '#ffcc66', tertiary: '#aa0007', light: '#ffcc66' });
    const shared = {
      primary_color: { value: toColor(c.primary) },
      secondary_color: { value: toColor(c.secondary) },
      emission_mult: { value: o.emission ?? 1 },
    };
    // slashes are tinted over their life: secondary-ish -> tertiary (raw, un-linearised like Godot's COLOR)
    const custom = o.palette || o.secondaryColor || o.tertiaryColor;
    const s = toColor(c.secondary);
    const t = toColor(c.tertiary);
    const srgb = (col) => col.clone().convertLinearToSRGB();
    const s8 = srgb(s);
    const t8 = srgb(t);
    const flashRamp = custom
      ? gradient([0, [1, 1, 1]], [0.25, [s8.r, s8.g, s8.b]], [0.75, [t8.r, t8.g, t8.b]])
      : gradient([0, [1, 0.936, 0.528]], [0.703, [0.665, 0, 0.028]]);

    // glow ball
    this._glowMat = this._mat(glowMaterial({ ...shared, emission: 2 }, false));
    this.glow = new THREE.Mesh(this._geo(sphereGeometry({ radius: 0.5, height: 1 })), this._glowMat);
    this.glow.scale.setScalar(1e-4);
    this.add(this.glow);

    const tracks = [];
    const g = preset.glow;
    tracks.push({ set: (v) => this.glow.scale.setScalar(Math.max(v, 1e-4)), keys: [[0, g.from, g.tr], [g.end, g.to]] });

    this.parts = {};
    for (const part of preset.parts) {
      const uniforms = { ...shared, ...MATERIAL_DEFAULTS[part.mat], ...(part.u || {}) };
      if (part.mat === 'sphere') uniforms.noise_texture = NOISE.impactSphere();
      if (part.mat === 'slash') {
        uniforms.noise_texture = NOISE.impactSlash();
        if (o.flashPinch !== undefined) uniforms.pinch_amount = o.flashPinch;
        if (o.flashNoiseScale) uniforms.noise_scale = o.flashNoiseScale;
      }
      if (o.edgeHardness !== undefined && 'edge_hardness' in uniforms) uniforms.edge_hardness = o.edgeHardness;
      const material = this._mat(MATERIAL_BUILDERS[part.mat](uniforms));
      const geometry = this._geo(
        part.quad
          ? quadGeometry(part.quad[0], part.quad[1], [0, part.quad[2] || 0, 0])
          : sphereGeometry({ radius: part.sphere[0], height: part.sphere[1], radial: part.sphere[2] || 8, rings: part.sphere[2] ? 16 : 6 })
      );
      const process = { gravity: [0, 0, 0], ...part.process };
      if (process.flash) process.colorRamp = flashRamp;
      const emitter = this._emitter(
        new ParticleEmitter(geometry, material, {
          amount: part.amount,
          lifetime: part.lifetime,
          oneShot: true,
          explosiveness: part.explosiveness || 0,
          localCoords: part.localCoords,
          align: part.align,
          process,
        })
      );
      if (part.id === 'core' && o.hideCore) emitter.visible = false;
      this.parts[part.id] = emitter;
      this.add(emitter);
      tracks.push({ set: (v) => (emitter.emitting = v), discrete: true, keys: [[part.at[0], true], [part.at[1], false]] });
    }

    if (o.light) {
      const l = preset.light;
      this._addLight(toColor(c.light), o.lightEnergy ?? l.energy, l.range ?? 5);
      tracks.push({ set: (v) => (this.lightMult = v), keys: l.keys });
    }
    this.lightMult = 0;
    this._main = new Clip(preset.length, tracks);
    if (o.autoplay) this.play();
  }

  _reset() {
    this.glow.scale.setScalar(1e-4);
    this.lightMult = 0;
    for (const e of this.emitters) e.emitting = false;
  }
}

/**
 * A looping ground ring built from the spiral-dust shader (bonus, not in the
 * original scenes). Lies flat on the XZ plane.
 */
export class SpiralDust extends OneShotFX {
  constructor(o = {}) {
    super(o);
    const size = o.size ?? 4;
    this._mat0 = this._mat(createSpiralDustMaterial(o, false));
    this.ring = new THREE.Mesh(this._geo(groundQuadGeometry(size, size)), this._mat0);
    this.ring.position.y = 0.02;
    this.add(this.ring);
    this._mat0.uniforms.grow_factor.value = 0;
    this._main = new Clip(o.duration ?? 1, [
      { set: (v) => (this._mat0.uniforms.grow_factor.value = v), keys: [[0, 0, 0.5], [o.duration ?? 1, 1]] },
    ]);
    if (o.autoplay) this.play();
  }
  _reset() {
    this._mat0.uniforms.grow_factor.value = 0;
  }
}

