# Garajım ürün sağlamlaştırma kontrolü

Bu belge, yerel yedekleme/geri yükleme güvenliği, Wear OS sayfa düzeni ve dağıtım öncesi manuel doğrulama için uygulanabilir kontrol listesidir. Google Drive/OAuth entegrasyonu bu çalışmanın kapsamı dışındadır; mevcut Drive kaynakları bu PR kapsamında değiştirilmez.

## Bu PR'daki değişiklikler

- Ortak premium CSS katmanı; tutarlı tipografi/boşluk, dar ekran uyumu, görünür klavye odağı, 44 px asgari dokunma alanları ve yüksek kontrast tercihleri eklendi.
- Ayarlar için Görünüm, Güvenlik, Hatırlatmalar, Keşfet ve Veri/Yedek kategorilerine hızlı erişim eklendi.
- Yerel yedekleme ve geri yüklemede canlı durum bölgesi, yükleniyor/başarı/hata bildirimleri ve dışa aktarma sırasında çift tıklamayı engelleme eklendi.
- Bu alanlar için `tests/t45_premium_ui_accessibility.js` regresyon kontrolleri eklendi.

- Yedek içe aktarmada 25 MiB dosya sınırı eklendi. Sınırı aşan dosya FileReader'a verilmeden reddedilir.
- Dosya okuma hatası ve iptali için ayrı kullanıcı mesajları eklendi.
- Dosya seçici temizlenir; kullanıcı aynı dosyayı düzelttikten sonra yeniden seçebilir.
- Birleşik yedekte 10.000 sürüş ve 1.000 Studio projesi sınırları doğrulanır. Yanlış tipte bölümler içe aktarma başlamadan reddedilir.
- Wear OS Kokpit / Müzik / Navigasyon / Garaj sayfalarının gruplandırması çocuk sırasındaki sayısal indeksler yerine kararlı Android view ID'lerini kullanır.
- Regresyon testleri büyük dosyaları, aşırı sayıda sürüş içeren yedekleri ve Wear OS XML sıralama değişikliklerini kapsar.

## Otomatik doğrulama

PR için GitHub Actions üzerinde aşağıdakiler çalıştırılmalıdır:

1. node build-web.js
2. npm test
3. Android telefon APK derlemesi
4. Wear OS APK derlemesi

CI sonuçları PR'da görünmeden bu değişiklikler doğrulanmış kabul edilmemelidir. Kaynak testleri gerçek telefon/saat davranışının veya üretim imzalı APK'nın yerine geçmez.

## Premium UI/UX manuel test matrisi
- [ ] 320 px genişliğindeki küçük telefonda Ayarlar yatay taşma yapmadan açılır; kategori kısayolları yatay kaydırılabilir.
- [ ] Görünüm, Güvenlik, Hatırlatmalar, Keşfet ve Veri/Yedek kısayolları doğru başlığa kaydırır.
- [ ] Yedek dışa aktarılırken yükleniyor durumu görünür, düğme geçici olarak devre dışıdır ve tamamlanınca başarı/hata mesajı gelir.
- [ ] Geri yüklemede dosya okunurken durum mesajı görünür; bozuk dosyada hata duyurulur ve kayıtlar korunur.
- [ ] Harici klavyeyle Tab kullanıldığında odak çerçevesi görünür; ekran okuyucu işlem durumunu duyurur.
- [ ] Sistem yüksek kontrast ve azaltılmış hareket ayarları açıkken temel akışlar kullanılabilir.

## Telefon üzerinde manuel test matrisi

### Yedekleme ve geri yükleme
- [ ] Küçük ve normal boyutlu JSON yedeği dışa aktarılır; dosya boş değildir ve app: garajim içerir.
- [ ] Geçerli yedek içe aktarılır; araçlar beklenen şekilde güncellenir ve mevcut sürüşler korunur.
- [ ] Aynı yedek ikinci kez içe aktarılır; sürüş kimlikleri çoğalmaz.
- [ ] Geçersiz JSON seçilir; uygulama kapanmaz ve mevcut kayıtlar değişmez.
- [ ] 25 MiB üstü dosya seçilir; okuma başlamadan açıklayıcı uyarı gösterilir.
- [ ] 10.000'den fazla sürüş içeren birleşik yedek seçilir; onay ekranına geçmeden reddedilir.
- [ ] Depolama alanı doluyken geri yükleme denenir; başarısızlık bildirilir ve eski kayıtların korunması kontrol edilir.
- [ ] Aynı dosya art arda yeniden seçilebilir.
- [ ] Aktif sürüş varken geri yükleme yapılmasının beklenen davranışı doğrulanır; aktif oturumun üzerine yazılmadığı kontrol edilir.

### Görsel ve etkileşim
- [ ] Ayarlar, yedekleme, araç listesi ve kayıt formları dar ekranlarda taşma yapmaz.
- [ ] Klavye açıldığında aktif alan ve kaydet düğmesi görünür kalır.
- [ ] Başarılı/başarısız işlemler kullanıcıya açık metinle bildirilir.
- [ ] Ekran okuyucu ile temel düğmeler anlaşılır isimlerle okunur.
- [ ] Sistem animasyonları azaltılmışken kritik işlem akışları kullanılabilir kalır.

## Wear OS manuel test matrisi

- [ ] Kokpit sayfasında hız, mesafe, süre ve sürüş eylemleri görünür.
- [ ] Sola/sağa kaydırma Kokpit, Müzik, Navigasyon ve Garaj sayfalarını doğru sırayla açar.
- [ ] Müzik kartı ve önceki/oynat-sonraki kontrolleri yalnızca Müzik sayfasında görünür.
- [ ] Navigasyon ve mini harita yalnızca Navigasyon sayfasında görünür.
- [ ] Yakıt, kilometre, park ve sesli pin eylemleri Garaj sayfasında görünür.
- [ ] Telefon bağlı değilken durum açıkça gösterilir; eski veriler canlıymış gibi sunulmaz.
- [ ] Sürüş başlat/duraklat/devam/bitir eylemleri telefondaki durumla tutarlıdır.
- [ ] Küçük ve yuvarlak ekranlarda başlıklar, düğmeler ve özet pencereleri kesilmez.
- [ ] Saatten uygulama arka plana alınıp geri dönüldüğünde bekleyen komutlar çoğalmaz.

## Yayın ve yükseltme kontrolü

- [ ] Mevcut kurulumun üzerine güncelleme yapılır; yerel araç ve sürüş verileri korunur.
- [ ] Temiz kurulum akışı kontrol edilir.
- [ ] Telefon ve saat APK'ları aynı sürüm numarasıyla üretilir.
- [ ] Kalıcı yayın için kullanılan imza anahtarı güvenli yedeklenir; debug APK'nın üretim sürümü yerine dağıtılmadığı doğrulanır.
- [ ] Release notları, bilinen sınırlamalar ve APK özetleri yayımlanır.

## Kapsam sınırı

Bu kontrol listesi cihaz üzerinde gerçekten çalıştırılmadan manuel testlerin geçtiği iddia edilmemelidir. Bu PR, Google Drive/OAuth izinleri, genel OAuth doğrulaması veya Drive eşitleme davranışını değiştirmeyi amaçlamaz.
