const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.dirname(process.argv[2]);
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
let fails = 0;
function check(ok, label) {
  console.log((ok ? 'PASS ' : 'FAIL ') + label);
  if (!ok) fails++;
}
const view = read('src/views/ride-map.html');
const code = read('src/js/ride-fuel-stations.js');
const session = read('src/js/ride-session.js');
const workflow = read('.github/workflows/build-apk.yml');
check(view.includes('id="rideFuelStationsPanel"') && view.includes('id="rideFuelStationsList"'),
  'Panel ve istasyon listesi HTML içine eklenir');
check(view.includes('onclick="rideFuelStationsDismissPanel()"') &&
  view.includes('onclick="rideFuelStationsTogglePanel()"'),
  'Panel X ile kapanır, özet düğmesiyle yeniden açılabilir');
check(session.includes('rideFuelStationsOnGps(cur)'),
  'Mevcut GPS güncelleme hattı korunur; ikinci watcher eklenmez');
check(code.includes('estimate.status !== \'estimated\'') &&
  code.includes('percent <= 35') && code.includes('percent <= 15'),
  'Düşük yakıt sadece geçerli tahminden açılır; kritik seviye belirtilir');
check(code.includes('function rideFuelStationsDismissPanel()') &&
  code.includes('dismissedForRide = !!(ride && ride.startedAt)'),
  'Paneli kapatma tercihi yalnızca o sürüş için saklanır');
check(code.includes('filter(x => x.fuelStatus !== \'no\').slice(0, 5)'),
  'Liste en çok beş uyumlu veya uyumu bilinmeyen istasyonu gösterir');
check(code.includes("tags['addr:neighbourhood']") && code.includes("tags['addr:district']") &&
  code.includes('function rideFuelStationsAddressLabel'),
  'Mahalle ve ilçe bilgisi mevcut OSM etiketlerinden normalize edilir');
check(code.includes('RFS_OVERPASS_FALLBACK_URL') && code.includes('rideFuelStationsScheduleRetry(point)'),
  'Yedek Overpass servisi ve sınırlı retry bulunur');
check(code.includes('RFS_ENDPOINT_TIMEOUT_MS') && code.includes('endpointController.signal') &&
  code.includes('controller.signal.removeEventListener'),
  'Birincil uç nokta kendi zaman aşımında kaldığında yedek servise geçilebilir');
check(code.includes('rideFuelStationsRetryNow') && code.includes('retry_scheduled') &&
  code.includes('rideFuelStationsAppendRetryButton(listNode)'),
  'Yeniden dene düğmesi istek aralığına saygı duyar ve eski kayıtlar varken de görünür');
check(code.includes('Harita verisinde yakıt etiketi yok') &&
  code.includes('Şarj var · araç soketi doğrulanmadı'),
  'Eksik OSM yakıt verisi ile doğrulanmamış elektrik soketi açıkça belirtilir');
check(code.includes('rideFuelStationsNormalizeFuelTags') &&
  code.includes('rideFuelStationsHasKnownTag'),
  'OSM etiketleri kaynakta bulunmayan anahtarları undefined olarak oluşturmaz');
check(/^  workflow_dispatch:/m.test(workflow) &&
  /^  pull_request:/m.test(workflow) &&
  !/^  push:/m.test(workflow) &&
  !/^  tags:/m.test(workflow) &&
  workflow.includes('paths:') &&
  workflow.includes("github.head_ref == 'feature/open-world-low-fuel-station-panel'"),
  'APK derlemesi yalnızca ilgili dosya değişikliği olan PR #21 üzerinde otomatik çalışır; genel push/tag CI kapalıdır');
check(code.includes('nvRouteTo({ name: station.name, lat: station.lat, lng: station.lng })') &&
  !code.includes('openExternal('),
  'İstasyon seçimi harici uygulama açmadan dahili navigasyona gider');
try {
  new vm.Script(code, { filename: 'src/js/ride-fuel-stations.js' });
  check(true, 'Yakıt istasyonu modülü JavaScript sözdizimi geçerlidir');
} catch (error) {
  check(false, 'Yakıt istasyonu modülü sözdizimi: ' + error.message);
}
const memory = new Map();
const storage = {
  getItem(key) { return memory.has(key) ? memory.get(key) : null; },
  setItem(key, value) { memory.set(key, String(value)); },
  removeItem(key) { memory.delete(key); }
};
const elements = {
  getElementById() { return null; }
};
const scheduledTimers = [];
const context = {
  __scheduledTimers: scheduledTimers,
  __nextTimerId: 1,
  setTimeout(callback, delay) {
    const id = context.__nextTimerId++;
    context.__scheduledTimers.push({ id, callback, delay });
    return id;
  },
  clearTimeout(id) {
    context.__scheduledTimers = context.__scheduledTimers.filter(timer => timer.id !== id);
  },
  ride: {
    startedAt: 'ride-1', running: true, paused: false, vehicleId: 'car-1',
    last: { lat: 1, lng: 1 }, map: null
  },
  vehicles: [{ id: 'car-1', fuelType: 'Benzin' }],
  currentId: 'car-1',
  rideSettings: () => ({ fuelStations: true }),
  fuelEstimate: () => ({ status: 'estimated', percent: 30 }),
  localStorage: storage,
  document: elements,
  navigator: { onLine: true },
  toast() {},
  nvRouteTo(destination) { context.routed = destination; },
  routed: null
};
vm.createContext(context);
vm.runInContext(code, context, { filename: 'src/js/ride-fuel-stations.js' });
vm.runInContext('rideFuelStationsEvaluateFuel()', context);
check(vm.runInContext('rideFuelStationsState.panelOpen && rideFuelStationsState.autoOpenedForRide', context),
  'Yakıt yüzde 35 veya altına düşünce panel sürüşte bir kez otomatik açılır');
const unknownFuel = vm.runInContext('rideFuelStationsCompatibility({ amenity: "fuel", tags: {} })', context);
check(unknownFuel.status === 'unknown' && unknownFuel.label.includes('Harita verisinde yakıt etiketi yok'),
  'OSM yakıt etiketi eksikse istasyon yanlışlıkla uyumlu sayılmaz');
const normalizedEmpty = vm.runInContext('rideFuelStationsNormalizeElement({ type: "node", id: 9, lat: 1, lon: 1, tags: { amenity: "fuel", name: "Etiketsiz istasyon" } })', context);
check(normalizedEmpty && !Object.prototype.hasOwnProperty.call(normalizedEmpty.tags, 'fuel:petrol') &&
  !Object.prototype.hasOwnProperty.call(normalizedEmpty.tags, 'fuel:diesel'),
  'Normalleştirme OSM yanıtında bulunmayan fuel:* anahtarlarını oluşturmaz');
const knownNo = vm.runInContext('rideFuelStationsCompatibility(rideFuelStationsNormalizeElement({ type: "node", id: 10, lat: 1, lon: 1, tags: { amenity: "fuel", "fuel:petrol": "no" } }))', context);
check(knownNo.status === 'no', 'Açıkça yakıt yok etiketi uyumsuz olarak değerlendirilir');
const knownYes = vm.runInContext('rideFuelStationsCompatibility(rideFuelStationsNormalizeElement({ type: "node", id: 11, lat: 1, lon: 1, tags: { amenity: "fuel", "fuel:octane_95": "yes" } }))', context);
check(knownYes.status === 'yes', 'Açıkça yakıt mevcut etiketi uyumlu olarak değerlendirilir');
const petrolCharger = vm.runInContext('rideFuelStationsCompatibility({ amenity: "charging_station", tags: { amenity: "charging_station" } })', context);
check(petrolCharger.status === 'no', 'Şarj-only kaydı benzinli araç önerilerinden çıkarılır');
context.vehicles[0].fuelType = 'Elektrik';
context.vehicles[0].fuelType = 'Elektrik';
const unknownSocket = vm.runInContext('rideFuelStationsCompatibility({ amenity: "charging_station", tags: { "socket:type2": "yes" } })', context);
check(unknownSocket.status === 'unknown' && unknownSocket.label.includes('soketi doğrulanmadı'),
  'Araç soketi kayıtlı değilse şarj istasyonu uyumlu işaretlenmez');
const unknownFuelSite = vm.runInContext('rideFuelStationsCompatibility({ amenity: "fuel", tags: { amenity: "fuel", "fuel:electricity": "yes", "socket:type2": "yes" } })', context);
check(unknownFuelSite.status === 'unknown' && unknownFuelSite.label.includes('araç soketi doğrulanmadı'),
  'Yakıt istasyonundaki şarj etiketi araç soketi olmadan uyumlu sayılmaz');
context.vehicles[0].fuelType = 'Benzin';
vm.runInContext('rideFuelStationsDismissPanel()', context);
context.fuelEstimate = () => ({ status: 'estimated', percent: 10 });
vm.runInContext('rideFuelStationsEvaluateFuel()', context);
check(vm.runInContext('!rideFuelStationsState.panelOpen && rideFuelStationsState.dismissedForRide', context),
  'X sonrası daha kritik yakıtta da panel otomatik yeniden açılmaz');
context.ride.startedAt = 'ride-2';
vm.runInContext('rideFuelStationsEnsurePanelState()', context);
context.fuelEstimate = () => ({ status: 'unknown', reason: 'insufficient data' });
vm.runInContext('rideFuelStationsEvaluateFuel()', context);
check(vm.runInContext('!rideFuelStationsState.panelOpen && rideFuelStationsState.lastFuelBand === "unknown"', context),
  'Bilinmeyen yakıt tahmini otomatik alarm üretmez');
context.ride.startedAt = 'ride-3';
vm.runInContext('rideFuelStationsEnsurePanelState()', context);
vm.runInContext('rideFuelStationsState.panelOpen = true; rideFuelStationsNavigate({ name: "Shell Soma", lat: 1, lng: 1 })', context);
check(context.routed && context.routed.name === 'Shell Soma' &&
  vm.runInContext('rideFuelStationsState.panelOpen === false', context),
  'İstasyon seçimi dahili navigasyon hedefine aktarılır ve panel kapanır');
context.routed = null;
vm.runInContext('rideFuelStationsNavigate({ name: "Bozuk hedef", lat: 100, lng: 1 })', context);
check(context.routed === null, 'Geçersiz koordinatlar rota hedefine aktarılmaz');
context.ride.startedAt = 'ride-null-percent';
vm.runInContext('rideFuelStationsEnsurePanelState(); rideFuelStationsState.panelOpen = false; rideFuelStationsState.autoOpenedForRide = false; rideFuelStationsState.dismissedForRide = false;', context);
context.fuelEstimate = () => ({ status: 'estimated', percent: null });
vm.runInContext('rideFuelStationsEvaluateFuel()', context);
check(vm.runInContext('rideFuelStationsState.fuelPercent === null && rideFuelStationsState.lastFuelBand === "unknown" && !rideFuelStationsState.panelOpen', context),
  'Null yakıt yüzdesi sıfır kabul edilmez ve otomatik panel açmaz');
context.ride.startedAt = 'ride-saved-null';
context.localStorage.setItem('garaj_fuel_station_panel_state_v1', JSON.stringify({
  rideKey: 'ride-saved-null', panelOpen: false, dismissedForRide: false,
  autoOpenedForRide: false, lastFuelBand: 'unknown', fuelPercent: null
}));
vm.runInContext('rideFuelStationsState.activeRideKey = "old-ride"; rideFuelStationsEnsurePanelState()', context);
check(vm.runInContext('rideFuelStationsState.fuelPercent === null', context),
  'Yerel depodan null yakıt yüzdesi geri yüklenirken 0 değerine dönüşmez');
context.fuelEstimate = () => ({ status: 'estimated', percent: 50 });
vm.runInContext('rideFuelStationsState.lastRequestAt = Date.now(); rideFuelStationsState.cooldownUntil = Date.now() + 5000; rideFuelStationsState.retryAttempt = 2; rideFuelStationsRetryNow()', context);
check(vm.runInContext('rideFuelStationsState.lastError && rideFuelStationsState.lastError.code === "retry_scheduled" && !!rideFuelStationsState.retryTimer', context) &&
  context.__scheduledTimers.some(timer => timer.delay > 0),
  'Manuel tekrar deneme servis istek aralığını koruyarak sıraya alınır');
process.exit(fails ? 1 : 0);
