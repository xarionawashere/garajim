const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.dirname(process.argv[2] || path.join(__dirname, '..', 'index.html'));
const source = fs.readFileSync(path.join(root, 'src', 'js', 'drive-backup.js'), 'utf8');
let failures = 0;
const check = (condition, message) => {
  console.log((condition ? 'PASS ' : 'FAIL ') + message);
  if (!condition) failures++;
};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(condition, timeoutMs = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (condition()) return true;
    await wait(10);
  }
  return condition();
}
const storage = new Map();
const localStorage = {
  getItem(key) { return storage.has(String(key)) ? storage.get(String(key)) : null; },
  setItem(key, value) { storage.set(String(key), String(value)); },
  removeItem(key) { storage.delete(String(key)); }
};
class MockStorage {}
const calls = [];
const document = {
  readyState: 'loading',
  addEventListener() {},
  getElementById() { return null; }
};
const window = {
  localStorage,
  Storage: MockStorage,
  addEventListener() {},
  clearTimeout,
  setTimeout(callback, ms) {
    // Keep the integration test fast while preserving the module's debounce logic.
    return setTimeout(callback, ms === 1800 ? 5 : Math.min(ms, 10000));
  },
  open() {}
};

window.GarajimNative = {
  driveBackupCommand(requestId, command, serializedPayload) {
    calls.push({ command, payload: JSON.parse(serializedPayload) });
    let result = { ok: true };
    if (command === 'status') {
      result = { ok: true, enabled: false, intervalDays: 7, authRequired: false, conflictPending: false, lastSnapshotAt: 0 };
    } else if (command === 'stage') {
      result = { ok: true, staged: true };
    } else if (command === 'sync') {
      result = { ok: true, fileId: 'canonical-file', message: 'Drive senkron dosyası güncellendi.' };
    } else if (command === 'configure') {
      result = { ok: true, scheduled: !!JSON.parse(serializedPayload).enabled };
    } else if (command === 'list') {
      result = { ok: true, files: [] };
    }
    setTimeout(() => {
      if (window.GarajimDrive) window.GarajimDrive._nativeResult(requestId, JSON.stringify(result));
    }, 0);
  }
};

const sandbox = {
  window, document, localStorage, Storage: MockStorage, console,
  Date, Promise, Map, Set, Number, String, Array, Object, JSON, RegExp, Error,
  setTimeout, clearTimeout,
  backupBundle() {
    return { app: 'garajim', version: 4, exportedAt: new Date().toISOString(), vehicles: [{ id: 'v1' }], rides: [] };
  },
  toast() {},
  confirm() { return true; }
};

(async () => {
  try {
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: 'src/js/drive-backup.js' });
    await wait(5);

    // The default/off state must never upload or stage data.
    window.GarajimDrive.queueSync('while-off');
    await wait(25);
    check(!calls.some(call => call.command === 'sync' || call.command === 'stage'), 'Drive eşitlemesi kapalıyken yerel değişiklikler ağ komutu üretmez');

    // Enabling requires both connection and opt-in flags. A burst is coalesced
    // into one staged bundle and one canonical-file update.
    localStorage.setItem('garaj_drive_connected', '1');
    localStorage.setItem('garaj_drive_sync_enabled', '1');
    window.GarajimDrive.queueSync('first-write');
    window.GarajimDrive.queueSync('second-write');
    const firstSyncReached = await waitFor(() =>
      calls.filter(call => call.command === 'stage').length >= 1 &&
      calls.filter(call => call.command === 'sync').length >= 1
    );
    await wait(30); // Let pending promise continuations settle before checking coalescing.
    check(firstSyncReached && calls.filter(call => call.command === 'invalidateStage').length >= 1,
      'yerel değişiklikte eski Drive kuyruğu hemen geçersizleştirilir');
    check(calls.filter(call => call.command === 'stage').length === 1, 'hızlı yerel yazmalar tek bir yerel kuyruk yüklemesine birleştirilir');
    check(calls.filter(call => call.command === 'sync').length === 1, 'hızlı yerel yazmalar kanonik Drive dosyasına tek güncelleme üretir');

    // Imports pause intermediate writes; successful completion then triggers one sync.
    const beforeStage = calls.filter(call => call.command === 'stage').length;
    const beforeSync = calls.filter(call => call.command === 'sync').length;
    window.GarajimDrive.beginImport();
    window.GarajimDrive.queueSync('intermediate-import-write');
    await wait(20);
    check(calls.filter(call => call.command === 'stage').length === beforeStage && calls.filter(call => call.command === 'sync').length === beforeSync,
      'geri yükleme sırasında ara yazmalar Drivea gönderilmez');
    window.GarajimDrive.finishImport(true);
    const importSyncReached = await waitFor(() =>
      calls.filter(call => call.command === 'stage').length >= beforeStage + 1 &&
      calls.filter(call => call.command === 'sync').length >= beforeSync + 1
    );
    await wait(30);
    check(importSyncReached && calls.filter(call => call.command === 'stage').length === beforeStage + 1 &&
      calls.filter(call => call.command === 'sync').length === beforeSync + 1,
      'geri yükleme başarılı olunca son paket bir kez eşitlenir');

    // A stale opt-in flag without the connection flag is not enough to upload.
    localStorage.removeItem('garaj_drive_connected');
    const beforeStale = calls.length;
    window.GarajimDrive.queueSync('stale-flag');
    await wait(20);
    check(calls.length === beforeStale, 'bağlantı bayrağı eksikken açık kalmış eşitleme bayrağı yükleme başlatmaz');
  } catch (error) {
    console.log('FAIL Drive eşitleme davranış testi hata fırlattı: ' + (error && error.stack ? error.stack : error));
    process.exitCode = 1;
  }
  process.exit(failures ? 1 : 0);
})();
