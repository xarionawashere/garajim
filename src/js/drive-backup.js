// Google Drive integration for the Android WebView.
// Tokens remain in the native Android layer. This file only sends backup payloads
// to the native bridge; it never stores a token, password, or Google credential.
(function () {
  'use strict';

  const CONNECTED_KEY = 'garaj_drive_connected';
  const SYNC_KEY = 'garaj_drive_sync_enabled';
  const CONFLICT_KEY = 'garaj_drive_conflict_pending';
  const CANONICAL_NAME = 'Garajim-Senkron.json';
  const AUTO_INTERVALS = [1, 3, 7, 14, 30];
  const pending = new Map();
  let requestCounter = 0;
  let syncTimer = null;
  let retryTimer = null;
  let syncInFlight = false;
  let syncAgain = false;
  let suspendDepth = 0;
  let pendingDriveImport = null;
  let lastNativeStatus = null;
  let conflictBlocked = false;
  let retryDelayMs = 15000;
  let nativeBridge = null;

  function getNativeBridge() {
    const bridge = window.GarajimNative;
    return bridge && typeof bridge.driveBackupCommand === 'function' ? bridge : null;
  }

  function isConnected() {
    return localStorage.getItem(CONNECTED_KEY) === '1';
  }

  function isActive() {
    // Sync must be explicitly enabled AND connected; stale/partial flags never authorize uploads.
    return localStorage.getItem(SYNC_KEY) === '1' && isConnected();
  }

  function getIntervalDays() {
    let days = 7;
    try {
      if (typeof getAutoBackupIntervalDays === 'function') days = Number(getAutoBackupIntervalDays());
      else days = Number(localStorage.getItem('garaj_auto_backup_interval_days') || 7);
    } catch (e) {}
    return AUTO_INTERVALS.includes(days) ? days : 7;
  }

  function serializeBundle() {
    if (typeof backupBundle !== 'function') {
      throw new Error('Tam yedek modülü henüz hazır değil.');
    }
    const bundle = backupBundle();
    if (!bundle || bundle.app !== 'garajim' || !Array.isArray(bundle.vehicles)) {
      throw new Error('Garajım yedek verisi doğrulanamadı.');
    }
    return JSON.stringify(bundle, null, 2);
  }

  function request(command, payload) {
    return new Promise((resolve, reject) => {
      const bridge = getNativeBridge();
      if (!bridge) {
        reject(new Error('Google Drive yalnızca Android uygulamasında kullanılabilir.'));
        return;
      }
      requestCounter += 1;
      const id = 'drive_' + Date.now().toString(36) + '_' + requestCounter.toString(36);
      const timeout = window.setTimeout(() => {
        pending.delete(id);
        reject(new Error('Google Drive isteği zaman aşımına uğradı. Yerel kayıtlar korunuyor.'));
      }, 90000);
      pending.set(id, { resolve, reject, timeout, command });
      try {
        bridge.driveBackupCommand(id, command, JSON.stringify(payload || {}));
      } catch (error) {
        window.clearTimeout(timeout);
        pending.delete(id);
        reject(error);
      }
    });
  }

  function nativeResult(id, serializedResult) {
    const entry = pending.get(String(id));
    if (!entry) return;
    pending.delete(String(id));
    window.clearTimeout(entry.timeout);
    let result;
    try { result = typeof serializedResult === 'string' ? JSON.parse(serializedResult) : serializedResult; }
    catch (error) {
      entry.reject(new Error('Google Drive yanıtı okunamadı.'));
      return;
    }
    if (result && result.ok) entry.resolve(result);
    else {
      const error = new Error((result && result.message) || 'Google Drive işlemi başarısız.');
      error.code = result && result.code ? result.code : 'DRIVE_ERROR';
      error.detail = result || {};
      entry.reject(error);
    }
  }

  function setStatus(message, kind) {
    const el = document.getElementById('driveConnectionStatus');
    if (!el) return;
    el.textContent = String(message || '');
    el.classList.remove('text-red-300', 'text-amber-300', 'text-emerald-300', 'text-slate-400');
    if (kind === 'error') el.classList.add('text-red-300');
    else if (kind === 'warning') el.classList.add('text-amber-300');
    else if (kind === 'success') el.classList.add('text-emerald-300');
    else el.classList.add('text-slate-400');
  }

  function updateButtons() {
    const connected = isConnected();
    const active = isActive();
    const setDisabled = (id, disabled) => {
      const el = document.getElementById(id);
      if (el) {
        el.disabled = !!disabled;
        el.classList.toggle('opacity-40', !!disabled);
        el.classList.toggle('cursor-not-allowed', !!disabled);
      }
    };
    setDisabled('driveUploadLocalButton', !connected);
    setDisabled('driveOpenBackupsButton', !connected);
    setDisabled('driveSnapshotButton', !connected);
    const stop = document.getElementById('driveStopSyncButton');
    if (stop) stop.classList.toggle('hidden', !active);
    const connect = document.getElementById('driveConnectButton');
    if (connect) connect.textContent = connected ? 'Drive bağlantısını yenile' : "Google Drive'a bağlan";
  }

  function humanDate(value) {
    if (!value) return 'Tarih bilinmiyor';
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleString('tr-TR') : String(value);
  }

  function humanBytes(value) {
    const bytes = Number(value);
    if (!Number.isFinite(bytes) || bytes <= 0) return 'Boyut bilgisi yok';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function fileKind(name) {
    if (name === CANONICAL_NAME) return 'Canlı senkron dosyası';
    if (String(name).startsWith('Garajim-Otomatik-Yedek-')) return 'Zamanlanmış tam yedek';
    if (String(name).startsWith('Garajim-Manuel-Yedek-')) return 'Manuel / koruma kopyası';
    return 'Garajım JSON dosyası';
  }

  function renderFiles(files) {
    const panel = document.getElementById('driveBackupsPanel');
    const list = document.getElementById('driveBackupsList');
    if (!panel || !list) return;
    panel.classList.remove('hidden');
    list.replaceChildren();
    if (!Array.isArray(files) || files.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'text-[11px] text-slate-500 py-2';
      empty.textContent = 'Drive klasöründe henüz Garajım JSON dosyası yok.';
      list.appendChild(empty);
      return;
    }
    files.forEach(file => {
      if (!file || !file.id || !file.name) return;
      const card = document.createElement('div');
      card.className = 'rounded-xl border border-white/10 bg-white/5 p-3';
      const heading = document.createElement('div');
      heading.className = 'flex items-start gap-2';
      const copy = document.createElement('div');
      copy.className = 'min-w-0 flex-1';
      const title = document.createElement('p');
      title.className = 'text-xs font-semibold text-slate-200 break-words';
      title.textContent = file.name;
      const kind = document.createElement('p');
      kind.className = 'text-[10px] text-sky-300 mt-1';
      kind.textContent = fileKind(file.name);
      const details = document.createElement('p');
      details.className = 'text-[10px] text-slate-500 mt-1';
      details.textContent = humanDate(file.modifiedTime) + ' · ' + humanBytes(file.size);
      copy.append(title, kind, details);
      heading.appendChild(copy);
      if (file.name === CANONICAL_NAME) {
        const badge = document.createElement('span');
        badge.className = 'shrink-0 rounded-lg bg-sky-400/10 px-2 py-1 text-[9px] text-sky-200';
        badge.textContent = isActive() ? 'Etkin' : 'Ana dosya';
        heading.appendChild(badge);
      }
      const actions = document.createElement('div');
      actions.className = 'flex gap-2 mt-3';
      const restore = document.createElement('button');
      restore.type = 'button';
      restore.className = 'seg flex-1 text-[11px]';
      restore.textContent = 'Bu yedeği yükle';
      restore.addEventListener('click', () => restoreDriveFile(file.id, file.name));
      actions.appendChild(restore);
      if (file.webViewLink) {
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'seg px-3 text-[11px]';
        open.textContent = 'Drive’da aç';
        open.addEventListener('click', () => {
          try { window.open(file.webViewLink, '_blank', 'noopener'); }
          catch (e) { setStatus('Drive dosyası açılamadı. Google Drive uygulamasından Garajım Yedekleri klasörünü aç.', 'warning'); }
        });
        actions.appendChild(open);
      }
      card.append(heading, actions);
      list.appendChild(card);
    });
  }

  async function listFiles() {
    const result = await request('list', {});
    return result.files || [];
  }

  async function refreshUI() {
    const connected = isConnected();
    const active = isActive();
    updateButtons();
    if (!connected) {
      setStatus('Drive bağlı değil. Eşitleme kapalıyken cihazındaki yerel kayıtlar tek kaynak olarak kalır.');
    } else if (active) {
      setStatus(conflictBlocked
        ? 'Eşitleme duraklatıldı: Drive dosyası dışarıdan değişmiş olabilir. Veri kaybını önlemek için kaynak seçimi gerekiyor.'
        : 'Google Drive bağlantısı kayıtlı · anlık eşitleme açık · otomatik tam yedek aralığı: ' + getIntervalDays() + ' gün.', conflictBlocked ? 'warning' : 'success');
    } else {
      setStatus('Google Drive yetkilendirmesi kayıtlı, fakat anlık eşitleme kapalı. Drive dosyası değiştirilmez.', 'warning');
    }

    try {
      const nativeStatus = await request('status', {});
      lastNativeStatus = nativeStatus;
      conflictBlocked = conflictBlocked || !!nativeStatus.conflictPending || localStorage.getItem(CONFLICT_KEY) === '1';
      if (nativeStatus.authRequired && active) {
        setStatus('Google Drive yeniden yetkilendirilmeli. “Drive bağlantısını yenile” düğmesine bas; yerel veriler korunuyor.', 'warning');
      } else if (conflictBlocked && active) {
        setStatus('Drive ile yerel kopya arasında olası bir çakışma var. Otomatik üzerine yazma durduruldu; Drive yedeklerini incele veya bu cihazı açıkça kaynak seç.', 'warning');
      } else if (active && nativeStatus.lastSnapshotAt) {
        setStatus('Anlık eşitleme açık · son tam Drive yedeği: ' + humanDate(nativeStatus.lastSnapshotAt) + ' · aralık ' + getIntervalDays() + ' gün.', 'success');
      }

      // The local opt-in flag is authoritative. A local reset must not leave a native
      // WorkManager job uploading an old staged file into Drive.
      if (!active && nativeStatus.enabled) {
        await request('configure', { enabled: false, intervalDays: getIntervalDays() });
      } else if (active && isConnected()) {
        await request('configure', { enabled: true, intervalDays: getIntervalDays() });
        const data = serializeBundle();
        await request('stage', { data });
        if (!conflictBlocked && !nativeStatus.authRequired) queueSync('startup');
      }
    } catch (error) {
      if (connected) setStatus(error.message || 'Drive durumu okunamadı. Yerel kayıtlar korunuyor.', 'warning');
    }
    updateButtons();
  }

  async function driveConnect() {
    setStatus('Google Drive izin penceresi bekleniyor…', 'warning');
    const button = document.getElementById('driveConnectButton');
    if (button) button.disabled = true;
    try {
      const result = await request('connect', {});
      if (!result.authorized) throw new Error(result.message || 'Google Drive yetkisi alınamadı.');
      localStorage.setItem(CONNECTED_KEY, '1');
      const files = await listFiles();
      const canonical = files.find(file => file.name === CANONICAL_NAME);
      await request('stage', { data: serializeBundle() });
      if (canonical) {
        setStatus('Google Drive bağlandı. Mevcut senkron dosyası bulundu; üzerine yazmadan önce “Bu yedeği yükle” veya “Bu cihazı Drive’a aktar” seç.', 'warning');
      } else {
        setStatus('Google Drive bağlandı. Henüz ana senkron dosyası yok; mevcut cihaz kayıtlarını Drive’a aktarabilirsin.', 'success');
      }
      updateButtons();
    } catch (error) {
      setStatus(error.message || 'Google Drive bağlantısı kurulamadı. Yerel kayıtlar kullanılmaya devam ediyor.', 'error');
      toast('Google Drive bağlantısı kurulamadı');
    } finally {
      if (button) button.disabled = false;
      updateButtons();
    }
  }

  async function driveUploadLocal() {
    if (!isConnected()) {
      toast("Önce Google Drive'a bağlan");
      await driveConnect();
      return;
    }
    const button = document.getElementById('driveUploadLocalButton');
    if (button) button.disabled = true;
    setStatus('Cihazdaki tam yedek doğrulanıyor…', 'warning');
    try {
      const files = await listFiles();
      const canonical = files.find(file => file.name === CANONICAL_NAME);
      const privacyNotice = 'Bu işlem Google hesabındaki “Garajım Yedekleri” klasörüne araç profilleri, bakım/masraf kayıtları, sürüş geçmişi ve GPS rota noktaları, park bilgileri, Studio projeleri ve desteklenen ayarları içeren tam JSON yedeği gönderir. PIN, biyometri veya OAuth erişim belirteçleri yedeğe dahil edilmez. Google Drive bu verileri cihaz dışına taşır.';
      if (canonical) {
        if (!confirm(privacyNotice + '\n\nDrive’da zaten bir Garajım-Senkron.json dosyası var. Bu cihazın verisi ana dosyanın yerine yazılacak. Önce mevcut Drive dosyası ayrı bir koruma kopyası olarak kaydedilecek. Devam?')) return;
        const previous = await request('download', { fileId: canonical.id });
        const preserved = await request('snapshot', { data: previous.data, kind: 'manual' });
        if (!preserved.ok) throw new Error('Mevcut Drive dosyası koruma kopyasına alınamadı; üzerine yazma iptal edildi.');
      }
      const data = serializeBundle();
      if (!canonical && !confirm(privacyNotice + '\n\nBu dosya Drive’da bulunmadığından Garajim-Senkron.json oluşturulacak. Eşitleme bu cihazdaki kayıtları bundan sonra etkinleştirdiğin sürece günceller. Devam?')) return;
      await request('stage', { data });
      const uploaded = await request('sync', { data, force: true });
      localStorage.setItem(CONNECTED_KEY, '1');
      localStorage.setItem(SYNC_KEY, '1');
      localStorage.removeItem(CONFLICT_KEY);
      conflictBlocked = false;

      const configured = await request('configure', { enabled: true, intervalDays: getIntervalDays() });
      let snapshotMessage = '';
      try {
        const snapshot = await request('snapshot', { data, kind: 'auto' });
        snapshotMessage = snapshot.ok ? ' İlk tam yedek de saklandı.' : '';
      } catch (e) {
        snapshotMessage = ' Ana dosya güncellendi ancak ilk tarihli yedek alınamadı; sonraki zamanlanmış denemede tekrar yapılacak.';
      }
      updateButtons();
      setStatus((configured.ok ? 'Anlık eşitleme açık. ' : 'Ana Drive dosyası güncellendi; arka plan zamanlayıcısı kurulamadı. ') +
        (uploaded.message || 'Drive dosyası güncellendi.') + snapshotMessage, configured.ok ? 'success' : 'warning');
      toast(configured.ok ? 'Google Drive eşitlemesi açıldı' : 'Drive dosyası güncellendi; zamanlayıcıyı kontrol et');
    } catch (error) {
      if (error.code === 'CONFLICT') {
        conflictBlocked = true;
        localStorage.setItem(CONFLICT_KEY, '1');
      }
      setStatus(error.message || 'Drive’a aktarım başarısız oldu. Yerel kayıtlar değişmedi.', 'error');
      toast('Google Drive aktarımı tamamlanamadı');
    } finally {
      if (button) button.disabled = false;
      updateButtons();
    }
  }

  async function driveOpenBackups() {
    if (!isConnected()) {
      toast("Drive dosyalarını görmek için önce Google Drive'a bağlan");
      await driveConnect();
      return;
    }
    const panel = document.getElementById('driveBackupsPanel');
    if (panel) panel.classList.remove('hidden');
    const list = document.getElementById('driveBackupsList');
    if (list) list.textContent = 'Drive dosyaları yükleniyor…';
    try {
      const files = await listFiles();
      renderFiles(files);
      if (!files.some(file => file.name === CANONICAL_NAME)) {
        setStatus('Drive klasöründe ana senkron dosyası yok. Bu cihazdaki veriyi Drive’a aktararak oluşturabilirsin.', 'warning');
      }
    } catch (error) {
      if (list) list.textContent = error.message || 'Drive dosyaları okunamadı.';
      setStatus(error.message || 'Drive dosyaları alınamadı.', 'error');
    }
  }

  async function driveCreateSnapshot() {
    if (!isConnected()) {
      toast("Önce Google Drive'a bağlan");
      await driveConnect();
      return;
    }
    try {
      const data = serializeBundle();
      await request('stage', { data });
      const result = await request('snapshot', { data, kind: 'manual' });
      setStatus(result.message || 'Manuel tam Drive yedeği kaydedildi.', 'success');
      toast('Tam Drive yedeği kaydedildi');
      await driveOpenBackups();
    } catch (error) {
      setStatus(error.message || 'Drive yedeği oluşturulamadı. Yerel veriler korunuyor.', 'error');
      toast('Drive yedeği oluşturulamadı');
    }
  }

  async function restoreDriveFile(fileId, name) {
    const isCanonical = name === CANONICAL_NAME;
    const resumeSyncOnFailure = !isCanonical && isActive();
    if (resumeSyncOnFailure) {
      if (!confirm('Bu, tarihli bir yedek kopyası. Yerel veriler bu kopyayla birleştirilecek ve anlık Drive eşitlemesi geçici olarak kapatılacak; ana Drive dosyası değişmeyecek. Devam?')) return;
      await disableSyncInternal(false);
    }
    setStatus('Drive yedeği indiriliyor ve JSON biçimi doğrulanıyor…', 'warning');
    try {
      const response = await request('download', { fileId });
      let bundle;
      try { bundle = JSON.parse(response.data); }
      catch (e) { throw new Error('Drive dosyası geçerli JSON değil; yerel kayıtlar değiştirilmedi.'); }
      if (!bundle || bundle.app !== 'garajim' || !Array.isArray(bundle.vehicles)) {
        throw new Error('Bu dosya Garajım tam yedeği değil; yerel kayıtlar değiştirilmedi.');
      }
      pendingDriveImport = { activateSync: isCanonical, sourceName: name, resumeSyncOnFailure };
      const file = new File([response.data], 'garajim-drive-restore.json', { type: 'application/json' });
      const input = { target: { files: [file], value: 'garajim-drive-restore.json' } };
      if (typeof importData !== 'function') throw new Error('Geri yükleme modülü bulunamadı.');
      importData(input);
      setStatus(isCanonical
        ? 'Ana Drive dosyası indirildi. Onay penceresinde geri yüklemeyi tamamla; başarılı olursa eşitleme yeniden açılır.'
        : 'Tarihli Drive yedeği indirildi. Onay penceresinde geri yüklemeyi tamamla; ana Drive dosyası korunur.', 'warning');
    } catch (error) {
      pendingDriveImport = null;
      if (resumeSyncOnFailure) {
        localStorage.setItem(CONNECTED_KEY, '1');
        localStorage.setItem(SYNC_KEY, '1');
        try { await request('configure', { enabled: true, intervalDays: getIntervalDays() }); } catch (scheduleError) {}
      }
      setStatus(error.message || 'Drive yedeği yüklenemedi. Yerel kayıtlar korunuyor.', 'error');
      toast('Drive yedeği yüklenemedi');
    }
  }

  async function disableSyncInternal(showToast) {
    localStorage.setItem(SYNC_KEY, '0');
    conflictBlocked = false;
    localStorage.removeItem(CONFLICT_KEY);
    try { await request('configure', { enabled: false, intervalDays: getIntervalDays() }); }
    catch (error) { /* Local opt-out remains authoritative even if WorkManager can't be reached. */ }
    if (showToast) toast('Drive eşitlemesi kapandı; yerel kayıtlar esas alınacak');
    setStatus('Anlık eşitleme kapalı. Drive dosyası değişmez; cihazındaki yerel kayıtlar kaynak olarak kalır.', 'warning');
    updateButtons();
  }

  async function driveDisableSync() {
    await disableSyncInternal(true);
  }

  async function configureSchedule(days) {
    if (!isActive()) return;
    const intervalDays = AUTO_INTERVALS.includes(Number(days)) ? Number(days) : getIntervalDays();
    try {
      await request('configure', { enabled: true, intervalDays });
      if (isActive()) setStatus('Anlık eşitleme açık · tam Drive yedeği ' + intervalDays + ' günde bir planlandı. Android çalışma zamanına göre geciktirebilir.', 'success');
    } catch (error) {
      setStatus('Drive otomatik yedek aralığı güncellenemedi: ' + (error.message || 'hata'), 'warning');
    }
  }

  function queueSync(reason) {
    if (!isActive() || !isConnected() || suspendDepth > 0 || conflictBlocked || localStorage.getItem(CONFLICT_KEY) === '1') return;
    if (syncTimer) window.clearTimeout(syncTimer);
    // Burst writes (a form save often writes several related keys) collapse into one file update.
    syncTimer = window.setTimeout(() => {
      syncTimer = null;
      flushSync(false, reason || 'local-change');
    }, 1800);
  }

  async function flushSync(force, reason) {
    if (suspendDepth > 0 || !isActive() || !isConnected() || conflictBlocked) return;
    if (syncInFlight) { syncAgain = true; return; }
    syncInFlight = true;
    let scheduleAgain = false;
    try {
      const data = serializeBundle();
      await request('stage', { data });
      const result = await request('sync', { data, force: !!force });
      retryDelayMs = 15000;
      conflictBlocked = false;
      localStorage.removeItem(CONFLICT_KEY);
      setStatus('Anlık eşitleme açık · son Drive güncellemesi: ' + humanDate(Date.now()) + '.', 'success');
    } catch (error) {
      if (error.code === 'CONFLICT' || error.code === 'AUTH_REQUIRED') {
        if (error.code === 'CONFLICT') {
          conflictBlocked = true;
          localStorage.setItem(CONFLICT_KEY, '1');
          setStatus('Drive dosyası dışarıdan değiştirilmiş. Otomatik üzerine yazma durdu. Önce Drive yedeğini yükle veya “Bu cihazı Drive’a aktar” seçeneğini kullan.', 'warning');
        } else {
          setStatus('Google Drive izni yenilenmeli. Yerel değişiklikler cihazda ve kuyruk dosyasında korundu; Drive bağlantısını yenile.', 'warning');
        }
      } else {
        setStatus('Drive eşitlemesi şu an tamamlanamadı; yerel kayıtlar korunuyor ve kuyrukta tutuluyor. ' + (error.message || ''), 'warning');
        scheduleAgain = error.code === 'DRIVE_ERROR' || !error.code;
      }
    } finally {
      syncInFlight = false;
      updateButtons();
      if (syncAgain && isActive() && !conflictBlocked) {
        syncAgain = false;
        queueSync('changes-during-sync');
      } else if (scheduleAgain && isActive() && !conflictBlocked) {
        if (retryTimer) window.clearTimeout(retryTimer);
        retryTimer = window.setTimeout(() => {
          retryTimer = null;
          queueSync('network-retry');
        }, retryDelayMs);
        retryDelayMs = Math.min(retryDelayMs * 2, 5 * 60 * 1000);
      }
    }
  }

  function beginImport() {
    suspendDepth += 1;
  }

  function finishImport(success, rollbackFailed) {
    if (suspendDepth > 0) suspendDepth -= 1;
    const driveImport = pendingDriveImport;
    pendingDriveImport = null;

    if (!success) {
      if (rollbackFailed) {
        localStorage.setItem(SYNC_KEY, '0');
        conflictBlocked = false;
        localStorage.removeItem(CONFLICT_KEY);
        request('configure', { enabled: false, intervalDays: getIntervalDays() }).catch(() => {});
        setStatus('Geri yüklemenin otomatik geri alımı başarısız oldu. Güvenlik için Drive eşitlemesi kapatıldı; yerel verileri kontrol etmeden tekrar açma.', 'error');
        updateButtons();
        return;
      }
      if (driveImport && driveImport.resumeSyncOnFailure) {
        localStorage.setItem(CONNECTED_KEY, '1');
        localStorage.setItem(SYNC_KEY, '1');
        configureSchedule(getIntervalDays());
        setStatus('Tarihli yedek yüklemesi iptal edildi. Önceki Drive eşitleme ayarı geri açıldı.', 'warning');
        updateButtons();
        return;
      }
      if (driveImport) {
        setStatus('Geri yükleme iptal edildi veya başarısız oldu. Yerel kayıtlar korunmaya çalışıldı; Drive eşitlemesi açılmadı.', 'warning');
      }
      return;
    }

    if (driveImport) {
      if (driveImport.activateSync) {
        localStorage.setItem(CONNECTED_KEY, '1');
        localStorage.setItem(SYNC_KEY, '1');
        localStorage.removeItem(CONFLICT_KEY);
        conflictBlocked = false;
        configureSchedule(getIntervalDays());
        setStatus('Ana Drive yedeği yerel kayıtlarla birleştirildi. Eşitleme yeniden etkinleştiriliyor…', 'success');
        queueSync('drive-restore');
      } else {
        setStatus('Tarihli Drive kopyası yerel olarak yüklendi. Ana Drive dosyası korunuyor; eşitleme kapalı.', 'success');
      }
      updateButtons();
      return;
    }

    if (success && isActive()) queueSync('import-complete');
  }

  // Only app-data keys are observed. OAuth state, lock/PIN data, AI keys, UI-only
  // state, temporary GPS drafts and local backup metadata are deliberately excluded.
  function isSyncRelevantKey(key) {
    if (typeof key !== 'string' || !key.startsWith('garaj_')) return false;
    return !/^garaj_(auto_backup|auto_backups|drive_|last_backup|last_notif|nav_|ride_draft|ride_watch_pending|ride_vehicle|studio_selected_project|social|ai_|pin|lock|biometric|developer|display_name|wear_pair_later|logo_v1|oauth|token|secret|password)/i.test(key);
  }

  function installStorageObserver() {
    try {
      if (!window.Storage || window.Storage.prototype.__garajDriveObserved) return;
      const prototype = window.Storage.prototype;
      const originalSet = prototype.setItem;
      const originalRemove = prototype.removeItem;
      Object.defineProperty(prototype, '__garajDriveObserved', { value: true, configurable: false });
      prototype.setItem = function (key, value) {
        const isLocal = this === window.localStorage;
        let before = null;
        try { if (isLocal) before = this.getItem(key); } catch (e) {}
        const result = originalSet.call(this, key, value);
        if (isLocal && before !== String(value) && isSyncRelevantKey(String(key))) queueSync('storage:' + key);
        return result;
      };
      prototype.removeItem = function (key) {
        const isLocal = this === window.localStorage;
        let existed = false;
        try { existed = isLocal && this.getItem(key) !== null; } catch (e) {}
        const result = originalRemove.call(this, key);
        if (existed && isSyncRelevantKey(String(key))) queueSync('remove:' + key);
        return result;
      };
    } catch (error) {
      // The explicit hooks in persist/import still work if a WebView locks Storage.prototype.
    }
  }

  async function initialize() {
    installStorageObserver();
    conflictBlocked = localStorage.getItem(CONFLICT_KEY) === '1';
    updateButtons();
    if (!isConnected() && !isActive()) {
      try {
        const status = await request('status', {});
        if (status.enabled) await request('configure', { enabled: false, intervalDays: getIntervalDays() });
      } catch (e) {}
      return;
    }
    await refreshUI();
  }

  window.GarajimDrive = {
    request,
    _nativeResult: nativeResult,
    queueSync,
    configureSchedule,
    beginImport,
    finishImport,
    refreshUI,
    isActive,
    isConnected,
    syncNow: () => flushSync(false, 'manual-sync'),
    restoreFromBundle: bundle => {
      pendingDriveImport = { activateSync: true, sourceName: CANONICAL_NAME };
      const file = new File([JSON.stringify(bundle)], 'garajim-drive-restore.json', { type: 'application/json' });
      importData({ target: { files: [file], value: 'garajim-drive-restore.json' } });
    }
  };

  window.driveConnect = driveConnect;
  window.driveUploadLocal = driveUploadLocal;
  window.driveOpenBackups = driveOpenBackups;
  window.driveCreateSnapshot = driveCreateSnapshot;
  window.driveDisableSync = driveDisableSync;
  window.driveRestoreFile = restoreDriveFile;
  window.driveSetBackupInterval = configureSchedule;

  // The HTML selects the common interval with setAutoBackupInterval(). This alias is
  // also provided for accessibility and tests which invoke the Drive schedule directly.
  window.addEventListener('pageshow', () => { refreshUI(); });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { initialize(); }, { once: true });
  } else {
    initialize();
  }
})();
