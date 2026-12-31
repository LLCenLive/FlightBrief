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
