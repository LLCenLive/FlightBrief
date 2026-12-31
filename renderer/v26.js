/* =========================================================
   FlightBrief 2.6 — périodes du Profil et nouvelle année
   ---------------------------------------------------------
   Calculs dans year-stats.js. Le choix d'une période ne fait que filtrer l'affichage :
   db.logbook n'est jamais modifié.
   ========================================================= */
(function(){
'use strict';
const FBv26 = {};
window.FBv26 = FBv26;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));
const T = s => FBI18N.tr(s);
const nf = n => Math.round(n).toLocaleString(FBI18N.locale());

/* ---------------- Période affichée dans le Profil ---------------- */
const period = () => db.statsPeriod || 'all';
FBv26.flights = () => FBYear.flightsIn(db.logbook, period());

function refresh(){
  renderProfileStats();
  if(window.FBv18) FBv18.renderRecords();
  if(typeof renderFlightsGlobeArcs === 'function') renderFlightsGlobeArcs();
}
function setPeriod(p){
  const y = new Date().getFullYear();
  db.statsPeriod = p === String(y) ? 'this' : p === String(y - 1) ? 'prev' : p; queueSaveDb(); renderPeriod(); refresh(); }
function renderPeriod(){
  const now = new Date(), y = now.getFullYear(), p = period(), ys = FBYear.years(db.logbook, now);
  const opts = [['all', T('Depuis toujours')], ['this', `${T('Cette année')} (${y})`], ['prev', `${T('Année précédente')} (${y - 1})`], ...ys.filter(v => v < y - 1).map(v => [String(v), String(v)]), ['custom', T('Période au choix…')]];
  $('pfPeriod').innerHTML = opts.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
  $('pfPeriod').value = typeof p === 'object' ? 'custom' : p;
  if($('pfPeriod').selectedIndex < 0) $('pfPeriod').value = 'all'; // année dont les vols ont été supprimés
  $('pfPeriodDates').classList.toggle('hidden', typeof p !== 'object');
  if(typeof p === 'object'){ $('pfFrom').value = p.from || ''; $('pfTo').value = p.to || ''; }
  // Comparaison : une année face à une autre.
  const cur = (FBYear.range(p, now) || {}).year, others = ys.filter(v => v !== cur);
  $('pfCompare').classList.toggle('hidden', !cur || !others.length);
  if(cur && others.length){
    const keep = +$('pfCompareWith').value;
    $('pfCompareWith').innerHTML = others.map(v => `<option>${v}</option>`).join('');
    $('pfCompareWith').value = others.includes(keep) ? keep : (others.find(v => v < cur) || others[0]);
  }
}
// Appelée par renderProfileStats une fois les vols de la période additionnés.
FBv26.onStats = s => {
  const u = FBYear.undated(db.logbook).length;
  $('pfUndated').classList.toggle('hidden', !u);
  $('pfUndated').textContent = u ? `Date à compléter : ${u} vol(s), compté(s) seulement dans « Depuis toujours ».` : '';
  $('pfPeriodEmpty').classList.toggle('hidden', !!s.flights || !db.logbook.length);
  if($('pfCompare').classList.contains('hidden')) return;
  const now = new Date(), cur = FBYear.range(period(), now).year, other = $('pfCompareWith').value;
  const o = FBYear.summary(FBYear.flightsIn(db.logbook, other), cachedAirportLookup);
  const delta = (a, b, f) => { const d = a - b; return Math.abs(d) < 0.5 ? '=' : `${d > 0 ? '+' : '−'}${f(Math.abs(d))}`; };
  const row = (cap, a, b, f) => `<tr><td>${esc(T(cap))}</td><td>${a == null ? '—' : f(a)}</td><td>${b == null ? '—' : f(b)}</td><td>${a == null || b == null ? '—' : delta(a, b, f)}</td></tr>`;
  $('pfCompareBody').innerHTML = `<thead><tr><th></th><th>${cur}${cur === now.getFullYear() ? ' ' + esc(T('(en cours)')) : ''}</th><th>${esc(other)}</th><th>${esc(T('Écart'))}</th></tr></thead><tbody>`
    + row('Vols', s.flights, o.flights, nf) + row('Temps de vol', s.min, o.min, v => minToHhmm(Math.round(v))) + row('Distance', s.nm, o.nm, v => nf(v) + ' NM') + row('Aéroports', s.airports.length, o.airports.length, nf)
    + row('Durée moyenne', s.avgMin, o.avgMin, v => minToHhmm(Math.round(v))) + row('Taux moyen au toucher', s.avgFpm && -s.avgFpm, o.avgFpm && -o.avgFpm, v => nf(v) + ' ft/min') + '</tbody>';
};

/* ---------------- Débrief du vol (fiche du logbook) ---------------- */
// Hauteur selon la distance au seuil : ce vol, puis jusqu'à trois approches précédentes en retrait.
function approachChart(cur, prev){
  const W = 640, H = 150, L = 34, B = 18, top = Math.min(3000, Math.max(1200, ...cur.map(p => p.h)));
  const X = nm => L + (6 - nm) / 6.3 * (W - L - 6), Y = h => H - B - Math.max(0, h) / top * (H - B - 8);
  const line = (pts, cls) => `<polyline class="${cls}" points="${pts.filter(p => p.h <= top).map(p => X(p.nm).toFixed(1) + ',' + Y(p.h).toFixed(1)).join(' ')}"/>`;
  return `<svg class="db-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(T("Hauteur selon la distance au seuil"))}" data-no-i18n>`
    + [500, 1000].map(h => `<line class="grid" x1="${L}" x2="${W}" y1="${Y(h)}" y2="${Y(h)}"/><text x="0" y="${Y(h) + 3}">${h}</text>`).join('')
    + [6, 4, 2, 0].map(n => `<text x="${X(n)}" y="${H - 4}" text-anchor="middle">${n} NM</text>`).join('')
    + `<line class="gs" x1="${X((top - 50) / 318)}" y1="${Y(top)}" x2="${X(0)}" y2="${Y(50)}"/>` + prev.map(p => line(p, 'old')).join('') + line(cur, 'cur') + '</svg>';
}
FBv26.renderDebrief = f => {
  const box = $('routeDebrief'), d = FBDebrief.debrief(f), pts = FBDebrief.approach(f);
  box.classList.toggle('hidden', !d);
  if(!d) return;
  const sim = FBDebrief.similar(db.logbook, f), prev = sim.slice(0, 3).map(FBDebrief.approach).filter(p => p.length > 5), t = FBDebrief.trend(sim), z = f.trackData.touchdown.zone;
  const row = (cls, cap, txt, more) => `<div class="db-row ${cls}"><b>${cap}</b><span>${esc(txt)}</span>${more || ''}</div>`;
  box.innerHTML = '<h4 class="modal-subhead">Débrief</h4>'
    + (d.good ? row('good', 'Point fort', d.good) : '')
    + (d.gap ? row('gap', 'À travailler', d.gap.text, d.gap.beforeSec > 2 && z ? `<button class="btn small" id="dbSeek">Revoir ce moment (${d.gap.beforeSec} s avant le toucher)</button>` : '') + row('next', 'Prochain vol', d.action) : '<div class="hint">Aucun écart marqué sur les mesures disponibles.</div>')
    + (pts.length > 5 ? approachChart(pts, prev) + `<div class="db-legend"><span class="cur">Ce vol</span>${prev.length ? `<span class="old">${prev.length > 1 ? `${prev.length} approches précédentes, même piste et même avion` : 'Approche précédente, même piste et même avion'}</span>` : ''}<span class="gs">Plan de 3°</span></div>` : '')
    + (t ? `<div class="hint">Sur ${t.n} approches précédentes : toucher à ${FBShared.fmtLen(t.distFt)} du seuil, ${FBShared.fmtLen(t.offFt)} de l'axe et ${t.fpm} ft/min (médianes).</div>` : '')
    + `<div class="btn-row own-only"><button class="btn small" onclick="FBOpsUi.trainFrom('${esc(f.id)}')">S'entraîner sur cette piste (3 essais)</button></div>`
    + '<div class="hint">Repères généraux, pour la simulation uniquement : une approche spéciale peut s\'en écarter volontairement.</div>';
  if($('dbSeek')) $('dbSeek').onclick = () => FBv15.approachSeek(d.gap.ts - 4000);
};

/* ---------------- Fenêtre de nouvelle année ---------------- */
function busy(){
  if(!$('trkStopRow').classList.contains('hidden') || !$('trkResultPanel').classList.contains('hidden')) return true; // vol en cours ou PIREP à envoyer
  return [...document.querySelectorAll('.modal-overlay, .wr-overlay, .lightbox, .photo-editor')].some(e => !e.classList.contains('hidden'));
}
let retry = null;
FBv26.checkNewYear = (now = new Date()) => {
  clearTimeout(retry);
  if(!(db.userProfile && db.userProfile.onboarded)) return; // l'accueil d'abord
  const r = FBYear.newYear(db.newYear, db.logbook, now);
  if(r.state !== db.newYear){ db.newYear = r.state; queueSaveDb(); }
  if(!r.invite) return;
  if(busy()){ retry = setTimeout(FBv26.checkNewYear, 20000); return; }
  return openNewYear(now);
};
async function openNewYear(now){
  const year = now.getFullYear(), recap = FBYear.recapYear(db.logbook, now), name = (db.userProfile.firstName || '').trim();
  const ov = document.createElement('div');
  ov.className = 'wr-overlay ny-overlay';
  ov.innerHTML = `<div class="wr-box ny-box" role="dialog" aria-modal="true" aria-labelledby="nyTitle">
      <div class="ny-year" aria-hidden="true">${year}</div>
      <h2 id="nyTitle">${esc(name ? `Bonne année ${name} !` : 'Bonne année !')}</h2>
      <p class="hint" id="nySub"></p><div class="ny-grid" id="nyGrid"></div>
      <div class="btn-row ny-actions"><button class="btn primary" data-a="start">Commencer ma nouvelle année</button><button class="btn" data-a="recap">Consulter mon bilan</button><button class="btn" data-a="later">Me le rappeler plus tard</button></div>
      <button class="ny-never" data-a="never">Ne plus me le proposer cette année</button>
      <p class="hint ny-safe">Tes vols et ton cumul restent intacts : seules les statistiques affichées passent à la nouvelle année.</p></div>`;
  document.body.appendChild(ov);
  const back = document.activeElement;
  const close = decision => { db.newYear = FBYear.decide(decision, now); queueSaveDb(); ov.remove(); document.removeEventListener('keydown', key, true); if(back && back.focus) back.focus(); };
  const key = e => { if(e.key === 'Escape'){ e.stopImmediatePropagation(); close('later'); } };
  document.addEventListener('keydown', key, true);
  ov.addEventListener('click', async e => {
    const a = e.target.dataset && e.target.dataset.a; if(!a) return;
    close(a === 'later' ? 'later' : 'done');
    if(a === 'start'){ setPeriod('this'); switchView('briefing'); FBNotice.show({ kind: 'ok', title: `Bons vols en ${year} !`, text: 'Le Profil affiche maintenant ta nouvelle année. « Depuis toujours » reste à un clic.', ms: 8000 }); }
    if(a === 'recap'){ setPeriod(String(recap)); switchView('profil'); $('wrYear').value = String(recap); FBv17.wrappedOpen(); }
  });
  ov.querySelector('[data-a=start]').focus();
  // Le bilan arrive ensuite : les pays et distances peuvent demander une recherche.
  const w = await FBv17.wrappedStats(String(recap)).catch(() => null);
  if(!w || !w.flights){ $('nySub').textContent = `Pas encore de vol en ${recap} : une page blanche t'attend.`; ov.querySelector('[data-a=recap]').remove(); return; }
  $('nySub').textContent = `Ton année ${recap} en quelques chiffres`;
  const cards = [['Temps de vol', minToHhmm(w.min)], ['Vols', nf(w.flights)], ['Distance', nf(w.nm) + ' NM'], ['Pays', nf(w.countries.length)], ['Aéroports', nf(w.aps)]];
  if(w.favAc) cards.push(['Avion préféré', w.favAc[0]]);
  if(w.best) cards.push(['Atterrissage le plus doux', FBShared.fmtFpm(w.best.r)]);
  if(w.longest) cards.push(['Vol le plus long', `${w.longest.dep || '----'} → ${w.longest.arr || '----'} · ${minToHhmm(w.longest.durationMin || 0)}`]);
  $('nyGrid').innerHTML = cards.map(([k, v]) => `<div><span>${esc(T(k))}</span><b>${esc(v)}</b></div>`).join('');
}

function init(){
  $('pfPeriod').addEventListener('change', e => setPeriod(e.target.value === 'custom' ? { from: `${new Date().getFullYear()}-01-01`, to: '' } : e.target.value));
  ['pfFrom', 'pfTo'].forEach(id => $(id).addEventListener('change', () => setPeriod({ from: $('pfFrom').value, to: $('pfTo').value })));
  $('pfCompareWith').addEventListener('change', renderProfileStats);
  document.querySelector('.tabs [data-view="profil"]').addEventListener('click', () => { renderPeriod(); renderProfileStats(); });
  renderPeriod();
  const after = FBv15.afterLogbookChange;
  FBv15.afterLogbookChange = (...a) => { const r = after(...a); renderPeriod(); FBv26.checkNewYear(); return r; };
  setTimeout(FBv26.checkNewYear, 4000);
  window.addEventListener('focus', () => FBv26.checkNewYear()); // appli restée ouverte à minuit
}
let started = false;
FBv26.init = () => { if(started) return; started = true; init(); };
if(window.__fbAppReady) FBv26.init(); else window.addEventListener('fb:ready', FBv26.init, { once: true });
})();
