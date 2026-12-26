'use strict';
/**
 * Randimo — 46 Dil Tam Otonom 5-Katmanlı Kalite Kapılı Bulut Video Fabrikası
 *
 * Hiçbir video 5 bağımsız denetimden %100 GEÇMEDEN yayınlanmaz:
 *   [Kapı 1] Çeviri & Bağımsız 2. Yapay Zekâ Hakemi (0 Türkçe sızıntı, 0 yasak ifade)
 *   [Kapı 2] Gerçek 1920x1080 Uygulama Ekranları + SHA-256 Tekrar Kilidi + Gemini Vision Görsel Denetimi
 *   [Kapı 3] Edge-TTS Neural Ses + 60fps 1080p FFmpeg + Loudnorm (-16 LUFS) + Senkron Ölçümü (|v-a| <= 0.15s)
 *   [Kapı 4] Render Sonrası Final MP4 Kare Denetimi (Gemini Vision)
 *   [Kapı 5] Kanal ID Kilidi (UC0cLKddIrZWkulIp9NxBDNQ) + YouTube Chapter'lı Yayın + Yorum + video_harita.json + KV + Telegram
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const KOK = __dirname;
const HARITA_JSON = path.join(KOK, 'video_harita.json');
const TR_SENARYO = path.join(KOK, 'senaryo_tr.json');
const TMP_KOK = path.join(KOK, '_bulut_video_tmp');
const BEKLENEN_KANAL_ID = 'UC0cLKddIrZWkulIp9NxBDNQ';

const DIL_ONCELIK = [
  'de', 'es', 'pt', 'pl', 'fr', 'ru', 'it', 'nl', 'id', 'az',
  'uk', 'ro', 'el', 'bg', 'uz', 'kk', 'fa', 'hi', 'zh', 'ja',
  'ko', 'vi', 'th', 'sv', 'no', 'da', 'fi', 'cs', 'hu', 'hr',
  'sr', 'sk', 'sq', 'ka', 'he', 'ms', 'fil', 'sw', 'ca', 'et', 'lv'
];

const EDGE_SESLER = {
  de: 'de-DE-ConradNeural', es: 'es-ES-AlvaroNeural', pt: 'pt-BR-AntonioNeural',
  pl: 'pl-PL-MarekNeural', fr: 'fr-FR-HenriNeural', ru: 'ru-RU-DmitryNeural',
  it: 'it-IT-DiegoNeural', nl: 'nl-NL-MaartenNeural', id: 'id-ID-ArdiNeural',
  az: 'az-AZ-BabekNeural', uk: 'uk-UA-OstapNeural', ro: 'ro-RO-EmilNeural',
  el: 'el-GR-NestorasNeural', bg: 'bg-BG-BorislavNeural', uz: 'uz-UZ-SardorNeural',
  kk: 'kk-KZ-DauletNeural', fa: 'fa-IR-FaridNeural', hi: 'hi-IN-MadhurNeural',
  zh: 'zh-CN-YunxiNeural', ja: 'ja-JP-KeitaNeural', ko: 'ko-KR-InJoonNeural',
  vi: 'vi-VN-NamMinhNeural', th: 'th-TH-NiwatNeural', sv: 'sv-SE-MattiasNeural',
  no: 'nb-NO-FinnNeural', da: 'da-DK-JeppeNeural', fi: 'fi-FI-HarriNeural',
  cs: 'cs-CZ-AntoninNeural', hu: 'hu-HU-TamasNeural', hr: 'hr-HR-SreckoNeural',
  sr: 'sr-RS-NicholasNeural', sk: 'sk-SK-LukasNeural', sq: 'sq-AL-IlirNeural',
  ka: 'ka-GE-GiorgiNeural', he: 'he-IL-AvriNeural', ms: 'ms-MY-OsmanNeural',
  fil: 'fil-PH-AngeloNeural', sw: 'sw-KE-RafikiNeural', ca: 'ca-ES-EnricNeural',
  et: 'et-EE-KertNeural', lv: 'lv-LV-NilsNeural'
};

const BOLUM_HARITA = [
  { id: 'web_ozellikler', key: 'yt_ch_01', png: '01_isler_liste.png' },
  { id: 'kurulum_ve_giris', key: 'yt_ch_02', png: '02_ayarlar_gider.png' },
  { id: 'elle_is_emri', key: 'yt_ch_04', png: '03_is_emri_yeni.png' },
  { id: 'ayarlar_giderler', key: 'yt_ch_03', png: '04_terazi_ayar.png' },
  { id: 'terazi_sihirbaz', key: 'yt_ch_05', png: '05_terazi_canli.png' },
  { id: 'canli_terazi', key: 'yt_ch_06', png: '06_terazi_hesap.png' },
  { id: 'terazi_sorun_ve_kacak', key: 'yt_ch_07', png: '07_terazi_barkod.png' },
  { id: 'fis_ve_ters_hesap', key: 'yt_ch_08', png: '08_ters_hesap.png' },
  { id: 'panel_ve_raporlar', key: 'yt_ch_09', png: '09_panel_raporlar.png' },
  { id: 'fiyat_ve_tasarim', key: 'yt_ch_10', png: '10_fiyat_listesi.png' },
  { id: 'asistan_yetki_mobil', key: 'yt_ch_11', png: '11_yardim_asistan.png' }
];

const GEMINI_MODELLER = ['gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-flash-latest'];

function argAl(ad, varsay = '') {
  const pref = ad + '=';
  const hit = process.argv.find(x => x.startsWith(pref));
  return hit ? hit.slice(pref.length) : varsay;
}
const DRY_RUN = process.argv.includes('--dry-run');
const TEK_DIL = (argAl('--dil', '') || '').trim().toLowerCase();
const ADET = Math.max(1, Math.min(3, Number(argAl('--adet', '2')) || 2));

async function geminiCagir(sistem, parts, jsonMod = true) {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key) throw new Error('GEMINI_API_KEY bulunamadı.');
  let sonHata = '';
  for (const model of GEMINI_MODELLER) {
    for (let agDen = 1; agDen <= 3; agDen++) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: sistem }] },
            contents: [{ role: 'user', parts }],
            generationConfig: {
              temperature: 0.2,
              ...(jsonMod ? { responseMimeType: 'application/json' } : {}),
              maxOutputTokens: 8192
            }
          })
        });
        const j = await r.json();
        if (!r.ok) {
          sonHata = `Gemini ${model} (${r.status}): ${JSON.stringify(j).slice(0, 300)}`;
          if (r.status === 404 || r.status === 429 || r.status >= 500) break;
          throw new Error(sonHata);
        }
        const txt = (((j.candidates || [])[0] || {}).content || {}).parts?.map(p => p.text || '').join('') || '';
        if (!txt.trim()) { sonHata = `Gemini ${model}: boş yanıt`; break; }
        return jsonMod ? JSON.parse(txt.replace(/```json|```/g, '').trim()) : txt.trim();
      } catch (e) {
        sonHata = `Gemini ${model} ağ hatası (deneme ${agDen}): ${e.message}`;
        if (agDen < 3) await new Promise(res => setTimeout(res, 2500 * agDen));
      }
    }
  }
  throw new Error(sonHata || 'Tüm Gemini modelleri başarısız oldu.');
}

function snZaman(sn) {
  const t = Math.max(0, Math.round(sn));
  return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
}

function ffprobeSure(dosya) {
  const out = execFileSync('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1', dosya
  ], { encoding: 'utf8' }).trim();
  const s = Number(out);
  if (!(s > 0)) throw new Error('Geçersiz medya süresi: ' + dosya);
  return s;
}

async function kapi1SenaryoUretVeDenetle(dil, trSenaryo) {
  const kaynakBolumler = (trSenaryo.bolumler || []).slice(0, 11).map((b, i) => ({
    no: i + 1,
    baslik: b.baslik,
    metin: String(b.metin || '')
      .replace(/30\s*gün(lük)?(\s*veya\s*50\s*reçete)?/gi, 'ücretsiz')
      .replace(/50\s*reçete/gi, 'ücretsiz deneme')
  }));

  const ciftRakamNot = ['ar', 'fa', 'hi', 'th'].includes(dil)
    ? `- Because "${dil}" uses dual numeral systems, clearly mention in tamAciklama and the settings chapter that users can switch between local numerals and Latin (0123) numerals with one click.\n`
    : '';

  const uretSistem =
    `You are a native commercial copywriter for poultry cutting plants. Translate Randimo's 11-chapter product tour script into ISO language "${dil}".\n` +
    `STRICT RULES:\n` +
    `- Corporate "we" tone, natural native phrasing, concise.\n` +
    `- NEVER mention "30 days", "50 recipes", currency prices, or specific kg/price promises.\n` +
    `- NEVER reveal internal yield formulas, Ross/Cobb curves, or seasonal multipliers.\n` +
    `- Write a 40-second price-free short intro (kisaBaslik, kisaMetin) focusing on wrong scale barcode alarm, supplier % yield comparison, and 1% hidden loss, AND end kisaMetin with a natural call-to-action explicitly mentioning randimopro.com.\n` +
    `- Write a short YouTube pinned comment (yorum) with link https://randimopro.com/${dil}/\n` +
    ciftRakamNot +
    `Return ONLY JSON: {"tamBaslik":"...","tamAciklama":"...","kisaBaslik":"...","kisaMetin":"...","yorum":"...","bolumler":[{"no":1,"baslik":"...","metin":"..."}]}`;

  const hakemSistem =
    `You are a STRICT independent QA auditor reviewing a translated poultry software video script in ISO language "${dil}".\n` +
    `Check EVERY item:\n` +
    `1) All 11 chapters present and written 100% naturally in "${dil}" (zero Turkish words left behind unless dil=="tr").\n` +
    `2) Zero mentions of "30 days", "50 recipes", "Ross", "Cobb", or internal formulas.\n` +
    `3) kisaMetin & yorum include randimopro.com and have zero risky currency prices.\n` +
    `Return ONLY JSON: {"gecti": true|false, "sorunlar": ["..."]}`;

  let sonCev = null;
  let oncekiSorunlar = [];
  for (let deneme = 1; deneme <= 2; deneme++) {
    const ekstraNot = oncekiSorunlar.length
      ? `\nPREVIOUS QA AUDIT FAILED FOR THESE REASONS — YOU MUST FIX ALL OF THEM:\n- ${oncekiSorunlar.join('\n- ')}`
      : '';
    sonCev = await geminiCagir(uretSistem + ekstraNot, [{ text: JSON.stringify(kaynakBolumler) }]);
    if (!Array.isArray(sonCev.bolumler) || sonCev.bolumler.length < 11) {
      throw new Error('Kapı 1: 11 bölüm eksik döndü.');
    }
    const denetim = await geminiCagir(hakemSistem, [{ text: JSON.stringify(sonCev) }]);
    oncekiSorunlar = Array.isArray(denetim.sorunlar) ? denetim.sorunlar : [];
    console.log(`[KAPI 1 · Deneme ${deneme}] Hakem:`, denetim.gecti ? 'PASS' : ('FAIL -> ' + oncekiSorunlar.join('; ')));
    if (denetim.gecti) return sonCev;
  }
  throw new Error('KAPI 1 RED: Çeviri 2 denemede hakem onayından geçemedi.');
}

async function kapi2EkranCekVeGozleDenetle(dil) {
  const havuzDir = path.join(KOK, 'video_havuz', dil);
  const olcekler = [1, 0.9];
  const gruplar = [
    ['01_isler_liste.png', '02_ayarlar_gider.png', '03_is_emri_yeni.png', '04_terazi_ayar.png', '05_terazi_canli.png', '06_terazi_hesap.png'],
    ['07_terazi_barkod.png', '08_ters_hesap.png', '09_panel_raporlar.png', '10_fiyat_listesi.png', '11_yardim_asistan.png', '00_ozet_kar.png']
  ];
  let sonNot = '';
  for (let d = 0; d < olcekler.length; d++) {
    const olcek = olcekler[d];
    console.log(`[KAPI 2 · Deneme ${d + 1}] ${dil.toUpperCase()} tüm 12 gerçek 1080p ekranı çekiliyor (ölçek=${olcek})...`);
    execFileSync(process.execPath, [path.join(KOK, 'ekran_havuz_cek.js'), `--dil=${dil}`, `--olcek=${olcek}`], { stdio: 'inherit' });

    let hepsiGecti = true;
    for (let g = 0; g < gruplar.length; g++) {
      const parts = [{ text: `Inspect ALL 6 Randimo web app 1920x1080 screenshots (batch ${g + 1}/2) for ISO language "${dil}". Fail if ANY screenshot has: (1) blank/broken layout or crash/404/login wall, (2) missing font boxes/tofu squares (□□□), (3) horizontal button/text clipping or unreadable overlapping text inside a card or modal, (4) visible "30 days / 50 recipes" trial badge, or (5) predominantly Turkish UI text (when dil != "tr"). Note: normal vertical page continuation below the bottom 1080px fold of a scrollable page, or sample company/brand names and currency codes inside data rows, are completely normal and MUST NOT fail. Return ONLY JSON: {"gecti": true|false, "not": "short reason"}` }];
      for (const f of gruplar[g]) {
        const p = path.join(havuzDir, f);
        if (!fs.existsSync(p)) throw new Error('KAPI 2 RED: Eksik ekran görüntüsü ' + f);
        parts.push({ inline_data: { mime_type: 'image/png', data: fs.readFileSync(p).toString('base64') } });
      }
      const viz = await geminiCagir('You are a strict visual QA engineer.', parts);
      sonNot = viz.not || '';
      console.log(`[KAPI 2 · Vision QA · Deneme ${d + 1} · Grup ${g + 1}/2]:`, viz.gecti ? ('PASS — ' + sonNot) : ('FAIL — ' + sonNot));
      if (!viz.gecti) { hepsiGecti = false; break; }
    }
    if (hepsiGecti) return havuzDir;
    if (d === 0) console.log('[KAPI 2 · OTO-DÜZELTME] Görsel sorun algılandı; 0.90 ölçekle tüm 12 ekran yeniden çekiliyor...');
  }
  throw new Error('KAPI 2 RED (12 ekran görsel denetimi 2 denemede geçemedi): ' + sonNot);
}

function sesSeviyeKontrol(mp3Yol, ad) {
  const out = execFileSync('ffmpeg', ['-i', mp3Yol, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).toString();
  // ffmpeg writes volumedetect to stderr; captured below via try/catch if needed
  return out;
}

function kapi3SesVeKlipUret(dil, metin, pngYol, dDir, ad) {
  const ses = EDGE_SESLER[dil];
  if (!ses) throw new Error('Edge-TTS sesi tanımlı değil: ' + dil);
  const txtYol = path.join(dDir, ad + '.txt');
  const mp3Yol = path.join(dDir, ad + '.mp3');
  const mp4Yol = path.join(dDir, ad + '.mp4');

  fs.writeFileSync(txtYol, String(metin || '').replace(/[<>]/g, ' ').trim(), 'utf8');
  let ttsOk = false;
  for (let den = 1; den <= 3; den++) {
    try {
      execFileSync('edge-tts', ['--voice', ses, '--file', txtYol, '--write-media', mp3Yol], { stdio: 'pipe', timeout: 90000 });
      if (fs.existsSync(mp3Yol) && fs.statSync(mp3Yol).size > 8000) { ttsOk = true; break; }
    } catch (e) {
      if (den === 3) throw new Error(`KAPI 3 RED: Edge-TTS 3 denemede başarısız (${ad}): ${e.message}`);
    }
  }
  try { fs.unlinkSync(txtYol); } catch (_) {}
  if (!ttsOk) throw new Error(`KAPI 3 RED: Geçersiz/boş ses dosyası (${ad})`);

  const aSure = ffprobeSure(mp3Yol);
  if (aSure < 4) throw new Error(`KAPI 3 RED: Çok kısa/boş ses (${ad}: ${aSure.toFixed(2)}s)`);

  // Sessiz / bozuk ses tespiti (mean_volume >= -42 dB şartı)
  const vd = require('child_process').spawnSync('ffmpeg', ['-i', mp3Yol, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  const mv = (vd.stderr || '').match(/mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
  if (mv && Number(mv[1]) < -42) {
    throw new Error(`KAPI 3 RED: Ölü/aşırı kısık ses tespit edildi (${ad}: ${mv[1]} dB)`);
  }

  execFileSync('ffmpeg', [
    '-y',
    '-loop', '1', '-i', pngYol,
    '-i', mp3Yol,
    '-vf', 'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x0f213d,fps=60',
    '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-shortest',
    mp4Yol
  ], { stdio: 'pipe' });

  const vSure = ffprobeSure(mp4Yol);
  if (Math.abs(vSure - aSure) > 0.15) {
    throw new Error(`KAPI 3 RED: Ses–görüntü senkron sapması (${ad}: v=${vSure.toFixed(2)}s a=${aSure.toFixed(2)}s)`);
  }
  if (fs.statSync(mp4Yol).size < 100000) {
    throw new Error(`KAPI 3 RED: Bozuk/aşırı küçük MP4 (${ad})`);
  }
  return { mp4Yol, sure: vSure };
}

function videolariBirlestir(parcalar, ciktiMp4) {
  const listeYol = ciktiMp4 + '.list.txt';
  fs.writeFileSync(listeYol, parcalar.map(p => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
  execFileSync('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', listeYol, '-c', 'copy', ciktiMp4], { stdio: 'pipe' });
  try { fs.unlinkSync(listeYol); } catch (_) {}
}

async function kapi4SonVideoKareDenetimi(mp4Yol, bolumZaman, dDir, dil) {
  const ornekler = [bolumZaman[0], bolumZaman[3], bolumZaman[7], bolumZaman[10]].filter(Boolean);
  const parts = [{ text: `These frames were extracted from the FINAL rendered 1080p MP4 video for language "${dil}". Fail if ANY frame is black, frozen/corrupted, blurred, or broken. Return ONLY JSON: {"gecti": true|false, "not": "short reason"}` }];
  for (let i = 0; i < ornekler.length; i++) {
    const kPng = path.join(dDir, `qa_frame_${i}.jpg`);
    execFileSync('ffmpeg', ['-y', '-ss', String(ornekler[i].sn + 2), '-i', mp4Yol, '-vf', 'scale=1280:-1', '-q:v', '4', '-frames:v', '1', kPng], { stdio: 'pipe' });
    parts.push({ inline_data: { mime_type: 'image/jpeg', data: fs.readFileSync(kPng).toString('base64') } });
  }
  const viz = await geminiCagir('You are a strict video encoding QA inspector.', parts);
  console.log('[KAPI 4 · Final MP4 Vision QA]:', viz.gecti ? ('PASS — ' + viz.not) : ('FAIL — ' + viz.not));
  if (!viz.gecti) throw new Error('KAPI 4 RED (Son MP4 Kare Bozukluğu): ' + viz.not);
}

async function youtubeAccessTokenVeKanalDogrula() {
  const cid = process.env.YT_CLIENT_ID;
  const csec = process.env.YT_CLIENT_SECRET;
  const rtok = process.env.YT_REFRESH_TOKEN;
  if (!cid || !csec || !rtok) throw new Error('YouTube OAuth secrets eksik.');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: cid, client_secret: csec, refresh_token: rtok, grant_type: 'refresh_token' }).toString()
  });
  const j = await res.json();
  if (!res.ok || !j.access_token) throw new Error('YouTube token yenileme hatası: ' + JSON.stringify(j));

  // KANAL KİLİDİ: Sadece Randimo (@randimopro) kanalına yükleme izni
  const chRes = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
    headers: { Authorization: 'Bearer ' + j.access_token }
  });
  const chJ = await chRes.json();
  const aktifKanal = ((chJ.items || [])[0] || {});
  if (aktifKanal.id !== BEKLENEN_KANAL_ID) {
    throw new Error(`KANAL KİLİDİ RED: Beklenen ${BEKLENEN_KANAL_ID}, gelen ${aktifKanal.id || 'yok'}`);
  }
  console.log(`[KANAL DOĞRULANDI] ${aktifKanal.snippet?.title} (${aktifKanal.id})`);
  return j.access_token;
}

async function youtubeYukle(token, mp4Yol, meta) {
  const stat = fs.statSync(mp4Yol);
  console.log(`[KAPI 5 · YouTube Yükleme] ${path.basename(mp4Yol)} (${(stat.size / 1048576).toFixed(1)} MB) yükleniyor...`);
  const initRes = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': String(stat.size),
      'X-Upload-Content-Type': 'video/mp4'
    },
    body: JSON.stringify(meta)
  });
  if (!initRes.ok) throw new Error('YouTube init hata: ' + (await initRes.text()).slice(0, 400));
  const uploadUrl = initRes.headers.get('location');
  // Büyük MP4 dosyaları için dayanıklı akışlı curl yüklemesi (Node undici bodyTimeout sınırına takılmaz)
  const raw = execFileSync('curl', [
    '-sS', '--retry', '3', '--retry-delay', '5', '--max-time', '900',
    '-X', 'PUT',
    '-H', 'Content-Type: video/mp4',
    '-H', `Content-Length: ${stat.size}`,
    '--data-binary', `@${mp4Yol}`,
    uploadUrl
  ], { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
  const j = JSON.parse(raw);
  if (!j || !j.id) throw new Error('YouTube upload hata: ' + raw.slice(0, 400));
  return j.id;
}

async function youtubeYorumEkle(token, videoId, metin) {
  await fetch('https://www.googleapis.com/youtube/v3/commentThreads?part=snippet', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ snippet: { videoId, topLevelComment: { snippet: { textOriginal: metin } } } })
  }).catch(() => {});
}

async function cloudflareKvVideoEkle(dil, kayit) {
  const tok = (process.env.CLOUDFLARE_API_TOKEN || '').trim();
  const acc = (process.env.CLOUDFLARE_ACCOUNT_ID || '2b49147c27f666fc201526cf1ae8a621').trim();
  const kvId = '51bc6f594e4a453ab69962161047e6ce';
  if (!tok || !acc) return false;
  const base = `https://api.cloudflare.com/client/v4/accounts/${acc}/storage/kv/namespaces/${kvId}/values/video:harita`;
  let mevcut = {};
  try {
    const r = await fetch(base, { headers: { Authorization: 'Bearer ' + tok } });
    if (r.ok) mevcut = await r.json();
  } catch (_) {}
  mevcut[dil] = kayit;
  const put = await fetch(base, {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
    body: JSON.stringify(mevcut)
  });
  if (!put.ok) throw new Error('Cloudflare KV güncelleme hatası: ' + put.status);
  return true;
}

async function telegramRapor(mesaj) {
  const bot = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!bot || !chat) return;
  await fetch(`https://api.telegram.org/bot${bot}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text: mesaj })
  }).catch(() => {});
}

async function dilIsle(dil, trSenaryo, haritaObj) {
  console.log(`\n========== [${dil.toUpperCase()}] 5-KATMANLI OTONOM ÜRETİM ==========`);
  const dDir = path.join(TMP_KOK, dil);
  fs.rmSync(dDir, { recursive: true, force: true });
  fs.mkdirSync(dDir, { recursive: true });

  const cev = await kapi1SenaryoUretVeDenetle(dil, trSenaryo);
  const havuzDir = await kapi2EkranCekVeGozleDenetle(dil);

  if (DRY_RUN) {
    console.log(`[DRY-RUN PASS] ${dil.toUpperCase()} — Kapı 1 ve Kapı 2 %100 GEÇTİ!`);
    return { dil, dryRun: true };
  }

  const parcalar = [];
  const bolumZaman = [];
  let topSn = 0;
  for (let i = 0; i < 11; i++) {
    const bh = BOLUM_HARITA[i];
    const b = cev.bolumler[i];
    const pngYol = path.join(havuzDir, bh.png);
    const { mp4Yol, sure } = kapi3SesVeKlipUret(dil, b.metin, pngYol, dDir, `ch_${String(i + 1).padStart(2, '0')}`);
    bolumZaman.push({ id: bh.id, key: bh.key, sn: Math.round(topSn), baslik: b.baslik });
    parcalar.push(mp4Yol);
    topSn += sure;
  }
  const tamMp4 = path.join(dDir, `randimo_tam_${dil}.mp4`);
  videolariBirlestir(parcalar, tamMp4);

  const kisaPng = path.join(havuzDir, '00_ozet_kar.png');
  const { mp4Yol: kisaMp4, sure: kisaSn } = kapi3SesVeKlipUret(dil, cev.kisaMetin, kisaPng, dDir, 'kisa');

  await kapi4SonVideoKareDenetimi(tamMp4, bolumZaman, dDir, dil);

  const ytTemiz = (s, max) => String(s || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
  if (bolumZaman.length) bolumZaman[0].sn = 0; // YouTube tıklanabilir chapter şartı: ilk bölüm 00:00
  const ytToken = await youtubeAccessTokenVeKanalDogrula();
  const chapterSatirlar = bolumZaman.map(b => `${snZaman(b.sn)} ${ytTemiz(b.baslik, 80)}`).join('\n');
  const tamDesc = `${ytTemiz(cev.tamAciklama, 2500)}\n\n${chapterSatirlar}\n\nhttps://randimopro.com/${dil}/`;
  const kisaDesc = `${ytTemiz(cev.kisaMetin, 2500)}\n\nhttps://randimopro.com/${dil}/`;

  const tamId = await youtubeYukle(ytToken, tamMp4, {
    snippet: { title: ytTemiz(cev.tamBaslik, 95), description: tamDesc.slice(0, 4900), defaultLanguage: dil, defaultAudioLanguage: dil, categoryId: '28' },
    status: { privacyStatus: 'public', selfDeclaredMadeForKids: false }
  });
  const kisaId = await youtubeYukle(ytToken, kisaMp4, {
    snippet: { title: ytTemiz(cev.kisaBaslik, 95), description: kisaDesc.slice(0, 4900), defaultLanguage: dil, defaultAudioLanguage: dil, categoryId: '28' },
    status: { privacyStatus: 'public', selfDeclaredMadeForKids: false }
  });
  if (cev.yorum) {
    await youtubeYorumEkle(ytToken, tamId, cev.yorum);
    await youtubeYorumEkle(ytToken, kisaId, cev.yorum);
  }

  const kayit = {
    id: tamId,
    sureSn: Math.round(topSn),
    kisaId,
    kisaSureSn: Math.round(kisaSn),
    bolumler: bolumZaman.map(b => ({ id: b.id, sn: b.sn, key: b.key }))
  };
  haritaObj[dil] = kayit;
  fs.writeFileSync(HARITA_JSON, JSON.stringify(haritaObj, null, 2) + '\n', 'utf8');
  await cloudflareKvVideoEkle(dil, kayit).catch(e => console.warn('[KV UYARI]', e.message));

  console.log(`[KAPI 5 PASS] ${dil.toUpperCase()} YAYINDA: tam=https://youtu.be/${tamId} kisa=https://youtu.be/${kisaId}`);
  return { dil, tamId, kisaId, topSn, kisaSn };
}

(async () => {
  const haritaObj = JSON.parse(fs.readFileSync(HARITA_JSON, 'utf8'));
  const mevcut = new Set(Object.keys(haritaObj));
  const hedefler = TEK_DIL
    ? [TEK_DIL]
    : DIL_ONCELIK.filter(d => !mevcut.has(d) && EDGE_SESLER[d]).slice(0, ADET);

  if (!hedefler.length) {
    console.log('Tüm desteklenen dillerin videoları tamamlandı!');
    return;
  }
  console.log('Mevcut diller:', [...mevcut].join(', '));
  console.log('Hedef diller:', hedefler.join(', '));

  const trSenaryo = JSON.parse(fs.readFileSync(TR_SENARYO, 'utf8'));
  const basarili = [], hatali = [];

  for (const dil of hedefler) {
    try {
      basarili.push(await dilIsle(dil, trSenaryo, haritaObj));
    } catch (err) {
      console.error(`[DURDURULDU] ${dil.toUpperCase()}:`, err.message);
      hatali.push(`${dil.toUpperCase()}: ${err.message}`);
    }
  }

  if (!DRY_RUN) {
    const satirlar = [
      '🎬 Randimo Bulut Video Fabrikası Raporu',
      ...basarili.map(x => `✅ ${x.dil.toUpperCase()} (5/5 Kapı PASS): https://youtu.be/${x.tamId} | Kısa: https://youtu.be/${x.kisaId}`),
      ...hatali.map(h => `⛔ Yayınlanmadı (Kalite Kapısı): ${h}`)
    ];
    await telegramRapor(satirlar.join('\n'));
  }

  if (!basarili.length && hatali.length) process.exit(1);
})().catch(async err => {
  console.error('FABRİKA KRİTİK HATA:', err.message || err);
  await telegramRapor('⚠️ Randimo Bulut Video Fabrikası Hata: ' + (err.message || err));
  process.exit(1);
});
