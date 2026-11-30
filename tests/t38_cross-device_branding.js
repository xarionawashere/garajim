// Phone/Wear visual identity and page-swipe regression checks for Garajım 1.4.8.
const fs = require('fs');
const path = require('path');
const root = path.dirname(process.argv[2]);
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const settings = fs.readFileSync(path.join(root, 'src/js/settings.js'), 'utf8');
const wear = fs.readFileSync(path.join(root, 'native-wear/src/main/java/com/garajim/wear/WearMainActivity.java'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const gradle = fs.readFileSync(path.join(root, 'native-wear/build.gradle'), 'utf8');
let failures = 0;
function check(ok, name) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name);
  if (!ok) failures++;
}

check(/id="appBrandMark"/.test(html) && /\.app-brand-mark svg/.test(html),
  'Telefon alt gezinme çubuğunda seçilen logonun görünür alanı ve stili var');
check(/appMark\.innerHTML\s*=\s*brandLogoSvg\(id\)/.test(settings)
  && /appMark\.setAttribute\('aria-label'/.test(settings),
  'Logo seçimi telefon arayüzünü güncelliyor ve erişilebilir isim sağlıyor');
check(/N\.pushWearBranding\(packPref\(\), themePref\(\), id\)/.test(settings),
  'Telefon seçilen logoyu Wear OS tarafına senkronizasyon için gönderiyor');
check(/wearBrandLogoViews/.test(wear) && /updateWearPageBranding\(selectedWearLogoId\)/.test(wear)
  && /getIdentifier\(resourceName, "drawable", getPackageName\(\)\)/.test(wear),
  'Wear OS sayfa başlıkları telefondan gelen logoyu yerel drawable üzerinden gösteriyor');
check(/swipeStartedAtEdge/.test(wear) && /ACTION_CANCEL/.test(wear) && /screenWidth - edge/.test(wear),
  'Yatay sayfa hareketi ekran kenarındaki sistem geri hareketini koruyor');
check(/setDuration\(160L\)/.test(wear) && /setTranslationX\(0f\)/.test(wear),
  'Wear OS sayfa değişimlerinde ölçülü giriş animasyonu bulunuyor');
check(/wearScroll\.scrollTo\(0, 0\)/.test(wear),
  'Sayfa değişince dikey kaydırma konumu sıfırlanıp yeni ekranın başlığı görünür kalıyor');
check(pkg.version === '1.4.8' && /versionCode\s+1004008/.test(gradle)
  && /versionName\s+"1\.4\.8"/.test(gradle),
  'Telefon/kaynak ve Wear OS sürümleri 1.4.8 ile eşleşiyor');

process.exit(failures ? 1 : 0);
