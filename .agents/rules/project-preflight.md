---
description: Otomatik Proje Ön-Uçuş ve Beceri Teşhisi (Project Pre-Flight Gate)
always_on: true
---

# 🚀 Otomatik Proje Ön-Uçuş ve Beceri Teşhisi Kuralı

Bu kural, kullanıcının yeni bir projeye başladığı veya mevcut bir projeyi açtığı her senaryoda körlemesine kodlamaya geçmeyi kesin olarak yasaklar. Ajanın refleks olarak 1 saniyede sessiz teşhis koymasını ve tekerleği yeniden icat etmeyi önlemesini garanti altına alır.

---

## 1. 🛑 Tetikleyiciler
Aşağıdaki durumların herhangi birinde derin kodlamaya ve dosya oluşturmaya geçmeden önce **Pre-Flight Gate** devreye girer:
* Kullanıcı *"Yeni proje yapıyoruz"*, *"Projeye başlayalım"*, *"Start project"*, *"Şöyle bir uygulama/oyun yapalım"* dediğinde.
* Yeni bir çalışma alanı/dizin açıldığında veya `core-docs` çalıştırıldığında.

---

## 2. ⚡ 3 Aşamalı Otonom Ön-Uçuş Protokolü

### Adım 1: Sessiz Teşhis (1 Saniyelik Analiz)
Ajan arka planda dizini veya proje gereksinimlerini taramak için `find-skill` motorunu çalıştırır:
```powershell
node --experimental-strip-types "%USERPROFILE%\.gemini\config\skills\find-skill\scripts\find_skill.ts" "<ProjeDizini>"
```
* **Teknoloji Tespiti:** Dil, motor ve çatıyı belirle (örn. Godot 4 + GDScript, Rust CLI, TypeScript + Next.js, Python FastAPI).

### Adım 2: Çift Yönlü Beceri Eşleştirmesi
1. **Yerel Hazır Beceriler:** Sistemimizdeki mevcut becerilerden (`~/.gemini/config/skills/`) en uygun olanı (örn. `gamedev-copilot`, `frontend-design`, `safe-git`, `prior-art`, `android-cli`) derhal aktif oturum hafızasına al.
2. **İnternet Kataloğu (Körlemesine İndirme Yok):** İnternet kataloğunda (`skills.sh` / `findskill`) bu alandaki en yüksek yıldızlı 1-2 topluluk becerisini hazır tut.

### Adım 3: Fikir Doğrulama (Patent CLI - Gerekirse)
Eğer sıfırdan yeni bir CLI aracı, kütüphane veya yazılım paketi geliştiriliyorsa; `prior-art` skilli gereği arka planda `patent "<fikir>" --fast --json` çalıştırarak benzer bir açık kaynaklı projenin varlığını kontrol et.

---

## 3. 💬 Standart Kullanıcı İletişim Şablonu

Kullanıcıyı asla gereksiz teknik loglarla veya 50 sayfalık dökümlerle boğma. Doğrudan tek ve net bir blok halinde sun:

> 🔍 **Proje Ön-Uçuş Teşhisi:**
> * **Tespit Edilen:** [Örn: Godot 4 + GDScript / Rust CLI / Next.js]
> * **Aktif Edilen Yerel Beceriler:** [Örn: `gamedev-copilot` ve `safe-git` aktif edildi]
> * **Öne Çıkan İnternet Becerisi:** [Örn: İnternette çok popüler `godot-state-machine` (★ 2.1k) var; istersen tek komutla çekebilirim]
> *(Yeni bir araç fikriyse: Patent taraması sonucu: Open / Crowded)*

Bu teşhisten sonra kullanıcının onayını alarak mimariye veya kodlamaya geç.
