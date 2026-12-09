// Garajım otomatik testleri: npm test
// Test dosyaları ayrı süreçlerde çalışır. Tekrar denemeleri geçici sorunları teşhis eder,
// ancak ilk başarısızlık asla sessizce kaybolmaz: kararsız testler özette ve Actions uyarılarında görünür.
const { spawnSync } = require('child_process'), fs = require('fs'), path = require('path');
fs.mkdirSync(path.join(__dirname, '.tmp'), { recursive: true });
const root = path.join(__dirname, '..');

if (!fs.existsSync(path.join(root, 'www', 'index.html'))) {
  console.log('www yok, derleniyor...');
  const build = spawnSync('node', ['build-web.js'], { cwd: root, stdio: 'inherit' });
  if (build.status !== 0 || build.error) {
    if (build.error) console.error(build.error.stack || build.error.message);
    process.exit(1);
  }
}

const suites = fs.readdirSync(__dirname).filter(f => /^t\d+.*\.js$/.test(f)).sort();
let failed = 0, total = 0;
const flakySuites = [];

function run(file) {
  const result = spawnSync('node', [path.join(__dirname, file), path.join(root, 'index.html')], {
    cwd: root, encoding: 'utf8', timeout: 240000
  });
  const launchError = result.error ? (result.error.stack || result.error.message) + '\n' : '';
  const output = launchError + (result.stdout || '') + (result.stderr || '');
  const pass = (output.match(/^PASS /gm) || []).length;
  const fail = (output.match(/^FAIL /gm) || []).length;
  return {
    ok: result.status === 0 && !result.error && !result.signal && fail === 0 && pass > 0,
    pass, fail, output, status: result.status, signal: result.signal
  };
}

function diagnostics(output) {
  const lines = output.split(/\r?\n/);
  const useful = lines.filter(line =>
    /^FAIL /.test(line.trimStart()) ||
    /\b(Error|TypeError|ReferenceError|SyntaxError|RangeError):/.test(line) ||
    /^\s+at /.test(line) ||
    /^node:internal\//.test(line)
  );
  const selected = useful.length ? useful.slice(0, 12) : lines.filter(line => line.trim()).slice(-8);
  // Minified stylesheets can appear on one very long JSDOM error line; cap diagnostics
  // so CI output stays readable and doesn't drown out the actual assertion failures.
  return selected.map(line => line.length > 500 ? line.slice(0, 497) + '...' : line).join('\n');
}

for (const file of suites) {
  const first = run(file);
  let result = first;
  let flaky = false;

  if (!first.ok) {
    console.log('  (' + file + ' ilk denemede başarısız; tanı için bir kez daha çalıştırılıyor)');
    const firstDetails = diagnostics(first.output);
    if (firstDetails) console.log('  İlk deneme tanısı:\n' + firstDetails.split('\n').map(line => '    ' + line).join('\n'));
    else console.log('  İlk deneme process durumu: status=' + first.status + ' signal=' + (first.signal || 'yok'));

    result = run(file);
    if (result.ok) {
      flaky = true;
      flakySuites.push(file);
      console.log('::warning file=tests/' + file + ',title=Kararsız test::İlk deneme başarısız oldu, tekrar denemesi geçti.');
    }
  }

  total += result.pass;
  const label = !result.ok ? 'HATA  ' : flaky ? 'FLAKY ' : 'OK    ';
  console.log(label + file + '  PASS=' + result.pass + ' FAIL=' + result.fail +
    (flaky ? ' (ilk deneme PASS=' + first.pass + ' FAIL=' + first.fail + ')' : ''));

  if (!result.ok) {
    failed++;
    const details = diagnostics(result.output);
    if (details) console.log(details);
    else console.log('Process durumu: status=' + result.status + ' signal=' + (result.signal || 'yok'));
  }
}

console.log('\nToplam ' + total + ' kontrol; ' +
  (failed ? failed + ' test dosyası BAŞARISIZ' : 'tüm test dosyalarının son denemesi geçti') +
  (flakySuites.length
    ? '; ilk denemede başarısız olup tekrarında geçen ' + flakySuites.length + ' kararsız test: ' + flakySuites.join(', ')
    : '; ilk deneme kararsızlığı saptanmadı'));
process.exit(failed ? 1 : 0);
