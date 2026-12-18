# three-binbun-vfx

Stylized hit, flame, beam and elemental magic effects for three.js, ported
from the free Godot 4 VFX packs by **[Binbun3D](https://bun3d.com)**
([itch.io](https://binbun3d.itch.io)).

| | |
| --- | --- |
| ![Flame FX tab: campfires, fire overlay on a mesh, palette variants](docs/flame.jpg) | ![Beam VFX tab: sustained, tracking and recoloured beams](docs/beam.jpg) |
| ![Elemental Magic tab: projectiles, burning ground rings, aimed volley](docs/elemental.jpg) | ![Hit FX tab: hit and impact one-shots mid-animation](docs/hit.jpg) |

*The demo browser: Flame FX, Beam VFX, Elemental Magic and Hit FX tabs. Every cell is a live, looping three.js scene.*

- Plain ES modules, no build step, no texture or mesh files. Noise textures are
  generated at run time.
- One dependency: `three` (peer, r160 or newer; developed against r170).
- Every effect is a `THREE.Group` you position, rotate, scale and parent.
- Licence: CC0 1.0 for this port. One source pack has an open licence
  question; see [Licence](#licence).

## Demo browser

`demo/` is a tabbed contact sheet of 35 looping demos (Hit FX, Flame FX,
Beam VFX, Elemental Magic, plus a Guide tab). Each cell shows one way to
trigger or configure an effect. Click a preview to orbit it and copy the code.

It uses ES modules, so serve the folder over HTTP rather than opening the file:

```bash
python3 -m http.server 8765
```

Then open http://localhost:8765/demo/. The demo loads three.js from the
jsDelivr CDN, so it needs a network connection.

## Install

Copy the `src/` folder (or this whole folder) into your project and import
from `src/index.js`. If you use a bundler or import map, alias it:

```html
<script type="importmap">
{ "imports": {
    "three": "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js",
    "three-binbun-vfx": "./vendor/three-binbun-vfx/src/index.js"
} }
</script>
```

It is not published to npm. `package.json` is there so a local path or git
dependency works.

## Quick start

```js
import * as THREE from 'three';
import { FXSystem, HitEffect, Flame, Beam } from 'three-binbun-vfx';

const fx = new FXSystem(scene);
const clock = new THREE.Clock();

// sustained effect
fx.add(new Flame({ light: true }), new THREE.Vector3(0, 0.45, 0));

// fire-and-forget: removes and disposes itself when finished
function onHit(point) {
  fx.spawn(new HitEffect({ variant: 'impact1', palette: 'ice' }), point);
}

renderer.setAnimationLoop(() => {
  fx.update(clock.getDelta(), camera); // camera is needed for billboards
  renderer.render(scene, camera);
});
```

Without `FXSystem`, add the effect to the scene yourself and call
`effect.update(dt, camera)` every frame, then `effect.dispose()` when done.

## Effects

| Class | Source pack | Kind | Activation |
| --- | --- | --- | --- |
| `HitEffect` | Stylized Hit FX | one-shot | `play()`, `stop()`, `loop`, `autoplay`, `autoRemove`, `finished` event |
| `SpiralDust` | Stylized Hit FX (unused shader) | one-shot | same |
| `Flame` | Stylized Flame FX | emitter | `open()`, `close()`, `emitting = true/false` |
| `addFireOverlay(mesh)` | Stylized Flame FX | material | returns `{ mesh, material, update(dt), dispose() }` |
| `Beam` | Godot Beam VFX | beam | `openAmount` 0–1, `open()`, `close()`, `fire(hold)`, `setTarget()` |
| `Projectile` | Elemental Magic FX | emitter | `open()`, `close()`, `launch(dir, speed)`, `pointAlong(dir)` |
| `Area` | Elemental Magic FX | emitter | `open()`, `close()` |
| `Cast` | Elemental Magic FX | one-shot | `play()`, `pointAlong(dir)` |

`HitEffect` variants (`HIT_VARIANTS`): `hit1`, `hit2`, `impact1`, `impact2`,
`bigImpact1`, `bigImpact2`.

Orientation: `Beam` fires along its local −Z (so `lookAt` aims it).
`Projectile` and `Cast` point along local +X, as in the Godot scenes; use
`pointAlong(direction)`.

### Options shared by every effect

| Option | Meaning |
| --- | --- |
| `palette` | A name from `PALETTES`: `fire`, `ember`, `impact`, `ice`, `poison`, `arcane`, `holy`, `shadow`, `blood`, `storm`, `nature` |
| `primaryColor`, `secondaryColor`, `tertiaryColor` | Explicit colours; override the palette |
| `intensity` | Multiplier on emitted colour. Defaults to `FXDefaults.intensity` |
| `speedScale` | Playback speed |
| `light` | `true` adds a `PointLight` driven by the effect. Off by default |

Per-effect options (`beamRadius`, `edgeHardness`, `wobbleAmount`,
`particlesAmount`, `tailLength`, `areaRadius` and so on) mirror the shader
and script parameters of the originals. The demo cells show the useful ones,
and each constructor in `src/effects/` lists the rest with defaults.

### Building blocks

Also exported for making your own effects in the same style:
`ParticleEmitter` (CPU-simulated `InstancedMesh` with Godot-like process
settings), `fxMaterial`, `Clip`, `Curve` / `Gradient` / `ease`,
`noiseTexture`, the Godot-layout geometry builders, and the `FX`,
`OneShotFX` and `EmitterFX` base classes.

## Brightness, tone mapping and bloom

The original shaders emit HDR colour (×2 to ×6) and rely on Godot's glow.
The ports keep those values. They look best with tone mapping and a light
bloom, which is how the demo renders (ACES, `UnrealBloomPass` at strength
0.28, threshold 1.0). Keep bloom gentle: the effects are already bright and
a strong bloom will wash out the frame.

With no tone mapping or bloom, turn them down:

```js
import { FXDefaults } from 'three-binbun-vfx';
FXDefaults.intensity = 0.4;      // global default for new effects
new Flame({ intensity: 0.5 });   // or per effect
```

The materials include three's tone-mapping and colour-space shader chunks, so
they follow `renderer.toneMapping` and work inside an `EffectComposer`.

## Differences from the Godot originals

Not ported:

- Proximity (depth) fade where effects meet geometry.
- Audio.
- The packs' showcase assets: environment, sky and checker shaders, HDRI,
  test meshes.

Changed or added:

- GPU particles are simulated on the CPU with instancing (up to 64 per
  emitter). Motion follows the same settings but is not frame-identical.
- Noise and gradient textures are regenerated procedurally rather than
  copied, so patterns differ in detail.
- `Flame`: the core fades in and out with the particles on open/close. The
  original only animated the particles.
- Additions: palettes, `FXSystem`, `Beam.open/close/fire/setTarget`,
  `Projectile.launch`, optional lights on `Area` and `Cast`, and
  `SpiralDust` (a shader that ships in the hit pack but is used by none of
  its scenes).
- A few shader expressions were guarded for WebGL (negative `pow` bases,
  equal `smoothstep` edges).

## Status

Visually checked in the demo browser on desktop Chrome (WebGL2) against the
original scene settings. There is no automated test suite, and it has not
been run on mobile GPUs or on three.js's WebGPU renderer.

## Licence

This port (code, shaders, demo, docs) is dedicated to the public domain
under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). See
`LICENSE`.

Upstream status, in full in `CREDITS.md`:

- Stylized Hit FX, Stylized Flame FX and Elemental Magic FX each ship a
  `license.txt` placing them under CC0, with no attribution required.
- **Godot Beam VFX had no licence file in its download.** Same author, same
  distribution, so CC0 is likely but unconfirmed. Check with the author
  before redistributing `src/effects/beam.js` publicly. It can be removed
  without affecting the rest.

## Credits

Original effects, shaders and scenes by **Binbun3D**:
https://bun3d.com · https://binbun3d.itch.io

Attribution is not required, but the author asks for a mention of
"Binbun3D" or "bun3d.com" if you want to support their work. If you ship
something with these effects, consider supporting them through their site.
