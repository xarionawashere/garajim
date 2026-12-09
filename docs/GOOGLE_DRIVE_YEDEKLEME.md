# Google Drive yedekleme ve eşitleme

Bu belge, Garajım Android uygulamasındaki isteğe bağlı Google Drive katmanını açıklar. Drive özelliği kapalıyken araç/sürüş verilerinin kaynağı cihazdaki yerel kayıtlardır; uygulama Drive'a bağlanmak için otomatik olarak izin istemez veya veri göndermez.

## Tasarım

- **Tek kaynak, açık seçim:** Google Drive bağlantısı ve anlık eşitleme iki ayrı tercihtir. Bağlanmak tek başına mevcut yerel veriyi yüklemez. Eşitleme kapalıysa Drive dosyası değişmez.
- **Tek kanonik dosya:** Drive'da “Garajım Yedekleri/Garajim-Senkron.json” kullanılır. Yerel bir kayıt yazıldıktan sonra küçük bir gecikmeyle tam JSON paketi yeniden hazırlanır ve bu dosya güncellenir. Hızlı yazmalar tek aktarımda birleştirilir.
- **Önce yerel kuyruk:** Tam yedek uygulamanın özel dosya alanında hazırlanır. Ağ yoksa veya Drive isteği başarısızsa yerel kayıtlar değişmez; sonraki açık uygulama senkronu veya zamanlanmış görev yeniden dener.
- **Tarihli koruma kopyaları:** El ile alınan kopyalar Garajim-Manuel-Yedek-YYYY-MM-DD-HH-mm-ss.json; zamanlanmış kopyalar Garajim-Otomatik-Yedek-YYYY-MM-DD.json biçimindedir. Aynı günün otomatik kopyası güncellenir; en çok 20 otomatik ve 10 manuel kopya tutulur.
- **Dışarıdaki değişiklikte dur:** Drive dosyasının bilinen sürümü beklenmedik biçimde değişmişse uygulama otomatik üzerine yazmayı durdurur ve çakışma durumu gösterir.
- **Kapsamı dar tut:** Android drive.file izni kullanılır. Bu izin uygulamanın oluşturduğu veya uygulamayla açılıp paylaşılan dosyalara sınırlı erişim sağlar; bütün Drive dosyalarını taramak için geniş bir izin istemez. Liste, Garajım'ın klasöründeki ve uygulamanın erişebildiği dosyaları gösterir.
- **Belirteçleri saklama:** Google erişim belirteci JavaScript/localStorage'a veya yedek JSON'a yazılmaz; yetkilendirme ve ağ çağrıları yerel Android katmanından yürütülür.

## Ayarlar ekranında kullanım

1. **Google Drive'a bağlan** düğmesine dokun ve Google'ın izin penceresini tamamla. Bağlanmak tek başına senkronu açmaz.
2. Ana senkron dosyası yoksa **Bu cihazı Drive'a aktar** ile yerel verinin yüklenmesini onayla. Dosya varsa önce **Drive yedeklerini gör** ile inceleyebilir veya mevcut dosyayı değiştirmeyi seçebilirsin; üzerine yazılmadan önce koruma kopyası alınır.
3. **Anlık eşitleme** açıkken sonraki yerel kayıt değişiklikleri Drive dosyasına gönderilir. Kapattığında arka plan görevi iptal edilir; yerel kayıtlar kaynak olmaya devam eder.
4. Zamanlanmış Drive yedeği için **Her gün / 3 günde bir / Haftalık / 2 haftada bir / Aylık** aralığını seç. Android'in güç tasarrufu ve ağ ilkeleri görev saatini geciktirebilir; bu bir kesin saat garantisi değildir.
5. **Drive yedeklerini gör** listesinden kanonik veya tarihli JSON kopyasını seçip **Bu yedeği yükle** ile indirebilirsin. Dosya yerel olarak doğrulanmadan içe aktarılmaz. Tarihli kopya yüklenirken canlı eşitleme geçici olarak kapatılır ve ana senkron dosyası değiştirilmez.

## İçe aktarma davranışı

Drive'dan indirilen dosya mevcut JSON içe aktarma doğrulamalarını kullanır. Araç listesi yedekten gelir; sürüşler kimlik ile birleştirilir ve cihazdaki mevcut sürüşler korunur. Studio projeleri ve ek sürüş kayıtları desteklenen birleştirme kurallarıyla alınır. Bu, kasıtlı bir veri-koruma politikasıdır; yerel verileri Drive dosyasının her alanıyla körlemesine silip değiştiren bir klonlama işlemi değildir.

Tam JSON; araç profilleri, bakım/masraf kayıtları, sürüş geçmişi ve varsa GPS rota noktaları, park bilgisi, Studio projeleri ve desteklenen ayarları içerebilir. Google Drive entegrasyonundaki tam JSON kuyruk sınırı 20 MB'dır; sınır aşılırsa güncel yedek Drive'a gönderilmez ve eski yerel kuyruk yeni kayıt olarak kullanılmaz. Fotoğraf boyutlarını azalt veya yerel JSON dışa aktarımını kullan. Drive kopyası ayrı uygulama katmanı şifrelemesiyle sarılmaz; yükleme HTTPS üzerinden Google Drive'a gider ve Google hesabı erişimiyle korunur. İlk aktarım onayında bu veri aktarımına dikkat et.

## Google Cloud kurulumu (dağıtım için gerekli)

Kod, OAuth proje kaydını senin yerine oluşturamaz. Drive özelliğini dağıtıma açmadan önce uygulamaya ait bir Google Cloud projesinde şu adımlar tamamlanmalıdır:

1. **Google Drive API**'yi etkinleştir.
2. OAuth consent/branding bilgilerini (uygulama adı, destek iletişim bilgisi, gizlilik politikası ve gerekiyorsa kullanım koşulları) doldur.
3. **Android OAuth client** oluştur. Paket adı com.garajim.app; SHA-1 imza parmak izi, kullanıcıya verdiğin APK'yı imzalayan sertifikayla eşleşmelidir. Debug ve dağıtım/release imzaları farklıysa her ikisini de uygun test için kaydet.
4. OAuth izin ekranında kodun istediği https://www.googleapis.com/auth/drive.file kapsamını izin verilen kapsamlar arasına ekle; test modunda kullanacak Google hesaplarını test kullanıcılarına ekle.
5. Gerçek cihazda aynı OAuth istemci ayarı ve ilgili imza ile üretilmiş APK'da bağlanma, ilk dosya oluşturma, güncelleme, tarihli kopya ve geri yükleme senaryolarını test et. Test modundaki hesaplarda Google izin/uygulama doğrulama uyarıları görülebilir.

Google'ın güncel yönergeleri:
- [Android'de Google kullanıcı verisine erişimi yetkilendirme](https://developer.android.com/identity/authorization) — Android OAuth istemcisinin paket adı ve SHA-1 imza parmak izi gerekir.
- [Drive API kapsamlarını seçme](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) — drive.file kapsamı dar izinlerden biridir; izin ekranında ayrıca tanımlanmalıdır.
- [Drive dosyasını yükleme/güncelleme](https://developers.google.com/workspace/drive/api/guides/manage-uploads) — var olan dosya içeriği Drive API v3'te PATCH ile güncellenir.

Bu depo Google Cloud müşteri projesi, API anahtarı, imza parmak izi veya OAuth onayını içermiyor. Bunlar projenin sahibi tarafından Google Cloud Console'da yapılandırılmalı; özel anahtarlar veya erişim belirteçleri kaynak koduna/PR'a konulmamalıdır.

## Bilinen sınırlar

- Eşitleme Android native uygulama köprüsünde kullanılabilir; normal tarayıcı/PWA açılışında Drive OAuth köprüsü bulunmayabilir.
- Zamanlanmış yedekleme Android WorkManager üzerinden ağ bağlantısı olduğunda çalışır ve işletim sistemi tarafından geciktirilebilir. Gerçek zamanlı sunucu senkronu veya iki taraflı bir veritabanı değildir.
- Birden fazla cihaz aynı anda kanonik dosyayı değiştirirse otomatik üzerine yazmak yerine çakışmayı durdurmak amaçlanır.
- Gerçek Google hesabı, OAuth izin akışı ve fiziksel cihazdaki geri yükleme ancak proje kimlik bilgileri tamamlandıktan sonra doğrulanabilir; CI bunları taklit etmez.
