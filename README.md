<div align="center">
  <img src="icon.png" alt="Garajım uygulama simgesi" width="112" />
  <h1>Garajım</h1>
  <p><strong>Aracının dijital garajı. Sürüşün bileğinde.</strong></p>
  <p>Araçlarını, bakım takvimini, yakıt ve masraflarını, GPS sürüşlerini ve araç projelerini tek bir yerde yönet. Uyumlu Wear OS saatinden sürüşüne eriş.</p>
  <p>
    <a href="https://github.com/xarionawashere/garajim/releases"><img src="https://img.shields.io/github/v/release/xarionawashere/garajim?display_name=tag&label=son%20s%C3%BCr%C3%BCm" alt="Son sürüm" /></a>
    <a href="https://github.com/xarionawashere/garajim/actions/workflows/build-apk.yml"><img src="https://img.shields.io/github/actions/workflow/status/xarionawashere/garajim/build-apk.yml?label=Android%20CI" alt="Android CI durumu" /></a>
    <a href="https://github.com/xarionawashere/garajim/releases"><img src="https://img.shields.io/badge/platform-Android%20%7C%20Wear%20OS-3DDC84" alt="Android ve Wear OS" /></a>
    <img src="https://img.shields.io/badge/dil-T%C3%BCrk%C3%A7e-8A63D2" alt="Türkçe" />
  </p>
</div>

---

## İçindekiler

- [Garajım nedir?](#garajım-nedir)
- [Öne çıkan özellikler](#öne-çıkan-özellikler)
- [İndirme ve kurulum](#indirme-ve-kurulum)
- [Uygulama içi güncelleme](#uygulama-içi-güncelleme)
- [Veri ve gizlilik](#veri-ve-gizlilik)
- [Bilinen sınırlar](#bilinen-sınırlar)
- [Geliştirici kurulumu](#geliştirici-kurulumu)
- [Depo yapısı](#depo-yapısı)
- [Sürüm ve dağıtım akışı](#sürüm-ve-dağıtım-akışı)
- [Belgeler](#belgeler)
- [Lisans durumu](#lisans-durumu)

## Garajım nedir?

Garajım, araç sahipliğinin günlük takibini kolaylaştırmak için tasarlanmış Android uygulaması ve ona eşlik eden Wear OS saat uygulamasıdır. Araç bilgilerini, bakım ve belge tarihlerini, yakıt dolumlarını, masrafları ve sürüş geçmişini aynı yerde toplar. **Garajım Studio** ise araç projesi ve modifikasyon bütçesi hazırlamak için ayrı bir çalışma alanı sunar.

Uygulama öncelikle cihazda çalışacak şekilde tasarlanmıştır. Kullanıcı hesabı veya tüm araç kayıtlarını merkezi bir sunucuda tutan bir Garajım veri tabanı bu depoda tanımlı değildir. Google Drive eşitlemesi isteğe bağlıdır.

## Öne çıkan özellikler

### 🚘 Araç ve bakım yönetimi
- Birden fazla araç için marka, model, yıl, plaka, kilometre, fotoğraf, renk, yakıt türü ve notları saklama.
- Servis, muayene, trafik sigortası, kasko ve lastik değişimi gibi bakım/belge kalemlerini planlama.
- Tarih ve kilometreye dayalı hatırlatma akışlarıyla yaklaşan işlemleri takip etme.

### ⛽ Yakıt ve masraf takibi
- Yakıt dolumlarını litre, tutar, tarih, kilometre ve depo dolumu bilgileriyle kaydetme.
- Servis ve diğer harcamaları kategorilere ayırma; toplam maliyet, yakıt tüketimi ve kilometre başına maliyeti inceleme.
- Desteklenen fiş ve kilometre sayacı görsellerinden OCR ile değer çıkarma; kaydetmeden önce değerleri kontrol edip düzenleme.

### 🗺️ GPS sürüş kaydı ve navigasyon
- GPS üzerinden sürüş rotası, mesafe, süre ve hız ölçümlerini kaydetme.
- Sürüş geçmişi, rota tekrar oynatma, GPX dışa aktarma ve sürüşleri karşılaştırma.
- Kullanıcının belirlediği hız limitleri için uyarılar, haftalık kilometre hedefleri ve Sürüş DNA profilleri.
- Yer ve adres arama, rota seçenekleri, sesli yönlendirme, yeniden rota hesaplama ve park konumunu kaydetme.

### ⌚ Wear OS saat uygulaması
- Uyumlu Wear OS saatinde araç seçme ve sürüşü başlatma, duraklatma, sürdürme veya bitirme.
- Sürüş ölçümlerini, hız/GPS/telefon bağlantısı durumunu ve sürüş özetini görüntüleme.
- Hızlı yakıt/kilometre kaydı, park bilgisi, müzik kontrolleri ve navigasyon manevralarına erişme.

Saat uygulaması, telefonla eşleştirme ve gerekli izinleri gerektirir. Wear OS mini haritası rota çizgisini şematik olarak gösterir; tam sokak haritası değildir.

### 🛠️ Garajım Studio
- Kayıtlı araçla veya bağımsız bir araç profiliyle proje oluşturma.
- Araç fotoğrafını referans olarak ekleme ve renk varyantlarını genel otomobil maketi üzerinde karşılaştırma.
- Parça/iş kalemleri, kullanıcı tarafından girilen fiyatlar, durumlar ve proje günlüğüyle bütçe hazırlama.
- Proje özetini paylaşma ve desteklenen proje verilerini JSON olarak dışa aktarma.

Studio, fotoğraf üzerinde otomatik ve gerçekçi modifikasyon yapmaz; parça uyumluluğunu veya kullanıcı tarafından girilen fiyatları doğrulamaz.

### 🎨 Kişiselleştirme ve günlük araçlar
- 24 tema paketi ve telefon başlatıcısı için 15 alternatif uygulama simgesi.
- Garaj kartı, bakım takibi, yakıt/kilometre ve rozetler için Android ana ekran widget'ları.
- 53 başarım rozeti, 8 Sürüş DNA profili ve uygulama içi keşif turu.
- Araç veya genel PDF raporları, masraflar için CSV, desteklenen kayıtlar için JSON ve sürüş rotaları için GPX dışa aktarımı.

## İndirme ve kurulum

**Önerilen yöntem:** [GitHub Releases](https://github.com/xarionawashere/garajim/releases) sayfasından istediğin sürümün dosyalarını indir.

| Paket | Ne için? |
|---|---|
| Telefon APK'sı | Android telefona kurulur. Dosya adı `Garajim-Telefon-*.apk` biçimindedir. |
| Wear OS APK'sı | Uyumlu Wear OS saatine kurulur; telefon APK'sından ayrıdır. |
| `SHA256SUMS.txt` | Sürüm dosyalarının SHA-256 özetlerini içerir. |

1. İhtiyacına uygun sürümdeki APK'yı indir.
2. Android'in kurulum ekranını aç ve sistem isterse bu kaynağa ait uygulama yükleme iznini ver.
3. Saat uygulaması için önce telefonu saatinle Wear OS veya Galaxy Wearable üzerinden eşleştir.
4. Telefon ve saat uygulamalarını mümkün olduğunda aynı sürümden kur.

Wear OS APK'sı, telefon APK'sı gibi doğrudan saate dokunarak kurulmaz. Saate kurulum için uyumlu bir APK aktarma aracı veya ADB gerekebilir. Bu işlem ek teknik adımlar ve izinler isteyebilir.

Henüz bir Release yayımlanmamışsa geliştiriciler, [Android derleme iş akışının](https://github.com/xarionawashere/garajim/actions/workflows/build-apk.yml) başarılı çalıştırmalarındaki süreli **Artifacts** dosyalarını kullanabilir. Actions dosyaları kalıcı sürüm dağıtımı yerine geçmez.

Kurulum belgeleri: [Telefon kurulumu](docs/guides/TELEFONDAN-KURULUM.txt) · [Wear OS kurulumu](docs/guides/SAAT-KURULUM.txt)

## Uygulama içi güncelleme

Telefon uygulaması, desteklenen sürümlerde GitHub Releases üzerinden yeni kararlı sürüm olup olmadığını kontrol edebilir. Güncelleme akışı yeni telefon APK'sını indirir, SHA-256 değerini doğrular ve Android'in sistem yükleyicisini açar. Kurulum için Android'in istediği izinleri vermen gerekir.

- Güncelleme kontrolü ve indirme için internet bağlantısı gerekir.
- İndirme veya bütünlük doğrulaması başarısız olursa kurulum akışı durdurulur.
- Android, uygulamayı güncellerken mevcut imza anahtarının uyumlu olmasını gerektirir.
- **Uygulamayı kaldırmadan önce yedek al.** Kaldırma, cihazda tutulan yerel verileri silebilir.

Wear OS paketi telefon uygulamasının otomatik güncelleme akışına dahil değildir; saat uygulaması ayrıca güncellenmelidir.

## Veri ve gizlilik

Garajım kişisel araç kayıtlarını öncelikle cihazın yerel uygulama depolamasında tutar. Widget'lar, sürüş servisi ve telefon-saat bağlantısı için bazı veriler Android'in yerel depolama alanlarında da bulunabilir.

- **Manuel JSON yedeği:** Desteklenen araç, sürüş, park, ayar ve Studio verilerini dışa aktarabilir. Kapsam, seçilen dışa aktarma türüne göre değişir; fotoğraflar dosya boyutunu artırabilir.
- **Otomatik yerel yedek:** Aynı cihazda araç listesinin son kopyalarını saklar; tam sistem yedeği veya bulut yedeği değildir.
- **PIN kilidi:** Uygulama açılışında ek bir kilit ekranı sağlar; tek başına cihazdaki dosyaları şifrelemez.
- **İsteğe bağlı Google Drive:** Ayarlardan bağlanma ve eşitlemeyi etkinleştirme gerektirir. Etkinleştirildiğinde araç verileri ve sürüş GPS noktaları Drive'a aktarılabilir.
- **Harita ve rota servisleri:** Adres arama, rota hesaplama ve harita katmanları için dış servisler kullanılabilir. İlgili ağ sağlayıcıları IP adresini ve istenen konum/harita bilgilerini görebilir.

### Google Drive yedekleme

Drive bağlantısı varsayılan olarak etkin değildir. Bağlandıktan sonra anlık eşitlemeyi ayrıca açabilir ve yapılandırılmış aralıklarla tarihli yedekler oluşturabilirsin. Eşitleme kapalıyken yerel kayıtlar kaynak olarak kalır ve Drive dosyası güncellenmez.

Kurulum, OAuth yapılandırması ve sınırlar için [Google Drive yedekleme rehberine](docs/GOOGLE_DRIVE_YEDEKLEME.md) bak.

**Önemli:** Telefon değiştirmeden, uygulama verilerini temizlemeden veya uygulamayı kaldırmadan önce manuel yedek oluştur ve yedek dosyasını cihaz dışında güvenli bir yere kopyala.

## Bilinen sınırlar

- Garajım, araç ECU'suna veya OBD-II sistemine bağlanmaz.
- GPS ölçümleri cihaz, sinyal kalitesi ve çevre koşullarına bağlıdır; sürüş puanı ve Sürüş DNA profesyonel sürüş değerlendirmesi değildir.
- Navigasyon için internet gerekir; canlı trafik bilgisi sunulmaz.
- Harita ve rota sağlayıcılarının hizmet sürekliliği garanti edilmez.
- Arka plan sürüş takibi Android izinlerine, GPS durumuna, servis bildirimine ve cihazın pil yönetimine bağlıdır. Üreticiye göre bildirim ve arka plan davranışı değişebilir.
- Sürüş sırasında telefonu veya saati kullanmak yerine işlemleri araç dururken yap.

## Geliştirici kurulumu

### Gereksinimler

- Node.js 20 ve npm
- Java 17
- Yerel Android derlemesi için Android SDK ve Gradle
- Wear OS testi için eşleştirilmiş uyumlu Android telefon ve Wear OS cihazı

### Web paketini derleme ve test etme

Depo kök dizininde:

```bash
npm ci --no-audit --no-fund
npm run build:web
npm test
```

`index.html`, `src/views/` altındaki HTML parçalarını birleştiren bir şablon/kabuk dosyasıdır; tek başına doğrudan açıldığında include yönergelerini çözmez. Önizleme ve paketleme için `npm run build:web` çalıştır. Çevrimdışı WebView paketi `www/index.html` konumunda üretilir.

### Derleme notları

GitHub Actions kilitli bağımlılıkları kurar, web paketini üretir ve otomatik kontrolleri çalıştırır. Başarısız testlerde APK adımlarına geçilmez. Normal iş akışları APK'ları süreli Actions Artifacts olarak sunar. `vMAJOR.MINOR.PATCH` etiketli sürüm iş akışı, kontroller ve imzalı Android derlemesi başarılı olduğunda telefon ve Wear OS APK'larını SHA-256 özetiyle GitHub Release'e yayımlar.

Kaynak testleri gerçek cihaz GPS'ini, Android izinlerini, pil davranışını veya fiziksel ekran kullanımını bütünüyle doğrulamaz. Gerçek cihazda ayrıca test yapılmalıdır.

## Depo yapısı

| Yol | Sorumluluk |
|---|---|
| `index.html` | Sayfa metadata'sı, tema ilk çizimi, CSS bağlantıları ve görünüm/script sırası |
| `src/views/` | Garaj, Studio, sürüş, navigasyon, modallar ve onboarding HTML parçaları |
| `src/css/` | Temel stiller, bileşenler, temalar ve özellik stilleri |
| `src/js/` | Arayüz, veri yönetimi, yedekleme ve isteğe bağlı Drive eşitlemesi |
| `scripts/assemble-html.js` | Kaynak HTML parçalarını doğrulamalarla birleştirme |
| `native-android/` | Capacitor köprüsü, sürüş servisi, medya kontrolü, widget, hatırlatmalar ve Wear OS bağlantısı |
| `native-wear/` | Wear OS arayüzü, sürüş kontrolleri ve mini rota çizimi |
| `build-web.js` | Web şablonunu çevrimdışı pakete dönüştürme |
| `scripts/ci-version.py` | Telefon ve Wear OS sürüm numaralarını eşitleme |
| `.github/workflows/build-apk.yml` | Test, APK derleme, sürüm eşitleme ve etiketli Release dağıtımı |
| `tests/` | Kaynak ve özellik sözleşmelerine yönelik otomatik kontroller |

## Sürüm ve dağıtım akışı

- Sürümlere göre değişiklikler için [CHANGELOG.md](CHANGELOG.md) dosyasını incele.
- Derleme ve test sonuçları [GitHub Actions](https://github.com/xarionawashere/garajim/actions/workflows/build-apk.yml) üzerinden izlenebilir.
- Son kullanıcı sürümleri [GitHub Releases](https://github.com/xarionawashere/garajim/releases) sayfasında bulunur.
- Telefon ve saat paketleri aynı sürüm numarasıyla üretilir; ancak farklı cihazlara kurulur.

## Belgeler

- [Belge dizini](docs/README.md)
- [Telefon kurulumu](docs/guides/TELEFONDAN-KURULUM.txt)
- [Wear OS kurulumu](docs/guides/SAAT-KURULUM.txt)
- [GitHub Actions ile APK üretimi](docs/guides/GITHUB-ACTIONS-TELEFON-WEAROS.txt)
- [Google Drive yedekleme](docs/GOOGLE_DRIVE_YEDEKLEME.md)
- [Değişiklik günlüğü](CHANGELOG.md)

## Lisans durumu

Bu depoda kök dizinde bir `LICENSE` dosyası bulunmadığından, kaynak kodun yeniden dağıtımı veya ticari kullanımı için açık bir lisans varsayılmamalıdır. Lisans koşulları netleştirilene kadar kullanım ve yeniden dağıtım haklarını ayrıca doğrula.

---

<div align="center">
  <sub>Garajım · Araçlarını düzenle, sürüşlerini kaydet, projelerini planla.</sub>
</div>
