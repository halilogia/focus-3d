# AGENTS.md — focus-3d

## Hafıza
- Oturum başında `.agents/memory/MEMORY.md` indeksini oku.

## Proje Özeti ve Yapısı
`focus-3d` (`v2.1.3`), saf Three.js (`^0.188.0`), React 19, TypeScript 6 ve prosedürel WebAudio API kullanan minimalist bir 3D odak zamanlayıcısıdır. `src/main.tsx` uygulamayı `<StrictMode>` ve `<ErrorBoundary>` ile sarar.

- `src/types.ts`: Paylaşılan uygulama ve motor tipleri (`SceneId`, `TimerPhase`, `QualityTier`, `FocusSettings`, `DailyStats`, `DailyHistory`, `WeeklyHistoryDay`, `EngineStateSnapshot`, `SceneMeta`)
- `src/engine/FocusEngine.ts`: WebGL2 + `EffectComposer` motor yaşam döngüsü ve `window.__FOCUS_DEBUG__` QA köprüsü
- `src/engine/types.ts`: `FocusScene`, `SceneInitContext`, `SceneCameraDefaults`, `ScenePostConfig`
- `src/engine/utils/{dispose,shaders,textures}.ts`: GPU bellek temizliği (`InstancedMesh.dispose()` dahil), `CinematicPostShader`, `GLSL_NOISE_CHUNK`, prosedürel dokular
- `src/engine/scenes/`: `index.ts` (`SCENE_CATALOG`, `createFocusScene`) + `CosmosScene.ts`, `AirplaneScene.ts`, `RainSanctuaryScene.ts`, `ZenGardenScene.ts`
- `src/audio/SoundEngine.ts`: 100% prosedürel WebAudio sentezi ve ses enerjisi analizi
- `src/state/focusHistory.ts`: Yerel tarih bazlı 7 günlük odak geçmişi ve tek seferlik `dailyStats` geçiş yardımcıları
- `src/state/useFocusStore.ts`: Duvar saati zamanlayıcısı, `localStorage` kalıcılığı ve `document.title` senkronizasyonu
- `src/components/`: `ErrorBoundary.tsx`, `ThreeViewport.tsx`, `TopBar.tsx`, `FocusDock.tsx`, `SettingsDrawer.tsx`, `ZenOverlay.tsx`
- `src/App.tsx`, `src/index.css`, `src/main.tsx`: Kısayollar, durum bağlama ve cam arayüz stilleri
- `Launcher.cs` / `Launch.exe`: Bağımsız Windows C# (.NET 4) loopback sunucusu, Edge/Chrome `--app` modu ve sistem tepsisi başlatıcısı
- `screenshots/v2.1.0/`: Güncel sürümlü doğrulama ekran görüntüleri (`screenshots/v2.0.0/` tarihsel arşiv)

## Değiştirilemez İlkeler (Invariants)
1. **Minimalizm ve Anti-AI-Bloat (`.agents/rules/minimalism-ui.md`)**:
   - Sıfır görsel gürültü: tekrarlayan başlıklar/rozetler, parlak neon çerçeveler ve son kullanıcı arayüzünde ham FPS/debug metinleri yasaktır.
   - `FocusDock` alt ortada tek birincil eylem (`Başlat` / `Duraklat`) ile sade kalır; 3D merkez sahne engelsiz bırakılır.
   - Mobil (`<= 760px`) görünümde öğeler üst üste binemez.
2. **Sürümlü Ekran Görüntüleri (`screenshots/v<sürüm>/`)**:
   - Tüm ekran görüntüleri kökte `screenshots/v<sürüm>/` (şu an `screenshots/v2.1.0/`) klasörüne kaydedilir.
   - Eski sürüm klasörlerinin üzerine yazılmaz; geçici `Temp/` klasörlerine veya `public/` altına ekran görüntüsü bırakılmaz.
3. **Lineer RGB GLSL Kalibrasyonu ve Işık Disiplini**:
   - `FocusEngine` içinde `EffectComposer` son aşamada `OutputPass` (`ACESFilmicToneMapping` + `LinearToSRGB`) uygular. Özel `ShaderMaterial` renk sabitleri lineer RGB uzayında tanımlanmalıdır (`srgbToLinear` / `toLinear`); aksi halde koyu sahneler soluk griye, parlaklar beyaza patlar.
   - Gece sahnelerinde `RoomEnvironment` yansıması için `scene.environmentIntensity` düşük (`0.08`–`0.16`) tutulmalıdır.
4. **Deterministik GPU Kaynak Temizliği**:
   - Her sahne `dispose()` içinde `disposeObject3D` ile geometri, materyal ve dokularını serbest bırakmalıdır. `FocusEngine.dispose()` ayrıca `RenderPass`, `UnrealBloomPass`, `ShaderPass` ve `OutputPass` pass'larını tek tek dispose eder (`EffectComposer.dispose()` bunları temizlemez).
   - `handleContextRestored` başında `this.disposed` koruması bulunmalı ve `composer.setSize` ile hedefler yenilenmelidir.
   - Dış CDN HDR veya ses dosyası çekilmez; çevre aydınlatması çevrimdışı `RoomEnvironment`, ses sentezi ise prosedürel WebAudio (`SoundEngine`) ile yapılır.
5. **Güvenli WebAudio Açılışı ve StrictMode**:
   - `AudioContext` yalnızca gerçek kullanıcı etkileşimi (`unlock()`) sonrasında oluşturulur/başlatılır; sayfa açılışında otomatik oynatma konsol hatası üretilmez ve tüm kazanç değişimleri `linearRampToValueAtTime` ile tıklamasız yapılır.
   - `SoundEngine` `useMemo` ile tek örnek tutulduğu için `App.tsx` yaşam döngüsü effect'i `activate()` / `dispose()` çiftini kullanır; `SoundEngine` içindeki tüm `setTimeout`'lar `pendingTimers` kümesinden geçer ve `dispose()` içinde iptal edilir.
6. **Saf React State Updater'ları**:
   - `setState` updater fonksiyonları içinde başka `setState` çağrılmaz ve ref mutasyonu yapılmaz (StrictMode updater'ı iki kez çağırır); yan etkiler updater dışında, `*Ref` güncel değerleriyle yürütülür.
   - `toggleActive` gibi callback'ler `remainingMsRef`/`isActiveRef` kullanır; hızlı değişen state'ler (`remainingMs`) callback bağımlılığına eklenmez.

## Doğrulama ve Derleme Komutları
Proje kökünde (`<proje-kökü>`):
```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

Windows yerel başlatıcıyı (`Launcher.cs` → `Launch.exe`) yeniden derlemek için:
```powershell
C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /optimize+ /target:winexe /win32icon:icon.ico /out:Launch.exe /r:System.Windows.Forms.dll /r:System.Drawing.dll Launcher.cs
```

## QA Köprüsü (`window.__FOCUS_DEBUG__`)
`FocusEngine` geliştirme ve headless Playwright doğrulaması için `window.__FOCUS_DEBUG__` nesnesini sunar:
- `setScene(id: SceneId)`: Soluklaşma beklemeden sahneyi anında değiştirir.
- `setState(partial: Partial<EngineStateSnapshot>)`: `progress`, `isActive`, `phase`, `isBreak`, `quality`, `audioEnergy` değerlerini yumuşatma olmadan doğrudan uygular.
- `getSceneId(): SceneId` ve `getState(): EngineStateSnapshot`: Etkin durumu okur.
