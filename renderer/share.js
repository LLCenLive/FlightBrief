/* =========================================================
   FlightBrief 2.6 — partage : vol complet, défi, PIREP à copier, chapitres vidéo
   ---------------------------------------------------------
   Un fichier partagé (.fbflight, .fbchallenge) est du JSON lisible. À la lecture, il peut venir de
   n'importe qui : seuls les champs connus passent, avec leur type, et aucun texte ne peut devenir du HTML.
   Fonctions pures, testées dans test/share.test.js.
   ========================================================= */
(function(root, factory){
  if(typeof module === 'object' && module.exports) module.exports = factory(require('./fb-shared'), require('./flight-ops'));
  else root.FBShare = factory(root.FBShared, root.FBOps);
})(typeof self !== 'undefined' ? self : this, function(FBShared, FBOps){
  'use strict';
  const FLIGHT = 'flightbrief-flight', CHALLENGE = 'flightbrief-challenge', GROUP = 'flightbrief-group', VERSION = 1;
  const MAX_BYTES = 80e6, MAX_POINTS = 60000, MAX_PHOTOS = 30, MAX_STOPS = 12;

  /* ---------------- Nettoyage ---------------- */
  const text = (v, n) => typeof v !== 'string' ? '' : v.replace(/[<>"`]/g, '').replace(/'/g, '’').replace(/&/g, '+').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, n);
  const code = (v, n = 8) => typeof v !== 'string' ? '' : v.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, n);
  const rwy = v => { const s = code(v, 3); return /^\d{1,2}[LRC]?$/.test(s) ? s : ''; };
  const num = (v, lo, hi) => typeof v === 'number' && isFinite(v) && v >= lo && v <= hi ? v : null;
  const date = v => /^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v)) ? v : null;
  const onEarth = p => !!p && num(p.lat, -90, 90) != null && num(p.lon, -180, 180) != null;

  // Données de suivi : ces clés seules peuvent porter du texte, toutes les autres sont des nombres ou des oui/non.
  const TEXT_KEYS = new Set(['phase', 'subPhase', 'measure', 'runway', 'thresholdIdent', 'side', 'letter', 'icao', 'name', 'simAircraft', 'simulator', 'divertedFrom', 'stand']);
  const TRACK_KEYS = ['landingScore', 'night', 'path', 'phases', 'touchdown', 'takeoff', 'landings', 'goArounds', 'distanceNm', 'maxAltFt', 'maxIasKt', 'landingRateFpm', 'landingRate',
    'fuelUsedLbs', 'bounceCount', 'turnStats', 'depGuess', 'arrGuess', 'simAircraft', 'simulator', 'atc', 'parked', 'clock', 'divertedFrom'];
  const OBJECTS = ['landingScore', 'touchdown', 'takeoff', 'turnStats', 'depGuess', 'arrGuess', 'atc', 'parked'], LISTS = ['path', 'phases', 'landings', 'goArounds'];
  function safe(v, key, depth){
    if(v === null || typeof v === 'boolean') return v;
    if(typeof v === 'number') return isFinite(v) ? v : undefined;
    if(typeof v === 'string') return TEXT_KEYS.has(key) ? text(v, 120) : undefined;
    if(typeof v !== 'object' || depth > 4) return undefined;
    if(Array.isArray(v)) return v.slice(0, MAX_POINTS).map(x => safe(x, key, depth + 1)).filter(x => x !== undefined);
    const out = {};
    for(const k of Object.keys(v).slice(0, 60)){
      if(!/^[A-Za-z]\w{0,40}$/.test(k) || k === 'constructor' || k === 'prototype') continue;
      const x = safe(v[k], k, depth + 1); if(x !== undefined) out[k] = x;
    }
    return out;
  }
  function track(raw){
    if(!raw || typeof raw !== 'object' || !Array.isArray(raw.path)) return null;
    const td = {}, isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
    for(const k of TRACK_KEYS){
      if(!(k in raw)) continue;
      const v = safe(raw[k], k, 0);
      if(v === undefined || (OBJECTS.includes(k) && v !== null && !isObj(v)) || (LISTS.includes(k) && v !== null && !Array.isArray(v))) continue;
      td[k] = LISTS.includes(k) && v ? v.filter(isObj) : v;
    }
    td.path = td.path.filter(onEarth);
    if(td.touchdown && !onEarth(td.touchdown)) td.touchdown = null;
    if(td.takeoff && !onEarth(td.takeoff)) td.takeoff = null;
    if(!td.phases) td.phases = [];
    return td;
  }

  /* ---------------- Vol complet ---------------- */
  // Ne sort que ce qui décrit le vol. Jamais : passagers du chat, carte postale, carrière, avion du hangar, identifiants internes.
  function flightFields(f){
    const o = { date: date(f.date), callsign: text(f.callsign, 20), dep: code(f.dep), arr: code(f.arr), aircraft: text(f.aircraft, 80), rules: f.rules === 'IFR' || f.rules === 'VFR' ? f.rules : '',
      durationMin: Math.round(num(f.durationMin, 0, 6000) || 0), network: text(f.network, 30), remarks: text(f.remarks, 4000) };
    const d = num(f.distanceNm, 0, 25000), l = num(f.landingRateFpm, -5000, 5000), td = track(f.trackData);
    if(d != null) o.distanceNm = d;
    if(l != null) o.landingRateFpm = l;
    if(td) o.trackData = td;
    return o;
  }
  // opts : { callsign, remarks } = accord du pilote pour les joindre ; photos : [{ ts, dataUrl }].
  function flightFile(f, opts, photos){
    const flight = flightFields(f);
    if(!(opts && opts.callsign)) flight.callsign = '';
    if(!(opts && opts.remarks)) flight.remarks = '';
    return JSON.stringify({ format: FLIGHT, version: VERSION, flight, photos: photos || [] });
  }
  const PHOTO = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
  function read(source){
    let o = null;
    if(String(source || '').length > MAX_BYTES) throw new Error('Ce fichier est trop volumineux.');
    try{ o = JSON.parse(String(source || '').replace(/^\ufeff/, '')); }catch(e){ /* traité dessous */ }
    if(!o || ![FLIGHT, CHALLENGE, GROUP].includes(o.format)) throw new Error("Ce fichier n'est pas un vol ou un défi FlightBrief.");
    if(!(o.version >= 1 && o.version <= VERSION)) throw new Error('Ce fichier vient d\'une version plus récente de FlightBrief. Mets l\'appli à jour pour l\'ouvrir.');
    if(o.format === GROUP){
      const g = group(o.group || {});
      if(g.stops.length < 2 || !g.gid) throw new Error('Ce vol de groupe n\'indique pas au moins deux points.');
      return { kind: 'group', group: g };
    }
    if(o.format === CHALLENGE){
      const c = challenge(o.challenge || {});
      if(!c.arr) throw new Error("Ce défi n'indique pas de terrain d'arrivée.");
      return { kind: 'challenge', challenge: c };
    }
    const flight = flightFields(o.flight || {});
    if(!flight.date || !(flight.dep || flight.arr || (flight.trackData && flight.trackData.path.length))) throw new Error('Ce fichier ne contient pas de vol lisible.');
    const photos = (Array.isArray(o.photos) ? o.photos : []).filter(p => p && typeof p.dataUrl === 'string' && PHOTO.test(p.dataUrl)).slice(0, MAX_PHOTOS)
      .map(p => ({ ts: num(p.ts, 1, 8e15) || Date.parse(flight.date), dataUrl: p.dataUrl }));
    return { kind: 'flight', flight, photos };
  }
  // Vols du carnet qui ressemblent à celui du fichier. same : même enregistrement, à coup sûr.
  function duplicates(flight, logbook){
    const at = f => { const td = f.trackData || {}; return (td.touchdown && td.touchdown.ts) || (td.takeoff && td.takeoff.ts) || null; };
    const t = at(flight), route = f => `${f.date}|${code(f.dep)}|${code(f.arr)}`;
    return (logbook || []).map(f => {
      const u = at(f);
      return t && u && Math.abs(t - u) < 2000 ? { flight: f, same: true } : route(f) === route(flight) ? { flight: f, same: false } : null;
    }).filter(Boolean).sort((a, b) => b.same - a.same);
  }
  // Nouvelle entrée du carnet : nouvel identifiant, aucun lien avec une carrière ou un avion.
  function entry(flight, id, now){
    return { id, ...flight, careerId: null, aircraftId: null, pirep: 'none', imported: { from: 'fbflight', at: new Date(now).toISOString() } };
  }

  /* ---------------- Résumé de PIREP ---------------- */
  const hm = ts => new Date(ts).toISOString().slice(11, 16) + ' UTC';
  const nb = n => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ' ');
  // Une ligne par donnée connue. T traduit une phrase complète ; colon : deux-points de la langue.
  function pirep(f, T, opts){
    const td = f.trackData || {}, to = td.takeoff, t = td.touchdown, out = [], add = (label, v) => { if(v) out.push(T(label) + ((opts && opts.colon) || ' : ') + v); };
    const strip = (z) => z && z.thresholdIdent ? T(`piste ${z.thresholdIdent}`) : '', when = (ts, z) => [ts ? hm(ts) : '', strip(z)].filter(Boolean).join(', ');
    const dist = td.distanceNm != null ? td.distanceNm : f.distanceNm, fpm = FBShared.flightLandingRate(f);
    if(opts && opts.callsign) add('Indicatif', f.callsign);
    add('Trajet', f.dep || f.arr ? `${f.dep || '----'} → ${f.arr || '----'}` : '');
    add('Date', f.date);
    add('Appareil', f.aircraft);
    add('Règles', f.rules);
    add('Réseau', f.network ? T(f.network) : '');
    if(to) add('Décollage', when(to.liftoffTs || to.ts, to.zone));
    if(t) add('Atterrissage', when(t.ts, t.zone));
    add('Durée', f.durationMin ? FBShared.fmtHm(f.durationMin) : '');
    add('Distance', dist > 0 ? `${nb(dist)} NM` : '');
    add('Altitude max', td.maxAltFt > 0 ? `${nb(td.maxAltFt)} ft` : '');
    add('Carburant utilisé', td.fuelUsedLbs > 0 ? `${nb(td.fuelUsedLbs / FBOps.LBS_PER_KG)} kg (${nb(td.fuelUsedLbs)} lbs)` : '');
    add("Taux d'atterrissage", fpm ? `-${Math.abs(Math.round(fpm))} ft/min` : '');
    add('Remises de gaz', (td.goArounds || []).length ? String(td.goArounds.length) : '');
    if(opts && opts.remarks) add('Remarques', f.remarks);
    return out.join('\n');
  }

  /* ---------------- Vidéo : conducteur et chapitres ---------------- */
  const LONG = 5 * 60000; // un palier plus court n'est pas une croisière
  // Moments du vol, dans l'ordre. must : jamais retiré des chapitres. extra : conducteur seulement.
  function events(f, shots){
    const td = f.trackData || {}, path = (td.path || []).filter(p => p.ts), out = [], t = td.touchdown, z = o => (o && o.zone && !o.zone.uncertain && o.zone.thresholdIdent) || '';
    const add = (ts, label, o) => { if(ts) out.push({ ts, label, ...o }); };
    const at = (word, icao, r) => icao && r ? `${word} à ${icao}, piste ${r}` : icao ? `${word} à ${icao}` : word;
    const off = td.takeoff && (td.takeoff.liftoffTs || td.takeoff.ts), end = t && t.ts;
    if(path.length && (!off || path[0].ts < off)) add(path[0].ts, f.dep ? `Au sol à ${f.dep}` : 'Au sol avant le départ');
    add(off, at('Décollage', f.dep, z(td.takeoff)), { must: true });
    // Suites de points d'une même famille de phases.
    const runs = [], fam = p => { const s = p.subPhase || p.phase; return s === 'final_approach' ? 'approach' : s; };
    path.forEach(p => { const k = fam(p), l = runs[runs.length - 1]; if(l && l.k === k) l.to = p.ts; else runs.push({ k, from: p.ts, to: p.ts, alt: p.altFt }); });
    const cruise = runs.filter(r => r.k === 'cruise' && r.to - r.from >= LONG);
    if(cruise.length){
      add(cruise[0].from, 'Croisière');
      const last = cruise[cruise.length - 1]; if(!end || last.to < end) add(last.to, 'Début de la descente');
    }
    const app = end && runs.filter(r => r.k === 'approach' && r.from < end && end - r.from < 40 * 60000).pop();
    if(app) add(app.from, f.arr ? `Approche de ${f.arr}` : 'Approche');
    (td.goArounds || []).forEach(g => add(g.ts, at('Remise de gaz', g.icao), { must: true }));
    (td.landings || []).filter(l => !l.uncertain && l.ts && !(end && Math.abs(l.ts - end) < 5000)).forEach(l => add(l.ts, at('Toucher', l.icao, l.runway), { must: true }));
    add(end, at('Atterrissage', f.arr, z(t)), { must: true });
    if(path.length && end && path[path.length - 1].ts > end + 30000) add(path[path.length - 1].ts, 'Fin du roulage');
    const best = (k, min) => path.reduce((m, p) => !p.onGround && Math.abs(p[k] || 0) >= min && (!m || Math.abs(p[k]) > Math.abs(m[k])) ? p : m, null);
    const high = best('altFt', 1), bank = best('bankDeg', 30);
    if(high) add(high.ts, `Point le plus haut : ${nb(high.altFt)} ft`, { extra: true });
    if(bank) add(bank.ts, `Virage le plus serré : ${Math.abs(Math.round(bank.bankDeg))}°`, { extra: true });
    (shots || []).forEach(s => add(s.ts, `Capture : ${s.name}`, { extra: true }));
    return out.sort((a, b) => a.ts - b.ts);
  }
  // Moment repérable dans la vidéo : le décollage, sinon le toucher.
  function anchor(f){
    const td = f.trackData || {}, off = td.takeoff && (td.takeoff.liftoffTs || td.takeoff.ts);
    return off ? { ts: off, kind: 'takeoff' } : td.touchdown && td.touchdown.ts ? { ts: td.touchdown.ts, kind: 'landing' } : null;
  }
  const clock = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, p = n => String(n).padStart(2, '0'); return h ? `${h}:${p(m)}:${p(s % 60)}` : `${m}:${p(s % 60)}`; };
  // « 1:02:30 », « 12:30 » -> secondes ; null si illisible.
  function parseClock(v){
    const m = /^(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)$/.exec(String(v || '').trim());
    return !m || (m[1] && +m[2] > 59) ? null : (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3];
  }
  // startTs : heure du début de la vidéo. Règles YouTube : premier chapitre à 0:00, 10 s au moins entre deux.
  function chapters(evts, startTs){
    const list = evts.filter(e => !e.extra).map(e => ({ sec: Math.round((e.ts - startTs) / 1000), label: e.label, must: !!e.must }));
    const before = list.filter(e => e.sec <= 0).pop(), after = list.filter(e => e.sec > 0);
    const out = [before ? { ...before, sec: 0 } : { sec: 0, label: 'Introduction', must: false }];
    after.forEach(e => {
      const l = out[out.length - 1];
      if(e.sec - l.sec >= 10) out.push(e);
      else if(e.must && !l.must) out[out.length - 1] = { ...e, sec: out.length === 1 ? 0 : l.sec }; // le moment fort l'emporte
    });
    return out;
  }
  // Conducteur : tout, à la seconde, même ce qui précède la vidéo est écarté.
  const outline = (evts, startTs) => evts.map(e => ({ sec: Math.round((e.ts - startTs) / 1000), label: e.label })).filter(e => e.sec >= 0);
  const lines = (list, T) => list.map(e => `${clock(e.sec)} ${T(e.label)}`).join('\n');

  /* ---------------- Défis ---------------- */
  const GOALS = { fpm: [30, 2000], distFt: [100, 15000], offFt: [1, 300] };
  function challenge(o){
    const goals = {}, g = o.goals && typeof o.goals === 'object' ? o.goals : {};
    for(const k in GOALS){ const v = num(g[k], ...GOALS[k]); if(v != null) goals[k] = Math.round(v); }
    return { name: text(o.name, 60), dep: code(o.dep, 4), arr: code(o.arr, 4), rwy: rwy(o.rwy), aircraft: text(o.aircraft, 80), note: text(o.note, 400), goals };
  }
  const challengeFile = c => JSON.stringify({ format: CHALLENGE, version: VERSION, challenge: challenge(c) }, null, 2);
  /* ---------------- Vol de groupe ---------------- */
  // Points et pilotes choisis par l'organisateur. gid relie deux versions du même vol.
  function group(o){
    const seen = new Set(), arr = v => Array.isArray(v) ? v : [], obj = v => !!v && typeof v === 'object';
    return { gid: /^[a-z0-9]{6,20}$/.test(o.gid) ? o.gid : '', name: text(o.name, 60), aircraft: text(o.aircraft, 80), note: text(o.note, 400),
      stops: arr(o.stops).filter(s => obj(s) && onEarth(s)).slice(0, MAX_STOPS).map((s, i) => { const icao = code(s.icao, 4); return { name: text(s.name, 40) || icao || String(i + 1), icao: icao.length === 4 ? icao : '', lat: +s.lat.toFixed(5), lon: +s.lon.toFixed(5), at: num(s.at, 1e12, 4e12) }; }),
      pilots: arr(o.pilots).filter(p => obj(p) && (p.network === 'vatsim' || p.network === 'ivao') && /^\d{3,9}$/.test(p.id) && !seen.has(p.network + p.id) && seen.add(p.network + p.id)).slice(0, 40).map(p => ({ network: p.network, id: String(p.id), label: text(p.label, 40) })) };
  }
  const groupFile = g => JSON.stringify({ format: GROUP, version: VERSION, group: group(g) }, null, 2);
  // Défi tiré d'un vol : son résultat devient l'objectif à égaler.
  function challengeFrom(f){
    const l = FBOps.landings(f).pop() || {}, up = (v, step) => v == null ? null : Math.max(step, Math.ceil(Math.abs(v) / step) * step);
    return challenge({ dep: f.dep, arr: f.arr, rwy: l.rwy, aircraft: f.aircraft, goals: { fpm: up(l.fpm, 10), distFt: up(l.dist, 100), offFt: up(l.off, 5) } });
  }
  /* Essais d'un défi depuis son ajout. ok : tous les critères tenus ; miss : ceux qui manquent ;
     unknown : ceux que le vol ne permet pas de mesurer (jamais comptés comme réussis). */
  function attempts(c, flights){
    return (flights || []).filter(f => !c.dep || code(f.dep, 4) === c.dep).flatMap(f => FBOps.landings(f))
      .filter(l => l.ts >= c.createdAt && l.icao === c.arr).sort((a, b) => a.ts - b.ts).map(l => {
        const got = { fpm: l.fpm, distFt: l.dist, offFt: l.off }, miss = [], unknown = [];
        if(c.rwy && l.rwy !== c.rwy) (l.rwy ? miss : unknown).push('rwy');
        for(const k in c.goals) if(got[k] == null || !isFinite(got[k])) unknown.push(k); else if(Math.abs(got[k]) > c.goals[k]) miss.push(k);
        return { ...l, miss, unknown, ok: !miss.length && !unknown.length };
      });
  }
  const slug = (...parts) => parts.map(p => String(p || '').normalize('NFD').replace(/[^\w-]+/g, '')).filter(Boolean).join('-').slice(0, 80);

  return { group, groupFile, MAX_STOPS, text, flightFile, read, duplicates, entry, pirep, events, anchor, chapters, outline, lines, clock, parseClock, challenge, challengeFile, challengeFrom, attempts, slug, MAX_BYTES, MAX_PHOTOS };
});
