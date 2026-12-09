// Premium UI regression checks: settings discoverability, backup feedback, responsive and accessible foundations.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const checks = [];
function check(ok, label) { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; }
const settings = read('src/views/dialogs.html');
const css = read('src/css/premium.css');
const backup = read('src/js/backup.js');
const categories = ['Appearance', 'Security', 'Reminders', 'Discovery', 'Backup'];
check(categories.every(name => settings.includes('id="settingsCategory' + name + '"')), 'Ayarlar görünüm, güvenlik, hatırlatma, keşfet ve yedek kategorilerine ayrılmıştır');
check(settings.includes('aria-label="Ayar kategorileri"') && settings.includes('href="#settingsCategoryBackup"'), 'Ayarlar içinde klavye ile kullanılabilir kategori kısayolları vardır');
check(settings.includes('id="backupOperationStatus"') && settings.includes('aria-live="polite"'), 'Yedekleme durumu erişilebilir canlı bölgeyle duyurulur');
check(backup.includes("backupOperationStatus('loading', 'Yedek hazırlanıyor") && backup.includes("backupOperationStatus('success'") && backup.includes("backupOperationStatus('error'"), 'Yedekleme yükleniyor, başarı ve hata durumlarını gösterir');
check(backup.includes("backupOperationStatus('loading', 'Yedek dosyası okunuyor") && backup.includes("Geri yükleme tamamlanamadı"), 'Geri yükleme ilerleme ve hata durumlarını gösterir');
check(css.includes('min-height:44px') && css.includes(':focus-visible'), 'Temel etkileşim kontrollerinde erişilebilir dokunma alanı ve görünür odak vardır');
check(css.includes('@media(max-width:360px)') && css.includes('overflow-x:auto'), 'Ayarlar dar ekranlarda taşma yerine kaydırılabilir kategori navigasyonu kullanır');
check(css.includes('@media(prefers-contrast:more)') && css.includes('prefers-reduced-motion'), 'Yüksek kontrast ve azaltılmış hareket tercihleri desteklenir');
