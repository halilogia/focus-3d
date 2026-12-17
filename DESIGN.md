# Focus 3D — Tasarım ve Kullanıcı Deneyimi Sistemi (`DESIGN.md`)

Bu doküman, Focus 3D v2.0.0 arayüzünün ve 4 prosedürel 3D dünyasının görsel dilini, kadraj ilkelerini, lineer renk kalibrasyonunu, tipografisini, ses tasarımını ve uygulama ikonu standartlarını tanımlar.

---

## 1. Anti-AI-Bloat Minimalizm İlkeleri

Odaklanma uygulamasının kendisi dikkat dağıtıcı olmamalıdır. Arayüz (`src/components/`, `src/index.css`) aşağıdaki katı sadelik kurallarına göre tasarlanmıştır:

- **Sıfır Görsel Gürültü:** Ekranda pazarlama sloganları, tekrarlanan durum rozetleri, FPS/debug sayaçları veya yapay neon çerçeveler bulunmaz.
- **Tek Birincil Eylem:** `FocusDock` üzerinde yalnızca bir yüksek kontrastlı birincil düğme (`Başlat` / `Duraklat`) ve iki ikincil ikon düğme (`Sıfırla`, `Sonraki Aşamaya Geç`) yer alır.
- **Sessiz Cam Yüzeyler:** Tüm üst katmanlar yarı saydam koyu cam (`--glass-bg: rgba(10, 12, 18, 0.62)`, `backdrop-filter: blur(20px)`, `1px solid rgba(255, 255, 255, 0.09)`) kullanır. Sahne değiştikçe yalnızca ince vurgular (`--scene-accent`) ve 2px ilerleme çizgisi renk değiştirir.
- **Türkçe Mikro-Metin Disiplini:** Etiketler kısa, tutarlı ve doğaldır (`Odak`, `Kısa Mola`, `Uzun Mola`, `Neye odaklanıyorsun?`, `Çık`).
- **Zen Modu (`ZenOverlay.tsx`):** `H` tuşuyla tüm üst ve alt paneller gizlenir; ekranda yalnızca ekran altındaki `2px` ilerleme çizgisi ve fare üzerine gelindiğinde belirginleşen (`opacity: 0.34 → 1.0`) sağ alt `24:12 · Çık` hapı kalır.

---

## 2. Uzamsal Kadraj ve HUD Güvenli Bölgesi

Masaüstünde (`1440×900`) `TopBar` üst `~68px` alanı, `FocusDock` ise `bottom: 28px` konumunda alt `~165px` alanı kaplar. Bu nedenle her 3D dünya, ana odak nesnesini ekranın üst-orta **%70'lik güvenli bölgesine** yerleştirecek şekilde kalibre edilmiştir:

| Sahne (`id`) | Kamera Konumu | Hedef (`target`) | `fov` | `parallaxStrength` | Orbit | Kadraj Stratejisi |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `cosmos` | `[0, 1.75, 13.0]` | `[0, -0.68, 0]` | `45°` | `0.25` | Açık (kısıtlı) | Hedefi `y = -0.68`'e çekerek tekillik çekirdeğini ve astrolab halkalarını `TopBar` ile `FocusDock` arasına kaldırır. |
| `airplane` | `[-0.30, 0.14, 4.65]` | `[0.05, -0.22, 0]` | `44°` | `0.28` | Kapalı | Oval pencereyi ekran orta noktasının hemen üzerine yerleştirir; `FocusDock` alt koyu kabin duvarının üzerinde oturur. |
| `sanctuary` | `[0, 1.38, 4.15]` | `[0, 1.32, -1.8]` | `46°` | `0.22` | Kapalı | Kehribar lamba ve dumanlı kupa masanın sol tarafında kalır; sağdaki not defteri `FocusDock` yanına çekilmiştir. |
| `zen` | `[0, 3.6, 8.8]` | `[0, 0.2, 0]` | `45°` | `0.14` | Açık (kısıtlı) | Taş fener, tırmıklanmış kum halkaları ve ayna gölet üst-orta alanda çerçevelenir; alt kum bandı `FocusDock` arkasında kalır. |

---

## 3. Renk Paletleri ve Lineer-RGB Kalibrasyonu

### Arayüz Cam ve Vurgu Token'ları (`src/index.css` & `src/engine/scenes/index.ts`)
- **Tuval Arka Planı:** `#06070a` (ilk yüklemede beyaz parlamayı önlemek için `index.html` ve `index.css` üzerinde sabit).
- **Birincil / İkincil Metin:** `--text-primary: #f3f5f8`, `--text-muted: rgba(243, 245, 248, 0.58)`, `--text-subtle: rgba(243, 245, 248, 0.38)`.
- **Sahne Vurgu Renkleri (`SCENE_CATALOG`):**
  - `cosmos` (*Kozmos*): `#a78bfa`
  - `airplane` (*Uçak Camı*): `#f59e0b`
  - `sanctuary` (*Yağmurlu Kabin*): `#38bdf8`
  - `zen` (*Zen Bahçesi*): `#34d399`

### Three.js r183 `OutputPass` ve Lineer Shader Kalibrasyonu
`FocusEngine`, `EffectComposer` üzerinde `RenderPass → UnrealBloomPass → ShaderPass(CinematicPostShader) → OutputPass` hattını kullanır. `OutputPass`, lineer render hedefi üzerine `ACESFilmicToneMapping` ve sRGB gamma dönüşümü (`pow(c, 1/2.2)`) uygular.

Bu nedenle tüm özel `ShaderMaterial` kodlarında (`srgbToLinear` / `toLinear`):
1. **Ham sRGB değerleri doğrudan lineer çıkışa yazılmaz.** Örneğin `0.065` gibi bir sRGB koyu mavi değeri lineer kabul edilirse gamma sonrasında `~0.29` soluk griye dönüşür; `pow(c, vec3(2.2))` dönüşümü derin gece kontrastını korur.
2. **Ortam Işığı Kısıtlaması (`environmentIntensity`):** `FocusEngine` varsayılan olarak `PMREMGenerator` + `RoomEnvironment` yansıması için `environmentIntensity = 0.12` kullanır (`CosmosScene: 0.16`, `AirplaneScene: 0.12`, `RainSanctuaryScene` / `ZenGardenScene: 0.08`). Böylece gece sahnelerindeki PBR yüzeyler stüdyo beyazıyla boğulmaz.
3. **Disiplinli Bloom Eşikleri:**

| Sahne | `bloomStrength` | `bloomRadius` | `bloomThreshold` | `vignetteIntensity` | `exposure` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `cosmos` | `0.42` | `0.46` | `0.86` | `0.40` | `0.95` |
| `airplane` | `0.36` | `0.44` | `0.88` | `0.42` | `0.94` |
| `sanctuary` | `0.36` | `0.45` | `0.85` | `0.38` | `1.00` |
| `zen` | `0.36` | `0.42` | `0.88` | `0.36` | `0.98` |

---

## 4. Tipografi (`index.html` & `src/index.css`)

- **Arayüz Fontu:** `Inter` (400, 500, 600, 700), Google Fonts `display=swap` ile yüklenir.
- **Zamanlayıcı Fontu:** `JetBrains Mono` (`font-variant-numeric: tabular-nums`) ile geri sayım sırasında rakam genişliği titremesi sıfırlanır.
- **Ölçekleme:** Ana saat `.dock-timer` için `clamp(2.6rem, 5vw, 3.25rem)`, `letter-spacing: -0.03em`, `line-height: 1.08`. Üst marka (`focus 3d`) `0.875rem`, dünya hapları `0.78rem`, aşama etiketi `0.72rem` büyük harf (`letter-spacing: 0.09em`).

---

## 5. Duyarlı (Responsive) Mobil Kırılım (`<= 760px`)

`@media (max-width: 760px)` kuralı (`src/index.css:678`) dar ekranlarda üst üste binmeyi önler:
- `.top-bar`: `padding: 14px 16px`, `flex-wrap: wrap` düzenine geçer.
- `.brand-mark` (`order: 1`) ve `.top-actions` (`order: 2`) üst satırı paylaşırken, `.world-switcher` (`order: 3`) alt satırda ortalanır.
- `.world-pill-label` gizlenir; 4 dünya hapı yalnızca Lucide ikonlarıyla (`Sparkles`, `Plane`, `CloudRain`, `Flower2`) kompakt biçimde kalır.
- `.focus-dock`: `bottom: 18px`, `width: calc(100vw - 28px)`, `max-width: 356px` olarak daraltılır.
- `SettingsDrawer`: `width: min(360px, 100vw)` ile mobilde tam genişlikte kaydırılabilir çekmece olur.

---

## 6. Ses Geri Bildirim Felsefesi

- **Kullanıcı Etkileşimiyle Açılış:** Tarayıcı politikalarına saygı göstermek için `AudioContext` yalnızca ilk `pointerdown` veya `keydown` olayında (`App.tsx`) oluşturulur ve açılır.
- **Sıfır Tıklama (Clickless) Geçişler:** Tüm ses açma/kapama ve dünya geçişleri `fadeParam` (`linearRampToValueAtTime`, `0.2s`–`0.65s`) ile yumuşatılır.
- **Görsel-İşitsel Bağ:** `ThreeViewport`, her karede `soundEngine.getEnergy()` RMS değerini (`0..1`) sahnelere aktarır; Kozmos tekilliği ve Uçak motoru gibi öğeler sese ince bir nabızla eşlik eder.
- **Tamamlama Zilleri:** Odak bitiminde (`[528, 660, 792, 1056] Hz`) aydınlık, mola bitiminde (`[396, 495, 594, 792] Hz`) dingin şarkı kasesi akoru çalar.

---

## 7. Uygulama İkonu ve Amblem Spesifikasyonu

`icon.png`, `icon.ico` ve `public/favicon.svg` varlıkları Kozmos sahnesindeki **Yerçekimi Tekilliği ve Astrolab** merkezinden türetilmiştir:

- **Zemin Formu:** Koyu obsidyen (`#060811`) süperelips/squircle gövde, ince yarı saydam iç cam kenarlık (`#ffffff` %15 opaklık) ve köşegen indigo (`#4f46e5`) + kehribar (`#f59e0b`) bulutsu ışıması.
- **Merkez Amblem:** `#c4b5fd` foton halkalı kapkara tekillik çekirdeği ve `-20°` eğimli `#818cf8 → #fbbf24` yığılma halkası.
- **İlerleme ve Çentikler:** Saat 12'den başlayıp `%68` oranında dolan gradyan astrolab yayı, parlak `#fffbeb` kuyruklu yıldız ucu ve dış dairesel dakika çentikleri.
- **Dağıtım Biçimleri:**
  - `icon.png`: `1024×1024` süperörneklemeden Lanczos küçültmeli `512×512` PNG.
  - `icon.ico`: `256`, `128`, `64`, `48`, `32`, `16` px katmanlı çoklu boyutlu Windows ikonu (`Launch.exe` içine `/win32icon:icon.ico` ile gömülü).
  - `public/favicon.svg`: Tarayıcı sekmesi için aynı oranlara sahip vektörel SVG sürümü.
