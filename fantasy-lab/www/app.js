(() => {
  'use strict';
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const worlds = {
    nocturne: { title: 'NOCTURNE', location: 'KAT −03 / DOĞU HANGARI', time: '02:17 AM', color: '#83e9d7', road: 'YANSIMA' },
    neon: { title: 'NEON DISTRICT', location: 'SEKTÖR 09 / YAĞMUR HATTI', time: '23:49 PM', color: '#f781d4', road: 'NEON' },
    orbital: { title: 'ORBITAL SERVICE', location: 'YÖRÜNGE 04 / KARGO BAYI', time: '06:02 UTC', color: '#8cc9ff', road: 'YILDIZ TOZU' },
    dune: { title: 'SALT MIRAGE', location: 'TUZ DENİZİ / KUZEY SINIRI', time: '18:36 PM', color: '#f7c989', road: 'KUM FIRTINASI' }
  };
  let world = localStorage.getItem('fantasy-world') || 'nocturne';
  if (!worlds[world]) world = 'nocturne';
  let audioContext = null, masterGain = null, soundOn = false, toastTimer = 0, yaw = 0, dragging = false, dragX = 0;
  let driving = false, steer = 0, speed = 0, distance = 0, driveFrame = 0;
  const worldCanvas = $('#world'), worldCtx = worldCanvas.getContext('2d');
  const roadCanvas = $('#road'), roadCtx = roadCanvas.getContext('2d');

  function applyWorld(key) {
    world = key; localStorage.setItem('fantasy-world', key);
    const info = worlds[key]; document.body.dataset.world = key;
    $('#worldName').textContent = info.title; $('#locationName').textContent = info.location;
    $('#sceneTime').textContent = info.time; $('#driveWorld').textContent = info.title + ' — REDLINE DREAMS';
    drawWorld();
  }
  function toast(message) {
    const el = $('#toast'); el.textContent = message; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }
  function openModal({ kicker, title, body, choices = [] }) {
    $('#modalKicker').textContent = kicker; $('#modalTitle').innerHTML = title; $('#modalBody').innerHTML = body;
    const list = $('#modalChoices'); list.replaceChildren();
    choices.forEach(choice => {
      const button = document.createElement('button'); button.className = 'choice-btn';
      const label = document.createElement('b'); label.textContent = choice.label;
      const action = document.createElement('span'); action.textContent = choice.action || 'AÇ ↗';
      button.append(label, action); button.addEventListener('click', () => { closeModal(); choice.run(); }); list.append(button);
    });
    $('#modalLayer').classList.remove('hidden');
  }
  function closeModal() { $('#modalLayer').classList.add('hidden'); }
  function chooseWorld() {
    openModal({ kicker: 'GERÇEKLİK KATMANI / SEÇİM', title: 'Hangi dünyada<br>uyanalım?', body: 'Her evren aynı aracı farklı hatırlar. Bir kapı seç; hangarın ışığı, sinyali ve yolun ritmi değişsin.', choices: [
      { label: 'NOCTURNE / Terk edilmiş yeraltı hangarı', action: '01', run: () => { applyWorld('nocturne'); toast('Nocturne katmanı yüklendi'); } },
      { label: 'NEON DISTRICT / Yağmur altındaki şehir', action: '02', run: () => { applyWorld('neon'); toast('Neon District katmanı yüklendi'); } },
      { label: 'ORBITAL SERVICE / Dünya yörüngesindeki iskele', action: '03', run: () => { applyWorld('orbital'); toast('Orbital Service katmanı yüklendi'); } },
      { label: 'SALT MIRAGE / Gün batımında tuz çölü', action: '04', run: () => { applyWorld('dune'); toast('Salt Mirage katmanı yüklendi'); } }
    ] });
  }
  function archiveNote() {
    openModal({ kicker: 'ARŞİV NOTU / 001', title: 'Bu araç<br>buraya nasıl geldi?', body: '<p>İlk kayıt 02:17’de açıldı. Hangar kamerasında ışıklar sönük, zemin boş. Sonra görüntüde bir parazit beliriyor. Parazit kesildiğinde <em>Afterimage</em> orada.</p><p>Plaka yok. Üretici yok. Sadece kapı açılmadan önce duyulan, hatırladığını sandığın bir motor sesi.</p><p style="color:var(--mint);font-family:var(--mono);font-size:9px">DOSYA SONU / KAYNAK: SENİN HAFIZAN OLABİLİR</p>' });
  }
  function awaken() {
    const car = $('#carWrap'); car.classList.add('awake'); $('#stage').classList.add('awakened');
    $('#awakenButton').querySelector('span:nth-child(2)').textContent = 'SİNYAL KURULDU';
    $('#rotateHint').innerHTML = '<span>⤺</span> GÖLGE SABİTLENDİ';
    if (navigator.vibrate) navigator.vibrate([18, 35, 50]);
    if (soundOn) playIgnition();
    toast('AFTERIMAGE seni fark etti.');
  }
  function initAudio() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) { toast('Bu cihaz ses sentezini desteklemiyor'); return; }
    audioContext = new Ctx(); masterGain = audioContext.createGain(); masterGain.gain.value = 0; masterGain.connect(audioContext.destination);
    const oscA = audioContext.createOscillator(), oscB = audioContext.createOscillator();
    const filter = audioContext.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 210;
    const wobble = audioContext.createOscillator(), wobbleGain = audioContext.createGain();
    oscA.type = 'sawtooth'; oscA.frequency.value = 43; oscB.type = 'sine'; oscB.frequency.value = 55; wobble.frequency.value = .12; wobbleGain.gain.value = 3;
    wobble.connect(wobbleGain); wobbleGain.connect(oscB.frequency); oscA.connect(filter); oscB.connect(filter); filter.connect(masterGain);
    oscA.start(); oscB.start(); wobble.start();
    const noiseBuffer = audioContext.createBuffer(1, audioContext.sampleRate * 2, audioContext.sampleRate), data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * .1;
    const noise = audioContext.createBufferSource(), noiseFilter = audioContext.createBiquadFilter(), noiseGain = audioContext.createGain();
    noise.buffer = noiseBuffer; noise.loop = true; noiseFilter.type = 'lowpass'; noiseFilter.frequency.value = 380; noiseGain.gain.value = .11;
    noise.connect(noiseFilter); noiseFilter.connect(noiseGain); noiseGain.connect(masterGain); noise.start();
    masterGain.gain.setTargetAtTime(.4, audioContext.currentTime, .8);
  }
  function toggleSound() {
    soundOn = !soundOn; $('#soundButton').classList.toggle('active', soundOn);
    if (soundOn) { if (!audioContext) initAudio(); else { audioContext.resume(); masterGain.gain.setTargetAtTime(.4, audioContext.currentTime, .4); } toast('Hangarın ses manzarası açıldı'); }
    else { if (audioContext) masterGain.gain.setTargetAtTime(0, audioContext.currentTime, .25); toast('Sessizlik geri döndü'); }
  }
  function playIgnition() {
    if (!audioContext) return; const now = audioContext.currentTime;
    const osc = audioContext.createOscillator(), gain = audioContext.createGain(); osc.type = 'sawtooth'; osc.frequency.setValueAtTime(72, now); osc.frequency.exponentialRampToValueAtTime(228, now + .32); osc.frequency.exponentialRampToValueAtTime(49, now + 1.1);
    gain.gain.setValueAtTime(.001, now); gain.gain.linearRampToValueAtTime(.44, now + .06); gain.gain.exponentialRampToValueAtTime(.001, now + 1.2); osc.connect(gain); gain.connect(masterGain); osc.start(now); osc.stop(now + 1.22);
  }
  function resizeCanvas(canvas, ctx) { const ratio = Math.min(devicePixelRatio || 1, 2); canvas.width = Math.round(innerWidth * ratio); canvas.height = Math.round(innerHeight * ratio); ctx.setTransform(ratio, 0, 0, ratio, 0, 0); }
  const motes = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), r: Math.random() * 1.4 + .2, speed: Math.random() * .00012 + .00003, phase: Math.random() * Math.PI * 2 }));
  function drawWorld() {
    if (!worldCtx) return; const w = innerWidth, h = innerHeight, d = devicePixelRatio || 1;
    if (worldCanvas.width !== Math.round(w * Math.min(d, 2))) resizeCanvas(worldCanvas, worldCtx);
    worldCtx.clearRect(0, 0, w, h); const info = worlds[world];
    motes.forEach(p => { p.y -= p.speed; if (p.y < -.02) { p.y = 1.02; p.x = Math.random(); } const alpha = .15 + .23 * (Math.sin(performance.now() / 1500 + p.phase) + 1) / 2; worldCtx.fillStyle = info.color; worldCtx.globalAlpha = alpha; worldCtx.beginPath(); worldCtx.arc(p.x * w, p.y * h, p.r, 0, Math.PI * 2); worldCtx.fill(); });
    worldCtx.globalAlpha = 1;
    const gradient = worldCtx.createRadialGradient(w * .74, h * .36, 0, w * .74, h * .36, Math.max(w, h) * .58); gradient.addColorStop(0, info.color + '0d'); gradient.addColorStop(1, 'transparent'); worldCtx.fillStyle = gradient; worldCtx.fillRect(0, 0, w, h);
    requestAnimationFrame(drawWorld);
  }
  function drawRoad() {
    if (!driving) return; const w = innerWidth, h = innerHeight; if (roadCanvas.width !== Math.round(w * Math.min(devicePixelRatio || 1, 2))) resizeCanvas(roadCanvas, roadCtx);
    const ctx = roadCtx, info = worlds[world], horizon = h * .43, vanX = w * (.5 + steer * .17), offset = (distance * 22) % 52;
    ctx.clearRect(0, 0, w, h);
    const sky = ctx.createLinearGradient(0, 0, 0, horizon + 150); sky.addColorStop(0, '#06090e'); sky.addColorStop(1, world === 'neon' ? '#45254f' : world === 'dune' ? '#5b3d27' : world === 'orbital' ? '#173451' : '#1d4046'); ctx.fillStyle = sky; ctx.fillRect(0, 0, w, horizon + 2);
    const glow = ctx.createRadialGradient(vanX, horizon, 0, vanX, horizon, w * .5); glow.addColorStop(0, info.color + '59'); glow.addColorStop(1, 'transparent'); ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = world === 'dune' ? '#19120d' : '#080c11'; ctx.beginPath(); ctx.moveTo(vanX - w * .055, horizon); ctx.lineTo(vanX + w * .055, horizon); ctx.lineTo(w * 1.7, h); ctx.lineTo(-w * .7, h); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = info.color + '76'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(vanX - w * .055, horizon); ctx.lineTo(-w * .7, h); ctx.moveTo(vanX + w * .055, horizon); ctx.lineTo(w * 1.7, h); ctx.stroke();
    for (let i = 0; i < 20; i++) { const t = ((i / 20 + offset / 100) % 1); const y = horizon + t * t * (h - horizon), half = (y - horizon) * .55; ctx.globalAlpha = .05 + t * .17; ctx.strokeStyle = info.color; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(vanX - half, y); ctx.lineTo(vanX + half, y); ctx.stroke(); }
    ctx.globalAlpha = 1;
    for (const side of [-1, 1]) for (let i = 0; i < 5; i++) { const t = (i / 5 + offset / 180) % 1; const y = horizon + t * t * (h - horizon); const x = vanX + side * (w * .06 + t * w * .56); const r = 1 + t * 3; ctx.fillStyle = info.color; ctx.globalAlpha = .18 + t * .4; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
    const carY = h * .8, carX = w * .5 + steer * w * .13; ctx.save(); ctx.translate(carX, carY); ctx.fillStyle = '#0c1519'; ctx.strokeStyle = info.color; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(-w * .18, 12); ctx.lineTo(-w * .13, -12); ctx.lineTo(-w * .075, -42); ctx.quadraticCurveTo(0, -51, w * .075, -42); ctx.lineTo(w * .13, -12); ctx.lineTo(w * .18, 12); ctx.lineTo(w * .2, 36); ctx.lineTo(-w * .2, 36); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.fillStyle = info.color; ctx.shadowColor = info.color; ctx.shadowBlur = 14; ctx.fillRect(-w * .17, 22, w * .09, 3); ctx.fillRect(w * .08, 22, w * .09, 3); ctx.restore(); ctx.shadowBlur = 0;
    speed += (steer !== 0 ? .03 : -.015); speed = Math.max(0, Math.min(248, speed)); distance += speed / 60;
    $('#speedValue').textContent = String(Math.round(speed)).padStart(3, '0'); $('#rpmValue').textContent = (speed / 38 + .8).toFixed(1); $('#rpmBar').style.width = Math.min(100, speed / 2.2) + '%'; $('#roadValue').textContent = info.road + ' / ' + String(Math.floor(distance)).padStart(2, '0');
    driveFrame = requestAnimationFrame(drawRoad);
  }
  function enterDrive() { driving = true; speed = 0; distance = 0; $('#driveView').classList.remove('hidden'); document.body.style.overflow = 'hidden'; resizeCanvas(roadCanvas, roadCtx); drawRoad(); if (navigator.vibrate) navigator.vibrate(18); }
  function exitDrive() { driving = false; cancelAnimationFrame(driveFrame); $('#driveView').classList.add('hidden'); document.body.style.overflow = ''; steer = 0; }
  function setSteer(value) { steer = value; }

  $('#worldButton').addEventListener('click', chooseWorld);
  $('#soundButton').addEventListener('click', toggleSound);
  $('#awakenButton').addEventListener('click', awaken);
  $('#storyButton').addEventListener('click', archiveNote);
  $('#archiveButton').addEventListener('click', () => openModal({ kicker: 'GHOST GARAGE / KOLEKSİYON', title: 'Kayıp şeylerin<br>arşivi.', body: '<p>Şimdilik burada yalnızca bir kayıt var. Yeni araçlar buldukça bu oda genişleyecek.</p><p style="color:var(--mint);font-family:var(--mono);font-size:9px">ARŞİV DURUMU: 01 KAYIT / 04 BOŞ BÖLME</p>', choices: [{ label: 'Bölme 02 / Sinyali ara', action: 'ARA ↗', run: () => { closeModal(); awaken(); toast('Sinyal araması başlatıldı'); } }] }));
  $('#driveButton').addEventListener('click', enterDrive);
  $('#exitDrive').addEventListener('click', exitDrive); $('#exitDriveText').addEventListener('click', exitDrive);
  $('#modalClose').addEventListener('click', closeModal); $('#modalBackdrop').addEventListener('click', closeModal);
  $('#steerLeft').addEventListener('pointerdown', e => { e.preventDefault(); setSteer(-1); }); $('#steerRight').addEventListener('pointerdown', e => { e.preventDefault(); setSteer(1); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(type => document.addEventListener(type, () => setSteer(0)));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeModal(); exitDrive(); } if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') setSteer(-1); if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') setSteer(1); });
  document.addEventListener('keyup', e => { if (['ArrowLeft','ArrowRight','a','d'].includes(e.key)) setSteer(0); });
  const car = $('#carWrap');
  car.addEventListener('pointerdown', e => { dragging = true; dragX = e.clientX; car.setPointerCapture(e.pointerId); });
  car.addEventListener('pointermove', e => { if (!dragging) return; yaw += (e.clientX - dragX) * .18; dragX = e.clientX; car.style.filter = `drop-shadow(0 24px 27px rgba(0,0,0,.65)) hue-rotate(${yaw}deg)`; car.style.transform = `translate(-50%,-50%) perspective(700px) rotateY(${Math.sin(yaw * .017) * 8}deg)`; });
  car.addEventListener('pointerup', () => { dragging = false; }); car.addEventListener('pointercancel', () => { dragging = false; });
  window.addEventListener('resize', () => { resizeCanvas(worldCanvas, worldCtx); if (driving) resizeCanvas(roadCanvas, roadCtx); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && audioContext) masterGain.gain.setTargetAtTime(0, audioContext.currentTime, .15); });
  function updateClock() { const d = new Date(); $('#clock').textContent = d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }); }
  applyWorld(world); resizeCanvas(worldCanvas, worldCtx); updateClock(); setInterval(updateClock, 30000);
})();

