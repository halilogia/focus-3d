# Focus 3D — Yol Haritası (`ROADMAP.md`)

## v2.1.3 — 7 Günlük Odak Geçmişi ve Kapsamlı Denetim *(Yayınlandı — 2026-12-29)*
- Yerel tarih bazlı 7 günlük odak geçmişi ve Ayarlar çekmecesi grafiği (tek seferlik `dailyStats` geçişiyle).
- 20 kategorilik denetim: ESLint TypeScript kapsamı, `InstancedMesh` GPU temizliği, WebGL context restore sertleştirmesi, GLSL NaN/gamma düzeltmeleri, `SoundEngine` StrictMode/döngü iyileştirmeleri, `ErrorBoundary`, a11y ve `three-vendor` chunk ayrımı.

## v2.1.2 — CI, Test, Canlı Demo ve Güvenlik *(Yayınlandı — 2026-12-25)*
- Göreli varlık yolları (`base: './'`), GitHub Pages demosu, CI doğrulama iş akışı, Vitest testleri, Windows sürüm paketi ve `SECURITY.md` / Dependabot eklendi.

## v2.1.1 — Kararlılık Düzeltmeleri *(Yayınlandı — 2026-12-24)*
- React StrictMode altında `SoundEngine` yaşam döngüsü ve bekleyen `setTimeout` temizliği.
- `useFocusStore` içinde saf state updater'ları ve kararlı `toggleActive` (klavye dinleyicisi yeniden bağlanma döngüsü kaldırıldı).
- `FocusEngine` post-processing pass GPU temizliği, `webglcontextrestored` koruması ve `ThreeViewport` tekil kalite güncellemesi.

## v2.1.0 — Zengin Sahne Detayları *(Yayınlandı — 2026-12-17)*
- Uçak Camı ve Zen Bahçesi sahnelerine zengin prosedürel detaylar, yeni GLSL öğeleri ve `screenshots/v2.1.0/` görsel doğrulaması.

---

## v2.0.0 — Temel Mimari ve 4 Dünya *(Yayınlandı — 2026-12-17)*
- Saf Three.js r183 motoru (`FocusEngine`), `EffectComposer` post-processing ve deterministik kaynak temizliği.
- 4 prosedürel GLSL odak dünyası: **Kozmos**, **Uçak Camı**, **Yağmurlu Kabin**, **Zen Bahçesi**.
- %100 prosedürel `SoundEngine` (WebAudio), sapmasız `useFocusStore` ve minimalist Türkçe cam arayüz.
- Bağımsız Windows başlatıcı (`Launcher.cs` → `Launch.exe`) ve özel tekillik/astrolab ikonu.

---

## v2.1.x — Görsel İnce Ayar ve Performans Optimizasyonu *(Planlandı)*
- **Kadraj İyileştirmeleri**:
  - `CosmosScene` alt astrolab/dakika işaretlerinin `FocusDock` üst kenarıyla çakışmasını tamamen önleyecek hafif kamera/hedef düzeltmesi.
  - `RainSanctuaryScene` için dar/dikey ekranlarda (`<= 760px`) lamba ve kupa konumunun kenar kırpılmasını önleyen duyarlı kamera telafisi.
- **Paket Boyutu**: `vite.config.ts` üzerinde `three` vendor chunk ayrımı ile üretim çıktısını 500 kB uyarı sınırının altına indirmek.
- **Başlatıcı Sertleştirme**: `Launch.exe` için sistem tepsisi menüsü ve pencere odaklama (`AllowSetForegroundWindow`) otomasyon testleri.

---

## v2.2 — Ses Mikseri ve Kişisel Akış
- **Katmanlı Ses Dengesi**: Yağmur damlası / rüzgar / motor uğultusu / zil sesleri için ayar çekmecesinde ince seviye dengeleyicileri (minimalist gizlilik korunarak).
- **Özel Önayarlar**: Kullanıcının kendi odak/mola kalıplarını kaydedebilmesi.
- **Sistem Bildirimleri**: Faz tamamlandığında isteğe bağlı sessiz tarayıcı/masaüstü bildirimi.

---

## v2.3 — Oturum Geçmişi ve Dışa Aktarım
- **Çok Günlü İstatistik**: Haftalık/aylık odak dakikası özetinin sade bir çekmece görünümünde sunulması (ana 3D ekranı kalabalıklaştırmadan).
- **Veri Taşınabilirliği**: `localStorage` oturum verilerini tek tıkla `JSON` / `CSV` olarak dışa ve içe aktarma.
- **İnce Atmosfer Varyasyonları**: Her dünya için opsiyonel renk/saat tonu ince ayarları.

---

## v3.0 — WebGPU Motoru ve Yerel Paketleme
- **WebGPU İşleme Hattı**: Desteklenen tarayıcılarda Three.js WebGPU backend'ine aşamalı geçiş (WebGL2 geri dönüşüyle).
- **Yerel Masaüstü Dağıtımı**: Tekil kurulum/taşınabilir paketleme ve sistem medya/odak odak modu entegrasyonu.
