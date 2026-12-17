# Terminal Çıktısı (RTK)

- Komutları `rtk` önekiyle çalıştır (`rtk git status`, `rtk test`, `rtk grep`); ağır komutta `tsave run -- <komut>`.
- Sınırsız `git log` / `git diff` / `dir /s` / `-Recurse` çalıştırma; `-n 20`, `--stat`, `| head` ile sınırla.
- Test/build patladığında kök hata zinciri (`Caused by:`, stack frame) asla kırpılmaz; gerekirse `rtk recall`.
