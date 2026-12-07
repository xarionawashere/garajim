const fs = require('fs');
const path = require('path');
const root = path.dirname(process.argv[2] || path.join(__dirname, '..', 'index.html'));
const { readIndexWithAppSource } = require('./helpers/read-app-source');
const html = readIndexWithAppSource(root);
const dev = fs.readFileSync(path.join(root, 'src', 'js', 'developer-console.js'), 'utf8');
const ok = (condition, message) => { console.log((condition ? 'PASS ' : 'FAIL ') + message); if (!condition) process.exitCode = 1; };

ok(/id="achievementTestModal"[^>]*class="[^"]*hidden/.test(html), 'rozet ve DNA laboratuvari baslangicta kapali');
ok(/Rozetlerim<\/h3>/.test(html) && !/onclick="achievementHiddenTestTap\(event\)"/.test(html), 'Rozetlerim başlığı ikinci bir test menüsü açmıyor');
ok(/achievementModal \.ach-topbar h3\[aria-label="Rozetlerim"\]/.test(dev) && /REQUIRED_TAPS = 7/.test(dev), 'Rozetlerim başlığındaki 7 dokunuş aynı Developer Console PIN kapısına gidiyor');
ok(!/achievementHiddenTestTapCount|function achievementHiddenTestTap/.test(html), 'ayrı rozet test menüsü giriş işlevi bulunmuyor');
ok(/function achievementOpenTestMenu\(\)\{[\s\S]{0,650}garajimDeveloperConsoleIsUnlocked/.test(html), 'laboratuvar acilisi Developer Console PIN oturumunu dogruluyor');
ok(/function achievementRunCelebrationTest\(target\)\{[\s\S]{0,650}garajimDeveloperConsoleIsUnlocked/.test(html), 'kutlama testi dogrudan cagrildiginda da PIN oturumu araniyor');
ok(/window\.garajimOpenAchievementTestMenu=achievementOpenTestMenu/.test(html) && /window\.garajimCloseAchievementTestMenu=achievementCloseTestMenu/.test(html), 'laboratuvar mevcut test yardimcilarini koruyor');
ok(/data-dev-action="achievement-lab"/.test(dev) && /window\.garajimOpenAchievementTestMenu/.test(dev), 'laboratuvar tek giris olarak Developer Console icine eklendi');
ok(/window\.garajimDeveloperConsoleIsUnlocked\s*=\s*\(\)\s*=>\s*unlocked/.test(dev) && /setTimeout\(lockConsole, 5 \* 60 \* 1000\)/.test(dev), 'laboratuvar erisimi konsol oturumuna bagli ve otomatik kilit korunuyor');
ok(/window\.garajimTestAchievementCelebration=function\(rarity,target\)/.test(html), 'kutlama testi icin mevcut yardimci komut korunuyor');
ok(/achievementRunCelebrationTest\('both'\)/.test(html) && /achievementRunCelebrationTest\('watch'\)/.test(html) && /achievementRunCelebrationTest\('phone'\)/.test(html), 'telefon+saat ve tek cihaz kutlama testleri mevcut');
ok(/achievementSendWearCelebrations\(\[badge\]\)/.test(html), 'saat testi yerel Wear OS koprusunu kullaniyor');

const start = html.indexOf('  function achievementBuildTestBadge(rarity)');
const end = html.indexOf('\n  // Rozet test araçları Developer Console oturumu üzerinden açılır.', start);
const block = start >= 0 && end > start ? html.slice(start, end) : '';
ok(!!block && !/achievementStateSave|achievementEvaluate\(|localStorage\.setItem|achievementRecordActivity/.test(block), 'laboratuvar testleri basari veya aktivite kayitlarini kalici degistirmiyor');
ok(/Bu bir deneme kutlamasıdır/.test(block) && /persistentAchievementCreated:false/.test(block), 'test rozetleri gecici kaliyor ve basari kazandirmiyor');
