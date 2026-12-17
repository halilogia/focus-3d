# 🎨 Evrensel Tasarım İlkesi: Minimalizm, Sadelik ve Anti-AI-Bloat

> [!IMPORTANT]
> Kullanıcının kesin tasarım ilkesi: **MİNİMALİZM VE SADELİK**.
> Yapay zekaya özgü "her yerden bir şey fırlayan", kalabalık, süslü, aşırı rozetli ve gürültülü (visual noise) arayüzler KESİNLİKLE YASAKTIR.

## 1. Temel Kurallar (Anti-AI-Bloat)

1. **Sıfır Görsel Gürültü (Zero Visual Noise)**:
   - Başlık ve rozet tekrarı yapılamaz (Örn: Üstte "1. ORMAN TAPINAĞI" etiketi, altında tekrar "1. Orman Tapınağı" başlığı YASAKTIR).
   - Ekranı 4-5 farklı renkte çerçeve, neon parlama ve gradyan çorbasına çevirmek yasaktır.
   - Debug ve log verileri (RTT, FPS, paket sayıları, ham WebSocket yazıları) son kullanıcı arayüzüne ham metin olarak saçılmaz. Çok zarif, minimal bir gösterge veya gizlenebilir bir durum noktası kullanılır.

2. **Hiyerarşi ve Nefes Alanı (Whitespace / Breathing Room)**:
   - Her görünümde (view) tek bir birincil odak (Primary Action) olmalıdır. 4 tane eşit ağırlıkta renkli buton yan yana yığılmaz.
   - Elemanlar birbirine yapışık olmamalı, ferah ve sakin bir aralık bırakılmalıdır.

3. **Renk ve Malzeme Disiplini**:
   - Monokrom / derin koyu zemin üzerine yalnızca anlam taşıyan sakin vurgu renkleri (Ateş için kontrollü sıcak ton, Su için sakin camgöbeği).
   - Düz plastik/Bootstrap tarzı doygun turuncu/yeşil butonlar yerine cam (glassmorphic) derinlikli, mat, zarif dokunuşlar.

4. **Mobil Öncelikli Minimalizm (Mobile-First Zen)**:
   - Dikey (portrait) modda 16:9 içerik küçücük kalıp etrafı devasa siyah boşluk olamaz; yatay (landscape) önerisi veya tam ekran ergonomisi sağlanmalıdır.
   - Dokunmatik butonlar ekranın içeriğini ezmemeli, başparmak ergonomisinde şeffaf ve minimalist yerleşmelidir.
