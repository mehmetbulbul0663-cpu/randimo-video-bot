'use strict';
/**
 * Randimo — 0 TL 7/24 Otomatik Canlı Gelir Hunisi Sağlık & Kalite Testi (Canary)
 * Her 6 saatte bir sitenin, 46 dilli uygulamanın, dönüşüm etiketlerinin, SEO sayfalarının,
 * video haritasının ve müşteri havuzunun sorunsuz çalıştığını canlı test eder.
 * Yalnızca gerçek bir arıza veya gerileme (regression) tespit ederse Telegram'a anında alarm atar.
 */

const BASE = 'https://randimopro.com';
const SAYFALAR = [
  { yol: '/', beklenen: ['AW-18476824631', 'canli-hesap', 'uygulama/?mod=kayit'] },
  { yol: '/en/', beklenen: ['AW-18476824631', 'canli-hesap'] },
  { yol: '/de/', beklenen: ['AW-18476824631'] },
  { yol: '/es/', beklenen: ['AW-18476824631'] },
  { yol: '/csb-system-alternative', beklenen: ['hesap_lead.js'] },
  { yol: '/marel-innova-alternative', beklenen: ['hesap_lead.js'] },
  { yol: '/excel-tavuk-maliyet-alternatifi', beklenen: ['hesap_lead.js'] },
  { yol: '/ortaklik', beklenen: ['/api/ortak-basvuru', 'AW-18476824631'] },
  { yol: '/hesap_lead.js', beklenen: ['AW-18476824631', '/api/hesap-lead'] },
  { yol: '/uygulama/', beklenen: ['web_kopru.js'] },
  { yol: '/uygulama/web_kopru.js', beklenen: ['AW-18476824631', 'ujGJCO7Cm9MdELfwt-pE', 'rwRefWa', 'referansBilgi'] }
];

const YASAK_METINLER = [/\b30\s*gün\b/i, /\b50\s*reçete\b/i, /\bross\s*308\b/i, /\bcobb\s*500\b/i];

async function telegramAlarm(mesaj) {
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
  const hatalar = [];
  const uyarilar = [];

  for (const s of SAYFALAR) {
    const t0 = Date.now();
    try {
      const r = await fetch(BASE + s.yol, { headers: { 'User-Agent': 'RandimoCanary/1.0' } });
      const ms = Date.now() - t0;
      const body = await r.text();
      if (!r.ok) {
        hatalar.push(`${s.yol} -> HTTP ${r.status}`);
        continue;
      }
      if (ms > 6000) uyarilar.push(`${s.yol} yavaş (${ms} ms)`);
      for (const b of s.beklenen) {
        if (!body.includes(b)) hatalar.push(`${s.yol} içinde eksik işaret: ${b}`);
      }
      if (s.yol === '/' || s.yol === '/en/') {
        for (const y of YASAK_METINLER) {
          if (y.test(body)) hatalar.push(`${s.yol} içinde yasak metin sızıntısı: ${y}`);
        }
      }
      console.log(`OK ${s.yol} (${r.status}, ${ms} ms, ${body.length} B)`);
    } catch (e) {
      hatalar.push(`${s.yol} erişim hatası: ${e.message}`);
    }
  }

  // Video haritası kontrolü
  try {
    const vr = await fetch(BASE + '/api/video-harita');
    if (!vr.ok) throw new Error('HTTP ' + vr.status);
    const vj = await vr.json();
    const harita = (vj && vj.harita) || vj || {};
    const diller = Object.keys(harita);
    for (const reqDil of ['tr', 'en', 'de', 'es']) {
      if (!harita[reqDil] || !harita[reqDil].id) hatalar.push(`/api/video-harita içinde ${reqDil.toUpperCase()} videosu eksik`);
    }
    console.log(`OK /api/video-harita (${diller.length} dil canlı: ${diller.join(', ')})`);
  } catch (e) {
    hatalar.push('/api/video-harita hata: ' + e.message);
  }

  // Sitemap kontrolü
  try {
    const sr = await fetch(BASE + '/sitemap.xml');
    const st = await sr.text();
    const urlSay = (st.match(/<loc>/g) || []).length;
    if (!sr.ok || urlSay < 40) hatalar.push(`/sitemap.xml eksik (${sr.status}, ${urlSay} URL)`);
    else console.log(`OK /sitemap.xml (${urlSay} URL)`);
  } catch (e) {
    hatalar.push('/sitemap.xml hata: ' + e.message);
  }

  // Müşteri havuzu kontrolü
  const botKey = (process.env.HAVUZ_BOT_KEY || '').trim();
  if (botKey) {
    try {
      const hr = await fetch(BASE + '/api/bot/havuz-durum', { headers: { 'X-Bot-Key': botKey } });
      if (!hr.ok) throw new Error('HTTP ' + hr.status);
      const hj = await hr.json();
      console.log(`OK /api/bot/havuz-durum (toplam=${hj.toplam}, diller=${JSON.stringify(hj.diller)})`);
      if ((hj.toplam || 0) < 50) uyarilar.push(`Müşteri havuzu azaldı: toplam ${hj.toplam}`);
    } catch (e) {
      hatalar.push('/api/bot/havuz-durum hata: ' + e.message);
    }
  }

  if (hatalar.length) {
    const ozet = `🚨 RANDIMO CANLI SAĞLIK ALARMI (${hatalar.length} hata):\n- ` + hatalar.join('\n- ');
    console.error(ozet);
    await telegramAlarm(ozet);
    process.exit(1);
  }
  if (uyarilar.length) {
    console.warn('UYARILAR:', uyarilar.join(' | '));
  }
  console.log('\nTÜM GELİR HUNİSİ CANLI TESTLERİ GEÇTİ (0 hata).');
})();
