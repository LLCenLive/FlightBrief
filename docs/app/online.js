/* Généré par scripts/build-web.js : ne pas modifier. */
(function(){
'use strict';
const VERSION = "2.5.0", FILES = {}, cache = {};
const base = p => String(p).split('/').pop();
const native = {
  path: { join: (...p) => p.filter(Boolean).join('/'), dirname: p => String(p).split('/').slice(0, -1).join('/') },
  fs: { readFileSync: p => { if (!(base(p) in FILES)) throw new Error('absent : ' + p); return FILES[base(p)]; }, statSync: p => { throw new Error('absent : ' + p); }, mkdirSync() {}, writeFileSync() {} }
};
const Buffer = { from: b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0)) };
const require = n => {
  if (native[n]) return native[n];
  if (n === './renderer/i18n.js') return window.FBI18N;
  if (!cache[n]) { cache[n] = { exports: {} }; MODS[n](cache[n], cache[n].exports); }
  return cache[n].exports;
};
const MODS = {
"./wx": function(module, exports){
/* Météo de la version en ligne. aviationweather.gov refuse les appels venant d'un site web : les METAR
   viennent de VATSIM et les TAF de MET Norway, remis au format d'aviationweather.gov attendu par l'interface. */

// « 222000Z » -> secondes Unix. Le mois n'est pas dans le message : on prend la date la plus proche de maintenant.
function dayTime(dd, hh, mm, now) {
  const n = new Date(now), at = m => Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + m, +dd, +hh, +mm);
  return [-1, 0, 1].map(at).reduce((a, b) => Math.abs(b - now) < Math.abs(a - now) ? b : a) / 1000;
}
const temp = s => s == null ? null : +s.replace('M', '-');

function parseMetar(raw, now = Date.now()) {
  const body = raw.replace(/\s(RMK|TEMPO|BECMG|NOSIG)\b.*$/s, ''), id = /^(?:METAR |SPECI )?([A-Z][A-Z0-9]{3}) (\d\d)(\d\d)(\d\d)Z/.exec(body);
  if (!id) return null;
  const w = /\s(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?(KT|MPS)\b/.exec(body), k = w && w[4] === 'MPS' ? 1.94384 : 1;
  const t = /\s(M?\d\d)\/(M?\d\d)?(?=\s|$)/.exec(body), q = /\s([QA])(\d{4})\b/.exec(body);
  const sm = /\s(?:(\d+) )?([PM])?(\d+)(?:\/(\d+))?SM\b/.exec(body), m = /\s(\d{4})(?:NDV)?(?=\s|$)/.exec(body.replace(/\s\d{4}\/\d{4}/g, ' ')), cavok = /\sCAVOK\b/.test(body);
  const miles = sm ? (+sm[1] || 0) + sm[3] / (sm[4] || 1) : cavok ? 6.21 : m ? (m[1] === '9999' ? 6.21 : m[1] / 1609.34) : null;
  const clouds = [...body.matchAll(/\s(FEW|SCT|BKN|OVC|VV)(\d{3})/g)].map(c => ({ cover: c[1], base: c[2] * 100 }));
  const ceil = Math.min(Infinity, ...clouds.filter(c => /BKN|OVC|VV/.test(c.cover)).map(c => c.base)), v = miles == null ? Infinity : miles;
  return {
    icaoId: id[1], rawOb: raw, obsTime: dayTime(id[2], id[3], id[4], now),
    wdir: w ? (w[1] === 'VRB' ? 'VRB' : +w[1]) : null, wspd: w ? Math.round(w[2] * k) : null, wgst: w && w[3] ? Math.round(w[3] * k) : null,
    visib: sm ? (sm[2] === 'P' || miles >= 10 ? '10+' : +miles.toFixed(2)) : miles == null ? null : miles >= 6.2 ? '6+' : +miles.toFixed(2),
    temp: t ? temp(t[1]) : null, dewp: t ? temp(t[2]) : null, altim: q ? (q[1] === 'Q' ? +q[2] : Math.round(q[2] / 100 * 338.639) / 10) : null,
    clouds, fltCat: miles == null && !clouds.length ? null : ceil < 500 || v < 1 ? 'LIFR' : ceil < 1000 || v < 3 ? 'IFR' : ceil <= 3000 || v <= 5 ? 'MVFR' : 'VFR'
  };
}
// MET Norway renvoie les derniers bulletins à la suite, chacun terminé par « = » : le plus récent est le dernier.
function parseTaf(text, now = Date.now()) {
  const raw = String(text).split('=').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean).pop();
  const p = raw && /\s(\d\d)(\d\d)\/(\d\d)(\d\d)\b/.exec(raw);
  return raw ? { rawTAF: raw, validTimeFrom: p ? dayTime(p[1], p[2], 0, now) : null, validTimeTo: p ? dayTime(p[3], p[4], 0, now) : null } : null;
}

const WX = 'https://aviationweather.gov/api/data/';
async function fetchWx(fetchFn, url, nameOf) {
  const u = new URL(url), ids = (u.searchParams.get('ids') || '').toUpperCase().split(',').filter(i => /^[A-Z0-9]{3,4}$/.test(i));
  if (!ids.length) return [];
  const taf = u.pathname.endsWith('/taf');
  const res = await fetchFn(taf ? 'https://api.met.no/weatherapi/tafmetar/1.0/taf.txt?icao=' + ids[0] : 'https://metar.vatsim.net/' + ids.join(','));
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const text = await res.text();
  if (taf) return [parseTaf(text)].filter(Boolean);
  return text.split('\n').map(l => l.trim()).filter(Boolean).map(l => parseMetar(l)).filter(Boolean).map(m => ({ ...m, name: nameOf(m.icaoId) }));
}
module.exports = { parseMetar, parseTaf, fetchWx, WX };

},
"./clean": function(module, exports){
/* Sauvegarde importée dans la version en ligne : le fichier peut venir de n'importe qui. L'interface
   insère les identifiants dans des onclick et certains champs dans le HTML : on retire ici de quoi y
   glisser du code. Le remplacement est toujours le même, les liens entre vols, avions et carrières tiennent. */
const text = s => s.replace(/<(?=[a-z/!?])/gi, '‹').replace(/\b(on[a-z]+)\s*=/gi, '$1:');
function clean(v, key) {
  if (typeof v === 'string') return key === 'planHtml' ? v : /^id$|Ids?$/.test(key || '') ? v.replace(/[^\w-]/g, '_') : text(v); // OFP : affiché dans une iframe sans script
  if (Array.isArray(v)) return v.map(x => clean(x, key));
  if (!v || typeof v !== 'object') return v;
  if (/^id$|Id$/.test(key || '')) return null;
  return Object.fromEntries(Object.entries(v).filter(([k]) => k !== '__proto__').map(([k, x]) => [text(k), clean(x, k)]));
}
module.exports = { clean };

},
"./online": function(module, exports){
/* =========================================================
   FlightBrief en ligne (v2.5)
   ---------------------------------------------------------
   Site statique (GitHub Pages) : même interface que l'appli, sans installation ni serveur.
   Ce fichier remplace preload.js et main.js : les données vivent dans ce navigateur (IndexedDB).
   Ce qui demande un accès au PC (simulateur, OBS, Twitch, téléphone…) n'est pas exposé, et
   l'interface le masque (.desktop-only). Assemblé par scripts/build-web.js, chargé en premier.
   ========================================================= */
window.FB_ONLINE = true;
document.documentElement.classList.add('online');
try { window.fbLang = localStorage.getItem('fbLang'); } catch (e) { /* stockage bloqué : langue du navigateur */ }

/* ---------------- Stockage ---------------- */
const req = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
let _idb = null;
function idb() {
  return _idb = _idb || new Promise((ok, ko) => {
    const r = indexedDB.open('flightbrief', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('shots', { keyPath: 'name' }); };
    r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
  });
}
const read = async (store, fn) => req(fn((await idb()).transaction(store).objectStore(store)));
async function write(store, fn) {
  const tx = (await idb()).transaction(store, 'readwrite');
  fn(tx.objectStore(store));
  return new Promise((ok, ko) => { tx.oncomplete = () => ok(true); tx.onerror = tx.onabort = () => ko(tx.error); });
}

function block(text) {
  const show = () => {
    const d = document.createElement('div');
    d.className = 'modal-overlay'; d.style.zIndex = 99999;
    d.innerHTML = '<div class="modal" style="text-align:center"><h3 data-no-i18n>FlightBrief</h3><p class="hint"></p><button class="btn primary">Recharger la page</button></div>';
    d.querySelector('p').textContent = text;
    d.querySelector('button').onclick = () => location.reload();
    document.body.appendChild(d);
  };
  if (document.body) show(); else addEventListener('DOMContentLoaded', show);
  return new Promise(() => {}); // l'appli ne démarre pas
}
// Un seul onglet : chacun garde tout le logbook en mémoire et l'enregistre en entier, deux s'écraseraient.
const alone = () => !navigator.locks ? Promise.resolve() : new Promise((ok, ko) => {
  navigator.locks.request('flightbrief', { signal: AbortSignal.timeout(2000) }, () => { ok(); return new Promise(() => {}); }).catch(ko);
});
async function loadDb() {
  try { await alone(); } catch (e) { return block('FlightBrief est déjà ouvert dans un autre onglet. Ferme-le, puis recharge cette page.'); }
  let json;
  // Sans lecture réussie, l'appli repartirait de zéro et écraserait le logbook au premier enregistrement.
  try { json = await read('kv', s => s.get('db')); } catch (e) { return block('Ce navigateur bloque le stockage des données (navigation privée ?). FlightBrief ne peut pas garder ton logbook ici.'); }
  return json ? JSON.parse(json) : null;
}
let warned = false;
async function saveDb(data) {
  try { await write('kv', s => s.put(JSON.stringify(data), 'db')); warned = false; return true; }
  catch (e) {
    if (!warned && window.FBNotice) FBNotice.show({ kind: 'err', title: 'Enregistrement impossible', text: 'Le stockage de ce navigateur est plein ou bloqué. Exporte tes données depuis Réglages → Données.', ms: 12000 });
    warned = true; throw e;
  }
}

/* ---------------- Fichiers ---------------- */
function pick(accept, multiple) {
  return new Promise(ok => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept; i.multiple = multiple;
    i.onchange = () => ok([...i.files]); i.oncancel = () => ok([]);
    i.click();
  });
}
function save(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const toDataUrl = blob => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(r.error); r.readAsDataURL(blob); });
const pad = n => String(n).padStart(2, '0');
const stamp = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;

/* ---------------- Aéroports, météo ---------------- */
let _air = null, airports = new Map(), runways = {};
const json = async f => { const r = await nativeFetch('data/' + f); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
const nativeFetch = window.fetch.bind(window);
const loadAir = () => _air = _air || json('airports.json').then(raw => { airports = require('./flydata').parseAirports(raw); }).catch(e => { _air = null; throw e; });
const lookupAirport = icao => airports.get(String(icao || '').trim().toUpperCase()) || null;
let _geo = null;
const loadGeo = () => _geo = _geo || Promise.all([loadAir(), json('runways.json').then(r => { runways = r; }), nativeFetch('data/cities.json').then(r => r.text()).then(t => { FILES['cities.json'] = t; })]).catch(e => { _geo = null; throw e; });

const Wx = require('./wx');
window.fetch = async (u, o) => {
  if (typeof u !== 'string' || !u.startsWith(Wx.WX)) return nativeFetch(u, o);
  await loadAir().catch(() => {});
  return new Response(JSON.stringify(await Wx.fetchWx(nativeFetch, u, ic => (lookupAirport(ic) || {}).name || '')));
};
const fetchAtc = async o => { await loadAir(); return require('./atc').fetchAtc(nativeFetch, { cacheDir: '', lookupAirport, ...o }); };
let _fly = null;
const fly = async () => {
  await loadGeo();
  return _fly = _fly || require('./flydata').createFlyData({ fetch: (u, o) => window.fetch(u, o), airports: () => airports, runways: () => runways, rendererDir: '', fetchAtc: () => fetchAtc({ networks: { vatsim: true, ivao: true } }) });
};

/* ---------------- API de l'interface (mêmes noms que preload.js) ---------------- */
window.api = {
  loadDb, saveDb,
  setLang: async l => { try { localStorage.setItem('fbLang', l); } catch (e) { /* le temps de la visite */ } return l; },
  copyToClipboard: t => navigator.clipboard.writeText(t),
  openExternal: async u => /^https?:\/\//i.test(u) && !!window.open(u, '_blank', 'noopener'),
  getVersion: async () => VERSION,
  reload: async () => location.reload(),
  getObsPort: async () => 0, getLiveOverlayPort: async () => 0, pushLiveUpdate() {}, pushLiveOverlayUpdate() {},
  lookupAirport: async i => { await loadAir(); return lookupAirport(i); },
  airportRunways: async i => { await loadGeo(); return runways[String(i || '').toUpperCase()] || []; },
  airportIndexInfo: async () => { try { await loadAir(); return { count: airports.size, error: null }; } catch (e) { return { count: 0, error: e.message }; } }
};
window.atc = {
  get: o => fetchAtc({ networks: (o && o.networks) || { vatsim: true, ivao: false }, force: !!(o && o.force) }),
  friends: async o => {
    await loadAir();
    const list = ((o && o.friends) || []).slice(0, 50).map(f => ({ network: f.network, id: String(f.id || ''), label: f.label || '' }));
    return require('./atc').findPilots(nativeFetch, { cacheDir: '', lookupAirport }, list);
  }
};
window.netEvents = { get: async force => { await loadAir(); return require('./events').fetchEvents(nativeFetch, { force: !!force, lookupAirport }); } };
window.fly = { suggest: async o => (await fly()).suggest(o), countries: async i => (await fly()).countries(i) };
window.logbookIO = {
  exportCsv: async csv => { const file = `logbook-${stamp(new Date())}.csv`; save(file, new Blob(['\ufeff' + csv], { type: 'text/csv' })); return { ok: true, file }; },
  exportFile: async (file, text) => { save(file, new Blob([text], { type: 'application/json' })); return { ok: true, file }; }
};

const urls = {}; // nom -> adresse blob: affichée
const info = (r, extra) => ({ name: r.name, ts: r.ts, url: urls[r.name] = urls[r.name] || URL.createObjectURL(r.blob), ...extra });
const getShot = name => read('shots', s => s.get(String(name)));
const putShot = async r => { await write('shots', s => s.put(r)); if (urls[r.name]) { URL.revokeObjectURL(urls[r.name]); delete urls[r.name]; } return info(r); };
window.shots = {
  setConfig: async () => ({ ok: true, hotkey: '' }), onTaken() {},
  capture: async () => ({ ok: false, error: "La capture d'écran demande l'appli Windows." }),
  list: async r => (await read('shots', s => s.getAll())).filter(x => (!r || !r.from || x.ts >= r.from) && (!r || !r.to || x.ts <= r.to)).sort((a, b) => a.ts - b.ts).map(x => info(x)),
  resolve: async names => (await Promise.all((names || []).map(getShot))).filter(Boolean).map(x => info(x)),
  remove: async name => { await write('shots', s => s.delete(name)); if (urls[name]) URL.revokeObjectURL(urls[name]); delete urls[name]; return true; },
  stats: async () => { const l = await read('shots', s => s.getAll()); return { count: l.length, sizeMb: Math.round(l.reduce((n, x) => n + x.blob.size, 0) / 1048576) }; },
  importFiles: async () => {
    const files = (await pick('image/jpeg,image/png,image/webp', true)).filter(f => /^image\/(jpeg|png|webp)$/.test(f.type)), out = [];
    for (const f of files) {
      const base = 'FB_' + stamp(new Date(f.lastModified)), ext = { 'image/png': '.png', 'image/webp': '.webp' }[f.type] || '.jpg';
      let name = base + ext, i = 2;
      while (await getShot(name)) name = `${base}_${i++}${ext}`;
      try { out.push(await putShot({ name, ts: f.lastModified, blob: new Blob([await f.arrayBuffer()], { type: f.type }) })); }
      catch (e) { FBNotice.show({ kind: 'err', title: 'Image non ajoutée', text: 'Le stockage de ce navigateur est plein ou bloqué.', ms: 9000 }); break; }
    }
    if (out.length && navigator.storage && navigator.storage.persist) navigator.storage.persist();
    return out;
  },
  add: async ({ ts, dataUrl }) => {
    const m = /^data:image\/(jpeg|png|webp);base64,/.exec(dataUrl || '');
    if (!m) return null;
    const base = 'FB_' + stamp(new Date(ts)), ext = m[1] === 'jpeg' ? '.jpg' : '.' + m[1];
    let name = base + ext, i = 2;
    while (await getShot(name)) name = `${base}_${i++}${ext}`;
    try { return await putShot({ name, ts, blob: await (await nativeFetch(dataUrl)).blob() }); } catch (e) { return null; }
  },
  dataUrl: async name => { const r = await getShot(name); return r ? toDataUrl(r.blob) : null; },
  original: async name => { const r = await getShot(name); return r ? { dataUrl: await toDataUrl(r.orig || r.blob), edit: r.edit || null } : null; },
  // dataUrl null = retour à l'image d'origine.
  saveEdit: async (name, dataUrl, edit) => {
    const r = await getShot(name);
    if (!r) return { ok: false, error: 'Capture introuvable.' };
    const orig = r.orig || r.blob;
    try { return { ok: true, ...await putShot(dataUrl ? { ...r, orig, edit, blob: await (await nativeFetch(dataUrl)).blob() } : { name, ts: r.ts, blob: orig }) }; }
    catch (e) { return { ok: false, error: e.message || String(e) }; }
  },
  logo: async () => 'icon.png'
};

const Discord = require('./discord');
const webhook = async () => (await read('kv', s => s.get('webhook'))) || '';
window.discord = {
  info: async () => ({ configured: !!(await webhook()) }),
  setWebhook: async url => {
    const u = String(url || '').trim();
    if (u && !Discord.isWebhookUrl(u)) return { ok: false, error: "Ce n'est pas une adresse de webhook Discord (https://discord.com/api/webhooks/…)." };
    await write('kv', s => u ? s.put(u, 'webhook') : s.delete('webhook'));
    return { ok: true, configured: !!u };
  },
  post: async (text, dataUrl) => Discord.postDiscord(nativeFetch, await webhook(), text, dataUrl ? Discord.parseImage(dataUrl) : null)
};

const Bug = require('./bugreport');
window.bugReport = {
  prepare: async o => ({ diag: { 'FlightBrief': VERSION + ' (en ligne)', 'Navigateur': navigator.userAgent, 'Langue': FBI18N.lang, 'Écran': o.screen, 'Vols': o.flights }, logs: Bug.tailLog((o.uiErrors || []).map(String).join('\n'), {}, 10) }),
  open: async r => { const { url, truncated } = Bug.issueUrl(r); window.open(url, '_blank', 'noopener'); return { ok: true, truncated, text: Bug.reportMarkdown(r) }; },
  text: async r => Bug.reportMarkdown(r)
};

/* ---------------- Transfert des données avec l'appli ---------------- */
window.FBOnline = {
  exportData: async () => {
    await saveDbNow();
    save(`flightbrief-data-${stamp(new Date()).slice(0, 10)}.json`, new Blob([await read('kv', s => s.get('db'))], { type: 'application/json' }));
  },
  importData: async () => {
    const [f] = await pick('.json,application/json', false);
    if (!f) return;
    let d = null;
    try { d = require('./clean').clean(JSON.parse(await f.text())); } catch (e) { /* message ci-dessous */ }
    if (!d || !Array.isArray(d.logbook)) return FBNotice.show({ kind: 'err', title: 'Import impossible', text: "Ce fichier n'est pas une sauvegarde FlightBrief (flightbrief-data-….json).", ms: 9000 });
    if (db.logbook.length && !confirm(`Remplacer les ${db.logbook.length} vols de ce navigateur par les ${d.logbook.length} vols du fichier ?`)) return;
    try { await saveDb(d); } catch (e) { return; } // déjà signalé
    window.saveDbNow = async () => {}; // la page garde l'ancien logbook en mémoire jusqu'au rechargement
    window.api.saveDb = async () => true;
    if (navigator.storage && navigator.storage.persist) await Promise.race([navigator.storage.persist(), new Promise(r => setTimeout(r, 3000))]);
    location.reload();
  }
};
addEventListener('fb:ready', () => adminShow('app'), { once: true });

},
"./flydata": function(module, exports){
/* =========================================================
   FlightBrief — aéroports, pays et « Où voler aujourd'hui ? »
   ---------------------------------------------------------
   Partagé par l'appli (main.js) et la version en ligne (web/online.js) : l'accès aux fichiers
   et au réseau est fourni par l'appelant.
   ========================================================= */
const { suggest, pickDiverse, bestRunwayFt } = require('./suggest');
const cabinGeo = require('./cabin-geo');
const { https } = require('./events');

// Accepte plusieurs formats d'airports.json (tableau de tableaux [icao, nom, lat, lon, alt],
// tableau d'objets, ou objet indexé par OACI) : un format inattendu ne doit plus vider
// silencieusement tout l'index (globe sans aéroport, distances inconnues...).
function airportFromEntry(entry, key) {
  if (Array.isArray(entry)) {
    const [icao, name, lat, lon, elevFt] = entry;
    return { icao, name, lat: +lat, lon: +lon, elevFt };
  }
  if (entry && typeof entry === 'object') {
    const icao = entry.icao || entry.ident || entry.gps_code || entry.id || key;
    const lat = entry.lat ?? entry.latitude ?? entry.latitude_deg;
    const lon = entry.lon ?? entry.lng ?? entry.longitude ?? entry.longitude_deg;
    return { icao, name: entry.name || '', lat: +lat, lon: +lon, elevFt: entry.elevFt ?? entry.elevation_ft ?? entry.elev ?? null };
  }
  return null;
}
function parseAirports(raw) {
  const map = new Map();
  const entries = Array.isArray(raw) ? raw.map(e => [null, e]) : Object.entries(raw || {});
  for (const [key, e] of entries) {
    const a = airportFromEntry(e, key);
    if (a && a.icao && Number.isFinite(a.lat) && Number.isFinite(a.lon)) map.set(String(a.icao).trim().toUpperCase(), a);
  }
  return map;
}

// d : { fetch, airports() -> Map, runways() -> { ICAO: [pistes] }, rendererDir, fetchAtc() -> stations }
function createFlyData(d) {
  const lookupAirport = icao => d.airports().get(String(icao || '').trim().toUpperCase()) || null;

  /* ---- v1.7 — gratte-pays : pays de chaque aéroport (ville la plus proche, hors ligne) ---- */
  let countryTotals = null;
  const countryOfAirport = a => { const c = a && cabinGeo.nearest(a.lat, a.lon, 200); return c ? c.cc : null; };
  function countries(icaos) {
    cabinGeo.load(d.rendererDir);
    // Total par pays : aéroports avec une piste revêtue d'au moins 2 500 ft (calculé une fois).
    if (!countryTotals) {
      countryTotals = {};
      const runways = d.runways();
      for (const a of d.airports().values()) {
        if (bestRunwayFt(runways[a.icao], true) < 2500) continue;
        const cc = countryOfAirport(a);
        if (cc) countryTotals[cc] = (countryTotals[cc] || 0) + 1;
      }
    }
    const byIcao = {}, names = {};
    (Array.isArray(icaos) ? icaos : []).slice(0, 5000).forEach(ic => {
      const cc = countryOfAirport(lookupAirport(ic));
      if (cc) { byIcao[ic] = cc; names[cc] = names[cc] || cabinGeo.countryName(cc); }
    });
    return { byIcao, names, totals: countryTotals };
  }

  /* ---- v1.7 — events VATSIM (API publique, gardés 15 min) : ICAO -> event ---- */
  let _vatsimEvents = null;
  async function vatsimEvents() {
    if (_vatsimEvents && Date.now() - _vatsimEvents.at < 15 * 60000) return _vatsimEvents.map;
    try {
      const res = await d.fetch('https://my.vatsim.net/api/v2/events/latest');
      const j = res.ok ? await res.json() : { data: [] }, map = new Map();
      (j.data || []).filter(e => e.type !== 'Controller Examination').forEach(e => (e.airports || []).forEach(a => {
        const ic = String(a.icao || '').toUpperCase();
        if (/^[A-Z]{4}$/.test(ic) && !map.has(ic)) map.set(ic, { name: String(e.name || '').slice(0, 80), start: Date.parse(e.start_time), end: Date.parse(e.end_time), link: https(e.link) });
      }));
      _vatsimEvents = { at: Date.now(), map };
      return map;
    } catch (e) { return _vatsimEvents ? _vatsimEvents.map : new Map(); }
  }

  /* ---- v1.7 — « Où voler aujourd'hui ? » : destinations selon le temps dispo, l'avion et la météo réelle ---- */
  async function flySuggest(o) {
    o = o || {};
    const from = lookupAirport(String(o.from || '').toUpperCase());
    if (!from) return { ok: false, error: 'Aéroport de départ inconnu : indique un code OACI (ou ton aéroport de base dans le Profil).' };
    // ATC en ligne (VATSIM + IVAO) et events VATSIM : en parallèle, sans bloquer si un service ne répond pas.
    const timeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);
    const [atcData, events] = await Promise.all([
      o.atc === false ? null : timeout(d.fetchAtc().catch(() => null), 8000),
      o.events === false ? null : timeout(vatsimEvents(), 8000)
    ]);
    const atc = new Map();
    ['vatsim', 'ivao'].forEach(netw => ((atcData && atcData[netw] && atcData[netw].ok && atcData[netw].stations) || []).forEach(st => {
      if (!st.ap || !['DEL', 'GND', 'TWR', 'APP', 'DEP'].includes(st.facility)) return;
      const e = atc.get(st.ap.icao) || { nets: [], facs: [] };
      if (!e.nets.includes(netw)) e.nets.push(netw);
      if (!e.facs.includes(st.facility)) e.facs.push(st.facility);
      atc.set(st.ap.icao, e);
    }));
    const r = suggest(d.airports().values(), d.runways(), {
      from, minutes: Math.max(20, Math.min(900, +o.minutes || 60)), profile: o.profile, speedKt: +o.speedKt || null,
      visited: new Set((o.visited || []).map(String)), count: 12, mode: ['new', 'fav', 'any'].includes(o.mode) ? o.mode : 'new',
      favCounts: o.favCounts && typeof o.favCounts === 'object' ? o.favCounts : {}, atc, preferAtc: !!o.preferAtc, events: events || new Map()
    });
    // Météo réelle des candidats : on garde de préférence les terrains qui publient un METAR.
    let wx = {};
    try {
      const ids = [from.icao, ...r.list.map(c => c.icao)].join(',');
      const res = await d.fetch(`https://aviationweather.gov/api/data/metar?ids=${encodeURIComponent(ids)}&format=json`);
      (res.ok ? await res.json() : []).forEach(m => { wx[m.icaoId] = { raw: m.rawOb, cat: m.fltCat || null, wdir: m.wdir, wspd: m.wspd, wgst: m.wgst || null }; });
    } catch (e) { wx = {}; }
    const withWx = r.list.filter(c => wx[c.icao] || c.event); // un event passe même sans METAR
    const list = pickDiverse(withWx.length >= 3 ? withWx : r.list, 3).map(c => ({ ...c, wx: wx[c.icao] || null }));
    return { ok: true, from: { icao: from.icao, name: from.name, wx: wx[from.icao] || null }, targetNm: r.targetNm, list, atcCount: atc.size, eventsCount: events ? events.size : null };
  }
  return { countries, suggest: flySuggest };
}

module.exports = { parseAirports, createFlyData };

},
"./suggest": function(module, exports){
/* =========================================================
   FlightBrief — « Où voler aujourd'hui ? » (v1.7)
   ---------------------------------------------------------
   Propose quelques destinations depuis un aéroport, pour le temps dont on dispose :
   distance compatible avec la vitesse de l'avion, piste assez longue (et revêtue pour les
   avions de ligne), directions variées, et selon les préférences :
     • mode « new » : terrains jamais visités ; « fav » : tes terrains préférés (logbook) ;
     • contrôleurs en ligne (VATSIM / IVAO) au terrain d'arrivée ;
     • event VATSIM en cours à l'heure d'arrivée (fenêtre de distance élargie pour eux).
   La météo réelle (METAR) est ajoutée ensuite par le processus principal.
   ========================================================= */
const PROFILES = {
  light:  { speedKt: 110, overheadMin: 10, minRwyFt: 1500, paved: false },
  medium: { speedKt: 430, overheadMin: 25, minRwyFt: 5900, paved: true },
  heavy:  { speedKt: 480, overheadMin: 30, minRwyFt: 8000, paved: true },
  jumbo:  { speedKt: 490, overheadMin: 30, minRwyFt: 9500, paved: true }
};
const PAVED = /ASP|CON|PEM|BIT|TAR|ASF|PAV|BRI|MAC/i;
// Terrains militaires et hélistations : écartés (pas de quoi y poser un vol de ligne fictif).
const MILITARY = /\b(RAF|RNAS|Air Base|AB|Air Force|Airbase|Naval|NAS|Army|Military|Militar|Base Aérienne|Base aérienne|BA \d+|Fliegerhorst|CFB|Station Airfield|Heliport|Héliport|Hospital)\b/i;

function nm(a, b) {
  const R = 3440.065, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function bearing(a, b) {
  const r = Math.PI / 180, y = Math.sin((b.lon - a.lon) * r) * Math.cos(b.lat * r);
  const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lon - a.lon) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}
// Plus longue piste utilisable (revêtue si demandé), hors hélistations.
function bestRunwayFt(rwys, paved) {
  return (rwys || []).filter(w => !/^H/.test(w.le || '') && (!paved || PAVED.test(w.surface || ''))).reduce((m, w) => Math.max(m, w.lengthFt || 0), 0);
}

// airports : itérable de { icao, name, lat, lon } ; runways : { ICAO: [piste…] }.
// opts : { from, minutes, profile, speedKt, visited:Set, count, random(), mode: 'new'|'fav'|'any',
//          favCounts: { ICAO: nb de passages }, atc: Map(ICAO -> { nets:[…], facs:[…] }), preferAtc,
//          events: Map(ICAO -> { name, start, end, link }), now }
function suggest(airports, runways, opts) {
  const p = { ...(PROFILES[opts.profile] || PROFILES.medium) };
  if (opts.speedKt) p.speedKt = opts.speedKt;
  const from = opts.from;
  const flightMin = Math.max(10, (opts.minutes || 60) - p.overheadMin);
  const target = flightMin / 60 * p.speedKt, lo = target * 0.75, hi = target * 1.1;
  const rnd = opts.random || Math.random, visited = opts.visited || new Set(), mode = opts.mode || 'new';
  const fav = opts.favCounts || {}, atc = opts.atc || new Map(), events = opts.events || new Map(), now = opts.now || Date.now();
  const cands = [];
  for (const a of airports) {
    if (a.icao === from.icao || !/^[A-Z]{4}$/.test(a.icao) || MILITARY.test(a.name || '')) continue;
    const d = nm(from, a), special = events.has(a.icao) || (mode === 'fav' && fav[a.icao]);
    if (d < (special ? target * 0.55 : lo) || d > (special ? target * 1.35 : hi)) continue;
    const rwy = bestRunwayFt(runways[a.icao], p.paved);
    if (rwy < p.minRwyFt) continue;
    const estMin = Math.round(d / p.speedKt * 60 + p.overheadMin), arrival = now + estMin * 60000;
    const ev = events.get(a.icao), evOn = ev && arrival >= ev.start - 3600000 && arrival <= ev.end;
    const at = atc.get(a.icao), atcScore = at ? (at.facs.some(f => f === 'TWR' || f === 'APP') ? 1 : 0.5) : 0;
    let score = rnd() * 0.8 + Math.min(rwy, 12000) / 60000 + atcScore * (opts.preferAtc ? 1.6 : 0.4) + (evOn ? 2.5 : 0);
    if (mode === 'new' && !visited.has(a.icao)) score += 1;
    if (mode === 'fav' && fav[a.icao]) score += Math.min(2, 0.6 * Math.log2(1 + fav[a.icao]));
    cands.push({ icao: a.icao, name: a.name, lat: a.lat, lon: a.lon, distanceNm: Math.round(d), bearing: bearing(from, a), runwayFt: rwy, isNew: !visited.has(a.icao),
      visits: fav[a.icao] || 0, favPick: mode === 'fav' && !!fav[a.icao], atc: at || null, event: evOn ? ev : null, estMin, score });
  }
  cands.sort((x, y) => y.score - x.score);
  return { targetNm: Math.round(target), profile: p, list: pickDiverse(cands, opts.count || 3).map(({ score, ...c }) => c), pool: cands.length };
}
// Directions variées : au moins 60° entre deux propositions quand c'est possible (liste déjà triée).
// Les events et les terrains préférés passent toujours : on les veut, même dans la même direction.
function pickDiverse(list, n) {
  const out = [];
  for (const c of list) { if (out.length >= n) break; if (c.event || c.visits > 0 && c.favPick || out.every(o => Math.abs(((o.bearing - c.bearing + 540) % 360) - 180) >= 60)) out.push(c); }
  for (const c of list) { if (out.length >= n) break; if (!out.includes(c)) out.push(c); }
  return out;
}

module.exports = { suggest, pickDiverse, PROFILES, nm, bestRunwayFt };

},
"./cabin-geo": function(module, exports){
/* =========================================================
   FlightBrief — villes du monde (v1.7)
   ---------------------------------------------------------
   Index local des villes (renderer/data/cities.json, d'après GeoNames, CC BY 4.0) :
   toutes les communes de plus de 1 000 habitants des pays francophones, et les villes
   de plus de 15 000 habitants ailleurs. Format compact : [nom, pays, lat, lon, pop/100].
   Sert à : !maville (géocodage hors ligne), « Vue du hublot » (ville survolée, pays),
   noms de villes des aéroports (titre du stream, carte postale).
   Aucune requête réseau.
   ========================================================= */
const fs = require('fs');
const path = require('path');

let cities = null;        // [{ name, cc, lat, lon, pop, key }]
let grid = null;          // "lat|lon" (cases de 1°) -> [index]
let byKey = null;         // nom normalisé -> [index] (du plus peuplé au moins peuplé)
let loadError = null;

const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/^(saint|sainte)[\s-]/, m => m.startsWith('sainte') ? 'ste ' : 'st ')
  .replace(/[\s-](saint|sainte)[\s-]/g, m => m.includes('sainte') ? ' ste ' : ' st ')
  .replace(/['’`.]/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

function load(rendererDir) {
  if (cities || loadError) return cities;
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(rendererDir, 'data', 'cities.json'), 'utf-8'));
    cities = raw.map(r => ({ name: r[0], cc: r[1], lat: r[2], lon: r[3], pop: (r[4] || 0) * 100 }));
    grid = new Map(); byKey = new Map();
    cities.forEach((c, i) => {
      const g = Math.floor(c.lat) + '|' + Math.floor(c.lon);
      if (!grid.has(g)) grid.set(g, []);
      grid.get(g).push(i);
      c.key = norm(c.name);
      if (!byKey.has(c.key)) byKey.set(c.key, []);
      byKey.get(c.key).push(i); // le fichier est trié par population décroissante
    });
  } catch (e) { loadError = e.message || String(e); cities = null; }
  return cities;
}

const R_KM = 6371;
function distKm(lat1, lon1, lat2, lon2) {
  const toR = Math.PI / 180, dLat = (lat2 - lat1) * toR, dLon = (lon2 - lon1) * toR;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}
function bearingDeg(lat1, lon1, lat2, lon2) {
  const toR = Math.PI / 180, y = Math.sin((lon2 - lon1) * toR) * Math.cos(lat2 * toR);
  const x = Math.cos(lat1 * toR) * Math.sin(lat2 * toR) - Math.sin(lat1 * toR) * Math.cos(lat2 * toR) * Math.cos((lon2 - lon1) * toR);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

// Villes dans un rayon (km), triées par distance.
function around(lat, lon, radiusKm, minPop) {
  if (!cities) return [];
  const dLat = Math.ceil(radiusKm / 111) , dLon = Math.ceil(radiusKm / (111 * Math.max(0.15, Math.cos(lat * Math.PI / 180))));
  const out = [];
  for (let a = Math.floor(lat) - dLat; a <= Math.floor(lat) + dLat; a++) {
    for (let o = Math.floor(lon) - dLon; o <= Math.floor(lon) + dLon; o++) {
      const cell = grid.get(a + '|' + (((o + 180) % 360 + 360) % 360 - 180));
      if (!cell) continue;
      for (const i of cell) {
        const c = cities[i];
        if (minPop && c.pop < minPop) continue;
        const d = distKm(lat, lon, c.lat, c.lon);
        if (d <= radiusKm) out.push({ ...c, distKm: d });
      }
    }
  }
  return out.sort((x, y) => x.distKm - y.distKm);
}
function nearest(lat, lon, maxKm, minPop) {
  for (const r of [25, 60, 120, maxKm || 250]) {
    const list = around(lat, lon, r, minPop);
    if (list.length) return list[0];
    if (r >= (maxKm || 250)) break;
  }
  return null;
}
// Ville « remarquable » vue du hublot : compromis taille / proximité.
// Avec le cap de l'avion, on privilégie ce qui est devant ou sur le côté plutôt que derrière.
function notable(lat, lon, hdg) {
  const list = around(lat, lon, 90, 20000);
  if (!list.length) return null;
  const behind = c => hdg == null ? 1 : (Math.abs(((bearingDeg(lat, lon, c.lat, c.lon) - hdg + 540) % 360) - 180) > 110 ? 0.25 : 1);
  return list.map(c => ({ c, s: c.pop / Math.pow(c.distKm + 12, 2) * behind(c) })).sort((a, b) => b.s - a.s)[0].c;
}
// Ville « de référence » d'un aéroport : la grande ville proche plutôt que la commune voisine
// (Marseille pour LFML, pas Marignane ; Paris pour LFPG, pas Roissy).
function cityOf(lat, lon) {
  const list = around(lat, lon, 40, 5000);
  if (list.length) return list.map(c => ({ c, s: c.pop / Math.pow(c.distKm + 6, 2) })).sort((a, b) => b.s - a.s)[0].c;
  return nearest(lat, lon, 60);
}
// Pays sous l'avion : celui de la ville la plus proche (null au-dessus de la mer / loin de tout).
function countryAt(lat, lon) {
  const c = nearest(lat, lon, 140);
  return c && c.distKm <= 140 ? c.cc : null;
}

// Géocodage de « !maville » : « Lyon », « Valence ES », « Saint-Malo », « Kingston, CA »…
function geocode(query) {
  if (!cities) return null;
  let q = String(query || '').trim().slice(0, 60);
  let cc = null;
  const m = q.match(/^(.*?)[\s,]+\(?([A-Za-z]{2})\)?$/);
  if (m && m[1].length >= 2) {
    const code = m[2].toUpperCase();
    if (countryName(code) !== code) { q = m[1]; cc = code; }
  }
  let key = norm(q);
  if (!key) return null;
  // Noms français des grandes villes étrangères (GeoNames donne le nom local ou anglais).
  const exo = _exoGet(key, cc);
  if (exo && (!cc || cc === exo[1])) { key = norm(exo[0]); cc = exo[1]; }
  let ids = byKey.get(key) || [];
  if (!ids.length) {
    // Tolérance : « st etienne » / « saint etienne », tirets, etc. sont déjà normalisés ;
    // sinon on cherche un nom qui commence par la saisie (« Clermont » -> Clermont-Ferrand).
    for (const [k, v] of byKey) { if (k.startsWith(key + ' ')) { ids = ids.concat(v); } }
    ids.sort((a, b) => cities[b].pop - cities[a].pop);
  }
  if (cc) ids = ids.filter(i => cities[i].cc === cc);
  if (!ids.length) return null;
  // Préférence aux pays francophones à population égale ou proche (public de la chaîne).
  const FR = new Set(['FR', 'BE', 'CH', 'LU', 'MC', 'CA']);
  const best = ids.map(i => cities[i]).sort((a, b) => (b.pop * (FR.has(b.cc) ? 3 : 1)) - (a.pop * (FR.has(a.cc) ? 3 : 1)))[0];
  return { name: best.name, cc: best.cc, lat: best.lat, lon: best.lon, pop: best.pop };
}

const EXONYMS = Object.fromEntries(Object.entries({
  'Bruxelles': ['Brussels', 'BE'], 'Anvers': ['Antwerpen', 'BE'], 'Gand': ['Gent', 'BE'], 'Bruges': ['Brugge', 'BE'], 'Malines': ['Mechelen', 'BE'], 'Louvain': ['Leuven', 'BE'], 'Ostende': ['Oostende', 'BE'],
  'Bâle': ['Basel', 'CH'], 'Zurich': ['Zürich', 'CH'], 'Berne': ['Bern', 'CH'],
  'Londres': ['London', 'GB'], 'Édimbourg': ['Edinburgh', 'GB'], 'Douvres': ['Dover', 'GB'], 'Cantorbéry': ['Canterbury', 'GB'], 'Dublin': ['Dublin', 'IE'],
  'Barcelone': ['Barcelona', 'ES'], 'Séville': ['Sevilla', 'ES'], 'Saragosse': ['Zaragoza', 'ES'], 'Valence ES': ['Valencia', 'ES'], 'Majorque': ['Palma', 'ES'], 'Saint-Sébastien': ['San Sebastián', 'ES'],
  'Lisbonne': ['Lisbon', 'PT'], 'Porto': ['Porto', 'PT'],
  'Cologne': ['Köln', 'DE'], 'Aix-la-Chapelle': ['Aachen', 'DE'], 'Mayence': ['Mainz', 'DE'], 'Francfort': ['Frankfurt am Main', 'DE'], 'Hambourg': ['Hamburg', 'DE'], 'Munich': ['Munich', 'DE'], 'Brême': ['Bremen', 'DE'], 'Fribourg-en-Brisgau': ['Freiburg', 'DE'], 'Sarrebruck': ['Saarbrücken', 'DE'], 'Trèves': ['Trier', 'DE'], 'Dresde': ['Dresden', 'DE'], 'Nuremberg': ['Nuremberg', 'DE'],
  'Venise': ['Venice', 'IT'], 'Gênes': ['Genoa', 'IT'], 'Florence': ['Florence', 'IT'], 'Naples': ['Naples', 'IT'], 'Turin': ['Turin', 'IT'], 'Milan': ['Milan', 'IT'], 'Rome': ['Rome', 'IT'], 'Vérone': ['Verona', 'IT'], 'Bologne': ['Bologna', 'IT'], 'Palerme': ['Palermo', 'IT'],
  'Vienne AT': ['Vienna', 'AT'], 'Varsovie': ['Warsaw', 'PL'], 'Cracovie': ['Kraków', 'PL'], 'Prague': ['Prague', 'CZ'], 'Moscou': ['Moscow', 'RU'], 'Saint-Pétersbourg': ['Saint Petersburg', 'RU'], 'Athènes': ['Athens', 'GR'], 'Copenhague': ['Copenhagen', 'DK'],
  'La Haye': ['The Hague', 'NL'], 'Amsterdam': ['Amsterdam', 'NL'], 'Rotterdam': ['Rotterdam', 'NL'],
  'Alger': ['Algiers', 'DZ'], 'Marrakech': ['Marrakesh', 'MA'], 'Le Caire': ['Cairo', 'EG'], 'Pékin': ['Beijing', 'CN'], 'Nouvelle-Orléans': ['New Orleans', 'US'], 'La Nouvelle-Orléans': ['New Orleans', 'US'], 'Québec': ['Québec', 'CA']
}).map(([k, v]) => {
  const m = k.match(/^(.*) ([A-Z]{2})$/);
  return m ? [norm(m[1]) + '|' + m[2], [v[0], v[1], true]] : [norm(k), [v[0], v[1], false]];
}));
// Recherche « Vienne AT » / « Valence ES » : clé composée nom|pays.
const _exoGet = (key, cc) => EXONYMS[key + '|' + cc] || EXONYMS[key];

const I18N = require('./renderer/i18n.js');
const _dn = {};
// Nom du pays dans la langue de l'appli (ou celle demandée).
function countryName(cc, lang) {
  if (!cc) return '';
  const l = lang || I18N.lang;
  try { _dn[l] = _dn[l] || new Intl.DisplayNames([l], { type: 'region' }); return _dn[l].of(cc) || cc; } catch (e) { return cc; }
}
function flag(cc) {
  if (!/^[A-Z]{2}$/.test(cc || '')) return '';
  return String.fromCodePoint(...[...cc].map(ch => 0x1F1E6 + ch.charCodeAt(0) - 65));
}

module.exports = { load, around, nearest, notable, cityOf, countryAt, geocode, countryName, flag, distKm, bearingDeg, norm, info: () => ({ count: cities ? cities.length : 0, error: loadError }) };

},
"./atc": function(module, exports){
/* =========================================================
   FlightBrief — contrôleurs en ligne VATSIM + IVAO (v1.5)
   ---------------------------------------------------------
   Sources publiques, sans compte ni clé :
     • VATSIM : https://data.vatsim.net/v3/vatsim-data.json (contrôleurs + ATIS)
       + positions/secteurs du projet officiel VATSpy (aéroports, FIR, UIR, contours
       Boundaries.geojson), téléchargés une fois puis gardés 7 jours sur le disque.
     • IVAO : https://api.ivao.aero/v2/tracker/whazzup (contrôleurs, avec leur position
       et, pour les centres, le contour de leur secteur quand l'API le fournit).
   Tout est ramené au même format « station » pour la carte et la liste du Briefing :
     { network, callsign, facility, frequency, name, logonTime, text, atisCode,
       ap: {icao, lat, lon} | null,   // stations d'aéroport (DEL/GND/TWR/APP/DEP/ATIS)
       poly: [[[lat, lon], …], …] | null,  // contours des centres (CTR/FSS)
       pos: [lat, lon] | null }
   v1.9 — Amis sur la carte : les mêmes fichiers donnent la position des pilotes. Ils sont indexés
   par CID (VATSIM) / VID (IVAO) côté processus principal, et seuls les pilotes demandés (amis,
   viewers inscrits avec !vatsim / !ivao) partent vers l'interface : jamais toute la liste.
   ========================================================= */
const fs = require('fs');
const path = require('path');

const VATSIM_URL = 'https://data.vatsim.net/v3/vatsim-data.json';
const IVAO_URL = 'https://api.ivao.aero/v2/tracker/whazzup';
const VATSPY_DAT_URL = 'https://raw.githubusercontent.com/vatsimnetwork/vatspy-data-project/master/VATSpy.dat';
const VATSPY_GEO_URL = 'https://raw.githubusercontent.com/vatsimnetwork/vatspy-data-project/master/Boundaries.geojson';
const CACHE_MS = 30000;
const VATSPY_MAX_AGE_MS = 7 * 24 * 3600 * 1000;
const FACILITIES = { 0: 'OBS', 1: 'FSS', 2: 'DEL', 3: 'GND', 4: 'TWR', 5: 'APP', 6: 'CTR' };
const AIRPORT_FAC = new Set(['ATIS', 'DEL', 'GND', 'TWR', 'APP', 'DEP']);

function facilityOf(callsign, fallback) {
  const suf = String(callsign || '').toUpperCase().split('_').pop();
  if (suf === 'DEP') return 'DEP';
  if (['ATIS', 'DEL', 'GND', 'TWR', 'APP', 'CTR', 'FSS'].includes(suf)) return suf;
  if (suf === 'RMP' || suf === 'RAMP') return 'GND';
  return fallback || suf || '?';
}
function fmtFreq(f) {
  if (f == null || f === '') return '';
  const n = typeof f === 'number' ? f : parseFloat(f);
  return isFinite(n) ? n.toFixed(3) : String(f);
}

/* ---------------- VATSpy (positions et secteurs VATSIM) ---------------- */
let vatspy = null;        // { airports: Map, iata: Map, firByPrefix: Map, firByIcao: Map, uirs: Map, boundaries: Map }
let vatspyLoading = null;
const geoCache = new Map(); // callsign -> poly (null si introuvable)

function parseVatspyDat(text) {
  const airports = new Map(), iata = new Map(), firByPrefix = new Map(), firByIcao = new Map(), uirs = new Map();
  let section = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith(';')) continue;
    if (line.startsWith('[')) { section = line.toLowerCase(); continue; }
    const f = line.split('|');
    if (section === '[airports]' && f.length >= 4) {
      const lat = parseFloat(f[2]), lon = parseFloat(f[3]);
      if (!isFinite(lat) || !isFinite(lon)) continue;
      const a = { icao: f[0].toUpperCase(), name: f[1], lat, lon, fir: f[5] || '' };
      if (!airports.has(a.icao)) airports.set(a.icao, a);
      if (f[4]) iata.set(f[4].toUpperCase(), a);
    } else if (section === '[firs]' && f.length >= 4) {
      const fir = { icao: f[0].toUpperCase(), name: f[1], prefix: (f[2] || '').toUpperCase(), boundary: (f[3] || f[0]).toUpperCase() };
      if (fir.prefix && !firByPrefix.has(fir.prefix)) firByPrefix.set(fir.prefix, fir);
      if (!firByIcao.has(fir.icao)) firByIcao.set(fir.icao, fir);
    } else if (section === '[uirs]' && f.length >= 3) {
      uirs.set(f[0].toUpperCase(), { icao: f[0].toUpperCase(), name: f[1], firs: f[2].split(',').map(x => x.trim().toUpperCase()).filter(Boolean) });
    }
  }
  return { airports, iata, firByPrefix, firByIcao, uirs };
}
// Contours : on garde chaque anneau extérieur, allégé (≤ 300 points) et arrondi.
function simplifyRing(ring) {
  const step = Math.max(1, Math.ceil(ring.length / 300));
  const out = [];
  for (let i = 0; i < ring.length; i += step) out.push([+ring[i][1].toFixed(3), +ring[i][0].toFixed(3)]);
  return out;
}
function parseBoundaries(geo) {
  const map = new Map();
  for (const ft of (geo && geo.features) || []) {
    const id = String((ft.properties && ft.properties.id) || '').toUpperCase();
    const g = ft.geometry;
    if (!id || !g) continue;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    const rings = polys.map(p => simplifyRing(p[0] || [])).filter(r => r.length > 2);
    if (!rings.length) continue;
    const label = ft.properties.label_lat != null ? [parseFloat(ft.properties.label_lat), parseFloat(ft.properties.label_lon)] : null;
    const prev = map.get(id);
    if (prev) prev.rings.push(...rings); else map.set(id, { rings, label });
  }
  return map;
}

async function cachedDownload(fetchFn, url, file) {
  let stat = null;
  try { stat = fs.statSync(file); } catch (e) { stat = null; }
  if (stat && Date.now() - stat.mtimeMs < VATSPY_MAX_AGE_MS) return fs.readFileSync(file, 'utf-8');
  try {
    const res = await fetchFn(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const text = await res.text();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return text;
  } catch (e) {
    if (stat) return fs.readFileSync(file, 'utf-8'); // ancienne copie plutôt que rien
    throw e;
  }
}

async function loadVatspy(fetchFn, cacheDir) {
  if (vatspy) return vatspy;
  if (vatspyLoading) return vatspyLoading;
  vatspyLoading = (async () => {
    try {
      const [dat, geo] = await Promise.all([
        cachedDownload(fetchFn, VATSPY_DAT_URL, path.join(cacheDir, 'VATSpy.dat')),
        cachedDownload(fetchFn, VATSPY_GEO_URL, path.join(cacheDir, 'Boundaries.geojson'))
      ]);
      vatspy = { ...parseVatspyDat(dat), boundaries: parseBoundaries(JSON.parse(geo)) };
      geoCache.clear();
    } catch (e) {
      vatspy = null; // pas de secteurs : les stations d'aéroport restent placées via l'index local
    } finally { vatspyLoading = null; }
    return vatspy;
  })();
  return vatspyLoading;
}

function vatspyCenterPoly(callsign) {
  if (geoCache.has(callsign)) return geoCache.get(callsign);
  let result = null;
  if (vatspy) {
    const parts = callsign.toUpperCase().split('_');
    parts.pop(); // CTR / FSS
    const cands = [];
    for (let n = parts.length; n >= 1; n--) { cands.push(parts.slice(0, n).join('_')); cands.push(parts.slice(0, n).join('-')); }
    for (const c of cands) {
      const fir = vatspy.firByPrefix.get(c) || vatspy.firByIcao.get(c);
      const b = fir ? vatspy.boundaries.get(fir.boundary) || vatspy.boundaries.get(fir.icao) : vatspy.boundaries.get(c);
      if (b) { result = { rings: b.rings, label: b.label, name: fir ? fir.name : '' }; break; }
      const uir = vatspy.uirs.get(c);
      if (uir) {
        const rings = [];
        uir.firs.forEach(id => { const fr = vatspy.firByIcao.get(id); const bb = vatspy.boundaries.get(fr ? fr.boundary : id); if (bb) rings.push(...bb.rings); });
        if (rings.length) { result = { rings, label: null, name: uir.name }; break; }
      }
    }
  }
  geoCache.set(callsign, result);
  return result;
}

function airportFor(prefix, lookupAirport) {
  const p = String(prefix || '').toUpperCase();
  if (vatspy) {
    const a = vatspy.airports.get(p) || vatspy.iata.get(p);
    if (a) return { icao: a.icao, lat: a.lat, lon: a.lon };
  }
  let a = lookupAirport && lookupAirport(p);
  if (!a && p.length === 3 && lookupAirport) a = lookupAirport('K' + p) || lookupAirport('C' + p) || lookupAirport('P' + p);
  return a ? { icao: a.icao || p, lat: a.lat, lon: a.lon } : null;
}

/* ---------------- VATSIM ---------------- */
let vatsimCache = null, vatsimInflight = null;
async function fetchVatsim(fetchFn, cacheDir, lookupAirport, force) {
  if (!force && vatsimCache && Date.now() - vatsimCache.at < CACHE_MS) return vatsimCache.data;
  if (vatsimInflight) return vatsimInflight;
  vatsimInflight = (async () => {
    try {
      await loadVatspy(fetchFn, cacheDir);
      const res = await fetchFn(VATSIM_URL, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const raw = await res.json();
      const stations = [];
      const controllers = new Map(); // v2.1 — CID -> station (amis connectés en tant qu'ATC)
      const push = (c, isAtis) => {
        const callsign = String(c.callsign || '').toUpperCase();
        const facility = isAtis ? 'ATIS' : facilityOf(callsign, FACILITIES[c.facility]);
        const st = {
          network: 'vatsim', callsign, facility, frequency: fmtFreq(c.frequency), name: c.name || '',
          logonTime: c.logon_time || null, atisCode: c.atis_code || null,
          text: Array.isArray(c.text_atis) ? c.text_atis.join(' ') : (c.text_atis || ''),
          ap: null, poly: null, pos: null
        };
        if (AIRPORT_FAC.has(facility)) st.ap = airportFor(callsign.split('_')[0], lookupAirport);
        else if (facility === 'CTR' || facility === 'FSS') {
          const g = vatspyCenterPoly(callsign);
          if (g) { st.poly = g.rings; st.pos = g.label; if (g.name) st.sector = g.name; }
        }
        stations.push(st);
        if (c.cid != null && (!isAtis || !controllers.has(String(c.cid)))) controllers.set(String(c.cid), st);
      };
      (raw.controllers || []).filter(c => c.facility > 0 && c.frequency && c.frequency !== '199.998').forEach(c => push(c, false));
      (raw.atis || []).forEach(c => push(c, true));
      const data = { ok: true, network: 'vatsim', updatedAt: (raw.general && raw.general.update_timestamp) || new Date().toISOString(), stations, pilots: Array.isArray(raw.pilots) ? raw.pilots.length : null, sectors: !!vatspy };
      vatsimCache = { at: Date.now(), data, pilots: indexVatsimPilots(raw.pilots), controllers };
      return data;
    } catch (e) {
      if (vatsimCache) return { ...vatsimCache.data, stale: true, error: e.message || String(e) };
      return { ok: false, network: 'vatsim', error: e.message || String(e), stations: [] };
    } finally { vatsimInflight = null; }
  })();
  return vatsimInflight;
}

/* ---------------- IVAO ---------------- */
// Lecture tolérante : l'API v2 a évolué plusieurs fois, on essaie plusieurs noms de champs.
function pick(o, ...paths) {
  for (const p of paths) {
    let v = o;
    for (const k of p.split('.')) { v = v == null ? undefined : v[k]; }
    if (v != null && v !== '') return v;
  }
  return null;
}
function ivaoRings(region) {
  if (!Array.isArray(region) || region.length < 3) return null;
  const ring = region.map(p => Array.isArray(p) ? [+p[1], +p[0]] : [+(p.lat ?? p.latitude), +(p.lng ?? p.lon ?? p.longitude)])
    .filter(p => isFinite(p[0]) && isFinite(p[1]));
  return ring.length > 2 ? [ring.map(p => [+p[0].toFixed(3), +p[1].toFixed(3)])] : null;
}
let ivaoCache = null, ivaoInflight = null;
async function fetchIvao(fetchFn, lookupAirport, force) {
  if (!force && ivaoCache && Date.now() - ivaoCache.at < CACHE_MS) return ivaoCache.data;
  if (ivaoInflight) return ivaoInflight;
  ivaoInflight = (async () => {
    try {
      const res = await fetchFn(IVAO_URL, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const raw = await res.json();
      const atcs = (raw.clients && (raw.clients.atcs || raw.clients.atc)) || raw.atcs || [];
      const controllers = new Map(); // v2.1 — VID -> station
      const stations = atcs.map(a => {
        const callsign = String(a.callsign || '').toUpperCase();
        const facility = facilityOf(callsign, pick(a, 'atcSession.position', 'atcPosition.position'));
        const atisLines = pick(a, 'atis.lines');
        const st = {
          network: 'ivao', callsign, facility,
          frequency: fmtFreq(pick(a, 'atcSession.frequency', 'frequency')),
          name: '', logonTime: pick(a, 'createdAt', 'connectedAt'),
          atisCode: pick(a, 'atis.revision'), text: Array.isArray(atisLines) ? atisLines.slice(1).join(' ') : '',
          ap: null, poly: null, pos: null
        };
        const lat = +pick(a, 'lastTrack.latitude', 'atcPosition.airport.latitude', 'latitude');
        const lon = +pick(a, 'lastTrack.longitude', 'atcPosition.airport.longitude', 'longitude');
        if (isFinite(lat) && isFinite(lon) && (lat || lon)) st.pos = [lat, lon];
        if (AIRPORT_FAC.has(facility)) {
          const apIcao = pick(a, 'atcPosition.airportId', 'atcPosition.airport.icao') || callsign.split('_')[0];
          st.ap = airportFor(apIcao, lookupAirport) || (st.pos ? { icao: apIcao, lat: st.pos[0], lon: st.pos[1] } : null);
        } else {
          st.poly = ivaoRings(pick(a, 'atcPosition.regionMap', 'subcenter.regionMap', 'regionMap'));
          st.sector = pick(a, 'atcPosition.composePosition', 'subcenter.composePosition') || '';
        }
        const uid = pick(a, 'userId', 'vid');
        if (uid != null) controllers.set(String(uid), st);
        return st;
      });
      const data = { ok: true, network: 'ivao', updatedAt: raw.updatedAt || new Date().toISOString(), stations, pilots: raw.clients && Array.isArray(raw.clients.pilots) ? raw.clients.pilots.length : null };
      ivaoCache = { at: Date.now(), data, pilots: indexIvaoPilots(raw.clients && raw.clients.pilots), controllers };
      return data;
    } catch (e) {
      if (ivaoCache) return { ...ivaoCache.data, stale: true, error: e.message || String(e) };
      return { ok: false, network: 'ivao', error: e.message || String(e), stations: [] };
    } finally { ivaoInflight = null; }
  })();
  return ivaoInflight;
}

/* ---------------- Pilotes (amis sur la carte) ---------------- */
const num = v => { const n = +v; return Number.isFinite(n) ? n : null; };
const up = s => String(s || '').trim().toUpperCase();
function indexVatsimPilots(list) {
  const m = new Map();
  (Array.isArray(list) ? list : []).forEach(p => {
    const lat = num(p.latitude), lon = num(p.longitude);
    if (p.cid == null || lat == null || lon == null) return;
    const fp = p.flight_plan || {};
    m.set(String(p.cid), { network: 'vatsim', id: String(p.cid), callsign: up(p.callsign), lat, lon, altFt: num(p.altitude), gsKt: num(p.groundspeed), hdg: num(p.heading),
      dep: up(fp.departure), arr: up(fp.arrival), aircraft: up(fp.aircraft_short || fp.aircraft || '').slice(0, 12) });
  });
  return m;
}
function indexIvaoPilots(list) {
  const m = new Map();
  (Array.isArray(list) ? list : []).forEach(p => {
    const lat = num(pick(p, 'lastTrack.latitude', 'latitude')), lon = num(pick(p, 'lastTrack.longitude', 'longitude'));
    const id = pick(p, 'userId', 'vid');
    if (id == null || lat == null || lon == null) return;
    m.set(String(id), { network: 'ivao', id: String(id), callsign: up(p.callsign), lat, lon, altFt: num(pick(p, 'lastTrack.altitude', 'altitude')), gsKt: num(pick(p, 'lastTrack.groundSpeed', 'groundSpeed')), hdg: num(pick(p, 'lastTrack.heading', 'heading')),
      dep: up(pick(p, 'flightPlan.departureId')), arr: up(pick(p, 'flightPlan.arrivalId')), aircraft: up(pick(p, 'flightPlan.aircraftId', 'flightPlan.aircraft.icaoCode')).slice(0, 12) });
  });
  return m;
}
// wanted : [{ network: 'vatsim' | 'ivao', id: '1234567', label?, viewer? }] -> pilots en ligne parmi eux.
async function findPilots(fetchFn, opts, wanted) {
  wanted = (Array.isArray(wanted) ? wanted : []).filter(w => w && (w.network === 'vatsim' || w.network === 'ivao') && /^\d{3,9}$/.test(String(w.id || '')));
  const nets = { vatsim: wanted.some(w => w.network === 'vatsim'), ivao: wanted.some(w => w.network === 'ivao') };
  await Promise.all([
    nets.vatsim ? fetchVatsim(fetchFn, opts.cacheDir, opts.lookupAirport, false) : null,
    nets.ivao ? fetchIvao(fetchFn, opts.lookupAirport, false) : null
  ]);
  const idx = { vatsim: vatsimCache && vatsimCache.pilots, ivao: ivaoCache && ivaoCache.pilots };
  const ctl = { vatsim: vatsimCache && vatsimCache.controllers, ivao: ivaoCache && ivaoCache.controllers };
  const out = [], atc = [], seen = new Set();
  for (const w of wanted) {
    const k = w.network + ':' + w.id;
    if (seen.has(k)) continue;
    seen.add(k);
    const p = idx[w.network] && idx[w.network].get(String(w.id));
    if (p) out.push({ ...p, label: String(w.label || '').slice(0, 40), viewer: !!w.viewer });
    // v2.1 — ami connecté en tant que contrôleur : position de la station (aéroport, centre du secteur…).
    const s = ctl[w.network] && ctl[w.network].get(String(w.id));
    if (s) atc.push(controllerEntry(s, w));
  }
  return { ok: true, pilots: out, atc, checked: wanted.length };
}
function controllerEntry(s, w) {
  let pos = s.ap ? [s.ap.lat, s.ap.lon] : (Array.isArray(s.pos) ? s.pos : null);
  if (!pos && Array.isArray(s.poly) && s.poly[0] && s.poly[0].length) {
    const ring = s.poly[0];
    pos = [ring.reduce((a, p) => a + p[0], 0) / ring.length, ring.reduce((a, p) => a + p[1], 0) / ring.length];
  }
  return {
    network: s.network, id: String(w.id), callsign: s.callsign, facility: s.facility, frequency: s.frequency,
    icao: s.ap ? s.ap.icao : null, sector: s.sector || '', logonTime: s.logonTime || null,
    lat: pos ? +pos[0] : null, lon: pos ? +pos[1] : null,
    label: String(w.label || '').slice(0, 40), viewer: !!w.viewer
  };
}

async function fetchAtc(fetchFn, opts) {
  const nets = opts.networks || { vatsim: true, ivao: false };
  const [vatsim, ivao] = await Promise.all([
    nets.vatsim ? fetchVatsim(fetchFn, opts.cacheDir, opts.lookupAirport, opts.force) : null,
    nets.ivao ? fetchIvao(fetchFn, opts.lookupAirport, opts.force) : null
  ]);
  return { vatsim, ivao };
}

module.exports = { fetchAtc, findPilots, indexVatsimPilots, indexIvaoPilots, parseVatspyDat, parseBoundaries, facilityOf, _test: { vatspyCenterPoly, setVatspy: v => { vatspy = v; geoCache.clear(); } } };

},
"./events": function(module, exports){
/* =========================================================
   FlightBrief — events VATSIM + IVAO (v2.1)
   ---------------------------------------------------------
   Sources publiques, sans compte ni clé :
     • VATSIM : https://my.vatsim.net/api/v2/events/latest
     • IVAO   : https://api.ivao.aero/v1/events
   Les deux sont ramenés au même format, avec les terrains géolocalisés (index local) :
     { id, network, name, start, end, link, banner, description, airports: [{icao,name,lat,lon}],
       routes: [{dep, arr, route}], organisers, type }
   Gardés 15 min en mémoire ; un réseau injoignable n'empêche pas l'autre de s'afficher.
   ========================================================= */
const VATSIM_EVENTS_URL = 'https://my.vatsim.net/api/v2/events/latest';
const IVAO_EVENTS_URL = 'https://api.ivao.aero/v1/events';
const CACHE_MS = 15 * 60000;

const up = s => String(s || '').trim().toUpperCase();
const isIcao = s => /^[A-Z][A-Z0-9]{3}$/.test(s);
// Adresse https normalisée. L'apostrophe reste permise dans une URL : on l'encode, comme le reste, pour
// qu'un lien venu du réseau ne puisse jamais sortir de l'attribut où il est affiché.
const https = u => { try { const x = new URL(String(u || '')); return x.protocol === 'https:' ? x.href.replace(/'/g, '%27') : null; } catch (e) { return null; } };
const safeId = s => String(s).replace(/[^\w-]/g, '');
const time = s => { const t = Date.parse(s || ''); return Number.isFinite(t) ? t : null; };

// Description lisible : sans HTML ni markdown lourd, espaces normalisés, longueur bornée.
function plainText(s, max) {
  let t = String(s || '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h\d)>/gi, '\n').replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
    .replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1').replace(/^#{1,6}\s*/gm, '')
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1')
    .replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (max && t.length > max) t = t.slice(0, max).replace(/\s+\S*$/, '') + '…';
  return t;
}

function locate(icaos, lookupAirport) {
  const seen = new Set(), out = [];
  icaos.map(up).filter(isIcao).forEach(ic => {
    if (seen.has(ic)) return;
    seen.add(ic);
    const a = lookupAirport ? lookupAirport(ic) : null;
    out.push({ icao: ic, name: a && a.name ? a.name : '', lat: a ? a.lat : null, lon: a ? a.lon : null });
  });
  return out;
}

function normVatsim(raw, lookupAirport) {
  return (raw && Array.isArray(raw.data) ? raw.data : [])
    .filter(e => e && e.type !== 'Controller Examination')
    .map(e => {
      const routes = (Array.isArray(e.routes) ? e.routes : []).map(r => ({ dep: up(r.departure), arr: up(r.arrival), route: String(r.route || '').slice(0, 400) }))
        .filter(r => isIcao(r.dep) && isIcao(r.arr));
      const icaos = (e.airports || []).map(a => a && a.icao).concat(routes.flatMap(r => [r.dep, r.arr]));
      return {
        id: 'vatsim-' + safeId(e.id), network: 'vatsim', type: String(e.type || 'Event'),
        name: String(e.name || 'Event').slice(0, 120), start: time(e.start_time), end: time(e.end_time),
        link: https(e.link), banner: https(e.banner),
        description: plainText(e.description || e.short_description, 3000),
        organisers: (e.organisers || []).map(o => [o.division, o.subdivision].filter(Boolean).join(' / ') || o.region).filter(Boolean).slice(0, 4),
        airports: locate(icaos, lookupAirport), routes
      };
    }).filter(e => e.start && e.end);
}

function normIvao(raw, lookupAirport) {
  return (Array.isArray(raw) ? raw : (raw && (raw.items || raw.data)) || [])
    .map(e => {
      const routes = (Array.isArray(e.routes) ? e.routes : []).map(r => ({ dep: up(r.departure || r.departureId || r.dep), arr: up(r.arrival || r.arrivalId || r.arr), route: String(r.route || '').slice(0, 400) }))
        .filter(r => isIcao(r.dep) && isIcao(r.arr));
      const icaos = (Array.isArray(e.airports) ? e.airports : []).map(a => typeof a === 'string' ? a : a && (a.icao || a.id)).concat(routes.flatMap(r => [r.dep, r.arr]));
      return {
        id: 'ivao-' + safeId(e.id), network: 'ivao', type: String(e.eventType || 'event').replace(/_/g, ' '),
        name: String(e.title || e.name || 'Event').slice(0, 120), start: time(e.startDate), end: time(e.endDate),
        link: https(e.infoUrl), banner: https(e.imageUrl),
        description: plainText(e.description, 3000),
        organisers: (Array.isArray(e.divisions) ? e.divisions : []).slice(0, 4).map(String),
        airports: locate(icaos, lookupAirport), routes
      };
    }).filter(e => e.start && e.end);
}

let cache = null, inflight = null;
async function fetchEvents(fetchFn, opts) {
  opts = opts || {};
  if (!opts.force && cache && Date.now() - cache.at < CACHE_MS) return cache.data;
  if (inflight) return inflight;
  inflight = (async () => {
    const get = async (url, norm) => {
      try {
        const res = await fetchFn(url, { headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return { ok: true, events: norm(await res.json(), opts.lookupAirport) };
      } catch (e) { return { ok: false, error: e.message || String(e), events: [] }; }
    };
    const [v, i] = await Promise.all([get(VATSIM_EVENTS_URL, normVatsim), get(IVAO_EVENTS_URL, normIvao)]);
    const prev = cache && cache.data;
    // Réseau en panne : on garde ses derniers events connus plutôt que rien.
    const pick = (r, net) => r.ok ? r.events : (prev ? prev.events.filter(e => e.network === net) : []);
    const now = Date.now();
    const events = pick(v, 'vatsim').concat(pick(i, 'ivao'))
      .filter(e => e.end >= now - 3600000)
      .sort((a, b) => a.start - b.start || a.name.localeCompare(b.name));
    const data = { ok: true, at: now, events, status: { vatsim: v.ok ? { ok: true, count: v.events.length } : { ok: false, error: v.error }, ivao: i.ok ? { ok: true, count: i.events.length } : { ok: false, error: i.error } } };
    cache = { at: now, data };
    return data;
  })();
  try { return await inflight; } finally { inflight = null; }
}

module.exports = { https, fetchEvents, normVatsim, normIvao, plainText, _reset: () => { cache = null; } };

},
"./discord": function(module, exports){
/* =========================================================
   FlightBrief — publication sur Discord (v2.3)
   ---------------------------------------------------------
   Passe par un webhook de salon créé par le pilote (Discord → Paramètres du salon →
   Intégrations → Webhooks) : ni bot, ni compte à connecter. L'adresse du webhook vaut mot de
   passe : elle est chiffrée sur le disque (voir main.js) et ne revient jamais dans l'interface.
   ========================================================= */
const WEBHOOK_RE = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+\/?$/;
const isWebhookUrl = u => WEBHOOK_RE.test(String(u || '').trim());

function parseImage(dataUrl) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  return m ? { type: 'image/' + m[1], ext: m[1] === 'jpeg' ? 'jpg' : m[1], buf: Buffer.from(m[2], 'base64') } : null;
}

// image : { type, ext, buf } ; null = message seul (test du webhook).
async function postDiscord(fetchFn, url, text, image) {
  if (!isWebhookUrl(url)) return { ok: false, error: "Configure d'abord ton webhook Discord (Réglages → Application)." };
  const form = new FormData();
  // parse: [] : un indicatif ou un texte contenant @everyone ne notifie personne.
  form.append('payload_json', JSON.stringify({ username: 'FlightBrief', content: String(text || '').slice(0, 1900), allowed_mentions: { parse: [] } }));
  if (image) form.append('files[0]', new Blob([image.buf], { type: image.type }), 'flightbrief.' + image.ext);
  let res;
  try { res = await fetchFn(url, { method: 'POST', body: form }); }
  catch (e) { return { ok: false, error: 'Discord injoignable : ' + (e.message || e) }; }
  if (res.ok) return { ok: true };
  if (res.status === 401 || res.status === 404) return { ok: false, error: "Ce webhook n'existe plus : crée-en un nouveau dans Discord." };
  if (res.status === 413) return { ok: false, error: 'Image trop lourde pour ce salon Discord.' };
  if (res.status === 429) return { ok: false, error: 'Trop de publications à la suite : réessaie dans un instant.' };
  return { ok: false, error: 'Discord a répondu HTTP ' + res.status };
}

module.exports = { isWebhookUrl, parseImage, postDiscord };

},
"./bugreport": function(module, exports){
/* =========================================================
   FlightBrief — « Signaler un bug » (v2.0)
   ---------------------------------------------------------
   Prépare un rapport (description + infos techniques + dernières erreurs) que le pilote
   relit avant de l'envoyer lui-même : rien ne part tout seul. Deux sorties :
   • une issue GitHub pré-remplie, ouverte dans le navigateur (le pilote se connecte à GitHub
     et clique « Submit ») ;
   • le texte complet copié dans le presse-papiers (Discord, e-mail…).
   Vie privée : les journaux sont nettoyés avant d'être montrés (chemins du PC, nom de la
   session Windows, jetons Twitch / GitHub, e-mails, adresses IP) et aucune donnée du logbook,
   des viewers ou des comptes n'est jointe : seulement des compteurs et des états.
   ========================================================= */
const REPO_URL = 'https://github.com/LLCenLive/FlightBrief';
const MAX_URL = 7500;     // au-delà, certains navigateurs / GitHub coupent l'adresse
const MAX_LOG_LINES = 40;

// Retire du texte tout ce qui pourrait identifier le pilote ou ouvrir un compte.
function sanitize(text, ctx) {
  let s = String(text || '');
  const home = ctx && ctx.home ? String(ctx.home) : '';
  if (home) {
    const variants = [home, home.replace(/\\/g, '/'), home.replace(/\\/g, '\\\\')];
    for (const v of variants) if (v) s = s.split(v).join('~');
  }
  if (ctx && ctx.user && ctx.user.length > 2) s = s.replace(new RegExp(ctx.user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '<user>');
  return s
    .replace(/oauth:[A-Za-z0-9]+/g, 'oauth:<masqué>')
    .replace(/\b(github_pat_|ghp_|gho_|ghu_|ghs_)[A-Za-z0-9_]+/g, '$1<masqué>')
    .replace(/(Bearer|OAuth)\s+[A-Za-z0-9._-]{8,}/gi, '$1 <masqué>')
    .replace(/([?&](?:token|key|access_token|client_secret)=)[^&\s]+/gi, '$1<masqué>')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<e-mail>')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, ip => ip.split('.').some(o => +o > 255) || /^(127\.|0\.0\.0\.0)/.test(ip) ? ip : '<ip>');
}

// Dernières lignes d'un journal (fichier crash ou erreurs de l'interface), nettoyées.
function tailLog(text, ctx, n) {
  const lines = String(text || '').split(/\r?\n/).filter(l => l.trim());
  return lines.slice(-(n || MAX_LOG_LINES)).map(l => sanitize(l, ctx).slice(0, 400));
}

function diagText(d) {
  const rows = Object.entries(d || {}).filter(([, v]) => v != null && v !== '').map(([k, v]) => `- ${k} : ${v}`);
  return rows.join('\n');
}

// r : { title, what, steps, expected, diag: {…} | null, logs: [lignes] | null }
function reportMarkdown(r) {
  const parts = [];
  parts.push('### Ce qui se passe\n' + (String(r.what || '').trim() || '_(non précisé)_'));
  if (String(r.steps || '').trim()) parts.push('### Pour le reproduire\n' + String(r.steps).trim());
  if (String(r.expected || '').trim()) parts.push('### Ce qui était attendu\n' + String(r.expected).trim());
  if (r.diag) parts.push('### Infos techniques\n' + diagText(r.diag));
  if (r.logs && r.logs.length) parts.push('### Dernières erreurs\n```\n' + r.logs.join('\n') + '\n```');
  parts.push('_Rapport préparé par le bouton « Signaler un bug » de FlightBrief._');
  return parts.join('\n\n');
}

// Adresse d'une nouvelle issue pré-remplie. Trop longue : on retire d'abord les journaux
// (le rapport complet reste dans le presse-papiers), puis on coupe la description.
function issueUrl(r, repoUrl) {
  const base = (repoUrl || REPO_URL).replace(/\.git$/, '').replace(/\/+$/, '') + '/issues/new';
  const title = String(r.title || '').trim().slice(0, 120) || 'Bug';
  const make = body => `${base}?labels=bug&title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  let url = make(reportMarkdown(r));
  if (url.length <= MAX_URL) return { url, truncated: false };
  url = make(reportMarkdown({ ...r, logs: null }) + '\n\n_Journaux trop longs pour l\'adresse : colle ici le rapport complet copié par FlightBrief._');
  if (url.length <= MAX_URL) return { url, truncated: true };
  return { url: make('_Rapport trop long pour l\'adresse : colle ici le rapport complet copié par FlightBrief (Ctrl+V)._'), truncated: true };
}

module.exports = { sanitize, tailLog, reportMarkdown, issueUrl, diagText, REPO_URL, MAX_URL };

}
};
require('./online');
})();
