# GitHub Actions Kullanım Politikası — Garajım

## Varsayılan kural

**GitHub Actions rutin geliştirme ve test döngüsü için kullanılmayacak.** Kota çok sınırlı kabul edilir. Kod yazma, dosya düzenleme, doküman güncelleme, küçük hata düzeltmesi veya sıradan commit olayları yeni Actions çalıştırması başlatmamalıdır.

## İzin verilen tetikleme

- .github/workflows/build-apk.yml genel push ve tag olaylarında otomatik build başlatmaz.
- **Açık istisna:** feature/open-world-low-fuel-station-panel dalındaki PR #21 için; yalnızca APK/web/test ile ilişkili dosya yolları değiştiğinde pull_request işi tetiklenebilir. Build işi başka PR dallarında runner tüketmez.
- workflow_dispatch korunur; telefon/Wear OS APK'sı veya Release gerektiğinde kullanıcı tarafından manuel başlatılabilir.
- Release hedefi yalnızca kullanıcı hangi sürüme yayın yapılacağını açıkça seçtiğinde kullanılmalıdır.

## Yasaklar

- push olayında otomatik build/test.
- Belirtilen PR #21 istisnası dışında, kota koruma amacıyla gereksiz pull_request build/test çalıştırmaları.
- Kota koruma amacıyla kapatılmış otomatik iş akışlarını tekrar etkinleştirmek.
- Başarısız veya çalıştırılmamış bir kontrolü geçmiş gibi bildirmek.
- Sırf kontrol sonucunu görmek için aynı işi tekrar tekrar başlatmak.
- Kullanıcı istemeden Actions'ı yeniden çalıştırmak veya Codex inceleme kotasını tüketmek.

## Geliştirme akışı

1. Kod ve test değişikliklerini önce çalışma ortamında hazırla.
2. Mümkün olan sözdizimi, regresyon ve build kontrollerini yerelde çalıştır.
3. Yerel kontrol engellenirse (ör. ağ/DNS, eksik bağımlılık veya Android SDK), engeli ve çalıştırılamayan kontrolleri açıkça yaz.
4. Değişiklikleri tek bir tutarlı commit halinde hedef PR dalına gönder; main dalına doğrudan yazma.
5. Genel geliştirmede Actions kullanma; APK gerektiğinde önce yerel kontrolleri çalıştır, yalnızca belirtilen PR #21 istisnasını veya açıkça istenen manuel workflow_dispatch çalışmasını kullan.
6. APK veya test sonucu raporlanırken gerçek sonucu bildir; çalıştırılmayan testi geçmiş gibi gösterme.

## Kapsam

Bu politika garajim deposunun .github/workflows/ altındaki tüm iş akışları için varsayılan çalışma kuralıdır. Genel push/tag tetiklemeleri yasaktır. Yalnızca PR #21 için ilgili dosyalarda değişiklik olduğunda APK/entegrasyon derlemesine izin veren dar istisna mevcuttur; job koşulu gerçek runner kullanımını PR #21 dalıyla sınırlar. Yeni otomatik tetikleyici eklenmesi için kullanıcı onayı ve açık kota gerekçesi gerekir.
