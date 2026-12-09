// Open-world weather overlay regression checks.
const fs = require('fs');
const path = require('path');
const root = path.dirname(process.argv[2]);
const { readIndexWithAppSource } = require('./helpers/read-app-source');
const html = readIndexWithAppSource(root);
const ride = fs.readFileSync(path.join(root, 'src/js/ride-session.js'), 'utf8');
const settings = fs.readFileSync(path.join(root, 'src/js/settings.js'), 'utf8');
let failures = 0;
function check(ok, name) { console.log((ok ? 'PASS ' : 'FAIL ') + name); if (!ok) failures++; }

check(/id="rideWeatherFx"[^>]*z-\[450\]/.test(html),
  'Yağmur/kar canvas katmanı Leaflet harita karolarının üstünde çizilir');
check(/rideWeatherChip/.test(html) && /z-\[520\]/.test(html),
  'Hava durumu göstergesi harita efektinin üstünde görünür');
check(/weather:\s*\{[^}]*enabled:\s*true/s.test(settings),
  'Açık dünya hava durumu efektleri varsayılan olarak etkin');
check(/current=weather_code,temperature_2m,precipitation/.test(ride)
  && /rideWeatherModeFromCode\(code\)/.test(ride)
  && /rideWeatherApply\(mode, cur\.temperature_2m, code\)/.test(ride),
  'Bölgenin güncel hava kodu yağmur/kar efektine dönüştürülür');

check(/ride\.weather\.fetching = true/.test(ride)
  && /ride\.weather\.fetching = false/.test(ride)
  && /ride\.weather\.lastFetch = Date\.now\(\)/.test(ride)
  && /Başarısız istek önbelleğe alınmaz/.test(ride),
  'Geçici ağ hatasından sonra hava durumu yeniden denenebilir');

process.exit(failures ? 1 : 0);
