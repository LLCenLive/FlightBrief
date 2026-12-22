/* =========================================================
   FlightBrief — aéroports, pays et « Où voler aujourd'hui ? »
   ---------------------------------------------------------
   Partagé par l'appli (main.js) et la version en ligne (web/online.js) : l'accès aux fichiers
   et au réseau est fourni par l'appelant.
   ========================================================= */
const { suggest, pickDiverse, bestRunwayFt } = require('./suggest');
const cabinGeo = require('./cabin-geo');
const { https } = require('./events');

// Accepte plusieurs formats d'airports.json (tableau de tableaux [icao, nom, lat, lon, alt],
// tableau d'objets, ou objet indexé par OACI) : un format inattendu ne doit plus vider
// silencieusement tout l'index (globe sans aéroport, distances inconnues...).
function airportFromEntry(entry, key) {
  if (Array.isArray(entry)) {
    const [icao, name, lat, lon, elevFt] = entry;
    return { icao, name, lat: +lat, lon: +lon, elevFt };
  }
  if (entry && typeof entry === 'object') {
    const icao = entry.icao || entry.ident || entry.gps_code || entry.id || key;
    const lat = entry.lat ?? entry.latitude ?? entry.latitude_deg;
    const lon = entry.lon ?? entry.lng ?? entry.longitude ?? entry.longitude_deg;
    return { icao, name: entry.name || '', lat: +lat, lon: +lon, elevFt: entry.elevFt ?? entry.elevation_ft ?? entry.elev ?? null };
  }
  return null;
}
function parseAirports(raw) {
  const map = new Map();
  const entries = Array.isArray(raw) ? raw.map(e => [null, e]) : Object.entries(raw || {});
  for (const [key, e] of entries) {
    const a = airportFromEntry(e, key);
    if (a && a.icao && Number.isFinite(a.lat) && Number.isFinite(a.lon)) map.set(String(a.icao).trim().toUpperCase(), a);
  }
  return map;
}

// d : { fetch, airports() -> Map, runways() -> { ICAO: [pistes] }, rendererDir, fetchAtc() -> stations }
function createFlyData(d) {
  const lookupAirport = icao => d.airports().get(String(icao || '').trim().toUpperCase()) || null;

  /* ---- v1.7 — gratte-pays : pays de chaque aéroport (ville la plus proche, hors ligne) ---- */
  let countryTotals = null;
  const countryOfAirport = a => { const c = a && cabinGeo.nearest(a.lat, a.lon, 200); return c ? c.cc : null; };
  function countries(icaos) {
    cabinGeo.load(d.rendererDir);
    // Total par pays : aéroports avec une piste revêtue d'au moins 2 500 ft (calculé une fois).
    if (!countryTotals) {
      countryTotals = {};
      const runways = d.runways();
      for (const a of d.airports().values()) {
        if (bestRunwayFt(runways[a.icao], true) < 2500) continue;
        const cc = countryOfAirport(a);
        if (cc) countryTotals[cc] = (countryTotals[cc] || 0) + 1;
      }
    }
    const byIcao = {}, names = {};
    (Array.isArray(icaos) ? icaos : []).slice(0, 5000).forEach(ic => {
      const cc = countryOfAirport(lookupAirport(ic));
      if (cc) { byIcao[ic] = cc; names[cc] = names[cc] || cabinGeo.countryName(cc); }
    });
    return { byIcao, names, totals: countryTotals };
  }

  /* ---- v1.7 — events VATSIM (API publique, gardés 15 min) : ICAO -> event ---- */
  let _vatsimEvents = null;
  async function vatsimEvents() {
    if (_vatsimEvents && Date.now() - _vatsimEvents.at < 15 * 60000) return _vatsimEvents.map;
    try {
      const res = await d.fetch('https://my.vatsim.net/api/v2/events/latest');
      const j = res.ok ? await res.json() : { data: [] }, map = new Map();
      (j.data || []).filter(e => e.type !== 'Controller Examination').forEach(e => (e.airports || []).forEach(a => {
        const ic = String(a.icao || '').toUpperCase();
        if (/^[A-Z]{4}$/.test(ic) && !map.has(ic)) map.set(ic, { name: String(e.name || '').slice(0, 80), start: Date.parse(e.start_time), end: Date.parse(e.end_time), link: https(e.link) });
      }));
      _vatsimEvents = { at: Date.now(), map };
      return map;
    } catch (e) { return _vatsimEvents ? _vatsimEvents.map : new Map(); }
  }

  /* ---- v1.7 — « Où voler aujourd'hui ? » : destinations selon le temps dispo, l'avion et la météo réelle ---- */
  async function flySuggest(o) {
    o = o || {};
    const from = lookupAirport(String(o.from || '').toUpperCase());
    if (!from) return { ok: false, error: 'Aéroport de départ inconnu : indique un code OACI (ou ton aéroport de base dans le Profil).' };
    // ATC en ligne (VATSIM + IVAO) et events VATSIM : en parallèle, sans bloquer si un service ne répond pas.
    const timeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);
    const [atcData, events] = await Promise.all([
      o.atc === false ? null : timeout(d.fetchAtc().catch(() => null), 8000),
      o.events === false ? null : timeout(vatsimEvents(), 8000)
    ]);
    const atc = new Map();
    ['vatsim', 'ivao'].forEach(netw => ((atcData && atcData[netw] && atcData[netw].ok && atcData[netw].stations) || []).forEach(st => {
      if (!st.ap || !['DEL', 'GND', 'TWR', 'APP', 'DEP'].includes(st.facility)) return;
      const e = atc.get(st.ap.icao) || { nets: [], facs: [] };
      if (!e.nets.includes(netw)) e.nets.push(netw);
      if (!e.facs.includes(st.facility)) e.facs.push(st.facility);
      atc.set(st.ap.icao, e);
    }));
    const r = suggest(d.airports().values(), d.runways(), {
      from, minutes: Math.max(20, Math.min(900, +o.minutes || 60)), profile: o.profile, speedKt: +o.speedKt || null,
      visited: new Set((o.visited || []).map(String)), count: 12, mode: ['new', 'fav', 'any'].includes(o.mode) ? o.mode : 'new',
      favCounts: o.favCounts && typeof o.favCounts === 'object' ? o.favCounts : {}, atc, preferAtc: !!o.preferAtc, events: events || new Map()
    });
    // Météo réelle des candidats : on garde de préférence les terrains qui publient un METAR.
    let wx = {};
    try {
      const ids = [from.icao, ...r.list.map(c => c.icao)].join(',');
      const res = await d.fetch(`https://aviationweather.gov/api/data/metar?ids=${encodeURIComponent(ids)}&format=json`);
      (res.ok ? await res.json() : []).forEach(m => { wx[m.icaoId] = { raw: m.rawOb, cat: m.fltCat || null, wdir: m.wdir, wspd: m.wspd, wgst: m.wgst || null }; });
    } catch (e) { wx = {}; }
    const withWx = r.list.filter(c => wx[c.icao] || c.event); // un event passe même sans METAR
    const list = pickDiverse(withWx.length >= 3 ? withWx : r.list, 3).map(c => ({ ...c, wx: wx[c.icao] || null }));
    return { ok: true, from: { icao: from.icao, name: from.name, wx: wx[from.icao] || null }, targetNm: r.targetNm, list, atcCount: atc.size, eventsCount: events ? events.size : null };
  }
  return { countries, suggest: flySuggest };
}

module.exports = { parseAirports, createFlyData };
