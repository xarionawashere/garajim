/* Garajım Owner Developer Console.
 * Local owner gate only; no shared credential or network endpoint.
 * Seven taps on the Garajım wordmark opens a PIN gate. PIN verifier is salted and hashed.
 */
(function () {
  'use strict';
  const PREF_HASH = 'garajim_owner_pin_hash_v1';
  const PREF_SALT = 'garajim_owner_pin_salt_v1';
  const PREF_FAILURES = 'garajim_owner_pin_failures_v1';
  const PREF_LOCK_UNTIL = 'garajim_owner_pin_lock_until_v1';
  const TAP_WINDOW_MS = 4000;
  const REQUIRED_TAPS = 7;
  let taps = 0;
  let tapStartedAt = 0;
  let unlocked = false;
  let lockTimer = null;

  function bytesToHex(bytes) {
    return Array.from(new Uint8Array(bytes)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  async function hashPin(pin, salt) {
    if (!window.crypto || !window.crypto.subtle || !window.TextEncoder) {
      throw new Error('Güvenli PIN doğrulaması bu cihazda desteklenmiyor.');
    }
    const material = await window.crypto.subtle.importKey(
      'raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']
    );
    const bits = await window.crypto.subtle.deriveBits({
      name: 'PBKDF2',
      salt: new TextEncoder().encode(salt),
      iterations: 120000,
      hash: 'SHA-256'
    }, material, 256);
    return bytesToHex(bits);
  }
  function getPinRecord() {
    return { hash: localStorage.getItem(PREF_HASH) || '', salt: localStorage.getItem(PREF_SALT) || '' };
  }
  function setMessage(text, isError) {
    const el = document.getElementById('garajimDevMessage');
    if (el) {
      el.textContent = text || '';
      el.style.color = isError ? '#fca5a5' : '#94a3b8';
    }
  }
  function ensureModal() {
    if (document.getElementById('garajimDevOverlay')) return;
    const overlay = document.createElement('div');
    overlay.id = 'garajimDevOverlay';
    overlay.className = 'hidden fixed inset-0 z-[120] flex items-center justify-center p-4';
    overlay.style.cssText = 'background:rgba(0,0,0,.88);backdrop-filter:blur(14px)';
    overlay.innerHTML = `
      <section role="dialog" aria-modal="true" aria-labelledby="garajimDevTitle" style="width:100%;max-width:420px;background:#101318;border:1px solid rgba(255,255,255,.12);border-radius:24px;padding:20px;color:#f8fafc;box-shadow:0 24px 80px #000">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px">
          <div><div style="font-size:10px;letter-spacing:.18em;color:#f87171;font-weight:800">OWNER ACCESS</div><h2 id="garajimDevTitle" style="font-size:22px;font-weight:800;margin-top:4px">Developer Console</h2></div>
          <button type="button" id="garajimDevClose" aria-label="Kapat" style="width:40px;height:40px;border-radius:12px;background:#222832;color:#fff;font-size:22px">×</button>
        </div>
        <p id="garajimDevMessage" style="font-size:13px;line-height:1.5;color:#94a3b8;margin-bottom:14px">Sahip doğrulaması gerekli.</p>
        <div id="garajimDevPinArea">
          <label for="garajimDevPin" style="display:block;font-size:12px;color:#cbd5e1;margin-bottom:7px">Kişisel PIN (6–12 rakam)</label>
          <input id="garajimDevPin" type="password" inputmode="numeric" autocomplete="off" maxlength="12" style="width:100%;padding:14px;border-radius:12px;background:#080a0e;color:#fff;border:1px solid #374151;font-size:20px;letter-spacing:.25em" />
          <button id="garajimDevBiometricBtn" type="button" class="hidden" style="width:100%;padding:12px;border-radius:12px;margin-top:10px;border:1px solid rgba(103,232,249,.25);background:#10242b;color:#a5f3fc;font-weight:700"><span aria-hidden="true">◎</span> Parmak iziyle aç</button>
          <div id="garajimDevConfirmWrap" class="hidden" style="margin-top:12px"><label for="garajimDevConfirm" style="display:block;font-size:12px;color:#cbd5e1;margin-bottom:7px">PIN'i tekrar gir</label><input id="garajimDevConfirm" type="password" inputmode="numeric" autocomplete="off" maxlength="12" style="width:100%;padding:14px;border-radius:12px;background:#080a0e;color:#fff;border:1px solid #374151;font-size:20px;letter-spacing:.25em" /></div>
          <button id="garajimDevVerify" type="button" style="width:100%;padding:14px;border-radius:13px;margin-top:14px;background:#dc2626;color:white;font-weight:800">Doğrula</button>
        </div>
        <div id="garajimDevPanel" class="hidden" style="display:none">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <button data-dev-action="diagnostics" style="padding:12px;border-radius:12px;background:#222832;color:#e2e8f0">Sistem durumu</button>
            <button data-dev-action="theme" style="padding:12px;border-radius:12px;background:#222832;color:#e2e8f0">Tema değiştir</button>
            <button data-dev-action="achievement" style="padding:12px;border-radius:12px;background:#222832;color:#e2e8f0">Rozet animasyonu</button>
            <button data-dev-action="achievement-lab" style="grid-column:1 / -1;padding:12px;border-radius:12px;background:#302819;color:#fde68a;border:1px solid rgba(251,191,36,.22)">Rozet &amp; DNA test laboratuvarı</button>
            <button data-dev-action="export" style="padding:12px;border-radius:12px;background:#222832;color:#e2e8f0">Tanılama raporu</button>
            <button data-dev-action="device-test" style="grid-column:1 / -1;padding:12px;border-radius:12px;background:#142a32;color:#a5f3fc;border:1px solid rgba(103,232,249,.2)">Telefon–saat tanılama testi</button>
            <button data-dev-action="pin-change-toggle" style="grid-column:1 / -1;padding:12px;border-radius:12px;background:#222832;color:#e2e8f0">Kişisel PIN'i değiştir</button>
            <button data-dev-action="biometric" style="grid-column:1 / -1;padding:12px;border-radius:12px;background:#10242b;color:#a5f3fc;border:1px solid rgba(103,232,249,.2)">Biyometrik erişimi etkinleştir</button>
          </div>
          <pre id="garajimDevOutput" class="hidden" role="status" aria-live="polite" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:220px;overflow:auto;font:11px/1.55 ui-monospace,SFMono-Regular,monospace;background:#080a0e;border:1px solid #252b35;border-radius:12px;padding:12px;margin-top:12px;color:#cbd5e1"></pre>
          <div id="garajimDevChangePin" class="hidden" style="margin-top:12px;border:1px solid rgba(148,163,184,.2);border-radius:14px;padding:12px;background:#0b0e13">
            <div style="font-weight:800;font-size:13px;margin-bottom:10px">PIN güvenliğini güncelle</div>
            <label for="garajimDevCurrentPin" style="display:block;font-size:11px;color:#cbd5e1;margin-bottom:5px">Mevcut PIN</label>
            <input id="garajimDevCurrentPin" type="password" inputmode="numeric" autocomplete="off" maxlength="12" style="width:100%;padding:10px;border-radius:10px;background:#080a0e;color:#fff;border:1px solid #374151;margin-bottom:9px" />
            <label for="garajimDevNewPin" style="display:block;font-size:11px;color:#cbd5e1;margin-bottom:5px">Yeni PIN (6–12 rakam)</label>
            <input id="garajimDevNewPin" type="password" inputmode="numeric" autocomplete="off" maxlength="12" style="width:100%;padding:10px;border-radius:10px;background:#080a0e;color:#fff;border:1px solid #374151;margin-bottom:9px" />
            <label for="garajimDevNewPinConfirm" style="display:block;font-size:11px;color:#cbd5e1;margin-bottom:5px">Yeni PIN'i tekrar gir</label>
            <input id="garajimDevNewPinConfirm" type="password" inputmode="numeric" autocomplete="off" maxlength="12" style="width:100%;padding:10px;border-radius:10px;background:#080a0e;color:#fff;border:1px solid #374151" />
            <div style="display:flex;gap:8px;margin-top:10px">
              <button id="garajimDevSavePin" type="button" style="flex:1;padding:10px;border-radius:10px;background:#dc2626;color:#fff;font-weight:800">PIN'i güncelle</button>
              <button id="garajimDevCancelPin" type="button" style="padding:10px 12px;border-radius:10px;background:#222832;color:#e2e8f0">Vazgeç</button>
            </div>
          </div>
          <p style="font-size:11px;color:#64748b;line-height:1.5;margin-top:14px">Test araçları gerçek rozet, sürüş veya garaj kayıtlarını değiştirmez. PIN yerel saklanır; tekrarlanan yanlış denemeler geçici kilit oluşturur.</p>
          <button id="garajimDevLock" type="button" style="width:100%;padding:12px;border-radius:12px;margin-top:10px;border:1px solid #374151;color:#fca5a5">Konsolu kilitle</button>
        </div>
      </section>`;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', e => { if (e.target === overlay) closeConsole(); });
    document.getElementById('garajimDevClose').addEventListener('click', closeConsole);
    document.getElementById('garajimDevVerify').addEventListener('click', verifyOrSetPin);
    document.getElementById('garajimDevPin').addEventListener('keydown', e => { if (e.key === 'Enter') verifyOrSetPin(); });
    document.getElementById('garajimDevConfirm').addEventListener('keydown', e => { if (e.key === 'Enter') verifyOrSetPin(); });
    document.getElementById('garajimDevLock').addEventListener('click', lockConsole);
    document.getElementById('garajimDevSavePin').addEventListener('click', changeOwnerPin);
    document.getElementById('garajimDevCancelPin').addEventListener('click', () => {
      document.getElementById('garajimDevChangePin').classList.add('hidden');
      ['garajimDevCurrentPin', 'garajimDevNewPin', 'garajimDevNewPinConfirm'].forEach(id => { document.getElementById(id).value = ''; });
    });
    overlay.querySelectorAll('[data-dev-action]').forEach(btn => btn.addEventListener('click', () => runAction(btn.dataset.devAction)));
  }
  function openConsole() {
    ensureModal();
    const overlay = document.getElementById('garajimDevOverlay');
    const record = getPinRecord();
    document.getElementById('garajimDevPinArea').style.display = '';
    document.getElementById('garajimDevPanel').style.display = 'none';
    document.getElementById('garajimDevPanel').classList.add('hidden');
    document.getElementById('garajimDevConfirmWrap').classList.toggle('hidden', !!record.hash);
    document.getElementById('garajimDevVerify').textContent = record.hash ? 'PIN ile aç' : 'PIN oluştur';
    document.getElementById('garajimDevPin').value = '';
    document.getElementById('garajimDevConfirm').value = '';
    const waitMs = pinLockRemainingMs();
    setMessage(waitMs > 0 ? 'Çok fazla yanlış deneme. ' + Math.ceil(waitMs / 1000) + ' saniye sonra tekrar dene.' : (record.hash ? 'Geliştirici konsolunu açmak için kişisel PIN’ini gir.' : 'İlk kullanım: yalnızca bu cihazda saklanacak kişisel PIN’ini oluştur.'), waitMs > 0);
    overlay.classList.remove('hidden');
    syncBiometricActions();
    if (record.hash && devBiometricAvailable() && devBiometricEnabled() && waitMs <= 0) requestDevBiometric();
    else document.getElementById('garajimDevPin').focus();
  }
  function closeConsole() {
    const overlay = document.getElementById('garajimDevOverlay');
    if (overlay) overlay.classList.add('hidden');
    lockConsole();
  }
  function lockConsole() {
    unlocked = false;
    if (typeof window.garajimCloseAchievementTestMenu === "function") window.garajimCloseAchievementTestMenu();
    if (lockTimer) clearTimeout(lockTimer);
    lockTimer = null;
    const panel = document.getElementById('garajimDevPanel');
    const area = document.getElementById('garajimDevPinArea');
    if (panel) { panel.classList.add('hidden'); panel.style.display = 'none'; }
    if (area) area.style.display = '';
    const input = document.getElementById('garajimDevPin');
    if (input) input.value = '';
    const changePanel = document.getElementById('garajimDevChangePin');
    if (changePanel) changePanel.classList.add('hidden');
    ['garajimDevCurrentPin', 'garajimDevNewPin', 'garajimDevNewPinConfirm'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    const output = document.getElementById('garajimDevOutput');
    if (output) { output.classList.add('hidden'); output.textContent = ''; }
  }
  const pendingBiometricTokens = Object.create(null);
  function requestNativeBiometric(purpose, enableOnSuccess) {
    if (!['app-lock', 'developer-console'].includes(purpose)) return false;
    const native = window.GarajimNative;
    if (!native || typeof native.authenticateBiometric !== 'function' || !window.crypto || typeof window.crypto.getRandomValues !== 'function') return false;
    try {
      const bytes = new Uint8Array(16);
      window.crypto.getRandomValues(bytes);
      const token = Array.from(bytes).map(value => value.toString(16).padStart(2, '0')).join('');
      pendingBiometricTokens[purpose] = token;
      native.authenticateBiometric(purpose, !!enableOnSuccess, token);
      return true;
    } catch (error) {
      delete pendingBiometricTokens[purpose];
      return false;
    }
  }
  window.garajimRequestBiometric = requestNativeBiometric;
  let devBiometricEnablePending = false;
  function devBiometricAvailable() {
    const native = window.GarajimNative;
    try { return !!(native && typeof native.isBiometricAvailable === 'function' && native.isBiometricAvailable()); } catch (e) { return false; }
  }
  function devBiometricEnabled() {
    const native = window.GarajimNative;
    try { return !!(native && typeof native.isBiometricEnabled === 'function' && native.isBiometricEnabled('developer-console')); } catch (e) { return false; }
  }
  function syncBiometricActions() {
    const gateButton = document.getElementById('garajimDevBiometricBtn');
    const gateReady = !!getPinRecord().hash && devBiometricAvailable() && devBiometricEnabled();
    if (gateButton) gateButton.classList.toggle('hidden', !gateReady);
    if (gateButton && gateReady && !gateButton.dataset.bound) { gateButton.dataset.bound = 'true'; gateButton.addEventListener('click', requestDevBiometric); }
    const panelButton = document.querySelector('[data-dev-action="biometric"]');
    if (panelButton) {
      panelButton.classList.toggle('hidden', !devBiometricAvailable());
      panelButton.textContent = devBiometricEnabled() ? 'Biyometrik erişimi kapat' : 'Biyometrik erişimi etkinleştir';
    }
  }
  function requestDevBiometric() {
    const native = window.GarajimNative;
    if (!getPinRecord().hash) { setMessage('Önce geliştirici PIN’ini oluştur.', true); return; }
    if (!devBiometricAvailable() || !native || typeof native.authenticateBiometric !== 'function') { setMessage('Bu cihazda kullanılabilir güçlü biyometri bulunamadı; PIN ile devam et.', true); return; }
    if (!requestNativeBiometric('developer-console', false)) { setMessage('Biyometrik doğrulama başlatılamadı; PIN ile devam et.', true); return; }
    setMessage('Android sistem biyometrisi bekleniyor. İptal edersen PIN ile devam edebilirsin.', false);
  }
  function unlockConsoleWithBiometric() {
    if (!getPinRecord().hash) { setMessage('Biyometrik erişim için önce PIN oluşturulmalı.', true); return; }
    unlocked = true;
    const area = document.getElementById('garajimDevPinArea');
    const panel = document.getElementById('garajimDevPanel');
    if (area) area.style.display = 'none';
    if (panel) { panel.classList.remove('hidden'); panel.style.display = ''; }
    setMessage('Biyometrik doğrulama başarılı. Konsol 5 dakika sonra otomatik kilitlenir.', false);
    if (lockTimer) clearTimeout(lockTimer);
    lockTimer = setTimeout(lockConsole, 5 * 60 * 1000);
    syncBiometricActions();
  }
  window.garajimBiometricResult = function (purpose, success, message, requestToken) {
    const expectedToken = pendingBiometricTokens[purpose];
    if (!expectedToken || expectedToken !== requestToken) return;
    delete pendingBiometricTokens[purpose];
    if (purpose === 'app-lock') {
      if (typeof window.garajimHandleAppBiometricResult === 'function') window.garajimHandleAppBiometricResult(!!success, message || '');
      return;
    }
    if (purpose !== 'developer-console') return;
    if (devBiometricEnablePending) {
      devBiometricEnablePending = false;
      syncBiometricActions();
      setMessage(success ? 'Developer Console için biyometrik erişim etkinleştirildi.' : (message || 'Biyometrik erişim etkinleştirilemedi; PIN ile devam et.'), !success);
      return;
    }
    if (success) unlockConsoleWithBiometric();
    else setMessage('Biyometrik doğrulama tamamlanmadı. PIN ile devam edebilirsin.', true);
  };
  function pinLockRemainingMs() {
    return Math.max(0, Number(localStorage.getItem(PREF_LOCK_UNTIL) || 0) - Date.now());
  }
  function clearPinFailures() {
    localStorage.removeItem(PREF_FAILURES);
    localStorage.removeItem(PREF_LOCK_UNTIL);
  }
  function registerPinFailure() {
    const failures = Math.min(20, Math.max(0, Number(localStorage.getItem(PREF_FAILURES) || 0)) + 1);
    localStorage.setItem(PREF_FAILURES, String(failures));
    if (failures >= 3) {
      const delay = Math.min(15 * 60 * 1000, 15000 * Math.pow(2, failures - 3));
      const lockUntil = Date.now() + delay;
      localStorage.setItem(PREF_LOCK_UNTIL, String(lockUntil));
      return delay;
    }
    return 0;
  }
  function pinFailureMessage(delay) {
    return delay > 0 ? 'PIN yanlış. Güvenlik kilidi devrede; ' + Math.ceil(delay / 1000) + ' saniye bekle.' : 'PIN yanlış. Üç yanlış denemeden sonra artan süreli geçici kilit uygulanır.';
  }
  async function verifyOrSetPin() {
    const pin = document.getElementById('garajimDevPin').value;
    const record = getPinRecord();
    const waitMs = pinLockRemainingMs();
    if (waitMs > 0) { setMessage('Çok fazla yanlış deneme. ' + Math.ceil(waitMs / 1000) + ' saniye daha bekle.', true); return; }
    if (!/^\d{6,12}$/.test(pin)) {
      if (record.hash) { const delay = registerPinFailure(); setMessage(pinFailureMessage(delay), true); }
      else setMessage('PIN 6–12 rakam olmalı.', true);
      return;
    }
    try {
      if (!record.hash) {
        const confirmPin = document.getElementById('garajimDevConfirm').value;
        if (pin !== confirmPin) { setMessage('PIN’ler eşleşmiyor.', true); return; }
        const saltBytes = new Uint8Array(16);
        if (!window.crypto || !window.crypto.getRandomValues) throw new Error('Güvenli rastgele sayı üretimi desteklenmiyor.');
        window.crypto.getRandomValues(saltBytes);
        const salt = bytesToHex(saltBytes);
        const hash = await hashPin(pin, salt);
        localStorage.setItem(PREF_SALT, salt);
        localStorage.setItem(PREF_HASH, hash);
        clearPinFailures();
        setMessage('PIN oluşturuldu. Konsol açılıyor.', false);
      } else {
        const candidate = await hashPin(pin, record.salt);
        if (candidate.length !== record.hash.length || !constantTimeEqual(candidate, record.hash)) {
          const delay = registerPinFailure();
          setMessage(pinFailureMessage(delay), true);
          document.getElementById('garajimDevPin').value = '';
          return;
        }
        clearPinFailures();
      }
      unlocked = true;
      document.getElementById('garajimDevPinArea').style.display = 'none';
      document.getElementById('garajimDevPanel').classList.remove('hidden');
      document.getElementById('garajimDevPanel').style.display = '';
      setMessage('Sahip erişimi açık. Otomatik olarak 5 dakika sonra kilitlenir.', false);
      if (lockTimer) clearTimeout(lockTimer);
      lockTimer = setTimeout(lockConsole, 5 * 60 * 1000);
    } catch (error) {
      setMessage(error.message || 'PIN doğrulaması başarısız.', true);
    }
  }

  async function changeOwnerPin() {
    if (!unlocked) { lockConsole(); return; }
    const currentPin = document.getElementById('garajimDevCurrentPin').value;
    const newPin = document.getElementById('garajimDevNewPin').value;
    const confirmPin = document.getElementById('garajimDevNewPinConfirm').value;
    const record = getPinRecord();
    const waitMs = pinLockRemainingMs();
    if (waitMs > 0) { setMessage('Çok fazla yanlış deneme. ' + Math.ceil(waitMs / 1000) + ' saniye daha bekle.', true); return; }
    if (!/^\d{6,12}$/.test(currentPin)) { const delay = registerPinFailure(); setMessage(pinFailureMessage(delay), true); return; }
    if (!/^\d{6,12}$/.test(newPin)) { setMessage('Yeni PIN 6–12 rakam olmalı.', true); return; }
    if (newPin !== confirmPin) { setMessage('Yeni PIN girişleri eşleşmiyor.', true); return; }
    try {
      const currentHash = await hashPin(currentPin, record.salt);
      if (!record.hash || currentHash.length !== record.hash.length || !constantTimeEqual(currentHash, record.hash)) {
        const delay = registerPinFailure();
        document.getElementById('garajimDevCurrentPin').value = '';
        setMessage(pinFailureMessage(delay), true);
        return;
      }
      const saltBytes = new Uint8Array(16);
      if (!window.crypto || !window.crypto.getRandomValues) throw new Error('Güvenli rastgele sayı üretimi desteklenmiyor.');
      window.crypto.getRandomValues(saltBytes);
      const newSalt = bytesToHex(saltBytes);
      const newHash = await hashPin(newPin, newSalt);
      localStorage.setItem(PREF_SALT, newSalt);
      localStorage.setItem(PREF_HASH, newHash);
      clearPinFailures();
      ['garajimDevCurrentPin', 'garajimDevNewPin', 'garajimDevNewPinConfirm'].forEach(id => { document.getElementById(id).value = ''; });
      document.getElementById('garajimDevChangePin').classList.add('hidden');
      setMessage('PIN başarıyla değiştirildi. Yeni PIN yalnızca bu cihazda geçerlidir.', false);
    } catch (error) { setMessage(error.message || 'PIN değiştirilemedi.', true); }
  }
  function constantTimeEqual(a, b) {
    let diff = a.length ^ b.length;
    for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
    return diff === 0;
  }
  function currentWearLink() {
    const native = window.GarajimNative;
    if (!native || typeof native.getWearStatus !== 'function') return { bridgeAvailable: !!native, connected: null, name: '', status: 'bridge-unavailable' };
    try {
      const raw = native.getWearStatus();
      const status = typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {});
      return { bridgeAvailable: true, connected: !!status.connected, name: String(status.name || ''), status: status.connected ? 'connected' : 'disconnected' };
    } catch (error) { return { bridgeAvailable: true, connected: null, name: '', status: 'status-read-failed' }; }
  }
  async function collectDiagnostics() {
    let gpsPermission = 'bilinmiyor';
    try {
      if (!navigator.geolocation) gpsPermission = 'desteklenmiyor';
      else if (navigator.permissions && typeof navigator.permissions.query === 'function') gpsPermission = (await navigator.permissions.query({ name: 'geolocation' })).state;
      else gpsPermission = 'izin API’si yok';
    } catch (error) { gpsPermission = 'erişim bilgisi okunamadı'; }
    let battery = { available: false, levelPercent: null, charging: null };
    try {
      if (typeof navigator.getBattery === 'function') {
        const b = await navigator.getBattery();
        battery = { available: true, levelPercent: Math.round(b.level * 100), charging: !!b.charging };
      }
    } catch (error) { battery = { available: false, levelPercent: null, charging: null }; }
    let rideState = 'bilinmiyor';
    try { if (typeof ride !== 'undefined') rideState = ride.running ? (ride.paused ? 'duraklatıldı' : 'aktif') : 'boşta'; } catch (error) {}
    let storageAvailable = false;
    try { storageAvailable = typeof localStorage !== 'undefined' && localStorage.length >= 0; } catch (error) {}
    const wear = currentWearLink();
    return {
      timestamp: new Date().toISOString(),
      app: 'Garajım',
      version: '1.4.8',
      device: /Android/i.test(navigator.userAgent) ? 'Android' : (/iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'iOS' : 'Web'),
      networkOnline: !!navigator.onLine,
      security: { pinConfigured: !!getPinRecord().hash, secureCryptoAvailable: !!(window.crypto && window.crypto.subtle), failedAttempts: Number(localStorage.getItem(PREF_FAILURES) || 0), lockSecondsRemaining: Math.ceil(pinLockRemainingMs() / 1000) },
      gps: { geolocationAvailable: !!navigator.geolocation, permission: gpsPermission },
      wearable: { bridgeAvailable: wear.bridgeAvailable, connected: wear.connected, name: wear.name, status: wear.status, sendStateAvailable: !!(window.GarajimNative && typeof window.GarajimNative.pushWearState === 'function') },
      ride: { state: rideState },
      battery: battery,
      storage: { localStorageAvailable: storageAvailable }
    };
  }
  function showDiagnosticOutput(data) {
    const output = document.getElementById('garajimDevOutput');
    if (!output) return;
    output.textContent = JSON.stringify(data, null, 2);
    output.classList.remove('hidden');
  }
  function runAction(action) {
    if (!unlocked) { lockConsole(); return; }
    if (action === 'diagnostics') {
      setMessage('Sistem bilgileri okunuyor…', false);
      collectDiagnostics().then(info => { if (!unlocked) return; showDiagnosticOutput(info); setMessage('Canlı durum paneli güncellendi. Konum koordinatları rapora alınmaz.', false); }).catch(() => setMessage('Tanılama bilgileri okunamadı.', true));
    } else if (action === 'theme') {
      const packs = ['dark-red', 'gunmetal', 'gold', 'carbon-orange', 'ocean', 'forest', 'royal', 'neon-mint'];
      const current = localStorage.getItem('garaj_pack') || 'dark-red';
      const next = packs[(packs.indexOf(current) + 1) % packs.length];
      localStorage.setItem('garaj_pack', next);
      setMessage('Tema ' + next + ' olarak seçildi. Uygulama görünümünü yenilemek için sayfa yenileniyor.', false);
      setTimeout(() => location.reload(), 700);
    } else if (action === 'achievement') {
      if (typeof window.garajimTestAchievementCelebration === 'function') {
        window.garajimTestAchievementCelebration('rare', 'both');
        setMessage('Deneme rozet kutlaması tetiklendi; kalıcı başarı kaydı oluşturulmamalı.', false);
      } else setMessage('Rozet test komutu bu sürümde bulunamadı.', true);
    } else if (action === 'achievement-lab') {
      const openLab = window.garajimOpenAchievementTestMenu;
      const opened = typeof openLab === 'function' && openLab() === true;
      setMessage(opened ? 'Rozet ve DNA test laboratuvarı açıldı.' : 'Laboratuvar açılamadı. Developer Console PIN oturumunu doğrula.', !opened);
    } else if (action === 'device-test') {
      const native = window.GarajimNative;
      let stateSent = false;
      try {
        if (native && typeof native.pushWearLink === 'function') native.pushWearLink(true, 'owner-console-diagnostic');
        if (typeof rideWearPush === 'function') { rideWearPush(); stateSent = !!(native && typeof native.pushWearState === 'function'); }
      } catch (error) {}
      let badgeResult = null;
      try { if (typeof window.garajimTestAchievementCelebration === 'function') badgeResult = window.garajimTestAchievementCelebration('rare', 'both'); } catch (error) {}
      collectDiagnostics().then(info => {
        if (!unlocked) return;
        showDiagnosticOutput({ test: 'Telefon–saat tanılama', stateSyncRequested: stateSent, badgeTest: badgeResult ? { mode: badgeResult.mode, watchSendStarted: !!badgeResult.wearCallStarted, persistentAchievementCreated: !!badgeResult.persistentAchievementCreated } : { available: false }, deliveryConfirmed: false, note: 'Bu test gönderme çağrısını ve yerel bağlantı bilgisini gösterir; saatte gerçek teslimi ayrıca kontrol etmelisin.', diagnostics: info });
        setMessage(stateSent || (badgeResult && badgeResult.wearCallStarted) ? 'Test çağrıları başlatıldı. Sonuçlar panelde; saat tarafındaki gerçek teslimi kontrol et.' : 'Yerel Wear OS köprüsü bulunamadı. Telefonun native APK sürümünü ve saat eşleştirmesini kontrol et.', !(stateSent || (badgeResult && badgeResult.wearCallStarted)));
      }).catch(() => setMessage('Cihaz tanılama testi tamamlanamadı.', true));
    } else if (action === 'biometric') {
      const native = window.GarajimNative;
      if (!getPinRecord().hash) { setMessage('Önce geliştirici PIN’ini oluştur.', true); return; }
      if (!devBiometricAvailable() || !native || typeof native.disableBiometric !== 'function') { setMessage('Bu cihazda kullanılabilir güçlü biyometri bulunamadı; PIN ile devam et.', true); return; }
      if (devBiometricEnabled()) {
        try { native.disableBiometric('developer-console'); syncBiometricActions(); setMessage('Developer Console biyometrisi kapatıldı. PIN ile giriş çalışmaya devam eder.', false); }
        catch (error) { setMessage('Biyometrik erişim kapatılamadı.', true); }
      } else {
        devBiometricEnablePending = true;
        if (!requestNativeBiometric('developer-console', true)) { devBiometricEnablePending = false; setMessage('Biyometrik doğrulama başlatılamadı; PIN ile devam et.', true); }
        else setMessage('Etkinleştirmek için Android sistem biyometrisini doğrula.', false);
      }
    } else if (action === 'pin-change-toggle') {
      const panel = document.getElementById('garajimDevChangePin');
      if (panel) { panel.classList.toggle('hidden'); if (!panel.classList.contains('hidden')) document.getElementById('garajimDevCurrentPin').focus(); }
    } else if (action === 'biometric') {
      const native = window.GarajimNative;
      if (!devBiometricAvailable() || !native) { setMessage('Bu cihazda kullanılabilir güçlü biyometri bulunamadı.', true); return; }
      if (devBiometricEnabled()) {
        native.disableBiometric('developer-console');
        syncBiometricActions();
        setMessage('Developer Console biyometrisi kapatıldı. PIN ile giriş çalışmaya devam eder.', false);
      } else {
        devBiometricEnablePending = true;
        setMessage('Biyometrik erişimi açmak için Android sistem doğrulamasını tamamla.', false);
        if (!requestNativeBiometric('developer-console', true)) {
          devBiometricEnablePending = false;
          setMessage('Biyometrik doğrulama başlatılamadı; PIN ile devam edebilirsin.', true);
        }
      }
    } else if (action === 'export') {
      collectDiagnostics().then(info => {
        if (!unlocked) return;
        const safeReport = { reportType: 'garajim-owner-diagnostics', generatedAt: new Date().toISOString(), diagnostics: info, privacy: { gpsCoordinatesIncluded: false, localStorageValuesIncluded: false, localStorageKeysIncluded: false, pinMaterialIncluded: false } };
        const blob = new Blob([JSON.stringify(safeReport, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url; a.download = 'garajim-diagnostics.json'; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showDiagnosticOutput(safeReport);
        setMessage('Güvenli tanılama raporu oluşturuldu. PIN, depolama anahtarları/değerleri ve koordinatlar dışa aktarılmadı.', false);
      }).catch(() => setMessage('Tanılama raporu oluşturulamadı.', true));
    }
  }
  function attachHiddenGesture() {
    function bindTarget(target) {
      if (!target || target.dataset.devGestureBound === 'true') return;
      target.dataset.devGestureBound = 'true';
      let localTaps = 0;
      let localStart = 0;
      target.addEventListener('click', () => {
        const now = Date.now();
        if (!localStart || now - localStart > TAP_WINDOW_MS) { localTaps = 0; localStart = now; }
        localTaps++;
        if (localTaps >= REQUIRED_TAPS) { localTaps = 0; localStart = 0; openConsole(); }
      });
    }
    bindTarget(document.getElementById('garajimDeveloperTapTarget'));
    const achievementTitle = document.querySelector('#achievementModal .ach-topbar h3[aria-label="Rozetlerim"]');
    bindTarget(achievementTitle);
  }  document.addEventListener('DOMContentLoaded', attachHiddenGesture);
  window.garajimOpenDeveloperConsole = openConsole;
  window.garajimLockDeveloperConsole = lockConsole;
  window.garajimDeveloperConsoleIsUnlocked = () => unlocked;
})();