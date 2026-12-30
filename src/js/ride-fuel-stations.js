// Nearby fuel stations for Open World. Data is sourced from OpenStreetMap via Overpass.
// Classic script: shares ride/vehicles/rideSettings with the existing app.
const RFS_CACHE_KEY = 'garaj_fuel_stations_cache_v1';
const RFS_CACHE_TTL = 15 * 60 * 1000;
const RFS_RADIUS_METERS = 5000;
const RFS_REFRESH_METERS = 1400;
const RFS_REFRESH_MS = 120 * 1000;
const RFS_MIN_REQUEST_GAP = 75 * 1000;
const RFS_OVERPASS_URL = 'https://overpass.private.coffee/api/interpreter';
const RFS_OVERPASS_FALLBACK_URL = 'https://overpass-api.de/api/interpreter';
const RFS_PANEL_STATE_KEY = 'garaj_fuel_station_panel_state_v1';
const RFS_RETRY_MAX_ATTEMPTS = 2;
const RFS_ENDPOINT_TIMEOUT_MS = 16000;
const rideFuelStationsState = {
  layer: null, records: [], markers: [], recommendation: null, markerById: {},
  controller: null, requestToken: 0, lastRequestAt: 0, lastFetchAt: 0,
  lastLat: null, lastLng: null, cooldownUntil: 0, initialized: false,
  lastRenderedLat: null, lastRenderedLng: null, lastRenderedAt: 0,
  panelOpen: false, dismissedForRide: false, autoOpenedForRide: false,
  activeRideKey: null, lastFuelBand: 'unknown', fuelPercent: null,
  fetching: false, lastError: null, retryTimer: null, retryAttempt: 0
};
function rideFuelStationsEnabled() {
  try { return rideSettings().fuelStations !== false; } catch (e) { return true; }
}
function rideFuelStationsPointDistance(a, b) {
  if (!a || !b || typeof rideHav !== 'function') return Infinity;
  return rideHav({ lat: Number(a.lat), lng: Number(a.lng) }, { lat: Number(b.lat), lng: Number(b.lng) });
}
function rideFuelStationsVehicleFuel() {
  try {
    const id = ride.vehicleId || localStorage.getItem('garaj_ride_vehicle') || currentId || '';
    const v = vehicles.find(x => String(x.id) === String(id));
    return v ? String(v.fuelType || '').trim() : '';
  } catch (e) { return ''; }
}
function rideFuelStationsFamilies(fuel) {
  const f = String(fuel || '').toLocaleLowerCase('tr-TR');
  if (!f) return [];
  if (f.includes('elektr')) return ['electric'];
  if (f.includes('hidrojen')) return ['hydrogen'];
  if (f.includes('cng')) return ['cng'];
  if (f === 'lpg') return ['lpg'];
  if (f.includes('benzin + lpg')) return ['petrol', 'lpg'];
  if (f.includes('motorin') || f.includes('dizel')) return ['diesel'];
  if (f.includes('benzin')) return ['petrol'];
  return [];
}
function rideFuelStationsPositive(value) {
  return /^(yes|true|1|available|designated)$/i.test(String(value || '').trim());
}
function rideFuelStationsNegative(value) {
  return /^(no|false|0|not_available)$/i.test(String(value || '').trim());
}
function rideFuelStationsHasKnownTag(tags, key) {
  if (!tags || !Object.prototype.hasOwnProperty.call(tags, key)) return false;
  const value = tags[key];
  return value !== null && value !== undefined && String(value).trim() !== '';
}
function rideFuelStationsFamilyStatus(tags, family) {
  const t = tags || {};
  if (family === 'electric') {
    if (String(t.amenity || '') === 'charging_station') return 'yes';
    const keys = ['fuel:electricity', 'socket:type2', 'socket:type2_combo', 'socket:ccs', 'socket:chademo', 'socket:type1'];
    if (keys.some(k => rideFuelStationsPositive(t[k]))) return 'yes';
    if (rideFuelStationsHasKnownTag(t, 'fuel:electricity') && rideFuelStationsNegative(t['fuel:electricity'])) return 'no';
    return 'unknown';
  }
  if (family === 'petrol') {
    const keys = ['fuel:petrol', 'fuel:gasoline', 'fuel:octane_91', 'fuel:octane_92', 'fuel:octane_95', 'fuel:octane_98', 'fuel:octane_100'];
    if (keys.some(k => rideFuelStationsPositive(t[k]))) return 'yes';
    if (['fuel:petrol', 'fuel:gasoline'].some(k => rideFuelStationsHasKnownTag(t, k) && rideFuelStationsNegative(t[k]))) return 'no';
    const octane = ['fuel:octane_91', 'fuel:octane_92', 'fuel:octane_95', 'fuel:octane_98', 'fuel:octane_100'].filter(k => rideFuelStationsHasKnownTag(t, k));
    if (octane.length && octane.every(k => rideFuelStationsNegative(t[k]))) return 'no';
    return 'unknown';
  }
  const keysByFamily = {
    diesel: ['fuel:diesel', 'fuel:diesel_b7', 'fuel:diesel_b10', 'fuel:diesel_b20', 'fuel:diesel_b30', 'fuel:diesel_b100'],
    lpg: ['fuel:lpg', 'fuel:autogas'], cng: ['fuel:cng'], hydrogen: ['fuel:hydrogen']
  };
  const keys = keysByFamily[family] || [];
  if (keys.some(k => rideFuelStationsPositive(t[k]))) return 'yes';
  const known = keys.filter(k => rideFuelStationsHasKnownTag(t, k));
  if (known.length && known.every(k => rideFuelStationsNegative(t[k]))) return 'no';
  return 'unknown';
}
function rideFuelStationsCompatibility(station) {
  const fuel = rideFuelStationsVehicleFuel();
  if (!fuel) return { status: 'unknown', label: 'Araçta yakıt türü seçilmemiş' };
  const families = rideFuelStationsFamilies(fuel);
  if (!families.length) return { status: 'unknown', label: 'Yakıt uyumu doğrulanamadı · yakıt türü eşleştirilemiyor' };
  // Vehicle records currently do not store the car's charging connector, so a charger
  // cannot truthfully be marked vehicle-compatible from amenity=charging_station alone.
  if (station && station.amenity === 'charging_station' && !families.includes('electric')) {
    return { status: 'no', label: 'Şarj istasyonu · araç yakıt türüyle eşleşmiyor' };
  }
  if (families.includes('electric')) {
    // Vehicle profiles do not record connector compatibility yet. Do not infer a
    // vehicle-compatible charger from station type or OSM availability tags alone.
    return {
      status: 'unknown',
      label: station && station.amenity === 'charging_station'
        ? 'Şarj var · araç soketi doğrulanmadı'
        : 'Şarj uyumu doğrulanamadı · araç soketi doğrulanmadı'
    };
  }
  const statuses = families.map(f => rideFuelStationsFamilyStatus(station.tags, f));
  if (statuses.includes('yes')) return { status: 'yes', label: 'Aracına uygun yakıt etiketi var' };
  if (statuses.every(s => s === 'no')) return { status: 'no', label: 'Seçilen yakıt etiketi bulunmuyor' };
  if (statuses.every(s => s === 'unknown')) {
    return { status: 'unknown', label: 'Harita verisinde yakıt etiketi yok · uyum doğrulanmadı' };
  }
  return { status: 'unknown', label: 'Yakıt uyumu doğrulanamadı' };
}
const RFS_FUEL_TAG_KEYS = [
  'fuel:petrol', 'fuel:gasoline', 'fuel:octane_91', 'fuel:octane_92', 'fuel:octane_95',
  'fuel:octane_98', 'fuel:octane_100', 'fuel:diesel', 'fuel:diesel_b7', 'fuel:diesel_b10',
  'fuel:diesel_b20', 'fuel:diesel_b30', 'fuel:diesel_b100', 'fuel:lpg', 'fuel:autogas',
  'fuel:cng', 'fuel:hydrogen', 'fuel:electricity', 'socket:type2', 'socket:type2_combo',
  'socket:ccs', 'socket:chademo', 'socket:type1'
];
function rideFuelStationsNormalizeFuelTags(tags, amenity) {
  const normalized = { amenity };
  RFS_FUEL_TAG_KEYS.forEach(key => {
    if (!Object.prototype.hasOwnProperty.call(tags, key)) return;
    const value = tags[key];
    if (value === null || value === undefined || String(value).trim() === '') return;
    normalized[key] = String(value).trim();
  });
  return normalized;
}
function rideFuelStationsNormalizeElement(element) {
  const tags = element && element.tags && typeof element.tags === 'object' ? element.tags : {};
  const center = element && element.center ? element.center : element;
  const lat = Number(center && center.lat), lng = Number(center && (center.lon != null ? center.lon : center.lng));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const amenity = String(tags.amenity || '');
  if (amenity !== 'fuel' && amenity !== 'charging_station' && !tags['fuel:electricity']) return null;
  return {
    id: String(element.type || 'node') + '/' + String(element.id || ''), lat, lng,
    name: String(tags.name || tags.brand || tags.operator || (amenity === 'charging_station' ? 'Şarj istasyonu' : 'Yakıt istasyonu')).slice(0, 120),
    brand: String(tags.brand || '').slice(0, 80), amenity,
    address: {
      neighbourhood: String(tags['addr:neighbourhood'] || '').slice(0, 100),
      suburb: String(tags['addr:suburb'] || '').slice(0, 100),
      district: String(tags['addr:district'] || '').slice(0, 100),
      street: String(tags['addr:street'] || '').slice(0, 100),
      place: String(tags['addr:place'] || '').slice(0, 100),
      city: String(tags['addr:city'] || tags['addr:municipality'] || '').slice(0, 100),
      full: String(tags['addr:full'] || '').slice(0, 160)
    },
    tags: rideFuelStationsNormalizeFuelTags(tags, amenity)
  };
}
function rideFuelStationsCacheRead() {
  try {
    const data = JSON.parse(localStorage.getItem(RFS_CACHE_KEY) || '[]');
    return Array.isArray(data) ? data.filter(x => x && Number(x.at) > 0 && Array.isArray(x.stations)) : [];
  } catch (e) { return []; }
}
function rideFuelStationsCacheFind(point) {
  const now = Date.now();
  const hit = rideFuelStationsCacheRead().filter(x => now - Number(x.at) < RFS_CACHE_TTL)
    .map(x => ({ item: x, distance: rideFuelStationsPointDistance(point, x) }))
    .filter(x => x.distance <= 900).sort((a, b) => b.item.at - a.item.at)[0];
  return hit ? hit.item : null;
}
function rideFuelStationsCacheWrite(point, stations) {
  try {
    const list = rideFuelStationsCacheRead().filter(x => rideFuelStationsPointDistance(point, x) > 700);
    list.unshift({ at: Date.now(), lat: point.lat, lng: point.lng, stations: stations.slice(0, 80) });
    localStorage.setItem(RFS_CACHE_KEY, JSON.stringify(list.slice(0, 8)));
  } catch (e) {}
}
function rideFuelStationsFormatDistance(meters) {
  if (!Number.isFinite(meters)) return '—';
  return meters < 1000 ? Math.max(0, Math.round(meters / 10) * 10) + ' m' : (meters / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' km';
}
function rideFuelStationsEnsureLayer() {
  if (!ride.map || typeof L === 'undefined') return null;
  if (!rideFuelStationsState.layer) rideFuelStationsState.layer = L.layerGroup();
  if (rideFuelStationsEnabled() && !ride.map.hasLayer(rideFuelStationsState.layer)) rideFuelStationsState.layer.addTo(ride.map);
  return rideFuelStationsState.layer;
}
function rideFuelStationsEnsureStyles() {
  if (document.getElementById('rideFuelStationStyles')) return;
  const style = document.createElement('style');
  style.id = 'rideFuelStationStyles';
  style.textContent = '.rfs-map-icon{background:transparent;border:0}.rfs-map-icon span{display:flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:12px;border:1px solid rgba(255,255,255,.22);box-shadow:0 5px 16px rgba(0,0,0,.45);font-size:16px;background:#334155;color:#fff}.rfs-map-icon .rfs-compatible{background:#047857;border-color:#6ee7b7;box-shadow:0 0 0 3px rgba(16,185,129,.22),0 5px 16px rgba(0,0,0,.45)}.rfs-map-icon .rfs-recommended{width:36px;height:36px;border-radius:14px;background:#059669;border:2px solid #a7f3d0;font-size:18px}.rfs-map-icon .rfs-unknown{background:#475569;border-color:#cbd5e1}.rfs-map-icon .rfs-unsuitable{background:#7f1d1d;border-color:#fca5a5}.rfs-popup{min-width:190px;color:#0f172a;font:13px/1.4 system-ui,sans-serif}.rfs-popup strong{display:block;font-size:14px;margin-bottom:5px}.rfs-popup p{margin:3px 0;color:#475569}.rfs-popup .rfs-route{display:block;width:100%;margin-top:8px;padding:9px 10px;border:0;border-radius:9px;background:#059669;color:white;font-weight:700;cursor:pointer}.rfs-popup .rfs-recommend{display:inline-block;margin:0 0 5px;padding:2px 6px;border-radius:5px;background:#d1fae5;color:#065f46;font-size:10px;font-weight:800}';
  document.head.appendChild(style);
}

function rideFuelStationsEnsurePanelState() {
  const rideKey = ride && ride.startedAt ? String(ride.startedAt) : null;
  if (rideKey === rideFuelStationsState.activeRideKey) return;
  rideFuelStationsState.activeRideKey = rideKey;
  rideFuelStationsState.panelOpen = false;
  rideFuelStationsState.dismissedForRide = false;
  rideFuelStationsState.autoOpenedForRide = false;
  rideFuelStationsState.lastFuelBand = 'unknown';
  rideFuelStationsState.fuelPercent = null;
  try {
    const saved = JSON.parse(localStorage.getItem(RFS_PANEL_STATE_KEY) || 'null');
    if (saved && saved.rideKey === rideKey) {
      rideFuelStationsState.panelOpen = saved.panelOpen === true;
      rideFuelStationsState.dismissedForRide = saved.dismissedForRide === true;
      rideFuelStationsState.autoOpenedForRide = saved.autoOpenedForRide === true;
      rideFuelStationsState.lastFuelBand = ['normal', 'low', 'critical', 'unknown'].includes(saved.lastFuelBand) ? saved.lastFuelBand : 'unknown';
      const savedPercent = saved.fuelPercent;
      rideFuelStationsState.fuelPercent = typeof savedPercent === 'number' &&
        Number.isFinite(savedPercent) && savedPercent >= 0 && savedPercent <= 100 ? savedPercent : null;
    }
  } catch (e) {}
}
function rideFuelStationsPersistPanelState() {
  try {
    localStorage.setItem(RFS_PANEL_STATE_KEY, JSON.stringify({
      rideKey: rideFuelStationsState.activeRideKey,
      panelOpen: rideFuelStationsState.panelOpen === true,
      dismissedForRide: rideFuelStationsState.dismissedForRide === true,
      autoOpenedForRide: rideFuelStationsState.autoOpenedForRide === true,
      lastFuelBand: rideFuelStationsState.lastFuelBand || 'unknown',
      fuelPercent: Number.isFinite(rideFuelStationsState.fuelPercent) ? rideFuelStationsState.fuelPercent : null
    }));
  } catch (e) {}
}
function rideFuelStationsGetEstimate() {
  try {
    const id = ride.vehicleId || localStorage.getItem('garaj_ride_vehicle') || currentId || '';
    const vehicle = Array.isArray(vehicles) ? vehicles.find(v => String(v.id) === String(id)) : null;
    return vehicle && typeof fuelEstimate === 'function' ? fuelEstimate(vehicle) : null;
  } catch (e) { return null; }
}
function rideFuelStationsEstimatePercent(estimate) {
  if (!estimate || estimate.status !== 'estimated') return null;
  const raw = estimate.percent;
  if ((typeof raw !== 'number' && typeof raw !== 'string') ||
      (typeof raw === 'string' && raw.trim() === '')) return null;
  const percent = Number(raw);
  return Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : null;
}
function rideFuelStationsEvaluateFuel() {
  rideFuelStationsEnsurePanelState();
  if (!rideFuelStationsEnabled() || !ride || !ride.running || ride.paused || !ride.startedAt) return;
  const percent = rideFuelStationsEstimatePercent(rideFuelStationsGetEstimate());
  if (percent === null) {
    rideFuelStationsState.lastFuelBand = 'unknown';
    rideFuelStationsState.fuelPercent = null;
    rideFuelStationsPersistPanelState();
    return;
  }
  rideFuelStationsState.fuelPercent = percent;
  rideFuelStationsState.lastFuelBand = percent <= 15 ? 'critical' : percent <= 35 ? 'low' : 'normal';
  if (percent <= 35 && !rideFuelStationsState.autoOpenedForRide && !rideFuelStationsState.dismissedForRide) {
    rideFuelStationsState.autoOpenedForRide = true;
    rideFuelStationsState.panelOpen = true;
  }
  rideFuelStationsPersistPanelState();
}
function rideFuelStationsAddressLabel(station) {
  const a = station && station.address || {};
  const values = [a.neighbourhood, a.suburb, a.district, a.place, a.street, a.city, a.full]
    .map(v => String(v || '').trim()).filter(Boolean);
  const unique = [];
  values.forEach(value => {
    if (!unique.some(x => x.toLocaleLowerCase('tr-TR') === value.toLocaleLowerCase('tr-TR'))) unique.push(value);
  });
  return unique.slice(0, 2).join(' · ');
}
function rideFuelStationsErrorMessage(error) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'İnternet bağlantısı yok.';
  if (error && error.code === 'retry_scheduled') return 'İstek aralığı korunuyor; yeniden deneme sıraya alındı.';
  const status = Number(error && error.status);
  if (status === 429) return 'İstasyon servisi yoğun. Biraz sonra tekrar deneyebilirsin.';
  if (status === 503 || status === 504 || (error && error.name === 'AbortError')) return 'İstasyon servisi yanıt vermedi.';
  return 'Yakındaki istasyonlar şu an alınamadı.';
}
function rideFuelStationsScheduleRetry(point) {
  if (rideFuelStationsState.retryTimer || !rideFuelStationsEnabled() ||
      rideFuelStationsState.retryAttempt >= RFS_RETRY_MAX_ATTEMPTS) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const allowedAt = Math.max(rideFuelStationsState.cooldownUntil || 0,
    (rideFuelStationsState.lastRequestAt || 0) + RFS_MIN_REQUEST_GAP);
  const delay = Math.max(1000, Math.min(120000, allowedAt - Date.now()));
  rideFuelStationsState.retryAttempt++;
  rideFuelStationsState.retryTimer = setTimeout(() => {
    rideFuelStationsState.retryTimer = null;
    if (!rideFuelStationsEnabled() || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    if (typeof rideVisible === 'function' && !rideVisible()) return;
    const latest = ride && ride.last ? ride.last : point;
    if (latest && Number.isFinite(Number(latest.lat)) && Number.isFinite(Number(latest.lng))) {
      rideFuelStationsFetch(latest, true);
    }
  }, delay);
}
function rideFuelStationsRetryNow() {
  if (!rideFuelStationsEnabled()) return;
  const point = ride && ride.last;
  if (!point || !Number.isFinite(Number(point.lat)) || !Number.isFinite(Number(point.lng))) {
    if (typeof toast === 'function') toast('Tekrar denemek için GPS konumu bekleniyor.');
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    rideFuelStationsState.lastError = { code: 'offline' };
    rideFuelStationsRenderPanel();
    return;
  }
  if (rideFuelStationsState.controller) {
    if (typeof toast === 'function') toast('İstasyon isteği hâlâ sürüyor.');
    return;
  }
  if (rideFuelStationsState.retryTimer) {
    clearTimeout(rideFuelStationsState.retryTimer);
    rideFuelStationsState.retryTimer = null;
  }
  rideFuelStationsState.retryAttempt = 0;
  const now = Date.now();
  const allowedAt = Math.max(rideFuelStationsState.cooldownUntil || 0,
    (rideFuelStationsState.lastRequestAt || 0) + RFS_MIN_REQUEST_GAP);
  if (allowedAt > now) {
    rideFuelStationsState.lastError = { code: 'retry_scheduled', retryAt: allowedAt };
    rideFuelStationsState.retryTimer = setTimeout(() => {
      rideFuelStationsState.retryTimer = null;
      if (!rideFuelStationsEnabled() || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
      if (typeof rideVisible === 'function' && !rideVisible()) return;
      const latest = ride && ride.last ? ride.last : point;
      if (latest && Number.isFinite(Number(latest.lat)) && Number.isFinite(Number(latest.lng))) {
        rideFuelStationsFetch(latest, true);
      }
    }, allowedAt - now);
    if (typeof toast === 'function') toast('İstek sınırı korunuyor; uygun olduğunda tekrar denenecek.');
    rideFuelStationsRenderPanel();
    return;
  }
  rideFuelStationsState.lastError = null;
  rideFuelStationsFetch(point, true);
}
function rideFuelStationsAppendRetryButton(listNode) {
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'w-full rounded-xl border border-white/10 bg-white/10 px-3 py-2.5 text-xs font-bold text-white';
  retry.textContent = 'Tekrar dene';
  retry.addEventListener('click', rideFuelStationsRetryNow);
  listNode.appendChild(retry);
}
function rideFuelStationsRenderPanelHeader() {
  const status = document.getElementById('rideFuelStationsPanelFuelStatus');
  if (!status) return;
  const estimate = rideFuelStationsGetEstimate();
  const percent = rideFuelStationsEstimatePercent(estimate);
  if (percent !== null) {
    status.textContent = (percent <= 15 ? 'KRİTİK YAKIT · %' : percent <= 35 ? 'YAKIT AZALIYOR · %' : 'TAHMİNİ YAKIT · %') + Math.round(percent);
    status.className = 'mt-1 text-[10px] font-bold tracking-wide ' +
      (percent <= 15 ? 'text-red-300' : percent <= 35 ? 'text-amber-300' : 'text-emerald-300');
  } else {
    status.textContent = 'YAKIT TAHMİNİ HESAPLANAMIYOR';
    status.className = 'mt-1 text-[10px] font-bold tracking-wide text-slate-400';
  }
}
function rideFuelStationsRenderPanel() {
  const panel = document.getElementById('rideFuelStationsPanel');
  const listNode = document.getElementById('rideFuelStationsList');
  if (!panel || !listNode) return;
  const visible = rideFuelStationsEnabled() && rideFuelStationsState.panelOpen;
  panel.classList.toggle('hidden', !visible);
  panel.setAttribute('aria-hidden', visible ? 'false' : 'true');
  if (!visible) return;
  rideFuelStationsRenderPanelHeader();
  listNode.textContent = '';
  if (rideFuelStationsState.lastError && rideFuelStationsState.records.length) {
    const stale = document.createElement('p');
    stale.className = 'rounded-lg border border-amber-300/20 bg-amber-400/10 px-3 py-2 text-[11px] text-amber-100';
    stale.textContent = 'Güncelleme başarısız; son bilinen istasyonlar gösteriliyor. ' +
      rideFuelStationsErrorMessage(rideFuelStationsState.lastError);
    listNode.appendChild(stale);
  }
  const point = ride && ride.last;
  const list = point ? rideFuelStationsSort(point).filter(x => x.fuelStatus !== 'no').slice(0, 5) : [];
  if (!list.length) {
    const message = document.createElement('p');
    message.className = 'px-2 py-4 text-center text-xs leading-relaxed text-slate-300';
    if (rideFuelStationsState.fetching) message.textContent = 'Yakındaki istasyonlar aranıyor…';
    else if (rideFuelStationsState.lastError) message.textContent = rideFuelStationsErrorMessage(rideFuelStationsState.lastError);
    else if (!point) message.textContent = 'İstasyonları listelemek için GPS konumu bekleniyor.';
    else if (rideFuelStationsState.lastFetchAt) message.textContent = '5 km içinde listelenecek istasyon bulunamadı.';
    else message.textContent = 'Yakındaki istasyonlar aranıyor…';
    listNode.appendChild(message);
    if (rideFuelStationsState.lastError) rideFuelStationsAppendRetryButton(listNode);
    return;
  }
  if (rideFuelStationsState.lastError) rideFuelStationsAppendRetryButton(listNode);
  list.forEach(station => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'w-full flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-3 text-left text-white active:bg-white/10';
    row.setAttribute('aria-label', 'İstasyonu seç: ' + station.name + ', yaklaşık ' + rideFuelStationsFormatDistance(station.distance));
    const icon = document.createElement('span');
    icon.className = 'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-400/10 text-lg';
    icon.textContent = station.amenity === 'charging_station' ? '⚡' : '⛽';
    const body = document.createElement('span');
    body.className = 'min-w-0 flex-1';
    const name = document.createElement('span');
    name.className = 'block truncate text-sm font-bold';
    name.textContent = station.name;
    body.appendChild(name);
    const address = rideFuelStationsAddressLabel(station);
    if (address) {
      const addressNode = document.createElement('span');
      addressNode.className = 'mt-0.5 block truncate text-[11px] text-slate-400';
      addressNode.textContent = address;
      body.appendChild(addressNode);
    }
    const compatibility = document.createElement('span');
    compatibility.className = 'mt-0.5 block truncate text-[10px] ' +
      (station.fuelStatus === 'yes' ? 'text-emerald-300' : 'text-amber-200');
    compatibility.textContent = station.fuelLabel;
    body.appendChild(compatibility);
    const distance = document.createElement('span');
    distance.className = 'shrink-0 text-right text-xs font-semibold text-slate-200';
    distance.textContent = '≈ ' + rideFuelStationsFormatDistance(station.distance);
    row.appendChild(icon); row.appendChild(body); row.appendChild(distance);
    row.addEventListener('click', () => rideFuelStationsNavigate(station));
    listNode.appendChild(row);
  });
}
function rideFuelStationsTogglePanel() {
  rideFuelStationsEnsurePanelState();
  if (!rideFuelStationsEnabled()) {
    if (typeof toast === 'function') toast('Yakıt istasyonları Açık Dünya ayarlarından kapalı.');
    return;
  }
  rideFuelStationsState.panelOpen = !rideFuelStationsState.panelOpen;
  if (rideFuelStationsState.panelOpen && !rideFuelStationsState.records.length && ride.last &&
      !rideFuelStationsState.controller) rideFuelStationsFetch(ride.last, false);
  rideFuelStationsPersistPanelState();
  rideFuelStationsRenderPanel();
  rideFuelStationsRenderUI();
}
function rideFuelStationsDismissPanel() {
  rideFuelStationsEnsurePanelState();
  rideFuelStationsState.panelOpen = false;
  rideFuelStationsState.dismissedForRide = !!(ride && ride.startedAt);
  rideFuelStationsPersistPanelState();
  rideFuelStationsRenderUI();
}
function rideFuelStationsNavigate(station) {
  if (!station || !Number.isFinite(Number(station.lat)) || !Number.isFinite(Number(station.lng)) ||
      Math.abs(Number(station.lat)) > 90 || Math.abs(Number(station.lng)) > 180) {
    if (typeof toast === 'function') toast('İstasyonun konumu geçersiz; rota oluşturulamadı.');
    return;
  }
  if (typeof nvRouteTo === 'function') {
    rideFuelStationsState.panelOpen = false;
    rideFuelStationsPersistPanelState();
    rideFuelStationsRenderUI();
    nvRouteTo({ name: station.name, lat: station.lat, lng: station.lng });
  } else if (typeof toast === 'function') {
    toast('Dahili navigasyon şu anda kullanılamıyor; Açık Dünya ekranını yeniden açıp tekrar dene.');
  }
}

function rideFuelStationsRenderUI() {
  const enabled = rideFuelStationsEnabled();
  const mapButton = document.getElementById('rideFuelStationsBtn');
  const settingsButton = document.getElementById('rideFuelStationsSettingsToggle');
  if (mapButton) {
    mapButton.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    mapButton.setAttribute('aria-label', enabled ? 'Yakıt istasyonlarını gizle' : 'Yakıt istasyonlarını göster');
    mapButton.title = enabled ? 'Yakıt istasyonlarını gizle' : 'Yakıt istasyonlarını göster';
    mapButton.classList.toggle('text-emerald-300', enabled);
    mapButton.classList.toggle('border-emerald-400/50', enabled);
  }
  if (settingsButton) {
    settingsButton.textContent = enabled ? 'Açık' : 'Kapalı';
    settingsButton.classList.toggle('active', enabled);
    settingsButton.setAttribute('aria-pressed', enabled ? 'true' : 'false');
  }
  const summary = document.getElementById('rideFuelStationsSummary');
  if (summary) {
    const shouldShow = enabled && !!ride.last && !rideFuelStationsState.panelOpen &&
      (rideFuelStationsState.records.length > 0 || rideFuelStationsState.lastFetchAt > 0 ||
       !!rideFuelStationsState.lastError || rideFuelStationsState.lastFuelBand === 'low' ||
       rideFuelStationsState.lastFuelBand === 'critical');
    summary.classList.toggle('hidden', !shouldShow);
    summary.setAttribute('aria-label', 'Yakındaki istasyon listesini aç');
    summary.title = 'Yakındaki istasyon listesini aç';
  }
  rideFuelStationsRenderPanel();
}
function rideFuelStationsToggle() {
  const enabled = !rideFuelStationsEnabled();
  try { rideSaveSettings({ fuelStations: enabled }); } catch (e) {}
  if (!enabled) {
    if (rideFuelStationsState.retryTimer) { clearTimeout(rideFuelStationsState.retryTimer); rideFuelStationsState.retryTimer = null; }
    rideFuelStationsState.panelOpen = false;
    rideFuelStationsPersistPanelState();
    rideFuelStationsState.requestToken++;
    if (rideFuelStationsState.controller) {
      try { rideFuelStationsState.controller.abort(); } catch (e) {}
      rideFuelStationsState.controller = null;
    }
    if (rideFuelStationsState.layer) {
      try { rideFuelStationsState.layer.clearLayers(); if (ride.map && ride.map.hasLayer(rideFuelStationsState.layer)) ride.map.removeLayer(rideFuelStationsState.layer); } catch (e) {}
    }
    rideFuelStationsState.markers = [];
    rideFuelStationsState.markerById = {};
    rideFuelStationsState.recommendation = null;
    rideFuelStationsState.lastRenderedLat = null;
    rideFuelStationsState.lastRenderedLng = null;
    rideFuelStationsState.lastRenderedAt = 0;
    const summary = document.getElementById('rideFuelStationsSummary');
    if (summary) summary.classList.add('hidden');
  } else if (ride.map) {
    rideFuelStationsEnsureLayer();
    rideFuelStationsState.lastRenderedLat = null;
    rideFuelStationsState.lastRenderedLng = null;
    rideFuelStationsState.lastRenderedAt = 0;
    if (ride.last) rideFuelStationsOnGps(ride.last);
  }
  rideFuelStationsRenderUI();
  try { toast(enabled ? 'Yakın yakıt istasyonları açıldı' : 'Yakın yakıt istasyonları kapatıldı'); } catch (e) {}
}
function rideFuelStationsVehicleChanged() {
  rideFuelStationsState.lastRenderedAt = 0;
  rideFuelStationsRender();
  if (ride.last && rideFuelStationsEnabled()) rideFuelStationsOnGps(ride.last);
}
function rideFuelStationsInit() {
  if (!ride.map) return;
  rideFuelStationsEnsurePanelState();
  rideFuelStationsEnsureStyles();
  rideFuelStationsEnsureLayer();
  rideFuelStationsState.initialized = true;
  rideFuelStationsState.lastRenderedAt = 0;
  rideFuelStationsRenderPanel();
  rideFuelStationsRenderUI();
  if (rideFuelStationsEnabled() && ride.last) rideFuelStationsOnGps(ride.last);
}
function rideFuelStationsOnGps(point) {
  if (!point || !Number.isFinite(Number(point.lat)) || !Number.isFinite(Number(point.lng))) return;
  rideFuelStationsRenderUI();
  if (!rideFuelStationsEnabled() || !ride.map || (typeof rideVisible === 'function' && !rideVisible())) return;
  rideFuelStationsEnsurePanelState();
  rideFuelStationsEvaluateFuel();
  rideFuelStationsRenderPanel();
  rideFuelStationsEnsureLayer();
  const movedSinceRender = rideFuelStationsState.lastRenderedLat == null ? Infinity :
    rideFuelStationsPointDistance(point, { lat: rideFuelStationsState.lastRenderedLat, lng: rideFuelStationsState.lastRenderedLng });
  if (rideFuelStationsState.records.length &&
      (movedSinceRender >= 250 || Date.now() - rideFuelStationsState.lastRenderedAt >= 15000)) rideFuelStationsRender();
  rideFuelStationsFetch(point, false);
}
async function rideFuelStationsFetch(point, force) {
  if (!rideFuelStationsEnabled() || !ride.map || !point || (typeof rideVisible === 'function' && !rideVisible())) return;
  const summary = document.getElementById('rideFuelStationsSummary');
  const summaryText = document.getElementById('rideFuelStationsSummaryText');
  if (navigator.onLine === false) {
    rideFuelStationsState.lastError = { code: 'offline' };
    if (summary && summaryText) summaryText.textContent = 'Yakındaki istasyonlar için internet bağlantısı gerekli';
    rideFuelStationsRenderPanel();
    rideFuelStationsRenderUI();
    return;
  }
  if (Date.now() < rideFuelStationsState.cooldownUntil) return;
  if (rideFuelStationsState.controller) return;
  const now = Date.now();
  const lastPoint = rideFuelStationsState.lastLat == null ? null : { lat: rideFuelStationsState.lastLat, lng: rideFuelStationsState.lastLng };
  const moved = lastPoint ? rideFuelStationsPointDistance(point, lastPoint) : Infinity;
  if (!force && rideFuelStationsState.lastFetchAt && now - rideFuelStationsState.lastFetchAt < RFS_REFRESH_MS && moved < RFS_REFRESH_METERS) return;
  const cached = rideFuelStationsCacheFind(point);
  if (cached && !force) {
    rideFuelStationsState.records = cached.stations;
    rideFuelStationsState.lastError = null;
    rideFuelStationsState.lastFetchAt = now;
    rideFuelStationsState.lastLat = Number(point.lat);
    rideFuelStationsState.lastLng = Number(point.lng);
    rideFuelStationsRender();
    if (now - Number(cached.at) < RFS_CACHE_TTL) return;
  }
  if (rideFuelStationsState.lastRequestAt && now - rideFuelStationsState.lastRequestAt < RFS_MIN_REQUEST_GAP) return;
  rideFuelStationsState.lastRequestAt = now;
  rideFuelStationsState.fetching = true;
  rideFuelStationsState.lastError = null;
  if (summary && summaryText && !rideFuelStationsState.records.length) {
    summaryText.textContent = 'Yakındaki benzinlikler aranıyor…';
    summary.classList.remove('hidden');
  }
  const token = ++rideFuelStationsState.requestToken;
  const controller = new AbortController();
  rideFuelStationsState.controller = controller;
  const timeout = setTimeout(() => controller.abort(), 34000);
  const lat = Number(point.lat), lng = Number(point.lng);
  const around = '(around:' + RFS_RADIUS_METERS + ',' + lat.toFixed(6) + ',' + lng.toFixed(6) + ')';
  const query = '[out:json][timeout:15];(node' + around + '["amenity"~"^(fuel|charging_station)$"];way' + around + '["amenity"~"^(fuel|charging_station)$"];relation' + around + '["amenity"~"^(fuel|charging_station)$"];node' + around + '["fuel:electricity"="yes"];);out center tags;';
  try {
    let data = null, requestError = null;
    for (const endpoint of [RFS_OVERPASS_URL, RFS_OVERPASS_FALLBACK_URL]) {
      const endpointController = new AbortController();
      const abortEndpoint = () => endpointController.abort();
      controller.signal.addEventListener('abort', abortEndpoint, { once: true });
      const endpointTimeout = setTimeout(() => endpointController.abort(), RFS_ENDPOINT_TIMEOUT_MS);
      try {
        const response = await fetch(endpoint, {
          method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
          body: 'data=' + encodeURIComponent(query), signal: endpointController.signal
        });
        if (!response.ok) {
          requestError = new Error('Overpass HTTP ' + response.status);
          requestError.status = response.status;
          continue;
        }
        const payload = await response.json();
        if (!payload || !Array.isArray(payload.elements)) throw new Error('Overpass yanıtı geçersiz');
        data = payload;
        break;
      } catch (error) {
        requestError = error;
        // A timeout limited to this endpoint must not prevent the fallback from running.
        if (controller.signal.aborted) break;
      } finally {
        clearTimeout(endpointTimeout);
        controller.signal.removeEventListener('abort', abortEndpoint);
      }
    }
    if (!data) throw requestError || new Error('Overpass yanıtı alınamadı');
    if (token !== rideFuelStationsState.requestToken || !rideFuelStationsEnabled()) return;
    const normalized = [], seen = new Set();
    for (const element of data.elements) {
      const station = rideFuelStationsNormalizeElement(element);
      if (!station || rideFuelStationsPointDistance(point, station) > RFS_RADIUS_METERS) continue;
      const key = station.lat.toFixed(4) + ',' + station.lng.toFixed(4);
      if (seen.has(key)) continue;
      seen.add(key);
      normalized.push(station);
    }
    normalized.sort((a, b) => rideFuelStationsPointDistance(point, a) - rideFuelStationsPointDistance(point, b));
    rideFuelStationsState.records = normalized.slice(0, 80);
    rideFuelStationsState.lastFetchAt = Date.now();
    rideFuelStationsState.lastError = null;
    rideFuelStationsState.retryAttempt = 0;
    if (rideFuelStationsState.retryTimer) { clearTimeout(rideFuelStationsState.retryTimer); rideFuelStationsState.retryTimer = null; }
    rideFuelStationsState.lastLat = lat;
    rideFuelStationsState.lastLng = lng;
    rideFuelStationsCacheWrite({ lat, lng }, rideFuelStationsState.records);
    rideFuelStationsRender();
  } catch (error) {
    if (token === rideFuelStationsState.requestToken && rideFuelStationsEnabled()) {
      rideFuelStationsState.lastError = error || new Error('İstasyon isteği başarısız');
      rideFuelStationsState.cooldownUntil = Date.now() + ((error && (error.status === 429 || error.status === 504)) ? 30000 : 12000);
      if (summary && summaryText && !rideFuelStationsState.records.length) {
        summaryText.textContent = 'Yakındaki istasyonlar şu an alınamadı · tekrar denenecek';
      }
      rideFuelStationsScheduleRetry(point);
      rideFuelStationsRenderPanel();
      rideFuelStationsRenderUI();
    }
  } finally {
    clearTimeout(timeout);
    rideFuelStationsState.fetching = false;
    if (rideFuelStationsState.controller === controller) rideFuelStationsState.controller = null;
    rideFuelStationsRenderPanel();
    rideFuelStationsRenderUI();
  }
}
function rideFuelStationsSort(point) {
  const rank = { yes: 0, unknown: 1, no: 2 };
  return rideFuelStationsState.records.map(station => {
    const compatibility = rideFuelStationsCompatibility(station);
    return Object.assign({}, station, { distance: rideFuelStationsPointDistance(point, station), fuelStatus: compatibility.status, fuelLabel: compatibility.label });
  }).filter(station => station.distance <= RFS_RADIUS_METERS)
    .sort((a, b) => rank[a.fuelStatus] - rank[b.fuelStatus] || a.distance - b.distance);
}
function rideFuelStationsRender() {
  if (!ride.map || !rideFuelStationsEnabled()) { rideFuelStationsRenderUI(); return; }
  const layer = rideFuelStationsEnsureLayer();
  if (!layer) return;
  layer.clearLayers();
  rideFuelStationsState.markers = [];
  rideFuelStationsState.markerById = {};
  rideFuelStationsState.recommendation = null;
  const point = ride.last;
  if (point) {
    rideFuelStationsState.lastRenderedLat = Number(point.lat);
    rideFuelStationsState.lastRenderedLng = Number(point.lng);
    rideFuelStationsState.lastRenderedAt = Date.now();
  } else {
    rideFuelStationsState.lastRenderedLat = null;
    rideFuelStationsState.lastRenderedLng = null;
    rideFuelStationsState.lastRenderedAt = 0;
  }
  if (!point) { rideFuelStationsRenderUI(); return; }
  if (!rideFuelStationsState.records.length) {
    const emptySummary = document.getElementById('rideFuelStationsSummary');
    const emptyText = document.getElementById('rideFuelStationsSummaryText');
    if (emptySummary && emptyText && rideFuelStationsState.lastFetchAt) {
      emptyText.textContent = '5 km içinde harita verisinde istasyon bulunamadı';
      emptySummary.classList.remove('hidden');
    }
    rideFuelStationsRenderUI();
    return;
  }
  const list = rideFuelStationsSort(point).slice(0, 45);
  const hasFuelType = !!rideFuelStationsVehicleFuel();
  const recommendation = list.find(x => x.fuelStatus === 'yes') || list.find(x => x.fuelStatus === 'unknown') || list[0] || null;
  rideFuelStationsState.recommendation = recommendation;
  list.forEach(station => {
    const isRecommendation = !!recommendation && station.id === recommendation.id;
    const isElectric = station.amenity === 'charging_station';
    const iconClass = station.fuelStatus === 'yes' ? (isRecommendation ? 'rfs-recommended' : 'rfs-compatible')
      : station.fuelStatus === 'no' ? 'rfs-unsuitable' : 'rfs-unknown';
    const marker = L.marker([station.lat, station.lng], {
      icon: L.divIcon({ className: 'rfs-map-icon', html: '<span class="' + iconClass + '">' + (isElectric ? '⚡' : '⛽') + '</span>', iconSize: [36, 36], iconAnchor: [18, 18] }),
      title: station.name, riseOnHover: true, zIndexOffset: isRecommendation ? 900 : 300
    });
    const popup = L.DomUtil.create('div', 'rfs-popup');
    if (isRecommendation && station.fuelStatus === 'yes') {
      const badge = L.DomUtil.create('span', 'rfs-recommend', popup);
      badge.textContent = 'YAKITINA UYGUN ÖNERİ';
    }
    const title = L.DomUtil.create('strong', '', popup);
    title.textContent = station.name;
    const distance = L.DomUtil.create('p', '', popup);
    distance.textContent = 'Uzaklık: ' + rideFuelStationsFormatDistance(station.distance);
    const fuel = L.DomUtil.create('p', '', popup);
    fuel.textContent = station.fuelLabel;
    if (station.brand && station.brand !== station.name) {
      const brand = L.DomUtil.create('p', '', popup);
      brand.textContent = 'Marka: ' + station.brand;
    }
    const routeButton = L.DomUtil.create('button', 'rfs-route', popup);
    routeButton.type = 'button';
    routeButton.textContent = 'Buraya rota oluştur';
    L.DomEvent.disableClickPropagation(popup);
    L.DomEvent.on(routeButton, 'click', function () { rideFuelStationsNavigate(station); });
    marker.bindPopup(popup, { maxWidth: 260 });
    marker.addTo(layer);
    rideFuelStationsState.markers.push(marker);
    rideFuelStationsState.markerById[station.id] = marker;
  });
  const summary = document.getElementById('rideFuelStationsSummary');
  const summaryText = document.getElementById('rideFuelStationsSummaryText');
  if (summary && summaryText && list.length) {
    let message;
    let estimate = null;
    try {
      const id = ride.vehicleId || localStorage.getItem('garaj_ride_vehicle') || currentId || '';
      const vehicle = vehicles.find(v => String(v.id) === String(id));
      if (vehicle && typeof fuelEstimate === 'function') estimate = fuelEstimate(vehicle);
    } catch (e) {}
    const estimatePercent = rideFuelStationsEstimatePercent(estimate);
    const fuelPrefix = estimatePercent !== null
      ? (estimatePercent <= 15 ? 'Yakıt çok az · tahmini %' : estimatePercent <= 35 ? 'Yakıt azalıyor · tahmini %' : 'Tahmini yakıt %')
        + Math.round(estimatePercent) + ' · ' : '';
    if (!hasFuelType) message = fuelPrefix + 'Yakında ' + list.length + ' istasyon · öneri için araçta yakıt türünü seç';
    else if (recommendation && recommendation.fuelStatus === 'yes') message = fuelPrefix + 'Öneri: ' + recommendation.name + ' · ' + rideFuelStationsFormatDistance(recommendation.distance);
    else if (recommendation && recommendation.fuelStatus === 'unknown') message = fuelPrefix + 'Yakın seçenek: ' + recommendation.name + ' · yakıt etiketi doğrulanmamış';
    else message = fuelPrefix + 'Yakın istasyonlar var · seçilen yakıt etiketi eşleşmiyor';
    summaryText.textContent = message;
  } else if (summary) summary.classList.add('hidden');
  rideFuelStationsRenderUI();
}
function rideFuelStationsFocusRecommendation() {
  const station = rideFuelStationsState.recommendation;
  if (!station || !ride.map || !rideFuelStationsEnabled()) return;
  ride.map.setView([station.lat, station.lng], Math.max(ride.map.getZoom(), 15), { animate: true });
  const marker = rideFuelStationsState.markerById[station.id];
  if (marker) marker.openPopup();
}
