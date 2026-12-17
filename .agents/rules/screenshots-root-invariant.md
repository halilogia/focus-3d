# Görsel Doğrulama ve Kayıt Standardı (Root `screenshots/` Invariant)

Tüm UI ekran görüntüleri, bileşen kartları ve vitrin medyası **projenin kök `screenshots/` klasörüne** kaydedilir (ör. `<proje>/screenshots/preview.png`).
- **Git Koruma Standardı:** Büyük video/arşiv dosyaları (`*.mp4`, `*.avi`, `*.zip`) `~/.gitignore_global` tarafından global olarak yok sayılır ve repoyu şişirmez; `loss-guard.py` pre-commit kancası 20 MB üzeri dosyaları otomatik engeller. Dokümantasyon görselleri (`.png`, `.webp`, `.gif`) ise `screenshots/` altında repoda saklanır.
- **Yasaklar:** Masaüstüne doğrudan rastgele `.mp4/.gif` bırakmak, `src/assets/` veya `public/` altına dokümantasyon medyası koyup bundler çıktısını şişirmek ve `%USERPROFILE%\Captures\` klasörünü projesiz çöp yığınına dönüştürmek yasaktır. Geçici ham render profilleri iş bitince temizlenir.
