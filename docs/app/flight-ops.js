/* =========================================================
   FlightBrief 2.6 — plan de vol, prévu / réalisé, arrivée, entraînement
   ---------------------------------------------------------
   Fonctions pures, testées dans test/flight-ops.test.js. Tout est en livres et en NM.
   Règle : une mesure absente ou douteuse donne « rien », jamais une estimation déguisée.
   ========================================================= */
(function(root, factory){
  if(typeof module === 'object' && module.exports) module.exports = factory(require('./fb-shared.js'));
  else root.FBOps = factory(root.FBShared);
})(typeof self !== 'undefined' ? self : this, function(FBShared){
  'use strict';
  const LBS_PER_KG = FBShared.LBS_PER_KG;
  const num = v => { const n = parseFloat(v); return v == null || typeof v === 'object' || !isFinite(n) ? null : n; };
  const str = v => (v == null || typeof v === 'object' ? '' : String(v).trim());
  const up = v => str(v).toUpperCase();
  const nm = (a, b) => FBShared.haversineNm(a.lat, a.lon, b.lat, b.lon);

  /* ---------------- Ce qu'on garde du plan SimBrief ---------------- */
  function planFrom(d){
    const kg = /kg/i.test(str((d.params || {}).units)), w = v => { const n = num(v); return n == null ? null : Math.round(kg ? n * LBS_PER_KG : n); };
    const f = d.fuel || {}, o = d.origin || {}, a = d.destination || {}, alt = (Array.isArray(d.alternate) ? d.alternate[0] : d.alternate) || {}, ac = d.aircraft || {};
    return {
      units: kg ? 'kg' : 'lbs',
      fuel: { ramp: w(f.plan_ramp), takeoff: w(f.plan_takeoff), landing: w(f.plan_landing), reserve: w(f.reserve), alternate: w(f.alternate_burn) },
      origin: num(o.pos_lat) != null && num(o.pos_long) != null ? { lat: num(o.pos_lat), lon: num(o.pos_long) } : null,
      depRwy: str(o.plan_rwy), arrRwy: str(a.plan_rwy), acIcao: up(ac.icaocode || ac.icao_code),
      alternate: up(alt.icao_code) ? { icao: up(alt.icao_code), name: str(alt.name) } : null,
      destMetar: str((d.weather || {}).dest_metar) || str(a.metar)
    };
  }
  // Prévision au passage d'un point du plan, ajoutée au navlog.
  function fixPlan(f, units){
    const fuel = num(f.fuel_plan_onboard), t = num(f.time_total), out = {};
    if(fuel != null) out.fuelLbs = Math.round(units === 'kg' ? fuel * LBS_PER_KG : fuel);
    if(t != null) out.timeSec = t;
    const alt = num(f.altitude_feet), fir = up(f.fir); // niveaux et secteurs, pour la veille long-courrier
    if(alt > 0) out.altFt = alt;
    if(/^[A-Z]{4}$/.test(fir)) out.fir = fir;
    return out;
  }

  /* ---------------- Contrôle de cohérence ---------------- */
  // Famille d'avion de ligne lisible dans un nom (« A320-251N », « PMDG 737-800 »). Rien pour les autres : on ne devine pas.
  const family = s => { const m = /(?:^|[^0-9])(3[0-8]0|31[89]|321|7[0-8]7)(?![0-9])/.exec(str(s)); return m ? (/^3(18|19|20|21)$/.test(m[1]) ? '320' : m[1]) : null; };
  // o : plan stocké ; b : { dep, arr, callsign, units } du briefing ; t : télémétrie ; dep : terrain de départ { lat, lon }
  function check(o, b, t, dep, now){
    const out = [], add = (level, key, text) => out.push({ level, key, text });
    if(!o) return out;
    if((b.dep && o.dep && b.dep !== o.dep) || (b.arr && o.arr && b.arr !== o.arr)) add('warn', 'route', `Le plan SimBrief est un ${o.dep} → ${o.arr}, ton briefing un ${b.dep || '----'} → ${b.arr || '----'}`);
    if(b.callsign && o.callsign && up(b.callsign) !== up(o.callsign)) add('info', 'callsign', `Indicatif ${up(o.callsign)} dans le plan, ${up(b.callsign)} dans le briefing`);
    const ageH = o.generatedAt ? (now - Date.parse(o.generatedAt)) / 3600000 : null;
    if(ageH > 24) add('warn', 'age', `Plan généré il y a ${Math.floor(ageH / 24)} jour(s) : météo et vents ont changé`);
    if(!t || !(t.phase === 'idle' || t.phase === 'ground')) return out;
    const fp = family(o.aircraft), ft = family(t.title);
    if(fp && ft && fp !== ft) add('warn', 'aircraft', `Avion chargé : ${str(t.title)}. Avion du plan : ${o.aircraft}`);
    if(dep && Number.isFinite(t.lat) && Number.isFinite(t.lon) && (t.lat || t.lon)){
      const d = nm(dep, t);
      if(d > 5) add('warn', 'position', `Ton avion est à ${Math.round(d)} NM de ${b.dep || o.dep}`);
    }
    const p = o.plan && o.plan.fuel, need = p && p.takeoff;
    if(need > 0 && t.fuelLbs > 0){
      const w = v => weight(v, b.units || o.plan.units); // unité du profil de l'avion, sinon celle du plan
      if(t.fuelLbs < need * 0.98) add('warn', 'fuel', `Carburant à bord : ${w(t.fuelLbs)}. Le plan prévoit ${w(p.ramp || need)}`);
      else if(p.ramp && t.fuelLbs > p.ramp * 1.15) add('info', 'fuel', `Carburant à bord : ${w(t.fuelLbs)}, plus que les ${w(p.ramp)} du plan`);
    }
    return out;
  }
  // « 6 240 kg » : arrondi à 10, dans l'unité du plan.
  const weight = (lbs, units, sign) => { const v = Math.round((units === 'kg' ? lbs / LBS_PER_KG : lbs) / 10) * 10, s = String(Math.abs(v)).replace(/\B(?=(\d{3})+$)/g, '\u202f'); return `${v < 0 ? '−' : sign ? '+' : ''}${s} ${units === 'kg' ? 'kg' : 'lbs'}`; };

  /* ---------------- Prévu / réalisé ---------------- */
  // Points du plan avec leurs prévisions, départ compris ; null si le plan ne les donne pas.
  function route(o){
    const p = o && o.plan; if(!p) return null;
    const fx = (o.navlog || []).filter(f => f.fuelLbs != null && f.timeSec != null);
    if(fx.length < 2) return null;
    return p.origin && p.fuel.takeoff != null ? [{ id: o.dep, ...p.origin, fuelLbs: p.fuel.takeoff, timeSec: 0 }, ...fx] : fx;
  }
  // Où en est-on le long de la route ? next = prochain point ; off = écart à la branche (NM).
  function locate(fx, pos, from){
    let best = null;
    for(let i = Math.max(1, from || 1); i < fx.length; i++){
      const a = fx[i - 1], b = fx[i], k = Math.cos(pos.lat * Math.PI / 180), wrap = d => ((d + 540) % 360) - 180;
      const ax = wrap(a.lon - pos.lon) * 60 * k, ay = (a.lat - pos.lat) * 60, bx = wrap(b.lon - pos.lon) * 60 * k, by = (b.lat - pos.lat) * 60;
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, r = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 1;
      const off = Math.hypot(ax + dx * r, ay + dy * r);
      if(!best || off < best.off - 0.01) best = { next: i, r, off };
    }
    return best;
  }
  /* Suivi du vol. L'état accumule le temps de vol simulé (distance / vitesse sol : une pause ne compte
     pas, l'accélération du temps si) et la consommation par NM, valable quelle que soit l'accélération. */
  const start = () => ({ last: null, sec: null, idx: 1, burn: [], dist: 0, passed: [], refuel: false, wasGround: false });
  function track(st, t, now, fx){
    if(!Number.isFinite(t.lat) || !Number.isFinite(t.lon)) return st;
    if(t.phase !== 'airborne'){ if(t.phase !== 'landed'){ st.wasGround = true; st.last = null; } return st; }
    if(st.sec == null && st.wasGround) st.sec = 0;
    const l = st.last; st.wasGround = false;
    if(l){
      const d = nm(l, t), dt = (now - l.now) / 1000, gs = ((t.gsKt || 0) + (l.gsKt || 0)) / 2, sec = gs > 30 ? d / gs * 3600 : 0;
      if(dt < 5) return st;
      const jump = sec > dt * 20 + 30;
      const df = t.fuelLbs != null && l.fuelLbs != null ? l.fuelLbs - t.fuelLbs : null;
      if(jump){ st.sec = null; st.burn = []; st.idx = 1; } // avion déplacé : durée et consommation ne veulent plus rien dire
      else {
        if(st.sec != null) st.sec += sec;
        st.dist += d;
      }
      if(df != null && df < -Math.max(20, l.fuelLbs * 0.005)){ st.refuel = true; st.burn = []; }
      else if(df != null && df > l.fuelLbs * 0.05 + 50) st.burn = [];
    }
    st.last = { lat: t.lat, lon: t.lon, gsKt: t.gsKt, fuelLbs: t.fuelLbs, now };
    // Consommation : seulement en croisière, sur les 60 derniers NM.
    if(Math.abs(t.vsFpm || 0) > 500) st.burn = [];
    else if(t.fuelLbs > 0){ st.burn.push([st.dist, t.fuelLbs]); while(st.burn.length > 2 && st.dist - st.burn[0][0] > 60) st.burn.shift(); }
    if(fx){
      const at = locate(fx, t, st.idx);
      if(at && at.off <= 30){
        while(st.idx < at.next){ const f = fx[st.idx]; st.passed.push({ id: f.id, planLbs: f.fuelLbs, planSec: f.timeSec, lbs: t.fuelLbs > 0 ? Math.round(t.fuelLbs) : null, sec: st.sec == null ? null : Math.round(st.sec) }); st.idx++; }
      }
    }
    return st;
  }
  // Consommation observée (lbs par NM), à partir de 20 NM de croisière.
  function perNm(st){ const b = st.burn, d = b.length > 1 ? b[b.length - 1][0] - b[0][0] : 0, f = d >= 20 ? b[0][1] - b[b.length - 1][1] : 0; return f > 0 ? f / d : null; }
  function progress(st, t, fx, remainingNm, plan){
    const r = { dFuelLbs: null, dSec: null, landingLbs: null, method: null, offRoute: false, refuel: st.refuel, low: false };
    if(t.phase !== 'airborne' || !(t.fuelLbs > 0)) return r;
    const at = fx && locate(fx, t, st.idx);
    if(at && at.off <= 30){
      const a = fx[at.next - 1], b = fx[at.next], mix = k => a[k] + (b[k] - a[k]) * at.r, here = mix('fuelLbs');
      r.dFuelLbs = Math.round(t.fuelLbs - here);
      if(st.sec != null) r.dSec = Math.round(st.sec - mix('timeSec'));
      r.landingLbs = Math.round(t.fuelLbs - (here - fx[fx.length - 1].fuelLbs)); r.method = 'plan';
    } else {
      r.offRoute = !!fx;
      const k = perNm(st);
      if(k != null && remainingNm != null){ r.landingLbs = Math.round(t.fuelLbs - k * remainingNm); r.method = 'observed'; }
    }
    if(r.landingLbs != null && plan && plan.fuel && plan.fuel.reserve > 0) r.low = r.landingLbs < plan.fuel.reserve;
    else if(r.landingLbs != null) r.low = r.landingLbs <= 0;
    return r;
  }

  /* ---------------- Piste face au vent ---------------- */
  function runwaysForWind(rwys, wdir, wspd){
    const w = num(wdir), v = num(wspd);
    if(w == null || v == null || v < 3 || !Array.isArray(rwys)) return [];
    const out = [];
    rwys.forEach(r => [[r.le, r.leHdg], [r.he, r.heHdg]].forEach(([id, h]) => {
      if(!id || h == null || /^H/i.test(id)) return;
      const a = (w - h) * Math.PI / 180;
      out.push({ id, head: Math.round(v * Math.cos(a)), cross: Math.round(Math.abs(v * Math.sin(a))), lengthFt: r.lengthFt || null });
    }));
    return out.sort((a, b) => b.head - a.head || (b.lengthFt || 0) - (a.lengthFt || 0));
  }

  /* ---------------- Entraînement ---------------- */
  const GOAL = 3;
  // Tous les touchers d'un vol, touch-and-go compris.
  function landings(f){
    const td = f.trackData || {}, t = td.touchdown, z = (t && t.zone) || {};
    if(Array.isArray(td.landings) && td.landings.length > 1) return td.landings.filter(l => !l.uncertain).map(l => ({ flightId: f.id, ts: l.ts, icao: up(l.icao || f.arr), rwy: l.runway || null, fpm: l.fpm, dist: l.distanceFromThresholdFt, off: l.lateralOffsetFt }));
    if(!t) return [];
    return [{ flightId: f.id, ts: t.ts || Date.parse(f.date) || 0, icao: up(f.arr), rwy: z.thresholdIdent || null, fpm: FBShared.flightLandingRate(f), dist: z.uncertain ? null : z.distanceFromThresholdFt, off: z.uncertain ? null : z.lateralOffsetFt }];
  }
  function attempts(session, flights){
    return (flights || []).filter(f => !session.aircraft || up(f.aircraft) === up(session.aircraft)).flatMap(landings)
      .filter(l => l.ts >= session.createdAt && l.icao === session.icao && (!session.rwy || l.rwy === session.rwy)).sort((a, b) => a.ts - b.ts).slice(0, GOAL);
  }
  // Régularité : écart entre le meilleur et le pire essai, une fois les trois faits.
  function regularity(list){
    if(list.length < GOAL) return null;
    const spread = k => { const v = list.map(x => x[k]); return v.some(x => x == null || !isFinite(x)) ? null : Math.round(Math.max(...v) - Math.min(...v)); };
    const r = { dist: spread('dist'), off: spread('off'), fpm: spread('fpm') };
    if(r.fpm == null || r.dist == null || r.off == null) return { ...r, steady: null };
    const worst = [['dist', r.dist / 600], ['off', r.off / 30], ['fpm', r.fpm / 150]].sort((a, b) => b[1] - a[1])[0];
    return { ...r, steady: worst[1] <= 1, work: worst[1] > 1 ? worst[0] : null };
  }

  return { LBS_PER_KG, planFrom, fixPlan, check, family, weight, route, locate, start, track, perNm, progress, runwaysForWind, landings, attempts, regularity, GOAL };
});
