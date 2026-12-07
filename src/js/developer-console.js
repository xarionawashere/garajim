/* Garajım Owner Developer Console.
 * Local owner gate only; no shared credential or network endpoint.
 * Seven taps on the Garajım wordmark opens a PIN gate. PIN verifier is salted and hashed.
 */
(function () {
  'use strict';
  const PREF_HASH = 'garajim_owner_pin_hash_v1';
  const PREF_SALT = 'garajim_owner_pin_salt_v1';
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
          <div id="garajimDevConfirmWrap" class="hidden" style="margin-top:12px"><label for="garajimDevConfirm" style="display:block;font-size:12px;color:#cbd5e1;margin-bottom:7px">PIN'i tekrar gir</label><input id="garajimDevConfirm" type="password" inputmode="numeric" autocomplete="off" maxlength="12" style="width:100%;padding:14px;border-radius:12px;background:#080a0e;color:#fff;border:1px solid #374151;font-size:20px;letter-spacing:.25em" /></div>
          <button id="garajimDevVerify" type="button" style="width:100%;padding:14px;border-radius:13px;margin-top:14px;background:#dc2626;color:white;font-weight:800">Doğrula</button>
        </div>
        <div id="garajimDevPanel" class="hidden" style="display:none">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <button data-dev-action="diagnostics" style="padding:12px;border-radius:12px;background:#222832;color:#e2e8f0">Sistem durumu</button>
            <button data-dev-action="theme" style="padding:12px;border-radius:12px;background:#222832;color:#e2e8f0">Tema değiştir</button>
            <button data-dev-action="achievement" style="padding:12px;border-radius:12px;background:#222832;color:#e2e8f0">Rozet animasyonu</button>
            <button data-dev-action="achievement-lab" style="grid-column:1 / -1;padding:12px;border-radius:12px;background:#302819;color:#fde68a;border:1px solid rgba(251,191,36,.22)">Rozet &amp; DNA test laboratuvarı</button>
            <button data-dev-action="export" style="padding:12px;border-radius:12px;background:#222832;color:#e2e8f0">Tanılama çıktısı</button>
          </div>
          <p style="font-size:11px;color:#64748b;line-height:1.5;margin-top:14px">Deneysel işlemler yerel cihazda çalışır. Bu konsol gerçek sürüş kayıtlarını otomatik değiştirmez.</p>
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
    setMessage(record.hash ? 'Geliştirici konsolunu açmak için kişisel PIN’ini gir.' : 'İlk kullanım: yalnızca bu cihazda saklanacak kişisel PIN’ini oluştur.', false);
    overlay.classList.remove('hidden');
    document.getElementById('garajimDevPin').focus();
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
  }
  async function verifyOrSetPin() {
    const pin = document.getElementById('garajimDevPin').value;
    const record = getPinRecord();
    if (!/^\d{6,12}$/.test(pin)) { setMessage('PIN 6–12 rakam olmalı.', true); return; }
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
        setMessage('PIN oluşturuldu. Konsol açılıyor.', false);
      } else {
        const candidate = await hashPin(pin, record.salt);
        if (candidate.length !== record.hash.length || !constantTimeEqual(candidate, record.hash)) {
          setMessage('PIN yanlış.', true);
          document.getElementById('garajimDevPin').value = '';
          return;
        }
      }
      unlocked = true;
      document.getElementById('garajimDevPinArea').style.display = 'none';
      document.getElementById('garajimDevPanel').classList.remove('hidden');
      document.getElementById('garajimDevPanel').style.display = '';
      setMessage('Sahip erişimi açık. Otomatik olarak 5 dakika sonra kilitlenir.', false);
      lockTimer = setTimeout(lockConsole, 5 * 60 * 1000);
    } catch (error) {
      setMessage(error.message || 'PIN doğrulaması başarısız.', true);
    }
  }
  function constantTimeEqual(a, b) {
    let diff = a.length ^ b.length;
    for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
    return diff === 0;
  }
  function runAction(action) {
    if (!unlocked) { lockConsole(); return; }
    if (action === 'diagnostics') {
      const info = { app: 'Garajım', version: '1.4.8', device: /Android/i.test(navigator.userAgent) ? 'Android' : 'Web', online: navigator.onLine, secureCrypto: !!(window.crypto && window.crypto.subtle), storage: typeof localStorage !== 'undefined', wearBridge: !!(window.Capacitor && window.Capacitor.Plugins) };
      setMessage('Tanılama: ' + JSON.stringify(info), false);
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
    } else if (action === 'export') {
      const info = { timestamp: new Date().toISOString(), userAgent: navigator.userAgent, online: navigator.onLine, localStorageKeys: Object.keys(localStorage).filter(k => !/key|token|secret|password/i.test(k)) };
      const blob = new Blob([JSON.stringify(info, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = 'garajim-diagnostics.json'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage('Tanılama dosyası oluşturuldu; hassas değerler dışa aktarılmadı.', false);
    }
  }
  function attachHiddenGesture() {
    const target = document.getElementById('garajimDeveloperTapTarget');
    if (!target) return;
    target.style.cursor = 'default';
    target.addEventListener('click', () => {
      const now = Date.now();
      if (!tapStartedAt || now - tapStartedAt > TAP_WINDOW_MS) { taps = 0; tapStartedAt = now; }
      taps++;
      if (taps >= REQUIRED_TAPS) { taps = 0; tapStartedAt = 0; openConsole(); }
    });
  }
  document.addEventListener('DOMContentLoaded', attachHiddenGesture);
  window.garajimOpenDeveloperConsole = openConsole;
  window.garajimLockDeveloperConsole = lockConsole;
  window.garajimDeveloperConsoleIsUnlocked = () => unlocked;
})();