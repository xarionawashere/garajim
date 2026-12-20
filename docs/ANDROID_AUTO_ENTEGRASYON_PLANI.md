# Android Auto entegrasyonu: ilk mimari kararlar

- Durum: İlk Android Auto navigasyon prototipi eklendi; CI ve DHU doğrulaması bekleniyor. Google Play yayını veya gerçek araç testi tamamlanmış sayılmaz.
- Tarih: 2026-12-16
- Çalışma dalı: `feature/open-world-android-auto-fuel-stations`
- Amaç: Android Auto için gerçekçi bir teknik yol seçmek; mevcut telefon ve Wear OS özelliklerini korumak.

## 1. Yönetici özeti

Garajım için hedef, mevcut uygulamanın tamamını araç ekranına kopyalamak değil; Android Auto'nun resmî araç arayüzü kuralları içinde gerçekten işe yarayan bir sürüş deneyimi sunmaktır. Mevcut telefon uygulaması araç yönetiminin tam merkezi olarak kalır. Araç ekranı için ayrı ve daha dar bir arayüz düşünülür.

**İlk yön:** Önce Android Auto telefon yansıtma yolunu araştır. Araç içi bağımsız Android işletim sistemi (Android Automotive OS veya üreticiye ait başka bir Android sistem) bulunduğunu varsayma. Kullanıcının 2021 Fiat Egea Lounge Plus teybinin Uconnect, Android Auto ve Apple CarPlay ibarelerini gösterdiği biliniyor; teyp üzerinde bağımsız Android işletim sistemi ya da ADB erişimi olduğu henüz doğrulanmadı.

PR başlangıçta dokümantasyonla açıldı; kullanıcı onayından sonra aynı dalda Android Auto navigasyon prototipi de eklendi. `main` dalına doğrudan commit yapılmadı. Değişiklikler ayrı Car App Service ve doğrulanmış, sınırlandırılmış navigasyon snapshot'ıyla sınırlıdır.

## 2. Mevcut depodan doğrulananlar

- Android uygulama paketi Capacitor tabanlıdır; `package.json` içinde `@capacitor/android` ve `@capacitor/core` 6.x ailesi bulunur.
- `.github/workflows/build-apk.yml`, Android projesini CI sırasında `npx cap add android` ve `npx cap sync android` ile üretir; `native-android/` altındaki Java dosyaları bu geçici Android projesine kopyalanır ve manifest/Gradle ayarlarının bir bölümü iş akışında eklenir.
- Araç kayıtları web tarafında `localStorage` içindeki `garaj_v4` anahtarından okunur (`src/js/core.js`).
- Yerel `GarajimNativeBridge.syncWidget(...)` köprüsü widget'lar için seçilmiş araç alanlarını, bakım özetini ve yaklaşan hatırlatmaları Android tarafına aktarır. Bu mevcut özet, bütün araç geçmişini, masraf satırlarını veya tüm bakım kayıtlarını genel amaçlı bir Android Auto veri deposu olarak sunmaz.
- `src/js/navigation.js` içinde rota arama, manevra/yönlendirme metinleri ve sesli yönlendirme akışı vardır. Ancak bu akış mevcut web görünümüne ve mevcut rota/veri katmanına bağlıdır; Android for Cars App Library ile uyumlu olduğu henüz gösterilmedi.
- Ana daldaki kaynak taramasında `CarAppService` veya `androidx.car.app` entegrasyonu bulunmadı. Bu nedenle mevcut uygulama Android Auto'ya hazır kabul edilemez; ayrı bir araç arayüzü entegrasyonu gerekir.

## 3. İlk mimari kararlar

### ADR-01 — İlk hedef Android Auto'dur; bağımsız teyp Android'i varsayılmaz

**Karar:** İlk teknik hedef, Garajım'ın telefonda çalışan uygulamasına bağlanan Android Auto deneyimidir.

**Gerekçe:** Android Auto, uyumlu telefon uygulamasının sürüşe uygun arayüzünü uyumlu araç ekranına taşır. Android Automotive OS ise aracın içine yerleşik, uygulamaların doğrudan kurulabildiği bağımsız sistemdir. Bunlar birbirinin yerine kullanılamaz.

**Sonuç:** Teybe doğrudan APK kurma, kablosuz ADB veya cihazın root erişimi bu PR'ın kapsamı değildir. Bu yollar ancak teybin bağımsız işletim sistemi ve erişim imkânı somut biçimde doğrulanırsa ayrı bir araştırma konusu olur.

### ADR-02 — Kategori uygunluğu kodlamadan önce geçilmesi gereken kapıdır

Android Auto, herhangi bir mobil uygulamanın ekranını serbestçe gösterebilen genel amaçlı bir yansıtma yüzeyi değildir. Android for Cars App Library; navigasyon, ilgi noktaları (POI), IoT, hava durumu ve desteklenen medya deneyimleri gibi kategoriler için araç şablonları sunar. Uygulama gerçek işlevine uyan bir kategori ve o kategoriye ait kalite kurallarıyla eşleşmelidir.

**İlk incelenecek aday: Navigasyon.** Garajım'da rota/yön tarifi akışı bulunduğu için, Android Auto'nun navigasyon gerekliliklerini gerçekten karşılayıp karşılayamayacağı teknik bir kanıt adımıyla değerlendirilmelidir. Mevcut bir navigasyon ekranına sahip olmak tek başına yeterli kanıt değildir.

**İkinci ve koşullu aday: POI.** Yakıt istasyonu, otopark veya servis bulma gibi ilgi noktası işlevleri ancak kullanıcıya sunulan gerçek ürün işlevi ve kategori gereklilikleriyle örtüşüyorsa değerlendirilir.

**Kabul edilmeyen kestirme:** Araç/garaj yönetimini yalnızca Android Auto'da görünmek için IoT, medya veya başka bir kategori diye etiketlemek. Kategori seçimi uygulamanın gerçek ana işlevine dayanmalıdır.

### ADR-03 — Telefonda tam Garajım, araç ekranında sınırlı görev akışı

Telefon uygulaması araç bilgileri, bakım, belge, yakıt, masraf, sürüş geçmişi ve Garajım Studio için tam deneyim olmaya devam eder. Android Auto'da her kaydı listelemek veya araç kullanırken kapsamlı CRUD formları açmak ilk hedef değildir.

İlk prototip ancak kategori geçidinden sonra, ilgili göreve odaklanır. Navigasyon uygun bulunursa başlangıç kapsamı şu taslakla sınanabilir:
- mevcut rota/sürüşü başlatma veya sürdürme;
- sıradaki manevra, kalan mesafe ve tahmini süre gibi sürüşte gerekli özetler;
- sesli yönlendirme ve rotayı bitirme;
- araç kullanırken dikkat dağıtacak ayrıntılı düzenleme ekranlarını açmama.

Bu maddeler kesin ürün taahhüdü değil, kategori araştırması olumlu sonuçlanırsa doğrulanacak prototip kapsamıdır.

### ADR-04 — Mevcut veri modeli korunur; araç uygulamasına güvenli bir özet aktarılır

Garajım'ın kayıtları bugün öncelikle cihazdaki web uygulaması verisidir. Native widget köprüsündeki mevcut özet verisinin bütün kayıtları kapsadığı varsayılmayacaktır.

İleride bir Car App Service yapılırsa, araç arayüzü için gereken asgari ve açıkça tanımlanmış bir veri projeksiyonu tasarlanmalıdır. Veri kaynağı, güncellenme zamanı, eksik/eski veri davranışı ve WebView ile native katman arasındaki aktarım sınırları belirlenmeden tam kayıtları okumaya çalışan kod yazılmamalıdır. Bu aşamada sunucu, hesap sistemi veya zorunlu bulut senkronizasyonu eklenmeyecektir.

### ADR-05 — Yeni araç arayüzü mevcut uygulamadan ayrıştırılır

Kategorinin uygun olduğu doğrulanırsa olası teknik yön, Android for Cars App Library ile ayrı bir araç arayüzü katmanıdır: `CarAppService`, oturum/screen yapıları ve sürüşe uygun şablonlar.

Bu entegrasyon, mevcut Capacitor/WebView ekranını araç ekranında zorla açma yaklaşımı değildir. Native kaynakların CI sırasında üretilen Android projesine nasıl eklendiği ayrıca ele alınmalıdır: bağımlılık, manifest hizmet kaydı ve gerekli metadata, mevcut GitHub Actions üretim zinciriyle birlikte yönetilmelidir.

Önce uyumluluk prototipi; sonra kalıcı entegrasyon. Mevcut Java köprüsü, script sırası, Wear OS senkronizasyonu veya Android widget'ları bu planı uygulamak adına gerekmedikçe değiştirilmez.

### ADR-06 — Geliştirici modu kategori veya yayın kısıtını atlatmaz

Android Auto geliştirici modu ve Desktop Head Unit (DHU), uygulama geliştirme ve testinde kullanılabilir. Ancak geliştirici modu, desteklenmeyen bir uygulama kategorisini araç ekranında çalıştırmanın garantisi değildir. “Unknown sources” seçeneğinin kapsamı da sınırlıdır; Android for Cars App Library ile yazılmış uygulamaların kurallarını devre dışı bırakmaz.

Gerçek araçta test ve dağıtım için resmî test kanalları, Android Auto kalite yönergeleri ve Google Play incelemesi ayrıca değerlendirilir. Test simülatöründe başarı tek başına yayımlanabilirlik kanıtı sayılmaz.

## 4. Karar ağacı

```mermaid
flowchart TD
    A["Android Auto entegrasyonu"] --> B["Mevcut ürün işlevi ve kategori uygunluğu"]
    B --> C{"Gerçekten desteklenen kategoriye uyuyor mu?"}
    C -->|Evet| D["Navigasyon adayı için teknik kanıt / DHU"]
    C -->|Hayır| E["Android Auto paneli geliştirmeyi durdur"]
    D --> F{"Kategori gereklilikleri ve veri akışı karşılanıyor mu?"}
    F -->|Evet| G["Ayrı Car App Service prototipi"]
    F -->|Hayır| H["Daha dar kapsamı değerlendir veya vazgeç"]
    G --> I["Build + regresyon + DHU testleri"]
    I --> J["Gerçek araç / iç test dağıtımı"]
    A --> K["Teybin kendi Android sistemi doğrulanırsa"]
    K --> L["Ayrı APK / ADB araştırması"]
```

## 5. Uygulama aşamaları

### Aşama 0 — İlk kararlar
- Mimari plan ve dokümantasyon indeksi eklendi.
- Kullanıcı onayı geldikten sonra uygulama prototipi aynı PR dalında geliştirilmeye başlandı.
- `main` dalına doğrudan commit yapılmadı.

### Aşama 1 — Kategori uygunluğu kanıtı
- Google'ın en güncel kategori tanımlarını ve navigasyon kalite kontrol listesini incele.
- Var olan rota/yönlendirme işlevlerini Android Auto'nun gereksinimleriyle madde madde eşleştir.
- Gerekli navigasyon özellikleri ve teknik boşluklar belirlenmeden bağımlılık/manifest değişikliği yapma.
- Navigasyon uygun bulunmazsa kategoriyi zorlamak yerine POI işlevinin gerçekten yeterli olup olmadığını değerlendir; o da uygun değilse genel araç paneli hedefini Android Auto'dan çıkar.

### Aşama 2 — Ayrı, küçük native prototip
Kategori geçidini geçerse:
- `androidx.car.app` sürümünü, projenin üretim zinciri ve güncel Android dokümantasyonuyla uyumlu biçimde seç.
- `CarAppService`, oturum ve en küçük gerekli ekran(lar)ı ekle.
- Gerekli manifest/Gradle değişikliklerini yalnızca `.github/workflows/build-apk.yml` içinde üretilen Android projesine doğru şekilde uygula.
- Mevcut uygulama arayüzü/işlevleri ve Wear OS için regresyon riski oluşturma.

### Aşama 3 — Veri akışı
- Araç arayüzünün ihtiyaç duyduğu en az alanları belirle.
- WebView verileri ile native katman arasında tek, doğrulanabilir ve sürüş için yeterli veri akışı oluştur.
- Veri eksik veya eski olduğunda açık durum göster; sessizce yanlış veri sunma.
- Veriyi çoğaltan yeni bir bulut hesabı ya da zorunlu sunucu ekleme.

### Aşama 4 — Doğrulama
- Mevcut `npm test` ve Android paket üretim hattını çalıştır.
- Android Auto DHU üzerinden kategoriye özgü kalite kontrol maddelerini dene.
- Bağlantı kopması, boş araç listesi, eski veri, GPS/konum izni reddi, yönlendirme kesilmesi ve sürüş bitirme akışlarını sınayacak testleri ekle.
- Test sonuçlarını gözlemlemeden “çalışıyor” olarak raporlama; gerçek araca erişim olmadan Fiat teybi üzerinde test yapıldığını söyleme.

## 6. Bu PR'ın kapsamı

**Dahil:**
- Bu mimari plan ve dokümantasyon indeksine bağlantı.
- Ayrı Android Auto `CarAppService` ve `NavigationTemplate` prototipi.
- WebView navigasyonundan sınırlandırılmış route snapshot aktarımı.
- OSM tile surface renderer ve navigasyon metadata güncellemeleri.
- GitHub Actions üretim hattında Car App Library bağımlılığı ve manifest kaydı.

**Hariç:**
- `main` dalına doğrudan commit veya PR birleştirme.
- Android Auto görünürlüğünü zorla açmaya çalışan uyumsuz faaliyetler.
- Ekran yansıtma/bypass, teybe APK yükleme varsayımı veya ADB üzerinden teybe erişim iddiası.
- Garajım'ın mevcut veri modelini, Drive yedeklemesini, Android widget'larını veya Wear OS senkronizasyonunu değiştirmek.
- Android Automotive OS desteği.

## 7. Tamamlanma ölçütleri

Bir sonraki kod PR'ına geçmeden önce:
1. En az bir kategori için ürün işlevi ve kalite gereklilikleriyle kanıtlanmış eşleşme bulunmalı.
2. Android uygulamasının hangi bileşenlerle üretildiği ve Car App Library entegrasyonunun CI'ya nasıl ekleneceği net olmalı.
3. Native katmanın ihtiyaç duyacağı veri alanları, mevcut widget özetiyle karıştırılmadan tanımlanmalı.
4. Build ve regresyon testleri başarılı olmalı; DHU testleri sonuçlarıyla kaydedilmeli.
5. Telefon uygulaması ve Wear OS davranışları etkilenmemeli.

## 8. Resmî teknik kaynaklar

- [Android for Cars overview](https://developer.android.com/training/cars)
- [Android for Cars App Library](https://developer.android.com/training/cars/apps/library)
- [Android for Cars App Library proje kurulumu ve desteklenen kategoriler](https://developer.android.com/training/cars/apps/library/set-up-project)
- [Navigasyon uygulaması gereksinimleri](https://developer.android.com/training/cars/apps/navigation)
- [Araç uygulaması kalite yönergeleri ve kategori kontrol listeleri](https://developer.android.com/docs/quality-guidelines/car-app-quality)
- [Android Auto / Android Automotive OS test rehberi](https://developer.android.com/training/cars/testing)
- [Desktop Head Unit (DHU)](https://developer.android.com/training/cars/testing/dhu)
- [Android Auto'da desteklenen kategori ve uygulama davranışı](https://developer.android.com/training/cars/platforms/android-auto)

---

## 9. Bu PR'daki prototip uygulaması ve açık doğrulamalar

### Eklenen bileşenler
- \`native-android/src/main/java/com/garajim/app/GarajimCarAppService.java\`: Android Auto Car App Service, navigation template, navigation lifecycle metadata ve map surface renderer.
- \`GarajimNativeBridge.syncCarNavigation(...)\`: WebView'den gelen snapshot'ı boyut, sayı ve koordinat sınırlarıyla doğrulayıp uygulama özel SharedPreferences alanına yazar.
- \`src/js/navigation.js\`: Mevcut navigasyon rotası, güncel manevra, kalan mesafe, ETA ve sınırlı rota noktalarını native katmana gönderir; navigasyon bitince aktif durumu kapatır.
- \`.github/workflows/build-apk.yml\`: Car App Library 1.7.0 ve Android Auto servis/izin metadata'sı üretilen Capacitor Android projesine eklenir.
- Harita yüzeyi, yalnızca görüntü alanındaki OpenStreetMap döşemelerini indirir, uygulama önbelleğinde saklar ve atıf gösterir. Ağ yoksa route overlay boş/renksiz harita zemini üzerinde kalır; eski yönlendirme snapshot'ı 90 saniyeyi geçtiğinde aktif navigasyon gibi sunulmaz.

### Bilinen kapsam sınırları
- Bu prototip **mevcut telefon navigasyonu başladıktan sonra** aktif rotayı Android Auto'ya yansıtır. Android Auto ekranından henüz hedef arama, rota hesaplama veya yeni navigasyon başlatma akışı yoktur.
- Android Auto yüzeyi ve rota bilgisi gerçek Fiat Egea / DHU üzerinde henüz doğrulanmadı. CI derlemesi, uygulamanın Google Play'de kabul edileceğini veya araçta görüneceğini tek başına kanıtlamaz.
- Host allowlist release build'de Car App Library'nin örnek güvenilir host listesine dayanır; debug build test için allow-all kullanır.
- OpenStreetMap tile hizmetinin kullanım koşulları, gerçek trafik yükü ve tile cache davranışı ayrıca gözden geçirilmelidir. Ticari/yoğun kullanım için ayrı bir tile sağlayıcısı gerekebilir.

### Sonraki doğrulama kapıları
1. GitHub Actions \`npm test\` ve telefon/Wear OS APK derlemesi başarılı olmalı.
2. Android Auto Desktop Head Unit (DHU) üzerinde uygulama keşfi, route state, NavigationTemplate, map surface, koyu tema ve bağlantı kaybı sınanmalı.
3. Aktif rota başlatma/durdurma ve WebView → native snapshot akışı gerçek Android telefonda doğrulanmalı.
4. Son olarak gerçek araç bağlantısı ve Play dağıtım uygunluğu ayrı kontrol edilmeli.


### Yakıt istasyonundan Android Auto'ya rota devri

- Açık Dünya haritasındaki istasyon işaretçisi, istasyon adını ve koordinatlarını mevcut telefon navigasyonunun `nvRouteTo({ name, lat, lng })` girişine verir. Harita işaretçisi harici Google Haritalar bağlantısı açmaz.
- Telefon rotayı hesapladıktan sonra kullanıcı `Navigasyonu başlat` eylemini onaylar. `nvStart` → `nvPersistSession` → `nvPushCarNavigation` akışı hedef adını, koordinatları, manevra özetini ve sınırlı rota noktalarını native köprüye aktarır.
- Native `GarajimNativeBridge.syncCarNavigation` alanları ve koordinatları doğrular; `GarajimCarAppService` yalnızca güncel ve aktif telefon rotasını Android Auto navigasyon şablonuna yansıtır; harita yüzeyinde hedef adı da gösterilir. Android Auto tarafında ikinci bir rota motoru veya ikinci veri kaynağı oluşturulmaz.
- İstasyon arama ve seçimi telefonda yapılır. Android Auto ekranında bağımsız istasyon listesi gösterme veya araç ekranından yeni rota oluşturma bu PR'ın kapsamına dahil değildir; bunun için ayrı POI/kategori uygunluğu ve sürüşte etkileşim tasarımı doğrulaması gerekir.
- `tests/t36_fuel_station_car_handoff.js` bu bağlantının script sırası, dahili rota hedefi, telefon navigasyonundan native snapshot'a aktarım ve eski/bozuk rota durumlarının reddi için regresyon kontrollerini kapsar.

**Durum notu:** Bu, Android Auto için ilk gerçek kod prototipidir; tam özellikli navigasyon ürününün, DHU testinin, gerçek araç testinin veya Google Play onayının tamamlandığı anlamına gelmez.
