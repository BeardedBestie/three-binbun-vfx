// Ready-made colour sets. Every effect accepts `palette: PALETTES.ice` (or a
// palette name) as shorthand for primary / secondary / tertiary / light colours.
export const PALETTES = {
  fire: { primary: '#ffb54e', secondary: '#ff661a', tertiary: '#811409', light: '#ffb54a' },
  ember: { primary: '#ffb74a', secondary: '#af002e', tertiary: '#4a0014', light: '#ffb74a' },
  impact: { primary: '#ffffff', secondary: '#ffcc66', tertiary: '#aa0007', light: '#ffcc66' },
  ice: { primary: '#e6fbff', secondary: '#4cc3ff', tertiary: '#1a3fb0', light: '#7fd6ff' },
  poison: { primary: '#eaff8a', secondary: '#58d61f', tertiary: '#0f5a1c', light: '#9cff4a' },
  arcane: { primary: '#f6dcff', secondary: '#b04cff', tertiary: '#3b0f8f', light: '#c88aff' },
  holy: { primary: '#fffbe0', secondary: '#ffd75e', tertiary: '#b87a12', light: '#ffe9a0' },
  shadow: { primary: '#d9b8ff', secondary: '#6a2fa8', tertiary: '#160a2e', light: '#8a4fd6' },
  blood: { primary: '#ffd0c4', secondary: '#e01b2f', tertiary: '#4d0410', light: '#ff5a5a' },
  storm: { primary: '#ffffff', secondary: '#9fd0ff', tertiary: '#3b5bd6', light: '#bfe0ff' },
  nature: { primary: '#f1ffb8', secondary: '#7fd13b', tertiary: '#1f6b2a', light: '#b8ff7a' },
};

/** Resolve the colour options shared by all effects. */
export function resolveColors(o, defaults) {
  const pal = typeof o.palette === 'string' ? PALETTES[o.palette] : o.palette;
  return {
    primary: o.primaryColor ?? pal?.primary ?? defaults.primary,
    secondary: o.secondaryColor ?? pal?.secondary ?? defaults.secondary,
    tertiary: o.tertiaryColor ?? pal?.tertiary ?? defaults.tertiary,
    light: o.lightColor ?? pal?.light ?? defaults.light,
  };
}
