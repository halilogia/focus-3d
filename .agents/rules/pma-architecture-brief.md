# Evrensel Mimari Standardı: PMA (Pragmatic Modular Architecture)

* **Yatay Katman Yasağı:** Eski kafa yatay katmanlar (`controllers/`, `services/`, `repositories/`) YASAKTIR.
* **4+1 Katman Modeli:** Her projede `core/` (iş kuralları/motor), `shared/` (atomik UI/yardımcılar), `pipelines/` (çapraz middleware), `features/` (VSA dikey dilimleri) ve `plugins/` şablonu zorunludur.
* **Public API & İzolasyon:** Her feature bağımsız dikey dilimdir; dışarıya yalnızca `index.ts` açar, derin iç importlar yapılamaz. Core katmanı 0 dış bağımlılıkla saf kalır.
