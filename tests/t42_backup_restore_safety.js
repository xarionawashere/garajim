// Backup restore safety: existing rides must survive imports and each backup must be deduplicated.
const { JSDOM } = require('jsdom');
const http = require('http');
const fs = require('fs');
const path = require('path');

const webRoot = path.join(__dirname, '..', 'www');
const ok = (condition, name) => {
  console.log((condition ? 'PASS ' : 'FAIL ') + name);
  if (!condition) process.exitCode = 1;
};
const server = http.createServer((req, res) => {
  let requestPath;
  try { requestPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch { res.statusCode = 400; res.end(); return; }
  if (requestPath === '/') requestPath = '/index.html';
  const file = path.resolve(webRoot, '.' + requestPath);
  if (file !== path.join(webRoot, 'index.html') && !file.startsWith(webRoot + path.sep)) {
    res.statusCode = 403; res.end(); return;
  }
  fs.readFile(file, (error, data) => {
    if (error) { res.statusCode = 404; res.end(); return; }
    res.statusCode = 200;
    res.end(data);
  });
});
server.listen(0, '127.0.0.1');

async function makeWindow(seed, captures = {}) {
  if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
  const dom = await JSDOM.fromURL('http://127.0.0.1:' + server.address().port + '/', {
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
    beforeParse(window) {
      window.TextEncoder = require('util').TextEncoder;
      window.TextDecoder = require('util').TextDecoder;
      window.matchMedia = () => ({ matches: false, addListener() {}, addEventListener() {} });
      window.confirm = message => { (captures.confirmations ||= []).push(message); return true; };
      window.alert = message => { (captures.alerts ||= []).push(String(message)); };
      window.scrollTo = () => {};
      window.URL.createObjectURL = () => 'blob:test';
      window.URL.revokeObjectURL = () => {};
      window.HTMLCanvasElement.prototype.getContext = () => null;
      window.SVGSVGElement.prototype.createSVGRect = function () { return {}; };
      window.navigator.geolocation = { getCurrentPosition() {}, watchPosition: () => 1, clearWatch() {} };
      window.Capacitor = {
        isNativePlatform: () => true,
        Plugins: {
          Filesystem: { writeFile: async options => ({ uri: 'file://' + options.path }) },
          Share: { share: async () => ({}) }
        }
      };
      for (const [key, value] of Object.entries(seed)) window.localStorage.setItem(key, JSON.stringify(value));
    }
  });
  await new Promise(resolve => dom.window.addEventListener('load', resolve, { once: true }));
  await new Promise(resolve => setTimeout(resolve, 500));
  return dom.window;
}

async function importBundle(window, bundle) {
  const file = new window.File([JSON.stringify(bundle)], 'garajim-backup.json', { type: 'application/json' });
  window.importData({ target: { files: [file], value: 'garajim-backup.json' } });
  await new Promise(resolve => setTimeout(resolve, 300));
}

async function importRaw(window, raw) {
  const file = new window.File([raw], 'garajim-backup.json', { type: 'application/json' });
  window.importData({ target: { files: [file], value: 'garajim-backup.json' } });
  await new Promise(resolve => setTimeout(resolve, 300));
}

(async () => {
  try {
    // File-size guard must run before FileReader and leave all existing local data untouched.
    const sizeCaptures = {};
    const sizeWindow = await makeWindow({ garaj_v4: [{ id: 'size-guard-vehicle', plate: '01 SAFE 001' }] }, sizeCaptures);
    const sizeBefore = sizeWindow.localStorage.getItem('garaj_v4');
    const fakeInput = { files: [{ size: 25 * 1024 * 1024 + 1 }], value: 'oversized.json' };
    sizeWindow.importData({ target: fakeInput });
    ok(sizeWindow.localStorage.getItem('garaj_v4') === sizeBefore, '25 MB üzerindeki yedek dosyası mevcut araç verisini değiştirmez');
    ok((sizeCaptures.alerts || []).some(message => message.includes('çok büyük')), 'büyük yedek dosyası anlaşılır hata verir');
    ok(fakeInput.value === '', 'dosya seçici aynı dosyanın yeniden seçilebilmesi için temizlenir');
    sizeWindow.close();

    // A failed export must not create a false "last backup" timestamp or leak a rejected promise.
    const exportCaptures = {};
    const exportWindow = await makeWindow({ garaj_v4: [{ id: 'export-guard-vehicle', plate: '06 SAFE 006' }] }, exportCaptures);
    exportWindow.toast = message => (exportCaptures.toasts ||= []).push(String(message));
    exportWindow.saveFileToast = async () => { throw new Error('simulated share failure'); };
    await exportWindow.exportData();
    ok(exportWindow.localStorage.getItem('garaj_last_backup') == null, 'başarısız dışa aktarma son yedek tarihini güncellemez');
    ok((exportCaptures.toasts || []).some(message => message.includes('dışa aktarılamadı')), 'başarısız dışa aktarma kullanıcıya anlaşılır hata verir');
    exportWindow.close();

    // Invalid JSON and wrong-typed bundle sections must not mutate the local garage.
    const malformedCaptures = {};
    const malformedWindow = await makeWindow({ garaj_v4: [{ id: 'malformed-guard-vehicle', plate: '04 SAFE 004' }] }, malformedCaptures);
    const malformedBefore = malformedWindow.localStorage.getItem('garaj_v4');
    await importRaw(malformedWindow, '{ definitely not json');
    ok(malformedWindow.localStorage.getItem('garaj_v4') === malformedBefore, 'bozuk JSON mevcut araç verisini değiştirmez');
    ok((malformedCaptures.alerts || []).some(message => message.includes('JSON') || message.includes('Geçersiz')), 'bozuk JSON için kullanıcıya hata gösterilir');
    await importBundle(malformedWindow, {
      app: 'garajim', version: 4, exportedAt: new Date().toISOString(),
      vehicles: [{ id: 'wrong-section-vehicle', plate: '05 NEW 005' }], rides: {}
    });
    ok(malformedWindow.localStorage.getItem('garaj_v4') === malformedBefore, 'yanlış tipte sürüş bölümü araç listesini değiştirmez');
    ok((malformedCaptures.alerts || []).some(message => message.includes('sürüş bölümü geçersiz')), 'yanlış tipte yedek bölümü açıkça raporlanır');
    malformedWindow.close();

    // Bundle section limits reject pathological arrays before confirmation or writes.
    const limitCaptures = {};
    const limitWindow = await makeWindow({ garaj_v4: [{ id: 'limit-guard-vehicle', plate: '02 SAFE 002' }] }, limitCaptures);
    const limitBefore = limitWindow.localStorage.getItem('garaj_v4');
    await importBundle(limitWindow, {
      app: 'garajim', version: 4, exportedAt: new Date().toISOString(),
      vehicles: [{ id: 'incoming-limit-vehicle', plate: '03 NEW 003' }],
      rides: Array.from({ length: 10001 }, (_, index) => ({
        id: 'limit-ride-' + index, date: new Date().toISOString(), vehicleId: 'incoming-limit-vehicle',
        dist: 1, time: 1, avg: 1, max: 1, pts: []
      }))
    });
    ok(limitWindow.localStorage.getItem('garaj_v4') === limitBefore, '10.000 sürüş sınırını aşan yedek mevcut araç verisini değiştirmez');
    ok((limitCaptures.alerts || []).some(message => message.includes('10.000 sürüş sınırı')), 'aşırı sürüş sayısı kullanıcıya açıkça bildirilir');
    ok((limitCaptures.confirmations || []).length === 0, 'geçersiz büyüklükte yedek onay ekranına ulaşmaz');
    limitWindow.close();

    const originalVehicles = [{ id: 'old-vehicle', plate: '34 ABC 123', brand: 'Honda', model: 'CB' }];
    const originalRides = Array.from({ length: 175 }, (_, index) => ({
      id: 'old-ride-' + index,
      vehicleId: 'old-vehicle',
      date: new Date(Date.now() - (index + 1) * 86400000).toISOString(),
      dist: 1000 + index,
      time: 120,
      avg: 30,
      max: 60,
      pts: []
    }));
    const originalStudio = Array.from({ length: 80 }, (_, index) => ({ id: 'studio-local-' + index, title: 'Local project ' + index }));
    const captures = {};
    const window = await makeWindow({
      garaj_v4: originalVehicles,
      garaj_rides: originalRides,
      garaj_studio_projects: originalStudio
    }, captures);
    const restoreToasts = [];
    window.toast = message => restoreToasts.push(String(message));
    const incomingDate = new Date().toISOString();
    const backup = {
      app: 'garajim', version: 4, exportedAt: incomingDate,
      vehicles: [{ id: 'backup-vehicle', plate: '06 XYZ 789', brand: 'Yamaha', model: 'R6' }],
      rides: [
        { id: 'backup-ride-1', vehicleId: 'backup-vehicle', date: incomingDate, dist: 1200, time: 100, avg: 43, max: 70, pts: [] },
        { id: 'backup-ride-1', vehicleId: 'backup-vehicle', date: new Date(Date.now() - 3600000).toISOString(), dist: 900, time: 90, avg: 36, max: 65, pts: [] },
        { id: 'old-ride-0', vehicleId: 'old-vehicle', date: incomingDate, dist: 2000, time: 150, avg: 48, max: 80, pts: [] },
        { id: 'invalid-date-ride', vehicleId: 'backup-vehicle', date: 'not-a-date', dist: 300, time: 30, avg: 36, max: 50, pts: [] }
      ],
      studioProjects: [{ id: 'studio-imported-1', title: 'Imported project' }], parking: null, rideSettings: null, preferences: {}, extras: null, rideDraft: null, pendingRide: null
    };
    await importBundle(window, backup);
    const stored = JSON.parse(window.localStorage.getItem('garaj_rides') || '[]');
    const storedStudio = JSON.parse(window.localStorage.getItem('garaj_studio_projects') || '[]');
    const ids = stored.map(ride => String(ride.id));
    ok(originalRides.every(ride => ids.includes(ride.id)), 'yedek içe aktarma 150 üzerindeki mevcut sürüş kayıtlarını silmez');
    ok(ids.filter(id => id === 'backup-ride-1').length === 1, 'aynı yedek içindeki yinelenen sürüş kimliği yalnızca bir kez eklenir');
    ok(ids.filter(id => id === 'old-ride-0').length === 1, 'cihazda zaten bulunan sürüş yedekten ikinci kez eklenmez');
    ok(!ids.includes('invalid-date-ride'), 'geçersiz tarihli sürüş içe aktarma sırasında atlanır');
    ok(stored.length === originalRides.length + 1, 'bir benzersiz geçerli kayıt eklenir ve diğer kayıtlar korunur');
    ok(storedStudio.length === 80 && !storedStudio.some(project => project.id === 'studio-imported-1'), 'Studio proje sınırı mevcut projeleri korur ve fazla projeyi sessizce düşürmez');
    ok(restoreToasts.some(message => message.includes('1 yeni sürüş') && message.includes('1 geçersiz sürüş kaydı atlandı') && message.includes('2 yinelenen sürüş kaydı atlandı')), 'geri yükleme özeti eklenen, geçersiz ve yinelenen sürüş sayılarını bildirir');
    ok(restoreToasts.some(message => message.includes('1 Studio projesi eklenemedi')), 'geri yükleme özeti Studio sınırı nedeniyle eklenemeyen projeyi bildirir');
    window.close();

    // Inject an uncaught rendering failure after persist() has already written the new
    // vehicle list and mergeRides() has written the imported ride. This exercises rollback
    // after multiple local mutations without relying on Storage object's host methods.
    const rollbackCaptures = {};
    const rollbackSeed = {
      garaj_v4: [{ id: 'vehicle-before', plate: '35 ABC 321' }],
      garaj_rides: [{ id: 'ride-before', vehicleId: 'vehicle-before', date: new Date().toISOString(), dist: 1000, time: 100, avg: 36, max: 60, pts: [] }]
    };
    const rollbackWindow = await makeWindow(rollbackSeed, rollbackCaptures);
    const oldRidesJson = rollbackWindow.localStorage.getItem('garaj_rides');
    const oldVehiclesJson = rollbackWindow.localStorage.getItem('garaj_v4');
    rollbackWindow.renderList = function () { throw new Error('simulated failure after persistent write'); };
    await importBundle(rollbackWindow, {
      app: 'garajim', version: 4, exportedAt: new Date().toISOString(),
      vehicles: [{ id: 'vehicle-after', plate: '06 NEW 456' }],
      rides: [{ id: 'ride-after', vehicleId: 'vehicle-after', date: new Date().toISOString(), dist: 500, time: 50, avg: 36, max: 55, pts: [] }]
    });
    ok(rollbackWindow.localStorage.getItem('garaj_rides') === oldRidesJson, 'geri yükleme hatasında sürüş kayıtları önceki hâline döner');
    ok(rollbackWindow.localStorage.getItem('garaj_v4') === oldVehiclesJson, 'geri yükleme hatasında araç listesi önceki hâline döner');
    ok((rollbackCaptures.alerts || []).some(message => message.includes('Cihazdaki önceki yerel kayıtlar korundu')), 'geri yükleme hatası kullanıcıya veri koruma sonucunu bildirir');
    rollbackWindow.close();

    // An inner achievement helper used to swallow storage failures; make it report failure
    // after mergeRides has written so the outer restore transaction can roll back.
    const extrasCaptures = {};
    const extrasSeed = {
      garaj_v4: [{ id: 'vehicle-extras-before', plate: '16 ABC 789' }],
      garaj_rides: [{ id: 'ride-extras-before', vehicleId: 'vehicle-extras-before', date: new Date().toISOString(), dist: 700, time: 70, avg: 36, max: 50, pts: [] }]
    };
    const extrasWindow = await makeWindow(extrasSeed, extrasCaptures);
    const extrasOldRidesJson = extrasWindow.localStorage.getItem('garaj_rides');
    const extrasOldVehiclesJson = extrasWindow.localStorage.getItem('garaj_v4');
    extrasWindow.achievementStateSave = function () { return false; };
    await importBundle(extrasWindow, {
      app: 'garajim', version: 4, exportedAt: new Date().toISOString(),
      vehicles: [{ id: 'vehicle-extras-after', plate: '07 DEF 456' }],
      rides: [{ id: 'ride-extras-after', vehicleId: 'vehicle-extras-after', date: new Date().toISOString(), dist: 800, time: 80, avg: 36, max: 55, pts: [] }],
      extras: { achievements: { initialized: true, earned: { test: { earnedAt: new Date().toISOString() } } }, activity: [], odoHistory: [] }
    });
    ok(extrasWindow.localStorage.getItem('garaj_rides') === extrasOldRidesJson, 'başarı verisi yazma hatasında birleştirilmiş sürüşler geri alınır');
    ok(extrasWindow.localStorage.getItem('garaj_v4') === extrasOldVehiclesJson, 'başarı verisi yazma hatasında araç verisi geri alınır');
    ok((extrasCaptures.alerts || []).some(message => message.includes('Cihazdaki önceki yerel kayıtlar korundu')), 'başarı verisi yazma hatası genel geri alma uyarısına ulaşır');
    extrasWindow.close();
  } catch (error) {
    console.log('FAIL yedek geri yükleme güvenlik testi hata fırlattı: ' + (error && error.stack ? error.stack : error));
    process.exitCode = 1;
  } finally {
    server.close();
  }
})();
