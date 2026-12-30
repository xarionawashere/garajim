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
const map = read('src/views/ride-map.html');
const settings = read('src/views/ride-modals.html');
const garage = read('src/js/garage.js');
const vehicleForm = read('src/views/dialogs.html');
const session = read('src/js/ride-session.js');
const index = read('index.html');
const mod = read('src/js/ride-fuel-stations.js');
const changelog = read('CHANGELOG.md');
check(index.indexOf('src/js/navigation.js') < index.indexOf('src/js/ride-fuel-stations.js') && index.indexOf('src/js/ride-fuel-stations.js') < index.indexOf('src/js/journey-tools.js'), 'Yakıt istasyonu modülü navigasyondan sonra yüklenir');
check(vehicleForm.includes('id="fuelType"') && vehicleForm.includes('value="Motorin"') && vehicleForm.includes('value="LPG"') && vehicleForm.includes('value="Elektrik"'), 'Araç formunda ayrı yakıt türü seçenekleri bulunur');
check(garage.includes("fuelType: document.getElementById('fuelType').value") && garage.includes("'fuel','fuelType','tankLiters','type'"), 'Yakıt türü araç kaydına yazılır ve düzenleme formuna geri yüklenir');
check(map.includes('rideFuelStationsBtn') && map.includes('rideFuelStationsSummary') && settings.includes('rideFuelStationsSettingsToggle'), 'Harita ve Açık Dünya ayarları aç/kapat kontrollerini içerir');
check(map.includes('absolute right-3') && map.includes('rideFuelStationsSummaryText'), 'Yakındaki istasyon bildirimi haritanın sağ üstünde görünür');
check(mod.includes('Yakındaki benzinlikler aranıyor') && mod.includes('tekrar denenecek') && mod.includes('internet bağlantısı gerekli'), 'İstasyon arama, bağlantı hatası ve yeniden deneme durumu kullanıcıya gösterilir');
check(session.includes('rideFuelStationsInit()') && session.includes('rideFuelStationsOnGps(cur)') && session.includes('rideFuelStationsVehicleChanged()'), 'GPS güncellemesi ve araç değişimi istasyon önerisini yeniler');
check(mod.includes('fuel:octane_95') && mod.includes('fuel:diesel') && mod.includes('fuel:lpg') && mod.includes('charging_station') && mod.includes('fuel:hydrogen'), 'Benzin, motorin, LPG, şarj ve hidrojen etiketleri eşleştirilir');
check(mod.includes('rideSaveSettings({ fuelStations: enabled })') && mod.includes('controller.abort()') && mod.includes('layer.clearLayers()'), 'Kapatıldığında tercih saklanır, istek iptal edilir ve istasyon katmanı temizlenir');
check(mod.includes('RFS_CACHE_TTL') && mod.includes('RFS_MIN_REQUEST_GAP') && mod.includes('rideFuelStationsCacheWrite'), 'İstasyon verisi önbelleğe alınır ve istek sıklığı sınırlandırılır');
check(mod.includes('lastFetchAt = now') && mod.includes('5 km içinde harita verisinde istasyon bulunamadı'), 'Önbellek tekrar tekrar çizime neden olmaz ve boş sonuç açıklanır');
check(mod.includes('movedSinceRender >= 250') && mod.includes('lastRenderedAt >= 15000'), 'GPS sık güncellenirken harita işaretçileri her saniye baştan çizilmez');
check(mod.includes('nvRouteTo({ name: station.name') && mod.includes('textContent = station.name') && !mod.includes('openExternal('), 'İstasyon seçimi yalnızca dahili navigasyonu kullanır; isimler HTML olarak çalıştırılmaz');
check(mod.includes('Harita verisinde yakıt etiketi yok') && settings.includes('canlı fiyat karşılaştırması sunulmaz'), 'Eksik uyumluluk/fiyat verisi kesin bilgi gibi sunulmaz');
try { new vm.Script(mod, { filename: 'src/js/ride-fuel-stations.js' }); check(true, 'Yeni istasyon modülü JavaScript sözdizimi geçerlidir'); }
catch (error) { check(false, 'Yeni istasyon modülü JavaScript sözdizimi geçerlidir: ' + error.message); }
check(changelog.includes('Açık Dünya yakıt istasyonları') && changelog.includes('Android Auto'), 'Birleşik değişiklik günlüğü Android Auto ve yakıt istasyonu özelliklerini kapsar');
process.exit(fails ? 1 : 0);
