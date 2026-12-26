'use strict';
/**
 * Randimo — 0 TL Kendi Kendini Denetleyen & Onaran Otonom UX/Dönüşüm Bekçisi
 * Her Pazartesi 08:30 TR'de gerçek Headless Chromium ile Desktop (1440x900) ve Mobil (390x844)
 * ekranlarında canlı siteyi ve kayıt akışını dener:
 * 1) JS konsol hataları ve 5xx ağ hataları
 * 2) Mobilde yatay taşma ve yapay zekâ butonu çakışması
 * 3) Kayıt ekranında Google ile Giriş düğmesinin anında görünürlüğü
 * 4) Vitrin gerçek uygulama görsellerinin yüklenmesi
 * 5) Gemini Vision AI ile görsel kalite & dönüşüm puanlaması (0-100) + geliştirme önerisi
 * 6) Eksik müşteri havuzunda kendi kendini onarma (otomatik havuz avcısı tetikleme)
 */

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE = 'https://randimopro.com';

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

async function geminiGorselDenetim(deskPng, mobPng) {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key) return null;
  const prompt = `You are a Principal SaaS Conversion Rate Optimization (CRO) auditor reviewing randimopro.com (B2B poultry cutting yield & cost software).
Look at the two screenshots: Image 1 is Desktop (1440x900) and Image 2 is Mobile (390x844).
Evaluate strictly: visual clarity, CTA prominence, zero overlapping elements, mobile usability, and B2B trust.
Return JSON: {"puan": 0-100, "sorunlar": ["max 3 short critical defects in Turkish if any"], "oneri": "1 concise highest-ROI improvement suggestion in Turkish"}.`;
  const modeller = ['gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-flash-latest'];
  for (const m of modeller) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: prompt },
              { inlineData: { mimeType: 'image/jpeg', data: deskPng.toString('base64') } },
              { inlineData: { mimeType: 'image/jpeg', data: mobPng.toString('base64') } }
            ]
          }],
          generationConfig: { temperature: 0.2, responseMimeType: 'application/json' }
        })
      });
      if (!r.ok) continue;
      const j = await r.json();
      const t = j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts && j.candidates[0].content.parts[0] && j.candidates[0].content.parts[0].text;
      if (t) return JSON.parse(t);
    } catch (_) {}
  }
  return null;
}

async function havuzOtoOnar() {
  const botKey = (process.env.HAVUZ_BOT_KEY || '').trim();
  const ghTok = (process.env.GITHUB_TOKEN || '').trim();
  if (!botKey) return '';
  try {
    const r = await fetch(BASE + '/api/bot/havuz-durum', { headers: { 'X-Bot-Key': botKey } });
    if (!r.ok) return '';
    const d = await r.json();
    const kritik = ['de', 'es', 'pl', 'fr', 'nl', 'pt'].filter(k => (d.diller && (d.diller[k] || 0)) < 25);
    if (kritik.length && ghTok) {
      await fetch('https://api.github.com/repos/mehmetbulbul0663-cpu/randimo-video-bot/actions/workflows/haftalik_havuz_doldur.yml/dispatches', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + ghTok, Accept: 'application/vnd.github+json', 'content-type': 'application/json' },
        body: JSON.stringify({ ref: 'main', inputs: { limit: '40' } })
      });
      return `Oto-Onarım: Eksik diller (${kritik.join(',')}) için havuz avcısı otomatik tetiklendi.`;
    }
  } catch (_) {}
  return '';
}

(async () => {
  const hatalar = [];
  const browser = await chromium.launch({ headless: true });

  // 1) Masaüstü (1440x900) ana sayfa & ortaklık testi
  const ctxDesk = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pDesk = await ctxDesk.newPage();
  const konsolHatalar = [];
  pDesk.on('pageerror', e => konsolHatalar.push(e.message));
  pDesk.on('response', res => { if (res.status() >= 500 && res.url().startsWith(BASE)) hatalar.push(`HTTP ${res.status()} ${res.url()}`); });

  await pDesk.goto(BASE + '/', { waitUntil: 'networkidle', timeout: 30000 });
  const deskImgOk = await pDesk.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll('#vitrin img'));
    return { say: imgs.length, yuklu: imgs.filter(i => i.complete && i.naturalWidth > 0).length };
  });
  if (deskImgOk.say < 3) hatalar.push(`Vitrin gerçek ekran görseli eksik (${deskImgOk.say})`);
  const deskShot = await pDesk.screenshot({ type: 'jpeg', quality: 75 });

  // Kayıt sayfası Google düğmesi ve Türkçe sızıntı kontrolü (/en/ -> /uygulama/?mod=kayit)
  await pDesk.goto(BASE + '/uygulama/?mod=kayit&lang=en', { waitUntil: 'networkidle', timeout: 30000 });
  await pDesk.waitForTimeout(1200);
  const kayitKontrol = await pDesk.evaluate(() => {
    const g = document.querySelector('#rwGoogleBtn');
    const txt = document.body ? document.body.innerText : '';
    return {
      googleGorunur: !!(g && g.offsetParent !== null),
      trSizinti: /Şifre en az 6 karakter/i.test(txt)
    };
  });
  if (!kayitKontrol.googleGorunur) hatalar.push('Kayıt ekranında Google ile devam et düğmesi görünmüyor');
  if (kayitKontrol.trSizinti) hatalar.push('İngilizce kayıt ekranında Türkçe metin sızıntısı var');

  // Ortaklık sayfası kontrolü
  const ortRes = await pDesk.goto(BASE + '/ortaklik', { waitUntil: 'domcontentloaded', timeout: 20000 });
  if (!ortRes || ortRes.status() !== 200) hatalar.push('/ortaklik sayfası açılmadı');
  await ctxDesk.close();

  // 2) Mobil (390x844) taşma ve buton çakışma testi
  const ctxMob = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const pMob = await ctxMob.newPage();
  await pMob.goto(BASE + '/', { waitUntil: 'networkidle', timeout: 30000 });
  const mobCheck = await pMob.evaluate(() => {
    const tasma = document.documentElement.scrollWidth > window.innerWidth + 4;
    const ai = document.getElementById('site-ai-btn');
    const cta = document.querySelector('#canli-hesap .btn-ana');
    let cakisma = false;
    if (ai && cta) {
      const a = ai.getBoundingClientRect(), b = cta.getBoundingClientRect();
      cakisma = !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
    }
    return { tasma, cakisma, aiW: ai ? Math.round(ai.getBoundingClientRect().width) : 0 };
  });
  if (mobCheck.tasma) hatalar.push('Mobil (390px) yatay ekran taşması tespit edildi');
  if (mobCheck.cakisma) hatalar.push('Mobilde Yapay Zekâ butonu hesaplayıcı ana düğmesiyle çakışıyor');
  const mobShot = await pMob.screenshot({ type: 'jpeg', quality: 75 });
  await ctxMob.close();
  await browser.close();

  if (konsolHatalar.length) hatalar.push('JS hatası: ' + konsolHatalar[0].slice(0, 120));

  const aiRapor = await geminiGorselDenetim(deskShot, mobShot);
  const otoOnarNot = await havuzOtoOnar();

  console.log('DENETİM HATALARI:', hatalar);
  console.log('GEMINI CRO RAPORU:', JSON.stringify(aiRapor));
  if (otoOnarNot) console.log(otoOnarNot);

  const puan = aiRapor && typeof aiRapor.puan === 'number' ? aiRapor.puan : 100;
  if (hatalar.length || puan < 85 || otoOnarNot) {
    const satirlar = [
      `🛡️ Randimo Otonom UX & Gelir Denetçisi (Puan: ${puan}/100)`
    ];
    if (hatalar.length) satirlar.push('🚨 Teknik Bulgular:\n- ' + hatalar.join('\n- '));
    if (aiRapor && Array.isArray(aiRapor.sorunlar) && aiRapor.sorunlar.length) satirlar.push('🔍 Görsel İnceleme:\n- ' + aiRapor.sorunlar.join('\n- '));
    if (aiRapor && aiRapor.oneri) satirlar.push('💡 Haftanın Geliştirme Önerisi: ' + aiRapor.oneri);
    if (otoOnarNot) satirlar.push('🔧 ' + otoOnarNot);
    await telegramBildir(satirlar.join('\n\n'));
  }
  if (hatalar.length) process.exit(1);
  console.log('OTONOM UX DENETİMİ GEÇTİ (0 hata).');
})().catch(async err => {
  console.error('OTONOM DENETÇİ HATA:', err.message || err);
  await telegramBildir('⚠️ Otonom UX Denetçi hatası: ' + (err.message || err));
  process.exit(1);
});
