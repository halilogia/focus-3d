# Değişiklik Günlüğü (`CHANGELOG.md`)

Bu dosya [Keep a Changelog](https://keepachangelog.com/tr/1.0.0/) standardını izler.

## [2.1.3] - 2026-12-29

### Added
- **Son 7 günlük odak geçmişi (`src/state/focusHistory.ts`, `src/state/focusHistory.test.ts`, `src/state/useFocusStore.ts`, `src/components/SettingsDrawer.tsx`)**: Tamamlanan odak oturumları yerel tarih (`YYYY-MM-DD`) bazında `focus3d.v2.dailyHistory` anahtarında saklanır. Mevcut bugünkü `dailyStats` verisi ilk geçişte `focus3d.v2.dailyHistoryMigrated` bayrağıyla yalnızca bir kez aktarılır. Ayarlar çekmecesine 7 günlük sade çubuk grafik ve toplam süre/oturum özeti eklendi; kaydı olmayan günler kesik çizgi ve `—` ile açıkça gösterilir.
- **React hata sınırı (`src/components/ErrorBoundary.tsx`, `src/main.tsx`, `src/components/ThreeViewport.tsx`)**: WebGL başlatma ve çalışma zamanı hatalarında siyah ekran yerine sade Türkçe kurtarma ekranı sunulur.
- **Erişilebilirlik iyileştirmeleri**: `SettingsDrawer` için odak taşıma, geri dönüş, Tab focus trap ve `inert` desteği; `TopBar` için `aria-current`; `index.css` için `@media (prefers-reduced-motion: reduce)` ve artırılmış `--text-subtle` kontrastı (`0.54`).
- **Paket bölünmesi (`vite.config.ts`)**: `three` bağımlılığı `three-vendor` chunk'ına ayrıldı (`index`: `375.57 kB`, `three-vendor`: `606.22 kB`).

### Changed
- **ESLint 9 TypeScript kapsamı (`eslint.config.js`)**: Tüm `src/**/*.{ts,tsx}` dosyaları `@typescript-eslint` ile lint ediliyor; eski `.eslintrc.cjs` kaldırıldı.
- **CI ve başlatıcı sertleştirme**: `pages.yml` dosyasına `timeout-minutes: 15`, `release.yml` dosyasına lint/typecheck/test kapıları eklendi. `Launcher.cs` içine `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` başlıkları ve `BuildDist` için 120 sn zaman aşımı eklendi.
- **Zamanlayıcı ve ayar dayanıklılığı (`src/state/useFocusStore.ts`)**: Gece yarısı gün değişimi duraklatılmışken de (`visibilitychange`, `focus`, 60 sn interval) algılanır; `updateSettings` sayısal değerleri güvenli aralıklara sınırlar.
- **Ses ve performans optimizasyonları**: `SoundEngine` gürültü buffer'larını tembel (lazy) üretir ve eşit-güç overlap-add döngüsü kullanır. `CosmosScene` üzerindeki tam ekran `transmission` pass kaldırıldı; `tickMesh` yalnızca değer değiştiğinde upload edilir. `AirplaneScene` `CLOUD_SEA_FRAG` ve `WINDOW_GLASS_FRAG` shader'larına erken çıkış eklendi. `RainSanctuaryScene` kare başı `THREE.Color` tahsisleri kaldırıldı.

### Fixed
- **GPU bellek yönetimi (`src/engine/utils/dispose.ts`)**: `InstancedMesh.dispose()` çağrısı eklendi ve paylaşılan `THREE.Sprite` geometrisinin yanlışlıkla dispose edilmesi engellendi.
- **WebGL yaşam döngüsü (`src/engine/FocusEngine.ts`)**: `handleContextRestored` içinde `pmremGenerator` yenileme, DPR tazeleme ve `try/catch`; `handleContextLost` içinde rAF durdurma; kurucuda kısmi temizlik (`cleanupPartialInit`); güvenli `swapScene`; `setSize(w, h, false)`; `documentElement` `pointerleave` + `blur` ve `dispose()` sonunda `forceContextLoss()` eklendi.
- **GLSL doğruluk ve NaN düzeltmeleri**: `RainSanctuaryScene`, `AirplaneScene`, `CosmosScene` ve `ZenGardenScene` içindeki negatif/sıfır tabanlı `pow(...)` ifadeleri ve `ZenGardenScene` dağ shader'ındaki çift `toLinear()` dönüşümü düzeltildi.
- **Göreli favicon yolu (`index.html`)**: `/favicon.svg` yerine `./favicon.svg` kullanıldı; `description` ve `theme-color` meta etiketleri eklendi.
- **Ses motoru güvenliği (`src/audio/SoundEngine.ts`)**: `setEnabled` `.catch()`, StrictMode/dispose yarışlarına karşı `lifecycleId`, `new AudioCtx()` `try/catch`, iOS `'interrupted'` desteği ve `volume = 0` iken zil sessizliği eklendi.
- **Kısayol ve Escape davranışı (`src/App.tsx`)**: `Escape` tuşu slider odaklıyken de çekmeceyi kapatır; çekmece açıkken arka plan kısayolları engellenir.

## [2.1.2] - 2026-12-25

### Added
- **Canlı demo ve otomatik dağıtım**: `vite.config.ts` göreli varlık yollarına (`base: './'`) alındı; `.github/workflows/pages.yml` derlemeyi GitHub Pages'e yayınlar. README'ye canlı demo ve Releases bağlantıları eklendi.
- **CI ve test altyapısı**: `.github/workflows/ci.yml` her push/PR'da lint, typecheck, Vitest testleri ve build çalıştırır; `npm run typecheck` ve `npm test` script'leri eklendi. `src/state/useFocusStore.test.ts` zamanlayıcı yardımcılarını ve önayarları doğrular.
- **Windows sürüm paketi**: `.github/workflows/release.yml` `v*` etiketlerinde `Launcher.cs` dosyasını derleyip `dist/` ile birlikte `focus-3d-windows-v*.zip` olarak GitHub Releases'e yükler.
- **Güvenlik hijyeni**: `SECURITY.md` ve `.github/dependabot.yml` eklendi.

### Changed
- Derlenmiş `Launch.exe` artık git deposunda izlenmez (`.gitignore`); indirilebilir sürüm paketi Releases üzerinden sunulur.

## [2.1.1] - 2026-12-24

### Fixed
- **SoundEngine StrictMode yaşam döngüsü (`src/audio/SoundEngine.ts`, `src/App.tsx`)**: `activate()` / `dispose()` çifti eklendi; React StrictMode'un geliştirme modundaki simüle unmount/remount döngüsünde ses motoru kalıcı olarak `disposed` kalmıyor. Tüm `setTimeout` kimlikleri (`Set<number>`) takip edilip `dispose()` sırasında `clearTimeout` ile iptal ediliyor; chime, sahne geçişi ve damla/çan temizleme davranışı korunuyor. `dispose()` ayrıca `hasUserGesture` ve `smoothedEnergy` durumunu sıfırlıyor.
- **Saf state updater'ları (`src/state/useFocusStore.ts`, `src/App.tsx`)**: `toggleActive`, `updateSettings` ve `applyPreset` içindeki yan etkiler (`setRemainingMs` çağrıları ve `endTimestampRef` mutasyonları) updater dışına taşındı; `isActiveRef` eklendi. `toggleActive` artık `remainingMsRef` kullanıyor ve bağımlılık dizisi boş; global `keydown` dinleyicisi 200 ms'lik tick'lerde yeniden bağlanmıyor. StrictMode çift updater çağrısında duraklat/devam ve preset değişimi süre kayması yapmıyor.
- **GPU post-processing temizliği (`src/engine/FocusEngine.ts`)**: `dispose()` artık `UnrealBloomPass`, `ShaderPass(Cinematic)`, `OutputPass` ve `RenderPass` kaynaklarını da serbest bırakıyor. `handleContextRestored` başına `disposed` koruması eklendi ve bağlam geri geldiğinde `composer.setSize` + bloom çözünürlüğü yenileniyor.
- **Tekil kalite güncellemesi (`src/components/ThreeViewport.tsx`)**: Ayrı `setQuality` effect'i kaldırıldı; kalite değişimi yalnızca `updateState` üzerinden tek kez uygulanıyor.

## [2.1.0] - 2026-12-17

### Added
- **Uçak Camı (`AirplaneScene.ts`) — Boeing 787 / A350 Stratosferik Kabin Deneyimi**:
  - Kavisli kompozit kabin yan duvarında panel dikişleri, yapısal kaburga destekleri, tavan bagaj bölmesi dudağı ve sıcak/soğuk ortam yıkamalı üst LED gizli aydınlatma şeridi (`cove lighting`).
  - Ön alt yanlarda koyu deri kolçaklar ve konsollar (sol konsolda sıcak seramik seyahat kupası ve okuma ışığı havuzu; orta `FocusDock` alanı tamamen açık), duvar tipi elektrokromik karartma halkası düğmesi, iç camda akrilik nefes deliği buz halosu ve güneşlik tutamağı.
  - Prosedürel kanat üst yüzey dokusu (panel dikişleri, kaburga çizgileri, kaydırmaz yürüyüş şeridi, `NO STEP` işaretleri), 3 adet şekillendirilmiş flap kanosu, statik boşaltma fitilleri, gece kanat inceleme spot ışığı ve 20 kavisli döner fan kanatlı + spiral konili turbofan motor.
  - Bulut denizindeki aralıklardan görünen uzak altın gece şehir ışıkları ve otoyol ağı (`progress < 0.55`), kraterli özel GLSL Ay diski ve gece stratosferinde hafif Kuzey Işıkları (Aurora) şeridi.
- **Zen Bahçesi (`ZenGardenScene.ts`) — Ay Işıklı Kyoto Tapınak Avlusu ve Koi Göleti**:
  - Taş kaideler üzerine oturtulmuş sedir *engawa* verandası, *kumiko* kafesli ve sıcak mum titreşimli parlayan GLSL *shoji* sürgülü kağıt panelleri, mertekli ve kiremit nervürlü kavisli *kawara* çatı saçağı, kıvrılan GLSL tütsü dumanlı taş buhurdanlık ve örgü bambu *takegaki* bahçe çiti.
  - Katmanlı sisli Kyoto dağ siluetleri, kraterli GLSL Ay ve gece bulutları.
  - Işıklı yosunlu bazalt *Iwakura* kayaları ve ön plan *Tobi-ishi* basamak taşları, altıgen oymalı *Tōrō* taş feneri, 175 katmanlı gül/krem/allık sakura çiçek kümeli salkım sakura ağacı.
  - Saydam ayna gölet içinde sinüzoidal yüzen 5 adet `Kohaku`/`Yamabuki` Koi balığı, 7 nilüfer yaprağı, 2 parlayan lotus çiçeği, taş *tsukubai* haznesi, sürekli akan su akıntısı ve gölet dalga halkalarıyla senkronize sallanan *shishi-odoshi* bambu çeşmesi.
- **Görsel Doğrulama**: `screenshots/v2.1.0/` altında tüm 8 masaüstü (`1440×900`) ve mobil (`390×844`) Playwright WebGL ekran görüntüsü ile doğrulandı.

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
