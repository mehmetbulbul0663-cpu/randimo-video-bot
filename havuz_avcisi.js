'use strict';
/**
 * Randimo — 0 TL Tam Otonom Haftalık Müşteri Havuzu Doldurucu
 *
 * OpenStreetMap Overpass API (ücretsiz, anahtarsız, CAPTCHA'sız) üzerinden gerçek
 * kanatlı/et parçalama tesisleri ve toptancıları bulur, kendi web sitelerinden
 * halka açık kurumsal e-postaları ayıklar, DNS MX doğrulaması yapar;
 * dev marketleri ve yazılım/terazi bayilerini (KARAR_DEFTERI) otomatik eler,
 * eksik dillerdeki havuzu randimopro.com kuyruğuna ekler.
 */

const dns = require('dns').promises;

const DRY_RUN = process.argv.includes('--dry-run');
const argAl = (ad, varsay = '') => {
  const pref = ad + '=';
  const hit = process.argv.find(x => x.startsWith(pref));
  return hit ? hit.slice(pref.length) : varsay;
};
const TEK_DIL = (argAl('--dil', '') || '').trim().toLowerCase();
const MAX_EKLE = Math.max(1, Math.min(40, Number(argAl('--limit', '25')) || 25));

const PAZARLAR = [
  { dil: 'de', ulke: 'Deutschland', iso: 'DE', re: 'gefl[uü]gel|h[aä]hnchen|puten|poultry|fleischgro[sß]|schlachthof' },
  { dil: 'pl', ulke: 'Polska', iso: 'PL', re: 'dr[oó]b|kurczak|indyk|ubojnia|rozbi[oó]r|drobi' },
  { dil: 'es', ulke: 'España', iso: 'ES', re: 'pollo|av[ií]cola|despiece|matadero|poller[ií]a' },
  { dil: 'fr', ulke: 'France', iso: 'FR', re: 'volaille|poulet|dinde|abattoir|d[eé]coupe' },
  { dil: 'pt', ulke: 'Portugal', iso: 'PT', re: 'frango|avi[aá]rio|matadouro|aves' },
  { dil: 'nl', ulke: 'Nederland', iso: 'NL', re: 'pluimvee|poelier|gevogelte|kipgroothandel' },
  { dil: 'tr', ulke: 'Türkiye', iso: 'TR', re: 'tavuk|pili[cç]|kanatl[iı]|beyaz et' },
  { dil: 'en', ulke: 'United Kingdom', iso: 'GB', re: 'poultry|chicken wholesale|halal poultry|meat wholesale' }
];

const YASAK_DOMAIN_RE = /(aldi|lidl|rewe|edeka|kaufland|carrefour|tesco|walmart|migros|bim\.com|a101|sokmarket|facebook|instagram|twitter|tiktok|youtube|wikipedia|google|wixpress|sentry|example\.com|wordpress|bizerba|mettler|digisystem|cas-scale|logo\.com|mikro\.com|ledsoft|erp|software|yazilim)/i;
const YASAK_AD_RE = /(computer|pc\b|elektronik|auto\b|yaz[iı]l[iı]m|software|terazi|scale|pos\b|erp|market|supermarket|süpermarket|restoran|restaurant|imbiss|grill|bistro|kebab|döner|doner|pizza|cafe|hotel|otel|çiftlik|ciftlik|yumurta|yem\b|bar\b|pub\b)/i;

const bekle = ms => new Promise(r => setTimeout(r, ms));

async function overpassSorgula(pazar) {
  const q = `[out:json][timeout:35];
area["ISO3166-1"="${pazar.iso}"][admin_level=2]->.a;
(
  nwr["shop"~"butcher|poultry|wholesale"]["name"~"${pazar.re}",i](area.a);
  nwr["industrial"~"slaughterhouse|meat|food"]["name"~"${pazar.re}",i](area.a);
  nwr["wholesale"~"meat|poultry|food"]["name"~"${pazar.re}",i](area.a);
  nwr["craft"="butcher"]["name"~"${pazar.re}",i](area.a);
  nwr["company"]["name"~"${pazar.re}",i](area.a);
);
out tags 120;`;
  const r = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'RandimoLeadFinder/1.0 (+https://randimopro.com)' },
    body: 'data=' + encodeURIComponent(q)
  });
  if (!r.ok) throw new Error('Overpass HTTP ' + r.status);
  const j = await r.json();
  return Array.isArray(j.elements) ? j.elements : [];
}

function epostaCikar(html) {
  const bulunan = [];
  for (const m of String(html || '').matchAll(/[a-zA-Z0-9._%+-]{2,64}@[a-zA-Z0-9.-]{3,120}\.[a-zA-Z]{2,10}/g)) {
    const ep = m[0].toLowerCase();
    if (/\.(png|jpg|jpeg|webp|svg|gif|css|js)$/i.test(ep)) continue;
    if (/^(noreply|no-reply|privacy|gdpr|datenschutz|webmaster|hostmaster|abuse|postmaster)@/i.test(ep)) continue;
    if (YASAK_DOMAIN_RE.test(ep)) continue;
    if (!bulunan.includes(ep)) bulunan.push(ep);
  }
  bulunan.sort((a, b) => (/^(info|sales|contact|office|verkauf|kontakt|comercial|biuro)@/i.test(a) ? -1 : 1) - (/^(info|sales|contact|office|verkauf|kontakt|comercial|biuro)@/i.test(b) ? -1 : 1));
  return bulunan[0] || '';
}

async function sitedenEpostaBul(urlRaw) {
  let u = String(urlRaw || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  if (YASAK_DOMAIN_RE.test(u)) return '';
  const adaylar = [u, u.replace(/\/$/, '') + '/impressum', u.replace(/\/$/, '') + '/contact', u.replace(/\/$/, '') + '/kontakt'];
  for (const link of adaylar) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 7000);
      const r = await fetch(link, { signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RandimoBot/1.0)' } });
      clearTimeout(t);
      if (!r.ok) continue;
      const html = (await r.text()).slice(0, 180000);
      const ep = epostaCikar(html);
      if (ep) return ep;
    } catch (_) {}
  }
  return '';
}

async function mxDogrula(ep) {
  const dom = ep.split('@')[1];
  if (!dom || YASAK_DOMAIN_RE.test(dom)) return false;
  try {
    const mx = await dns.resolveMx(dom);
    return Array.isArray(mx) && mx.length > 0;
  } catch (_) {
    return false;
  }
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
  const botKey = (process.env.HAVUZ_BOT_KEY || '').trim();
  let durum = { toplam: 0, diller: {} };
  if (!DRY_RUN) {
    if (!botKey) throw new Error('HAVUZ_BOT_KEY eksik.');
    const dr = await fetch('https://randimopro.com/api/bot/havuz-durum', { headers: { 'X-Bot-Key': botKey } });
    if (!dr.ok) throw new Error('Havuz durum HTTP ' + dr.status);
    durum = await dr.json();
    console.log('Mevcut havuz:', durum.toplam, JSON.stringify(durum.diller));
  }

  // En az adayı olan dilleri önceliklendir (eşiği 80 altı olanlar)
  const hedefler = TEK_DIL
    ? PAZARLAR.filter(p => p.dil === TEK_DIL)
    : PAZARLAR.filter(p => (durum.diller[p.dil] || 0) < 80).sort((a, b) => (durum.diller[a.dil] || 0) - (durum.diller[b.dil] || 0)).slice(0, 3);

  if (!hedefler.length) {
    console.log('Tüm hedef dillerde havuz 80+ dolu, yeni tarama gerekmiyor.');
    return;
  }

  const toplanan = [];
  const gorulen = new Set();
  for (const p of hedefler) {
    console.log(`\n[TARAMA] ${p.ulke} (${p.dil.toUpperCase()}) taranıyor...`);
    let elems = [];
    try { elems = await overpassSorgula(p); } catch (e) { console.warn('Overpass atlandı:', e.message); continue; }
    console.log(`  Overpass aday: ${elems.length}`);

    for (const el of elems) {
      if (toplanan.length >= MAX_EKLE) break;
      const tags = el.tags || {};
      const firma = String(tags.name || '').trim();
      if (!firma || YASAK_AD_RE.test(firma)) continue;
      let ep = String(tags.email || tags['contact:email'] || '').trim().toLowerCase();
      const web = String(tags.website || tags['contact:website'] || '').trim();
      if (!ep && web) ep = await sitedenEpostaBul(web);
      if (!ep || gorulen.has(ep) || YASAK_DOMAIN_RE.test(ep)) continue;
      if (!(await mxDogrula(ep))) continue;

      gorulen.add(ep);
      toplanan.push({
        eposta: ep,
        firma: firma.slice(0, 140),
        ulke: p.ulke,
        bolge: String(tags['addr:city'] || '').slice(0, 60),
        dil: p.dil,
        not: String(tags.shop || tags.industrial || tags.craft || 'poultry_wholesale').slice(0, 120),
        kaynak: web.slice(0, 160)
      });
      console.log(`  + MX_OK [${p.dil.toUpperCase()}] ${firma} -> ${ep}`);
      await bekle(250);
    }
    await bekle(1500);
  }

  console.log(`\nToplam MX-doğrulamalı yeni tesis: ${toplanan.length}`);
  if (DRY_RUN || !toplanan.length) return;

  const ek = await fetch('https://randimopro.com/api/bot/havuz-ekle', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Bot-Key': botKey },
    body: JSON.stringify({ adaylar: toplanan })
  });
  const ej = await ek.json();
  if (!ek.ok) throw new Error('Havuz ekleme hata: ' + JSON.stringify(ej));
  console.log('HAVUZ GÜNCELLENDİ:', JSON.stringify(ej));
  if (ej.eklenen > 0) {
    await telegramBildir(`🧲 Randimo Haftalık Havuz Avcısı: +${ej.eklenen} yeni MX-doğrulamalı tesis eklendi (Toplam havuz: ${ej.toplam}).`);
  }
})().catch(async err => {
  console.error('HAVUZ AVCISI HATA:', err.message || err);
  process.exit(1);
});
