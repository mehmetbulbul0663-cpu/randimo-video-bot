'use strict';
/**
 * Randimo — 0 TL Haftalık Otomatik Vaka Kısa Videosu (YouTube Shorts + LinkedIn Metni)
 * Her Çarşamba 09:00 TR'de sektörel fire/barkod/maliyet vaka konusunu sırayla seçer (TR/EN/DE/ES),
 * Gemini ile 25-30 sn vurucu senaryo yazar, Edge-TTS seslendirir, gerçek Randimo ekranlarıyla
 * 1080x1920 dikey YouTube Short üretir, @randimopro kanalına yükler ve Telegram'a raporlar.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DRY_RUN = process.argv.includes('--dry-run');
const VAKALAR = [
  { dil: 'tr', ses: 'tr-TR-AhmetNeural', konu: 'Günde 5 ton tavuk işleyen tesiste %1 gizli firenin ayda 1.250 kg et kaybettirmesi ve anlık tespiti', etiket: '#tavukparcalama #randiman #maliyet #beyazet #randimo' },
  { dil: 'en', ses: 'en-US-AndrewNeural', konu: 'How 1% unnoticed shrinkage in a 5-ton/day poultry cutting plant loses 1,250 kg of meat every month', etiket: '#poultryprocessing #meatindustry #yieldmanagement #randimo' },
  { dil: 'de', ses: 'de-DE-ConradNeural', konu: 'Wie 1% unbemerkter Schwund in der Geflügelzerlegung bei 5 Tonnen pro Tag 1.250 kg Fleisch pro Monat kostet', etiket: '#gefluegel #zerlegung #fleischwirtschaft #randimo' },
  { dil: 'es', ses: 'es-ES-AlvaroNeural', konu: 'Cómo un 1% de merma oculta en una sala de despiece de pollo de 5 toneladas diarias pierde 1.250 kg al mes', etiket: '#avicultura #despiece #pollo #randimo' },
  { dil: 'tr', ses: 'tr-TR-AhmetNeural', konu: 'Yoğunlukta 10 kasa filetoya yanlış terazi barkodu basıldığında stok ve kâr hesabının nasıl şaştığı', etiket: '#terazi #barkod #tavuk #maliyet #randimo' },
  { dil: 'en', ses: 'en-US-AndrewNeural', konu: 'What happens to plant profit when wrong scale barcodes hit 10 crates of chicken breast during peak shift', etiket: '#poultryplant #scaleintegration #foodmanufacturing #randimo' },
  { dil: 'tr', ses: 'tr-TR-AhmetNeural', konu: 'Müşteri 400 kg göğüs istediğinde kaç kasa bütün piliç açılacağını ve elde kalacak yan ürünleri 1 saniyede görmek', etiket: '#tavuk #tershesap #toptanet #randimo' },
  { dil: 'en', ses: 'en-US-AndrewNeural', konu: 'Reverse cutting math: when a buyer orders 400 kg of breast fillet, how many whole birds to open and what byproducts remain', etiket: '#poultryyield #chickenprocessing #randimo' }
];

const YASAK_RE = /(30\s*g[uü]n|50\s*re[cç]ete|30\s*days|50\s*recipes|f[ıi]r[ıi]n|bakery|ross\s*308|cobb\s*500|\$\d+|€\d+|\d+\s*TL)/i;

const GEMINI_SES = { tr: 'Charon', en: 'Orus', de: 'Charon', es: 'Orus' };

function pcmToWav(pcmBuf, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const hdr = Buffer.alloc(44);
  hdr.write('RIFF', 0);
  hdr.writeUInt32LE(36 + pcmBuf.length, 4);
  hdr.write('WAVE', 8);
  hdr.write('fmt ', 12);
  hdr.writeUInt32LE(16, 16);
  hdr.writeUInt16LE(1, 20);
  hdr.writeUInt16LE(channels, 22);
  hdr.writeUInt32LE(sampleRate, 24);
  hdr.writeUInt32LE(byteRate, 28);
  hdr.writeUInt16LE(blockAlign, 32);
  hdr.writeUInt16LE(bitsPerSample, 34);
  hdr.write('data', 36);
  hdr.writeUInt32LE(pcmBuf.length, 40);
  return Buffer.concat([hdr, pcmBuf]);
}

async function geminiTtsUret(text, dil, outWav) {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key) throw new Error('GEMINI_API_KEY eksik');
  const voiceName = GEMINI_SES[dil] || 'Orus';
  const yon = `Pronounce brand "Randimo" crisply as "Ran-dee-mo" and domain "randimopro.com" clearly as "ran-dee-mo pro dot com". Read cleanly in natural "${dil}" broadcast pace. No trailing fillers or sounds.\n\n${text}`;
  const modeller = ['gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts'];
  let sonHata = '';
  for (const m of modeller) {
    for (let deneme = 1; deneme <= 2; deneme++) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            contents: [{ parts: [{ text: yon }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } }
            }
          })
        });
        const j = await r.json().catch(() => null);
        if (!r.ok) {
          sonHata = `${m} HTTP ${r.status}: ${j?.error?.message || ''}`;
          if (r.status === 404) break;
          await new Promise(res => setTimeout(res, 1500));
          continue;
        }
        const inline = j?.candidates?.[0]?.content?.parts?.find(p => p?.inlineData?.data)?.inlineData;
        if (!inline || !inline.data) { sonHata = `${m} boş ses`; continue; }
        const pcm = Buffer.from(inline.data, 'base64');
        const wavBuf = (inline.mimeType || '').includes('wav') ? pcm : pcmToWav(pcm, 24000, 1, 16);
        fs.writeFileSync(outWav, wavBuf);
        return m;
      } catch (e) {
        sonHata = e.message || String(e);
      }
    }
  }
  throw new Error('Gemini TTS başarısız: ' + sonHata);
}

async function geminiMetin(prompt) {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key) throw new Error('GEMINI_API_KEY eksik');
  const modeller = ['gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-flash-latest'];
  for (const m of modeller) {
    for (let deneme = 1; deneme <= 3; deneme++) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(key)}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.4, responseMimeType: 'application/json' }
          })
        });
        if (!r.ok) { if (r.status === 404) break; continue; }
        const j = await r.json();
        const txt = j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts && j.candidates[0].content.parts[0] && j.candidates[0].content.parts[0].text;
        if (txt) return JSON.parse(txt);
      } catch (_) {}
    }
  }
  throw new Error('Gemini senaryo üretilemedi');
}

async function ytTokenAl() {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.YT_CLIENT_ID || '',
      client_secret: process.env.YT_CLIENT_SECRET || '',
      refresh_token: process.env.YT_REFRESH_TOKEN || '',
      grant_type: 'refresh_token'
    })
  });
  const j = await r.json();
  if (!r.ok || !j.access_token) throw new Error('YT token hata: ' + JSON.stringify(j));
  return j.access_token;
}

async function telegramBildir(mesaj) {
  const bot = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!bot || !chat) return;
  await fetch(`https://api.telegram.org/bot${bot}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text: mesaj })
  }).catch(() => {});
}

(async () => {
  const haftaNo = Math.floor(Date.now() / (7 * 86400000));
  const vaka = VAKALAR[haftaNo % VAKALAR.length];
  console.log(`[VAKA SHORT] Dil=${vaka.dil.toUpperCase()} Konu=${vaka.konu}`);

  const senaryo = await geminiMetin(
    `You are a B2B poultry-processing industry executive copywriter for Randimo (randimopro.com).
Write a punchy 24-28 second YouTube Short voiceover script in language "${vaka.dil}" about: "${vaka.konu}".
STRICT RULES:
- ZERO fixed prices/currencies (no TL, $, €), ZERO "30 days / 50 recipes", ZERO bakery/bread, ZERO Ross/Cobb breed names.
- Hook in first 3 seconds with a real factory pain point.
- End with: try it free at randimopro.com.
Return JSON with keys: "baslik" (<=70 chars, engaging B2B title), "konusma" (55-75 words clean spoken narration, no emojis/markdown), "linkedin" (short 3-line executive LinkedIn post in same language with https://randimopro.com).`
  );

  const tumMetin = `${senaryo.baslik} ${senaryo.konusma} ${senaryo.linkedin}`;
  if (YASAK_RE.test(tumMetin)) throw new Error('Uyumluluk kapısı reddetti: yasak ifade tespit edildi');

  const workDir = path.join('/tmp', 'randimo_vaka_' + Date.now());
  fs.mkdirSync(workDir, { recursive: true });

  // Gerçek Randimo ekran görüntülerini canlı siteden indir
  const gorseller = ['panel.png', 'ozet.png', 'terazi.png'];
  const gYollar = [];
  for (const g of gorseller) {
    const r = await fetch('https://randimopro.com/img/' + g);
    if (!r.ok) throw new Error('Görsel indirilemedi: ' + g);
    const p = path.join(workDir, g);
    fs.writeFileSync(p, Buffer.from(await r.arrayBuffer()));
    gYollar.push(p);
  }

  // Seslendirme: Öncelik Gemini 2.5 TTS (GitHub IP engeline bağışık + fonetik marka kilidi), yedek Edge-TTS
  const sesHam = path.join(workDir, 'ses_ham.wav');
  const sesHamMp3 = path.join(workDir, 'ses_ham.mp3');
  const sesNorm = path.join(workDir, 'ses.wav');
  let sesKaynak = sesHam;
  try {
    const ttsModel = await geminiTtsUret(senaryo.konusma, vaka.dil, sesHam);
    console.log('TTS OK (Gemini):', ttsModel);
  } catch (ttsErr) {
    console.warn('Gemini TTS uyarı, Edge-TTS yedek deneniyor:', ttsErr.message || ttsErr);
    let edgeOk = false;
    for (let deneme = 1; deneme <= 3; deneme++) {
      try {
        execFileSync('edge-tts', ['--voice', vaka.ses, '--text', senaryo.konusma, '--write-media', sesHamMp3], { stdio: 'inherit' });
        sesKaynak = sesHamMp3;
        edgeOk = true;
        break;
      } catch (e) {
        if (deneme === 3) throw e;
        await new Promise(res => setTimeout(res, 2500 * deneme));
      }
    }
    if (!edgeOk) throw new Error('Seslendirme başarısız (Gemini ve Edge-TTS)');
  }
  execFileSync('ffmpeg', ['-y', '-i', sesKaynak, '-af', 'silenceremove=start_periods=1:start_silence=0.15:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_silence=0.25:start_threshold=-45dB,areverse,loudnorm=I=-16:TP=-1.5:LRA=11', sesNorm], { stdio: 'inherit' });

  const sureStr = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', sesNorm]).toString().trim();
  const sure = Math.max(15, Math.min(55, parseFloat(sureStr) || 26));
  const slaytSure = (sure / gYollar.length).toFixed(2);
  console.log(`Ses süresi: ${sure.toFixed(1)} sn (slayt başı ${slaytSure} sn)`);

  // 1080x1920 dikey YouTube Short montajı (lacivert kurumsal zemin + gerçek ekran yakınlaştırması)
  const mp4 = path.join(workDir, 'vaka_short.mp4');
  const fc = gYollar.map((_, i) =>
    `[${i}:v]scale=1040:-2:flags=lanczos,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=#0f213d,setsar=1,trim=duration=${slaytSure},setpts=PTS-STARTPTS[v${i}]`
  ).join(';') + `;${gYollar.map((_, i) => `[v${i}]`).join('')}concat=n=${gYollar.length}:v=1:a=0[vout]`;

  const ffArgs = [];
  for (const p of gYollar) ffArgs.push('-loop', '1', '-t', String(slaytSure), '-i', p);
  ffArgs.push('-i', sesNorm, '-filter_complex', fc, '-map', '[vout]', '-map', `${gYollar.length}:a`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', '-y', mp4);
  execFileSync('ffmpeg', ffArgs, { stdio: 'inherit' });

  if (DRY_RUN) {
    console.log('DRY_RUN TAMAM:', mp4, senaryo.baslik);
    return;
  }

  // Kanal doğrulamalı YouTube yükleme
  const token = await ytTokenAl();
  const chR = await fetch('https://www.googleapis.com/youtube/v3/channels?part=id&mine=true', { headers: { Authorization: 'Bearer ' + token } });
  const chJ = await chR.json();
  const chId = chJ && chJ.items && chJ.items[0] && chJ.items[0].id;
  if (chId !== 'UC0cLKddIrZWkulIp9NxBDNQ') throw new Error('Yanlış YouTube kanalı: ' + chId);

  const meta = {
    snippet: {
      title: `${senaryo.baslik} #Shorts`.slice(0, 99),
      description: `${senaryo.linkedin}\n\n${vaka.etiket}\nhttps://randimopro.com/`,
      categoryId: '28',
      defaultLanguage: vaka.dil
    },
    status: { privacyStatus: 'public', selfDeclaredMadeForKids: false }
  };
  const initR = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'video/mp4' },
    body: JSON.stringify(meta)
  });
  const uploadUrl = initR.headers.get('location');
  if (!initR.ok || !uploadUrl) throw new Error('YT upload init hata: ' + initR.status);

  const upOut = execFileSync('curl', ['-sS', '--retry', '3', '-X', 'PUT', '-H', 'Content-Type: video/mp4', '--data-binary', '@' + mp4, uploadUrl]).toString();
  const upJ = JSON.parse(upOut);
  if (!upJ || !upJ.id) throw new Error('YT upload yanıt hata: ' + upOut.slice(0, 300));
  const ytUrl = 'https://youtube.com/shorts/' + upJ.id;
  console.log('YOUTUBE YAYINLANDI:', ytUrl);

  // Opsiyonel Çoklu Kanal Meta Dağıtımı (Facebook Page Reels / Feed) — META_PAGE_ID ve META_PAGE_TOKEN bağlıysa otomatik atar
  const metaNotlar = [];
  const fbPageId = (process.env.META_PAGE_ID || '').trim();
  const fbToken = (process.env.META_PAGE_TOKEN || '').trim();
  if (fbPageId && fbToken) {
    try {
      const fbR = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(fbPageId)}/feed`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          message: `${senaryo.linkedin}\n\n▶ ${ytUrl}\n${vaka.etiket}`,
          link: ytUrl,
          access_token: fbToken
        })
      });
      if (fbR.ok) metaNotlar.push('Facebook Sayfası: YAYINLANDI');
    } catch (_) {}
  }

  await telegramBildir(`🎬 Haftalık Vaka Short Yayınlandı (${vaka.dil.toUpperCase()}):\n${ytUrl}${metaNotlar.length ? '\n' + metaNotlar.join('\n') : ''}\n\nLinkedIn / Reels Paylaşım Metni:\n${senaryo.linkedin}`);
})().catch(async err => {
  console.error('VAKA SHORT HATA:', err.message || err);
  await telegramBildir('⚠️ Haftalık Vaka Short hatası: ' + (err.message || err));
  process.exit(1);
});
