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

(async () => {
  try {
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
    const captures = {};
    const window = await makeWindow({ garaj_v4: originalVehicles, garaj_rides: originalRides }, captures);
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
      studioProjects: [], parking: null, rideSettings: null, preferences: {}, extras: null, rideDraft: null, pendingRide: null
    };
    await importBundle(window, backup);
    const stored = JSON.parse(window.localStorage.getItem('garaj_rides') || '[]');
    const ids = stored.map(ride => String(ride.id));
    ok(originalRides.every(ride => ids.includes(ride.id)), 'yedek içe aktarma 150 üzerindeki mevcut sürüş kayıtlarını silmez');
    ok(ids.filter(id => id === 'backup-ride-1').length === 1, 'aynı yedek içindeki yinelenen sürüş kimliği yalnızca bir kez eklenir');
    ok(ids.filter(id => id === 'old-ride-0').length === 1, 'cihazda zaten bulunan sürüş yedekten ikinci kez eklenmez');
    ok(!ids.includes('invalid-date-ride'), 'geçersiz tarihli sürüş içe aktarma sırasında atlanır');
    ok(stored.length === originalRides.length + 1, 'bir benzersiz geçerli kayıt eklenir ve diğer kayıtlar korunur');
    window.close();

    // Simulate a storage exception after the ride merge but while saving the vehicle list.
    // The import must roll localStorage back to its exact pre-import state.
    const rollbackCaptures = {};
    const rollbackSeed = {
      garaj_v4: [{ id: 'vehicle-before', plate: '35 ABC 321' }],
      garaj_rides: [{ id: 'ride-before', vehicleId: 'vehicle-before', date: new Date().toISOString(), dist: 1000, time: 100, avg: 36, max: 60, pts: [] }]
    };
    const rollbackWindow = await makeWindow(rollbackSeed, rollbackCaptures);
    const oldRidesJson = rollbackWindow.localStorage.getItem('garaj_rides');
    const oldVehiclesJson = rollbackWindow.localStorage.getItem('garaj_v4');
    const originalSetItem = rollbackWindow.localStorage.setItem.bind(rollbackWindow.localStorage);
    let throwOnce = true;
    Object.defineProperty(rollbackWindow.localStorage, 'setItem', {
      configurable: true,
      writable: true,
      value(key, value) {
        if (key === 'garaj_v4' && throwOnce) {
          throwOnce = false;
          const error = new Error('simulated storage quota failure');
          error.name = 'QuotaExceededError';
          error.code = 22;
          throw error;
        }
        return originalSetItem(key, value);
      }
    });
    await importBundle(rollbackWindow, {
      app: 'garajim', version: 4, exportedAt: new Date().toISOString(),
      vehicles: [{ id: 'vehicle-after', plate: '06 NEW 456' }],
      rides: [{ id: 'ride-after', vehicleId: 'vehicle-after', date: new Date().toISOString(), dist: 500, time: 50, avg: 36, max: 55, pts: [] }]
    });
    ok(rollbackWindow.localStorage.getItem('garaj_rides') === oldRidesJson, 'geri yükleme hatasında sürüş kayıtları önceki hâline döner');
    ok(rollbackWindow.localStorage.getItem('garaj_v4') === oldVehiclesJson, 'geri yükleme hatasında araç listesi önceki hâline döner');
    ok((rollbackCaptures.alerts || []).some(message => message.includes('Cihazdaki önceki yerel kayıtlar korundu')), 'geri yükleme hatası kullanıcıya veri koruma sonucunu bildirir');
    rollbackWindow.close();
  } catch (error) {
    console.log('FAIL yedek geri yükleme güvenlik testi hata fırlattı: ' + (error && error.stack ? error.stack : error));
    process.exitCode = 1;
  } finally {
    server.close();
  }
})();
