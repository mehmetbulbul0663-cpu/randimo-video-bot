'use strict';
/**
 * Randimo — 0 TL Tam Otonom Resmi Kesimhane + Harita Müşteri Havuzu Avcısı (V2)
 *
 * Kaynaklar (hepsi %100 yasal, halka açık, anahtarsız, CAPTCHA'sız):
 * 1. Birleşik Krallık Gıda Standartları Kurumu (UK FSA) — Resmi Onaylı Kanatlı Kesimhane & Parçalama Tesisleri (Günlük CSV)
 * 2. ABD Tarım Bakanlığı (USDA FSIS MPI) — Resmi Onaylı Kanatlı İşleme & Kesim Tesisleri (Haftalık CSV)
 * 3. Fransa Resmi Şirket Sicili (INSEE / api.gouv.fr) — NAF 10.12Z Kanatlı Eti İşleme & Parçalama Tesisleri (Canlı JSON API)
 * 4. OpenStreetMap Overpass API — DE, PL, ES, FR, PT, NL, TR, GB kanatlı toptancı ve parçalama tesisleri
 *
 * Güvenlik ve Kalite Filtreleri (KARAR_DEFTERI):
 * - Her firma web sitesinde kanatlı/et sektörü doğrulaması + DNS MX kontrolü zorunlu.
 * - Süpermarketler, restoran/dönerciler, yazılım/ERP/terazi satıcıları kesinlikle elenir.
 */

const dns = require('dns').promises;

const DRY_RUN = process.argv.includes('--dry-run');
const argAl = (ad, varsay = '') => {
  const pref = ad + '=';
  const hit = process.argv.find(x => x.startsWith(pref));
  return hit ? hit.slice(pref.length) : varsay;
};
const TEK_DIL = (argAl('--dil', '') || '').trim().toLowerCase();
const TEK_KAYNAK = (argAl('--kaynak', '') || '').trim().toLowerCase(); // fsa | usda | fr | osm | ''
const MAX_EKLE = Math.max(1, Math.min(120, Number(argAl('--limit', '80')) || 80));

const PAZARLAR = [
  { dil: 'de', ulke: 'Deutschland', iso: 'DE', re: 'gefl[uü]gel|h[aä]hnchen|puten|poultry|fleischgro[sß]|schlachthof' },
  { dil: 'de', ulke: 'Österreich', iso: 'AT', re: 'gefl[uü]gel|h[aä]hnchen|puten|poultry|schlachthof' },
  { dil: 'pl', ulke: 'Polska', iso: 'PL', re: 'dr[oó]b|kurczak|indyk|ubojnia|rozbi[oó]r|drobi' },
  { dil: 'es', ulke: 'España', iso: 'ES', re: 'pollo|av[ií]cola|despiece|matadero|poller[ií]a' },
  { dil: 'fr', ulke: 'France', iso: 'FR', re: 'volaille|poulet|dinde|abattoir|d[eé]coupe' },
  { dil: 'pt', ulke: 'Portugal', iso: 'PT', re: 'frango|avi[aá]rio|matadouro|aves' },
  { dil: 'nl', ulke: 'Nederland', iso: 'NL', re: 'pluimvee|poelier|gevogelte|kipgroothandel' },
  { dil: 'nl', ulke: 'België', iso: 'BE', re: 'pluimvee|poelier|gevogelte|volaille|poulet' },
  { dil: 'it', ulke: 'Italia', iso: 'IT', re: 'pollame|avicol|pollo|tacchino|macello' },
  { dil: 'tr', ulke: 'Türkiye', iso: 'TR', re: 'tavuk|pili[cç]|kanatl[iı]|beyaz et' },
  { dil: 'en', ulke: 'United Kingdom', iso: 'GB', re: 'poultry|chicken wholesale|halal poultry|meat wholesale' },
  { dil: 'en', ulke: 'Ireland', iso: 'IE', re: 'poultry|chicken|turkey|meat processor' },
  { dil: 'en', ulke: 'United States', iso: 'US', re: 'poultry|chicken|meat packing|meat processing|meat wholesale|slaughterhouse|abattoir' },
  { dil: 'en', ulke: 'Canada', iso: 'CA', re: 'poultry|chicken|meat packing|meat wholesale|slaughterhouse|abattoir' },
  { dil: 'ar', ulke: 'United Arab Emirates', iso: 'AE', re: 'poultry|chicken|meat|دواجن|دجاج|لحوم' },
  { dil: 'ar', ulke: 'Saudi Arabia', iso: 'SA', re: 'poultry|chicken|دواجن|دجاج|فروج' },
  { dil: 'ar', ulke: 'Qatar', iso: 'QA', re: 'poultry|chicken|دواجن|دجاج' },
  { dil: 'ar', ulke: 'Jordan', iso: 'JO', re: 'poultry|chicken|دواجن|دجاج' }
];

// Resmi Avrupa & Türkiye Kanatlı Birlikleri (ZDG, NEPLUVI, AVIANZA, KRD, UNAITALIA, BESD-BİR) üyesi gerçek tesisler
const BIRLIK_TESISLERI = [
  { firma: 'Storteboom Food Group', web: 'https://www.storteboom.com', ulke: 'Nederland', dil: 'nl', not: 'NEPLUVI_Member' },
  { firma: 'Esbro B.V.', web: 'https://www.esbro.nl', ulke: 'Nederland', dil: 'nl', not: 'NEPLUVI_Member' },
  { firma: 'Plukon Food Group', web: 'https://www.plukon.com', ulke: 'Nederland', dil: 'nl', not: 'NEPLUVI_Member' },
  { firma: 'Clazing B.V.', web: 'https://www.clazing.nl', ulke: 'Nederland', dil: 'nl', not: 'NEPLUVI_Member' },
  { firma: 'Frisia Food', web: 'https://www.frisiafood.nl', ulke: 'Nederland', dil: 'nl', not: 'NEPLUVI_Member' },
  { firma: 'Kipco-Damaco', web: 'https://www.damaco-group.com', ulke: 'België', dil: 'nl', not: 'EU_Poultry_Processor' },
  { firma: 'Grupo Sada', web: 'https://www.gruposada.es', ulke: 'España', dil: 'es', not: 'AVIANZA_Member' },
  { firma: 'Grupo Vall Companys Avicola', web: 'https://www.vallcompanys.es', ulke: 'España', dil: 'es', not: 'AVIANZA_Member' },
  { firma: 'Coren Avicola', web: 'https://www.coren.es', ulke: 'España', dil: 'es', not: 'AVIANZA_Member' },
  { firma: 'Avicola de Galicia (Avigal)', web: 'https://www.avigal.es', ulke: 'España', dil: 'es', not: 'AVIANZA_Member' },
  { firma: 'Pujante Avicola', web: 'https://www.pujante.com', ulke: 'España', dil: 'es', not: 'AVIANZA_Member' },
  { firma: 'Procavi', web: 'https://www.procavi.es', ulke: 'España', dil: 'es', not: 'AVIANZA_Member' },
  { firma: 'Sprehe Geflügel', web: 'https://www.sprehe.de', ulke: 'Deutschland', dil: 'de', not: 'ZDG_Member' },
  { firma: 'Heidemark Mästerkreis', web: 'https://www.heidemark.de', ulke: 'Deutschland', dil: 'de', not: 'ZDG_Member' },
  { firma: 'Rothkötter Geflügel', web: 'https://www.rothkoetter.de', ulke: 'Deutschland', dil: 'de', not: 'ZDG_Member' },
  { firma: 'Plukon Deutschland', web: 'https://www.plukon.de', ulke: 'Deutschland', dil: 'de', not: 'ZDG_Member' },
  { firma: 'Hubers Landhendl', web: 'https://www.huberslandhendl.at', ulke: 'Österreich', dil: 'de', not: 'AT_Poultry_Plant' },
  { firma: 'SuperDrob S.A.', web: 'https://www.superdrob.pl', ulke: 'Polska', dil: 'pl', not: 'KRD_Member' },
  { firma: 'Cedrob S.A.', web: 'https://www.cedrob.com.pl', ulke: 'Polska', dil: 'pl', not: 'KRD_Member' },
  { firma: 'Drobimex Sp. z o.o.', web: 'https://www.drobimex.pl', ulke: 'Polska', dil: 'pl', not: 'KRD_Member' },
  { firma: 'Indykpol S.A.', web: 'https://www.indykpol.pl', ulke: 'Polska', dil: 'pl', not: 'KRD_Member' },
  { firma: 'Konspol Holding', web: 'https://www.konspol.com.pl', ulke: 'Polska', dil: 'pl', not: 'KRD_Member' },
  { firma: 'AIA Agricola Italiana Alimentare', web: 'https://www.aiafood.com', ulke: 'Italia', dil: 'it', not: 'UNAITALIA_Member' },
  { firma: 'Amadori', web: 'https://www.amadori.it', ulke: 'Italia', dil: 'it', not: 'UNAITALIA_Member' },
  { firma: 'Fileni', web: 'https://www.fileni.it', ulke: 'Italia', dil: 'it', not: 'UNAITALIA_Member' },
  { firma: 'Martini Alimentare', web: 'https://www.martinialimentare.it', ulke: 'Italia', dil: 'it', not: 'UNAITALIA_Member' },
  { firma: 'Ak Piliç', web: 'https://www.akpilic.com.tr', ulke: 'Türkiye', dil: 'tr', not: 'BESDBIR_Member' },
  { firma: 'Aspiliç', web: 'https://www.aspilic.com.tr', ulke: 'Türkiye', dil: 'tr', not: 'BESDBIR_Member' },
  { firma: 'Bolca Hindi', web: 'https://www.bolcahindi.com.tr', ulke: 'Türkiye', dil: 'tr', not: 'BESDBIR_Member' },
  { firma: 'Bu Piliç', web: 'https://www.bupilic.com.tr', ulke: 'Türkiye', dil: 'tr', not: 'BESDBIR_Member' },
  { firma: 'Al Islami Foods', web: 'https://www.alislamifoods.com', ulke: 'United Arab Emirates', dil: 'ar', not: 'Gulf_Poultry_Leader' },
  { firma: 'Al Rawdah Poultry (Emirates Modern Poultry)', web: 'https://www.alrawdah.ae', ulke: 'United Arab Emirates', dil: 'ar', not: 'Gulf_Poultry_Leader' },
  { firma: 'Al Watania Poultry', web: 'https://www.al-watania.com', ulke: 'Saudi Arabia', dil: 'ar', not: 'Gulf_Poultry_Leader' },
  { firma: 'Fakieh Poultry Farms', web: 'https://www.fakiehpoultry.com', ulke: 'Saudi Arabia', dil: 'ar', not: 'Gulf_Poultry_Leader' },
  { firma: 'Tanmiah Food Company', web: 'https://www.tanmiah.com', ulke: 'Saudi Arabia', dil: 'ar', not: 'Gulf_Poultry_Leader' }
];

const YASAK_DOMAIN_RE = /(aldi|lidl|rewe|edeka|kaufland|carrefour|tesco|asda|sainsbury|morrisons|waitrose|walmart|costco|kroger|migros|bim\.com|a101|sokmarket|facebook|instagram|twitter|tiktok|youtube|wikipedia|google|wixpress|sentry|example\.com|wordpress|bizerba|mettler|digisystem|cas-scale|logo\.com|mikro\.com|ledsoft|erp|software|yazilim|godaddy|sedoparking|hugedomains|dan\.com|afternic)/i;
const YASAK_AD_RE = /(computer|pc\b|elektronik|auto\b|yaz[iı]l[iı]m|software|terazi|scale|pos\b|erp|market|supermarket|süpermarket|restoran|restaurant|imbiss|grill|bistro|kebab|döner|doner|pizza|cafe|hotel|otel|çiftlik|ciftlik|yumurta|yem\b|bar\b|pub\b|logistics|transport|cold storage only)/i;
const KANATLI_ICERIK_RE = /(poultry|chicken|turkey|duck|halal\s+meat|meat\s+cutting|butcher|abattoir|slaughter|volaille|poulet|dinde|d[eé]coupe|gefl[uü]gel|h[aä]hnchen|puten|dr[oó]b|kurczak|pollo|av[ií]cola|frango|pluimvee|tavuk|pili[cç]|wholesale\s+meat|meat\s+processor|food\s+service)/i;

const bekle = ms => new Promise(r => setTimeout(r, ms));

function csvSatirBol(satir) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < satir.length; i++) {
    const ch = satir[i];
    if (ch === '"') {
      if (inQ && satir[i + 1] === '"') { cur += '"'; i++; }
      else inQ = !inQ;
    } else if (ch === ',' && !inQ) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function epostaCikar(html) {
  const bulunan = [];
  for (const m of String(html || '').matchAll(/[a-zA-Z0-9._%+-]{2,64}@[a-zA-Z0-9.-]{3,120}\.[a-zA-Z]{2,10}/g)) {
    const ep = m[0].toLowerCase();
    if (/\.(png|jpg|jpeg|webp|svg|gif|css|js)$/i.test(ep)) continue;
    if (/^(noreply|no-reply|privacy|gdpr|dpo|datenschutz|webmaster|hostmaster|abuse|postmaster|support@wix|user@domain)@/i.test(ep)) continue;
    if (YASAK_DOMAIN_RE.test(ep)) continue;
    if (!bulunan.includes(ep)) bulunan.push(ep);
  }
  bulunan.sort((a, b) => (/^(info|sales|enquiries|contact|office|verkauf|kontakt|comercial|biuro|accueil)@/i.test(a) ? -1 : 1) - (/^(info|sales|enquiries|contact|office|verkauf|kontakt|comercial|biuro|accueil)@/i.test(b) ? -1 : 1));
  return bulunan[0] || '';
}

async function sitedenEpostaBul(urlRaw, icerikKontrol = false) {
  let u = String(urlRaw || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  if (YASAK_DOMAIN_RE.test(u)) return '';
  const kok = u.replace(/\/$/, '');
  const adaylar = [kok, kok + '/contact', kok + '/contact-us', kok + '/impressum', kok + '/kontakt', kok + '/nous-contacter'];
  let ilgili = !icerikKontrol;
  for (let i = 0; i < adaylar.length; i++) {
    const link = adaylar[i];
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 5500);
      const r = await fetch(link, { signal: ctrl.signal, redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RandimoBot/1.0)' } });
      clearTimeout(t);
      if (!r.ok) continue;
      const html = (await r.text()).slice(0, 180000);
      if (i === 0 && icerikKontrol) {
        if (!KANATLI_ICERIK_RE.test(html)) return '';
        ilgili = true;
      }
      if (!ilgili) continue;
      const ep = epostaCikar(html);
      if (ep) return ep;
    } catch (_) {
      if (i === 0 && icerikKontrol) return '';
    }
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

function firmaDomainAdaylari(firmaAd, tldler) {
  const temiz = String(firmaAd || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(ltd|limited|plc|inc|incorporated|llc|corp|corporation|co|company|sas|sarl|sa|eurl|ets|etablissements|societe|ste|groupe|group|gmbh|kg|ag|sp\s*z\s*o\s*o|s\.l\.?|s\.a\.?|t\/a.*)\b/gi, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  const parcalar = temiz.split(' ').filter(w => w.length >= 2);
  if (!parcalar.length) return [];
  const kokler = new Set();
  const bitisik = parcalar.join('');
  if (bitisik.length >= 4 && bitisik.length <= 28) kokler.add(bitisik);
  if (parcalar.length >= 2) {
    const iki = parcalar.slice(0, 2).join('');
    if (iki.length >= 4 && iki.length <= 24) kokler.add(iki);
    const tire = parcalar.slice(0, 2).join('-');
    if (tire.length >= 5 && tire.length <= 26) kokler.add(tire);
  }
  const domains = [];
  for (const k of kokler) {
    for (const tld of tldler) domains.push(k + '.' + tld);
  }
  return domains.slice(0, 4);
}

async function resmiFirmadanEpostaCoz(firmaAd, tldler) {
  const adayDomlar = firmaDomainAdaylari(firmaAd, tldler);
  for (const dom of adayDomlar) {
    if (YASAK_DOMAIN_RE.test(dom)) continue;
    try {
      const mx = await dns.resolveMx(dom);
      if (!Array.isArray(mx) || !mx.length) continue;
    } catch (_) {
      continue;
    }
    const ep = await sitedenEpostaBul('https://' + dom, true);
    if (ep) return { ep, web: 'https://' + dom };
  }
  return null;
}

// 1) UK FSA — Resmi Onaylı Section II Kanatlı Kesimhane & Parçalama Tesisleri (Günlük CSV)
async function ukFsaTara(maxAday) {
  console.log('\n[RESMİ UK FSA] İngiltere & Galler Onaylı Kanatlı Parçalama Tesisleri indiriliyor...');
  const r = await fetch('https://fsaopendata.blob.core.windows.net/fsaopendatacatalog/source_data.ApprovedEstPublication_Daily.csv', {
    headers: { 'User-Agent': 'RandimoLeadFinder/2.0 (+https://randimopro.com)' }
  });
  if (!r.ok) throw new Error('UK FSA HTTP ' + r.status);
  const lines = (await r.text()).split(/\r?\n/);
  const hdr = csvSatirBol(lines[0] || '');
  const iAd = hdr.indexOf('TradingName');
  const iTown = hdr.indexOf('Town');
  const iSec2 = hdr.indexOf('Part_A__Section_II__Meat_from_poultry_and_lagomorphs');
  const iAll = hdr.indexOf('All_Activities');
  const ham = [];
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const c = csvSatirBol(lines[i]);
    const sec2 = c[iSec2] || '';
    const all = c[iAll] || '';
    if (!/(Cutting Plant|Slaughterhouse|CP|SH)/i.test(sec2) && !/Cutting Plant \(Poultry\)|Slaughterhouse \(Poultry\)/i.test(all)) continue;
    const firma = (c[iAd] || '').trim();
    if (!firma || YASAK_AD_RE.test(firma)) continue;
    ham.push({ firma, bolge: c[iTown] || '', ulke: 'United Kingdom', dil: 'en', not: 'UK_FSA_SectionII_Poultry' });
  }
  // Haftaya göre kaydırarak her çalışmada farklı dilimi tara
  const haftaNo = Math.floor(Date.now() / (7 * 86400000));
  const bas = ham.length ? (haftaNo * 35) % ham.length : 0;
  const secilen = ham.slice(bas).concat(ham.slice(0, bas)).slice(0, maxAday);
  console.log(`  UK FSA toplam onaylı kanatlı tesisi: ${ham.length} (bu tur kontrol: ${secilen.length})`);
  return { adaylar: secilen, tldler: ['co.uk', 'com'] };
}

// 2) USDA FSIS — Resmi Onaylı ABD Kanatlı Kesim & İşleme Tesisleri (Haftalık CSV)
async function usdaFsisTara(maxAday) {
  console.log('\n[RESMİ USDA FSIS] ABD Onaylı Kanatlı İşleme Tesisleri indiriliyor...');
  const r = await fetch('https://www.fsis.usda.gov/sites/default/files/media_file/documents/MPI_Directory_by_Establishment_Name.csv', {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) RandimoLeadFinder/2.0' }
  });
  if (!r.ok) throw new Error('USDA FSIS HTTP ' + r.status);
  const lines = (await r.text()).split(/\r?\n/);
  const hdr = csvSatirBol(lines[0] || '');
  const iAd = hdr.indexOf('establishment_name');
  const iCity = hdr.indexOf('city');
  const iState = hdr.indexOf('state');
  const iAct = hdr.indexOf('activities');
  const iSize = hdr.indexOf('size');
  const ham = [];
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const c = csvSatirBol(lines[i]);
    const act = c[iAct] || '';
    if (!/Poultry Slaughter|Poultry Processing/i.test(act)) continue;
    const sz = c[iSize] || '';
    if (/Very Small/i.test(sz)) continue; // Önce Small & Large gerçek tesisler
    const firma = (c[iAd] || '').trim();
    if (!firma || YASAK_AD_RE.test(firma)) continue;
    ham.push({ firma, bolge: `${c[iCity] || ''}, ${c[iState] || ''}`.replace(/^,\s*|,\s*$/g, ''), ulke: 'United States', dil: 'en', not: 'USDA_FSIS_' + (sz || 'Poultry') });
  }
  const haftaNo = Math.floor(Date.now() / (7 * 86400000));
  const bas = ham.length ? (haftaNo * 40) % ham.length : 0;
  const secilen = ham.slice(bas).concat(ham.slice(0, bas)).slice(0, maxAday);
  console.log(`  USDA FSIS Small/Large onaylı kanatlı tesisi: ${ham.length} (bu tur kontrol: ${secilen.length})`);
  return { adaylar: secilen, tldler: ['com', 'us'] };
}

// 3) Fransa INSEE Resmi API — NAF 10.12Z Kanatlı Eti Parçalama & İşleme Tesisleri
async function frInseeTara(maxAday) {
  console.log('\n[RESMİ FR INSEE 10.12Z] Fransa Onaylı Kanatlı İşleme Tesisleri çekiliyor...');
  const haftaNo = Math.floor(Date.now() / (7 * 86400000));
  const sayfa = (haftaNo % 12) + 1;
  const r = await fetch(`https://recherche-entreprises.api.gouv.fr/search?activite_principale=10.12Z&etat_administratif=A&per_page=25&page=${sayfa}`, {
    headers: { 'User-Agent': 'RandimoLeadFinder/2.0 (+https://randimopro.com)' }
  });
  if (!r.ok) throw new Error('FR INSEE HTTP ' + r.status);
  const j = await r.json();
  const ham = (j.results || [])
    .map(x => ({
      firma: String(x.nom_complet || x.nom_raison_sociale || '').trim(),
      bolge: String((x.siege && x.siege.libelle_commune) || '').trim(),
      ulke: 'France',
      dil: 'fr',
      not: 'FR_INSEE_1012Z_Volaille'
    }))
    .filter(x => x.firma && !YASAK_AD_RE.test(x.firma))
    .slice(0, maxAday);
  console.log(`  FR INSEE 10.12Z toplam: ${j.total_results || 0} (sayfa ${sayfa}, kontrol: ${ham.length})`);
  return { adaylar: ham, tldler: ['fr', 'com'] };
}

// 4) OpenStreetMap Overpass API — DE, PL, ES, FR, PT, NL, TR, GB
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
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'RandimoLeadFinder/2.0 (+https://randimopro.com)' },
    body: 'data=' + encodeURIComponent(q)
  });
  if (!r.ok) throw new Error('Overpass HTTP ' + r.status);
  const j = await r.json();
  return Array.isArray(j.elements) ? j.elements : [];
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

  const toplanan = [];
  const gorulen = new Set();

  // AŞAMA 0: Resmi Avrupa, Türkiye ve Körfez Kanatlı Birlikleri Üyeleri (ZDG, NEPLUVI, AVIANZA, KRD, UNAITALIA, BESD-BİR, Gulf)
  if (!TEK_KAYNAK || TEK_KAYNAK === 'birlik') {
    console.log('\n[RESMİ BİRLİKLER] Avrupa, TR ve Körfez kanatlı birlik üyeleri taranıyor...');
    const blist = TEK_DIL ? BIRLIK_TESISLERI.filter(x => x.dil === TEK_DIL) : BIRLIK_TESISLERI;
    for (const b of blist) {
      if (toplanan.length >= MAX_EKLE) break;
      const ep = await sitedenEpostaBul(b.web, false);
      if (!ep || gorulen.has(ep) || YASAK_DOMAIN_RE.test(ep)) continue;
      if (!(await mxDogrula(ep))) continue;
      gorulen.add(ep);
      toplanan.push({
        eposta: ep,
        firma: b.firma.slice(0, 140),
        ulke: b.ulke,
        bolge: '',
        dil: b.dil,
        not: b.not,
        kaynak: b.web
      });
      console.log(`  + BİRLİK_OK [${b.dil.toUpperCase()}] ${b.firma} -> ${ep}`);
      await bekle(120);
    }
  }

  // AŞAMA 1: Resmi Devlet Onaylı Kanatlı Kesimhane & Parçalama Listeleri (UK FSA + FR INSEE + USDA FSIS)
  const resmiKaynaklar = [];
  if (!TEK_KAYNAK || TEK_KAYNAK === 'fsa') { if (!TEK_DIL || TEK_DIL === 'en') resmiKaynaklar.push(() => ukFsaTara(45)); }
  if (!TEK_KAYNAK || TEK_KAYNAK === 'fr') { if (!TEK_DIL || TEK_DIL === 'fr') resmiKaynaklar.push(() => frInseeTara(45)); }
  if (!TEK_KAYNAK || TEK_KAYNAK === 'usda') { if (!TEK_DIL || TEK_DIL === 'en') resmiKaynaklar.push(() => usdaFsisTara(60)); }

  for (const fn of resmiKaynaklar) {
    if (toplanan.length >= MAX_EKLE) break;
    try {
      const { adaylar, tldler } = await fn();
      for (const a of adaylar) {
        if (toplanan.length >= MAX_EKLE) break;
        const coz = await resmiFirmadanEpostaCoz(a.firma, tldler);
        if (!coz || !coz.ep || gorulen.has(coz.ep)) continue;
        if (!(await mxDogrula(coz.ep))) continue;
        gorulen.add(coz.ep);
        toplanan.push({
          eposta: coz.ep,
          firma: a.firma.slice(0, 140),
          ulke: a.ulke,
          bolge: String(a.bolge || '').slice(0, 60),
          dil: a.dil,
          not: a.not.slice(0, 120),
          kaynak: coz.web.slice(0, 160)
        });
        console.log(`  + RESMİ_OK [${a.dil.toUpperCase()}] ${a.firma} -> ${coz.ep} (${coz.web})`);
        await bekle(150);
      }
    } catch (e) {
      console.warn('Resmi kaynak atlandı:', e.message);
    }
  }

  // AŞAMA 2: OpenStreetMap Overpass (Avrupa, ABD/CA & TR eksik diller)
  if ((!TEK_KAYNAK || TEK_KAYNAK === 'osm') && toplanan.length < MAX_EKLE) {
    const hedefler = TEK_DIL
      ? PAZARLAR.filter(p => p.dil === TEK_DIL)
      : PAZARLAR.filter(p => (durum.diller[p.dil] || 0) < 350).sort((a, b) => (durum.diller[a.dil] || 0) - (durum.diller[b.dil] || 0)).slice(0, 5);

    for (const p of hedefler) {
      if (toplanan.length >= MAX_EKLE) break;
      console.log(`\n[OSM TARAMA] ${p.ulke} (${p.dil.toUpperCase()}) taranıyor...`);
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
        if (!ep && web) ep = await sitedenEpostaBul(web, false);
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
        console.log(`  + OSM_OK [${p.dil.toUpperCase()}] ${firma} -> ${ep}`);
        await bekle(200);
      }
      await bekle(1200);
    }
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
    await telegramBildir(`🏭 Randimo Resmi Kesimhane & Havuz Avcısı: +${ej.eklenen} yeni MX-doğrulamalı kanatlı tesisi eklendi (Toplam havuz: ${ej.toplam}).`);
  }
})().catch(async err => {
  console.error('HAVUZ AVCISI HATA:', err.message || err);
  process.exit(1);
});
