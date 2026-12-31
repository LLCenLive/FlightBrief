/* =========================================================
   FlightBrief 2.7 — débrief de l'approche et comparaison
   ---------------------------------------------------------
   À partir de la trace déjà enregistrée : un point fort, un écart daté, une action pour le vol
   suivant. Aucun avis si la trace ou la piste ne permet pas de mesurer. Repères généraux
   (plan de 3°, 1 000 ft/min) : pour la simulation uniquement. Fonctions pures.
   ========================================================= */
(function(root, factory){
  if(typeof module === 'object' && module.exports) module.exports = factory(require('./fb-shared.js'));
  else root.FBDebrief = factory(root.FBShared);
})(typeof self !== 'undefined' ? self : this, function(FBShared){
  'use strict';
  const FT_NM = 6076.12, SLOPE = 318; // 3° = 318 ft par NM
  const median = a => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };

  // Points de la finale, repérés par rapport à la piste : nm avant le seuil, écart à l'axe (ft, + = droite), hauteur au-dessus du toucher.
  function approach(f){
    const td = (f && f.trackData) || {}, t = td.touchdown, z = t && t.zone;
    if(!z || z.uncertain || z.thresholdLat == null || z.oppositeLat == null || t.altFt == null || !t.ts || !Array.isArray(td.path)) return [];
    const k = Math.cos(z.thresholdLat * Math.PI / 180), xy = (la, lo) => [(lo - z.thresholdLon) * 60 * k, (la - z.thresholdLat) * 60];
    const [ox, oy] = xy(z.oppositeLat, z.oppositeLon), len = Math.hypot(ox, oy);
    if(!len) return [];
    const out = [];
    // On remonte depuis le toucher : une première présentation plus tôt dans le vol n'entre pas dans la finale.
    for(let i = td.path.length - 1; i >= 0; i--){
      const p = td.path[i];
      if(p.ts > t.ts || p.onGround || p.phase !== 'air') continue;
      const [x, y] = xy(p.lat, p.lon), nm = -(x * ox + y * oy) / len, off = (x * oy - y * ox) / len * FT_NM;
      if(p.jump || nm > 6 || (nm > 0.5 && Math.abs(off) > nm * FT_NM * 0.5) || (out.length && nm < out[0].nm - 0.3)) break;
      out.unshift({ nm, off, h: p.altFt - t.altFt, vs: p.vsFpm, ias: p.iasKt, ts: p.ts });
    }
    return out;
  }
  // Valeurs au passage d'une hauteur (interpolées entre deux points).
  function at(pts, h){
    for(let i = pts.length - 1; i > 0; i--){
      const a = pts[i - 1], b = pts[i];
      if(a.h >= h && b.h < h){ const r = (a.h - h) / (a.h - b.h), v = {}; for(const k of Object.keys(a)) v[k] = a[k] + (b[k] - a[k]) * r; return v; }
    }
    return null;
  }

  function debrief(f){
    const t = f && f.trackData && f.trackData.touchdown; if(!t) return null;
    const pts = approach(f), z = t.zone, sc = FBShared.flightLandingScore(f), gaps = [], goods = [];
    const part = k => { const p = sc && sc.parts.find(x => x.key === k); return p ? p.pts / p.max : null; };
    const g10 = at(pts, 1000), g5 = at(pts, 500), low = pts.filter(p => p.h <= 1000 && p.h > 50);
    // Vario : tenu au moins deux points de suite, pour ne pas retenir une rafale.
    let worst = null;
    low.forEach((p, i) => { const n = low[i + 1]; if(n && p.vs < -1100 && n.vs < -1100){ const v = Math.max(p.vs, n.vs); if(!worst || v < worst.vs) worst = { vs: v, h: p.h, ts: p.ts }; } });
    if(worst) gaps.push({ w: (-worst.vs - 1000) / 400, key: 'vs', ts: worst.ts, text: `${Math.round(-worst.vs / 50) * 50} ft/min de descente vers ${Math.round(worst.h / 50) * 50} ft`, action: 'Commence à ralentir et à sortir les volets plus tôt, pour arriver à 1 000 ft avec un vario stable.' });
    else if(low.length >= 5) goods.push({ w: .6, text: 'Vario tenu sous 1 100 ft/min dans les derniers 1 000 ft' });
    if(g5){
      const dev = g5.h - (g5.nm * SLOPE + 50), off = Math.abs(g5.off);
      const vfr = f.rules === 'VFR'; // tour de piste : encore en virage vers 500 ft, sans plan imposé, c'est normal
      if(Math.abs(dev) > 150){ if(!vfr) gaps.push({ w: Math.abs(dev) / 200, key: 'slope', ts: g5.ts, text: `${Math.round(Math.abs(dev) / 10) * 10} ft ${dev > 0 ? 'au-dessus' : 'au-dessous'} du plan de 3° en passant 500 ft`, action: dev > 0 ? 'Commence ta descente finale un peu plus tôt : 3 NM avant le seuil, vise environ 1 000 ft.' : 'Garde ton palier un peu plus longtemps : 3 NM avant le seuil, vise environ 1 000 ft.' }); }
      else goods.push({ w: 1 - Math.abs(dev) / 300, text: 'Sur le plan de 3° en passant 500 ft' });
      if(off > 200){ if(!vfr) gaps.push({ w: off / 250, key: 'axis', ts: g5.ts, text: `${FBShared.fmtLen(Math.round(off / 10) * 10)} ${g5.off > 0 ? 'à droite' : 'à gauche'} de l'axe en passant 500 ft`, action: "Aligne-toi plus loin de la piste, et corrige par petits virages de moins de 5°." }); }
      else goods.push({ w: 1 - off / 300, text: "Dans l'axe en passant 500 ft" });
      if(g10 && g10.ias - g5.ias > 20) gaps.push({ w: (g10.ias - g5.ias) / 30, key: 'speed', ts: g5.ts, text: `${Math.round(g10.ias - g5.ias)} kt perdus entre 1 000 et 500 ft`, action: "Stabilise ta vitesse d'approche avant 1 000 ft." });
    }
    const zp = part('zone'), cp = part('center'), rp = part('rate');
    if(zp != null && zp < .7){ const far = z.percentAlongRunway > 15 || z.distanceFromThresholdFt > 1500; gaps.push({ w: 1.6 - zp, key: 'zone', ts: t.ts, text: `Toucher à ${FBShared.fmtLen(z.distanceFromThresholdFt)} du seuil`, action: far ? "Réduis la puissance au passage du seuil et n'allonge pas l'arrondi." : 'Vise un point un peu plus loin sur la piste.' }); }
    else if(zp === 1) goods.push({ w: .9, text: 'Toucher dans la zone visée' });
    if(cp != null && cp < .6) gaps.push({ w: 1.4 - cp, key: 'center', ts: t.ts, text: `Toucher à ${FBShared.fmtLen(z.lateralOffsetFt)} de l'axe`, action: "Garde les yeux au bout de la piste pendant l'arrondi pour tenir l'axe." });
    if(rp != null && rp < .6) gaps.push({ w: 1.5 - rp, key: 'rate', ts: t.ts, text: `Toucher à ${Math.abs(Math.round(FBShared.flightLandingRate(f)))} ft/min`, action: "Commence l'arrondi un peu plus tôt et garde un vario constant jusque-là." });
    else if(rp != null && rp >= .9) goods.push({ w: .95, text: 'Toucher doux' });
    const top = a => a.sort((x, y) => y.w - x.w)[0] || null;
    const good = top(goods), gap = top(gaps);
    if(!good && !gap) return null;
    return { good: good && good.text, gap: gap && { key: gap.key, text: gap.text, ts: gap.ts, beforeSec: Math.max(0, Math.round((t.ts - gap.ts) / 1000)) }, action: gap ? gap.action : null, points: pts.length };
  }

  // Autres approches comparables : même terrain, même piste, même appareil, faites avant celle-ci.
  function similar(flights, f){
    const key = x => { const t = x.trackData && x.trackData.touchdown, z = t && t.zone; return z && !z.uncertain && x.arr ? [FBShared.up(x.arr), z.thresholdIdent, x.aircraftId || FBShared.up(x.aircraft)].join('|') : null; };
    const k = key(f), ts = x => x.trackData.touchdown.ts || 0;
    return k ? (flights || []).filter(x => x !== f && x.id !== f.id && key(x) === k && ts(x) < ts(f)).sort((a, b) => ts(b) - ts(a)) : [];
  }
  // Médianes, seulement à partir de trois approches : sur deux vols on ne conclut rien.
  function trend(list){
    if(list.length < 3) return null;
    const z = list.map(f => f.trackData.touchdown.zone);
    return { n: list.length, distFt: Math.round(median(z.map(x => x.distanceFromThresholdFt))), offFt: Math.round(median(z.map(x => x.lateralOffsetFt || 0))), fpm: Math.round(median(list.map(f => Math.abs(FBShared.flightLandingRate(f) || 0)))) };
  }
  return { approach, at, debrief, similar, trend };
});
