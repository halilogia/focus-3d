# Focus 3D v2.1.1 — Technical Architecture

Focus 3D v2.1.1 is a distraction-free 3D focus timer and atmospheric sanctuary built with **pure Three.js (`r183`)**, **custom GLSL shaders**, **procedural WebAudio synthesis**, a **React 19 (`StrictMode`) + TypeScript 6.0 minimalist glass HUD**, and a **zero-dependency native Windows launcher (`Launch.exe`)**.

---

## 1. System Overview

The application decouples the 60 FPS WebGL rendering engine (`src/engine/`), procedural audio synthesizer (`src/audio/`), and React HUD (`src/components/`, `src/state/`) through narrow, explicitly typed contracts in `src/types.ts` and `src/engine/types.ts`. React never mounts or reconciles 3D scene graph nodes; `ThreeViewport` mounts a single `FocusEngine` instance once and streams lightweight `EngineStateSnapshot` updates (`progress`, `isActive`, `phase`, `isBreak`, `quality`, `audioEnergy`) into it. Quality changes flow through a single `updateState({ quality })` effect (which calls `setQuality` only when the tier differs); there is no duplicate quality effect.

```mermaid
flowchart TD
    Launcher["Launch.exe (Launcher.cs)"] -->|"127.0.0.1:41735 + Edge/Chrome --app"| Browser["Desktop / Browser Runtime"]
    Browser --> App["App.tsx (Shortcuts & Layout)"]
    App --> Store["useFocusStore.ts (Wall-Clock Timer + localStorage)"]
    App --> Audio["SoundEngine.ts (Procedural WebAudio API)"]
    App --> Viewport["ThreeViewport.tsx (Canvas Host & rAF Audio Bridge)"]
    App --> HUD["TopBar / FocusDock / SettingsDrawer / ZenOverlay"]

    Store -->|"progress, isActive, phase, isBreak, quality"| Viewport
    Audio -->|"getEnergy() 0..1"| Viewport
    Viewport -->|"setScene / updateState / setQuality"| Engine["FocusEngine.ts (WebGLRenderer + EffectComposer)"]
    Engine -->|"createFocusScene(id)"| Catalog["SCENE_CATALOG (scenes/index.ts)"]
    Catalog --> Cosmos["CosmosScene ('cosmos')"]
    Catalog --> Airplane["AirplaneScene ('airplane')"]
    Catalog --> Sanctuary["RainSanctuaryScene ('sanctuary')"]
    Catalog --> Zen["ZenGardenScene ('zen')"]
```

---

## 2. Directory Structure

```text
focus-3d/
├── Launcher.cs                   # Native .NET 4 WinForms tray host + loopback HTTP server
├── Launch.exe                    # Compiled zero-dependency Windows GUI executable
├── icon.png / icon.ico           # Supersampled singularity app icon (512px PNG & 6-size ICO)
├── index.html                    # Entry HTML (#06070a dark canvas, Inter & JetBrains Mono)
├── package.json                  # v2.1.1 (react, react-dom, three, lucide-react)
├── tsconfig.json                 # Strict TypeScript 6.0 configuration (esModuleInterop: true)
├── vite.config.ts                # Vite 8 build configuration
├── public/
│   └── favicon.svg               # Vector singularity favicon
├── screenshots/
│   ├── v2.1.0/                   # Current versioned QA screenshots (01-cosmos .. 08-mobile-zen-390x844)
│   └── v2.0.0/                   # Archived v2.0 QA screenshots (01-cosmos .. 08-mobile-390x844)
└── src/
    ├── App.tsx                   # Root shell, keyboard shortcuts, audio/engine orchestration
    ├── index.css                 # Minimalist frosted-glass HUD & responsive layout styles
    ├── main.tsx                  # React 19 root mount
    ├── types.ts                  # Shared app, timer, quality, and EngineStateSnapshot types
    ├── audio/
    │   └── SoundEngine.ts        # Procedural WebAudio beds, chimes, binaural layer & analyser
    ├── state/
    │   └── useFocusStore.ts      # Drift-resistant timer, presets & localStorage persistence
    ├── components/
    │   ├── ThreeViewport.tsx     # WebGL container, lifecycle & audioEnergy rAF streamer
    │   ├── TopBar.tsx            # Brand dot, 4-world pill switcher, 4 icon buttons
    │   ├── FocusDock.tsx         # Bottom-center frosted glass timer, intention & controls
    │   ├── SettingsDrawer.tsx    # Slide-over drawer (presets, durations, audio, quality, stats)
    │   └── ZenOverlay.tsx        # HUD-hidden 2px progress hairline + hover exit pill
    └── engine/
        ├── FocusEngine.ts        # Pure Three.js renderer, composer, controls & lifecycle
        ├── types.ts              # FocusScene, SceneInitContext, SceneCameraDefaults, ScenePostConfig
        ├── utils/
        │   ├── dispose.ts        # Recursive GPU geometry, material & texture disposal
        │   ├── shaders.ts        # GLSL_NOISE_CHUNK & CinematicPostShader
        │   └── textures.ts       # Procedural CanvasTexture / DataTexture generators
        └── scenes/
            ├── index.ts          # SCENE_CATALOG metadata & createFocusScene factory
            ├── CosmosScene.ts    # Singularity black hole, astrolabe & crystal shards
            ├── AirplaneScene.ts  # Curved cabin window, Rayleigh/Mie sky, wing & turbofan
            ├── RainSanctuaryScene.ts # Rain-on-glass pavilion, alpine lake, lamp & steaming mug
            └── ZenGardenScene.ts # Raked karesansui sand, mirror pond, Toro lantern & fireflies
```

---

## 3. Pure Three.js Engine (`FocusEngine.ts`)

`FocusEngine` encapsulates the WebGL lifecycle without `@react-three/fiber` overhead or virtual-DOM churn:

1. **Renderer & Color Pipeline**:
   - `THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', alpha: false })`
   - `ACESFilmicToneMapping` and `SRGBColorSpace` output, clear color `#06070a`.
   - **Dynamic DPR Capping** (`computePixelRatio`):
     - `high`: `min(devicePixelRatio, 2)`
     - `balanced`: `min(devicePixelRatio, 1.5)`
     - `auto`: `min(devicePixelRatio, 1.75)` when `navigator.hardwareConcurrency >= 6`, else `min(devicePixelRatio, 1.5)`.
   - **Offline IBL Environment**: Precomputes `RoomEnvironment` once via `PMREMGenerator` into `envRenderTarget`, disposes the temporary `RoomEnvironment` scene, and assigns `scene.environment` if unset (defaulting `scene.environmentIntensity` to `0.12` unless overridden by the scene).
2. **Post-Processing Pipeline (`EffectComposer`)**:
   ```mermaid
   flowchart LR
       Render["RenderPass (Linear HDR Scene)"] --> Bloom["UnrealBloomPass (strength, radius, threshold)"]
       Bloom --> Cinematic["ShaderPass (CinematicPostShader: Vignette, Grain, uFade)"]
       Cinematic --> Output["OutputPass (ACESFilmicToneMapping + LinearToSRGB)"]
   ```
   Every scene provides its own `ScenePostConfig` (`bloomStrength`, `bloomRadius`, `bloomThreshold`, `vignetteIntensity`, `exposure`), applied automatically when initializing or swapping scenes.
3. **Smooth Transitions, Controls & Smoothing**:
   - `setScene(id)` drives a `fadePhase` state machine (`fadingOut` -> `swapScene(nextId)` -> `fadingIn`) via `CinematicPostShader`'s `uFade` uniform so world transitions dissolve cleanly through `#06070a` without harsh cuts.
   - `OrbitControls` is instantiated only when `cameraDefaults.enableOrbit` is `true` (currently `CosmosScene` and `ZenGardenScene`), configured with damping (`0.055`), disabled panning, and clamped distance/polar angles.
   - Pointer parallax smoothly interpolates normalized pointer coordinates (`exp(-5.5 * delta)`), shifting either `camera.position` (fixed-window scenes) or `controls.target` (orbitable scenes).
   - `progress` and `audioEnergy` are exponentially smoothed (`exp(-9 * delta)` and `exp(-12 * delta)`), snapping on large jumps (`> 0.65`) such as timer resets.
4. **Resilience & Cleanup**:
   - `ResizeObserver` + `window` resize listeners synchronize camera aspect, renderer, `EffectComposer`, `UnrealBloomPass` resolution, and `activeScene.resize(width, height)`.
   - `webglcontextlost` pauses the render loop (`contextLost = true`); `webglcontextrestored` guards on `this.disposed`, rebuilds `envRenderTarget` from `RoomEnvironment`, re-initializes the active scene, and refreshes `EffectComposer` / bloom resolution with `setSize(width, height)`.
   - `dispose()` cancels `requestAnimationFrame`, unbinds all DOM observers/listeners, disposes `OrbitControls`, `activeScene`, each post-processing pass (`RenderPass`, `UnrealBloomPass`, `ShaderPass`, `OutputPass`), `EffectComposer`, `envRenderTarget`, `pmremGenerator`, and `WebGLRenderer`, and cleans up `window.__FOCUS_DEBUG__`. Pass-level disposal is required because Three.js `EffectComposer.dispose()` only frees its internal render targets and copy pass.

---

## 4. Scene Contract & World Catalog

Every world implements `FocusScene` (`src/engine/types.ts`) and is registered in `SCENE_CATALOG` (`src/engine/scenes/index.ts`):

```ts
export interface FocusScene {
  readonly id: SceneId
  readonly scene: THREE.Scene
  readonly cameraDefaults: SceneCameraDefaults
  readonly postConfig: ScenePostConfig
  init(ctx: SceneInitContext): void
  update(elapsed: number, delta: number, state: EngineStateSnapshot): void
  resize(width: number, height: number): void
  dispose(): void
}
```

| Order | `SceneId` | Turkish Label | Orbit | Camera Pos / Target | Key Shader & Geometry Highlights |
| --- | --- | --- | --- | --- | --- |
| 1 | `cosmos` | `Kozmos` | Yes | `[0, 1.75, 13.0]` -> `[0, -0.68, 0]` | Volumetric FBM nebula sky, black hole event horizon + Fresnel photon halo + swirling accretion disk, 3 astrolabe gimbals, GLSL progress arc + 60 ticks, 2,480–2,800 instanced crystal shards |
| 2 | `airplane` | `Uçak Camı` | No | `[-0.30, 0.14, 4.65]` -> `[0.12, -0.04, -2.5]` | Curved fuselage wall, lofted superellipse frame (`createCurvedFrameRingGeometry`), motorized shade, frost glass shader, Rayleigh/Mie night-to-dawn sky, FBM cloud sea, swept wing + spinning turbofan + nav/strobe lights |
| 3 | `sanctuary` | `Yağmurlu Kabin` | No | `[0, 1.38, 4.15]` -> `[0, 1.32, -1.8]` | Raindrops-on-glass shader (sliding drops, trails, condensation, lamp/moon speculars), alpine lake ripples + moonpath + distant cabin reflections, 3 layered ridges, 1,220–1,400 rain streaks, oak desk + lamp + steaming mug |
| 4 | `zen` | `Zen Bahçesi` | Yes | `[0, 3.6, 8.8]` -> `[0, 0.2, 0]` | Procedural raked karesansui sand grooves curving around basalt *Sanzon-seki* rocks & pond, mirror pond with *shishi-odoshi* concentric ripples, flickering Toro lantern, sweeping sakura branch, 405–440 petals, 205–250 fireflies |

Every scene delegates resource cleanup in `dispose()` to `disposeObject3D(this.scene)` (`src/engine/utils/dispose.ts`), which walks the scene graph once, deduplicates shared instances via `Set`, disposes all `BufferGeometry`, `Material`, material property textures, and `ShaderMaterial` uniform textures without touching shared environment render targets.

---

## 5. Procedural WebAudio (`SoundEngine.ts`)

`SoundEngine` synthesizes all ambient soundscapes and transition chimes offline in the browser with zero external audio assets:

- **Audio Graph**: `[Active Scene Bed] -> bedBus -> masterGain -> AnalyserNode (fftSize: 256) -> destination` (plus direct chime bus to `destination`).
- **Lazy Gesture Unlock**: `AudioContext` is created and resumed only after a user gesture (`pointerdown` / `keydown` or explicit UI action via `unlock()`). Precomputed 5-second seamless crossfaded pink and brown noise `AudioBuffer` loops prevent seam clicks.
- **StrictMode-Safe Lifecycle & Timers**: `App` keeps one `SoundEngine` instance in `useMemo` and runs an `activate()` / `dispose()` effect declared before the audio sync effects, so React StrictMode's simulated unmount/remount in dev does not leave the engine permanently disposed. Every `setTimeout` is registered in a `pendingTimers: Set<number>` and cancelled in `dispose()`; `dispose()` resets `hasUserGesture` and `smoothedEnergy`.
- **Clickless Gain Ramps**: All volume, mute, bed crossfade (`0.65s`), and binaural transitions use `cancelScheduledValues` + `setValueAtTime` + `linearRampToValueAtTime`.
- **Scene Beds**:
  - `cosmos`: Filtered drone (`65 Hz` sine, `98 Hz` triangle, `196 Hz` sine) through an LFO-swept (`0.055 Hz`) `280 Hz` lowpass + optional `200 Hz` left / `210 Hz` right binaural alpha beat (`10 Hz`).
  - `airplane`: `165 Hz` lowpass brown noise + `460 Hz` lowpass pink noise + `110 Hz` / `220 Hz` turbine hum.
  - `sanctuary`: Band-limited rain-on-glass pink noise (`520 Hz`–`3400 Hz`) + `115 Hz` lowpass cabin rumble + randomized `950`–`2600 Hz` swept sine glass droplet pings.
  - `zen`: Slow LFO-modulated (`0.068 Hz`) bandpass pink wind + `140 Hz` brown air bed + sparse stereo-panned pentatonic harmonic bell tones (`293.66`–`659.25 Hz`).
- **Visual Coupling**: `ThreeViewport` polls `soundEngine.getEnergy()` per `requestAnimationFrame` (RMS of time-domain `AnalyserNode` bytes smoothed with `0.86 / 0.14` EMA) and forwards `audioEnergy` into `FocusEngine` to subtly modulate visual shimmer/glow.

---

## 6. Timer State & Persistence (`useFocusStore.ts`)

- **Drift-Resistant Wall-Clock Timing**: Running intervals sample `Date.now()` against `endTimestampRef` every `200 ms` instead of decrementing a counter, preventing browser tab throttling drift.
- **Phase Cycle**: `focus` -> `shortBreak` -> `focus` ..., promoting to `longBreak` after `cyclesBeforeLongBreak` focus completions. Presets: `Pomodoro (25/5)`, `Derin Odak (50/10)`, and `Ultradian (90/20)`.
- **Persistence (`localStorage`)**: Stores `focus3d.v2.sceneId`, `focus3d.v2.settings`, `focus3d.v2.intention`, and `focus3d.v2.dailyStats` (`YYYY-MM-DD`, auto-resetting on midnight/day rollover).
- **Title Sync**: Updates `document.title` to `MM:SS • Faz — Focus 3D` while running, resetting to `Focus 3D` when paused/idle.
- **StrictMode-Safe State Updates**: `setState` updaters stay pure — `toggleActive`, `updateSettings`, and `applyPreset` read `isActiveRef`/`settingsRef`/`remainingMsRef` and perform side effects outside the updater. `toggleActive` has an empty dependency array, so the global `keydown` listener in `App.tsx` no longer rebinds on every 200 ms tick.

---

## 7. QA Bridge & Native Windows Launcher (`Launcher.cs`)

### `window.__FOCUS_DEBUG__`
Exposed by `FocusEngine` for deterministic headless Playwright verification:
- `setScene(id: SceneId)`: Immediate scene switch without fade delay (`uFade = 1`).
- `setState(partial: Partial<EngineStateSnapshot>)`: Direct state override synced immediately into `smoothedState`.
- `getSceneId() / getState()`: Introspection of active scene and smoothed snapshot.

### Native Windows Launcher (`Launcher.cs` -> `Launch.exe`)
Compiled with `.NET Framework 4` (`csc.exe`, zero external runtime dependencies):
- **Single-Instance Guard**: `Mutex("Local\\Focus3D_App_Launcher")`. Subsequent launches read the bound port from `%TEMP%\focus3d-port.txt` (default `41735`), re-open the app window (unless `--no-open` is passed), and exit.
- **Auto-Build Fallback**: Resolves `dist\index.html` beside the executable; if absent, runs `cmd.exe /c npm run build` hidden and reports errors in Turkish via `MessageBox`.
- **Loopback Static HTTP Server (`StaticServer`)**: Binds strictly to `IPAddress.Loopback` (`127.0.0.1`), preferring `41735` and falling back to OS port `0`. Enforces path-traversal protection (`..`, `:`, `\0` rejected, prefix check against `_root`), serves accurate MIME types with `Content-Length`, `Cache-Control: no-cache`, `Connection: close`, and extension-less SPA fallback to `index.html`.
- **App Mode & System Tray (`TrayContext`)**: Launches Edge (`msedge.exe`) or Chrome (`chrome.exe`) in `--app=<url> --window-size=1440,900` mode (falling back to default shell browser). Installs a `NotifyIcon` using the embedded `icon.ico` with double-click open and a Turkish context menu (`Focus 3D'yi Aç`, `Tarayıcıda Aç`, `Çıkış`) that cleanly stops the listener, removes the temp port file, and exits.
