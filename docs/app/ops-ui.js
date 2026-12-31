/* =========================================================
   FlightBrief 2.7 — panneau « Suivi du plan » du Briefing, entraînement, correction des touchers
   Calculs dans flight-ops.js.
   ========================================================= */
(function(){
'use strict';
const UI = {};
window.FBOpsUi = UI;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));
const T = s => FBI18N.tr(s);
const val = id => ($(id) ? $(id).value.trim() : '');
const code = id => val(id).toUpperCase();
const ICAO = /^[A-Z][A-Z0-9]{3}$/;

let tel = null, st = FBOps.start(), fx = null, fxOf = null, dep = null, depOf = null, divert = null, arr = null, alerted = false, drawn = 0, restored = false;
const airborne = () => !!tel && tel.phase === 'airborne';
const units = () => FBAircraftUi.units() || (db.ofp && db.ofp.plan && db.ofp.plan.units) || 'kg';
// Le plan ne sert au prévu / réalisé que s'il correspond au vol en cours.
function plan(){
  const o = db.ofp;
  if(!o || !o.plan || o.dep !== code('depIcao') || o.arr !== code('arrIcao')) return null;
  if(fxOf !== o){ fxOf = o; fx = FBOps.route(o); }
  return o;
}
async function findDep(){
  const c = code('depIcao'); if(depOf === c) return;
  depOf = c; dep = null;
  if(ICAO.test(c)) try{ const a = await window.api.lookupAirport(c); if(depOf === c && a && Number.isFinite(a.lat)) dep = a; }catch(e){ /* contrôle de position sauté */ }
}

/* ---------------- Rendu ---------------- */
const signed = (v, f) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${f(Math.abs(v))}`;
const min = s => `${Math.round(s / 60)} min`;
const put = (id, html) => { const b = $(id); if(b._html !== html){ b._html = html; b.innerHTML = html; } };
function draw(){
  drawn = Date.now();
  if(document.hidden || !$('view-briefing').classList.contains('active')) return;
  const o = plan(), up = airborne(), landed = tel && tel.phase === 'landed';
  const other = state.rules === 'VFR' && db.ofp && db.ofp.dep !== code('depIcao') && db.ofp.arr !== code('arrIcao'); // plan SimBrief d'un tout autre vol
  const list = up || landed ? [] : FBOps.check(other ? null : db.ofp, { dep: code('depIcao'), arr: code('arrIcao'), callsign: code('callsign'), units: FBAircraftUi.units() }, tel, dep, Date.now()).filter(() => code('depIcao') || code('arrIcao'));
  const ok = !up && !landed && o && tel && !list.length;
  put('opsCheck', list.map(c => `<div class="ops-line ${c.level}"><b>${c.level === 'warn' ? 'À vérifier' : 'À noter'}</b><span>${esc(c.text)}</span></div>`).join('') + (ok ? '<div class="ops-line ok"><b>Prêt</b><span>Aucun écart trouvé avec le plan.</span></div>' : ''));
  let live = '';
  if(up){
    const p = FBOps.progress(st, tel, o ? fx : null, _overlayTelemetry.remainingNm, o && o.plan), tile = (c, v, cls) => `<div class="tstat"><div class="cap">${c}</div><div class="val val-sm ${cls || ''}">${v}</div></div>`;
    if(p.dFuelLbs != null) live += tile('Carburant / plan', FBOps.weight(p.dFuelLbs, units(), true));
    if(p.dSec != null) live += tile('Temps / plan', signed(p.dSec, min));
    live += tile("Carburant estimé à l'arrivée", p.landingLbs != null ? FBOps.weight(p.landingLbs, units()) : '—', p.low ? 'low' : '');
    live = `<div class="telemetry-grid">${live}</div>`;
    const why = p.low ? "Le carburant estimé à l'arrivée passe sous la réserve : pense à une escale ou à un déroutement." : p.offRoute ? "Tu es à plus de 30 NM de la route du plan : l'estimation suit ta consommation observée." : p.landingLbs == null ? "Estimation du carburant après 20 NM de croisière stable." : p.method === 'observed' ? 'Estimé avec ta consommation des 60 derniers NM.' : '';
    live += (why ? `<div class="hint${p.low ? ' ops-low' : ''}">${why}</div>` : '') + (p.refuel ? '<div class="hint">Carburant ajouté en vol : les écarts au plan en tiennent compte.</div>' : '');
    const last = st.passed.filter(x => x.lbs != null).slice(-4).reverse();
    if(last.length && o) live += `<table class="phase-table ops-fixes"><thead><tr><th>Point passé</th><th>Prévu</th><th>Réel</th><th>Temps</th></tr></thead><tbody>${last.map(x => `<tr><td data-no-i18n>${esc(x.id)}</td><td>${FBOps.weight(x.planLbs, units())}</td><td>${FBOps.weight(x.lbs, units())}</td><td>${x.sec == null ? '—' : signed(x.sec - x.planSec, min)}</td></tr>`).join('')}</tbody></table>`;
  }
  put('opsLive', live);
  $('opsDivert').classList.toggle('hidden', !up && !divert);
  $('opsDivertUndo').classList.toggle('hidden', !divert);
  put('opsDivertMsg', divert ? `Déroutement vers ${esc(code('arrIcao'))}. Destination prévue : ${esc(divert.arr)}.` : '');
  $('opsArrBtn').classList.toggle('hidden', !ICAO.test(code('arrIcao')));
  $('opsPanel').classList.toggle('hidden', !list.length && !ok && !live && !divert && !arr && !o);
}
const soon = debounce(() => { findDep().then(draw); }, 300);
UI.refresh = soon;

/* ---------------- Déroutement ---------------- */
async function setArr(icao, name){
  $('arrIcao').value = icao; $('arrName').value = name || '';
  ['arrIcao', 'arrName'].forEach(id => ['input', 'change'].forEach(e => $(id).dispatchEvent(new Event(e, { bubbles: true }))));
  render();
}
// Gardé sur le disque : l'appli peut redémarrer en vol.
function keep(){ if(divert) db.openDivert = { ...divert, dep: code('depIcao'), depName: val('depName'), to: code('arrIcao'), toName: val('arrName'), at: Date.now() }; else delete db.openDivert; queueSaveDb(); }
function offerDivert(){
  const d = db.openDivert; if(!d) return;
  if(Date.now() - d.at > 18 * 3600000 || !ICAO.test(d.to || '') || !ICAO.test(d.dep || '') || code('depIcao')){ delete db.openDivert; queueSaveDb(); return; }
  FBNotice.show({ kind: 'info', key: 'divert', sound: false, title: `Ton déroutement vers ${d.to} était en cours`, text: `${d.dep} → ${d.arr}, dérouté vers ${d.to}.`, ms: 0, actions: [
    { label: 'Reprendre', primary: true, fn: async () => { $('depIcao').value = d.dep; $('depName').value = d.depName || ''; ['depIcao', 'depName'].forEach(id => $(id).dispatchEvent(new Event('input', { bubbles: true }))); await setArr(d.to, d.toName); divert = { arr: d.arr, name: d.name }; restored = !airborne(); draw(); } },
    { label: 'Oublier', fn: () => { delete db.openDivert; queueSaveDb(); } }] });
}
UI.divert = async () => {
  const to = code('opsDivertTo'), msg = t => { $('opsDivertMsg')._html = null; $('opsDivertMsg').textContent = t; };
  if(!ICAO.test(to)) return msg('Indique un code OACI à 4 caractères (ex : LFPG).');
  if(to === code('arrIcao')) return msg("C'est déjà ta destination.");
  let a = null; try{ a = await window.api.lookupAirport(to); }catch(e){ /* traité dessous */ }
  if(!a) return msg(`Aéroport ${to} inconnu : la destination n'a pas changé.`);
  if(!divert) divert = { arr: code('arrIcao'), name: val('arrName') };
  await setArr(to, a.name); $('opsDivertTo').value = '';
  if(divert.arr === to) divert = null;
  keep();
  arr = null; put('opsArr', ''); draw();
  if(airborne()) UI.arrival();
};
UI.divertUndo = async () => { if(!divert) return; const d = divert; divert = null; keep(); await setArr(d.arr, d.name); arr = null; put('opsArr', ''); draw(); };
UI.fuelLow = () => !!tel && FBOps.progress(st, tel, plan() ? fx : null, _overlayTelemetry.remainingNm, db.ofp && db.ofp.plan).low;
UI.flightExtras = () => divert && divert.arr ? { divertedFrom: divert.arr } : {};

/* ---------------- Fiche arrivée ---------------- */
UI.arrival = async () => {
  const icao = code('arrIcao'); if(!ICAO.test(icao)) return;
  const first = !arr || arr.icao !== icao;
  arr = { icao, at: Date.now(), metar: first ? null : arr.metar };
  if(first) put('opsArr', '<div class="hint">Récupération en cours…</div>'); draw();
  const me = arr, [m, r] = await Promise.all([
    fetch(`https://aviationweather.gov/api/data/metar?ids=${icao}&format=json`).then(x => x.ok ? x.json() : []).then(l => l[0] || null).catch(() => null),
    window.api.airportRunways ? window.api.airportRunways(icao).catch(() => []) : []
  ]);
  if(arr !== me) return; // autre destination entre-temps
  arr.failed = !m; if(m) arr.metar = m; arr.runways = r || [];
  drawArrival();
};
function drawArrival(){
  const { icao, metar: m, failed, runways } = arr, o = plan(), cp = db.copilot || {}, notes = (db.arrivalNotes || {})[icao] || '';
  const row = (k, v) => `<div class="ops-line"><b>${k}</b><span>${v}</span></div>`;
  const wind = m ? FBOps.runwaysForWind(runways, m.wdir, m.wspd) : [], before = o && o.plan.destMetar, freqs = FBv15.stationsAt ? FBv15.stationsAt(icao) : [];
  const age = m && m.obsTime ? Math.max(0, Math.round((Date.now() / 1000 - m.obsTime) / 60)) : null;
  $('opsArr')._html = null;
  put('opsArr', `<h4 class="modal-subhead">Arrivée à <span data-no-i18n>${esc(icao)}</span></h4>`
    + (m ? row('Météo', `<span data-no-i18n>${esc(m.rawOb)}</span>${age != null ? ` <small>observée il y a ${age} min</small>` : ''}`) : row('Météo', 'Pas de METAR disponible : vérifie le calage et le vent autrement.'))
    + (failed && m ? '<div class="hint">Actualisation impossible : dernière observation reçue.</div>' : '')
    + (m && before && before.replace(/^METAR\s+/, '') !== String(m.rawOb).replace(/^METAR\s+/, '') ? row('Au moment du plan', `<span data-no-i18n>${esc(before)}</span>`) : '')
    + (m && m.altim != null ? row('Calage', FBShared.fmtPressure(m.altim)) : '')
    + (o && o.plan.arrRwy ? row('Piste du plan', `<span data-no-i18n>${esc(o.plan.arrRwy)}</span>`) : '')
    + (m ? row('Face au vent', wind.length ? wind.slice(0, 2).map(w => `<span data-no-i18n>${esc(w.id)}</span> (${w.head} kt de face, ${w.cross} kt de travers)`).join(' · ') : 'Vent faible, variable ou piste inconnue : pas de préférence.') : '')
    + (val('approach') ? row('Ton approche', `<span data-no-i18n>${esc(val('approach'))}</span>`) : '')
    + (freqs.length ? row('Fréquences', `<span data-no-i18n>${freqs.map(f => `${esc(f.callsign)} ${esc(f.frequency || '')}`).join(' · ')}</span>`) : '')
    + `<div class="row2"><div class="field"><label for="opsMins">Minimums (ft sol)</label><input type="number" id="opsMins" min="0" max="1500" step="10" value="${+cp.minimums || ''}"></div>
       <div class="field"><label for="opsVapp">Vitesse d'approche (kt)</label><input type="number" id="opsVapp" min="0" max="220" value="${+cp.vapp || ''}"></div></div>
       <div class="field"><label for="opsNotes">Notes pour ce terrain (remise de gaz, roulage…)</label><textarea id="opsNotes" rows="2" maxlength="600">${esc(notes)}</textarea></div>
       <div class="hint">La piste réellement assignée est celle donnée par le contrôle. Pour la simulation uniquement.</div>`);
  // Mêmes réglages que le copilote vocal : on passe par ses champs.
  [['opsMins', 'cpMins'], ['opsVapp', 'cpVapp']].forEach(([a, b]) => $(a).addEventListener('change', e => { $(b).value = e.target.value; $(b).dispatchEvent(new Event('change')); e.target.value = $(b).value; }));
  $('opsNotes').addEventListener('change', e => { db.arrivalNotes = { ...(db.arrivalNotes || {}) }; if(e.target.value.trim()) db.arrivalNotes[icao] = e.target.value.trim(); else delete db.arrivalNotes[icao]; queueSaveDb(); });
}

/* ---------------- Télémétrie ---------------- */
function onTel(t){
  const was = tel && tel.phase; tel = t;
  FBOps.track(st, t, Date.now(), plan() ? fx : null);
  if(was !== t.phase || Date.now() - drawn > 2000) draw();
  if(t.phase !== 'airborne') return;
  const tod = _overlayTelemetry.todMin, warn = +db.todAlertMin || 0;
  if(warn && !(window.FBWatch && FBWatch.on()) && !alerted && tod != null && tod <= warn && tod > 0 && _overlayTelemetry.todState !== 'passed'){
    alerted = true;
    FBNotice.show({ kind: 'info', key: 'tod', title: 'Début de descente bientôt', text: `Dans ${Math.max(1, Math.round(tod))} min.`, ms: 0 });
    FBv15.watchTestSound();
  }
  // Fiche prête 20 min avant la descente, puis météo rafraîchie tous les quarts d'heure (sauf saisie en cours).
  const near = (tod != null && tod <= 20) || _overlayTelemetry.todState === 'passed';
  if(near && ICAO.test(code('arrIcao')) && (!arr || arr.icao !== code('arrIcao') || Date.now() - arr.at > 15 * 60000) && !$('opsArr').contains(document.activeElement)) UI.arrival();
}

/* ---------------- Entraînement : trois essais sur une piste ---------------- */
const sessions = () => db.training || [];
UI.trainFrom = id => {
  const f = db.logbook.find(x => x.id === id), t = f && f.trackData && f.trackData.touchdown; if(!t) return;
  newSession({ icao: FBShared.up(f.arr), rwy: (t.zone && t.zone.thresholdIdent) || '', aircraft: f.aircraft || '' });
};
function newSession(o){
  db.training = [{ id: 't' + Date.now().toString(36), createdAt: Date.now(), note: '', ...o }, ...sessions()].slice(0, 100);
  queueSaveDb(); if(typeof closeRouteModal === 'function') closeRouteModal(); renderTraining(); switchView('tools'); $('trCard').scrollIntoView({ block: 'center' });
}
UI.trainNew = () => {
  const icao = code('trIcao'); if(!ICAO.test(icao)){ $('trMsg').textContent = 'Indique un code OACI à 4 caractères (ex : LFPG).'; return; }
  $('trMsg').textContent = ''; newSession({ icao, rwy: code('trRwy'), aircraft: val('trAircraft') }); $('trIcao').value = ''; $('trRwy').value = '';
};
UI.trainAgain = id => { const s = sessions().find(x => x.id === id); if(s) newSession({ icao: s.icao, rwy: s.rwy, aircraft: s.aircraft }); };
UI.trainDelete = id => { const old = db.training; db.training = sessions().filter(x => x.id !== id); queueSaveDb(); renderTraining();
  FBNotice.show({ kind: 'info', key: 'tr-del', sound: false, title: 'Séance retirée', text: 'Tes vols restent dans le logbook.', actions: [{ label: 'Rétablir', fn: () => { db.training = old; queueSaveDb(); renderTraining(); } }] }); };
UI.trainNote = (id, v) => { const s = sessions().find(x => x.id === id); if(s){ s.note = v.trim(); queueSaveDb(); } };
const WORK = { dist: 'le point de toucher', off: "l'axe", fpm: 'le taux au toucher' };
function renderTraining(){
  const list = sessions(), ft = v => v == null ? '—' : FBShared.fmtLen(v);
  $('trAircrafts').innerHTML = (db.hangar || []).map(a => `<option value="${esc(a.name)}">`).join('');
  $('trList').innerHTML = list.length ? list.slice(0, 20).map(s => {
    const at = FBOps.attempts(s, db.logbook), r = FBOps.regularity(at), id = esc(s.id);
    return `<div class="tr-item"><div class="tr-head"><b data-no-i18n>${esc(s.icao)}${s.rwy ? ' · ' + esc(s.rwy) : ''}${s.aircraft ? ' · ' + esc(s.aircraft) : ''}</b><small>${new Date(s.createdAt).toLocaleDateString(FBI18N.locale())}</small><span>${at.length}/${FBOps.GOAL} essais</span></div>`
      + (at.length ? `<table class="phase-table"><thead><tr><th>Essai</th><th>Distance du seuil</th><th>Écart à l'axe</th><th>Taux</th></tr></thead><tbody>${at.map((a, i) => `<tr><td>${i + 1}</td><td>${ft(a.dist)}</td><td>${ft(a.off)}</td><td>${a.fpm != null ? esc(FBShared.fmtFpm(a.fpm)) : '—'}</td></tr>`).join('')}</tbody></table>` : '<div class="hint">Pose-toi sur cette piste : tes prochains atterrissages enregistrés comptent, touch-and-go compris.</div>')
      + (r ? `<div class="hint">Écart entre tes essais : ${ft(r.dist)} en distance, ${ft(r.off)} sur l'axe, ${r.fpm == null ? '—' : r.fpm} ft/min au toucher.</div>${r.steady === true ? '<div class="ops-line ok"><b>Régulier</b><span>Tes trois essais se ressemblent.</span></div>' : r.steady === false ? `<div class="ops-line warn"><b>À régulariser</b><span>${esc(T(WORK[r.work]))}</span></div>` : ''}` : '')
      + `<input type="text" maxlength="300" value="${esc(s.note)}" placeholder="Ta note sur cette séance" aria-label="Ta note sur cette séance" onchange="FBOpsUi.trainNote('${id}', this.value)">
        <div class="btn-row"><button class="btn small" onclick="FBOpsUi.trainAgain('${id}')">Refaire cette séance</button><button class="btn small" onclick="FBOpsUi.trainDelete('${id}')">Retirer</button></div></div>`;
  }).join('') : '<div class="hint">Aucune séance. Crée-en une ici, ou depuis le débrief d\'un vol.</div>';
}
UI.renderTraining = renderTraining;

/* ---------------- Corriger touchers et remises de gaz d'un vol ---------------- */
UI.renderFix = f => {
  const td = f.trackData, box = $('routeFix'), land = td.landings || [], ga = td.goArounds || [], hour = ts => ts ? new Date(ts).toLocaleTimeString(FBI18N.locale(), { hour: '2-digit', minute: '2-digit' }) : '';
  box.classList.toggle('hidden', !td.touchdown);
  if(!td.touchdown) return;
  const line = (txt, kind, i, can) => `<div class="ops-line"><span>${txt}</span>${can ? `<button class="btn small" data-kind="${kind}" data-i="${i}">Retirer</button>` : '<small>atterrissage final</small>'}</div>`;
  box.innerHTML = `<summary>Corriger les touchers et remises de gaz</summary>
    ${land.map((l, i) => line(`${hour(l.ts)} · <span data-no-i18n>${esc(l.icao || '—')}</span> · ${esc(FBShared.fmtFpm(l.fpm))}`, 'landings', i, i < land.length - 1)).join('')}
    ${ga.map((g, i) => line(`${hour(g.ts)} · Remise de gaz`, 'goArounds', i, true)).join('')}
    <div class="field"><label for="fixBounce">Rebonds de l'atterrissage final</label><input type="number" id="fixBounce" min="0" max="20" value="${td.bounceCount || 0}"></div>
    ${td.measured ? '<button class="btn small" data-kind="reset">Revenir aux mesures du tracker</button>' : ''}`;
  const apply = fn => {
    if(!td.measured) td.measured = { bounceCount: td.bounceCount || 0, landings: td.landings || null, goArounds: td.goArounds || null };
    fn();
    const sc = FBShared.flightLandingScore(f); if(sc) td.landingScore = { score: sc.score, letter: sc.letter };
    queueSaveDb(); if(window.FBv15) FBv15.afterLogbookChange(); renderLogbook(); openRouteModal(f.id); $('routeFix').open = true;
  };
  box.querySelectorAll('button[data-kind]').forEach(b => b.onclick = () => apply(() => {
    const k = b.dataset.kind;
    if(k === 'reset'){ const m = td.measured; td.bounceCount = m.bounceCount; ['landings', 'goArounds'].forEach(x => { if(m[x]) td[x] = m[x]; else delete td[x]; }); delete td.measured; }
    else td[k] = td[k].filter((x, i) => i !== +b.dataset.i);
  }));
  $('fixBounce').onchange = e => { const n = Math.max(0, Math.min(20, Math.round(+e.target.value) || 0)); apply(() => { td.bounceCount = n; }); };
};

function init(){
  ['depIcao', 'arrIcao', 'callsign'].forEach(id => $(id).addEventListener('input', soon));
  document.querySelector('.tabs [data-view="briefing"]').addEventListener('click', soon);
  document.querySelector('.tabs [data-view="tools"]').addEventListener('click', renderTraining);
  window.addEventListener('fb:units', () => { renderTraining(); if(arr && arr.metar) drawArrival(); draw(); });
  $('todAlert').value = String(+db.todAlertMin || 0);
  $('todAlert').addEventListener('change', e => { db.todAlertMin = +e.target.value; alerted = false; queueSaveDb(); });
  if(window.tracker){
    window.tracker.onTelemetry(onTel);
    window.tracker.onFlightStart(() => { st = FBOps.start(); st.wasGround = !restored; if(!restored && divert){ divert = null; keep(); } restored = false; arr = null; alerted = false; put('opsArr', ''); draw(); });
    window.tracker.onStatus(d => { if(!d.connected && !d.suspended){ tel = null; st = FBOps.start(); soon(); } });
  }
  const after = FBv15.afterLogbookChange; FBv15.afterLogbookChange = (...a) => { if(db.openDivert && !airborne()){ delete db.openDivert; queueSaveDb(); } return after(...a); }; // PIREP enregistré
  offerDivert(); renderTraining(); soon();
}
if(window.__fbAppReady) init(); else window.addEventListener('fb:ready', init, { once: true });
UI._tel = onTel; // rejeu de télémétrie pour les essais
})();
