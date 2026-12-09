const fs = require('fs');
const path = require('path');
const { assembleHtml } = require('../scripts/assemble-html');
const { readAppCss } = require('./helpers/read-app-source');

const root = path.dirname(process.argv[2] || path.join(__dirname, '..', 'index.html'));
let failures = 0;
function check(ok, name) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name);
  if (!ok) failures++;
}

const shell = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const html = assembleHtml(root);
const views = [
  'src/views/garage.html', 'src/views/social.html', 'src/views/studio.html',
  'src/views/ride-map.html', 'src/views/ride-modals.html',
  'src/views/bottom-navigation.html', 'src/views/dialogs.html', 'src/views/onboarding.html'
];
const styles = ['base.css', 'components.css', 'themes.css', 'premium.css', 'achievements.css', 'garage.css', 'discovery.css', 'studio.css'];

check(views.every(file => shell.includes('<!-- @include ' + file + ' -->')), 'index.html tüm görünüm parçalarını açıkça sıralıyor');
check(!/<!--[\t ]*@include\b/.test(html), 'kaynak birleştirme sonrasında çözümlenmemiş include kalmıyor');
check(views.every(file => html.includes(fs.readFileSync(path.join(root, file), 'utf8').trim())), 'her görünüm parçası derlenmiş HTML içinde tam olarak bulunuyor');
check(['listView','socialView','assistantView','rideView','bottomNav','settingsModal','discoveryOverlay','lockScreen'].every(id => html.includes('id="' + id + '"')), 'ana ekranlar, navigasyon, ayarlar ve kilit ekranı korunuyor');
check(!/<style\b/i.test(html), 'tekil satır içi CSS bloğu index kaynağında tutulmuyor');
check(styles.every(name => fs.existsSync(path.join(root, 'src', 'css', name))), 'sekiz tematik CSS dosyası diskte bulunuyor');
const css = readAppCss(root);
check(['.seg {','.theme-pack','#bottomNav','.discovery-dialog','.studio-hero'].every(token => css.includes(token)), 'bileşen, gezinme, keşfet ve Studio stilleri ayrıştırılan CSS içinde');
const config = fs.readFileSync(path.join(root, 'tailwind.config.js'), 'utf8');
check(config.includes("'./src/views/**/*.html'"), 'Tailwind taraması HTML parçalarındaki utility sınıflarını kapsıyor');
const scriptOrder = ['core.js','garage.js','backup.js','settings.js','achievements.js','ride-dna.js','ride-session.js','navigation.js','journey-tools.js','assistant.js','studio.js','app-boot.js','developer-console.js'].map(name => html.indexOf('src/js/' + name));
check(scriptOrder.every((at,i) => at >= 0 && (i===0 || at > scriptOrder[i-1])), 'legacy JavaScript yükleme sırası değiştirilmedi');
const output = path.join(root, 'www', 'index.html');
check(fs.existsSync(output), 'build-web.js tarafından www/index.html üretildi');
if (fs.existsSync(output)) {
  const built = fs.readFileSync(output, 'utf8');
  check(!/<!--[\t ]*@include\b/.test(built) && views.every(file => built.includes(fs.readFileSync(path.join(root, file), 'utf8').trim())), 'www/index.html bütün görünüm parçalarını içeriyor ve include talimatı taşımıyor');
  check(styles.every(name => fs.existsSync(path.join(root, 'www', 'src', 'css', name))), 'derleme, sekiz CSS dosyasını WebView paketine kopyalıyor');
  check(built.includes('href="vendor/fonts/inter.css"') && !built.includes('fonts.googleapis.com'), 'font kaynağı derlenmiş pakette yerelleştiriliyor');
}
process.exit(failures ? 1 : 0);
