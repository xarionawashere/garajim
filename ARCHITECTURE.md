# Garajım — Ön yüz mimarisi

## Kaynak ve derleme akışı

- `index.html` bir HTML kabuğu ve açık `@include` direktifleri içerir. Görünüm parçaları build/test aşamasında `scripts/assemble-html.js` ile birleştirilir.
- `src/views/` yalnızca HTML görünüm parçalarını tutar. Parçalar tam HTML elemanları içermeli; birbirinin içine açık bırakılmış etiketlerle bölünmemelidir. Parça sırası `index.html` içindeki include listesinde belirlenir.
- `src/css/` tematik CSS bölümlerini tutar: temel kurallar, bileşenler, temalar, premium katman, rozetler, garaj, keşif ve Studio. Stil bağlantılarının sırası `index.html` içinde önemlidir.
- `src/js/` uygulama davranışını içerir. Mevcut arayüz çok sayıda inline `onclick` ve global fonksiyon kullandığı için JavaScript dosyaları şimdilik **classic script** olarak, `index.html` içindeki kasıtlı sırayla yüklenir. Bu değişiklik ES module dönüşümü yapmaz.
- `native-android/` ve `native-wear/` Android/Wear OS tarafının kaynaklarıdır. WebView köprüsü ve sürüş oturumu davranışı bu mimari ayrıştırmadan bağımsız olarak korunur.

## Geliştirme komutları

1. `npm ci` — kilit dosyasına bağlı bağımlılık kurulumu.
2. `npm run build:web` — HTML parçalarını birleştirir, JavaScript/CSS varlıklarını `www/` içine kopyalar, üçüncü taraf web kütüphanelerini yerel varlıklara dönüştürür ve çevrimdışı WebView paketini üretir.
3. `npm test` — üretilen uygulamaya yönelik mevcut regresyon testlerini ve HTML/CSS modülerleştirme testini çalıştırır.

`www/` üretilen çıktıdır; repoda kaynak olarak düzenlenmemelidir. Kaynak `index.html` içindeki include direktifleri, doğrudan tarayıcıya verilmek yerine `npm run build:web` aracılığıyla çözülür.

## Değişiklik güvenliği

- Her HTML parçasının kendi açılıp kapanan elemanları bulunmalı; DOM hiyerarşisi parça sınırları arasında bırakılmamalıdır.
- Tailwind sınıfları `tailwind.config.js` tarafından hem `index.html`, `src/views/**/*.html` hem de `src/js/**/*.js` içinde taranır.
- Arayüzün büyük bir kısmı global JS fonksiyonlarına dayandığı için script sırası değiştirilmeden önce ayrı bir regresyon çalışması gerekir.
- Tema ilk çizim betiği HTML kabuğunda kalır; böylece kayıtlı tema, CSS yüklenmeden önce uygulanabilir.
