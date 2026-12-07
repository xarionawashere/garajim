'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.resolve(__dirname, '..');
const updater = fs.readFileSync(path.join(root, 'src/js/update-manager.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const bridge = fs.readFileSync(path.join(root, 'native-android/src/main/java/com/garajim/app/GarajimNativeBridge.java'), 'utf8');
const manager = fs.readFileSync(path.join(root, 'native-android/src/main/java/com/garajim/app/GarajimUpdateManager.java'), 'utf8');
const workflow = fs.readFileSync(path.join(root, '.github/workflows/build-apk.yml'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const checks = [];
function assert(name, ok) {
  checks.push({ name, ok: Boolean(ok) });
  console.log((ok ? 'PASS ' : 'FAIL ') + name);
}
assert('Güncelleme modülü index.html içinde ve son yüklenir', index.includes('<script src="src/js/update-manager.js"></script>') && index.indexOf('src/js/update-manager.js') > index.indexOf('src/js/app-boot.js'));
assert('Sürüm 1.4.8 güncelleme paketiyle hizalı', pkg.version === '1.4.8');
assert('GitHub Releases latest uç noktası kullanılır', updater.includes('/releases/latest'));
assert('Telefon APK dosya adı sürüm etiketinden türetilir', updater.includes('Garajim-Telefon-') && updater.includes("'.apk'"));
assert('Yalnızca SHA-256 özeti sunan APK kabul edilir', updater.includes('parseAssetDigest') && updater.includes('sha256:([a-f0-9]{64})'));
assert('İndirme URL alanı sabit GitHub deposuyla sınırlandırılır', updater.includes("parsed.hostname === 'github.com'") && updater.includes("parsed.pathname === '/' + REPO + '/releases/download/'"));
assert('Sunucu notları HTML olarak enjekte edilmez', updater.includes("updateText('garajim-update-notes'") && !/innerHTML\s*=\s*[^;\n]*release\.(?:body|notes)/.test(updater));
assert('Native köprü yeni güncelleme API yöntemlerini açar', bridge.includes('startUpdateDownload') && bridge.includes('getUpdateDownloadStatus') && bridge.includes('installDownloadedUpdate'));
assert('Android indirme ve SHA-256 doğrulaması mevcut', manager.includes('DownloadManager') && manager.includes('calculateSha256(context, fileUri)') && manager.includes('MessageDigest.getInstance("SHA-256")'));
assert('APK indirme URLsi ve dosya adı sabit depoya bağlanır', manager.includes('expectedPath.equals(source.getPath())') && manager.includes('github.com'));
assert('GitHub Actions manifestine APK yükleme izni eklenir', workflow.includes('android.permission.REQUEST_INSTALL_PACKAGES'));
assert('PR doğrulaması ve APK derleme iş akışı açık', workflow.includes('pull_request:') && workflow.includes('npm test') && workflow.includes(':app:assembleRelease'));
assert('Telefon sürümünün güncellenmesi lock dosyasına da yazılır', JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8')).packages[''].version === pkg.version);
const context = vm.createContext({
  window: { GarajimNative: null, setTimeout() { return 1; } },
  document: { readyState: 'complete' },
  localStorage: { getItem() { return null; }, setItem() {} },
  navigator: { onLine: true },
  URL, console, Date, String, Number, Array, RegExp, JSON, Math
});
try {
  vm.runInContext(updater, context, { filename: 'update-manager.js' });
  assert('Güncelleme modülü web/PWA ortamında güvenle kapanır', true);
} catch (error) {
  assert('Güncelleme modülü web/PWA ortamında güvenle kapanır', false);
}
const failed = checks.filter(item => !item.ok).length;
console.log('Update system: ' + (checks.length - failed) + '/' + checks.length + ' checks passed.');
if (failed) process.exitCode = 1;
