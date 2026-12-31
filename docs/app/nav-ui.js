/* =========================================================
   FlightBrief 2.7 — journal de navigation VFR et bloc-notes ATC (Briefing)
   Calculs dans nav-log.js. Les repères sont gardés par trajet : db.navRoutes['LFPN-LFOZ'].
   ========================================================= */
(function(){
'use strict';
const UI = {};
window.FBNavUi = UI;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));
const T = s => FBI18N.tr(s);
const code = id => $(id).value.trim().toUpperCase();
const ICAO = /^[A-Z][A-Z0-9]{3}$/;
const MAX = 40;

let ends = null, endsOf = '', adding = false, layer = null, rev = 0, next = 1, live = null, flying = false, gs = 0;
const key = () => `${code('depIcao')}-${code('arrIcao')}`;
const pts = () => (db.navRoutes || {})[key()] || [];
const marks = () => db.navMarks || [];
const cfg = () => db.nav || {};
const ready = () => state.rules === 'VFR' && ends && endsOf === key();
const all = () => [ends[0], ...pts(), ends[1]];
function save(list){
  db.navRoutes = { ...(db.navRoutes || {}) };
  if(list.length) db.navRoutes[key()] = list; else delete db.navRoutes[key()];
  rev++; next = 1; queueSaveDb(); draw(); FBv15.updateRoute();
}
// Route suivie par la carte, l'ETA et la distance restante, quand des repères ont été posés.
UI.route = () => ready() && pts().length ? { vfr: true, dep: ends[0].name, arr: ends[1].name, fetchedAt: 'nav' + rev, navlog: all().map(p => ({ id: p.name, lat: p.lat, lon: p.lon })) } : null;
UI.follow = pos => { const f = FBNav.follow(next, all(), pos); next = f.next; live = f; return f; };

async function findEnds(){
  const k = key(); if(endsOf === k) return;
  endsOf = k; ends = null; next = 1; live = null; setAdding(false);
  const ids = k.split('-'); if(!ids.every(i => ICAO.test(i))) return;
  const r = await Promise.all(ids.map(i => window.api.lookupAirport(i).catch(() => null)));
  if(endsOf !== k) return;
  if(r.every(a => a && Number.isFinite(a.lat))){ ends = r.map((a, i) => ({ name: ids[i], lat: a.lat, lon: a.lon })); rev++; }
}

/* ---------------- Carte ---------------- */
function setAdding(on){
  adding = on; const b = $('navAdd'); b.classList.toggle('primary', on); b.setAttribute('aria-pressed', on); b.textContent = on ? 'Terminer' : 'Poser des repères sur la carte';
  if(trackMap) trackMap.getContainer().classList.toggle('nav-adding', on);
}
UI.toggleAdd = () => {
  setAdding(!adding); if(adding){ FBv15.mapFitRoute(); trackMap.getContainer().scrollIntoView({ block: 'center', behavior: 'smooth' }); } draw();
};
function addPoint(p){
  if(pts().length >= MAX) return FBNotice.show({ kind: 'info', key: 'nav', sound: false, title: `${MAX} repères au maximum`, ms: 4000 });
  const list = pts().slice(); list.splice(FBNav.insertAt(all(), p) - 1, 0, p); save(list);
}
function drawMap(){
  if(!trackMap) return;
  if(!layer) layer = L.layerGroup().addTo(trackMap), trackMap.on('click', onMap);
  layer.clearLayers(); if(!ready()) return;
  pts().forEach((p, i) => {
    const m = L.marker([p.lat, p.lon], { draggable: true, title: p.name, icon: L.divIcon({ className: 'nav-pt', iconSize: null, html: `<i></i><b data-no-i18n>${esc(p.name)}</b>` }) }).addTo(layer);
    m.on('dragend', () => { const c = m.getLatLng().wrap(); save(pts().map((x, j) => j === i ? { ...x, lat: +c.lat.toFixed(5), lon: +c.lng.toFixed(5) } : x)); });
  });
}
function onMap(e){
  if(!adding || !ready()) return;
  const c = e.latlng.wrap(); addPoint({ name: `${T('Repère')} ${pts().length + 1}`, lat: +c.lat.toFixed(5), lon: +c.lng.toFixed(5) });
}

/* ---------------- Tableau ---------------- */
const deg = v => v == null ? '—' : String(Math.round(v) % 360 || 360).padStart(3, '0') + '°';
const time = m => m == null ? '—' : minToHhmm(Math.round(m));
const qty = v => v == null ? '—' : (Math.round(v * 10) / 10).toLocaleString(FBI18N.locale());
function draw(){
  const show = state.rules === 'VFR' && !!ends;
  $('navPanel').classList.toggle('hidden', !show);
  drawMap(); if(!show) return;
  const c = cfg(), r = FBNav.log(all(), c), list = pts(), kept = p => marks().some(m => m.lat === p.lat && m.lon === p.lon);
  $('navHead').innerHTML = `<tr><th>Vers</th><th>${r.magnetic ? 'Route magnétique' : 'Route vraie'}</th><th>${r.magnetic ? 'Cap magnétique' : 'Cap vrai'}</th><th>Distance</th><th>Vitesse sol</th><th>Temps</th><th>Cumul</th><th class="np"></th></tr>`;
  $('navRows').innerHTML = r.legs.map((l, i) => `<tr data-leg="${i + 1}"><td>${i < list.length ? `<input type="text" maxlength="40" data-i="${i}" value="${esc(l.to.name)}" aria-label="Nom du repère">` : `<b data-no-i18n>${esc(l.to.name)}</b>`}</td>
    <td>${deg(l.track)}</td><td>${deg(l.hdg)}</td><td>${qty(l.nm)} NM</td><td>${l.gs == null ? '—' : Math.round(l.gs) + ' kt'}</td><td>${time(l.min)}</td><td>${time(l.cumMin)}</td>
    <td class="np">${i < list.length ? `<button class="btn small" data-keep="${i}" aria-pressed="${kept(l.to)}" title="Garder ce repère pour d'autres vols" aria-label="Garder ce repère pour d'autres vols">${kept(l.to) ? '★' : '☆'}</button> <button class="btn small" data-del="${i}" title="Retirer ce repère" aria-label="Retirer ce repère">×</button>` : ''}</td></tr>`).join('');
  const blown = c.tas > 0 && r.min == null, night = FBNav.nightfall(ends[1], Date.now());
  $('navTotal').innerHTML = `<div class="ops-line"><b>Total</b><span>${qty(r.nm)} NM${r.min != null ? ` · ${time(r.min)}` : ''}${r.need != null ? ` · ${qty(r.need)} de carburant, réserve comprise` : ''}</span></div>`
    + (blown ? '<div class="ops-line warn"><b>À vérifier</b><span>Le vent est trop fort pour ta vitesse sur au moins une branche.</span></div>' : '')
    + (night ? `<div class="ops-line"><b>Nuit à l'arrivée</b><span>${new Date(night).toLocaleTimeString(FBI18N.locale(), { hour: '2-digit', minute: '2-digit' })} (heure réelle de ton PC)</span></div>` : '');
  const other = marks().filter(m => !list.some(p => p.lat === m.lat && p.lon === m.lon));
  $('navMarksField').classList.toggle('hidden', !other.length);
  $('navMark').innerHTML = '<option value="">Ajouter un repère gardé…</option>' + other.map(m => `<option data-no-i18n value="${marks().indexOf(m)}">${esc(m.name)}</option>`).join('');
  $('navClear').disabled = !list.length;
  drawLive();
}
function drawLive(){
  const on = flying && live && UI.route(), v = cfg().varE;
  document.querySelectorAll('#navRows tr').forEach(t => t.classList.toggle('cur', !!on && +t.dataset.leg === live.next));
  $('navLive').classList.toggle('hidden', !on); if(!on) return;
  const p = all()[live.next];
  $('navLive').innerHTML = `<b>Prochain repère</b><span><span data-no-i18n>${esc(p.name)}</span> · ${deg(live.track - (v || 0) + 360)} · ${qty(live.nm)} NM${gs > 30 ? ` · ${Math.max(1, Math.round(live.nm / gs * 60))} min` : ''}</span>`;
}
UI.clear = () => { const old = pts(); if(!old.length) return; const k = key(); save([]);
  FBNotice.show({ kind: 'info', key: 'nav', sound: false, title: 'Repères effacés', actions: [{ label: 'Rétablir', fn: () => { if(key() === k) save(old); else { db.navRoutes = { ...(db.navRoutes || {}), [k]: old }; queueSaveDb(); } } }] }); };
// Impression dans une page à part : le journal seul, noir sur blanc, dans la langue affichée.
UI.sheet = () => {
  const t = $('navTable').cloneNode(true); t.querySelectorAll('.np').forEach(x => x.remove()); t.querySelectorAll('input').forEach(i => i.replaceWith(i.getAttribute('value')));
  t.querySelectorAll('tr').forEach((r, i) => { const c = document.createElement(i ? 'td' : 'th'); c.className = 'w'; c.textContent = i ? '' : T('Heure'); r.append(c); });
  const c = cfg(), head = [`${key().replace('-', ' → ')}`, $('callsign').value, $('aircraft').value, c.tas ? `TAS ${c.tas} kt` : '', c.windKt ? `${T('Vent')} ${deg(c.windDir || 0)}/${c.windKt} kt` : ''].filter(Boolean).map(esc).join(' · ');
  return `<!DOCTYPE html><meta charset="utf-8"><title>${esc(key())}</title><style>body{font:13px sans-serif;color:#000;margin:24px}h1{font-size:17px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #888;padding:7px;text-align:left}.w{width:80px}p{color:#555}</style><h1>${head}</h1>${t.outerHTML}<div>${$('navTotal').innerHTML}</div><p>${esc(T('Pour la simulation uniquement.'))}</p>`;
};
UI.print = () => {
  const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0'; f.srcdoc = UI.sheet();
  f.onload = () => { f.contentWindow.onafterprint = () => f.remove(); f.contentWindow.print(); }; document.body.append(f);
};
const refresh = debounce(() => { findEnds().then(() => { draw(); FBv15.updateRoute(); }); }, 300);

/* ---------------- Bloc-notes ATC ---------------- */
const NOTES = ['atis', 'rwy', 'sid', 'alt', 'squawk', 'freq', 'qnh', 'text'];
function fillNotes(){ const n = db.atcNotes || {}; NOTES.forEach(k => { $('an_' + k).value = n[k] || ''; }); checkNotes(); }
function checkNotes(){ const s = $('an_squawk').value.trim(); $('anMsg').textContent = s && !/^[0-7]{4}$/.test(s) ? 'Un transpondeur a 4 chiffres, de 0 à 7.' : ''; }
UI.notesClear = () => { const old = db.atcNotes; if(!old) return; delete db.atcNotes; queueSaveDb(); fillNotes();
  FBNotice.show({ kind: 'info', key: 'atc-notes', sound: false, title: 'Bloc-notes effacé', actions: [{ label: 'Rétablir', fn: () => { db.atcNotes = old; queueSaveDb(); fillNotes(); } }] }); };

function init(){
  setAdding(false);
  ['depIcao', 'arrIcao'].forEach(id => $(id).addEventListener('input', refresh));
  const base = window.render; let rules = state.rules;
  window.render = function(){ const r = base.apply(this, arguments); if(rules !== state.rules || endsOf !== key()){ rules = state.rules; refresh(); } return r; };
  const F = { navTas: ['tas', 0, 600], navWdir: ['windDir', 0, 360], navWkt: ['windKt', 0, 200], navVar: ['varE', -60, 60], navFlow: ['flow', 0, 99999], navRes: ['reserveMin', 0, 600] };
  Object.entries(F).forEach(([id, [k, lo, hi]]) => {
    $(id).value = cfg()[k] ?? '';
    $(id).addEventListener('change', e => { const v = e.target.value.trim() === '' || !isFinite(+e.target.value) ? null : Math.max(lo, Math.min(hi, +e.target.value)); e.target.value = v ?? ''; db.nav = { ...cfg(), [k]: v }; queueSaveDb(); draw(); });
  });
  $('navRows').addEventListener('change', e => { const i = e.target.dataset.i; if(i == null) return; const name = e.target.value.trim() || `${T('Repère')} ${+i + 1}`, p = pts()[i];
    db.navMarks = marks().map(m => m.lat === p.lat && m.lon === p.lon ? { ...m, name } : m); save(pts().map((x, j) => j === +i ? { ...x, name } : x)); });
  $('navRows').addEventListener('click', e => { const b = e.target.closest('button'); if(!b) return;
    if(b.dataset.del != null) return save(pts().filter((x, i) => i !== +b.dataset.del));
    const p = pts()[b.dataset.keep], has = marks().some(m => m.lat === p.lat && m.lon === p.lon);
    db.navMarks = has ? marks().filter(m => m.lat !== p.lat || m.lon !== p.lon) : [...marks(), { ...p }]; queueSaveDb(); draw(); });
  $('navMark').addEventListener('change', e => { const m = marks()[e.target.value]; if(e.target.value !== '' && m) addPoint({ ...m }); });
  NOTES.forEach(k => $('an_' + k).addEventListener('input', debounce(() => { const n = {}; NOTES.forEach(x => { const v = $('an_' + x).value.trim(); if(v) n[x] = v; }); if(Object.keys(n).length) db.atcNotes = n; else delete db.atcNotes; queueSaveDb(); checkNotes(); }, 400)));
  fillNotes();
  if(window.tracker){
    window.tracker.onTelemetry(t => { const was = flying; flying = t.phase === 'airborne'; gs = t.gsKt; if(flying && !was) next = 1; if((flying || was) && $('view-briefing').classList.contains('active')) drawLive(); });
    window.tracker.onStatus(d => { if(!d.connected && flying){ flying = false; drawLive(); } });
  }
  refresh();
}
if(window.__fbAppReady) init(); else window.addEventListener('fb:ready', init, { once: true });
})();
