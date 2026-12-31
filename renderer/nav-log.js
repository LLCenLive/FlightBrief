/* =========================================================
   FlightBrief 2.7 — journal de navigation VFR (calculs purs, test/nav-log.test.js)
   Points : { name, lat, lon }. Vent : d'où il vient, en degrés vrais. Déclinaison : est positive.
   ========================================================= */
(function(root, factory){
  if(typeof module === 'object' && module.exports) module.exports = factory(require('./fb-shared.js'), require('./flight-ops.js'));
  else root.FBNav = factory(root.FBShared, root.FBOps);
})(typeof self !== 'undefined' ? self : this, function(FBShared, FBOps){
  'use strict';
  const R = Math.PI / 180, norm = d => ((d % 360) + 360) % 360;
  const nm = (a, b) => FBShared.haversineNm(a.lat, a.lon, b.lat, b.lon);
  function course(a, b){
    const dl = (b.lon - a.lon) * R, p = a.lat * R, q = b.lat * R;
    return norm(Math.atan2(Math.sin(dl) * Math.cos(q), Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(dl)) / R);
  }
  // Triangle des vents ; null si le vent empêche de tenir la route.
  function wind(tc, tas, from, kt){
    if(!(tas > 0)) return null;
    const a = ((from || 0) - tc) * R, s = (kt || 0) * Math.sin(a) / tas;
    if(Math.abs(s) >= 1) return null;
    const gs = tas * Math.cos(Math.asin(s)) - (kt || 0) * Math.cos(a);
    return gs > 5 ? { hdg: norm(tc + Math.asin(s) / R), gs } : null;
  }
  // cfg : { tas, windDir, windKt, varE, flow, reserveMin }. Une valeur manquante laisse ses colonnes vides.
  function log(pts, cfg){
    const c = cfg || {}, mag = c.varE == null ? 0 : c.varE, legs = [];
    let dist = 0, min = 0;
    for(let i = 1; i < pts.length; i++){
      const d = nm(pts[i - 1], pts[i]), tc = course(pts[i - 1], pts[i]), w = wind(tc, c.tas, c.windDir, c.windKt);
      dist += d; min = w && min != null ? min + d / w.gs * 60 : null;
      legs.push({ to: pts[i], nm: d, track: norm(tc - mag), hdg: w ? norm(w.hdg - mag) : null, gs: w ? w.gs : null, min: w ? d / w.gs * 60 : null, cumMin: min });
    }
    const trip = min != null && c.flow > 0 ? min / 60 * c.flow : null;
    return { legs, nm: dist, min, trip, need: trip == null ? null : trip + (c.reserveMin || 0) / 60 * c.flow, magnetic: c.varE != null };
  }
  // Où insérer un point entre départ et arrivée : là où il rallonge le moins la route.
  function insertAt(all, p){
    let best = 1, cost = Infinity;
    for(let i = 1; i < all.length; i++){ const d = nm(all[i - 1], p) + nm(p, all[i]) - nm(all[i - 1], all[i]); if(d <= cost + 1e-6){ cost = d; best = i; } }
    return best;
  }
  /* Prochain point pendant le vol. On avance dans l'ordre (une boucle revient au départ) et on ne
     cherche ailleurs que loin de la branche : reprise en vol ou raccourci. */
  function follow(next, pts, pos){
    const last = pts.length - 1, leg = i => FBOps.locate([pts[i - 1], pts[i]], pos);
    let n = Math.max(1, Math.min(last, next || 1)), at = leg(n);
    while(n < last){
      const after = leg(n + 1);
      if(!(nm(pos, pts[n]) < 1 || at.r >= 1 || after.off < at.off - 0.5)) break;
      n++; at = after;
    }
    if(at.off > 10){ const g = FBOps.locate(pts, pos, 1); if(g && g.off < at.off - 1) n = g.next; }
    let rest = nm(pos, pts[n]); const toNext = rest;
    for(let i = n; i < last; i++) rest += nm(pts[i], pts[i + 1]);
    return { next: n, nm: toNext, track: course(pos, pts[n]), remainingNm: rest };
  }
  // Prochaine tombée de la nuit (soleil 6° sous l'horizon) dans les 24 h ; null si nuit en cours ou jour permanent.
  function nightfall(p, now){
    if(FBShared.isNightAt(p.lat, p.lon, now)) return null;
    for(let t = now; t < now + 864e5; t += 6e4) if(FBShared.isNightAt(p.lat, p.lon, t)) return t;
    return null;
  }
  return { course, wind, log, insertAt, follow, nightfall };
});
