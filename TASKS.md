# Focus 3D — Görev Takibi (`TASKS.md`)

## v2.1.1 — Kararlılık ve Yaşam Döngüsü Düzeltmeleri (2026-12-24)
- [x] `SoundEngine`: `activate()` / `dispose()` çifti ile StrictMode remount desteği; tüm `setTimeout` kimlikleri `Set<number>` içinde takip edilip `dispose()` sırasında iptal ediliyor
- [x] `useFocusStore`: `isActiveRef` ile `toggleActive`, `updateSettings`, `applyPreset` updater'ları saflaştırıldı; `toggleActive` bağımlılıkları boşaltıldı, `App.tsx` klavye dinleyicisi gereksiz yeniden bağlanmıyor
- [x] `FocusEngine`: `RenderPass`, `UnrealBloomPass`, `ShaderPass`, `OutputPass` pass'ları dispose ediliyor; `webglcontextrestored` için `disposed` koruması ve `composer.setSize` yenilemesi eklendi
- [x] `ThreeViewport`: çift kalite güncelleme effect'i kaldırıldı; kalite yalnızca `updateState` üzerinden akıyor
- [x] `npx tsc --noEmit`, `npm run lint`, `npm run build` hatasız geçti (çalışma zamanı ses/timer kontrolü kullanıcı testinde)

## v2.1.0 — Zengin Sahne Detayları (2026-12-17)
- [x] `AirplaneScene`: kavisli kabin panel dikişleri, deri kolçaklar, seyahat kupası, elektrokromik karartma, kanat panel dokusu, 20 kanatlı turbofan, gece şehir ışıkları, kraterli Ay ve Aurora
- [x] `ZenGardenScene`: *engawa* verandası, *kumiko* kafesli *shoji* panelleri, *kawara* çatı, tütsü dumanı, *takegaki* çiti, Kyoto dağ siluetleri, *Iwakura* kayaları, *Tōrō* feneri, 175 kümeli sakura, 5 Koi, nilüfer/lotus, *tsukubai* ve *shishi-odoshi*
- [x] `screenshots/v2.1.0/` altında 8 güncel doğrulama ekran görüntüsü

## v2.0.0 — Tamamlanan Ana Hatlar

### 1. Çekirdek 3D Motoru (`Engine Core`)
- [x] `@react-three/fiber` ve `@react-three/drei` bağımlılıklarını kaldırıp saf `three` (`^0.183.2`) + `TypeScript` mimarisine geçiş (`package.json` `v2.0.0`)
- [x] `src/types.ts` ve `src/engine/types.ts` içinde paylaşılan sözleşmelerin tanımlanması (`SceneId`, `TimerPhase`, `QualityTier`, `EngineStateSnapshot`, `FocusScene`)
- [x] `src/engine/FocusEngine.ts`: `WebGLRenderer` (`ACESFilmicToneMapping`, `SRGBColorSpace`), kalite bazlı DPR sınırlaması, çevrimdışı `PMREMGenerator` + `RoomEnvironment` (`environmentIntensity: 0.12`), `OrbitControls` + imleç paralaksı, `ResizeObserver`, `webglcontextlost`/`restored` kurtarma ve `uFade` sahne geçişleri
- [x] Post-processing zinciri: `RenderPass` → `UnrealBloomPass` → `ShaderPass(CinematicPostShader)` → `OutputPass`
- [x] `src/engine/utils/{dispose,shaders,textures}.ts` ile deterministik GPU bellek temizliği (`disposeObject3D`) ve prosedürel doku/gürültü yardımcıları
- [x] `window.__FOCUS_DEBUG__` (`setScene`, `setState`, `getSceneId`, `getState`) QA köprüsü

### 2. Dört Prosedürel GLSL Dünya (`src/engine/scenes/`)
- [x] `SCENE_CATALOG` kayıt defteri (`src/engine/scenes/index.ts`): `cosmos`, `airplane`, `sanctuary`, `zen`
- [x] `CosmosScene.ts` (**Kozmos**): Hacimsel GLSL nebula gökyüzü, 3.200–3.600 yıldız, olay ufku + Fresnel foton halesi + FBM yığılma diski, 3 katmanlı astrolab halkaları, ilerleme yayı + 60 dakika işareti, 2.480–2.800 kristal parçacık
- [x] `AirplaneScene.ts` (**Uçak Camı**): Kavisli gövde duvarı, yumuşak profilli oval pencere çerçevesi + cam parlaması/buzlanma GLSL shader'ı, ilerlemeye bağlı Rayleigh/Mie geceden şafağa gökyüzü, FBM bulut denizi, kanat/winglet ve dönen turbofan motor + navigasyon ışıkları
- [x] `RainSanctuaryScene.ts` (**Yağmurlu Kabin**): Cam üzerinde akan yağmur damlaları GLSL shader'ı, dalgalı ve ay yansımalı dağ gölü, katmanlı çam/dağ siluetleri, sis, 1.220–1.400 `InstancedMesh` yağmur çizgisi, meşe masa + sıcak masa lambası + dumanlı kupa
- [x] `ZenGardenScene.ts` (**Zen Bahçesi**): Tırmıklanmış kum ve ayna gölet GLSL shader'ları, yosunlu bazalt kayalar, titreşen taş fener (`Toro`), bambu `shishi-odoshi`, sakura dalı, 410–460 süzülen yaprak ve 210–260 ateşböceği

### 3. Minimalist Türkçe Arayüz & Prosedürel Ses (`UI & WebAudio`)
- [x] `src/audio/SoundEngine.ts`: 4 sahneye uyarlı %100 prosedürel WebAudio sentezi, kullanıcı etkileşiminde tembel `AudioContext` açılışı, tıklamasız `linearRampToValueAtTime` geçişleri, Kozmos için 200L/210R binaural katmanı, `playChime('focusComplete' | 'breakComplete')`, yumuşatılmış `getEnergy()`
- [x] `src/state/useFocusStore.ts`: Duvar saati (`Date.now()`) tabanlı sapmasız zamanlayıcı, `Pomodoro (25/5)` / `Derin Odak (50/10)` / `Ultradian (90/20)` önayarları, `localStorage` kalıcılığı, günlük sıfırlanan `dailyStats`, `document.title` senkronizasyonu
- [x] `ThreeViewport.tsx`, `TopBar.tsx`, `FocusDock.tsx`, `SettingsDrawer.tsx`, `ZenOverlay.tsx`, `App.tsx`, `index.css`, `main.tsx`: Sıfır görsel gürültülü cam arayüz, satır içi niyet düzenleme, `Space`/`R`/`1`–`4`/`H`/`M`/`F`/`Escape` kısayolları ve `<= 760px` mobil yerleşim

### 4. Kalite Güvencesi & Görsel Doğrulama
- [x] `npx tsc --noEmit`, `npm run lint` ve `npm run build` çıkış kodu `0` ile doğrulandı
- [x] Headless Chromium WebGL (Playwright) ile `1440x900` ve `390x844` çözünürlüklerinde konsol/shader hatasız test edildi
- [x] `screenshots/v2.0.0/` altında 8 doğrulama ekran görüntüsü (`01-cosmos.png` – `08-mobile-390x844.png`) üretildi ve incelendi

### 5. Yerel Windows Başlatıcı & İkon
- [x] 1024px süper örneklemeden türetilen `icon.png` (512×512), çok katmanlı `icon.ico` (256→16) ve vektör `public/favicon.svg`
- [x] `Launcher.cs` → `Launch.exe` (tekil örnek `Mutex`, `127.0.0.1` loopback `TcpListener`, yol geçiş koruması, Edge/Chrome `--app` modu, sistem tepsisi `NotifyIcon`)

### 6. Dokümantasyon
- [x] `README.md`, `DESIGN.md`, `ARCHITECTURE.md`, `KNOWLEDGE.md`, `TASKS.md`, `ROADMAP.md`, `CHANGELOG.md`, `AGENTS.md`

---

## v2.0 Sonrası Açık İş Listesi (Backlog)

- [ ] **Kozmos alt halka açıklığı**: `1440x900` çözünürlükte dış ilerleme halkasının alt dakika işaretlerini `FocusDock` üst kenarından birkaç piksel yukarı alacak ince kamera/ölçek ayarı
- [ ] **Mobil Yağmurlu Kabin kadrajı**: `390x844` dikey mobil görünümde masa lambası ve kupanın sol kenardan kırpılmaması için kamera/FOV uyarlaması
- [ ] **Vite paket bölünmesi (`codeSplitting`)**: `three` ve post-processing modüllerini ayrı chunk'a ayırarak `941 kB` JS uyarısını 500 kB eşiğinin altına çekmek
- [ ] **İnce ses miksajı**: Yağmur damlası yoğunluğu, rüzgar/kabin uğultusu ve zil seviyesi için isteğe bağlı katman dengesi kontrolleri
- [ ] **Masaüstü tepsi / otomatik derleme testi**: `Launch.exe` sistem tepsisi `Çıkış` akışının ve `dist/` yokken otomatik `npm run build` yolunun uçtan uca GUI testi
