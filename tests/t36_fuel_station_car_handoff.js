const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.dirname(process.argv[2]);
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
let fails = 0;
function check(ok, name) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name);
  if (!ok) fails++;
}
const index = read('index.html');
const stations = read('src/js/ride-fuel-stations.js');
const navigation = read('src/js/navigation.js');
const bridge = read('native-android/src/main/java/com/garajim/app/GarajimNativeBridge.java');
const carApp = read('native-android/src/main/java/com/garajim/app/GarajimCarAppService.java');
check(index.indexOf('src/js/navigation.js') >= 0 &&
  index.indexOf('src/js/navigation.js') < index.indexOf('src/js/ride-fuel-stations.js'),
  'Telefon navigasyonu, yakıt istasyonu modülünden önce yüklenir');
check(stations.includes('nvRouteTo({ name: station.name, lat: station.lat, lng: station.lng })') &&
  !stations.includes('openExternal('),
  'İstasyondan hedef verme dahili navigasyon kullanır; harici harita açılmaz');
check(navigation.includes('async function nvRouteTo(dest)') &&
  navigation.includes("nv.dest = {name:String(dest.name||'Hedef').slice(0,120),lat:Number(dest.lat),lng:Number(dest.lng)}"),
  'İstasyon adı ve koordinatları telefonun navigasyon hedefine aktarılır');
check(navigation.includes('nvPersistSession(true)') &&
  navigation.includes('nvPushCarNavigation(true, r, now)') &&
  navigation.includes('N.syncCarNavigation(JSON.stringify({'),
  'Telefon navigasyonu başlatılınca aktif rota native Android Auto köprüsüne gönderilir');
check(bridge.includes('void syncCarNavigation(String json)') &&
  bridge.includes('routeSafe.put(cleanPoint)') &&
  bridge.includes('Math.abs(lat) > 90 || Math.abs(lng) > 180'),
  'Native köprü rota snapshot boyutunu ve koordinatları sınırlar');
check(carApp.includes('isActiveAndFresh(state)') &&
  carApp.includes('state.optJSONArray("routePoints")') &&
  carApp.includes('MAX_STATE_AGE_MS'),
  'Android Auto eski veya geçersiz rota verisini aktif yönlendirme olarak göstermez');
check(carApp.includes('routeState.optString("destination", "").trim()') &&
  carApp.includes('canvas.drawText(label, left + 12f, top + 23f, labelPaint)'),
  'Seçilen hedef adı Android Auto harita yüzeyinde görünür');
try {
  new vm.Script(stations, { filename: 'src/js/ride-fuel-stations.js' });
  check(true, 'Yakıt istasyonu modülü JavaScript sözdizimi geçerlidir');
} catch (error) {
  check(false, 'Yakıt istasyonu modülü JavaScript sözdizimi geçerlidir: ' + error.message);
}
process.exit(fails ? 1 : 0);
