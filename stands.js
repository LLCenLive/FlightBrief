/* =========================================================
   FlightBrief — trouver un parking (v2.3)
   ---------------------------------------------------------
   Source : X-Plane Scenery Gateway (base communautaire publique). Le fichier apt.dat de chaque
   aéroport décrit les postes : ligne 1300 = position et type, ligne 1301 = taille OACI (A à F),
   usage (airline, cargo…) et codes OACI des compagnies qui l'utilisent dans la réalité.
   ========================================================= */
const fs = require('fs');
const path = require('path');
const { unzip } = require('./zip');

const API = 'https://gateway.x-plane.com/apiv1';
const CACHE_MS = 30 * 86400000;

// Lettre OACI d'envergure : A < 15 m, B < 24, C < 36, D < 52, E < 65, F < 80.
const TYPES = {
  A: 'C150 C152 C162 C172 C72R C177 C182 C82R C206 C210 SR20 SR22 S22T DA40 DA42 DA62 DR40 DV20 P28A P28R PA34 PA44 PA46 BE33 BE35 BE36 BE58 M20P M20T TBM7 TBM8 TBM9 C510 SF50 E50P AA5 RV7 RV10 TB20',
  B: 'BE20 B350 BE9L BE99 B190 PC12 PC24 C208 C25A C25B C25C C25M C550 C560 C56X C68A C700 E55P LJ35 LJ45 LJ60 H25B DHC6 CRJ1 CRJ2 CRJ7 E135 E145 E45X JS31 JS41 D328 SW4 L410 F2TH FA50 CL30 CL35 CL60 GLF2 DHC2 DHC3 PC6T AN28',
  C: 'A318 A319 A320 A321 A19N A20N A21N B731 B732 B733 B734 B735 B736 B737 B738 B739 B37M B38M B39M B3XM B712 B721 B722 BCS1 BCS3 E170 E175 E75L E75S E190 E195 E290 E295 CRJ9 CRJX AT43 AT45 AT46 AT72 AT75 AT76 DH8A DH8B DH8C DH8D MD81 MD82 MD83 MD87 MD88 MD90 DC93 DC95 F70 F100 B461 B462 B463 RJ70 RJ85 RJ1H SB20 SF34 F27 F50 FA7X FA8X GLF4 GLF5 GLF6 GLEX GL5T GL7T C919 SU95 T154 DC3 AN24 AN26 CONC',
  D: 'B752 B753 B762 B763 B764 A306 A30B A310 MD11 DC10 L101 C130 C30J A400 C17 DC85 DC86 DC87 B703 IL76 IL62',
  E: 'A332 A333 A337 A338 A339 A342 A343 A345 A346 A359 A35K B741 B742 B743 B744 B74S B74R B772 B77L B773 B77W B778 B779 B788 B789 B78X IL96',
  F: 'A388 B748 A225 A124 C5M'
};
const CODE_BY_TYPE = {};
Object.entries(TYPES).forEach(([code, list]) => list.split(' ').forEach(t => { CODE_BY_TYPE[t] = code; }));
const CODE_BY_CATEGORY = { light: 'A', medium: 'C', heavy: 'E', jumbo: 'F' }; // catégories du Hangar
const standCode = (type, category) => CODE_BY_TYPE[String(type || '').trim().toUpperCase()] || CODE_BY_CATEGORY[category] || null;

function parseStands(text) {
  const out = [];
  let cur = null;
  for (const line of String(text).split(/\r?\n/)) {
    const p = line.trim().split(/\s+/);
    if (p[0] === '1300') {
      const lat = +p[1], lon = +p[2];
      cur = Number.isFinite(lat) && Number.isFinite(lon) ? { name: p.slice(6).join(' '), lat, lon, hdg: Math.round(((+p[3] || 0) + 360) % 360), kind: p[4], size: null, use: null, airlines: [] } : null;
      if (cur) out.push(cur);
    } else if (p[0] === '1301' && cur) {
      cur.size = /^[A-F]$/.test(p[1]) ? p[1] : null;
      cur.use = p[2] || null;
      cur.airlines = p.slice(3).join(' ').toUpperCase().split(/[\s,]+/).filter(a => /^[A-Z]{3}$/.test(a));
      cur = null;
    }
  }
  return out.filter(s => s.name && s.kind !== 'hangar' && s.use !== 'military');
}

// Rang d'un poste (plus petit = mieux), ou null si l'avion n'y tient pas.
function rankStand(s, code, airline) {
  if (!s.size || s.size < code) return null;
  const mine = !!airline && s.airlines.includes(airline);
  const over = s.size.charCodeAt(0) - code.charCodeAt(0); // poste plus grand que nécessaire
  const use = mine ? 0 : code === 'A' ? (s.use === 'general_aviation' ? 0 : 1) : ({ airline: 0, cargo: 2 }[s.use] ?? 3);
  return (mine ? 0 : 100) + use * 10 + over + (s.kind === 'gate' || code === 'A' ? 0 : 5);
}
function pickStands(stands, code, airline) {
  return stands.map(s => ({ ...s, match: !!airline && s.airlines.includes(airline), rank: rankStand(s, code, airline) }))
    .filter(s => s.rank != null)
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, 'fr', { numeric: true }));
}

async function getJson(fetchFn, url) {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(45000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}
async function download(fetchFn, icao) {
  const a = await getJson(fetchFn, `${API}/airport/${icao}`);
  const id = a && a.airport && a.airport.recommendedSceneryId;
  if (!id) return [];
  const s = await getJson(fetchFn, `${API}/scenery/${+id}`);
  const blob = s && s.scenery && s.scenery.masterZipBlob;
  const dat = blob && unzip(Buffer.from(blob, 'base64'), n => n.toLowerCase() === icao.toLowerCase() + '.dat');
  return dat ? parseStands(dat.toString('utf-8')) : [];
}
async function loadStands(fetchFn, cacheDir, icao) {
  const file = path.join(cacheDir, icao + '.json');
  let cached = null;
  try { cached = JSON.parse(fs.readFileSync(file, 'utf-8')); } catch (e) { /* pas encore en cache */ }
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.stands;
  try {
    const stands = await download(fetchFn, icao);
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ at: Date.now(), stands }));
    return stands;
  } catch (e) {
    if (cached) return cached.stands; // hors ligne : mieux vaut une liste ancienne que rien
    throw e;
  }
}

async function findStands(fetchFn, cacheDir, o) {
  const icao = String((o && o.icao) || '').trim().toUpperCase();
  const airline = String((o && o.airline) || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{3,7}$/.test(icao)) return { ok: false, error: "Entre le code OACI de l'aéroport." };
  if (airline && !/^[A-Z]{3}$/.test(airline)) return { ok: false, error: 'La compagnie se note avec son code OACI à 3 lettres (AFR, BAW, DLH…).' };
  const code = standCode(o.type, o.category);
  if (!code) return { ok: false, error: "Type d'avion inconnu : choisis une catégorie dans la liste." };
  let stands;
  try { stands = await loadStands(fetchFn, cacheDir, icao); }
  catch (e) { return { ok: false, error: 'Base des parkings injoignable : ' + (e.message || e) }; }
  if (!stands.length) return { ok: false, error: `Aucun parking répertorié pour ${icao}.` };
  return { ok: true, icao, airline, code, total: stands.length, list: pickStands(stands, code, airline) };
}

// Poste où l'avion est garé : le plus proche à moins de 50 m, sinon rien.
async function nearestStand(fetchFn, cacheDir, o) {
  const icao = String((o && o.icao) || '').trim().toUpperCase(), { lat, lon } = o || {};
  if (!/^[A-Z0-9]{3,7}$/.test(icao) || !Number.isFinite(lat) || !Number.isFinite(lon)) return { ok: false };
  let stands;
  try { stands = await loadStands(fetchFn, cacheDir, icao); } catch (e) { return { ok: false }; }
  const m = s => Math.hypot(s.lat - lat, (s.lon - lon) * Math.cos(lat * Math.PI / 180)) * 111320;
  const best = stands.reduce((a, s) => !a || m(s) < m(a) ? s : a, null);
  return { ok: true, name: best && m(best) < 50 ? best.name : null };
}

module.exports = { nearestStand, findStands, parseStands, pickStands, standCode };
