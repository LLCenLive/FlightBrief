/* =========================================================
   FlightBrief 2.6 — bandeau d'étape du Briefing, mini-fenêtre, clavier dans les fenêtres
   Calculs dans flight-stage.js.
   ========================================================= */
(function(){
'use strict';
const UI = {};
window.FBStageUi = UI;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));
const val = id => $(id).value.trim();
const ICAO = /^[A-Z][A-Z0-9]{3}$/;
let tel = null;

/* ---------------- Mesures affichables ---------------- */
const text = id => ($(id).textContent.trim() || '—');
const DATA = {
  alt: ['Altitude', () => text('trkAlt')], ias: ['Vitesse (IAS)', () => text('trkIas')], gs: ['Vitesse sol', () => text('trkGs')],
  vs: ['Vario', () => text('trkVs')], hdg: ['Cap', () => text('trkHdg')], radio: ['Fréquence radio', () => text('trkRadio')],
  rem: ['Reste à parcourir', () => _overlayTelemetry.remainingNm != null ? Math.round(_overlayTelemetry.remainingNm) + ' NM' : '—'],
  eta: ['Arrivée estimée', () => _overlayTelemetry.etaIso ? new Date(_overlayTelemetry.etaIso).toLocaleTimeString(FBI18N.locale(), { hour: '2-digit', minute: '2-digit' }) : '—'],
  tod: ['Début de descente', () => text('trkTod').split(' · ')[0]]
};
const note = (cap, id) => [cap, () => val(id) || '—'];

/* ---------------- Contenu de chaque étape ---------------- */
const route = () => { const d = val('depIcao').toUpperCase(), a = val('arrIcao').toUpperCase(); return ICAO.test(d) && ICAO.test(a) ? `${d} → ${a}` : ''; };
const btn = (label, fn, cls = '') => ({ label, fn, cls });
const show = id => { const p = $(id); if(!p) return; p.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth', block: 'start' }); };
const STEPS = { prepare: 'Préparation', ground: 'Départ', flight: 'En vol', approach: 'Approche', landed: 'Arrivée', debrief: 'Débriefing' };

function content(st){
  const r = route(), mini = window.winCtl && winCtl.mini ? [btn('Mini-fenêtre', () => UI.mini(true), 'desktop-only')] : [];
  if(st === 'debrief'){
    const d = _lastTrackedFlight, g = x => x ? x.icao : '';
    const path = r || (g(d.depGuess) && g(d.arrGuess) ? `${g(d.depGuess)} → ${g(d.arrGuess)}` : '');
    return { title: 'Vol terminé', route: path, text: 'Relis ton vol ci-dessous, puis enregistre-le dans ton carnet.',
      data: [['Durée', () => minToHhmm(d.durationMin)], ['Distance', () => `${d.distanceNm} NM`], ['Toucher', () => d.landingRateFpm != null ? `${d.landingRateFpm} ft/min` : '—']],
      acts: [btn('Envoyer le PIREP', () => applyTrackedFlightToLogbook(), 'solid')] };
  }
  if(st === 'landed') return { title: 'Au sol', route: r, text: 'Roule jusqu\'au parking : le vol se clôture tout seul une fois l\'avion garé.',
    data: [DATA.gs, note('Piste', 'an_rwy'), DATA.radio], acts: [btn('Arrêter le vol & envoyer le PIREP', () => stopTrackingAndSendPirep(), 'solid')] };
  if(st === 'approach') return { title: 'Approche', route: r, data: [DATA.rem, DATA.eta, DATA.vs, note('Piste', 'an_rwy'), note('QNH', 'an_qnh')],
    acts: [btn('Fiche arrivée', () => { FBOpsUi.arrival(); show('opsPanel'); }, 'solid'), ...mini] };
  if(st === 'flight') return { title: (PHASE_META[_overlayTelemetry.phase] || { label: 'En vol' }).label, route: r, data: [DATA.alt, DATA.rem, DATA.eta, DATA.tod],
    acts: [...mini, btn('Fiche arrivée', () => { FBOpsUi.arrival(); show('opsPanel'); }), btn('Bloc-notes', () => show('notesPanel'))] };
  if(st === 'ground') return { title: 'Prêt au départ', route: r, text: r ? 'Le suivi est lancé. Il enregistre dès que l\'avion roule.' : 'Vol libre : le suivi enregistre dès que l\'avion roule, et reconnaît les terrains tout seul.',
    data: [note('Piste', 'an_rwy'), note('Transpondeur', 'an_squawk'), note('Altitude autorisée', 'an_alt'), DATA.radio], acts: [btn('Bloc-notes', () => show('notesPanel')), ...mini] };
  if(r) return { title: 'Vol préparé', route: r, text: val('aircraft'), data: [['Durée estimée', () => val('duration') || '—'], ['Niveau / Altitude', () => val('altitude') || '—']],
    acts: [...(window.tracker ? [btn('Lancer le vol & le tracker', launch, 'solid desktop-only')] : []), btn('Enregistrer le vol', () => sendBriefingToLogbook(), 'solid online-only'), btn('Changer de vol', () => FBv18.resetBriefing())] };
  const last = FBShared.lastFlight(db.logbook), leg = FBStage.nextTourLeg(db.careers, last && last.arr);
  return { title: 'Où vas-tu aujourd\'hui ?', text: 'Importe un plan SimBrief, remplis le départ et l\'arrivée, ou pars sans plan.', data: [],
    acts: [btn('Importer SimBrief', () => { if(val('sbUsername')) importFromSimbrief(); else { $('sbUsername').focus(); $('sbStatus').className = 'status-msg'; $('sbStatus').textContent = 'Indique ton pseudo SimBrief.'; } }, 'solid'),
      ...(leg ? [btn(`Continuer le tour : ${leg.dep} → ${leg.arr}`, () => prepareTourLeg(leg.careerId, leg.tourId, leg.i))] : []),
      ...(window.tracker ? [btn('Vol libre', launch, 'desktop-only')] : []), btn('Une idée de vol', () => FBv17.flyOpen())] };
}
// Même fonction que le bouton du panneau ; l'erreur éventuelle est répétée ici, là où l'on a cliqué.
async function launch(){
  const b = $('stageActs').querySelector('.busy-able'); if(b){ b.disabled = true; b.textContent = 'Connexion en cours…'; }
  try{ await toggleTrackerConnection(); }finally{ sig = ''; draw(); if(!_trackerConnectedState) $('stageMsg').textContent = $('trkStatusMsg').textContent; }
}

/* ---------------- Rendu ---------------- */
let sig = '', cur = '', shown = null, cells = [], acts = [], lostLink = false;
const now = () => FBStage.stage({ connected: _trackerConnectedState, phase: tel && tel.phase, leg: _overlayTelemetry.phase, result: _lastTrackedFlight, remainingNm: _overlayTelemetry.remainingNm, totalNm: _overlayTotalRouteNm });
function draw(){
  const st = now(), c = content(st), key = JSON.stringify([st, c.title, c.route, c.text, c.data.map(d => d[0]), c.acts.map(a => a.label)]);
  cells = c.data; acts = c.acts;
  if(key !== sig){
    sig = key;
    if(st !== cur){ cur = st; $('view-briefing').dataset.stage = st; $('prepToggle').setAttribute('aria-expanded', 'false'); $('panel').classList.remove('show-prep'); setTimeout(() => trackMap && trackMap.invalidateSize(), 60); }
    $('stageSteps').innerHTML = FBStage.STAGES.map((s, i) => `<li class="${i < FBStage.STAGES.indexOf(st) ? 'done' : ''}"${s === st ? ' aria-current="step"' : ''}>${STEPS[s]}</li>`).join('');
    $('stageTitle').innerHTML = `<span>${esc(c.title)}</span>${c.route ? ` <span class="stage-route" data-no-i18n>${esc(c.route)}</span>` : ''}`;
    $('stageMsg').textContent = '';
    $('stageData').innerHTML = cells.map(d => `<div><dt>${d[0]}</dt><dd data-no-i18n></dd></div>`).join('');
    $('stageActs').innerHTML = acts.map((a, i) => `<button type="button" class="btn ${a.cls}${/solid|Vol libre/.test(a.cls + a.label) ? ' busy-able' : ''}" data-i="${i}">${esc(a.label)}</button>`).join('');
    $('miniTitle').innerHTML = $('stageTitle').innerHTML;
  }
  $('stageData').querySelectorAll('dd').forEach((d, i) => { const v = cells[i][1](); if(d.textContent !== v) d.textContent = v; });
  const hint = lostLink ? 'Liaison perdue — vol gardé en mémoire' : st === 'landed' ? $('trkEndHint').textContent : st === 'debrief' && $('trkStatusMsg').classList.contains('warn') ? $('trkStatusMsg').textContent : '';
  const txt = hint || c.text || ''; if(txt !== shown){ shown = txt; $('stageText').textContent = txt; }
  if(document.body.classList.contains('mini')) drawMini();
}
UI.draw = draw;
UI.togglePrep = () => { const on = $('panel').classList.toggle('show-prep'); $('prepToggle').setAttribute('aria-expanded', String(on)); };

/* ---------------- Mini-fenêtre : trois mesures au choix, au-dessus du simulateur ---------------- */
const fields = () => { const f = Array.isArray(db.miniFields) ? db.miniFields.filter(k => DATA[k]) : []; return ['alt', 'rem', 'eta'].map((d, i) => f[i] || d); };
function drawMini(){ $('miniData').querySelectorAll('output').forEach((o, i) => { const v = DATA[fields()[i]][1](); if(o.textContent !== v) o.textContent = v; }); }
UI.mini = async (on, fromDeck) => {
  if(!window.winCtl || !winCtl.mini) return;
  await winCtl.mini(on, on ? db.copilot && db.copilot.enabled && db.copilot.captions : fromDeck);
  document.body.classList.toggle('mini', on);
  if(on){
    $('miniData').innerHTML = fields().map((k, i) => `<div><select aria-label="Mesure affichée" data-i="${i}">${Object.keys(DATA).map(x => `<option value="${x}"${x === k ? ' selected' : ''}>${DATA[x][0]}</option>`).join('')}</select><output data-no-i18n></output></div>`).join('');
    drawMini(); $('miniExit').focus();
  } else setTimeout(() => trackMap && trackMap.invalidateSize(), 80);
};

/* ---------------- Fenêtres : rôle, titre, focus et Échap identiques partout ---------------- */
const FOCUS = 'button:not([disabled]),a[href],input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';
const inside = box => [...box.querySelectorAll(FOCUS)].filter(e => e.getClientRects().length);
const stack = [];
function watchModals(){
  document.querySelectorAll('.modal-overlay').forEach(ov => {
    const box = ov.querySelector('.modal') || ov.firstElementChild; if(!box) return;
    if(!box.hasAttribute('role')){ box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); }
    const sync = () => {
      const open = !ov.classList.contains('hidden'), at = stack.findIndex(x => x.ov === ov);
      if(open && at < 0){
        stack.push({ ov, from: document.activeElement });
        if(!box.hasAttribute('aria-labelledby')){ const h = box.querySelector('h1,h2,h3,.modal-title'); if(h) box.setAttribute('aria-label', h.textContent.trim()); }
        setTimeout(() => { if(!ov.classList.contains('hidden') && !ov.contains(document.activeElement)){ box.tabIndex = -1; box.focus({ preventScroll: true }); } }, 0);
      } else if(!open && at >= 0){
        const [x] = stack.splice(at, 1);
        if(x.from && x.from.isConnected && (document.activeElement === document.body || ov.contains(document.activeElement))) x.from.focus({ preventScroll: true });
      }
    };
    new MutationObserver(sync).observe(ov, { attributes: true, attributeFilter: ['class'] });
    sync();
  });
  document.addEventListener('keydown', e => {
    const top = stack[stack.length - 1]; if(!top) return;
    if(e.key === 'Escape' && ['cbTitleOverlay', 'cbViewerOverlay'].includes(top.ov.id)){ top.ov.click(); return; } // les autres ont déjà leur touche Échap
    if(e.key !== 'Tab') return;
    const list = inside(top.ov), a = document.activeElement; if(!list.length) return;
    const first = list[0], last = list[list.length - 1];
    if(!top.ov.contains(a) || (e.shiftKey ? a === first || !list.includes(a) : a === last)){ e.preventDefault(); (e.shiftKey ? last : first).focus(); }
  });
}

/* ---------------- Taille de l'interface ---------------- */
async function initScale(){
  const s = $('uiScale'); if(!s || !window.winCtl || !winCtl.zoom) return;
  s.value = String(await winCtl.zoom());
  s.addEventListener('change', () => winCtl.zoom(+s.value));
}

/* ---------------- Unités ---------------- */
function initUnits(){
  $('unitsPanel').querySelectorAll('select').forEach(s => {
    s.value = FBShared.getUnits()[s.dataset.unit];
    s.addEventListener('change', () => {
      db.units = FBShared.setUnits({ ...db.units, [s.dataset.unit]: s.value }); queueSaveDb();
      window.dispatchEvent(new Event('fb:units')); draw(); // chaque écran déjà rempli se réécrit
    });
  });
}

function init(){
  $('stageActs').addEventListener('click', e => { const b = e.target.closest('button'); if(b && acts[+b.dataset.i]) acts[+b.dataset.i].fn(); });
  $('miniData').addEventListener('change', e => { const f = fields(); f[+e.target.dataset.i] = e.target.value; db.miniFields = f; queueSaveDb(); drawMini(); });
  $('view-briefing').addEventListener('input', () => draw());
  const wrap = name => { const f = window[name]; window[name] = (...a) => { const r = f(...a); draw(); return r; }; };
  wrap('render'); wrap('updateBriefingSaveVisibility');
  const after = FBv15.afterLogbookChange; FBv15.afterLogbookChange = (...a) => { const r = after(...a); draw(); return r; };
  if(window.tracker){
    tracker.onTelemetry(t => { tel = t; setTimeout(draw, 0); }); // après le calcul de l'arrivée estimée, fait sur le même message
    tracker.onFlightEnd(() => { tel = null; draw(); });
    tracker.onStatus(d => { lostLink = !!d.suspended; if(!d.connected) tel = null; draw(); });
  }
  watchModals(); initScale(); initUnits(); draw();
}
if(window.__fbAppReady) init(); else window.addEventListener('fb:ready', init, { once: true });
})();
