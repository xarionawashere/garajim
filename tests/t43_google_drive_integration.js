const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readIndexWithAppSource } = require('./helpers/read-app-source');

const root = path.dirname(process.argv[2] || path.join(__dirname, '..', 'index.html'));
let failures = 0;
function check(condition, message) {
  console.log((condition ? 'PASS ' : 'FAIL ') + message);
  if (!condition) failures++;
}
function read(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

const html = read('index.html');
const assembledHtml = readIndexWithAppSource(root);
const driveJs = read('src/js/drive-backup.js');
const backupJs = read('src/js/backup.js');
const coreJs = read('src/js/core.js');
const store = read('native-android/src/main/java/com/garajim/app/GarajimDriveBackupStore.java');
const worker = read('native-android/src/main/java/com/garajim/app/GarajimDriveAutoBackupWorker.java');
const activity = read('native-android/src/main/java/com/garajim/app/MainActivity.java');
const bridge = read('native-android/src/main/java/com/garajim/app/GarajimNativeBridge.java');
const workflow = read('.github/workflows/build-apk.yml');

check(html.includes('<script src="src/js/drive-backup.js"></script>'), 'Drive modülü kaynak HTML sırasına bağlandı');
try {
  new vm.Script(driveJs, { filename: 'src/js/drive-backup.js' });
  check(true, 'Drive JavaScript sözdizimi geçerli');
} catch (error) {
  check(false, 'Drive JavaScript sözdizimi geçerli: ' + (error.message || error));
}
check(assembledHtml.includes('id="driveBackupCard"') && assembledHtml.includes('id="driveBackupsList"'), 'Google Drive yönetim paneli ve geri yükleme listesi arayüzde mevcut');
check(['value="1">Her gün', 'value="3">3 günde bir', 'value="7">Haftalık', 'value="14">2 haftada bir', 'value="30">Aylık'].every(token => assembledHtml.includes(token)), 'otomatik yedek aralıkları gün/hafta seçeneklerini içeriyor');
check(driveJs.includes('function queueSync') && driveJs.includes('function flushSync') && driveJs.includes('function driveUploadLocal'), 'yerel değişiklik kuyruğu ve açık kaynak seçimi akışları mevcut');
check(driveJs.includes('Garajim-Senkron.json') && driveJs.includes('driveRestoreFile'), 'tek kanonik dosya ve Drive yedeği geri yükleme işlemi mevcut');
check(driveJs.includes("localStorage.getItem(SYNC_KEY) === '1'") && driveJs.includes('_nativeResult: nativeResult'), 'eşitleme için açık kullanıcı tercihi ve native yanıt kanalı mevcut');
check(!/localStorage\.setItem\([^,]*(?:access_token|refresh_token|oauth_token|google_token)/i.test(driveJs), 'OAuth belirteçleri localStorage içine yazılmıyor');
check(backupJs.includes('GarajimDrive.beginImport') && backupJs.includes('GarajimDrive.finishImport'), 'içe aktarma sırasında ara yazmalar bastırılıp tamamlanınca eşitleme devam ediyor');
check(coreJs.includes('AUTO_INTERVAL_KEY') && coreJs.includes('getAutoBackupIntervalDays') && coreJs.includes('list = list.slice(0, 7)'), 'cihaz içi otomatik kopyaların aralığı ve 7 kopya sınırı tanımlı');
check(store.includes('https://www.googleapis.com/auth/drive.file') && store.includes('Garajim-Senkron.json'), 'native Drive istemcisi dar drive.file kapsamını ve kanonik dosyayı kullanıyor');
check(store.includes('If-Match') && store.includes('"CONFLICT"') && store.includes('KEY_EXPECTED_VERSION'), 'uzak dosya sürümü denetleniyor ve çakışma halinde otomatik üzerine yazma duruyor');
check(store.includes('writeSnapshot') && store.includes('garajim-drive-latest.json') && store.includes('validateBackup'), 'ağ hatasından önce yerel snapshot kuyruğu güvenli şekilde saklanıyor ve JSON doğrulanıyor');
check(store.includes('preserveOnly'), 'mevcut Drive dosyasının koruma kopyası yerel kuyruk durumunu değiştirmez');
check(store.includes('KEY_STAGE_INVALID') && store.includes('invalidateStage') && driveJs.includes("request('invalidateStage', {})"), 'güncel yerel paket hazırlanamazsa zamanlanmış görev eski kuyruğu göndermez');
check(driveJs.includes("request('sync', { useStagedSnapshot: true") && driveJs.includes("request('snapshot', { kind: 'manual', useStagedSnapshot: true"), 'senkron ve tarihli yedekler doğrulanmış yerel kuyruk paketini kullanır');
check(store.includes('utf8Length(json) > 20L * 1024L * 1024L') && store.indexOf('utf8Length(json)') < store.indexOf('JSONObject root = new JSONObject(json)'), 'büyük yedekler JSON ayrıştırılmadan önce boyut sınırıyla reddedilir');
check(store.includes('utf8Length(json) > 20L * 1024L * 1024L') && store.indexOf('utf8Length(json)') < store.indexOf('JSONObject root = new JSONObject(json)'), 'büyük yedekler JSON ayrıştırılmadan önce güvenli boyut sınırıyla reddediliyor');
check(driveJs.includes('resumeSyncOnFailure') && driveJs.includes('function finishImport(success, rollbackFailed)') && backupJs.includes('finishImport(false, true)'), 'iptal edilen geri yükleme önceki sync tercihini geri yükler; rollback hatasında sync kapatılır');
check(store.includes('trimSnapshots') && store.includes('manual ? 10 : 20'), 'Drive tarihli kopyaları için saklama sınırları var');
check(store.includes('NetworkType.CONNECTED') && worker.includes('Tasks.await') && worker.includes('Result.retry()'), 'arka plan yedeklemesi bağlantı koşulu ve yeniden deneme davranışı kullanıyor');
check(activity.includes('onActivityResult') && activity.includes('authorizeDriveAndRun') && activity.includes('handleDriveCommand') && bridge.includes('driveBackupCommand'), 'Android Google yetkilendirmesi ve WebView geri çağrısı bağlı');
check(bridge.includes('public void driveBackupCommand(String requestId, String command, String payloadJson)') && bridge.includes('handleDriveCommand(requestId, command, payloadJson)'), 'WebView native Drive komutunu çağırabiliyor');
check(workflow.includes("com.google.android.gms:play-services-auth:21.2.0") && workflow.includes('androidx.work:work-runtime:2.9.1'), 'Android derlemesi Google yetkilendirme ve WorkManager bağımlılıklarını ekliyor');

const builtHtml = path.join(root, 'www', 'index.html');
const builtJs = path.join(root, 'www', 'src', 'js', 'drive-backup.js');
check(fs.existsSync(builtHtml) && fs.existsSync(builtJs), 'web derlemesi Drive arayüzünü ve modülünü çevrimdışı pakete kopyalıyor');

process.exit(failures ? 1 : 0);
