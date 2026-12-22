// Fuel level estimator: derives an approximate tank state from existing fuel logs,
// odometer checkpoints, and saved GPS rides. No OBD or Android Auto dependency.
(function () {
  'use strict';

  function fuelEstimateNumber(value) {
    if (value == null || String(value).trim() === '') return null;
    const n = Number(String(value).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }

  function fuelEstimate(v, options) {
    options = options || {};
    if (!v || typeof v !== 'object') return { status: 'unknown', reason: 'Araç bilgisi bulunamadı.' };

    const logs = (Array.isArray(v.fuelLogs) ? v.fuelLogs : [])
      .filter(f => f && fuelEstimateNumber(f.km) > 0 && fuelEstimateNumber(f.liters) > 0)
      .slice()
      .sort((a, b) => fuelEstimateNumber(a.km) - fuelEstimateNumber(b.km)
        || String(a.date || '').localeCompare(String(b.date || '')));
    // If no confirmed full-tank reference exists, allow an explicitly user-entered
    // current fuel level. Never infer a full tank from unknown/partial historical logs.
    const manualBaseline = v.fuelEstimateBaseline && fuelEstimateNumber(v.fuelEstimateBaseline.km) >= 0
      && fuelEstimateNumber(v.fuelEstimateBaseline.liters) >= 0
      ? v.fuelEstimateBaseline : null;
    if (manualBaseline) {
      const baselineKm = fuelEstimateNumber(manualBaseline.km);
      for (let i = logs.length - 1; i >= 0; i--) {
        if (fuelEstimateNumber(logs[i].km) <= baselineKm) logs.splice(i, 1);
      }
      logs.unshift({ km: String(baselineKm), liters: String(manualBaseline.liters),
        date: manualBaseline.date || new Date().toISOString().slice(0, 10), full: true, _manualBaseline: true });
    }
    const fullIndex = logs.reduce((idx, f, i) => f.full !== false ? i : idx, -1);
    if (fullIndex < 0) return {
      status: 'unknown',
      reason: 'Geçmişte doğrulanmış tam depo kaydı yok. Mevcut yakıt miktarını bir kez belirleyerek tahmini başlatabilirsin.',
      needsBaseline: true
    };

    const baseline = logs[fullIndex];
    const baseKm = fuelEstimateNumber(baseline.km);
    const capacity = fuelEstimateNumber(v.tankLiters) || fuelEstimateNumber(v.tank);
    const stats = typeof fuelStats === 'function' ? fuelStats(v) : null;
    const recordedConsumption = stats && fuelEstimateNumber(stats.avg);
    const profileConsumption = fuelEstimateNumber(v.fuel);
    let consumption = recordedConsumption > 0 ? recordedConsumption : profileConsumption;
    let consumptionSource = recordedConsumption > 0 ? 'records' : profileConsumption > 0 ? 'profile' : null;
    if (!(capacity > 0) || capacity > 300) {
      return {
        status: 'unknown', reason: 'Tahmini yüzde için araç düzenlemeden depo kapasitesini litre olarak gir.',
        consumption: consumption > 0 ? consumption : null, baselineKm: baseKm,
        baselineDate: baseline.date || null, confidence: 'low', confidenceLabel: 'Düşük'
      };
    }
    if (!(consumption > 0) || consumption > 100) {
      return {
        status: 'unknown', reason: 'Güvenilir tüketim ortalaması için en az iki tam depo arası geçerli kilometre kaydı gerekli.',
        capacity, baselineKm: baseKm, baselineDate: baseline.date || null,
        confidence: 'low', confidenceLabel: 'Düşük'
      };
    }

    const lastLog = logs[logs.length - 1];
    const lastLogKm = fuelEstimateNumber(lastLog.km);
    const vehicleKm = fuelEstimateNumber(v.km != null ? v.km : v.mileage);
    const odoFromBaseline = vehicleKm != null && vehicleKm >= baseKm ? vehicleKm - baseKm : null;
    const odoToLastLog = lastLogKm != null && lastLogKm >= baseKm ? lastLogKm - baseKm : null;

    // GPS drives before the last fuel log are already represented by the odometer
    // checkpoint. Only later calendar days are considered, preventing double counting
    // when a fuel log and ride share the same date but their exact times are unknown.
    let gpsAfterCheckpoint = 0, gpsRideCount = 0, gpsIncomplete = false;
    const checkpointDate = String(lastLog.date || '').slice(0, 10);
    const checkpointAt = lastLog.recordedAt ? Date.parse(lastLog.recordedAt) : NaN;
    try {
      const rides = typeof getVehicleRides === 'function' ? getVehicleRides(v.id) : [];
      (Array.isArray(rides) ? rides : []).forEach(r => {
        if (!r || (r.vehicleId != null && String(r.vehicleId) !== String(v.id))) return;
        const rideDate = String(r.date || '').slice(0, 10);
        const rideAt = Date.parse(r.date || '');
        const distM = fuelEstimateNumber(r.dist);
        const isAfterCheckpoint = Number.isFinite(checkpointAt) && Number.isFinite(rideAt)
          ? rideAt > checkpointAt : !!rideDate && !!checkpointDate && rideDate > checkpointDate;
        if (!isAfterCheckpoint || !(distM > 0)) return;
        gpsAfterCheckpoint += distM / 1000;
        gpsRideCount++;
        if (r.gap || r.incompleteGps) gpsIncomplete = true;
      });
      // Live GPS distance is included only when the current ride started after a timestamped
      // fuel log. Legacy date-only logs cannot establish ordering within the same day.
      try {
        const activeRide = typeof ride !== 'undefined' ? ride : null;
        const activeId = activeRide && (activeRide.vehicleId || localStorage.getItem('garaj_ride_vehicle'));
        const activeStart = activeRide && Date.parse(activeRide.startedAt || '');
        if (activeRide && activeRide.running && !activeRide.paused
            && String(activeId || '') === String(v.id)
            && Number.isFinite(checkpointAt) && Number.isFinite(activeStart)
            && activeStart > checkpointAt && Number(activeRide.dist) > 0) {
          gpsAfterCheckpoint += Number(activeRide.dist) / 1000;
          gpsRideCount++;
          if (activeRide.gap) gpsIncomplete = true;
        }
      } catch (e) {}
    } catch (e) {}

    const gpsDistance = odoToLastLog != null ? odoToLastLog + gpsAfterCheckpoint : gpsAfterCheckpoint;
    const candidates = [odoFromBaseline, gpsDistance].filter(n => n != null && Number.isFinite(n) && n >= 0);
    if (!candidates.length) return {
      status: 'unknown', reason: 'Kilometre sayacı veya GPS sürüş mesafesi henüz doğrulanamadı.',
      capacity, consumption, confidence: 'low', confidenceLabel: 'Düşük'
    };

    // max() compares cumulative distances instead of adding GPS and odometer values.
    // GPS rides after the last fuel checkpoint are added only to that checkpoint's
    // odometer distance, then compared against the current odometer to avoid overlap.
    const distanceKm = Math.max(...candidates);
    const partialLiters = logs.slice(fullIndex + 1)
      .reduce((sum, f) => sum + (fuelEstimateNumber(f.liters) || 0), 0);

    // Replay the tank balance in odometer order. A later refuel must never be
    // reduced by fuel that the previous segment already consumed below zero.
    function replayFuelBalance(rate) {
      let fuel = baseline._manualBaseline ? fuelEstimateNumber(baseline.liters) : capacity;
      let pointKm = baseKm;
      let depletionEvents = 0;
      let capacityClamps = 0;
      for (let i = fullIndex + 1; i < logs.length; i++) {
        const f = logs[i];
        const eventKm = fuelEstimateNumber(f.km);
        if (eventKm == null || eventKm < pointKm) continue;
        fuel -= (eventKm - pointKm) * rate / 100;
        if (fuel < 0) {
          depletionEvents++;
          fuel = 0;
        }
        if (f.full !== false) {
          fuel = capacity;
        } else {
          const added = Math.max(0, fuelEstimateNumber(f.liters) || 0);
          if (fuel + added > capacity) capacityClamps++;
          fuel = Math.min(capacity, fuel + added);
        }
        pointKm = eventKm;
      }
      const modeledDistanceToPoint = Math.max(0, pointKm - baseKm);
      const distanceAfterLastLog = Math.max(0, distanceKm - modeledDistanceToPoint);
      fuel -= distanceAfterLastLog * rate / 100;
      if (fuel < 0) {
        depletionEvents++;
        fuel = 0;
      }
      if (fuel > capacity) {
        capacityClamps++;
        fuel = capacity;
      }
      return { remainingLiters: fuel, depletionEvents, capacityClamps };
    }

    let balance = replayFuelBalance(consumption);
    let usedProfileCorrection = false;
    // If logged consumption makes the tank go negative before a recorded fill,
    // but the vehicle profile's rate yields a physically possible ledger, use
    // the profile rate conservatively and expose low confidence to the user.
    if (balance.depletionEvents > 0 && recordedConsumption > 0
        && profileConsumption > 0 && profileConsumption !== recordedConsumption) {
      const profileBalance = replayFuelBalance(profileConsumption);
      if (profileBalance.depletionEvents < balance.depletionEvents
          && profileBalance.remainingLiters >= balance.remainingLiters) {
        consumption = profileConsumption;
        consumptionSource = 'profile-correction';
        balance = profileBalance;
        usedProfileCorrection = true;
      }
    }

    const remainingLiters = balance.remainingLiters;
    const percent = Math.max(0, Math.min(100, remainingLiters / capacity * 100));
    const rangeKm = Math.max(0, remainingLiters / consumption * 100);

    const odoSinceCheckpoint = vehicleKm != null && lastLogKm != null && vehicleKm >= lastLogKm
      ? vehicleKm - lastLogKm : null;
    const hasOdo = odoFromBaseline != null;
    const gpsOdoComparable = odoSinceCheckpoint != null && odoSinceCheckpoint > 0 && gpsRideCount > 0;
    const gpsOdoConsistent = gpsOdoComparable
      && Math.abs(odoSinceCheckpoint - gpsAfterCheckpoint) <= Math.max(10, odoSinceCheckpoint * 0.25);
    let confidence = 'low', confidenceLabel = 'Düşük';
    if (!balance.depletionEvents && !usedProfileCorrection
        && stats && Number(stats.n) >= 3 && hasOdo && gpsOdoConsistent && !gpsIncomplete) {
      confidence = 'high'; confidenceLabel = 'Yüksek';
    } else if (!balance.depletionEvents && !usedProfileCorrection
        && stats && Number(stats.n) >= 1 && hasOdo && (gpsRideCount === 0 || gpsOdoConsistent)) {
      confidence = 'medium'; confidenceLabel = 'Orta';
    }
    const warnings = [];
    if (balance.depletionEvents) warnings.push('Yakıt kayıtları, bir dolumdan önce depoda bulunandan fazla tüketim gösteriyor. Eksik dolum veya hatalı tüketim ortalaması tahmini bozabilir.');
    if (balance.capacityClamps) warnings.push('Bir kısmi dolum kaydı hesaplanan depo kapasitesini aştı; tahmin depo kapasitesinde sınırlandı.');
    if (usedProfileCorrection) warnings.push('Yakıt kayıtlarındaki tüketim ortalaması tutarsız olduğundan araç profilindeki tüketim değeri kullanıldı; güven düşük.');
    else if (consumptionSource === 'profile') warnings.push('Tüketim ortalaması araç profilindeki manuel değerden alındı; kayıt verisiyle doğrulanmadı.');
    if (gpsIncomplete) warnings.push('GPS sürüş kayıtlarından en az biri eksik.');
    if (!gpsRideCount) warnings.push('Son yakıt kaydından sonra GPS sürüşü kaydedilmemiş; kilometre sayacı esas alındı.');

    return {
      status: 'estimated', capacity, consumption, distanceKm,
      remainingLiters, percent, rangeKm, partialLiters, consumptionSource,
      baselineKm: baseKm, baselineDate: baseline.date || null,
      lastFuelDate: lastLog.date || null, gpsAfterCheckpoint, gpsRideCount,
      odometerDistanceKm: odoFromBaseline, confidence, confidenceLabel, warnings
    };
  }

  function fuelEstimateMarkup(v) {
    const e = fuelEstimate(v);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    if (e.status !== 'estimated') {
      const note = e.reason || 'Yakıt tahmini için yeterli veri yok.';
      const action = e.needsBaseline && v && v.id != null
        ? '<button type="button" class="mt-2 rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-black" onclick="fuelEstimateSetBaseline(\'' + esc(v.id) + '\')">Mevcut yakıt seviyesini ayarla</button>' : '';
      return '<div class="mt-3 rounded-xl border border-white/10 bg-black/30 p-3" role="status">'
        + '<p class="text-xs font-semibold text-slate-300"><i class="fa-solid fa-gauge mr-1.5 text-amber-400"></i>Tahmini depo durumu hesaplanamadı</p>'
        + '<p class="text-[11px] text-slate-500 mt-1">' + esc(note) + '</p>' + action + '</div>';
    }
    const color = e.percent <= 15 ? 'text-red-400' : e.percent <= 35 ? 'text-amber-400' : 'text-emerald-400';
    const bar = e.percent <= 15 ? '#ef4444' : e.percent <= 35 ? '#f59e0b' : '#10b981';
    const warnings = e.warnings && e.warnings.length
      ? '<p class="text-[10px] text-slate-500 mt-2">' + esc(e.warnings.join(' ')) + '</p>' : '';
    return '<div class="mt-3 rounded-xl border border-white/10 bg-black/30 p-3" role="status">'
      + '<div class="flex items-start justify-between gap-2"><div><p class="text-[10px] uppercase text-slate-500">Tahmini depo doluluğu</p>'
      + '<p class="text-2xl font-extrabold ' + color + '">%' + Math.round(e.percent) + '</p></div>'
      + '<div class="text-right"><p class="text-[10px] text-slate-500">Kalan yakıt</p><p class="text-sm font-bold">' + e.remainingLiters.toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' L</p>'
      + '<p class="text-[10px] text-slate-500 mt-1">Menzil ~' + Math.round(e.rangeKm).toLocaleString('tr-TR') + ' km</p></div></div>'
      + '<div class="h-2 rounded-full bg-white/10 overflow-hidden mt-2"><div class="h-full rounded-full" style="width:' + e.percent.toFixed(1) + '%;background:' + bar + '"></div></div>'
      + '<div class="flex items-center justify-between gap-2 mt-2"><p class="text-[10px] text-slate-500">Kayıt + GPS + kilometre sayacı</p>'
      + '<span class="text-[10px] font-semibold ' + (e.confidence === 'high' ? 'text-emerald-400' : e.confidence === 'medium' ? 'text-amber-400' : 'text-red-400') + '">Güven: ' + esc(e.confidenceLabel) + '</span></div>'
      + '<p class="text-[10px] text-slate-600 mt-1">Tüketim ortalaması: ' + e.consumption.toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' L/100 km (' + ((e.consumptionSource === 'profile' || e.consumptionSource === 'profile-correction') ? 'araç profilindeki değer' : 'yakıt kayıtları') + ') · son tam depo: ' + esc(e.baselineDate || 'tarih yok') + '</p>'
      + warnings + '</div>';
  }

  function fuelEstimateSetBaseline(vehicleId) {
    const list = typeof vehicles !== 'undefined' && Array.isArray(vehicles) ? vehicles : [];
    const v = list.find(x => String(x.id) === String(vehicleId));
    if (!v) { alert('Araç bulunamadı.'); return; }
    const capacity = fuelEstimateNumber(v.tankLiters) || fuelEstimateNumber(v.tank);
    if (!(capacity > 0) || capacity > 300) { alert('Önce araç düzenlemeden depo kapasitesini litre olarak gir.'); return; }
    const currentKm = fuelEstimateNumber(v.km != null ? v.km : v.mileage);
    if (!(currentKm > 0)) { alert('Önce aracın güncel kilometre sayacını gir.'); return; }
    const currentLiters = prompt('Depoda şu anda yaklaşık kaç litre yakıt var? (0–' + capacity + ' L)\nBu değer tahmindir; emin değilsen yaklaşık bir değer gir.', '');
    if (currentLiters == null || String(currentLiters).trim() === '') return;
    const liters = fuelEstimateNumber(currentLiters);
    if (liters == null || liters < 0 || liters > capacity) { alert('Litre değeri 0 ile ' + capacity + ' arasında olmalı.'); return; }
    v.fuelEstimateBaseline = { km: currentKm, liters, date: new Date().toISOString().slice(0, 10), source: 'user-estimate' };
    if (typeof persist === 'function') persist();
    if (typeof openDetail === 'function') openDetail(v.id);
  }

  window.fuelEstimate = fuelEstimate;
  window.fuelEstimateMarkup = fuelEstimateMarkup;
  window.fuelEstimateSetBaseline = fuelEstimateSetBaseline;
})();
