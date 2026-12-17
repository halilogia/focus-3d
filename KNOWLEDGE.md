# Focus 3D v2.0 — Engineering Knowledge Base

This document captures concrete technical lessons, rendering traps, and architectural invariants discovered and verified during the Focus 3D v2.0 rebuild and multi-pass Playwright/WebGL visual QA.

---

## 1. Three.js `OutputPass` Linear-Space Shader Calibration

### Symptom
During initial QA inspection, custom `ShaderMaterial` skies, raked sand, water planes, and space backdrops appeared washed-out dusty grey or pale blue instead of deep nocturnal indigo and obsidian black.

### Root Cause
In `FocusEngine.ts`, `EffectComposer` renders the scene into a linear `HalfFloatType` buffer (`RenderPass` -> `UnrealBloomPass` -> `ShaderPass`) before `OutputPass` applies `ACESFilmicToneMapping` followed by **linear-to-sRGB gamma encoding** (`pow(color, 1.0 / 2.2)`).

Any custom `ShaderMaterial` outputting sRGB-magnitude RGB constants directly (for example `vec3(0.06, 0.08, 0.14)`) gets gamma-lifted a second time by `OutputPass`:
- `0.06 ^ (1 / 2.2) = 0.278` (~`71 / 255` grey)
- `0.125 ^ (1 / 2.2) = 0.389` (~`99 / 255` light grey)

### Solution & Invariant
Every custom `ShaderMaterial` rendered through `EffectComposer` + `OutputPass` must output **linear-space** RGB values. All four scenes standardize on an explicit GLSL helper (`toLinear` / `srgbToLinear`):

```glsl
vec3 toLinear(vec3 srgb) {
  return pow(max(srgb, 0.0), vec3(2.2));
}
```

Wrapping sRGB palette constants in `toLinear(...)` preserves deep nocturnal contrast (e.g., `#06070a` skies and ink-black reflection ponds) while allowing `ACESFilmicToneMapping` and `UnrealBloomPass` to operate physically in linear space.

---

## 2. `RoomEnvironment` Studio Washout (`environmentIntensity`)

### Symptom
Dark nocturnal PBR meshes (stoneware mugs, basalt zen stones, cedar timber, airplane wings, sakura petals) looked pale grey or blew out into white `UnrealBloomPass` blobs even with dim scene lights.

### Root Cause
`FocusEngine` precomputes a bright studio `RoomEnvironment` via `PMREMGenerator` and assigns it to `scene.environment`. In Three.js, `scene.environmentIntensity` defaults to `1.0`, flooding every `MeshStandardMaterial` with bright omnidirectional studio reflections that easily exceed `bloomThreshold`.

### Solution & Invariant
- `FocusEngine.initSceneInstance` clamps the default `scene.environmentIntensity` down to `0.12` whenever a scene has not explicitly overridden it.
- Nocturnal scenes (`RainSanctuaryScene`, `ZenGardenScene`, `AirplaneScene`) set `scene.environmentIntensity` between `0.08` and `0.16` and keep dark matte PBR material `envMapIntensity` low (`0.08`–`0.28`), reserving specular highlights for directional moonlight and warm local point lights.
- Keep `bloomThreshold` around `0.84`–`0.88` and `bloomStrength` around `0.36`–`0.42` for nocturnal interiors/courtyards so only intentional light cores (lamp shade, lantern flame, stars, peak fireflies) bloom.

---

## 3. GLSL `vec2` Swizzle Trap (`xz.z` Compilation Failure)

### Symptom
In WebGL2, `RainSanctuaryScene`'s alpine lake and `ZenGardenScene`'s raked sand and mirror pond initially rendered as solid fallback silhouettes with `ERROR: 'z' : vector field selection out of range` in the browser console.

### Root Cause
When extracting horizontal world coordinates via `vec2 xz = vWorldPos.xz;`, the 3D Z-axis becomes `xz.y`. Writing `xz.z` by muscle memory compiles cleanly in JavaScript template literals and passes TypeScript/ESLint/Vite builds without warning, failing only at runtime during WebGL `gl.compileShader`.

### Verification Rule
1. Always audit `vec2` variables in GLSL template literals for `.z` or `.w` swizzles before shipping.
2. Always run live headless WebGL/Chromium QA asserting **zero `console.error` / shader compilation failures** alongside `tsc`, `eslint`, and `vite build`.

---

## 4. `THREE.MathUtils.smoothstep` Argument Order

### Trap
GLSL `smoothstep(edge0, edge1, x)` takes the value `x` **last**. Three.js `THREE.MathUtils.smoothstep(x, min, max)` takes the value `x` **first** and requires `min < max`. Passing GLSL argument order (`smoothstep(0.42, 0.05, heightNorm)`) silently produces inverted/zero weights without any TypeScript error.

### Rule
In TypeScript CPU code, always verify `MathUtils.smoothstep(value, min, max)` order, and invert ranges via `1.0 - THREE.MathUtils.smoothstep(value, min, max)`.

---

## 5. Smooth Lofted Geometry vs. `ExtrudeGeometry` Bevel Artifacts

### Symptom
In `AirplaneScene`, extruding a superellipse window frame with `ExtrudeGeometry` bevels produced visible triangular faceting along the curved corners under cabin grazing light.

### Solution
Replacing extruded bevels with `createCurvedFrameRingGeometry(profile, angSegs)` — lofting a smooth 2D `[radialOffset, zOffset]` cross-section directly along the analytical superellipse perimeter and normal (`evalSuperellipse` / `evalSuperellipseNormal`) while projecting `z` onto `fuselageCurveZ(x, y)` — eliminates corner triangulation artifacts and gives continuous vertex normals.

---

## 6. Dynamic DPR Capping & Deterministic GPU Disposal

- **DPR Capping**: Unbounded `window.devicePixelRatio` (or hardcoded high multipliers) severely degrades full-screen `EffectComposer` + `UnrealBloomPass` frame times on HiDPI laptops. Capping DPR by quality tier (`high <= 2`, `auto <= 1.75 / 1.5`, `balanced <= 1.5`) keeps 60 FPS fluid while maintaining crisp edges.
- **Deterministic Cleanup (`disposeObject3D`)**: Switching between 4 shader-heavy scenes leaks GPU buffers unless every `BufferGeometry`, `Material`, `CanvasTexture`, `DataTexture`, and `ShaderMaterial` uniform texture is disposed. `disposeObject3D` traverses the scene graph with deduplication `Set`s and avoids disposing the shared `FocusEngine` `envRenderTarget` texture.
- **Transparent Draw Ordering**: `InstancedMesh` objects positioned at `(0, 0, 0)` sort by object origin rather than per-instance Z depth, which can cause exterior rain streaks to draw *after* the interior window glass. Assigning explicit `renderOrder` (`mist = 1`, `rain = 2`, `glass = 5`, `interior glow/steam = 8`) guarantees correct alpha compositing regardless of camera parallax.

---

## 7. `UnrealBloomPass` NaN Guardrails

A single `NaN` fragment inside `EffectComposer` spreads across mip levels in `UnrealBloomPass`, turning large regions of the frame black or white. In GLSL:
- Always guard `pow(max(x, 0.0), exp)` (especially when `x` comes from `dot()` or `1.0 - radius`).
- Guard denominators with `max(denom, 0.001)` before dividing.
- Clamp `smoothstep` / `mix` factors to `[0.0, 1.0]`.

---

## 8. WebAudio Clickless Synthesis & TypeScript 6.0 / `.NET` Tooling

- **WebAudio Lifecycle**: Modern Chromium/Edge blocks `AudioContext` creation/resume until a genuine user gesture. `SoundEngine` defers context creation until `hasUserGesture` is true, crossfades noise buffer boundaries (5% / up to 2048 samples) to eliminate loop clicks, and ramps all `AudioParam` changes via `linearRampToValueAtTime` after `cancelScheduledValues`.
- **TypeScript 6.0 (`TS5107`)**: `typescript@^6.0.2` treats `"esModuleInterop": false` in `tsconfig.json` as a deprecation error (`TS5107`). Setting `"esModuleInterop": true` keeps `npx tsc --noEmit` exit 0 cleanly.
- **Zero-Dependency Windows Launcher**: Compiling `Launcher.cs` with built-in `.NET Framework 4` (`C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`) targeting `/target:winexe` produces a tiny standalone `Launch.exe` without Electron or WebView2 bloat. Binding `TcpListener` strictly to `IPAddress.Loopback` and validating canonicalized paths (`Path.GetFullPath` + prefix check + blocking `..`, `:`, `\0`) prevents local network exposure and directory traversal.
