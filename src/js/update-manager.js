(function () {
  'use strict';

  var REPO = 'xarionawashere/garajim';
  var RELEASE_API = 'https://api.github.com/repos/' + REPO + '/releases/latest';
  var LAST_CHECK_KEY = 'garajim_update_last_check_v1';
  var CACHE_KEY = 'garajim_update_release_cache_v1';
  var SNOOZE_KEY = 'garajim_update_snooze_v1';
  var CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
  var SNOOZE_MS = 24 * 60 * 60 * 1000;
  var pollTimer = null;
  var modal = null;
  var currentRelease = null;
  var mode = 'ready';
  var awaitingPermission = false;
  var downloadStartedThisSession = false;
  var checkInProgress = false;

  function nativeApi() {
    var api = window.GarajimNative;
    if (!api || typeof api.getInstalledVersion !== 'function' ||
        typeof api.startUpdateDownload !== 'function' ||
        typeof api.getUpdateDownloadStatus !== 'function' ||
        typeof api.installDownloadedUpdate !== 'function') return null;
    return api;
  }
  function safeJson(value, fallback) {
    try { return typeof value === 'string' ? JSON.parse(value) : (value || fallback); }
    catch (error) { return fallback; }
  }
  function normaliseVersion(value) {
    var match = String(value || '').trim().replace(/^v/i, '').match(/^([0-9]+)\.([0-9]+)\.([0-9]+)$/);
    return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
  }
  function compareVersions(left, right) {
    var a = normaliseVersion(left), b = normaliseVersion(right);
    if (!a || !b) return null;
    for (var i = 0; i < 3; i++) {
      if (a[i] > b[i]) return 1;
      if (a[i] < b[i]) return -1;
    }
    return 0;
  }
  function cleanReleaseNotes(value) {
    return String(value || '').replace(/\r/g, '').replace(/\x60{3}[\s\S]*?\x60{3}/g, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
      .replace(/^\s{0,3}#{1,6}\s*/gm, '').replace(/[*_~]/g, '').trim().slice(0, 520);
  }
  function validDownloadUrl(url, tag, fileName) {
    try {
      var parsed = new URL(url);
      return parsed.protocol === 'https:' && parsed.hostname === 'github.com' &&
        parsed.port === '' && parsed.username === '' && parsed.password === '' && parsed.search === '' &&
        parsed.pathname === '/' + REPO + '/releases/download/' + tag + '/' + fileName;
    } catch (error) { return false; }
  }
  function parseAssetDigest(asset) {
    var value = String(asset && asset.digest || '').trim();
    var match = value.match(/^sha256:([a-f0-9]{64})$/i);
    return match ? match[1].toLowerCase() : '';
  }
  async function fetchLatestRelease() {
    var response = await fetch(RELEASE_API, {
      method: 'GET', cache: 'no-store',
      headers: { 'Accept': 'application/vnd.github+json' }
    });
    if (!response.ok) throw new Error('GitHub Release sorgusu başarısız: HTTP ' + response.status);
    var release = await response.json();
    var tag = String(release.tag_name || '');
    var version = tag.replace(/^v/i, '');
    if (!normaliseVersion(version) || release.draft || release.prerelease) throw new Error('Kararlı Release sürümü doğrulanamadı.');
    var fileName = 'Garajim-Telefon-' + tag + '.apk';
    var asset = Array.isArray(release.assets) ? release.assets.find(function (item) {
      return item && item.name === fileName;
    }) : null;
    if (!asset || !validDownloadUrl(asset.browser_download_url, tag, fileName))
      throw new Error('Bu Release içinde güvenilir telefon APK dosyası bulunamadı.');
    var digest = parseAssetDigest(asset);
    if (!digest) throw new Error('GitHub telefon APK dosyası SHA-256 özeti sunmuyor.');
    return {
      tag: tag, version: version, fileName: fileName, url: asset.browser_download_url,
      sha256: digest, notes: cleanReleaseNotes(release.body),
      htmlUrl: String(release.html_url || ''), publishedAt: String(release.published_at || '')
    };
  }
  function isSnoozed(version) {
    var saved = safeJson(localStorage.getItem(SNOOZE_KEY), null);
    return !!(saved && saved.version === version && Number(saved.until || 0) > Date.now());
  }
  function snooze(version) {
    try { localStorage.setItem(SNOOZE_KEY, JSON.stringify({ version: version, until: Date.now() + SNOOZE_MS })); }
    catch (error) {}
  }
  function readNativeDownloadStatus(api) {
    try { return safeJson(api.getUpdateDownloadStatus(), { status: 'idle' }); }
    catch (error) { return { status: 'idle' }; }
  }
  function updateText(id, value) {
    var element = modal && modal.querySelector('#' + id);
    if (element) element.textContent = String(value || '');
  }
  function setProgress(downloaded, total) {
    var percent = total > 0 ? Math.max(0, Math.min(100, Math.round(downloaded * 100 / total))) : 0;
    var bar = modal && modal.querySelector('#garajim-update-progress-bar');
    if (bar) bar.style.width = percent + '%';
    updateText('garajim-update-progress-label', total > 0 ? percent + '% indirildi' : 'İndirme hazırlanıyor…');
  }
  function setMode(nextMode, message) {
    mode = nextMode;
    if (!modal) return;
    var primary = modal.querySelector('#garajim-update-primary');
    var later = modal.querySelector('#garajim-update-later');
    var progress = modal.querySelector('#garajim-update-progress');
    if (progress) progress.hidden = !['downloading', 'verified', 'installer_opened', 'permission_required', 'error-install'].includes(mode);
    if (later) {
      later.hidden = false;
      later.disabled = mode === 'downloading';
      later.textContent = mode === 'downloading' ? 'İndiriliyor…' : 'Daha sonra';
    }
    if (primary) {
      primary.disabled = mode === 'downloading';
      if (mode === 'ready') primary.textContent = 'Güncellemeyi indir';
      else if (mode === 'downloading') primary.textContent = 'İndiriliyor…';
      else if (mode === 'verified') primary.textContent = 'Kurulumu başlat';
      else if (mode === 'permission_required') primary.textContent = 'İzni kontrol et';
      else if (mode === 'installer_opened' || mode === 'error-install') primary.textContent = 'Kurulumu tekrar aç';
      else if (mode === 'error-download') primary.textContent = 'Tekrar dene';
    }
    updateText('garajim-update-message', message || '');
  }
  function closeModal() {
    if (modal && modal.parentNode) modal.parentNode.removeChild(modal);
    modal = null;
  }
  function createModal(release) {
    if (modal) closeModal();
    currentRelease = release;
    var style = document.getElementById('garajim-update-styles');
    if (!style) {
      style = document.createElement('style');
      style.id = 'garajim-update-styles';
      style.textContent = [
        '#garajim-update-overlay{position:fixed;inset:0;z-index:10050;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(0,0,0,.78);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}',
        '#garajim-update-card{width:min(100%,440px);max-height:90dvh;overflow:auto;border:1px solid var(--border,rgba(255,255,255,.12));border-radius:28px;padding:22px;background:var(--bg,#101010);color:var(--text,#f8fafc);box-shadow:0 28px 90px rgba(0,0,0,.52)}',
        '#garajim-update-pill{display:inline-flex;gap:7px;align-items:center;border-radius:999px;padding:6px 10px;background:rgba(var(--accent-rgb,239,68,68),.14);color:var(--accent,#ef4444);font-size:10px;font-weight:800;letter-spacing:.13em;text-transform:uppercase}',
        '#garajim-update-primary{background:linear-gradient(135deg,var(--accent,#ef4444),var(--accent-dark,#dc2626));color:#fff;border:0}',
        '#garajim-update-later{border:1px solid var(--border,rgba(255,255,255,.14));background:rgba(255,255,255,.04);color:var(--text,#f8fafc)}',
        '#garajim-update-primary,#garajim-update-later{min-height:48px;border-radius:15px;padding:12px 14px;font-size:13px;font-weight:750}',
        '#garajim-update-primary:disabled,#garajim-update-later:disabled{opacity:.65}',
        '#garajim-update-progress{height:7px;border-radius:99px;overflow:hidden;background:rgba(148,163,184,.18)}',
        '#garajim-update-progress-bar{height:100%;width:0%;border-radius:99px;background:var(--accent,#ef4444);transition:width .2s ease}',
        '#garajim-update-progress[hidden]{display:none!important}',
        '@media(prefers-reduced-motion:reduce){#garajim-update-progress-bar{transition:none}}'
      ].join('\n');
      document.head.appendChild(style);
    }
    modal = document.createElement('div');
    modal.id = 'garajim-update-overlay';
    modal.innerHTML =
      '<section id="garajim-update-card" role="dialog" aria-modal="true" aria-labelledby="garajim-update-title">' +
        '<div class="flex items-start justify-between gap-3 mb-5">' +
          '<div><div id="garajim-update-pill"><i class="fa-solid fa-sparkles"></i> YENİ SÜRÜM HAZIR</div>' +
          '<h2 id="garajim-update-title" class="text-2xl font-extrabold tracking-tight mt-3">Garajım güncellemesi</h2>' +
          '<p id="garajim-update-subtitle" class="text-sm text-slate-400 mt-1"></p></div>' +
          '<div class="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0" style="background:rgba(var(--accent-rgb,239,68,68),.12);color:var(--accent,#ef4444)"><i class="fa-solid fa-arrow-down-to-line text-lg"></i></div>' +
        '</div>' +
        '<div id="garajim-update-notes" class="text-sm leading-relaxed text-slate-300 whitespace-pre-line mb-4"></div>' +
        '<div id="garajim-update-message" class="text-xs text-slate-400 leading-relaxed mb-3" aria-live="polite"></div>' +
        '<div id="garajim-update-progress" hidden><div id="garajim-update-progress-bar"></div></div>' +
        '<div id="garajim-update-progress-label" class="text-[11px] text-slate-500 mt-2 mb-4"></div>' +
        '<div class="grid grid-cols-2 gap-2 mt-5">' +
          '<button type="button" id="garajim-update-later">Daha sonra</button>' +
          '<button type="button" id="garajim-update-primary">Güncellemeyi indir</button>' +
        '</div>' +
        '<p class="text-[10px] leading-relaxed text-slate-500 mt-4">APK güvenli indirme ve SHA-256 doğrulamasından sonra Android kurulum ekranında açılır. Kurulumu Android onayıyla tamamlarsın.</p>' +
      '</section>';
    document.body.appendChild(modal);
    updateText('garajim-update-subtitle', 'Sürüm ' + release.version + ' · yüklü sürüm ' + nativeApi().getInstalledVersion());
    updateText('garajim-update-notes', release.notes || 'Bu sürüm için yayın notu eklenmemiş.');
    modal.querySelector('#garajim-update-later').addEventListener('click', function () {
      snooze(release.version);
      closeModal();
    });
    modal.querySelector('#garajim-update-primary').addEventListener('click', function () {
      if (mode === 'ready' || mode === 'error-download') startDownload();
      else if (mode === 'verified' || mode === 'permission_required' || mode === 'installer_opened' || mode === 'error-install') reopenInstaller();
    });
    setMode('ready', 'Yeni kararlı sürüm GitHub Releases üzerinden bulundu.');
  }
  function setDownloadReady(message) {
    setProgress(1, 1);
    setMode('verified', message || 'APK indirildi ve SHA-256 özeti doğrulandı.');
  }
  function showInstallResult(result) {
    if (!result || !result.status) {
      setMode('error-install', 'Android kurulum ekranının durumu okunamadı. Tekrar deneyebilirsin.');
      return;
    }
    if (result.status === 'installer_opened') {
      awaitingPermission = false;
      setMode('installer_opened', 'Android kurulum ekranı açıldı. Kurulumu tamamla; iptal ettiysen bu ekrandan yeniden açabilirsin.');
    } else if (result.status === 'permission_required') {
      awaitingPermission = true;
      setMode('permission_required', result.message || 'Android ayarlarından Garajım için uygulama yükleme iznini etkinleştir.');
    } else if (result.status === 'awaiting_user') {
      awaitingPermission = false;
      setMode('installer_opened', 'Kurulum ekranı daha önce açıldı. Kurulumu tamamla veya iptal ettiysen tekrar aç.');
    } else {
      awaitingPermission = false;
      setMode('error-install', result.message || 'Kurulum ekranı açılamadı. Tekrar deneyebilirsin.');
    }
  }
  function reopenInstaller() {
    var api = nativeApi();
    if (!api) return;
    try {
      if (typeof api.resetUpdateInstallerPrompt === 'function') api.resetUpdateInstallerPrompt();
      showInstallResult(safeJson(api.installDownloadedUpdate(), null));
    } catch (error) {
      setMode('error-install', 'Android kurulum ekranı açılamadı. Tekrar deneyebilirsin.');
    }
  }
  function pollDownload() {
    if (pollTimer) window.clearInterval(pollTimer);
    var api = nativeApi();
    if (!api) return;
    function tick() {
      var status = readNativeDownloadStatus(api);
      if (status.status === 'pending' || status.status === 'downloading') {
        setMode('downloading', status.message || 'APK güvenli şekilde indiriliyor…');
        setProgress(Number(status.downloaded || 0), Number(status.total || 0));
        return;
      }
      if (status.status === 'verified') {
        if (pollTimer) window.clearInterval(pollTimer);
        pollTimer = null;
        setDownloadReady('APK indirildi ve SHA-256 özeti doğrulandı.');
        if (downloadStartedThisSession && !isSnoozed(currentRelease.version)) {
          window.setTimeout(function () {
            if (!modal || !currentRelease) return;
            try { showInstallResult(safeJson(api.installDownloadedUpdate(), null)); }
            catch (error) { setMode('error-install', 'Android kurulum ekranı açılamadı.'); }
          }, 350);
        }
        return;
      }
      if (status.status === 'error') {
        if (pollTimer) window.clearInterval(pollTimer);
        pollTimer = null;
        setMode('error-download', status.message || 'İndirme başarısız. Tekrar deneyebilirsin.');
        return;
      }
      if (status.status === 'idle') {
        if (pollTimer) window.clearInterval(pollTimer);
        pollTimer = null;
        setMode('error-download', 'İndirme kaydı bulunamadı. Tekrar deneyebilirsin.');
      }
    }
    tick();
    if (!pollTimer && mode === 'downloading') pollTimer = window.setInterval(tick, 1000);
    else if (pollTimer) pollTimer = window.setInterval(tick, 1000);
  }
  function startDownload() {
    var api = nativeApi();
    if (!api || !currentRelease) return;
    downloadStartedThisSession = true;
    setMode('downloading', 'APK indirme işlemi başlatılıyor…');
    setProgress(0, 0);
    try {
      var response = safeJson(api.startUpdateDownload(currentRelease.url, currentRelease.fileName, currentRelease.sha256), null);
      if (!response || response.status !== 'started') {
        setMode('error-download', response && response.message || 'APK indirme işlemi başlatılamadı.');
        return;
      }
      pollDownload();
    } catch (error) {
      setMode('error-download', 'APK indirme işlemi başlatılamadı. İnternetini kontrol edip tekrar dene.');
    }
  }
  async function getRelease(force) {
    var cached = safeJson(localStorage.getItem(CACHE_KEY), null);
    var lastCheck = Number(localStorage.getItem(LAST_CHECK_KEY) || 0);
    if (!force && cached && Date.now() - lastCheck < CHECK_INTERVAL_MS) return cached;
    try {
      var release = await fetchLatestRelease();
      localStorage.setItem(CACHE_KEY, JSON.stringify(release));
      localStorage.setItem(LAST_CHECK_KEY, String(Date.now()));
      return release;
    } catch (error) {
      if (cached) return cached;
      throw error;
    }
  }
  async function checkForUpdates(force) {
    var api = nativeApi();
    if (!api || checkInProgress || !navigator.onLine) return;
    checkInProgress = true;
    try {
      var installed = String(api.getInstalledVersion() || '');
      if (!normaliseVersion(installed)) return;
      var status = readNativeDownloadStatus(api);
      var hasActiveDownload = status && ['downloading', 'pending', 'verified'].includes(status.status);
      var release = await getRelease(!!force || !!hasActiveDownload);
      if (!release || compareVersions(release.version, installed) <= 0) return;
      if (isSnoozed(release.version)) return;
      createModal(release);
      if (hasActiveDownload && status.version === release.version) {
        if (status.status === 'downloading' || status.status === 'pending') {
          setMode('downloading', 'Önceden başlatılan APK indirmesi devam ediyor…');
          setProgress(Number(status.downloaded || 0), Number(status.total || 0));
          pollDownload();
        } else if (status.status === 'verified') {
          setDownloadReady('Önceden indirilen APK doğrulandı. Kurulumu başlatabilirsin.');
        }
      }
    } catch (error) {
      if (window.console && console.debug) console.debug('[Garajım Update]', error && error.message ? error.message : error);
    } finally { checkInProgress = false; }
  }
  function onVisible() {
    if (!document || document.visibilityState !== 'visible' || !awaitingPermission) return;
    var api = nativeApi();
    try {
      if (api && typeof api.canInstallUnknownApps === 'function' && api.canInstallUnknownApps()) {
        awaitingPermission = false;
        reopenInstaller();
      }
    } catch (error) {}
  }

  var initAttempts = 0;
  function initUpdateManager() {
    if (!nativeApi()) {
      if (initAttempts++ < 10) window.setTimeout(initUpdateManager, 500);
      return;
    }
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    window.garajimCheckForUpdates = function () { return checkForUpdates(true); };
    window.GarajimUpdateInternals = {
      normaliseVersion: normaliseVersion, compareVersions: compareVersions,
      validDownloadUrl: validDownloadUrl, parseAssetDigest: parseAssetDigest
    };
    window.setTimeout(function () { checkForUpdates(false); }, 2600);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUpdateManager, { once: true });
  } else {
    initUpdateManager();
  }
})();