(function(){
'use strict';
const FBv15 = window.FBv15;
const { fx, alertsCfg } = FBv15;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));

/* =========================================================
   3. SUCCÈS, XP ET RANGS (v1.5, étendus en v1.6)
   ---------------------------------------------------------
   Chaque succès a un palier (bronze, argent, or, platine) qui rapporte de l'XP FlightBrief.
   L'XP = succès débloqués + 10 XP par vol enregistré. Elle donne un rang (9 rangs).
   ========================================================= */
const WORLD_NM = 21600;
const TIERS = { bronze: { label: 'Bronze', xp: 50, color: '#d08b52' }, silver: { label: 'Argent', xp: 120, color: '#c3ccd6' }, gold: { label: 'Or', xp: 300, color: '#ffd166' }, platinum: { label: 'Platine', xp: 750, color: '#9fe3ff' } };
const XP_PER_FLIGHT = 10;
const RANKS = [
  { xp: 0,     name: 'Élève pilote',        icon: '🪶' },
  { xp: 300,   name: 'Pilote privé',        icon: '🛩️' },
  { xp: 800,   name: 'Pilote professionnel', icon: '🧭' },
  { xp: 1600,  name: 'Copilote',            icon: '👨‍✈️' },
  { xp: 3000,  name: 'Commandant de bord',  icon: '⭐' },
  { xp: 5000,  name: 'Instructeur',         icon: '🎓' },
  { xp: 8000,  name: 'Chef pilote',         icon: '🎖️' },
  { xp: 12000, name: "Pilote d'essai",      icon: '🚀' },
  { xp: 18000, name: "Légende de l'air",    icon: '👑' }
];
const ACH_CATS = { carnet: 'Carnet de vol', landing: 'Atterrissages', explore: 'Exploration', online: 'Réseaux & ATC', stream: 'Stream', fleet: 'Hangar & carrière' };
// Pays approximatif depuis le préfixe OACI (assez juste pour compter des pays visités).
function countryOf(icao){
  const c = FBShared.up(icao);
  if(!/^[A-Z]{2}/.test(c)) return null;
  const a = c[0], two = c.slice(0, 2);
  if(a === 'K' || ['PA','PH','PF','PO','PP','PG','PW'].includes(two)) return 'US';
  if(a === 'C') return 'CA';
  if(a === 'Y') return 'AU';
  if(a === 'Z' && !['ZK','ZM'].includes(two)) return 'CN';
  if(a === 'U' && !['UA','UB','UC','UD','UG','UK','UM','UT'].includes(two)) return 'RU';
  return two;
}
let _extraStats = { shots: 0, betsResolved: 0 };
function achievementStats(){
  const lb = db.logbook || [];
  const lookup = cachedAirportLookup;
  const s = { flights: lb.length, minutes: 0, nm: 0, airports: new Set(), continents: new Set(), countries: new Set(), frAirports: new Set(),
    butter: 0, perfect: 0, longest: 0, shortest: Infinity, night: 0, ifr: 0, vfr: 0, crosswind15: 0, crosswind25: 0, cleanStreak: 0, bestCleanStreak: 0,
    vatsim: 0, ivao: 0, vatsimMin: 0, ivaoMin: 0, online: 0, atcArr: 0, featherG: 0, tdz: 0, centerline: 0, fl400: 0, highAp: 0,
    heavy: 0, light: 0, bestStreakDays: 0, maxPerDay: 0 };
  const sorted = [...lb].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  const days = new Map();
  const cats = {};
  (db.hangar || []).forEach(h => { cats[h.id] = h.category; });
  sorted.forEach(f => {
    const min = f.durationMin || 0;
    s.minutes += min;
    s.longest = Math.max(s.longest, min);
    if(min > 0) s.shortest = Math.min(s.shortest, min);
    if(f.rules === 'IFR') s.ifr++; else if(f.rules === 'VFR') s.vfr++;
    const d = FBShared.flightDistance(f, lookup); if(d.nm != null) s.nm += d.nm;
    [f.dep, f.arr].forEach(icao => {
      const k = FBShared.up(icao); if(!k) return;
      s.airports.add(k);
      if(k.startsWith('LF')) s.frAirports.add(k);
      const ap = lookup(k);
      const c = FBShared.continentOf(k, ap ? ap.lon : null); if(c) s.continents.add(c);
      const co = countryOf(k); if(co) s.countries.add(co);
    });
    const arrAp = lookup(FBShared.up(f.arr));
    if(arrAp && arrAp.elevFt >= 5000) s.highAp++;
    const net = String(f.network || '').toUpperCase();
    if(net.includes('VATSIM')){ s.vatsim++; s.vatsimMin += min; s.online++; }
    else if(net.includes('IVAO')){ s.ivao++; s.ivaoMin += min; s.online++; }
    const lr = FBShared.flightLandingRate(f);
    if(lr != null && Math.abs(lr) > 0 && Math.abs(lr) < 100) s.butter++;
    const sc = FBShared.flightLandingScore(f);
    if(sc && sc.letter === 'A+') s.perfect++;
    const td = f.trackData && f.trackData.touchdown;
    let night = f.trackData ? f.trackData.night : null;
    if(night == null && td && td.lat != null){
      const ts = td.ts || (f.trackData.path && f.trackData.path.length ? f.trackData.path[f.trackData.path.length - 1].ts : null);
      if(ts) night = FBShared.isNightAt(td.lat, td.lon, ts);
    }
    if(night) s.night++;
    if(td && td.crosswindKt != null){ if(Math.abs(td.crosswindKt) >= 15) s.crosswind15++; if(Math.abs(td.crosswindKt) >= 25) s.crosswind25++; }
    if(td && td.gForce != null && td.gForce <= 1.10) s.featherG++;
    if(td && td.zone){
      if(td.zone.distanceFromThresholdFt >= 500 && td.zone.distanceFromThresholdFt <= 2000) s.tdz++;
      if(td.zone.lateralOffsetFt != null && td.zone.lateralOffsetFt <= 5) s.centerline++;
    }
    if(f.trackData && f.trackData.maxAltFt >= 39500) s.fl400++;
    if(f.trackData && f.trackData.atc && f.trackData.atc.arr > 0) s.atcArr++;
    if(f.trackData && lr != null){
      if(!f.trackData.bounceCount){ s.cleanStreak++; s.bestCleanStreak = Math.max(s.bestCleanStreak, s.cleanStreak); }
      else s.cleanStreak = 0;
    }
    const cat = (f.aircraftId && cats[f.aircraftId]) || FBShared.flightCategory(f);
    if(cat === 'heavy' || cat === 'jumbo') s.heavy++;
    if(cat === 'light') s.light++;
    if(f.date) days.set(f.date, (days.get(f.date) || 0) + 1);
  });
  // Jours de vol consécutifs + record de vols en une journée.
  const dl = [...days.keys()].sort();
  let run = 0, prev = null;
  dl.forEach(dd => { const t = new Date(dd + 'T12:00:00').getTime(); run = prev != null && Math.round((t - prev) / 86400000) === 1 ? run + 1 : 1; prev = t; s.bestStreakDays = Math.max(s.bestStreakDays, run); });
  days.forEach(n => { s.maxPerDay = Math.max(s.maxPerDay, n); });
  if(s.shortest === Infinity) s.shortest = 0;
  s.hours = s.minutes / 60;
  s.vatsimHours = s.vatsimMin / 60; s.ivaoHours = s.ivaoMin / 60;
  s.toursDone = (db.careers || []).reduce((n, c) => n + (c.tours || []).filter(t => FBShared.tourIsComplete(t)).length, 0);
  s.fleet = (db.hangar || []).length;
  s.shots = _extraStats.shots; s.betsResolved = _extraStats.betsResolved;
  s.botReady = !!(db.twitch && db.twitch.clientId && db.twitch.enabled);
  return s;
}
const fmtInt = v => Math.floor(v).toLocaleString(FBI18N.locale());
const ACHIEVEMENTS = [
  // Carnet de vol
  { id:'first-flight', cat:'carnet', tier:'bronze', icon:'🛫', title:'Premier vol', desc:'Enregistrer un premier vol.', target:1, val:s => s.flights },
  { id:'flights-10', cat:'carnet', tier:'bronze', icon:'🧭', title:'Habitué', desc:'10 vols au logbook.', target:10, val:s => s.flights },
  { id:'flights-50', cat:'carnet', tier:'silver', icon:'🎖️', title:'Pilote de ligne', desc:'50 vols au logbook.', target:50, val:s => s.flights },
  { id:'flights-100', cat:'carnet', tier:'gold', icon:'💯', title:'Centurion', desc:'100 vols au logbook.', target:100, val:s => s.flights },
  { id:'flights-250', cat:'carnet', tier:'gold', icon:'👑', title:'Commandant de bord', desc:'250 vols au logbook.', target:250, val:s => s.flights },
  { id:'flights-500', cat:'carnet', tier:'platinum', icon:'🏛️', title:'Institution', desc:'500 vols au logbook.', target:500, val:s => s.flights },
  { id:'hours-10', cat:'carnet', tier:'bronze', icon:'⏱️', title:'10 heures', desc:'10 h de vol cumulées.', target:10, val:s => s.hours },
  { id:'hours-100', cat:'carnet', tier:'silver', icon:'⌛', title:'100 heures', desc:'100 h de vol cumulées.', target:100, val:s => s.hours },
  { id:'hours-500', cat:'carnet', tier:'gold', icon:'🕰️', title:'500 heures', desc:'500 h de vol cumulées.', target:500, val:s => s.hours },
  { id:'hours-1000', cat:'carnet', tier:'platinum', icon:'🏆', title:'1 000 heures', desc:'1 000 h de vol cumulées.', target:1000, val:s => s.hours },
  { id:'short', cat:'carnet', tier:'bronze', icon:'🐇', title:'Saut de puce', desc:'Un vol de moins de 20 minutes.', target:1, val:s => s.shortest > 0 && s.shortest < 20 ? 1 : 0 },
  { id:'long-haul', cat:'carnet', tier:'silver', icon:'🌏', title:'Long-courrier', desc:'Un vol de plus de 8 heures.', target:480, val:s => s.longest, fmt:v => FBShared.fmtHm(v) },
  { id:'ultra-long', cat:'carnet', tier:'platinum', icon:'🛰️', title:'Ultra long-courrier', desc:'Un vol de plus de 14 heures.', target:840, val:s => s.longest, fmt:v => FBShared.fmtHm(v) },
  { id:'fl400', cat:'carnet', tier:'silver', icon:'🌌', title:'Stratosphère', desc:'Monter au FL400 ou plus (vol suivi).', target:1, val:s => s.fl400 },
  { id:'busy-day', cat:'carnet', tier:'bronze', icon:'📅', title:'Journée chargée', desc:'3 vols le même jour.', target:3, val:s => s.maxPerDay },
  { id:'streak-7', cat:'carnet', tier:'gold', icon:'🔥', title:'Assidu', desc:'Voler 7 jours d\'affilée.', target:7, val:s => s.bestStreakDays },
  { id:'ifr-25', cat:'carnet', tier:'silver', icon:'📡', title:'Aux instruments', desc:'25 vols IFR.', target:25, val:s => s.ifr },
  { id:'vfr-25', cat:'carnet', tier:'silver', icon:'👀', title:'Vue du ciel', desc:'25 vols VFR.', target:25, val:s => s.vfr },
  { id:'night-1', cat:'carnet', tier:'bronze', icon:'🌙', title:'Première nuit', desc:'Un atterrissage de nuit.', target:1, val:s => s.night },
  { id:'night-10', cat:'carnet', tier:'silver', icon:'🦉', title:'Oiseau de nuit', desc:'10 atterrissages de nuit.', target:10, val:s => s.night },
  { id:'night-50', cat:'carnet', tier:'gold', icon:'🌃', title:'Noctambule', desc:'50 atterrissages de nuit.', target:50, val:s => s.night },
  // Atterrissages
  { id:'butter', cat:'landing', tier:'bronze', icon:'🧈', title:'Beurre', desc:'Un atterrissage à moins de 100 ft/min.', target:1, val:s => s.butter },
  { id:'butter-10', cat:'landing', tier:'silver', icon:'🥐', title:'Boulanger', desc:'10 atterrissages à moins de 100 ft/min.', target:10, val:s => s.butter },
  { id:'butter-25', cat:'landing', tier:'gold', icon:'🧁', title:'Pâtissier étoilé', desc:'25 atterrissages à moins de 100 ft/min.', target:25, val:s => s.butter },
  { id:'perfect', cat:'landing', tier:'silver', icon:'💎', title:'Copie parfaite', desc:"Une note d'atterrissage A+.", target:1, val:s => s.perfect },
  { id:'perfect-5', cat:'landing', tier:'gold', icon:'💠', title:'Perfectionniste', desc:"5 notes d'atterrissage A+.", target:5, val:s => s.perfect },
  { id:'feather', cat:'landing', tier:'silver', icon:'🪶', title:'Plume', desc:'Toucher avec un facteur de charge ≤ 1,10 G.', target:1, val:s => s.featherG },
  { id:'tdz-10', cat:'landing', tier:'silver', icon:'🎯', title:'Dans la zone', desc:'10 touchers entre 500 et 2 000 ft après le seuil.', target:10, val:s => s.tdz },
  { id:'centerline', cat:'landing', tier:'silver', icon:'📏', title:"Sur l'axe", desc:"Toucher à moins de 5 ft de l'axe de piste.", target:1, val:s => s.centerline },
  { id:'clean-10', cat:'landing', tier:'silver', icon:'✅', title:'Sans rebond', desc:"10 atterrissages trackés d'affilée sans rebond.", target:10, val:s => s.bestCleanStreak },
  { id:'crosswind', cat:'landing', tier:'silver', icon:'🌬️', title:'Vent de travers', desc:'Se poser avec au moins 15 kt de vent traversier.', target:1, val:s => s.crosswind15 },
  { id:'crosswind-25', cat:'landing', tier:'gold', icon:'🌪️', title:'Tempête', desc:'Se poser avec au moins 25 kt de vent traversier.', target:1, val:s => s.crosswind25 },
  // Exploration
  { id:'nm-10k', cat:'explore', tier:'silver', icon:'📐', title:'10 000 NM', desc:'10 000 milles nautiques parcourus.', target:10000, val:s => s.nm, fmt:fmtInt },
  { id:'world-tour', cat:'explore', tier:'gold', icon:'🌍', title:'Tour du monde', desc:"L'équivalent d'un tour de la Terre (21 600 NM).", target:WORLD_NM, val:s => s.nm, fmt:fmtInt },
  { id:'nm-50k', cat:'explore', tier:'platinum', icon:'🪐', title:'Grand voyageur', desc:'50 000 milles nautiques parcourus.', target:50000, val:s => s.nm, fmt:fmtInt },
  { id:'airports-25', cat:'explore', tier:'silver', icon:'📍', title:'Collectionneur', desc:'25 aéroports différents.', target:25, val:s => s.airports.size },
  { id:'airports-100', cat:'explore', tier:'gold', icon:'🧳', title:'Explorateur', desc:'100 aéroports différents.', target:100, val:s => s.airports.size },
  { id:'france-10', cat:'explore', tier:'bronze', icon:'🥖', title:'Tour de France', desc:'10 aéroports français différents.', target:10, val:s => s.frAirports.size },
  { id:'france-50', cat:'explore', tier:'gold', icon:'🗼', title:"L'Hexagone par cœur", desc:'50 aéroports français différents.', target:50, val:s => s.frAirports.size },
  { id:'countries-10', cat:'explore', tier:'silver', icon:'🛂', title:'Passeport tamponné', desc:'Se poser dans 10 pays.', target:10, val:s => s.countries.size },
  { id:'countries-30', cat:'explore', tier:'gold', icon:'🗺️', title:'Diplomate', desc:'Se poser dans 30 pays.', target:30, val:s => s.countries.size },
  { id:'continents-3', cat:'explore', tier:'silver', icon:'🧭', title:'Intercontinental', desc:'Poser les roues sur 3 continents.', target:3, val:s => s.continents.size },
  { id:'continents-all', cat:'explore', tier:'gold', icon:'🌐', title:'Globe-trotter', desc:'Les 6 continents habités.', target:6, val:s => s.continents.size },
  { id:'mountain', cat:'explore', tier:'silver', icon:'🏔️', title:'Montagnard', desc:"Se poser sur un terrain à plus de 5 000 ft d'altitude.", target:1, val:s => s.highAp },
  // Réseaux & ATC
  { id:'vatsim-1', cat:'online', tier:'bronze', icon:'🟢', title:'Bienvenue sur VATSIM', desc:'Un premier vol sur VATSIM (réseau du logbook).', target:1, val:s => s.vatsim },
  { id:'vatsim-10', cat:'online', tier:'silver', icon:'📻', title:'Habitué de VATSIM', desc:'10 vols sur VATSIM.', target:10, val:s => s.vatsim },
  { id:'vatsim-50', cat:'online', tier:'gold', icon:'🛰️', title:'Pilier de VATSIM', desc:'50 vols sur VATSIM.', target:50, val:s => s.vatsim },
  { id:'vatsim-100h', cat:'online', tier:'gold', icon:'⏳', title:'100 h sur VATSIM', desc:'100 heures de vol sur VATSIM.', target:100, val:s => s.vatsimHours },
  { id:'ivao-1', cat:'online', tier:'bronze', icon:'🔵', title:'Bienvenue sur IVAO', desc:'Un premier vol sur IVAO (réseau du logbook).', target:1, val:s => s.ivao },
  { id:'ivao-10', cat:'online', tier:'silver', icon:'🎙️', title:"Habitué d'IVAO", desc:'10 vols sur IVAO.', target:10, val:s => s.ivao },
  { id:'ivao-50', cat:'online', tier:'gold', icon:'📡', title:"Pilier d'IVAO", desc:'50 vols sur IVAO.', target:50, val:s => s.ivao },
  { id:'ivao-100h', cat:'online', tier:'gold', icon:'⏳', title:'100 h sur IVAO', desc:'100 heures de vol sur IVAO.', target:100, val:s => s.ivaoHours },
  { id:'both-nets', cat:'online', tier:'silver', icon:'🤝', title:'Bi-réseau', desc:'Au moins un vol sur VATSIM et un sur IVAO.', target:2, val:s => (s.vatsim ? 1 : 0) + (s.ivao ? 1 : 0) },
  { id:'online-25', cat:'online', tier:'silver', icon:'🌐', title:'Toujours connecté', desc:'25 vols en ligne (VATSIM ou IVAO).', target:25, val:s => s.online },
  { id:'atc-1', cat:'online', tier:'bronze', icon:'🗼', title:'Sous contrôle', desc:"Se poser avec un contrôleur en ligne à l'arrivée (ATC activé sur la carte).", target:1, val:s => s.atcArr },
  { id:'atc-10', cat:'online', tier:'silver', icon:'🎧', title:'Bon élève de la phraséo', desc:"10 arrivées avec un contrôleur en ligne.", target:10, val:s => s.atcArr },
  // Stream
  { id:'bot-ready', cat:'stream', tier:'bronze', icon:'🤖', title:'Copilote numérique', desc:'Configurer et activer le bot Twitch.', target:1, val:s => s.botReady ? 1 : 0 },
  { id:'bets-1', cat:'stream', tier:'bronze', icon:'🎲', title:'Faites vos jeux', desc:"Un premier pari d'atterrissage terminé.", target:1, val:s => s.betsResolved },
  { id:'bets-25', cat:'stream', tier:'gold', icon:'🎰', title:'Croupier', desc:"25 paris d'atterrissage terminés.", target:25, val:s => s.betsResolved },
  { id:'shots-1', cat:'stream', tier:'bronze', icon:'📷', title:'Souvenir de vol', desc:"Une première capture d'écran.", target:1, val:s => s.shots },
  { id:'shots-50', cat:'stream', tier:'silver', icon:'🎞️', title:'Photographe', desc:"50 captures d'écran.", target:50, val:s => s.shots },
  // Hangar & carrière
  { id:'fleet-5', cat:'fleet', tier:'bronze', icon:'🛩️', title:'Hangar garni', desc:'5 avions dans le hangar.', target:5, val:s => s.fleet },
  { id:'fleet-10', cat:'fleet', tier:'silver', icon:'🏗️', title:'Compagnie aérienne', desc:'10 avions dans le hangar.', target:10, val:s => s.fleet },
  { id:'heavy', cat:'fleet', tier:'bronze', icon:'🐘', title:'Gros porteur', desc:'Un vol en avion « heavy » ou « jumbo » du hangar.', target:1, val:s => s.heavy },
  { id:'light', cat:'fleet', tier:'bronze', icon:'🪁', title:'Petit coucou', desc:'Un vol en avion léger du hangar.', target:1, val:s => s.light },
  { id:'tour-1', cat:'fleet', tier:'silver', icon:'🏁', title:'Tour bouclé', desc:'Terminer un tour de carrière.', target:1, val:s => s.toursDone },
  { id:'tour-5', cat:'fleet', tier:'gold', icon:'🗺️', title:'Globe-tourer', desc:'Terminer 5 tours de carrière.', target:5, val:s => s.toursDone }
];
function achState(){
  db.achievements = Object.assign({ unlocked: {}, initialized: false, rank: 0 }, db.achievements || {});
  db.achievements.unlocked = db.achievements.unlocked || {};
  return db.achievements;
}
function xpInfo(){
  const st = achState();
  const achXp = ACHIEVEMENTS.reduce((n, a) => n + (st.unlocked[a.id] ? TIERS[a.tier].xp : 0), 0);
  const xp = achXp + (db.logbook || []).length * XP_PER_FLIGHT;
  let idx = 0; RANKS.forEach((r, i) => { if(xp >= r.xp) idx = i; });
  const cur = RANKS[idx], next = RANKS[idx + 1] || null;
  const pct = next ? Math.round(100 * (xp - cur.xp) / (next.xp - cur.xp)) : 100;
  return { xp, achXp, idx, level: idx + 1, rank: cur, next, pct, unlocked: ACHIEVEMENTS.filter(a => st.unlocked[a.id]).length, total: ACHIEVEMENTS.length };
}
async function refreshExtraStats(){
  try{ if(window.shots){ const st = await window.shots.stats(); _extraStats.shots = st.count; } }catch(e){ /* ignoré */ }
  try{ const tw = FBv15.twitchState(); if(tw && tw.betsResolved != null) _extraStats.betsResolved = tw.betsResolved; }catch(e){ /* ignoré */ }
}
async function evaluateAchievements(silent){
  // Distances estimées, continents, pays, altitude des terrains : coordonnées chargées d'abord.
  const icaos = new Set();
  (db.logbook || []).forEach(f => { [f.dep, f.arr].forEach(i => { const k = FBShared.up(i); if(k) icaos.add(k); }); });
  if(icaos.size) { try { await resolveAirportCoords([...icaos]); } catch(e){ /* ignoré */ } }
  await refreshExtraStats();
  const st = achState(), s = achievementStats(), fresh = [];
  const before = xpInfo().idx;
  ACHIEVEMENTS.forEach(a => {
    if(st.unlocked[a.id]) return;
    if(a.val(s) >= a.target){ st.unlocked[a.id] = new Date().toISOString(); fresh.push(a); }
  });
  const info = xpInfo();
  if(!st.initialized){ st.initialized = true; silent = true; }
  const rankUp = info.idx > (st.rank || 0) && info.idx > before;
  st.rank = info.idx;
  if(fresh.length || silent || rankUp) saveDbNow();
  if(!silent){
    fresh.forEach((a, i) => setTimeout(() => celebrate(a), 900 + i * 2200));
    if(rankUp) setTimeout(() => celebrateRank(info), 900 + fresh.length * 2200 + 400);
  }
  renderAchievements(s);
  return fresh;
}
function celebrate(a){
  const t = TIERS[a.tier];
  fx(`<div class="ach-toast"><div class="ach-burst" style="--tier:${t.color}">${a.icon}</div><div><div class="lc-eyebrow">Succès débloqué · <span style="color:${t.color}">${t.label} +${t.xp} XP</span></div><div class="ach-title">${esc(a.title)}</div><div class="hint" style="margin:0;">${esc(a.desc)}</div></div></div>`, 'fx-ach', 7000);
  if(window.alerts && alertsCfg().types.achievement) window.alerts.push({ type: 'achievement', title: a.title, text: `${a.desc} · ${t.label} +${t.xp} XP`, icon: a.icon });
}
function celebrateRank(info){
  fx(`<div class="rank-toast"><div class="rank-badge big lvl-${info.level}">${info.rank.icon}<b>${info.level}</b></div><div><div class="lc-eyebrow">Nouveau rang FlightBrief</div><div class="ach-title">${esc(info.rank.name)}</div><div class="hint" style="margin:0;">${fmtInt(info.xp)} XP${info.next ? ` · prochain rang : ${esc(info.next.name)} à ${fmtInt(info.next.xp)} XP` : ' · rang maximal !'}</div></div></div>`, 'fx-rank', 9000);
  if(window.alerts && alertsCfg().types.achievement) window.alerts.push({ type: 'achievement', title: 'Nouveau rang : ' + info.rank.name, text: `Niveau ${info.level} · ${fmtInt(info.xp)} XP FlightBrief`, icon: info.rank.icon });
}
// Onglet Profil : prénom (ou pseudo Twitch) + icône du rang — plus de pastille chiffrée qui
// ressemblait à un compteur de notifications.
function refreshNavProfile(info){
  info = info || xpInfo();
  const btn = document.querySelector('.tabs button[data-view="profil"]');
  const lbl = btn && btn.querySelector('.tab-label');
  if(!lbl) return;
  const p = db.userProfile || {};
  const name = (p.firstName || '').trim() || (p.twitchHandle || '').trim() || 'Profil';
  lbl.innerHTML = `<span class="nav-name">${esc(name)}</span><span class="nav-rank lvl-${info.level}">${info.rank.icon}</span>`;
  btn.title = `${name} · ${info.rank.name} (niveau ${info.level}, ${fmtInt(info.xp)} XP) — Ctrl+8`;
}
FBv15.refreshNavProfile = () => refreshNavProfile();
function rankBadge(info, cls){ return `<div class="rank-badge ${cls || ''} lvl-${info.level}" title="Niveau ${info.level}">${info.rank.icon}<b>${info.level}</b></div>`; }
// Carte « rang » du Profil + aperçu des derniers succès ; la liste complète est dans la modale.
function renderAchievements(s){
  const info = xpInfo();
  refreshNavProfile(info);
  const grid = $('achGrid');
  if(!grid) return;
  const st = achState();
  $('achCount').textContent = `${info.unlocked} / ${info.total} succès`;
  const recent = ACHIEVEMENTS.filter(a => st.unlocked[a.id]).sort((a, b) => String(st.unlocked[b.id]).localeCompare(String(st.unlocked[a.id]))).slice(0, 4);
  grid.innerHTML = `<div class="rank-card">
      ${rankBadge(info, 'big')}
      <div class="rank-main">
        <div class="lc-eyebrow">Rang FlightBrief · niveau ${info.level}</div>
        <div class="rank-name">${esc(info.rank.name)}</div>
        <div class="xp-bar"><i style="width:${info.pct}%"></i></div>
        <div class="xp-meta"><span>${fmtInt(info.xp)} XP</span><span>${info.next ? `${fmtInt(info.next.xp - info.xp)} XP avant « ${esc(info.next.name)} »` : 'Rang maximal atteint'}</span></div>
      </div>
      <button class="btn primary small" onclick="FBv15.openAchievements()">Voir tous les succès</button>
    </div>
    <div class="ach-recent">${recent.length ? recent.map(a => achTile(a, s, true)).join('') : '<div class="hint">Aucun succès pour l\'instant : enregistre un premier vol !</div>'}</div>`;
}
function achTile(a, s, compact){
  const st = achState();
  s = s || achievementStats();
  const unlocked = st.unlocked[a.id], t = TIERS[a.tier];
  const v = Math.min(a.val(s), a.target), pct = Math.round(100 * v / a.target);
  const f = a.fmt || fmtInt;
  return `<div class="ach ${unlocked ? 'on' : ''}${compact ? ' compact' : ''}" style="--tier:${t.color}" title="${esc(a.desc)}">
    <div class="ach-icon">${a.icon}</div>
    <div class="ach-body">
      <div class="ach-name">${esc(a.title)}</div>
      ${compact ? '' : `<div class="ach-desc">${esc(a.desc)}</div>`}
      <div class="ach-tier"><span>${t.label}</span><b>+${t.xp} XP</b></div>
      ${unlocked ? `<div class="ach-date">Débloqué le ${new Date(unlocked).toLocaleDateString(FBI18N.locale())}</div>`
        : compact ? '' : `<div class="ach-prog"><i style="width:${pct}%"></i></div><div class="ach-date">${f(v)} / ${f(a.target)}</div>`}
    </div>
  </div>`;
}
let achFilter = { cat: 'all', state: 'all' };
FBv15.openAchievements = function(){
  $('achModalOverlay').classList.remove('hidden');
  renderAchModal();
};
FBv15.closeAchievements = () => $('achModalOverlay').classList.add('hidden');
FBv15.achSetFilter = (k, v) => { achFilter[k] = v; renderAchModal(); };
function renderAchModal(){
  const info = xpInfo(), st = achState(), s = achievementStats();
  $('achModalHead').innerHTML = `${rankBadge(info, 'big')}
    <div class="rank-main"><div class="lc-eyebrow">Niveau ${info.level} · ${info.unlocked} / ${info.total} succès</div><div class="rank-name">${esc(info.rank.name)}</div>
      <div class="xp-bar"><i style="width:${info.pct}%"></i></div>
      <div class="xp-meta"><span>${fmtInt(info.xp)} XP <small>(${fmtInt(info.achXp)} des succès + ${XP_PER_FLIGHT} XP par vol)</small></span><span>${info.next ? `Prochain : ${esc(info.next.name)} · ${fmtInt(info.next.xp)} XP` : 'Rang maximal'}</span></div></div>
    <div class="rank-ladder">${RANKS.map((r, i) => `<span class="${i <= info.idx ? 'on' : ''}${i === info.idx ? ' cur' : ''}" title="${esc(r.name)} · ${fmtInt(r.xp)} XP">${r.icon}</span>`).join('')}</div>`;
  const catCount = c => ACHIEVEMENTS.filter(a => a.cat === c).length, catDone = c => ACHIEVEMENTS.filter(a => a.cat === c && st.unlocked[a.id]).length;
  $('achModalFilters').innerHTML = `<div class="ach-chips">${[['all', 'Tous', ACHIEVEMENTS.length, info.unlocked], ...Object.entries(ACH_CATS).map(([k, l]) => [k, l, catCount(k), catDone(k)])].map(([k, l, n, d]) => `<button class="${achFilter.cat === k ? 'on' : ''}" onclick="FBv15.achSetFilter('cat','${k}')">${esc(l)} <small>${d}/${n}</small></button>`).join('')}</div>
    <div class="ach-chips">${[['all', 'Tous'], ['done', 'Débloqués'], ['todo', 'À faire']].map(([k, l]) => `<button class="${achFilter.state === k ? 'on' : ''}" onclick="FBv15.achSetFilter('state','${k}')">${l}</button>`).join('')}</div>`;
  const list = ACHIEVEMENTS.filter(a => (achFilter.cat === 'all' || a.cat === achFilter.cat) && (achFilter.state === 'all' || (achFilter.state === 'done') === !!st.unlocked[a.id]));
  // À faire : les plus avancés d'abord.
  const prog = a => Math.min(1, a.val(s) / a.target);
  list.sort((a, b) => (!!st.unlocked[b.id] - !!st.unlocked[a.id]) || (prog(b) - prog(a)));
  $('achModalGrid').innerHTML = list.length ? list.map(a => achTile(a, s, false)).join('') : '<div class="hint">Rien ici pour l\'instant.</div>';
}
FBv15.afterLogbookChange = () => evaluateAchievements(false);

Object.assign(FBv15, { ACHIEVEMENTS, evaluateAchievements });
})();
