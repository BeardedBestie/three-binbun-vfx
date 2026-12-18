# Credits

## Original effects: Binbun3D

Every effect in this library is a translation of Godot 4 scenes, shaders and
scripts made by **Binbun3D**.

- Site: https://bun3d.com
- itch.io: https://binbun3d.itch.io

Attribution is not required by the packs that carry a licence, but the author
asks that you mention "Binbun3D" or "bun3d.com" if you want to support them.
Please do.

| Source pack (free edition) | Ported to | Upstream licence | Links |
| --- | --- | --- | --- |
| Stylized Hit FX | `src/effects/hit.js` | CC0, `license.txt` in the pack | https://bun3d.com/assets/vfx/godot_hit_fx/ |
| Stylized Flame FX | `src/effects/flame.js` | CC0, `license.txt` in the pack | https://bun3d.com/assets/vfx/godot_flame_fx/ · https://binbun3d.itch.io/flame-fx |
| Elemental Magic FX | `src/effects/elemental.js` | CC0, `license.txt` in the pack | https://bun3d.com/assets/vfx/godot_elemetal_magic/ · https://binbun3d.itch.io/elemental-magic-fx |
| Godot Beam VFX | `src/effects/beam.js` | **No licence file in the download** | https://bun3d.com |

### About the beam pack

The three packs above each ship a `license.txt` that places them under CC0.
`GodotBeamVFXFree.zip` did not contain one. It comes from the same author and
is distributed the same way, so CC0 is likely, but that is an inference, not
something the download states. Before you publish or redistribute this library
publicly, confirm the beam pack's terms on the author's page or with the
author. If it turns out not to be CC0, remove `src/effects/beam.js`, its
export in `src/index.js` and the Beam tab in `demo/cells.js`; nothing else
depends on it.

## What was taken from the originals

- Shader logic (25 spatial shaders), rewritten from Godot shading language to
  GLSL for `THREE.ShaderMaterial`.
- Particle settings, animation timings and curves, read from the `.tscn` scenes.
- Controller behaviour from the GDScript files (`VFXControllerBB`,
  `VFXEmitterBB` and the beam controller).

No binary assets from the packs are included. Noise textures are regenerated
procedurally at run time, gradient textures are replaced by maths in the
shaders, and meshes are rebuilt in code.

## This port

Written with Claude Code (Anthropic). Dedicated to the public domain under
CC0 1.0; see `LICENSE`.

## Dependencies

- [three.js](https://threejs.org), MIT licence. Peer dependency, not bundled.
  The demo page loads it from the jsDelivr CDN.
