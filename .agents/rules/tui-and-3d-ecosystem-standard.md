# 🏛️ TUI ve 3D Ekosistem Standartları

Bu kural, Halil Emre tarafından belirlenen kalıcı mimari ve organizasyon ilkelerini tanımlar.

---

## 1. Merkezi 3D Arşivi (`Desktop\GitHub\3D_Archive`)
* **Kapsam:** İster Three.js/WebGL ile yazılmış kod olsun, ister doğrudan `.glb`/`.fbx` 3D modeli olsun, ister Godot/Blender çıktısı veya terminal tabanlı 3D yazılım rasterizer'ı olsun; üretilen **TÜM 3D çalışmalar** merkezi olarak burada toplanır.
* **Konum:** `%USERPROFILE%\Desktop\GitHub\3D_Archive`
* **Kural:** Yeni bir 3D model, sahne, algoritma veya motor üretildiğinde `3D_Archive` altına ilgili kategoride kopyalanmalı ve `README.md` / `INDEX.md` kataloglarına işlenmelidir.

---

## 2. Evrensel TUI Çerçevesi (`Desktop\GitHub\GraviTUI`)
* **Ana Karargah:** `%USERPROFILE%\Desktop\GitHub\GraviTUI`
* **Kalıcı İlke:** Bundan sonra geliştirilecek **TÜM TUI projeleri** (oyunlar, simülatörler, telemetri panoları, ajan izleyicileri) bağımsız veya kopuk kod yazmak yerine doğrudan **GraviTUI** çerçevesini temel alacaktır.
* **Geliştirme Döngüsü:** Yeni bir TUI projesinde ihtiyaç duyulan yeni bir widget, layout özelliği veya parçacık efekti doğrudan `GraviTUI` kütüphanesine bir yetenek olarak kazandırılacak ve oradan tüketilecektir.

---

## 3. Görsel Karşılaştırmalarda Zorunlu Ekran Görüntüsü Standardı
* **Kalıcı İlke:** Halil Emre'ye iki veya daha fazla görsel model, UI tasarımı, 3D yaklaşım veya stil seçeneği karşılaştırması sunulurken asla sadece metin veya liste ile anlatım yapılmaz.
* **Görsel Zorunluluğu:** DAİMA karşılaştırmayı yan yana gösteren yüksek çözünürlüklü bir ekran görüntüsü, render veya karşılaştırma infografiği (PNG) üretilir ve yanıta doğrudan gömülür (`![Karşılaştırma](...)`).
