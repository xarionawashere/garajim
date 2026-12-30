# PR #21 — Yakındaki İstasyonlar İncelemesi ve Düzeltme Kaydı

**PR:** [#21 — feat: show nearby stations when fuel is low](https://github.com/xarionawashere/garajim/pull/21)  
**Çalışma dalı:** feature/open-world-low-fuel-station-panel  
**Kapsam sınırı:** main ve PR #20 değiştirilmez.  
**CI ilkesi:** Rutin değişiklikler için GitHub Actions otomatik tetiklenmez; ayrıntı için GITHUB-ACTIONS-POLITIKASI.md.

## 1. İnceleme özeti

PR #21; sürüş yakıt tahmini yüzde 35 veya altına indiğinde istasyon panelini bir kez otomatik açmayı, paneli X ile o sürüş boyunca kapalı tutmayı, en fazla beş istasyon göstermeyi, OpenStreetMap/Overpass verisini kullanmayı ve seçilen istasyonu uygulamanın dahili navigasyonuna aktarmayı hedefliyor.

Paylaşılan ekran görüntüsünde panel istasyon simgesine dokunularak açılmış ve tahmini yakıt yüzde 50 görünüyor. Bu durum tek başına otomatik açılma hatası değildir; panelin manuel açılması yüzde 50 seviyesinde de mümkün olmalıdır. Otomatik eşik davranışı ayrı bir sürüş testiyle doğrulanmalıdır.

## 2. Bulgular ve düzeltmeler

### P1 — Boş/null yakıt yüzdesi 0% gibi yorumlanabiliyordu

Önceki kontrol Number.isFinite(Number(estimate.percent)) kullanıyordu. JavaScript'te Number(null) ve boş dizenin sayısal karşılığı 0 olduğu için, status değeri estimated olan ancak percent alanı boş/null gelen bir sonuç gerçek sıfır yakıt gibi algılanabilirdi. Bu, hatalı panel açılmasına ya da 0% gösterilmesine neden olabilirdi.

**Düzeltme:** Yakıt yüzdesini tek noktadan doğrulayan yardımcı eklendi. null, undefined, boş metin veya sonlu olmayan değer geçerli tahmin sayılmıyor; yüzde yalnızca estimated durumunda ve kullanılabilir bir değer olduğunda 0–100 aralığına sınırlandırılıyor. Panel üst bilgisi ve harita özeti de aynı doğrulamayı kullanıyor.

### P1 — OSM normalleştirmesi bulunmayan anahtarları “mevcut” gibi gösterebiliyordu

Önceki normalleştirme, desteklenen her `fuel:*` anahtarını nesneye ekliyor; kaynak yanıtında bulunmayan değerler `undefined` kalıyordu. Sonraki `hasOwnProperty` kontrolleri ise bu alanları veri mevcutmuş gibi sayıyordu. Bu durum, özellikle açıkça “yok” etiketlerinin ve oktan derecesi kontrollerinin doğru yorumlanmasını engelleyebilirdi.

**Düzeltme:** Desteklenen etiketler için tek bir normalleştirme yardımcısı eklendi. Yalnızca kaynakta gerçekten bulunan ve boş olmayan değerler nesneye alınır. Yakıt ailesi kontrolleri artık anahtarın yanında değerin de gerçekten mevcut olmasını şart koşar. Regresyon testleri eksik etiketleri, açıkça uyumsuz yakıt etiketini ve açıkça mevcut yakıt etiketini ayrı ayrı sınar.

### P1 — Yerel depodan geri yüklenen null yakıt yüzdesi 0’a dönüşebiliyordu

Önceki geri yükleme kodu `Number(saved.fuelPercent)` kullandığı için depoda `null` varsa bunu `0` olarak okuyabiliyordu. Görünür başlık doğrudan tahmin fonksiyonundan beslense de, saklanan panel durumu yanlış bir değer taşıyabiliyordu.

**Düzeltme:** Saklanan yüzde yalnızca 0–100 aralığındaki sonlu bir sayı ise kabul edilir. `null`, metin veya geçersiz türler `null` olarak kalır. Yerel depodan geri yükleme regresyon testi eklendi.

### P1 — Elektrikli araçlarda soket bilgisi olmadan istasyon uyumlu işaretlenebiliyordu

Önceki mantık, `amenity=charging_station` veya elektrik yakıt etiketi gibi verilere dayanarak uyumluluk sonucunu `yes` yapabiliyordu. Araç profilinde şarj soketi kaydı bulunmadığı için bu sonuç araç-özel uyumu kanıtlamaz.

**Düzeltme:** Soket profili araç kaydına eklenene kadar bütün elektrik şarj adayları `unknown` kalır ve neden açıkça yazılır. Benzin/motorin/LPG türündeki araçlara yalnızca şarj noktası olarak etiketlenmiş kayıtlar uyumsuz sayılıp öneri listesinden çıkarılır. Böylece yanlış pozitif öneri verilmez.

### P1 — Birincil Overpass zaman aşımı yedek servisi engelleyebiliyordu

İki uç nokta aynı AbortController sinyalini paylaşıyordu. Birinci istek genel zaman aşımını tetiklediğinde sinyal iptal oluyor ve kod yedek uç noktaya geçmeden çıkabiliyordu.

**Düzeltme:** Genel istek iptali ile uç nokta başına zaman aşımı ayrıldı. Birincil uç nokta yerel zaman aşımına uğrarsa yedek uç nokta denenebilir; özellik kapatılır veya genel istek süresi aşılırsa tüm istekler yine iptal edilir.

### P1 — “Tekrar dene” bazı durumlarda sessizce hiçbir şey yapmıyordu

Buton doğrudan fetch fonksiyonunu çağırıyordu. cooldownUntil ve RFS_MIN_REQUEST_GAP kontrolleri force değeri ne olursa olsun çalıştığından, düğmeye basmak isteği sessizce durdurabiliyordu.

**Düzeltme:** Yeniden deneme ayrı bir eyleme alındı. İstek aralığı henüz dolmadıysa yeni istek korumayı delmeden sıraya alınıyor ve kullanıcıya açıklama gösteriliyor. Bekleme süresi dolmuşsa isteğin başlatılması deneniyor. Kullanıcı isteği otomatik tekrar deneme sayacına bağlı değil.

### P1 — Eski istasyonlar görünürken yeniden deneme düğmesi çıkmıyordu

Önceki kodda yeniden deneme düğmesi yalnızca gösterilecek liste boşken ekleniyordu. Önbellekteki istasyonlar mevcut olsa da yenileme başarısız olursa kullanıcı panelden tekrar deneyemiyordu.

**Düzeltme:** Hata durumu sürüyorsa yeniden deneme düğmesi liste boş olsun veya eski istasyonlar gösteriliyor olsun panelde görünür.

### P1 — Şarj istasyonu, araç soketi bilinmeden uyumlu işaretlenebiliyordu

Önceki kod, amenity=charging_station olan kaydı doğrudan uyumlu sayıyordu. Araç profilinde şarj soketi bilgisi olmadığı için istasyonun o araca uyduğu doğrulanamıyor.

**Düzeltme:** Elektrikli araçlarda soket profili yokken şarj noktası unknown kalıyor; kullanıcıya “Şarj var · araç soketi doğrulanmadı” açıklaması gösteriliyor. Yanlış bir uyumluluk iddiası üretilmiyor.

### P2 — OSM yakıt etiketi eksikken uyumluluk verisinin nedeni görünür değildi

Benzin, motorin ve LPG uyumu fuel:* etiketleriyle doğrulanabilir. Ancak OSM istasyon kayıtlarında bu etiketler her zaman bulunmaz. Marka veya istasyon adı tek başına belirli yakıtın istasyonda bulunduğunu kanıtlamaz; kayıtları topluca uyumlu saymak doğru değildir.

**Düzeltme:** İlgili yakıt ailesi için OSM etiketleri tamamen eksikse “Harita verisinde yakıt etiketi yok · uyum doğrulanmadı” mesajı gösteriliyor. Bilinmeyen istasyonlar uyumluya çevrilmiyor.

### P2 — Adres satırının boş olması veri kaynağından kaynaklanabilir

Adres satırı kayıtta bulunan addr:* OSM alanlarından üretiliyor. İstasyon nesnesinde adres etiketleri yoksa adres gösterilecek kaynak veri de yoktur. Ekran görüntüsü, bu istasyonların OSM'de tam adresi bulunduğunu kanıtlamıyor.

**Karar:** Adres uydurulmadı ve her istasyon için ek ters-jeokodlama isteği eklenmedi. Bu PR kapsamında bunun yerine gereksiz ağ bağımlılığı ve dış servis yükü oluşturulmadı. Her istasyon için gerçek adres gereksinimi ayrı ele alınmalı.

### P2 — Görüntüdeki %50 değeri otomatik açılmayı kanıtlamaz

Panel simgeye dokunarak açıldığı için yüzde 50'de görünmesi beklenen manuel davranıştır. Otomatik açılmanın kabul ölçütleri:

- Aktif ve duraklatılmamış sürüşte geçerli tahmin yüzde 35 veya altına ilk indiğinde panel bir kez açılır.
- null/boş/unknown tahmin 0% kabul edilmez.
- X ile kapatıldıktan sonra aynı sürüşte panel tekrar otomatik açılmaz.
- Yeni sürüşte kapatma tercihi sıfırlanır.

Bu durumlar için regresyon kontrolleri eklendi; gerçek GPS ve araç davranışı yine fiziksel cihaz testine ihtiyaç duyar.

## 3. GitHub Actions politikası

Eski workflow push, pull_request ve tag olaylarında otomatik çalışabiliyordu. Bu, kota zaten çok sınırlıyken sıradan kod değişikliklerinde Actions tüketebilirdi.

**Düzeltme:** Genel push/tag otomatik derlemeleri kapalıdır. Kullanıcının açık isteğiyle PR #21 için dar bir istisna tanımlandı: yalnızca ilgili kaynak/test/workflow dosyaları değiştiğinde PR tetiklemesi çalışır; gerçek runner işi yalnızca `feature/open-world-low-fuel-station-panel` dalında çalışır. `workflow_dispatch` ayrıca korunur. Böylece mevcut PR değişikliği APK üretebilirken sıradan push/tag olayları Actions harcamaz. Regresyon testi bu kuralı doğrular.

### İlk APK doğrulama koşusu

İlk scoped PR koşusunda bağımlılık kurulumu ve web derlemesi başarılı oldu. Test paketi 682 kontrol çalıştırdı; yalnızca `tests/t35_fuel_stations.js` içindeki eski metin eşleşmesi başarısız oldu. Uygulamadaki yeni belirsiz-yakıt etiketi doğru şekilde `Harita verisinde yakıt etiketi yok` biçiminde güncellendiği hâlde test eski `Yakıt uyumu doğrulanmadı` tam ifadesini arıyordu. Test artık güncel kullanıcı mesajının varlığını doğruluyor. İlk koşu hata nedeniyle APK adımlarına doğru biçimde geçmedi; güncellenen testle yeni bir koşu gerekir.

## 4. Doğrulama ve sınırlar

- PR #21'in açıklaması, değişen dosyaları, mevcut kodu, regresyon testlerini ve workflow tetikleyicileri incelendi.
- PR #21 mevcut durumda tek commit'ti; güncelleme tek commit olarak tutulmalıdır.
- Bu çalışma ortamında depoyu klonlama girişimi github.com DNS çözümlemesi başarısız olduğu için tamamlanamadı. Bu nedenle tam npm ci, npm test veya Android derlemesinin bu ortamda çalıştırıldığı iddia edilmiyor.
- Yeni davranışlar için regresyon testleri eklendi ve kaynak dönüşümleri yapısal olarak doğrulandı. Kota koruması gereği değişiklikten sonra yeni GitHub Actions çalıştırması tetiklenmeyecek.
- Tam npm test/web build ile gerçek telefon/GPS testi henüz tamamlanmış sayılmaz.

## 5. Kabul listesi

- [x] main dalına doğrudan commit yok.
- [x] PR #20 dalına/dosyalarına yazma yok.
- [x] Bilinmeyen yakıt uyumu yanlışlıkla uyumlu gösterilmiyor.
- [x] Boş/null yakıt yüzdesi 0% sayılmıyor.
- [x] Manuel tekrar deneme istek aralığına saygı gösteriyor ve sıraya alınabiliyor.
- [x] Birincil Overpass uç noktasının yerel zaman aşımından sonra yedek uç nokta denenebiliyor.
- [x] Genel push/tag otomatik derlemeleri kapalı; PR #21 için ilgili dosya değişiklikleriyle sınırlı bir APK üretim istisnası var.
- [x] Yeni PR #21 commit'i için build işi başlatılmalıdır; gerçek APK yalnızca run başarıyla biter ve artefakt yüklenirse hazır sayılır.
- [ ] Tam npm test/web build ve gerçek cihaz testi ayrıca tamamlanmalı.
