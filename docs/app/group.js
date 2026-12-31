/* =========================================================
   FlightBrief 2.7 — vol de groupe : points de rendez-vous et avancée de chacun
   ---------------------------------------------------------
   Points : { name, icao, lat, lon, at }. icao : on s'y pose ; sans icao : rendez-vous en vol.
   at : heure prévue (ms) ou null. Fonctions pures, testées dans test/group.test.js.
   ========================================================= */
(function(root, factory){
  if(typeof module === 'object' && module.exports) module.exports = factory(require('./fb-shared.js'));
  else root.FBGroup = factory(root.FBShared);
})(typeof self !== 'undefined' ? self : this, function(FBShared){
  'use strict';
  const NEAR = 3, GONE = 8; // NM : au point ; reparti
  const nm = (a, b) => FBShared.haversineNm(a.lat, a.lon, b.lat, b.lon);

  // « 48.8566, 2.3522 » → { lat, lon } ; null si ce ne sont pas des coordonnées possibles.
  function coords(s){
    const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(String(s || ''));
    return m && Math.abs(m[1]) <= 90 && Math.abs(m[2]) <= 180 ? { lat: +m[1], lon: +m[2] } : null;
  }
  // Heures « HH:MM » du PC, dans l'ordre : une heure plus petite que la précédente est le lendemain.
  function times(start, list){
    let last = start;
    return list.map(t => {
      const m = /^(\d\d):(\d\d)$/.exec(t || ''); if(!m || start == null) return null;
      const d = new Date(last); d.setHours(+m[1], +m[2], 0, 0);
      if(d.getTime() < last) d.setDate(d.getDate() + 1);
      return (last = d.getTime());
    });
  }
  /* Prochain point du groupe, d'après sa propre position. On ne passe au suivant qu'une fois reparti :
     tant qu'on attend les autres sur place, le rendez-vous reste affiché. live : { i, here }. */
  function advance(live, stops, me){
    const i = Math.max(0, Math.min(stops.length - 1, live.i || 0)), p = stops[i], d = nm(me, p);
    const here = live.here || (d <= NEAR && (!p.icao || !!me.onGround));
    return here && d > GONE && i < stops.length - 1 ? { i: i + 1, here: false } : { i, here };
  }
  // Où en est un pilote. state : 'here', 'moving' (eta connue) ou 'slow' (trop lent pour estimer).
  function pilot(p, stop, now){
    const d = nm(p, stop), out = { nm: d, state: 'slow', eta: null, late: null };
    if(d <= NEAR) out.state = 'here';
    else if(p.gsKt >= 50){ out.state = 'moving'; out.eta = now + d / p.gsKt * 36e5; if(stop.at) out.late = Math.round((out.eta - stop.at) / 6e4); }
    return out;
  }
  // Étape à préparer : du dernier terrain atteint au prochain, avec les rendez-vous en vol entre les deux.
  function leg(stops, i){
    const to = stops.findIndex((s, k) => k >= Math.max(1, i) && s.icao); if(to < 0) return null;
    let from = to - 1; while(from >= 0 && !stops[from].icao) from--;
    return { dep: from >= 0 ? stops[from].icao : '', arr: stops[to].icao, via: stops.slice(from + 1, to) };
  }
  const total = stops => stops.slice(1).reduce((n, s, k) => n + nm(stops[k], s), 0);
  return { coords, times, advance, pilot, leg, total };
});
