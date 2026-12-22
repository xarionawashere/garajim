// Nearby fuel stations for Open World. Data is sourced from OpenStreetMap via Overpass.
// Classic script: shares ride/vehicles/rideSettings with the existing app.
const RFS_CACHE_KEY = 'garaj_fuel_stations_cache_v1';
const RFS_CACHE_TTL = 15 * 60 * 1000;
const RFS_RADIUS_METERS = 5000;
const RFS_REFRESH_METERS = 1400;
const RFS_REFRESH_MS = 120 * 1000;
const RFS_MIN_REQUEST_GAP = 75 * 1000;
const RFS_OVERPASS_URL = 'https://overpass.private.coffee/api/interpreter';
const rideFuelStationsState = {
  layer: null, records: [], markers: [], recommendation: null, markerById: {},
  controller: null, requestToken: 0, lastRequestAt: 0, lastFetchAt: 0,
  lastLat: null, lastLng: null, cooldownUntil: 0, initialized: false,
  lastRenderedLat: null, lastRenderedLng: null, lastRenderedAt: 0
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
function rideFuelStationsFamilyStatus(tags, family) {
  const t = tags || {};
  if (family === 'electric') {
    if (String(t.amenity || '') === 'charging_station') return 'yes';
    const keys = ['fuel:electricity', 'socket:type2', 'socket:type2_combo', 'socket:ccs', 'socket:chademo', 'socket:type1'];
    if (keys.some(k => rideFuelStationsPositive(t[k]))) return 'yes';
    if (Object.prototype.hasOwnProperty.call(t, 'fuel:electricity') && rideFuelStationsNegative(t['fuel:electricity'])) return 'no';
    return 'unknown';
  }
  if (family === 'petrol') {
    const keys = ['fuel:petrol', 'fuel:gasoline', 'fuel:octane_91', 'fuel:octane_92', 'fuel:octane_95', 'fuel:octane_98', 'fuel:octane_100'];
    if (keys.some(k => rideFuelStationsPositive(t[k]))) return 'yes';
    if (['fuel:petrol', 'fuel:gasoline'].some(k => Object.prototype.hasOwnProperty.call(t, k) && rideFuelStationsNegative(t[k]))) return 'no';
    const octane = ['fuel:octane_91', 'fuel:octane_92', 'fuel:octane_95', 'fuel:octane_98', 'fuel:octane_100'].filter(k => Object.prototype.hasOwnProperty.call(t, k));
    if (octane.length && octane.every(k => rideFuelStationsNegative(t[k]))) return 'no';
    return 'unknown';
  }
  const keysByFamily = {
    diesel: ['fuel:diesel', 'fuel:diesel_b7', 'fuel:diesel_b10', 'fuel:diesel_b20', 'fuel:diesel_b30', 'fuel:diesel_b100'],
    lpg: ['fuel:lpg', 'fuel:autogas'], cng: ['fuel:cng'], hydrogen: ['fuel:hydrogen']
  };
  const keys = keysByFamily[family] || [];
  if (keys.some(k => rideFuelStationsPositive(t[k]))) return 'yes';
  const known = keys.filter(k => Object.prototype.hasOwnProperty.call(t, k));
  if (known.length && known.every(k => rideFuelStationsNegative(t[k]))) return 'no';
  return 'unknown';
}
function rideFuelStationsCompatibility(station) {
  const fuel = rideFuelStationsVehicleFuel();
  if (!fuel) return { status: 'unknown', label: 'Araçta yakıt türü seçilmemiş' };
  const families = rideFuelStationsFamilies(fuel);
  if (!families.length) return { status: 'unknown', label: 'Yakıt uyumu doğrulanamadı' };
  const statuses = families.map(f => rideFuelStationsFamilyStatus(station.tags, f));
  if (statuses.includes('yes')) return { status: 'yes', label: 'Aracına uygun yakıt etiketi var' };
  if (statuses.every(s => s === 'no')) return { status: 'no', label: 'Seçilen yakıt etiketi bulunmuyor' };
  return { status: 'unknown', label: 'Yakıt uyumu doğrulanmadı' };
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
    tags: {
      amenity,
      'fuel:petrol': tags['fuel:petrol'], 'fuel:gasoline': tags['fuel:gasoline'],
      'fuel:octane_91': tags['fuel:octane_91'], 'fuel:octane_92': tags['fuel:octane_92'],
      'fuel:octane_95': tags['fuel:octane_95'], 'fuel:octane_98': tags['fuel:octane_98'], 'fuel:octane_100': tags['fuel:octane_100'],
      'fuel:diesel': tags['fuel:diesel'], 'fuel:diesel_b7': tags['fuel:diesel_b7'], 'fuel:diesel_b10': tags['fuel:diesel_b10'],
      'fuel:diesel_b20': tags['fuel:diesel_b20'], 'fuel:diesel_b30': tags['fuel:diesel_b30'], 'fuel:diesel_b100': tags['fuel:diesel_b100'],
      'fuel:lpg': tags['fuel:lpg'], 'fuel:autogas': tags['fuel:autogas'], 'fuel:cng': tags['fuel:cng'],
      'fuel:hydrogen': tags['fuel:hydrogen'], 'fuel:electricity': tags['fuel:electricity'],
      'socket:type2': tags['socket:type2'], 'socket:type2_combo': tags['socket:type2_combo'],
      'socket:ccs': tags['socket:ccs'], 'socket:chademo': tags['socket:chademo'], 'socket:type1': tags['socket:type1']
    }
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
    if (!enabled || !ride.last) summary.classList.add('hidden');
    else if (rideFuelStationsState.records.length || rideFuelStationsState.lastFetchAt) summary.classList.remove('hidden');
  }
}
function rideFuelStationsToggle() {
  const enabled = !rideFuelStationsEnabled();
  try { rideSaveSettings({ fuelStations: enabled }); } catch (e) {}
  if (!enabled) {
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
  rideFuelStationsEnsureStyles();
  rideFuelStationsEnsureLayer();
  rideFuelStationsState.initialized = true;
  rideFuelStationsState.lastRenderedAt = 0;
  rideFuelStationsRenderUI();
  if (rideFuelStationsEnabled() && ride.last) rideFuelStationsOnGps(ride.last);
}
function rideFuelStationsOnGps(point) {
  if (!point || !Number.isFinite(Number(point.lat)) || !Number.isFinite(Number(point.lng))) return;
  rideFuelStationsRenderUI();
  if (!rideFuelStationsEnabled() || !ride.map || (typeof rideVisible === 'function' && !rideVisible())) return;
  rideFuelStationsEnsureLayer();
  const movedSinceRender = rideFuelStationsState.lastRenderedLat == null ? Infinity : rideFuelStationsPointDistance(point, { lat: rideFuelStationsState.lastRenderedLat, lng: rideFuelStationsState.lastRenderedLng });
  if (rideFuelStationsState.records.length && (movedSinceRender >= 250 || Date.now() - rideFuelStationsState.lastRenderedAt >= 15000)) rideFuelStationsRender();
  rideFuelStationsFetch(point, false);
}
async function rideFuelStationsFetch(point, force) {
  if (!rideFuelStationsEnabled() || !ride.map || !point || (typeof rideVisible === 'function' && !rideVisible())) return;
  const summary = document.getElementById('rideFuelStationsSummary');
  const summaryText = document.getElementById('rideFuelStationsSummaryText');
  if (navigator.onLine === false) {
    if (summary && summaryText) {
      summaryText.textContent = 'Yakındaki istasyonlar için internet bağlantısı gerekli';
      summary.classList.remove('hidden');
    }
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
    rideFuelStationsState.lastFetchAt = now;
    rideFuelStationsState.lastLat = Number(point.lat);
    rideFuelStationsState.lastLng = Number(point.lng);
    rideFuelStationsRender();
    if (now - Number(cached.at) < RFS_CACHE_TTL) return;
  }
  if (rideFuelStationsState.lastRequestAt && now - rideFuelStationsState.lastRequestAt < RFS_MIN_REQUEST_GAP) return;
  rideFuelStationsState.lastRequestAt = now;
  if (summary && summaryText && !rideFuelStationsState.records.length) {
    summaryText.textContent = 'Yakındaki benzinlikler aranıyor…';
    summary.classList.remove('hidden');
  }
  const token = ++rideFuelStationsState.requestToken;
  const controller = new AbortController();
  rideFuelStationsState.controller = controller;
  const timeout = setTimeout(() => controller.abort(), 16000);
  const lat = Number(point.lat), lng = Number(point.lng);
  const around = '(around:' + RFS_RADIUS_METERS + ',' + lat.toFixed(6) + ',' + lng.toFixed(6) + ')';
  const query = '[out:json][timeout:15];(node' + around + '["amenity"~"^(fuel|charging_station)$"];way' + around + '["amenity"~"^(fuel|charging_station)$"];relation' + around + '["amenity"~"^(fuel|charging_station)$"];node' + around + '["fuel:electricity"="yes"];);out center tags;';
  try {
    const response = await fetch(RFS_OVERPASS_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: 'data=' + encodeURIComponent(query), signal: controller.signal
    });
    if (!response.ok) {
      const error = new Error('Overpass HTTP ' + response.status);
      error.status = response.status;
      throw error;
    }
    const data = await response.json();
    if (!data || !Array.isArray(data.elements)) throw new Error('Overpass yanıtı geçersiz');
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
    rideFuelStationsState.lastLat = lat;
    rideFuelStationsState.lastLng = lng;
    rideFuelStationsCacheWrite({ lat, lng }, rideFuelStationsState.records);
    rideFuelStationsRender();
  } catch (error) {
    if (token === rideFuelStationsState.requestToken && rideFuelStationsEnabled()) {
      rideFuelStationsState.cooldownUntil = Date.now() + ((error && (error.status === 429 || error.status === 504)) ? 30000 : 12000);
      if (summary && summaryText && !rideFuelStationsState.records.length) {
        summaryText.textContent = 'Yakındaki istasyonlar şu an alınamadı · tekrar denenecek';
        summary.classList.remove('hidden');
      }
      rideFuelStationsRenderUI();
    }
  } finally {
    clearTimeout(timeout);
    if (rideFuelStationsState.controller === controller) rideFuelStationsState.controller = null;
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
    L.DomEvent.on(routeButton, 'click', function () {
      if (typeof nvRouteTo === 'function') {
        nvRouteTo({ name: station.name, lat: station.lat, lng: station.lng });
      } else if (typeof toast === 'function') {
        toast('Dahili navigasyon şu anda kullanılamıyor; Açık Dünya ekranını yeniden açıp tekrar dene.');
      }
    });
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
    const fuelPrefix = estimate && estimate.status === 'estimated'
      ? (estimate.percent <= 15 ? 'Yakıt çok az · tahmini %' : estimate.percent <= 35 ? 'Yakıt azalıyor · tahmini %' : 'Tahmini yakıt %')
        + Math.round(estimate.percent) + ' · ' : '';
    if (!hasFuelType) message = fuelPrefix + 'Yakında ' + list.length + ' istasyon · öneri için araçta yakıt türünü seç';
    else if (recommendation && recommendation.fuelStatus === 'yes') message = fuelPrefix + 'Öneri: ' + recommendation.name + ' · ' + rideFuelStationsFormatDistance(recommendation.distance);
    else if (recommendation && recommendation.fuelStatus === 'unknown') message = fuelPrefix + 'Yakın seçenek: ' + recommendation.name + ' · yakıt etiketi doğrulanmamış';
    else message = fuelPrefix + 'Yakın istasyonlar var · seçilen yakıt etiketi eşleşmiyor';
    summaryText.textContent = message;
    summary.classList.remove('hidden');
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
