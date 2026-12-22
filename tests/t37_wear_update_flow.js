const fs = require('fs');
const path = require('path');
const root = path.dirname(process.argv[2] || path.join(__dirname, '..', 'index.html'));
const wearManager = fs.readFileSync(path.join(root, 'native-wear/src/main/java/com/garajim/wear/WearUpdateManager.java'), 'utf8');
const wearActivity = fs.readFileSync(path.join(root, 'native-wear/src/main/java/com/garajim/wear/WearMainActivity.java'), 'utf8');
const wearManifest = fs.readFileSync(path.join(root, 'native-wear/src/main/AndroidManifest.xml'), 'utf8');
const wearPaths = fs.readFileSync(path.join(root, 'native-wear/src/main/res/xml/garajim_file_paths.xml'), 'utf8');
const phoneManager = fs.readFileSync(path.join(root, 'native-android/src/main/java/com/garajim/app/GarajimUpdateManager.java'), 'utf8');
let failures = 0;
function check(ok, name) { console.log((ok ? 'PASS ' : 'FAIL ') + name); if (!ok) failures++; }

check(/releases\/latest/.test(wearManager) && /startsWith\("Garajim-WearOS-"\)/.test(wearManager)
  && /compareVersions\(tag, installedVersion\(activity\)\)/.test(wearManager),
  'Saat yalnızca daha yeni Release sürümündeki Wear OS APK dosyasını algılar');
check(/WearUpdateManager\.checkIfNeeded\(this\)/.test(wearActivity)
  && /WearUpdateManager\.resumePendingInstall\(this\)/.test(wearActivity),
  'Saat ön plana döndüğünde güncelleme kontrolü ve bekleyen kurulum kurtarması çalışır');
check(/android\.permission\.INTERNET/.test(wearManifest)
  && /android\.permission\.REQUEST_INSTALL_PACKAGES/.test(wearManifest)
  && /androidx\.core\.content\.FileProvider/.test(wearManifest)
  && /@xml\/garajim_file_paths/.test(wearManifest)
  && /<files-path[^>]+path="updates\/"/.test(wearPaths),
  'İndirme ağı ve uygulamaya özel APK paylaşımı manifestte güvenli biçimde tanımlıdır');
check(/expectedHash\(sums, apkName\)/.test(wearManager)
  && /normalizeDigest\(apkDigest\)/.test(wearManager)
  && /expected\.equalsIgnoreCase\(actual\)/.test(wearManager),
  'Saat APK kurulmadan önce checksum veya GitHub asset SHA-256 özetiyle doğrulanır');
check(/normalizeDigest\(apkDigest\)/.test(phoneManager)
  && /expected\.equalsIgnoreCase\(actual\)/.test(phoneManager),
  'Telefon güncelleyicisi de dosya adı eşleşmediğinde doğrulamayı atlamadan asset digest kullanır');
check(/setNegativeButton\("Daha sonra"/.test(wearManager)
  && /setPositiveButton\("Güncelle"/.test(wearManager)
  && /showReleaseFallback/.test(wearManager),
  'Saatte erteleme/güncelleme seçenekleri ve desteklenmeyen kurulum için geri dönüş yolu bulunur');
process.exit(failures ? 1 : 0);
