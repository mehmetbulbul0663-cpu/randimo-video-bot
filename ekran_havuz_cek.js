'use strict';
/**
 * Randimo — 46 Dil Otomatik 1920x1080 Gerçek Uygulama Ekran Görüntüsü Çekici
 *
 * Başsız Chrome/Chromium (CDP) ile canlı Randimo web uygulamasını hedef dilde açar,
 * 12 tanıtım ekranını yakalar ve SHA-256 tekrar/boş-ekran kilidiyle doğrular.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');

const KOK = __dirname;
const argAl = (ad, varsay = '') => {
  const pref = ad + '=';
  const hit = process.argv.find(x => x.startsWith(pref));
  return hit ? hit.slice(pref.length) : varsay;
};

const DIL = (argAl('--dil', 'de') || 'de').trim().toLowerCase();
const OLCEK = Math.max(0.8, Math.min(1, Number(argAl('--olcek', '1')) || 1));
const OUT_DIR = path.join(KOK, 'video_havuz', DIL);
const CDP_PORT = Number(argAl('--cdp', '9251')) || 9251;

const CHROME_ADAYLAR = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean);

const CHROME = CHROME_ADAYLAR.find(p => fs.existsSync(p));
if (!CHROME) throw new Error('Chrome/Chromium bulunamadı. CHROME_PATH ayarlayın.');

const bekle = ms => new Promise(r => setTimeout(r, ms));

function httpJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => {
      let d = '';
      res.on('data', c => { d += c; });
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pend = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', ev => {
      const m = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString());
      if (m.id && this.pend.has(m.id)) {
        const { resolve, reject } = this.pend.get(m.id);
        this.pend.delete(m.id);
        if (m.error) reject(new Error(m.error.message || JSON.stringify(m.error)));
        else resolve(m.result);
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pend.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r && r.exceptionDetails) throw new Error('JS Eval: ' + (r.exceptionDetails.text || JSON.stringify(r.exceptionDetails)));
    return r && r.result ? r.result.value : undefined;
  }
  close() { try { this.ws.close(); } catch (_) {} }
}

const EKRANLAR = [
  { dosya: '01_isler_liste.png', js: `S.sayfa='isler'; S.isF='tum'; S.isSf=0; MS=[]; IE=null; ciz();` },
  { dosya: '02_ayarlar_gider.png', js: `S.sayfa='ayarlar'; S.sek.ayar='gider'; MS=[]; IE=null; ciz();` },
  { dosya: '03_is_emri_yeni.png', js: `S.sayfa='isler'; S.isF='tum'; MS=[]; IE=null; ciz(); if(ACT.yeniIE) ACT.yeniIE();` },
  { dosya: '04_terazi_ayar.png', js: `S.sayfa='ayarlar'; S.sek.ayar='terazi'; MS=[]; IE=null; ciz();` },
  { dosya: '05_terazi_canli.png', js: `S.sayfa='terazi'; S.sek.tz='canli'; S.tz.sek='canli'; MS=[]; IE=null; ciz();` },
  { dosya: '06_terazi_hesap.png', js: `S.sayfa='terazi'; S.sek.tz='hesap'; S.tz.sek='hesap'; MS=[]; IE=null; ciz();` },
  { dosya: '07_terazi_barkod.png', js: `S.sayfa='terazi'; S.sek.tz='barkod'; S.tz.sek='barkod'; MS=[]; IE=null; ciz();` },
  { dosya: '08_ters_hesap.png', js: `S.sayfa='ters'; MS=[]; IE=null; ciz();` },
  { dosya: '09_panel_raporlar.png', js: `S.sayfa='raporlar'; MS=[]; IE=null; ciz();` },
  { dosya: '10_fiyat_listesi.png', js: `S.sayfa='fiyatlistesi'; MS=[]; IE=null; ciz();` },
  { dosya: '11_yardim_asistan.png', js: `S.sayfa='yardim'; MS=[]; IE=null; ciz();` }
];

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const profDir = path.join(KOK, '_bulut_video_tmp', '_chrome_' + DIL);
  fs.rmSync(profDir, { recursive: true, force: true });
  fs.mkdirSync(profDir, { recursive: true });

  const proc = spawn(CHROME, [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--window-size=1920,1080',
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${profDir}`,
    'about:blank'
  ], { stdio: 'ignore' });

  let cdp = null;
  try {
    let hedef = null;
    for (let i = 0; i < 40; i++) {
      try {
        const list = await httpJson(`http://127.0.0.1:${CDP_PORT}/json/list`);
        hedef = list.find(x => x.type === 'page' && x.webSocketDebuggerUrl);
        if (hedef) break;
      } catch (_) {}
      await bekle(250);
    }
    if (!hedef) throw new Error('Chrome CDP bağlantısı kurulamadı.');

    cdp = new CDP(hedef.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: 'https://randimopro.com/uygulama/?mod=misafir' });

    let hazir = false;
    for (let i = 0; i < 60; i++) {
      const ok = await cdp.eval(`typeof V !== 'undefined' && typeof S !== 'undefined' && typeof ciz === 'function' && Array.isArray(V.isler) && V.isler.length > 0`).catch(() => false);
      if (ok) { hazir = true; break; }
      await bekle(300);
    }
    if (!hazir) throw new Error('Randimo uygulaması 18 saniyede yüklenmedi.');

    await cdp.eval(`(async function(){
      const st = document.createElement('style');
      st.textContent = '.rozet, #rwMisafir, #rwCikis { display: none !important; }' + (${OLCEK} < 1 ? ' .pen, .perde.calisma .pen { width: min(1260px, 96vw) !important; } .pen-ayak { flex-wrap: wrap !important; }' : '');
      document.head.appendChild(st);
      if (${OLCEK} < 1) document.documentElement.style.zoom = String(${OLCEK});
      if (V && V.terazi) { V.terazi.onay = 1; if (!V.terazi.izlemeKlasor) V.terazi.izlemeKlasor = 'C:\\\\ScaleExport\\\\Daily'; }
      if (typeof RANDIMO_DIL !== 'undefined' && RANDIMO_DIL.set) RANDIMO_DIL.set(${JSON.stringify(DIL)});
      document.documentElement.dir = ['ar','fa','he'].includes(${JSON.stringify(DIL)}) ? 'rtl' : 'ltr';
      ciz();
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
    })()`);
    await bekle(1000);

    const gorulenHash = new Map();
    for (const ek of EKRANLAR) {
      await cdp.eval(`(function(){ ${ek.js} if (typeof RANDIMO_DIL !== 'undefined' && RANDIMO_DIL.uygula) RANDIMO_DIL.uygula(document.body); })()`);
      await bekle(650);
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      const buf = Buffer.from(shot.data, 'base64');
      if (buf.length < 30000) throw new Error(`KALİTE KİLİDİ: Boş/küçük ekran görüntüsü (${ek.dosya}: ${buf.length} bayt)`);
      const h = crypto.createHash('sha256').update(buf).digest('hex');
      if (gorulenHash.has(h)) {
        throw new Error(`KALİTE KİLİDİ: Birebir aynı tekrar ekran tespit edildi (${ek.dosya} == ${gorulenHash.get(h)})`);
      }
      gorulenHash.set(h, ek.dosya);
      fs.writeFileSync(path.join(OUT_DIR, ek.dosya), buf);
      console.log(`PNG_OK [${DIL}]: ${ek.dosya} (${Math.round(buf.length / 1024)} KB)`);
    }

    await cdp.eval(`(function(){
      S.sayfa='isler'; S.isF='tum'; MS=[]; IE=null;
      if (V.isler && V.isler.length) { MS=[{tip:'isGor', id:V.isler[0].id}]; }
      ciz();
      if (typeof RANDIMO_DIL !== 'undefined' && RANDIMO_DIL.uygula) RANDIMO_DIL.uygula(document.body);
    })()`);
    await bekle(650);
    const kShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT_DIR, '00_ozet_kar.png'), Buffer.from(kShot.data, 'base64'));
    console.log(`PNG_OK [${DIL}]: 00_ozet_kar.png`);
  } finally {
    if (cdp) cdp.close();
    try { proc.kill('SIGKILL'); } catch (_) {}
    try { fs.rmSync(profDir, { recursive: true, force: true }); } catch (_) {}
  }
})().catch(err => {
  console.error('EKRAN ÇEKİM HATA:', err.message || err);
  process.exit(1);
});
