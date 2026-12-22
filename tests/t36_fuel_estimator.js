const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.dirname(process.argv[2]);
const source = fs.readFileSync(path.join(root, 'src/js/fuel-estimator.js'), 'utf8');
const vehicleForm = fs.readFileSync(path.join(root, 'src/views/dialogs.html'), 'utf8');
const garage = fs.readFileSync(path.join(root, 'src/js/garage.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const stations = fs.readFileSync(path.join(root, 'src/js/ride-fuel-stations.js'), 'utf8');
let fails = 0;
function check(ok, name) { console.log((ok ? 'PASS ' : 'FAIL ') + name); if (!ok) fails++; }
const logs = [
 { date:'2026-01-01', km:'1000', liters:'10', full:true },
 { date:'2026-01-10', km:'1300', liters:'9', full:true },
 { date:'2026-01-15', km:'1400', liters:'2', full:false }
];
function run(v, rides, activeRide, stats) {
 const ctx = { console, Date, Math, Number, String, Array, Object, JSON, window:{}, vehicles:[v],
   fuelStats:()=>stats === undefined ? ({avg:3,n:2}) : stats, getVehicleRides:()=>rides || [], ride:activeRide || {running:false,dist:0,vehicleId:v.id},
   localStorage:{getItem:()=>null,setItem:()=>{}}, document:{getElementById:()=>null} };
 vm.createContext(ctx); vm.runInContext(source, ctx);
 return { ctx, result:ctx.window.fuelEstimate(v) };
}
const base={id:'v1',km:'1400',tankLiters:'12',fuelLogs:logs};
let x=run(base,[]);
check(x.result.status==='estimated','Tam depo ve tüketim kaydıyla tahmin üretilir');
check(Math.abs(x.result.distanceKm-100)<0.001,'Kilometre sayacı son tam depo referansından mesafeyi hesaplar');
check(Math.abs(x.result.remainingLiters-11)<0.001,'Kısmi dolumlar tüketimden sonra yakıta eklenir');
check(Math.abs(x.result.percent-(11/12*100))<0.01,'Yüzde depo kapasitesine göre hesaplanır');
check(x.result.rangeKm>0 && x.result.confidence==='medium','Menzil ve güven seviyesi hesaplanır');
const noTank=run({...base,tankLiters:''},[]).result;
check(noTank.status==='unknown' && /depo kapasitesini/.test(noTank.reason),'Depo kapasitesi bilinmiyorsa sahte yüzde gösterilmez');
const noFull=run({...base,fuelLogs:[{km:'1100',liters:'4',full:false}]},[]).result;
check(noFull.status==='unknown','Tam depo referansı yoksa yakıt seviyesi tahmin edilmez');
check(/bir sonraki doldurduğunda/.test(noFull.reason),'Tam depo referansı yoksa kullanıcıdan bilinmeyen litre miktarı istenmez');
check(!x.ctx.window.fuelEstimateMarkup({...base,fuelLogs:[{km:'1100',liters:'4',full:false}]}).includes('Mevcut yakıt seviyesini ayarla'),'Tahmin arayüzünde elle litre girme düğmesi gösterilmez');
check(typeof x.ctx.window.fuelEstimateSetBaseline==='undefined','Manuel ve doğrulanamaz yakıt başlangıcı fonksiyonu kaldırıldı');
const profileFallback=run({...base,fuel:'4.5'},[],undefined,null).result;
check(profileFallback.status==='estimated' && profileFallback.confidence==='low' && profileFallback.consumptionSource==='profile','Kayıt ortalaması yoksa araç profilindeki tüketim düşük güvenle kullanılır');
const rides=[{vehicleId:'v1',date:'2026-01-16',dist:50000,gap:false,incompleteGps:false}];
const gps=run({...base,km:'1450'},rides).result;
check(gps.distanceKm===150 && gps.gpsRideCount===1,'Son yakıt kaydından sonraki GPS sürüşü hesaba katılır');
check(gps.distanceKm!==200,'GPS mesafesi kilometre sayacına zaten yansımışsa iki kez eklenmez');
const timestampedLogs=logs.map((f,i)=>i===2?{...f,recordedAt:'2026-01-15T12:00:00.000Z'}:f);
const live=run({...base,km:'1400',fuelLogs:timestampedLogs},[],{running:true,paused:false,vehicleId:'v1',startedAt:'2026-01-15T13:00:00.000Z',dist:50000,gap:false}).result;
check(live.distanceKm===150,'Yakıt kaydından sonra başlayan canlı GPS sürüşü tahmine eklenir');
const mismatchLogs=[
 {date:'2026-11-27',km:'1000',liters:'50',full:true},
 {date:'2026-12-19',km:'1380',liters:'19.74',full:false}
];
const mismatch={id:'car1',km:'1380',tankLiters:'50',fuelLogs:mismatchLogs};
const corrected=run({...mismatch,fuel:'7'},[],undefined,{avg:18.2,n:1}).result;
check(corrected.status==='estimated' && corrected.consumptionSource==='profile-correction','Kayıt ortalaması depoyu imkânsız biçimde sıfırın altına düşürürse tutarlı profil tüketimi kullanılır');
check(corrected.percent>80 && corrected.remainingLiters>40,'Kısmi dolum, önceki negatif tüketim bakiyesiyle azaltılmaz');
check(corrected.confidence==='low' && corrected.warnings.some(w=>/tutarsız/.test(w)),'Profil düzeltmesi düşük güven ve açıklayıcı uyarı üretir');
const noProfile=run(mismatch,[],undefined,{avg:18.2,n:1}).result;
check(noProfile.status==='estimated' && noProfile.remainingLiters>=19.7,'Profil tüketimi yoksa bile son kısmi dolum negatif yakıt bakiyesine gömülmez');
check(noProfile.confidence==='low' && noProfile.warnings.some(w=>/Eksik dolum/.test(w)),'Tutarsız yakıt defteri düşük güvenle işaretlenir');
check(!/id="fuelFull" checked/.test(vehicleForm) && garage.includes("fuelFull'); if (ff) ff.checked = false"),'Yakıt alımı formu varsayılan olarak kısmi dolum açılır');
const bad=run({...base,km:'900'},[]).result;
check(bad.status==='estimated' && bad.distanceKm>=0,'Kilometre tutarsızlığında negatif mesafe üretilmez');
check(typeof x.ctx.window.fuelEstimateMarkup==='function' && x.ctx.window.fuelEstimateMarkup(base).includes('Tahmini depo doluluğu'),'Araç kartı için tahmin arayüzü üretilir');
check(vehicleForm.includes('id="tankLiters"'),'Araç formu depo kapasitesini litre olarak alır');
check(garage.includes('tankLiters: document.getElementById(\'tankLiters\').value.trim()') && garage.includes('fuelEstimateMarkup(v)'),'Depo kapasitesi kaydedilir ve tahmin araç ekranında gösterilir');
check(index.includes('src/js/fuel-estimator.js') && index.indexOf('src/js/ride-session.js') < index.indexOf('src/js/fuel-estimator.js'),'Tahmin modülü GPS sürüş modülünden sonra yüklenir');
check(stations.includes('typeof fuelEstimate === \'function\'') && stations.includes('Yakıt çok az'),'Yakıt tahmini istasyon önerisi özetine bağlanır');
process.exit(fails ? 1 : 0);
