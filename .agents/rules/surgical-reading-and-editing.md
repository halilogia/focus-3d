# Kademeli Okuma ve Cerrahi Düzenleme

## Kademeli Okuma
- <350 satırlık tek odaklı dosya: doğrudan oku. Büyük/yeni dosya: önce `read_outline` / `rtk read -m 40`, sonra hedef aralık.
- Küçük fonksiyon değişikliği: `read_symbol_context` (gövde + importlar + tipler). Hata: stack trace → sembol → çağrı zinciri.
- Sembolün yeri bilinmiyorsa grep yerine token-lens `find_symbol`; "kim çağırıyor" için `find_references`. 500+ satırlık kaynak dosyanın tamamını okuma GravityGuard tarafından reddedilir.

## Cerrahi Düzenleme
- Küçük değişiklik için dosyayı baştan yazma; yalnız değişen bloğu `edit_file` / `replace_file_content` ile değiştir.
- Değişmeyen yorumları ve mimari dokümanları silme.
