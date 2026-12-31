/* =========================================================
   FlightBrief 2.6 — veille long-courrier : prochains événements et réveil
   ---------------------------------------------------------
   Fonctions pures, testées dans test/long-haul.test.js. L'affichage est dans watch-ui.js.
   ========================================================= */
(function(root, factory){
  if(typeof module === 'object' && module.exports) module.exports = factory(require('./fb-shared.js'), require('./flight-ops.js'));
  else root.FBLong = factory(root.FBShared, root.FBOps);
})(typeof self !== 'undefined' ? self : this, function(FBShared, FBOps){
  'use strict';
  const nm = (a, b) => FBShared.haversineNm(a.lat, a.lon, b.lat, b.lon);

  // Ce qui arrive devant l'avion : changements de niveau et de secteur du plan, descente, arrivée.
  // nav : navlog du plan ; tod / rest : NM jusqu'à la descente et jusqu'à l'arrivée.
  function events(nav, t, tod, rest){
    const out = [], fx = Array.isArray(nav) ? nav : [];
    const at = fx.length > 1 && FBOps.locate(fx, t, 1);
    if(at && at.off <= 100){ // au-delà, on n'est plus sur ce plan
      const top = fx.findIndex(f => f.id === 'TOC'), end = fx.findIndex(f => f.id === 'TOD');
      let d = nm(t, fx[at.next]);
      for(let i = at.next; i < fx.length; i++){
        if(i > at.next) d += nm(fx[i - 1], fx[i]);
        const a = fx[i - 1], b = fx[i];
        if(top >= 0 && end > 0 && i > top && i < end && a.altFt && b.altFt && Math.abs(b.altFt - a.altFt) >= 1000 && Math.abs((t.altFt || 0) - b.altFt) > 500) out.push({ kind: 'level', key: `level|${b.id}|${b.altFt}`, id: b.id, altFt: b.altFt, nm: d });
        if(a.fir && b.fir && a.fir !== b.fir) out.push({ kind: 'fir', key: `fir|${b.fir}|${i}`, id: b.fir, nm: d });
      }
    }
    if(tod > 0) out.push({ kind: 'tod', key: 'tod', nm: tod });
    if(rest > 0) out.push({ kind: 'arr', key: 'arr', nm: rest });
    return out.sort((a, b) => a.nm - b.nm);
  }
  // Minutes réelles : l'accélération du temps rapproche les événements. rate absent ou nul (pause) = 1.
  const rateOf = r => (Number.isFinite(r) && r > 0 ? r : 1);
  const minutes = (dist, gsKt, rate) => (gsKt >= 50 ? dist / gsKt * 60 / rateOf(rate) : null);
  // Heure du simulateur (UTC) dans « simMin » minutes simulées.
  function simClock(zuluSec, simMin){
    if(!Number.isFinite(zuluSec) || !Number.isFinite(simMin)) return null;
    const m = Math.floor(((zuluSec / 60 + simMin) % 1440 + 1440) % 1440);
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  }

  /* ---------------- Réveil ---------------- */
  const REPEAT_MS = 20000, VS_FPM = 700, VS_MS = 60000, AP_MS = 10000;
  const start = () => ({ done: new Set(), alert: null, steady: false, vsFrom: 0, apFrom: 0, apOn: false, moveUntil: 0 });
  /* Rend vrai quand il faut sonner. L'alerte reste dans st.alert jusqu'à la réponse (ack).
     x : { list: événements avec « min », lead, kinds: { level, fir }, t: télémétrie ou null, lost, low } */
  function tick(st, x, now){
    const t = x.t, raise = (kind, key, ev) => { if(st.done.has(key)) return false; st.done.add(key); st.alert = { kind, key, ev, at: now, last: -Infinity }; return true; };
    if(!x.lost) st.done.delete('lost');
    if(!x.low) st.done.delete('low');
    let fresh = false;
    if(x.lost) fresh = raise('lost', 'lost');
    else if(t){
      const vs = Math.abs(t.vsFpm || 0), ap = t.sys && t.sys.apMaster;
      if(vs < 300) st.steady = true; // la veille peut être lancée pendant la montée
      st.vsFrom = vs > VS_FPM ? st.vsFrom || now : 0;
      if(!st.vsFrom && vs < 300) st.done.delete('vs');
      // Certains avions laissent cette variable à 0 : seul un passage de marche à arrêt compte.
      if(ap === 1){ st.apOn = true; st.apFrom = 0; st.done.delete('ap'); } else if(ap === 0 && st.apOn) st.apFrom = st.apFrom || now;
      const near = x.list.find(e => e.min != null && e.min <= x.lead && (e.kind === 'tod' || x.kinds[e.kind]) && !st.done.has(e.key));
      if(x.list.some(e => (e.kind === 'level' || e.kind === 'tod') && e.min != null && e.min <= 5)) st.moveUntil = now + 10 * 60000; // changement de niveau attendu
      if(st.apFrom && now - st.apFrom >= AP_MS) fresh = raise('ap', 'ap');
      if(!fresh && st.steady && st.vsFrom && now - st.vsFrom >= VS_MS && now > st.moveUntil) fresh = raise('vs', 'vs');
      if(!fresh && x.low) fresh = raise('low', 'low');
      if(!fresh && near && !st.alert) fresh = raise(near.kind, near.key, near);
    }
    if(st.alert && now - st.alert.last >= REPEAT_MS){ st.alert.last = now; return true; }
    return false;
  }
  const ack = st => { const a = st.alert; st.alert = null; return a; };

  return { events, minutes, rateOf, simClock, start, tick, ack };
});
