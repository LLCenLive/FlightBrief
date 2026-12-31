/* =========================================================
   FlightBrief 2.6 — périodes et bilan annuel
   ---------------------------------------------------------
   Une seule façon de choisir les vols d'une période et de les additionner, partagée par le Profil,
   les records, la comparaison entre années, Flight Wrapped et la fenêtre de nouvelle année.
   Fonctions pures : elles ne modifient jamais le logbook (tests : test/year-stats.test.js).
   Un vol appartient à l'année de sa date de départ (f.date), même s'il se pose après minuit.
   Un vol sans date valable ne compte que dans « Depuis toujours ».
   ========================================================= */
(function(root, factory){
  if(typeof module === 'object' && module.exports) module.exports = factory(require('./fb-shared.js'));
  else root.FBYear = factory(root.FBShared);
})(typeof self !== 'undefined' ? self : this, function(FBShared){
  'use strict';
  const dateOf = f => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String((f && f.date) || '')); return m && +m[1] > 1900 && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 ? m[0] : null; };
  const today = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  // Années présentes dans le logbook + l'année en cours, la plus récente d'abord.
  function years(flights, now){
    return [...new Set([now.getFullYear(), ...(flights || []).map(dateOf).filter(Boolean).map(d => +d.slice(0, 4))])].sort((a, b) => b - a);
  }
  const undated = flights => (flights || []).filter(f => !dateOf(f));

  // period : 'all' | 'this' | 'prev' | 'AAAA' | { from, to } (bornes comprises, chacune facultative).
  function range(period, now){
    if(period && typeof period === 'object') return { from: period.from || null, to: period.to || null };
    const y = period === 'this' ? now.getFullYear() : period === 'prev' ? now.getFullYear() - 1 : /^\d{4}$/.test(period) ? +period : null;
    return y ? { from: `${y}-01-01`, to: `${y}-12-31`, year: y } : null;
  }
  function flightsIn(flights, period, now){
    const r = range(period, now || new Date());
    if(!r) return (flights || []).slice();
    return (flights || []).filter(f => { const d = dateOf(f); return d && (!r.from || d >= r.from) && (!r.to || d <= r.to); });
  }

  const top = arr => { const m = {}; arr.filter(Boolean).forEach(x => { m[x] = (m[x] || 0) + 1; }); return Object.entries(m).sort((a, b) => b[1] - a[1])[0] || null; };
  const up = x => (x ? String(x).trim().toUpperCase() : '');
  function airports(flights){ return [...new Set(flights.flatMap(f => [up(f.dep), up(f.arr)]).filter(Boolean))]; }
  function summary(flights, lookup){
    const s = { flights: flights.length, min: 0, nm: 0, longest: null, best: null, landings: 0, avgFpm: null, airports: airports(flights),
      favAc: top(flights.map(f => String(f.aircraft || '').trim())), favAp: top(flights.flatMap(f => [up(f.dep), up(f.arr)])), month: top(flights.map(f => (dateOf(f) || '').slice(5, 7))) };
    let sum = 0;
    for(const f of flights){
      s.min += f.durationMin || 0;
      s.nm += FBShared.flightDistance(f, lookup).nm || 0;
      if(!s.longest || (f.durationMin || 0) > (s.longest.durationMin || 0)) s.longest = f;
      const r = FBShared.flightLandingRate(f);
      if(FBShared.plausibleRate(r)){ s.landings++; sum += Math.abs(r); if(!s.best || Math.abs(r) < Math.abs(s.best.r)) s.best = { f, r }; }
    }
    s.avgMin = s.flights ? s.min / s.flights : null;
    s.avgFpm = s.landings ? -sum / s.landings : null;
    return s;
  }

  /* Invitation de nouvelle année. state : { year, decision: 'init'|'done'|'later', remindOn }.
     Renvoie { invite, state } : state est à enregistrer s'il a changé. */
  function newYear(state, flights, now){
    const y = now.getFullYear(), day = today(now), past = (flights || []).map(dateOf).filter(d => d && +d.slice(0, 4) < y);
    if(!state || !state.year){
      // Première fois avec cette version : pas de bilan surprise en juillet.
      if(now.getMonth() === 0 && past.length) return { invite: true, state };
      return { invite: false, state: { year: y, decision: 'init' } };
    }
    if(y < state.year) return { invite: false, state };               // horloge reculée
    if(y === state.year) return { invite: state.decision === 'later' && day >= (state.remindOn || ''), state };
    return { invite: true, state };                                   // une seule invitation, même après plusieurs années
  }
  const decide = (decision, now) => ({ year: now.getFullYear(), decision, ...(decision === 'later' ? { remindOn: today(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)) } : {}) });
  // Année à résumer : la plus récente avec des vols avant l'année en cours, sinon la précédente.
  const recapYear = (flights, now) => years(flights, now).find(y => y < now.getFullYear()) || now.getFullYear() - 1;

  return { dateOf, years, undated, range, flightsIn, summary, airports, newYear, decide, recapYear };
});
