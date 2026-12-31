/* =========================================================
   FlightBrief 2.6 — veille long-courrier : panneau du Briefing, silence, réveil
   Calculs dans long-haul.js.
   ========================================================= */
(function(){
'use strict';
const UI = {};
window.FBWatch = UI;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));
const T = s => FBI18N.tr(s);
let on = false, tel = null, lost = false, st = FBLong.start(), list = [], bell = 0, drawn = '';

const cfg = () => { const c = db.longHaul && typeof db.longHaul === 'object' ? db.longHaul : (db.longHaul = {}); return { lead: [2, 5, 10, 15, 20, 30].includes(+c.lead) ? +c.lead : 10, level: c.level !== false, fir: c.fir === true, volume: Number.isFinite(+c.volume) && c.volume != null ? Math.max(10, Math.min(100, +c.volume)) : 70 }; };
UI.on = () => on;
UI.silent = () => on; // copilote et sons des notifications (v17.js, v18.js)

/* ---------------- Mesures ---------------- */
const level = ft => `FL${Math.round(ft / 100)}`;
const label = e => e.kind === 'level' ? `Changement de niveau à ${e.id} : ${level(e.altFt)}` : e.kind === 'fir' ? `Entrée dans le secteur ${e.id}` : e.kind === 'tod' ? 'Début de descente' : 'Arrivée';
const ALERTS = { lost: 'Liaison avec le simulateur perdue', ap: 'Pilote automatique coupé', vs: 'L\'avion change d\'altitude sans que ce soit prévu', low: 'Carburant sous la réserve à l\'arrivée' };
const alertText = a => ALERTS[a.kind] || label(a.ev);
function measure(){
  const t = tel, ot = _overlayTelemetry; if(!t || t.phase !== 'airborne'){ list = []; return; }
  const o = db.ofp, code = id => $(id).value.trim().toUpperCase(), same = o && o.dep === code('depIcao') && o.arr === code('arrIcao');
  const s = t.sys || {}, rate = FBLong.rateOf(s.simRate);
  list = FBLong.events(same ? o.navlog : null, t, ot.todState === 'passed' ? null : ot.todNm, ot.remainingNm).map(e => {
    const min = FBLong.minutes(e.nm, t.gsKt || 0, s.simRate);
    return { ...e, min, sim: min == null ? null : FBLong.simClock(s.zuluSec, min * rate) };
  }).filter(e => e.min != null);
}
const clock = min => new Date(Date.now() + min * 60000).toLocaleTimeString(FBI18N.locale(), { hour: '2-digit', minute: '2-digit' });
const span = min => min < 1 ? '< 1 min' : min < 60 ? `${Math.round(min)} min` : `${Math.floor(Math.round(min) / 60)} h ${String(Math.round(min) % 60).padStart(2, '0')}`;

/* ---------------- Marche, arrêt, réponse ---------------- */
UI.toggle = v => {
  const want = v == null ? !on : !!v; if(want === on) return;
  if(want && !(tel && tel.phase === 'airborne')) return;
  on = want; st = FBLong.start(); clearTimeout(bell);
  if(window.winCtl && winCtl.keepAwake) winCtl.keepAwake(on);
  if(!on) document.querySelectorAll('.notice[data-key="watch"]').forEach(n => n.remove());
  draw(); push();
};
UI.ack = () => {
  const a = FBLong.ack(st); if(!a) return;
  document.querySelectorAll('.notice[data-key="watch"]').forEach(n => n.remove());
  if(a.kind === 'tod') return UI.toggle(false); // la descente commence : le copilote reprend la parole
  draw(); push();
};
UI.action = a => { if(a === 'watch-ack') UI.ack(); else if(a === 'watch') UI.toggle(); };
// Trois carillons montants, plus longs et plus forts que les autres sons de l'appli.
function ring(){
  const ac = FBv15.sfx.ctx(), vol = FBv15.sfx.gain(cfg().volume, 0.5); if(!ac) return;
  const t = ac.currentTime + 0.02;
  [0, 0.9, 1.8].forEach(k => [[659.25, 0], [830.6, 0.2], [987.8, 0.4]].forEach(([f, d]) => FBv15.sfx.bell(ac, ac.destination, f, t + k + d, vol, 1.1)));
}
UI.test = () => ring();
function check(){
  if(!on) return;
  const c = cfg(), before = st.alert, plan = db.ofp && db.ofp.plan;
  const low = !!(window.FBOpsUi && FBOpsUi.fuelLow && plan && FBOpsUi.fuelLow());
  if(!FBLong.tick(st, { list, lead: c.lead, kinds: { level: c.level, fir: c.fir }, t: lost ? null : tel, lost, low }, Date.now())) return;
  ring();
  if(st.alert !== before){
    const a = st.alert, when = a.ev ? `Dans ${span(a.ev.min)}.` : '';
    FBNotice.show({ kind: 'warn', key: 'watch', sound: false, title: alertText(a), text: when, ms: 0, actions: [{ label: 'Je suis là', primary: true, fn: UI.ack }] });
    if(window.winCtl && winCtl.attention) winCtl.attention(`${T(alertText(a))}${when ? ' · ' + T(when) : ''}`);
    push();
  }
}

/* ---------------- Rendu ---------------- */
function draw(){
  const up = !!tel && tel.phase === 'airborne', tod = list.find(e => e.kind === 'tod');
  $('longHaulPanel').classList.toggle('hidden', !on && !(up && tod && tod.min >= 30));
  $('watchBtn').textContent = on ? 'Arrêter la veille' : 'Lancer la veille';
  $('watchBtn').classList.toggle('primary', !on);
  const a = st.alert, rows = list.slice(0, 5), acc = tel && tel.sys && tel.sys.simRate > 1 ? tel.sys.simRate : null;
  const html = (a ? `<div class="ops-line warn"><b>À toi</b><span>${esc(alertText(a))}</span><button type="button" class="btn small solid" onclick="FBWatch.ack()">Je suis là</button></div>` : on ? '<div class="ops-line ok"><b>En veille</b><span>Le copilote et les sons sont coupés. Seule la veille peut sonner.</span></div>' : '')
    + (rows.length ? `<table class="phase-table"><thead><tr><th>À venir</th><th>Dans</th><th>Heure réelle</th><th>Heure du simulateur</th></tr></thead><tbody>${rows.map(e => `<tr><td>${esc(label(e))}</td><td data-no-i18n>${span(e.min)}</td><td data-no-i18n>${clock(e.min)}</td><td data-no-i18n>${e.sim ? e.sim + ' UTC' : '—'}</td></tr>`).join('')}</tbody></table>` : '')
    + (acc ? `<div class="hint">Temps accéléré × ${acc} : les durées en tiennent compte.</div>` : '');
  if(html !== drawn){ drawn = html; $('watchBody').innerHTML = html; }
  $('miniAck').classList.toggle('hidden', !a);
  if(a) $('miniAck').textContent = 'Je suis là';
}
// Tablette et Stream Deck : prochain événement, et alerte à laquelle on peut répondre de là-bas.
function push(){
  if(!window.deck || !deck.pushWatch) return;
  const n = list[0], a = st.alert;
  deck.pushWatch({ on, alert: a ? T(alertText(a)) : null, next: n ? { text: T(label(n)), at: new Date(Date.now() + n.min * 60000).toISOString(), min: Math.round(n.min), sim: n.sim } : null });
}

function init(){
  if(!window.tracker || !$('longHaulPanel')) return;
  const c = cfg(); $('watchLead').value = String(c.lead); $('watchLevel').checked = c.level; $('watchFir').checked = c.fir; $('watchVol').value = c.volume; $('watchVolVal').textContent = c.volume + ' %'; updateRangeFill($('watchVol'));
  const save = () => { db.longHaul = { lead: +$('watchLead').value, level: $('watchLevel').checked, fir: $('watchFir').checked, volume: +$('watchVol').value }; $('watchVolVal').textContent = $('watchVol').value + ' %'; updateRangeFill($('watchVol')); queueSaveDb(); };
  ['watchLead', 'watchLevel', 'watchFir'].forEach(id => $(id).addEventListener('change', save)); $('watchVol').addEventListener('input', save);
  let last = 0;
  tracker.onTelemetry(t => setTimeout(() => { // après le calcul de l'arrivée estimée, fait sur le même message
    tel = FBAircraftUi.telemetry(t); lost = false;
    if(on && t.phase !== 'airborne') return UI.toggle(false); // posé : plus rien à surveiller
    if(Date.now() - last < 1000) return; last = Date.now();
    measure(); check(); draw();
  }, 0));
  tracker.onStatus(d => { lost = !!d.suspended; if(!d.connected){ if(!d.suspended && on) UI.toggle(false); tel = d.suspended ? tel : null; if(!tel) list = []; draw(); } });
  tracker.onFlightEnd(() => { UI.toggle(false); tel = null; list = []; draw(); push(); });
  // Sans télémétrie (liaison perdue), c'est cette minuterie qui fait sonner.
  setInterval(() => { if(on && lost){ check(); draw(); } if(on || list.length) push(); }, 5000);
}
if(window.__fbAppReady) init(); else window.addEventListener('fb:ready', init, { once: true });
})();
