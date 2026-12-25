<div align="center">
  <img src="icon.png" alt="Focus 3D" width="120" />

  <h1>Focus 3D</h1>

  <p>
    Saf Three.js &amp; özel GLSL shader dünyaları, prosedürel WebAudio ses sentezi ve dikkat dağıtmayan cam arayüzüyle masaüstü odaklanma ortamı.
  </p>

  <p>
    <img src="https://img.shields.io/badge/Three.js-r183-0b0d14?style=flat-square&logo=threedotjs&logoColor=white" alt="Three.js r183" />
    <img src="https://img.shields.io/badge/WebGL2-GLSL-1e2436?style=flat-square&logo=webgl&logoColor=white" alt="WebGL2" />
    <img src="https://img.shields.io/badge/TypeScript-6.0-3178c6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 6" />
    <img src="https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react&logoColor=white" alt="React 19" />
    <img src="https://img.shields.io/badge/Vite-8.0-646cff?style=flat-square&logo=vite&logoColor=white" alt="Vite 8" />
    <img src="https://img.shields.io/badge/Sürüm-v2.1.2-a78bfa?style=flat-square" alt="v2.1.2" />
  </p>

  <p>
    <a href="https://halilogia.github.io/focus-3d/"><img src="https://img.shields.io/badge/Canlı_Demo-Aç-72e0d1?style=flat-square" alt="Canlı Demo" /></a>
    <a href="https://github.com/halilogia/focus-3d/releases/latest"><img src="https://img.shields.io/badge/Windows_İndir-Releases-2ea44f?style=flat-square&logo=github" alt="Windows İndir" /></a>
  </p>
</div>

---

## Görsel Vitrin

| Kozmos (`cosmos`) | Uçak Camı — Gece (`airplane`) | Uçak Camı — Şafak (`airplane`) |
| :---: | :---: | :---: |
| ![Kozmos Sahnesi](screenshots/v2.1.0/01-cosmos.png) | ![Uçak Camı Gece](screenshots/v2.1.0/02-airplane-night.png) | ![Uçak Camı Şafak](screenshots/v2.1.0/03-airplane-dawn.png) |

| Yağmurlu Kabin (`sanctuary`) | Zen Bahçesi — Odak (`zen`) | Zen Bahçesi — Mola (`zen`) |
| :---: | :---: | :---: |
| ![Yağmurlu Kabin](screenshots/v2.1.0/04-rain-sanctuary.png) | ![Zen Bahçesi](screenshots/v2.1.0/05-zen-garden.png) | ![Zen Bahçesi Mola](screenshots/v2.1.0/06-zen-break.png) |

<details>
<summary>Mobil Görünümler (390×844)</summary>
<p align="center">
  <img src="screenshots/v2.1.0/07-mobile-airplane-390x844.png" alt="Focus 3D Mobil Uçak Camı" width="280" />
  <img src="screenshots/v2.1.0/08-mobile-zen-390x844.png" alt="Focus 3D Mobil Zen Bahçesi" width="280" />
</p>
</details>

---

## Temel Özellikler

### 1. 4 Özel GLSL 3D Odak Dünyası (`src/engine/scenes/`)
Tüm sahneler harici CDN veya ağ bağımlılığı olmadan saf `THREE.WebGLRenderer` (`ACESFilmicToneMapping`, `SRGBColorSpace`, `EffectComposer` + `UnrealBloomPass` + `CinematicPostShader` + `OutputPass`) üzerinde çalışır:

- **Kozmos (`CosmosScene`)** — Özel GLSL hacimsel bulutsu gökyüzü, 3.200–3.600 titreşen yıldız noktası, Fresnel foton halkalı kapkara olay ufku, eksiksiz dikişsiz FBM yığılma diski, 3 eksende dönen yörünge astrolabı, kuyruklu yıldız uçlu GLSL ilerleme yayı (`60` dakikalık çentikle) ve oturum ilerledikçe harmonik halkalara toplanan 2.480–2.800 `InstancedMesh` kristal parçacığı.
- **Uçak Camı (`AirplaneScene`)** — LED tavan gizli aydınlatmalı kavisli iç kabin duvarı, kaburga destekleri, deri kolçaklar ve seyahat kupası, elektrokromik karartma halkası, nefes delikli cam buzlanma/yansıma shader'ı, geceden şafağa Rayleigh/Mie gökyüzü, kraterli Ay, gece şehir ışıkları ve Aurora şeridi, kayan FBM bulut denizi, panel dokulu süpürmeli kanat ve 20 kanatlı döner turbofan.
- **Yağmurlu Kabin (`RainSanctuaryScene`)** — Cam üzerinde akan yağmur damlaları ve buğu GLSL shader'ı, ay ışığı ve dalga halkalı dağ gölü, katmanlı çam/dağ siluetleri, 1.220–1.400 `InstancedMesh` yağmur çizgisi ve sıcak kehribar masa lambalı ahşap kabin masası.
- **Zen Bahçesi (`ZenGardenScene`)** — *Kumiko* kafesli parlayan *shoji* tapınak verandası ve *kawara* çatı saçağı, tütsü dumanı, bambu *takegaki* çiti, tırmıklanmış kum ve ayna gölet shader'ları, 5 yüzen Koi balığı, nilüferler ve lotus çiçekleri, senkronize *shishi-odoshi*, yosunlu bazalt kayalar, taş *Tōrō* feneri, sakura ağacı, süzülen yapraklar ve ateşböcekleri.

### 2. Prosedürel WebAudio Ses Motoru (`src/audio/SoundEngine.ts`)
- Sıfır ses dosyası — tüm ortamlar gerçek zamanlı WebAudio osilatörleri, `BiquadFilterNode` LFO süpürmeleri ve döngü dikişi yumuşatılmış pembe/kahverengi gürültü tamponlarıyla sentezlenir.
- Sahneye uyumlu katmanlar: Kozmos derin drone (`65/98/196 Hz`) + isteğe bağlı **10 Hz binaural odak** (`200 Hz` sol / `210 Hz` sağ), Uçak kabin basıncı ve `~110 Hz` türbin uğultusu, Yağmurlu Kabin yağmur + damlacık dokusu, Zen Bahçesi gece rüzgarı + pentatonik çanlar.
- Odak ve mola bitişlerinde harmonik şarkı kasesi (`playChime`), gerçek zamanlı `AnalyserNode` üzerinden sahnelere gönderilen `audioEnergy` tepkisi ve tıklamasız `linearRampToValueAtTime` geçişleri.

### 3. Minimalist Cam Arayüz ve Zen Modu (`src/components/`)
- Kaymayı önleyen duvar saati tabanlı zamanlayıcı (`useFocusStore.ts`), `Pomodoro (25/5)`, `Derin Odak (50/10)` ve `Ultradian (90/20)` önayarları, `localStorage` kalıcılığı ve günlük otomatik sıfırlanan odak istatistikleri.
- 3D odak noktasını tamamen açık bırakan alt-orta `FocusDock`, kaydırmalı `SettingsDrawer` ve tüm HUD'u gizleyip yalnızca 2px ilerleme çizgisi bırakan `ZenOverlay`.

### 4. Yerleşik Windows Başlatıcısı (`Launcher.cs` → `Launch.exe`)
- Harici sunucu veya kurulum gerektirmeyen tek dosyalık .NET 4 Windows GUI başlatıcısı.
- `Mutex("Local\\Focus3D_App_Launcher")` ile tek örnek koruması, yalnızca `127.0.0.1` (`41735` veya boş OS portu) üzerine bağlı yol-geçişi korumalı gömülü `TcpListener` statik HTTP sunucusu.
- `msedge.exe` / `chrome.exe` uygulama modu (`--app=http://127.0.0.1:<port>/ --window-size=1440,900`) ve sistem tepsisi (`NotifyIcon`: Aç, Tarayıcıda Aç, Çıkış) desteği.

---

## Hızlı Başlangıç

### Tarayıcıda (Kurulum Yok)
[**Canlı demoyu aç**](https://halilogia.github.io/focus-3d/) — modern bir masaüstü tarayıcıda doğrudan çalışır.

### Windows (Tek Tıkla)
[**Releases**](https://github.com/halilogia/focus-3d/releases/latest) sayfasından `focus-3d-windows-v*.zip` paketini indirin, klasöre çıkarın ve **`Launch.exe`** dosyasını çalıştırın. Paket derlenmiş `dist/` klasörünü içerir; uygulama yerel pencerede açılır ve sistem tepsisine yerleşir. Derlenmiş çalıştırılabilir dosyalar git deposunda tutulmaz, sürüm etiketlerinde otomatik olarak üretilip Releases'e eklenir.

### Geliştirici Kurulumu
```bash
npm install
npm run dev        # Geliştirme sunucusu
npm run lint       # ESLint kontrolü
npm run typecheck  # TypeScript 6 tip kontrolü
npm test           # Vitest birim testleri
npm run build      # Üretim derlemesi (dist/)
```

### `Launch.exe` Yeniden Derleme (Windows .NET Framework 4)
```powershell
C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /optimize+ /target:winexe /win32icon:icon.ico /out:Launch.exe /r:System.Windows.Forms.dll /r:System.Drawing.dll Launcher.cs
```
Yerel derleme için `Launch.exe` dosyasını proje köküne üretin; bu dosya `.gitignore` kapsamındadır. Sürüm paketleri `v*` etiketiyle `.github/workflows/release.yml` tarafından oluşturulur.

---

## Klavye Kısayolları

Metin girişi (`input` / `textarea`) odakta değilken tüm uygulama genelinde çalışır:

| Tuş | İşlev |
| :--- | :--- |
| `Space` | Zamanlayıcıyı başlat / duraklat |
| `R` | Aktif aşamayı sıfırla |
| `1` – `4` | Odak dünyası değiştir (`Kozmos`, `Uçak Camı`, `Yağmurlu Kabin`, `Zen Bahçesi`) |
| `H` | Zen Modunu aç / kapat (HUD gizle) |
| `M` | Ortam sesini aç / kapat |
| `F` | Tam ekran modunu aç / kapat |
| `Esc` | Açık Ayarlar çekmecesini veya Zen Modunu kapat |

---

## Dokümantasyon Dizini

- [ARCHITECTURE.md](ARCHITECTURE.md) — Sistem mimarisi, `FocusEngine` yaşam döngüsü, post-processing hattı, WebAudio grafiği ve `Launcher.cs` tasarımı
- [DESIGN.md](DESIGN.md) — Görsel tasarım sistemi, uzamsal kadraj, lineer-RGB shader kalibrasyonu, tipografi ve ikon spesifikasyonu
- [KNOWLEDGE.md](KNOWLEDGE.md) — Mühendislik notları: Three.js r183 `OutputPass`, GLSL dersleri, React 19 StrictMode ve WebGL yaşam döngüsü tuzakları
- [TASKS.md](TASKS.md) — Tamamlanan v2.0–v2.1.1 iş kalemleri ve sonraki iyileştirme listesi
- [ROADMAP.md](ROADMAP.md) — v2.0'dan v3.0'a faz bazlı yol haritası
- [CHANGELOG.md](CHANGELOG.md) — Sürüm geçmişi
- [AGENTS.md](AGENTS.md) — Yapay zeka ajanları için proje kuralları ve doğrulama komutları
