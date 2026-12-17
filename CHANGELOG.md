# Değişiklik Günlüğü (`CHANGELOG.md`)

Bu dosya [Keep a Changelog](https://keepachangelog.com/tr/1.0.0/) standardını izler.

## [2.0.0] - 2026-12-17

### Added
- **Saf Three.js Motoru (`src/engine/`)**:
  - `FocusEngine.ts`: `ACESFilmicToneMapping`, `SRGBColorSpace`, kaliteye duyarlı DPR sınırı (`high <= 2`, `auto <= 1.75`, `balanced <= 1.5`), çevrimdışı `PMREMGenerator` + `RoomEnvironment`, `OrbitControls` + imleç paralaksı, `ResizeObserver`, WebGL bağlam kaybı yönetimi ve `window.__FOCUS_DEBUG__` köprüsü.
  - `EffectComposer` post-processing: `RenderPass`, `UnrealBloomPass`, `ShaderPass(CinematicPostShader)` ve `OutputPass`.
  - `src/engine/utils/{dispose,shaders,textures}.ts`: GPU bellek temizliği (`disposeObject3D`), GLSL gürültü blokları (`GLSL_NOISE_CHUNK`) ve prosedürel doku üreticileri.
- **4 Prosedürel GLSL Dünya (`src/engine/scenes/`)**:
  - `CosmosScene.ts` (*Kozmos*): Nebula gökyüzü, 3.200–3.600 yıldız, olay ufku + FBM yığılma diski, 3 astrolab halkası, ilerleme yayı ve kristal parçacıklar.
  - `AirplaneScene.ts` (*Uçak Camı*): Kavisli gövde, yumuşak profilli oval pencere çerçevesi, cam parlaması/buzlanma shader'ı, geceden şafağa Rayleigh/Mie gökyüzü, FBM bulut denizi, süpürülmüş kanat ve dönen turbofan.
  - `RainSanctuaryScene.ts` (*Yağmurlu Kabin*): Cam üzerinde akan yağmur damlası shader'ı, dalgalı ve ay yansımalı dağ gölü, sis katmanları, 1.220–1.400 yağmur çizgisi, meşe masa, sıcak lamba ve dumanlı kupa.
  - `ZenGardenScene.ts` (*Zen Bahçesi*): Tırmıklanmış kum ve ayna gölet shader'ları, yosunlu bazalt kayalar, taş fener, bambu `shishi-odoshi`, sakura dalı, süzülen yapraklar ve ateşböcekleri.
- **Prosedürel Ses ve Durum Yönetimi**:
  - `src/audio/SoundEngine.ts`: 4 dünyaya özel WebAudio sentezi, Kozmos için 200L/210R binaural beat, `focusComplete`/`breakComplete` zil akorları, tıklamasız gain geçişleri ve `getEnergy()` ses enerjisi okuması.
  - `src/state/useFocusStore.ts`: `Date.now()` tabanlı duvar saati zamanlayıcısı, `Pomodoro (25/5)` / `Derin Odak (50/10)` / `Ultradian (90/20)` önayarları, `localStorage` kalıcılığı, günlük sıfırlanan istatistikler ve `document.title` senkronizasyonu.
- **Minimalist Türkçe Arayüz (`src/components/`)**:
  - `ThreeViewport.tsx`, `TopBar.tsx`, `FocusDock.tsx`, `SettingsDrawer.tsx`, `ZenOverlay.tsx`, `App.tsx`, `index.css`.
  - Satır içi odak niyeti düzenleme, Zen modu (`H`), tam ekran (`F`) ve duyarlı mobil (`<= 760px`) düzen.
- **İkonlar, Yerel Başlatıcı ve Dokümantasyon**:
  - `icon.png`, çok katmanlı `icon.ico`, `public/favicon.svg`.
  - `Launcher.cs` → `Launch.exe`: Tekil örnek `Mutex`, `127.0.0.1` loopback HTTP sunucusu, yol geçiş koruması, Edge/Chrome `--app` modu ve sistem tepsisi menüsü.
  - `screenshots/v2.0.0/` altında 8 görsel doğrulama ekran görüntüsü ve proje dokümantasyonu (`README.md`, `DESIGN.md`, `ARCHITECTURE.md`, `KNOWLEDGE.md`, `TASKS.md`, `ROADMAP.md`, `CHANGELOG.md`, `AGENTS.md`).

### Changed
- `package.json`: Sürüm `2.0.0` olarak güncellendi; `@react-three/fiber` ve `@react-three/drei` kaldırılarak doğrudan `three` kullanımına geçildi.
- `index.html`: `<html lang="tr">`, `Inter` ve `JetBrains Mono` font yüklemesi ile `#06070a` koyu başlangıç zemini eklendi.
- `tsconfig.json`: TypeScript 6.0 uyumluluğu için `"esModuleInterop": true` ayarlandı.

### Fixed
- `FocusEngine.ts`: `RoomEnvironment` için varsayılan `scene.environmentIntensity` değeri `0.12` düzeyine çekilerek karanlık gece sahnelerindeki beyaz yıkılma giderildi.
- `CosmosScene.ts`, `AirplaneScene.ts`, `RainSanctuaryScene.ts`, `ZenGardenScene.ts`: Özel `ShaderMaterial` renkleri `OutputPass` (`ACESFilmicToneMapping` + `LinearToSRGB`) için lineer RGB uzayına kalibre edildi; `RainSanctuaryScene.ts` ve `ZenGardenScene.ts` içindeki `vec2` `xz.z` GLSL swizzle hataları `xz.y` olarak düzeltildi.

### Removed
- Eski prototip dosyaları kaldırıldı: `src/App.css`, `src/components/Scene.tsx`, `src/components/AirplaneWindowScene.tsx`, `src/assets/hero.png`, `src/assets/react.svg`, `src/assets/vite.svg`, `public/icons.svg`.

## [0.0.0] - İlk Prototip
- React Three Fiber + Drei tabanlı başlangıç odak zamanlayıcısı prototipi (`Scene.tsx`, `AirplaneWindowScene.tsx`).
