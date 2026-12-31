const { EventEmitter } = require('events');
const path = require('path');
const fs = require('fs');

let nodeSimconnect = null;
function loadSimconnect() {
  if (nodeSimconnect) return nodeSimconnect;
  nodeSimconnect = require('node-simconnect');
  return nodeSimconnect;
}

const DEF_ID = 1;
const REQ_ID = 1;

const VARS = [
  { name: 'PLANE LATITUDE', unit: 'degrees', key: 'lat' },
  { name: 'PLANE LONGITUDE', unit: 'degrees', key: 'lon' },
  // INDICATED ALTITUDE (et non PLANE ALTITUDE) : c'est la valeur lue sur l'altimètre du
  // cockpit, calée sur le calage altimétrique (QNH/Kohlsman) réglé par le pilote. PLANE
  // ALTITUDE est l'altitude vraie (MSL géométrique), indépendante de ce calage — d'où le
  // décalage rapporté entre le panneau de bord et le tracker dès que le QNH réglé n'est
  // pas exactement la pression locale (ex. calage 1013 laissé par erreur, ou pas remis à
  // jour en croisière).
  { name: 'INDICATED ALTITUDE', unit: 'feet', key: 'altFt' },
  { name: 'AIRSPEED INDICATED', unit: 'knots', key: 'iasKt' },
  { name: 'GROUND VELOCITY', unit: 'knots', key: 'gsKt' },
  { name: 'VERTICAL SPEED', unit: 'feet per minute', key: 'vsFpm' },
  { name: 'PLANE HEADING DEGREES TRUE', unit: 'degrees', key: 'headingDeg' },
  // Angle d'inclinaison (roulis) et d'assiette (tangage), utilisés pour évaluer la
  // qualité des virages (voir suivi de virage plus bas). Attention au signe SimConnect :
  // à vérifier en vol réel selon l'appareil (convention pas toujours cohérente entre
  // avions/add-ons) ; seule la valeur absolue du roulis est utilisée ci-dessous.
  { name: 'PLANE BANK DEGREES', unit: 'degrees', key: 'bankDeg' },
  { name: 'PLANE PITCH DEGREES', unit: 'degrees', key: 'pitchDeg' },
  { name: 'SIM ON GROUND', unit: 'bool', key: 'onGround' },
  { name: 'FUEL TOTAL QUANTITY WEIGHT', unit: 'pounds', key: 'fuelLbs' },
  { name: 'COM ACTIVE FREQUENCY:1', unit: 'MHz', key: 'comFreqMhz' },
  { name: 'TITLE', unit: null, key: 'title', string: true }
];

// v1.5 — Flux RAPIDE (~10 Hz), dans une définition SimConnect SÉPARÉE : si l'une de ces
// variables est refusée par une version du simulateur, seule cette définition tombe — la
// télémétrie principale ci-dessus continue d'arriver normalement (voir handle.on('exception')).
// Sert à mesurer l'atterrissage précisément : vitesse verticale exacte au toucher
// (PLANE TOUCHDOWN NORMAL VELOCITY, mémorisée par le simu à l'impact), pic de facteur de
// charge (G FORCE), vent au moment du toucher, et hauteur sol (paris Twitch, approche 3D).
const DEF_ID_FAST = 2;
const REQ_ID_FAST = 2;
const FAST_VARS = [
  { name: 'VERTICAL SPEED', unit: 'feet per minute', key: 'vs' },
  { name: 'G FORCE', unit: 'GForce', key: 'g' },
  { name: 'PLANE TOUCHDOWN NORMAL VELOCITY', unit: 'feet per second', key: 'tdv' },
  { name: 'AMBIENT WIND DIRECTION', unit: 'degrees', key: 'windDir' },
  { name: 'AMBIENT WIND VELOCITY', unit: 'knots', key: 'windKt' },
  { name: 'PLANE ALT ABOVE GROUND', unit: 'feet', key: 'agl' },
  { name: 'SIM ON GROUND', unit: 'bool', key: 'onGround' },
  // v2.1 — attitude au toucher : assiette (SimConnect : négatif = nez haut) et angle de crabe
  // (dérive entre l'axe de l'avion et sa trajectoire, d'après la vitesse dans le repère avion).
  { name: 'PLANE PITCH DEGREES', unit: 'degrees', key: 'pitch' },
  { name: 'VELOCITY BODY X', unit: 'feet per second', key: 'vbx' },
  { name: 'VELOCITY BODY Z', unit: 'feet per second', key: 'vbz' }
];

// v2.1 — Assiette (nez haut = positif) et angle de crabe (° ; positif = trajectoire à droite du nez).
function attitudeFromFast(s) {
  if (!s) return {};
  const out = {};
  if (Number.isFinite(s.pitch)) out.pitchDeg = Math.round(-s.pitch * 10) / 10;
  if (Number.isFinite(s.vbx) && Number.isFinite(s.vbz) && Math.hypot(s.vbx, s.vbz) > 10) {
    out.crabDeg = Math.round(Math.atan2(s.vbx, s.vbz) * 180 / Math.PI * 10) / 10;
  }
  return out;
}
// Repli 1 Hz : crabe = cap vrai − route sol estimée entre les deux derniers points enregistrés.
function crabFromPath(prev, td) {
  if (!prev || !td || td.hdg == null || prev.lat == null) return null;
  const toR = d => d * Math.PI / 180;
  const dLon = toR(td.lon - prev.lon);
  const y = Math.sin(dLon) * Math.cos(toR(td.lat));
  const x = Math.cos(toR(prev.lat)) * Math.sin(toR(td.lat)) - Math.sin(toR(prev.lat)) * Math.cos(toR(td.lat)) * Math.cos(dLon);
  if (Math.hypot(x, y) < 1e-9) return null;
  const trk = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  let d = ((trk - td.hdg + 540) % 360) - 180;
  return Math.abs(d) > 45 ? null : Math.round(d * 10) / 10;
}
// v1.7 — Systèmes de l'avion (1 Hz), dans une 3e définition SimConnect : alimentent le
// copilote vocal. Variables « standard » du simulateur : la plupart
// des avions les tiennent à jour ; certains add-ons très poussés (Fenix, PMDG…) passent par
// leurs propres variables : le rappel correspondant reste alors muet.
// Une variable refusée par le simu est retirée et la définition reconstruite sans elle.
const DEF_ID_SYS = 3;
const REQ_ID_SYS = 3;
const SYS_VARS = [
  { name: 'ELECTRICAL MASTER BATTERY', unit: 'bool', key: 'battery' },
  { name: 'BRAKE PARKING POSITION', unit: 'bool', key: 'parkBrake' },
  { name: 'GEAR HANDLE POSITION', unit: 'bool', key: 'gearDown' },
  { name: 'FLAPS HANDLE INDEX', unit: 'number', key: 'flapsIdx' },
  { name: 'LIGHT BEACON', unit: 'bool', key: 'beacon' },
  { name: 'LIGHT NAV', unit: 'bool', key: 'navLight' },
  { name: 'LIGHT STROBE', unit: 'bool', key: 'strobe' },
  { name: 'LIGHT LANDING', unit: 'bool', key: 'landingLight' },
  { name: 'LIGHT TAXI', unit: 'bool', key: 'taxiLight' },
  { name: 'GENERAL ENG COMBUSTION:1', unit: 'bool', key: 'eng1' },
  { name: 'NUMBER OF ENGINES', unit: 'number', key: 'engines' },
  { name: 'ENGINE TYPE', unit: 'enum', key: 'engType' },
  { name: 'KOHLSMAN SETTING MB', unit: 'millibars', key: 'baroMb' },
  { name: 'SPOILERS ARMED', unit: 'bool', key: 'spoilersArmed' },
  { name: 'AUTOPILOT MASTER', unit: 'bool', key: 'apMaster' },
  { name: 'CABIN SEATBELTS ALERT SWITCH', unit: 'bool', key: 'seatbelts' },
  { name: 'TRANSPONDER STATE:1', unit: 'number', key: 'xpdrState' },
  // v2.6 — heure UTC du simulateur (secondes depuis minuit) et accélération du temps
  { name: 'ZULU TIME', unit: 'seconds', key: 'zuluSec' },
  { name: 'SIMULATION RATE', unit: 'number', key: 'simRate' }
];
const FAST_BUFFER_MS = 9000;          // historique gardé en mémoire (glissant)
const TOUCHDOWN_FINALIZE_MS = 3000;   // délai avant de figer les mesures du toucher (pic de G + rebond éventuel)
const APPROACH_SAMPLE_MS = 1000;      // échantillonnage du trajet resserré sous 2 500 ft sol en descente (approche 3D)
const APPROACH_SAMPLE_AGL_FT = 2500;
// v2.2 : même finesse au décollage (course au décollage + montée initiale) pour le rejeu 3D du départ.
const DEPARTURE_SAMPLE_MAX_MS = 4 * 60000; // au plus 4 min après le début de la course au décollage
const TAKEOFF_ROLL_GS_KT = 25;             // au sol, au-delà : course au décollage, un point par seconde

// Composantes du vent par rapport à un cap (piste ou avion) : + = vent de face / venant de droite.
function windComponents(windDirDeg, windKt, refHdgDeg) {
  if (windDirDeg == null || windKt == null || refHdgDeg == null) return null;
  const a = (windDirDeg - refHdgDeg) * Math.PI / 180;
  return { headwindKt: Math.round(windKt * Math.cos(a)), crosswindKt: Math.round(windKt * Math.sin(a)) };
}

const AIRBORNE_SPEED_KT = 40;    // GS au-dessus duquel on considère l'avion en l'air même si le capteur onGround retarde
const STOPPED_GS_KT = 3;          // en dessous, on considère l'avion à l'arrêt (parqué)
const MIN_FLIGHT_MIN = 2;         // durée minimale en vol pour enregistrer un vol
const PARKED_TIMEOUT_MS = 25000;  // sans infos systèmes : temps immobile après roulage avant de considérer le vol terminé
// v1.8 — Fin de vol « intelligente » (variables systèmes lues pour le copilote) : le vol se
// clôture quand l'avion est immobile ET moteurs coupés, pas au premier arrêt au point d'attente
// ou dans une file de roulage. Filets de sécurité si les moteurs restent allumés.
const SHUTDOWN_CONFIRM_MS = 5000;        // immobile + moteurs coupés depuis 5 s
const PARKBRAKE_TIMEOUT_MS = 3 * 60000;  // immobile + frein de parc serré depuis 3 min (moteurs allumés)
const STATIONARY_MAX_MS = 10 * 60000;    // immobile depuis 10 min, quoi qu'il arrive
// Juste après le décollage, le capteur SIM ON GROUND peut repasser brièvement à vrai (train qui
// finit de se rétracter, rebond de suspension à la rotation) sans que l'avion touche vraiment le
// sol. Sous ce délai, un contact au sol est ignoré comme bruit capteur plutôt que traité comme un
// atterrissage — sinon il pollue le taux d'atterrissage/zone de toucher de tout le vol (voir le
// mécanisme "premier impact conservé" utilisé pour gérer les rebonds réels à l'atterrissage).
// v2.6 : un contact plus précoce compte quand même si l'avion est vraiment monté (retour immédiat).
const MIN_AIRBORNE_BEFORE_LANDING_MS = 90000;
const REAL_CLIMB_FT = 100;
// v2.6 — Après un contact, un redécollage bref et bas est un rebond ; au-delà, un touch-and-go.
const BOUNCE_MAX_MS = 15000;
const BOUNCE_MAX_FT = 150;
// v2.6 — Remise de gaz : approche passée sous GA_ARM_FT, puis remontée de GA_CLIMB_FT sans contact.
const GA_ARM_FT = 700;
const GA_CLIMB_FT = 400;
const GA_AIRPORT_NM = 4;
// v2.6 — Liaison avec le simulateur perdue en vol : le vol est gardé ce temps-là.
const RESUME_MAX_MS = 30 * 60000;
const AIR_SAMPLE_MS = 5000;       // fréquence d'échantillonnage du trajet en vol
const GROUND_SAMPLE_MS = 6000;    // fréquence d'échantillonnage au roulage

// Seuils de segmentation des phases (heuristique, cf. computePhases)
const INITIAL_CLIMB_AGL_FT = 1500;
const INITIAL_CLIMB_MAX_SEC = 12 * 60;
const FINAL_APPROACH_AGL_FT = 500;
const FINAL_APPROACH_MAX_SEC = 4 * 60;
const APPROACH_AGL_FT = 3000;
const APPROACH_MAX_SEC = 25 * 60;
const VS_THRESHOLD_FPM = 300;

// Détection des virages à partir de l'angle de roulis (bank). Un virage commence dès que
// |bank| dépasse TURN_BANK_THRESHOLD_DEG et se termine quand il repasse en dessous. Les seuils
// "serré"/"engagé" sont des repères génériques (vol de ligne/GA normal), à ajuster selon le
// type d'appareil si besoin (un avion de voltige tolère bien plus que 45°).
const TURN_BANK_THRESHOLD_DEG = 5;
const STEEP_TURN_BANK_DEG = 30;    // au-delà : virage serré, à surveiller
const AGGRESSIVE_TURN_BANK_DEG = 45; // au-delà : franchement inhabituel hors voltige

function haversineNm(lat1, lon1, lat2, lon2) {
  const R = 3440.065; // rayon terrestre en NM
  const toRad = d => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function headingDiff(a, b) {
  let d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

// Emplacements possibles des fichiers de données (airports.json, runways.json) : l'appli
// les cherche à plusieurs endroits plutôt que d'échouer si l'arborescence locale diffère
// (ex. dossier data/ à la racine du projet dans d'anciennes versions, ou ressources
// externes à côté de l'exécutable installé).
function findDataFile(name, rendererDir) {
  const res = process.resourcesPath || '';
  const candidates = [
    rendererDir && path.join(rendererDir, 'data', name),
    path.join(__dirname, 'renderer', 'data', name),
    path.join(__dirname, 'data', name),
    res && path.join(res, 'data', name),
    res && path.join(res, 'renderer', 'data', name),
    res && path.join(res, 'app.asar.unpacked', 'renderer', 'data', name)
  ].filter(Boolean);
  for (const p of candidates) { try { if (fs.existsSync(p)) return p; } catch (e) { /* suivant */ } }
  return candidates[0];
}

let airportIndex = null;
// Normalise airports.json en tableau [icao, nom, lat, lon, alt] quel que soit son format
// (tableau de tableaux, tableau d'objets, objet indexé par OACI). Un index vide n'est pas
// mémorisé : il sera relu au prochain appel.
function loadAirports(rendererDir) {
  if (airportIndex && airportIndex.length) return airportIndex;
  let list = [];
  try {
    const raw = JSON.parse(fs.readFileSync(findDataFile('airports.json', rendererDir), 'utf-8'));
    const entries = Array.isArray(raw) ? raw.map(e => [null, e]) : Object.entries(raw || {});
    for (const [key, e] of entries) {
      if (Array.isArray(e)) { if (Number.isFinite(+e[2]) && Number.isFinite(+e[3])) list.push([e[0], e[1], +e[2], +e[3], e[4]]); continue; }
      if (!e || typeof e !== 'object') continue;
      const icao = e.icao || e.ident || e.gps_code || e.id || key;
      const lat = +(e.lat ?? e.latitude ?? e.latitude_deg), lon = +(e.lon ?? e.lng ?? e.longitude ?? e.longitude_deg);
      if (icao && Number.isFinite(lat) && Number.isFinite(lon)) list.push([icao, e.name || '', lat, lon, e.elevFt ?? e.elevation_ft ?? null]);
    }
  } catch (e) { list = []; }
  airportIndex = list;
  if (list.length) airportGrid = null; // (re)construit sur la nouvelle liste
  return airportIndex;
}
let runwayIndex = null;
function loadRunways(rendererDir) {
  if (runwayIndex) return runwayIndex;
  try {
    runwayIndex = JSON.parse(fs.readFileSync(findDataFile('runways.json', rendererDir), 'utf-8'));
  } catch (e) { runwayIndex = {}; }
  return runwayIndex;
}

// Index spatial en grille (cellules de 1° x 1°) pour éviter de rebalayer tout le jeu
// d'aéroports (72k+ entrées depuis le passage au jeu complet OurAirports) à chaque
// appel de nearestAirport, qui est déclenché plusieurs fois par minute pendant le
// suivi de vol en direct.
let airportGrid = null;
function buildAirportGrid(list) {
  const grid = new Map();
  for (const entry of list) {
    const lat = entry[2], lon = entry[3];
    const key = Math.floor(lat) + '_' + Math.floor(lon);
    let cell = grid.get(key);
    if (!cell) { cell = []; grid.set(key, cell); }
    cell.push(entry);
  }
  return grid;
}

function nearestAirport(lat, lon, rendererDir) {
  const list = loadAirports(rendererDir);
  if (!list.length) return null;
  if (!airportGrid) airportGrid = buildAirportGrid(list);

  const cellLat = Math.floor(lat), cellLon = Math.floor(lon);
  let best = null, bestDist = Infinity;

  // Recherche par anneaux concentriques de cellules autour du point, du plus proche
  // au plus loin, jusqu'à être sûr qu'aucune cellule non explorée ne peut contenir un
  // aéroport plus proche que le meilleur candidat déjà trouvé (marge ~55 Nm/degré,
  // volontairement pessimiste pour rester correct près des pôles).
  for (let radius = 0; radius <= 20; radius++) {
    for (let dLat = -radius; dLat <= radius; dLat++) {
      for (let dLon = -radius; dLon <= radius; dLon++) {
        if (Math.max(Math.abs(dLat), Math.abs(dLon)) !== radius) continue; // anneau courant seulement
        const cell = airportGrid.get((cellLat + dLat) + '_' + (cellLon + dLon));
        if (!cell) continue;
        for (const [icao, name, alat, alon, elevFt] of cell) {
          const d = haversineNm(lat, lon, alat, alon);
          if (d < bestDist) { bestDist = d; best = { icao, name, distanceNm: Math.round(d * 10) / 10, elevFt: elevFt ?? null }; }
        }
      }
    }
    if (best && bestDist < radius * 55) break;
  }
  return best;
}

// Projette le point de toucher des roues sur la piste la plus probable de l'aéroport
// d'arrivée et calcule la distance depuis le seuil ainsi que l'écart latéral par rapport
// à l'axe.
//
// Choix de la piste : le cap seul ne suffit PAS. Des pistes parallèles (34L / 34C / 34R,
// 27L / 27R…) ont exactement le même QFU dans la base OurAirports : avant, la première de
// la liste gagnait, et un atterrissage parfait sur 34R était mesuré « à 300 m à droite »
// de 34C. Désormais chaque seuil compatible avec le cap est évalué GÉOMÉTRIQUEMENT et on
// garde celui dont l'axe passe le plus près du point de toucher, en pénalisant un toucher
// hors de la longueur de piste et, à peine, l'écart de cap.
const RUNWAY_HDG_TOLERANCE_DEG = 45;
function runwayGeometry(c, touchdownPoint) {
  const mPerDegLat = 111320;
  const cosLat = Math.cos(c.thresholdLat * Math.PI / 180);
  const toXY = (lat, lon) => ({ x: (lon - c.thresholdLon) * mPerDegLat * cosLat, y: (lat - c.thresholdLat) * mPerDegLat });
  const opp = toXY(c.oppositeLat, c.oppositeLon);
  const tdz = toXY(touchdownPoint.lat, touchdownPoint.lon);
  const rwyLenM = Math.hypot(opp.x, opp.y) || 1;
  const ux = opp.x / rwyLenM, uy = opp.y / rwyLenM; // vecteur unitaire seuil -> extrémité opposée
  return {
    rwyLenM,
    alongM: tdz.x * ux + tdz.y * uy,   // distance depuis le seuil, projetée sur l'axe
    lateralM: tdz.x * uy - tdz.y * ux  // écart perpendiculaire (signé, + = à droite)
  };
}
function computeTouchdownZone(touchdownPoint, arrIcao, rendererDir) {
  if (!arrIcao || !touchdownPoint) return null;
  const runways = loadRunways(rendererDir)[arrIcao];
  if (!runways || !runways.length) return null;

  let best = null;
  for (const rwy of runways) {
    if (rwy.leHdg == null || rwy.heHdg == null) continue;
    if (rwy.leLat == null || rwy.heLat == null) continue;
    const candidates = [
      { thresholdIdent: rwy.le, thresholdLat: rwy.leLat, thresholdLon: rwy.leLon, thresholdHdg: rwy.leHdg,
        oppositeLat: rwy.heLat, oppositeLon: rwy.heLon, oppositeIdent: rwy.he },
      { thresholdIdent: rwy.he, thresholdLat: rwy.heLat, thresholdLon: rwy.heLon, thresholdHdg: rwy.heHdg,
        oppositeLat: rwy.leLat, oppositeLon: rwy.leLon, oppositeIdent: rwy.le }
    ];
    for (const c of candidates) {
      const diff = touchdownPoint.hdg != null ? headingDiff(touchdownPoint.hdg, c.thresholdHdg) : 0;
      if (diff > RUNWAY_HDG_TOLERANCE_DEG) continue; // sens opposé / piste sécante
      const g = runwayGeometry(c, touchdownPoint);
      // Hors de la piste dans le sens de la longueur (avant le seuil ou après l'extrémité) :
      // pénalité proportionnelle, 150 m de marge avant le seuil (seuil décalé, toucher court).
      const outside = g.alongM < -150 ? (-150 - g.alongM) : g.alongM > g.rwyLenM ? (g.alongM - g.rwyLenM) : 0;
      const score = Math.abs(g.lateralM) + outside + diff * 3;
      if (!best || score < best.score) best = { ...c, ...g, diff, rwy, score };
    }
  }
  if (!best) return null; // aucune piste plausible
  // Toucher nettement avant le seuil ou après le bout : mauvaise piste ou base incomplète, la position n'est pas notée.
  const uncertain = best.alongM < -150 || best.alongM > best.rwyLenM + 30;

  const lengthFt = best.rwy.lengthFt || Math.round(best.rwyLenM * 3.28084);
  const distanceFromThresholdFt = Math.round(best.alongM * 3.28084);
  const lateralOffsetFt = Math.round(best.lateralM * 3.28084);

  return {
    runway: `${best.thresholdIdent}${best.oppositeIdent ? '/' + best.oppositeIdent : ''}`,
    // v1.5 : géométrie complète de la piste, pour l'approche rejouée en 3D et le vent traversier.
    thresholdIdent: best.thresholdIdent,
    thresholdLat: best.thresholdLat, thresholdLon: best.thresholdLon,
    oppositeLat: best.oppositeLat, oppositeLon: best.oppositeLon,
    runwayHdg: best.thresholdHdg,
    widthFt: best.rwy.widthFt || null,
    lengthFt,
    distanceFromThresholdFt: Math.max(0, Math.min(distanceFromThresholdFt, lengthFt)),
    percentAlongRunway: Math.round(Math.max(0, Math.min(100, (distanceFromThresholdFt / lengthFt) * 100))),
    lateralOffsetFt: Math.abs(lateralOffsetFt),
    side: lateralOffsetFt >= 0 ? 'droite' : 'gauche',
    headingMatchDeg: Math.round(best.diff),
    ...(uncertain ? { uncertain } : {})
  };
}

// v2.2 — Décollage : piste de départ (repérée au point « liftoff », pris en pleine course au
// décollage, donc sur la piste) et point où les roues ont quitté le sol (distance depuis le
// seuil, vitesse, assiette). Sert au rejeu 3D du départ et au récap du logbook.
function computeTakeoff(fullPath, depIcao, rendererDir) {
  if (!Array.isArray(fullPath)) return null;
  const li = fullPath.findIndex(p => p && p.phase === 'liftoff');
  if (li < 0) return null;
  const roll = fullPath[li];
  let off = null;
  for (let i = li; i < fullPath.length; i++) { if (fullPath[i] && fullPath[i].wheelsOff) { off = fullPath[i]; break; } }
  if (!off) off = roll.onGround === false ? roll : (fullPath.slice(li + 1).find(p => p && p.phase === 'air' && p.onGround === false) || null);
  let zone = null;
  try { zone = depIcao ? computeTouchdownZone(roll, depIcao, rendererDir) : null; } catch (e) { zone = null; }
  const out = { lat: roll.lat, lon: roll.lon, hdg: roll.hdg, ts: roll.ts, zone };
  if (off) {
    Object.assign(out, {
      liftoffLat: off.lat, liftoffLon: off.lon, liftoffTs: off.ts,
      liftoffIasKt: off.iasKt != null ? off.iasKt : null,
      liftoffPitchDeg: Number.isFinite(off.pitchDeg) ? -off.pitchDeg : null, // SimConnect : négatif = nez haut
      exact: !!off.wheelsOff
    });
    if (zone && zone.thresholdLat != null) {
      const g = runwayGeometry(zone, off);
      const lenFt = zone.lengthFt || Math.round(g.rwyLenM * 3.28084);
      const distFt = Math.round(g.alongM * 3.28084);
      out.liftoffDistFt = Math.max(0, distFt);
      out.liftoffPct = Math.round(Math.max(0, Math.min(100, (distFt / lenFt) * 100)));
    }
  }
  return out;
}

// Segmente après-coup un trajet en vol (points tagués 'liftoff'/'air'/'touchdown')
// en phases aéronautiques standard, avec un résumé par segment.
function computePhases(fullPath, depElevFt, arrElevFt) {
  const airPts = fullPath.filter(p => p.phase === 'liftoff' || p.phase === 'air' || p.phase === 'touchdown');
  if (airPts.length < 2) return [];

  const liftoffTs = airPts[0].ts;
  const touchdownTs = airPts[airPts.length - 1].ts;
  const depElev = depElevFt != null ? depElevFt : airPts[0].altFt;
  const arrElev = arrElevFt != null ? arrElevFt : airPts[airPts.length - 1].altFt;

  airPts.forEach((p, i) => {
    if (p.phase === 'liftoff' || p.phase === 'touchdown') return; // déjà tagués
    const aglDep = p.altFt - depElev;
    const aglArr = p.altFt - arrElev;
    const sinceLiftoffSec = (p.ts - liftoffTs) / 1000;
    const toTouchdownSec = (touchdownTs - p.ts) / 1000;
    const window = airPts.slice(Math.max(0, i - 2), i + 1);
    const vsAvg = window.reduce((s, w) => s + (w.vsFpm || 0), 0) / window.length;

    if (sinceLiftoffSec <= INITIAL_CLIMB_MAX_SEC && aglDep < INITIAL_CLIMB_AGL_FT) {
      p.subPhase = 'initial_climb';
    } else if (toTouchdownSec <= FINAL_APPROACH_MAX_SEC && aglArr < FINAL_APPROACH_AGL_FT) {
      p.subPhase = 'final_approach';
    } else if (toTouchdownSec <= APPROACH_MAX_SEC && aglArr < APPROACH_AGL_FT) {
      p.subPhase = 'approach';
    } else if (vsAvg > VS_THRESHOLD_FPM) {
      p.subPhase = 'climb';
    } else if (vsAvg < -VS_THRESHOLD_FPM) {
      p.subPhase = 'descent';
    } else {
      p.subPhase = 'cruise';
    }
  });
  airPts[0].subPhase = 'liftoff';
  airPts[airPts.length - 1].subPhase = 'touchdown';

  // Regroupe aussi les segments de roulage déjà tagués dans le chemin complet
  fullPath.forEach(p => { if (!p.subPhase) p.subPhase = p.phase === 'taxi_out' ? 'taxi_out' : p.phase === 'taxi_in' ? 'taxi_in' : p.subPhase; });

  return segmentPath(fullPath);
}

// Distance entre deux points du trajet ; un saut de position (téléportation) ne compte pas.
const legNm = (a, b) => (b.jump ? 0 : haversineNm(a.lat, a.lon, b.lat, b.lon));

// Ajoute un point tagué (subPhase/phase) aux segments contigus. Partagé par computePhases
// (vol terminé) et LivePhases (vol en cours), pour garder la même mise en forme.
function segAdd(segs, p) {
  const ph = p.subPhase || p.phase;
  const last = segs[segs.length - 1];
  if (last && last.phase === ph) {
    last.nm += legNm(last.last, p);
    last.endTs = p.ts; last.last = p;
    last.pausedMs += p.pausedMs || 0;
    last.maxAltFt = Math.max(last.maxAltFt, p.altFt);
    last.minAltFt = Math.min(last.minAltFt, p.altFt);
    last.maxIasKt = Math.max(last.maxIasKt, p.iasKt || 0);
    last.iasSum += p.iasKt || 0; last.n++;
  } else {
    segs.push({ phase: ph, startTs: p.ts, endTs: p.ts, last: p, nm: 0, pausedMs: 0, maxAltFt: p.altFt, minAltFt: p.altFt, maxIasKt: p.iasKt || 0, iasSum: p.iasKt || 0, n: 1 });
  }
}
const segSummary = segs => segs.map(s => ({
  phase: s.phase,
  durationSec: Math.max(0, Math.round((s.endTs - s.startTs - s.pausedMs) / 1000)),
  distanceNm: Math.round(s.nm * 10) / 10,
  maxAltFt: Math.round(s.maxAltFt),
  minAltFt: Math.round(s.minAltFt),
  avgIasKt: Math.round(s.iasSum / s.n),
  maxIasKt: Math.round(s.maxIasKt)
}));
function segmentPath(fullPath) {
  const segs = [];
  for (const p of fullPath) segAdd(segs, p);
  return segSummary(segs);
}

// Phases approximatives du trajet EN COURS. Contrairement à computePhases (vol terminé), on
// ne connaît ni l'arrivée ni l'heure du toucher : la classification se base sur l'altitude
// par rapport à l'aéroport le plus proche et sur la tendance récente du variomètre.
// v2.6 : chaque point est classé UNE fois, à son arrivée. Avant, tout le trajet était
// recopié et reclassé à chaque point : le coût grandissait avec la durée du vol.
class LivePhases {
  constructor(depElevFt, rendererDir) {
    this.dir = rendererDir;
    this.depElev = depElevFt != null ? depElevFt : null;
    this.points = [];      // copies taguées (subPhase)
    this.segs = [];
    this.distanceNm = 0;   // en vol uniquement (hors roulage)
    this.lastAir = null; this.liftoffTs = null; this.airN = 0; this.vs = []; this.nearElev = null;
  }
  add(raw) {
    const p = { ...raw };
    if (p.phase === 'liftoff' || p.phase === 'air' || p.phase === 'touchdown') {
      if (this.lastAir) this.distanceNm += legNm(this.lastAir, p);
      this.lastAir = p;
    }
    if (p.phase === 'liftoff' || p.phase === 'air') p.subPhase = this._classify(p);
    this.points.push(p);
    segAdd(this.segs, p);
  }
  _classify(p) {
    if (this.liftoffTs == null) this.liftoffTs = p.ts;
    if (this.depElev == null) this.depElev = p.altFt;
    this.vs.push(p.vsFpm || 0); if (this.vs.length > 3) this.vs.shift();
    // Aéroport le plus proche : un point sur 4 (recherche coûteuse).
    if (this.airN++ % 4 === 0) {
      const near = nearestAirport(p.lat, p.lon, this.dir);
      this.nearElev = near && near.distanceNm < 40 ? near.elevFt : null;
    }
    if (p.phase === 'liftoff') return 'liftoff';
    const aglDep = p.altFt - this.depElev;
    const aglNear = this.nearElev != null ? p.altFt - this.nearElev : null;
    const vsAvg = this.vs.reduce((a, b) => a + b, 0) / this.vs.length;
    if ((p.ts - this.liftoffTs) / 1000 <= INITIAL_CLIMB_MAX_SEC && aglDep < INITIAL_CLIMB_AGL_FT && vsAvg >= -100) return 'initial_climb';
    if (aglNear != null && aglNear < FINAL_APPROACH_AGL_FT && vsAvg < -100) return 'final_approach';
    if (aglNear != null && aglNear < APPROACH_AGL_FT && vsAvg < -100) return 'approach';
    if (vsAvg > VS_THRESHOLD_FPM) return 'climb';
    if (vsAvg < -VS_THRESHOLD_FPM) return 'descent';
    return 'cruise';
  }
  phases() { return segSummary(this.segs); }
}

class FlightTracker extends EventEmitter {
  constructor(rendererDir, userDataDir) {
    super();
    this._rendererDir = rendererDir;
    // Dossier où sauvegarder une trace de secours du vol en cours, pour ne rien perdre en
    // cas de crash / fermeture inattendue avant l'envoi manuel du PIREP (voir _writeSnapshot).
    this._userDataDir = userDataDir || null;
    this._handle = null;
    this._connected = false;
    this._lastSnapshotAt = 0;
    this._fast = [];            // échantillons du flux rapide, FAST_BUFFER_MS glissants
    this._fastLast = null;      // dernier échantillon rapide reçu
    this._fastFailed = false;   // définition rapide refusée par le simu -> repli sur le flux 1 Hz
    this._fastSendIds = new Set();
    this._resetFlightState();
  }

  _snapshotPath() {
    if (!this._userDataDir) return null;
    return path.join(this._userDataDir, 'pending-flight.json');
  }

  // Écrit sur disque le meilleur résultat connu du vol en cours (ou tout juste terminé).
  // Volontairement silencieux en cas d'échec (jamais laisser une sauvegarde de secours
  // faire planter le tracking réel) — best effort uniquement.
  _writeSnapshot(result, final) {
    const p = this._snapshotPath();
    if (!p) return;
    try {
      // Fichier temporaire puis renommage : une coupure pendant l'écriture n'abîme pas la trace précédente.
      fs.writeFileSync(p + '.tmp', JSON.stringify({ savedAt: Date.now(), final: !!final, result }));
      fs.renameSync(p + '.tmp', p);
    } catch (e) { /* sauvegarde de secours best-effort, on ignore un échec d'écriture */ }
  }

  // Supprime la sauvegarde de secours (vol correctement envoyé au logbook, ou volontairement
  // ignoré par l'utilisateur au redémarrage).
  clearPendingSnapshot() {
    const p = this._snapshotPath();
    if (!p) return;
    try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch (e) { /* rien de plus à faire */ }
  }

  // Relit la sauvegarde de secours si elle existe, pour proposer sa récupération au
  // démarrage de l'appli. Ne supprime rien elle-même — voir clearPendingSnapshot.
  // Vol encore suivi (interface rechargée en vol, par un changement de langue) : rien à récupérer.
  loadPendingSnapshot() {
    if (this._phase !== 'idle' && this._firstMoveTs) return { live: true };
    const p = this._snapshotPath();
    if (!p) return null;
    try {
      if (!fs.existsSync(p)) return null;
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch (e) { return null; }
  }

  _resetFlightState() {
    this._lastSnapshotAt = 0;
    this._simTitle = null; // titre de l'avion dans le simu (associé au Hangar côté renderer)
    this._phase = 'idle'; // idle -> ground (taxi/parqué) -> airborne -> landed (roulage) -> idle
    this._path = [];
    this._start = null;
    this._end = null;
    this._firstMoveTs = null;
    this._hasBeenAirborne = false;
    this._takeoffAt = null;
    this._leftGround = false; // v1.7.1 : l'avion a-t-il réellement quitté le sol depuis le « décollage » ?
    this._touchdownAt = null;
    this._touchdownPoint = null;
    this._maxAltFt = 0;
    this._maxIasKt = 0;
    this._initFuel = null;
    this._lastFuel = null;
    this._lastVs = 0;
    this._landingRate = null;
    // Rebonds de l'atterrissage en cours : le premier impact reste la référence pour
    // landingRate/touchdownPoint/touchdownAt. Un touch-and-go (voir _closeTouchAndGo) archive
    // cet atterrissage dans _landings et le contact suivant devient un nouvel atterrissage.
    this._bounceCount = 0;
    this._landings = [];
    this._goArounds = [];
    this._app = null;        // approche en cours : { minAgl, minAlt }
    this._liftAltFt = null;
    this._lift = null;       // redécollage après contact, pas encore classé : { at, altFt }
    this._airSince = null;   // début du dernier passage en l'air
    this._airMinAlt = null; this._airMaxAlt = null;
    // Horloges : temps réel (Date.now), temps de pause et temps simulé (vitesse accélérée).
    this._last = null;       // dernière mesure : { ts, lat, lon }
    this._parked = null;     // dernier arrêt après l'atterrissage : { lat, lon, fuelLbs }
    this._pausedMs = 0; this._pausedSincePoint = 0;
    this._simExtraMs = 0;    // temps simulé en plus du temps réel
    this._interruptions = [];
    this._jumped = false;
    this._suspended = null;
    clearTimeout(this._suspendTimer);
    this._live = null; this._liveN = 0;
    this._pathGen = (this._pathGen || 0) + 1; // change quand l'interface doit repartir de zéro
    // Virages : voir _trackBank. this._turns accumule chaque virage terminé de ce vol.
    this._inTurn = false;
    this._turnMaxBank = 0;
    this._maxBankDeg = 0;
    this._turns = [];
    this._lastPathTs = 0;
    this._stationarySince = null;
    this._liveDepGuess = null; // aéroport de départ deviné, mis en cache dès le 1er point du trajet
    this._lastProgressTs = 0;
    // v1.5 — mesures fines du toucher (voir _finalizeTouchdown)
    this._flightToken = (this._flightToken || 0) + 1; // invalide un minuteur de toucher d'un vol précédent
    this._tdFinalized = false;
    this._tdTimer && clearTimeout(this._tdTimer);
    this._tdTimer = null;
    this._tdvAirborne = null; // dernière valeur de PLANE TOUCHDOWN NORMAL VELOCITY vue en vol (= celle du vol précédent)
  }

  isConnected() { return this._connected; }
  simSource() { return this._connected ? this._source : null; }

  // v2.5 — opts.sim : 'auto' (MSFS ou X-Plane, le premier qui répond), 'msfs' ou 'xplane'.
  //        opts.xplaneHost / opts.xplanePort : X-Plane sur un autre PC du réseau.
  connect(opts) {
    if (this._connected) return Promise.resolve({ ok: true, already: true });
    // Une seule tentative à la fois (clic de l'utilisateur pendant une reprise automatique).
    if (!this._connecting) this._connecting = this._connect(opts).finally(() => { this._connecting = null; });
    return this._connecting;
  }
  async _connect(opts) {
    opts = opts || {};
    const sim = ['msfs', 'xplane'].includes(opts.sim) ? opts.sim : 'auto';
    if (sim === 'msfs') return this._connectMsfs();
    if (sim === 'xplane') return this._connectXPlane(opts);
    // Auto : les deux tentatives en parallèle, la première qui aboutit gagne.
    const errors = [];
    const attempt = (fn, label) => fn().then(r => ({ ok: true, r }), e => { errors.push(label + ' : ' + e.message); return { ok: false }; });
    const msfs = this._probeMsfs();
    const xp = this._probeXPlane(opts);
    const first = await new Promise(resolve => {
      let pending = 2;
      const settle = res => { if (res.ok) resolve(res.r); else if (--pending === 0) resolve(null); };
      attempt(() => msfs, 'MSFS').then(settle);
      attempt(() => xp, 'X-Plane').then(settle);
    });
    if (!first) throw new Error('Aucun simulateur détecté : lance MSFS 2020/2024 ou X-Plane 11/12 avec un vol chargé, puis réessaie.');
    // L'autre tentative, si elle aboutit aussi, est refermée aussitôt.
    const other = first.kind === 'msfs' ? xp : msfs;
    other.then(o => { try { o.kind === 'msfs' ? o.handle.close() : o.conn.close(); } catch (e) { /* ignoré */ } }, () => {});
    return first.kind === 'msfs' ? this._attachMsfs(first) : this._attachXPlane(first.conn);
  }

  // Toujours une promesse (même si node-simconnect est introuvable, ex. hors Windows).
  _probeMsfs() { return Promise.resolve().then(() => this._probeMsfsInner()); }
  _probeMsfsInner() {
    const sc = loadSimconnect();
    const TIMEOUT_MS = 8000;
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Simulateur non détecté (MSFS doit être lancé et un vol chargé).')), TIMEOUT_MS));
    return Promise.race([sc.open('FlightBrief', sc.Protocol.KittyHawk), timeoutPromise]).then(r => ({ kind: 'msfs', ...r }));
  }
  _probeXPlane(opts) { return Promise.resolve().then(() => this._probeXPlaneInner(opts)); }
  _probeXPlaneInner(opts) {
    const { XPlaneConnection } = require('./xplane');
    const conn = new XPlaneConnection({ host: opts.xplaneHost, port: opts.xplanePort });
    return conn.open(6000).then(() => ({ kind: 'xplane', conn }));
  }
  async _connectMsfs() { return this._attachMsfs(await this._probeMsfs()); }
  async _connectXPlane(opts) { return this._attachXPlane((await this._probeXPlane(opts)).conn); }

  // X-Plane : mêmes traitements que SimConnect, alimentés par xplane.js (voir ce fichier).
  _attachXPlane(conn) {
    this._handle = conn;
    this._source = 'xplane';
    this._connected = true;
    this._fast = []; this._fastLast = null; this._fastFailed = false; this._fastSendIds = new Set();
    this._sys = null; this._sysMissing = new Set();
    conn.on('main', data => { if (Number.isFinite(data.lat) && Number.isFinite(data.lon)) this._processTelemetry(data); });
    conn.on('fast', s => this._onFastSample(s));
    conn.on('sys', s => { this._sys = s; });
    conn.on('close', () => this._handleDisconnect());
    this._simName = conn.simName;
    this.emit('status', { connected: true, sim: conn.simName });
    return { ok: true, sim: conn.simName };
  }

  _attachMsfs({ recvOpen, handle }) {
    const sc = loadSimconnect();
    this._handle = handle;
    this._source = 'msfs';
    this._connected = true;

    VARS.forEach((v, i) => {
      if (v.string) handle.addToDataDefinition(DEF_ID, v.name, null, sc.SimConnectDataType.STRING256, 0, i);
      else handle.addToDataDefinition(DEF_ID, v.name, v.unit, sc.SimConnectDataType.FLOAT64, 0, i);
    });
    handle.requestDataOnSimObject(REQ_ID, DEF_ID, 0, sc.SimConnectPeriod.SECOND, 0, 0, 0, 0);

    // Flux rapide (~10 Hz) dans sa propre définition : voir FAST_VARS.
    this._fast = []; this._fastLast = null; this._fastFailed = false; this._fastSendIds = new Set();
    try {
      FAST_VARS.forEach((v, i) => {
        const id = handle.addToDataDefinition(DEF_ID_FAST, v.name, v.unit, sc.SimConnectDataType.FLOAT64, 0, i);
        if (typeof id === 'number') this._fastSendIds.add(id);
      });
      const rid = handle.requestDataOnSimObject(REQ_ID_FAST, DEF_ID_FAST, 0, sc.SimConnectPeriod.SIM_FRAME, 0, 0, 5, 0);
      if (typeof rid === 'number') this._fastSendIds.add(rid);
    } catch (e) {
      this._fastFailed = true;
      console.error('[FlightBrief] [SimConnect] flux rapide indisponible :', e.message);
    }

    this._sys = null; this._sysMissing = new Set();
    this._defineSys(handle, sc);

    handle.on('simObjectData', packet => {
      if (packet && packet.requestID === REQ_ID_SYS) this._handleSysPacket(packet);
      else if (packet && packet.requestID === REQ_ID_FAST) this._handleFastPacket(packet);
      else this._handlePacket(packet);
    });
    handle.on('quit', () => this._handleDisconnect());
    handle.on('close', () => this._handleDisconnect());
    handle.on('error', err => {
      console.error('[FlightBrief] [SimConnect] erreur:', err.message);
      this.emit('status', { connected: this._connected, error: err.message });
    });
    // Sans ce listener, une variable SimConnect invalide (mauvais nom/unité) fait échouer
    // silencieusement TOUTE la remontée de télémétrie — aucune erreur visible nulle part,
    // juste plus aucune donnée qui arrive. On journalise et on remonte un statut d'erreur
    // explicite dès qu'une exception SimConnect survient, pour ne plus jamais avoir à
    // deviner pourquoi le tracking ne réagit plus.
    handle.on('exception', exc => {
      // Exception sur le flux rapide (variable inconnue d'une version du simu…) : on le
      // désactive sans bruit, le flux principal et la mesure 1 Hz prennent le relais.
      if (exc && this._sysSendIds && this._sysSendIds.has(exc.sendId)) {
        const bad = this._sysSendIds.get(exc.sendId);
        if (bad) { this._sysMissing.add(bad); console.warn('[FlightBrief] [SimConnect] variable système indisponible :', bad); }
        this._defineSys(this._handle, loadSimconnect()); // reconstruite sans la variable refusée
        return;
      }
      if (exc && this._fastSendIds.has(exc.sendId)) {
        this._fastFailed = true;
        console.warn('[FlightBrief] [SimConnect] flux rapide refusé (variable', (FAST_VARS[exc.index] || {}).name || '?', ') — repli sur la mesure 1 Hz.');
        return;
      }
      const badVar = (exc && typeof exc.index === 'number' && VARS[exc.index]) ? VARS[exc.index].name : null;
      console.error('[FlightBrief] [SimConnect] exception reçue', exc, badVar ? `(variable suspectée : ${badVar})` : '');
      this.emit('status', {
        connected: this._connected,
        error: `Erreur SimConnect${badVar ? ' sur la variable ' + badVar : ''} (code ${exc && exc.exception}). Le tracking peut ne plus recevoir de données.`
      });
    });

    // SimConnect ne donne que le nom de code du simulateur.
    this._simName = ({ KittyHawk: 'MSFS 2020', SunRise: 'MSFS 2024' })[recvOpen.applicationName] || recvOpen.applicationName;
    this.emit('status', { connected: true, sim: this._simName });
    return { ok: true, sim: this._simName };
  }

  disconnect() {
    const handle = this._handle;
    this._handleDisconnect(true);
    if (handle) { try { handle.close(); } catch (e) { /* déjà fermé */ } }
  }

  // Déconnexion voulue : le vol est clôturé. Liaison perdue EN VOL (simulateur planté, Wi-Fi
  // coupé…) : il est gardé RESUME_MAX_MS et reprend à la reconnexion (voir _resume).
  _handleDisconnect(wanted) {
    if (!this._connected) {
      if (wanted && this._suspended) { this._terminateFlight(); this._resetFlightState(); this.emit('status', { connected: false }); }
      return;
    }
    this._connected = false;
    this._handle = null;
    this._fast = []; this._fastLast = null;
    if (!wanted && this._phase === 'airborne' && this._leftGround) {
      this._suspended = { at: Date.now() };
      this._emitProgress(Date.now(), true); // trace de secours à jour
      this._suspendTimer = setTimeout(() => { if (this._suspended) { this._terminateFlight(); this._resetFlightState(); this.emit('status', { connected: this._connected }); } }, RESUME_MAX_MS);
      if (this._suspendTimer.unref) this._suspendTimer.unref();
      this.emit('status', { connected: false, suspended: true });
      return;
    }
    if (this._phase === 'airborne' || this._phase === 'landed') this._terminateFlight();
    this._resetFlightState();
    this.emit('status', { connected: false });
  }
  isSuspended() { return !!this._suspended; }

  // Première mesure après une reconnexion : même vol si l'avion est en l'air, là où il peut
  // raisonnablement être ; sinon l'ancien vol est clôturé et un nouveau commence.
  _resume(data, now) {
    const gap = now - this._suspended.at, l = this._last;
    const nm = l ? haversineNm(l.lat, l.lon, data.lat, data.lon) : Infinity;
    const same = data.onGround <= 0.5 && gap <= RESUME_MAX_MS && nm <= 15 + Math.max(data.gsKt || 0, 100) * 1.5 * gap / 3600000;
    if (!same) { this._terminateFlight(); this._resetFlightState(); return; }
    this._interruptions.push({ from: this._suspended.at, to: now });
    this._suspended = null;
    clearTimeout(this._suspendTimer);
    this.emit('flight-resumed', { startedAt: this._start, gapSec: Math.round(gap / 1000), aircraft: this._simTitle });
  }

  // Compare le chemin parcouru à la vitesse sol : figé = pause, plus vite = temps accéléré,
  // hors de proportion = saut de position. Vaut pour tous les simulateurs, sans variable dédiée.
  _clock(data, now) {
    const l = this._last;
    this._last = { ts: now, lat: data.lat, lon: data.lon };
    this._frozen = false;
    // Loin du toucher (retour au menu, avion replacé), la mesure ne dit plus rien du parking.
    const td = this._touchdownPoint;
    if (this._phase === 'airborne') this._parked = null; // reparti après un arrêt complet
    if (this._phase === 'landed' && td && data.onGround > 0.5 && (data.gsKt || 0) < 3 && haversineNm(td.lat, td.lon, data.lat, data.lon) < 5)
      this._parked = { lat: +data.lat.toFixed(6), lon: +data.lon.toFixed(6), fuelLbs: data.fuelLbs > 0 ? Math.round(data.fuelLbs) : null };
    const gs = data.gsKt || 0, dt = now - (l ? l.ts : now);
    if (!l || dt <= 0 || this._phase !== 'airborne' || data.onGround > 0.5 || gs <= AIRBORNE_SPEED_KT) return;
    const nm = haversineNm(l.lat, l.lon, data.lat, data.lon), expected = gs * dt / 3600000;
    const ratio = nm / expected;
    if (ratio < 0.2) { this._pausedMs += dt; this._pausedSincePoint += dt; this._frozen = true; }
    else if (nm > 3 && ratio > 40) this._jumped = true;
    else if (ratio > 1.6) this._simExtraMs += dt * (ratio - 1);
  }

  _handlePacket(packet) {
    const d = packet.data;
    const data = {};
    VARS.forEach(v => { data[v.key] = v.string ? d.readString256() : d.readFloat64(); });
    this._processTelemetry(data);
  }

  // Les variables refusées (voir handle.on('exception')) ne sont pas redemandées.
  _sysVars() { return SYS_VARS.filter(v => !this._sysMissing.has(v.key)); }
  _defineSys(handle, sc) {
    if (!handle) return;
    this._sysGen = (this._sysGen || 0) + 1;
    this._sysSendIds = new Map();
    try {
      if (this._sysGen > 1) handle.clearDataDefinition(DEF_ID_SYS);
      this._sysVars().forEach((v, i) => {
        const id = handle.addToDataDefinition(DEF_ID_SYS, v.name, v.unit, sc.SimConnectDataType.FLOAT64, 0, i);
        if (typeof id === 'number') this._sysSendIds.set(id, v.key);
      });
      const rid = handle.requestDataOnSimObject(REQ_ID_SYS, DEF_ID_SYS, 0, sc.SimConnectPeriod.SECOND, 0, 0, 0, 0);
      if (typeof rid === 'number') this._sysSendIds.set(rid, null);
    } catch (e) { console.warn('[FlightBrief] [SimConnect] systèmes indisponibles :', e.message); }
  }
  _handleSysPacket(packet) {
    const d = packet.data, s = { ts: Date.now() };
    try { this._sysVars().forEach(v => { s[v.key] = d.readFloat64(); }); } catch (e) { return; }
    this._sys = s;
  }

  _handleFastPacket(packet) {
    const d = packet.data;
    const s = { ts: Date.now() };
    try { FAST_VARS.forEach(v => { s[v.key] = d.readFloat64(); }); }
    catch (e) { return; }
    s.onGround = s.onGround > 0.5;
    this._onFastSample(s);
  }
  _onFastSample(s) {
    this._fastLast = s;
    this._fast.push(s);
    const cutoff = s.ts - FAST_BUFFER_MS;
    while (this._fast.length && this._fast[0].ts < cutoff) this._fast.shift();
    // Valeur « résiduelle » du toucher précédent, mémorisée tant qu'on est en l'air : à
    // l'impact, le simu la remplace par la nouvelle — c'est ce changement qui la valide.
    if (this._phase === 'airborne' && !s.onGround && !this._touchdownPoint) this._tdvAirborne = s.tdv;
    // Copilote vocal : hauteur sol à ~10 Hz sous 120 ft en descente (annonces 50, 40, 30, 20, 10).
    if (this._phase === 'airborne' && !s.onGround && Number.isFinite(s.agl) && s.agl < 120 && s.vs < 0) this.emit('fast-agl', { agl: Math.round(s.agl), vs: Math.round(s.vs) });
  }

  _fastFresh() {
    return !this._fastFailed && this._fastLast && (Date.now() - this._fastLast.ts) < 3000 ? this._fastLast : null;
  }

  _point(data, now) {
    const f = this._fastFresh();
    const p = {
      lat: data.lat, lon: data.lon, altFt: Math.round(data.altFt || 0),
      gsKt: Math.round(data.gsKt || 0), iasKt: Math.round(data.iasKt || 0),
      vsFpm: Math.round(data.vsFpm || 0), hdg: Math.round(data.headingDeg || 0),
      bankDeg: Math.round((data.bankDeg || 0) * 10) / 10, pitchDeg: Math.round((data.pitchDeg || 0) * 10) / 10,
      onGround: data.onGround > 0.5, ts: now
    };
    if (f && Number.isFinite(f.agl)) p.aglFt = Math.round(f.agl);
    if (this._pausedSincePoint) { p.pausedMs = this._pausedSincePoint; this._pausedSincePoint = 0; }
    if (this._jumped) { p.jump = true; this._jumped = false; }
    return p;
  }

  /* ---------------- v1.5 — atterrissage mesuré précisément ----------------
     Appelée TOUCHDOWN_FINALIZE_MS après le premier contact (pour disposer des échantillons
     qui suivent l'impact : pic de G, rebond). Ordre de préférence pour le taux :
       1. PLANE TOUCHDOWN NORMAL VELOCITY : valeur exacte figée par le simu à l'impact ;
       2. vitesse verticale du flux 10 Hz juste avant le contact ;
       3. repli historique : vario lu à 1 Hz à la trame précédente. */
  _finalizeTouchdown(token) {
    if (token !== this._flightToken || this._tdFinalized || !this._touchdownPoint) return;
    this._tdFinalized = true;
    this._tdTimer = null;
    const td = this._touchdownPoint;
    const at = this._touchdownAt;
    const buf = this._fastFailed ? [] : this._fast.slice();
    let source = 'vs-1hz';

    // Instant réel du contact : 1er échantillon au sol précédé d'un échantillon en l'air.
    let tdIdx = -1;
    for (let i = 1; i < buf.length; i++) {
      if (buf[i].onGround && !buf[i - 1].onGround && buf[i].ts >= at - 2500 && buf[i].ts <= at + 800) { tdIdx = i; break; }
    }
    const tdTs = tdIdx >= 0 ? buf[tdIdx].ts : at;
    const before = tdIdx > 0 ? buf[tdIdx - 1] : null;

    let fpm = this._landingRate;
    if (before && Number.isFinite(before.vs)) { fpm = Math.round(before.vs); source = 'vs-10hz'; }
    const after = buf.filter(s => s.ts >= tdTs);
    const tdvNew = after.length ? after[after.length - 1].tdv : null;
    if (Number.isFinite(tdvNew) && tdvNew > 0.05 && tdvNew < 60 && tdvNew !== this._tdvAirborne) {
      fpm = -Math.round(tdvNew * 60);
      source = 'touchdown-velocity';
    }
    const gWin = buf.filter(s => s.ts >= tdTs - 300 && s.ts <= tdTs + 2200 && Number.isFinite(s.g));
    const gForce = gWin.length ? Math.round(Math.max(...gWin.map(s => s.g)) * 100) / 100 : null;
    const windSrc = before || (buf.length ? buf[Math.max(0, (tdIdx >= 0 ? tdIdx : buf.length) - 1)] : null);

    this._landingRate = fpm;
    td.vsFpm = fpm;
    td.measure = source;
    if (gForce != null) td.gForce = gForce;
    if (windSrc && Number.isFinite(windSrc.windDir)) { td.windDir = Math.round(windSrc.windDir); td.windKt = Math.round(windSrc.windKt); }
    // v2.1 — assiette et crabe à l'instant du contact (flux 10 Hz), sinon repli sur la trame 1 Hz.
    const att = attitudeFromFast(windSrc);
    td.tdPitchDeg = att.pitchDeg != null ? att.pitchDeg : (Number.isFinite(td.pitchDeg) ? Math.round(-td.pitchDeg * 10) / 10 : null);
    if (att.crabDeg != null) td.crabDeg = att.crabDeg;
    else {
      const prev = this._path.filter(p => p.phase === 'air' && p.ts < at - 300).pop();
      td.crabDeg = crabFromPath(prev, td);
    }

    // Piste + composantes du vent tout de suite (rapport, carte d'atterrissage, paris Twitch).
    const arr = nearestAirport(td.lat, td.lon, this._rendererDir);
    let zone = null;
    try { zone = arr ? computeTouchdownZone(td, arr.icao, this._rendererDir) : null; } catch (e) { zone = null; }
    const wc = windComponents(td.windDir, td.windKt, zone ? zone.runwayHdg : td.hdg);
    if (wc) { td.headwindKt = wc.headwindKt; td.crosswindKt = wc.crosswindKt; }

    td.icao = arr ? arr.icao : null; td.landingZone = zone;
    this.emit('flight-landed', {
      landingRate: fpm, bounceCount: this._bounceCount, index: this._landings.length + 1, gForce, measure: source,
      windDir: td.windDir ?? null, windKt: td.windKt ?? null,
      headwindKt: td.headwindKt ?? null, crosswindKt: td.crosswindKt ?? null,
      pitchDeg: td.tdPitchDeg ?? null, crabDeg: td.crabDeg ?? null,
      arr: arr ? { icao: arr.icao, name: arr.name } : null, zone,
      touchdown: { ...td, landingZone: undefined, zone }, ts: tdTs
    });
  }

  // v1.8 — L'avion est-il garé pour de bon ? Voir SHUTDOWN_CONFIRM_MS & co.
  _parkedLongEnough(now) {
    const still = now - this._stationarySince;
    const sys = this._sys && now - this._sys.ts < 5000 ? this._sys : null;
    const engKnown = sys && Number.isFinite(sys.eng1);
    if (!engKnown) return still >= PARKED_TIMEOUT_MS; // pas d'infos systèmes : comportement historique
    const enginesOff = sys.eng1 < 0.5 || (Number.isFinite(sys.engines) && sys.engines < 1);
    if (enginesOff) return still >= SHUTDOWN_CONFIRM_MS;
    if (sys.parkBrake > 0.5 && still >= PARKBRAKE_TIMEOUT_MS) return true;
    return still >= STATIONARY_MAX_MS;
  }

  // Ce qu'attend la clôture automatique, pour l'afficher dans l'interface (null = rien).
  _endHint(now) {
    if (this._phase !== 'landed' || !this._stationarySince) return null;
    const sys = this._sys && now - this._sys.ts < 5000 ? this._sys : null;
    if (!sys || !Number.isFinite(sys.eng1)) return 'parked';
    return (sys.eng1 < 0.5 || (Number.isFinite(sys.engines) && sys.engines < 1)) ? 'closing' : 'engines';
  }

  // Suivi du roulis en continu pendant que l'avion est en l'air : détecte le début/fin de
  // chaque virage (|bank| qui repasse sous le seuil) et mémorise son inclinaison maximale.
  // Volontairement séparé de l'échantillonnage du trajet (_point/AIR_SAMPLE_MS) : la détection
  // tourne à chaque trame reçue (~1 Hz) pour ne pas rater un virage serré mais bref.
  _trackBank(data) {
    const bank = Math.abs(data.bankDeg || 0);
    if (bank > TURN_BANK_THRESHOLD_DEG) {
      if (!this._inTurn) { this._inTurn = true; this._turnMaxBank = bank; }
      else if (bank > this._turnMaxBank) this._turnMaxBank = bank;
    } else if (this._inTurn) {
      this._inTurn = false;
      this._turns.push({ maxBankDeg: Math.round(this._turnMaxBank) });
      if (this._turnMaxBank > this._maxBankDeg) this._maxBankDeg = this._turnMaxBank;
    }
  }

  // Résumé d'un atterrissage (liste « landings » du vol).
  _landingSummary(touchAndGo) {
    const td = this._touchdownPoint;
    return { ts: this._touchdownAt, icao: td.icao || null, fpm: this._landingRate, gForce: td.gForce ?? null, bounces: this._bounceCount,
      touchAndGo: !!touchAndGo, uncertain: !!td.uncertain, runway: td.landingZone ? td.landingZone.thresholdIdent || td.landingZone.runway : null,
      distanceFromThresholdFt: td.landingZone ? td.landingZone.distanceFromThresholdFt : null, lateralOffsetFt: td.landingZone ? td.landingZone.lateralOffsetFt : null };
  }
  _flushTouchdown() {
    if (!this._touchdownPoint || this._tdFinalized) return;
    clearTimeout(this._tdTimer); this._tdTimer = null;
    this._finalizeTouchdown(this._flightToken);
  }
  // L'avion est reparti pour de bon après un contact : ce contact était un touch-and-go.
  _closeTouchAndGo() {
    this._lift = null;
    this._bounceCount = Math.max(0, this._bounceCount - 1); // ce redécollage n'était pas un rebond
    this._flushTouchdown();
    this._landings.push(this._landingSummary(true));
    this._touchdownPoint = null; this._touchdownAt = null; this._landingRate = null;
    this._tdFinalized = false; this._bounceCount = 0; this._app = null;
    this.emit('touch-and-go', { index: this._landings.length, landing: this._landings[this._landings.length - 1] });
  }
  // Remise de gaz : l'approche est archivée, ni le vol ni les paris ne sont clôturés.
  _trackApproach(data, now) {
    const f = this._fastFresh(), agl = f && Number.isFinite(f.agl) ? f.agl : null;
    if (agl == null) { this._app = null; return; }
    const alt = data.altFt || 0, vs = data.vsFpm || 0;
    if (!this._app) {
      // Un vrai passage au-dessus de GA_ARM_FT d'abord, pour ne pas armer pendant la montée initiale.
      if (agl > GA_ARM_FT) this._highOnce = this._flightToken;
      else if (this._highOnce === this._flightToken && vs < -200) this._app = { minAgl: agl, minAlt: alt };
      return;
    }
    if (agl < this._app.minAgl) this._app.minAgl = agl;
    if (alt < this._app.minAlt) this._app.minAlt = alt;
    if (vs > 200 && agl - this._app.minAgl >= GA_CLIMB_FT && alt - this._app.minAlt >= GA_CLIMB_FT * 0.75) {
      const near = nearestAirport(data.lat, data.lon, this._rendererDir);
      if (near && near.distanceNm <= GA_AIRPORT_NM) {
        const ga = { ts: now, icao: near.icao, minAglFt: Math.round(this._app.minAgl) };
        this._goArounds.push(ga);
        this.emit('go-around', { ...ga, index: this._goArounds.length });
      }
      this._app = null; this._highOnce = null;
    }
  }

  _processTelemetry(data) {
    const now = Date.now();
    if (this._suspended) this._resume(data, now);
    this._clock(data, now);
    const onGround = data.onGround > 0.5;
    const gs = data.gsKt || 0;
    let pathChanged = false;

    switch (this._phase) {
      case 'idle':
        this._phase = 'ground';
        break;

      case 'ground':
        if (onGround || this._liftAltFt == null) this._liftAltFt = data.altFt || 0; // altitude au sol, avant le décollage
        if (!onGround || gs > AIRBORNE_SPEED_KT) {
          this._phase = 'airborne';
          if (!this._start) { this._start = now; this._firstMoveTs = now; this._simTitle = data.title || null; this.emit('flight-start', { startedAt: now, aircraft: data.title }); }
          this._takeoffAt = now;
          this._leftGround = !onGround;
          this._hasBeenAirborne = true;
          this._initFuel = data.fuelLbs;
          this._path.push({ ...this._point(data, now), phase: 'liftoff' });
          this._lastPathTs = now;
          pathChanged = true;
          break;
        }
        if (gs > STOPPED_GS_KT) {
          if (!this._firstMoveTs) {
            this._firstMoveTs = now;
            this._start = now;
            this._path = [{ ...this._point(data, now), phase: 'taxi_out' }];
            this._lastPathTs = now;
            pathChanged = true;
            this._simTitle = data.title || null;
            this.emit('flight-start', { startedAt: now, aircraft: data.title });
          } else if (now - this._lastPathTs >= (gs > TAKEOFF_ROLL_GS_KT ? APPROACH_SAMPLE_MS : GROUND_SAMPLE_MS)) {
            this._path.push({ ...this._point(data, now), phase: 'taxi_out' });
            this._lastPathTs = now;
            pathChanged = true;
          }
        }
        break;

      case 'airborne':
        this._maxAltFt = Math.max(this._maxAltFt, data.altFt || 0);
        this._maxIasKt = Math.max(this._maxIasKt, data.iasKt || 0);
        this._lastFuel = data.fuelLbs;
        this._lastVs = data.vsFpm || 0;
        this._trackBank(data);
        if (!onGround) {
          const alt = data.altFt || 0;
          if (this._airSince == null) { this._airSince = now; this._airMinAlt = this._airMaxAlt = alt; }
          this._airMinAlt = Math.min(this._airMinAlt, alt); this._airMaxAlt = Math.max(this._airMaxAlt, alt);
          if (this._lift && (now - this._lift.at > BOUNCE_MAX_MS || alt - this._lift.altFt > BOUNCE_MAX_FT)) this._closeTouchAndGo();
          this._trackApproach(data, now);
        }
        // Échantillonnage resserré en approche (sous 2 500 ft sol, en descente) : le trajet
        // garde alors un point par seconde, assez pour rejouer l'approche finale en 3D.
        const fastNow = this._fastFresh();
        const lowAgl = fastNow && fastNow.agl < APPROACH_SAMPLE_AGL_FT;
        const departing = now - this._takeoffAt < DEPARTURE_SAMPLE_MAX_MS && (!fastNow || lowAgl);
        const sampleMs = ((lowAgl && (data.vsFpm || 0) < 0) || departing) ? APPROACH_SAMPLE_MS : AIR_SAMPLE_MS;
        // v2.2 : instant exact où les roues quittent le sol (une seule fois par vol).
        if (!onGround && !this._leftGround) {
          this._path.push({ ...this._point(data, now), phase: 'air', wheelsOff: true });
          this._lastPathTs = now;
          pathChanged = true;
        } else if (now - this._lastPathTs >= sampleMs && !this._frozen) {
          this._path.push({ ...this._point(data, now), phase: 'air' });
          this._lastPathTs = now;
          pathChanged = true;
        }
        if (!onGround) this._leftGround = true;
        // Saut de puce ou bruit du capteur : trop bref et trop bas pour être un vol.
        const airMs = this._airSince != null ? now - this._airSince : 0;
        const climbed = Math.max(this._airMaxAlt - this._airMinAlt, this._airMaxAlt - (this._liftAltFt ?? this._airMaxAlt));
        if (onGround && this._leftGround && !this._touchdownPoint && !this._landings.length && airMs < MIN_AIRBORNE_BEFORE_LANDING_MS && !(climbed >= REAL_CLIMB_FT)) {
          this._leftGround = false;
          this._path.forEach(pt => { delete pt.wheelsOff; });
          this._live = null;
        }
        if (onGround) this._airSince = null;
        if (onGround && !this._leftGround) {
          // v1.7.1 — Faux décollage : le seuil de vitesse sol (AIRBORNE_SPEED_KT) a été franchi
          // AU SOL (roulage rapide, accélération puis arrêt avant la piste…) sans que l'avion
          // ne quitte jamais le sol. Avant, 90 s plus tard ce « vol » était pris pour un
          // atterrissage au point de départ : le vrai décollage devenait un rebond, et la
          // clôture rejetait le vol entier comme « trop court » (moins de 2 min en l'air).
          // Tant que l'avion n'a pas décollé, on attend ; s'il ralentit nettement, on annule
          // le décollage et on revient au roulage.
          if (gs < AIRBORNE_SPEED_KT - 15) {
            this._phase = 'ground';
            this._takeoffAt = null;
            this._hasBeenAirborne = false;
            this._initFuel = null;
            this._maxAltFt = 0;
            this._maxIasKt = 0;
            this._turns = []; this._inTurn = false; this._turnMaxBank = 0; this._maxBankDeg = 0;
            this._path.forEach(pt => { if (pt.phase === 'liftoff' || pt.phase === 'air') pt.phase = 'taxi_out'; });
            this._live = null; this._app = null; this._airSince = null;
            pathChanged = true;
          }
          break;
        }
        if (onGround) {
          this._phase = 'landed';
          // Premier impact uniquement : si l'avion a déjà touché puis rebondi (voir le cas
          // 'landed' juste en dessous), touchdownPoint/landingRate/touchdownAt sont déjà
          // renseignés et ne doivent PAS être écrasés par ce nouvel impact.
          const firstTouch = !this._touchdownPoint;
          this._lift = null; this._app = null;
          if (firstTouch) {
            this._touchdownAt = now;
            this._landingRate = Math.round(this._lastVs);
            this._touchdownPoint = this._point(data, now);
            if (airMs < MIN_AIRBORNE_BEFORE_LANDING_MS) this._touchdownPoint.uncertain = true;
          }
          this._path.push({ ...this._point(data, now), phase: 'touchdown' });
          this._lastPathTs = now;
          this._stationarySince = null;
          pathChanged = true;
          // v1.5 : l'événement part une seule fois, quelques secondes après le 1er contact,
          // avec les mesures fines (voir _finalizeTouchdown). Sans flux rapide : tout de suite.
          if (firstTouch) {
            const token = this._flightToken;
            if (this._fastFailed || !this._fastLast) this._finalizeTouchdown(token);
            else this._tdTimer = setTimeout(() => this._finalizeTouchdown(token), TOUCHDOWN_FINALIZE_MS);
          }
        }
        break;

      case 'landed':
        // L'avion requitte le sol : rebond jusqu'à preuve du contraire (voir _closeTouchAndGo).
        if (!onGround) {
          this._phase = 'airborne'; this._stationarySince = null; this._bounceCount++;
          this._lift = { at: now, altFt: data.altFt || 0 };
          this._airSince = now; this._airMinAlt = this._airMaxAlt = data.altFt || 0;
          break;
        }
        if (gs > STOPPED_GS_KT) {
          this._stationarySince = null;
          if (now - this._lastPathTs >= GROUND_SAMPLE_MS) {
            this._path.push({ ...this._point(data, now), phase: 'taxi_in' });
            this._lastPathTs = now;
            pathChanged = true;
          }
        } else {
          if (!this._stationarySince) this._stationarySince = now;
          else if (this._parkedLongEnough(now)) this._terminateFlight();
        }
        break;
    }

    // Phases de vol + rapport détaillé mis à jour en direct au fil du vol (voir
    // computeLivePhases), plutôt que calculés uniquement une fois le vol terminé.
    if (pathChanged && this._path.length) this._emitProgress(now);

    const fast = this._fastFresh();
    this.emit('telemetry', {
      ...data,
      altFt: Math.round(data.altFt || 0), iasKt: Math.round(data.iasKt || 0), gsKt: Math.round(data.gsKt || 0),
      vsFpm: Math.round(data.vsFpm || 0), headingDeg: Math.round(data.headingDeg || 0),
      comFreqMhz: data.comFreqMhz ? Math.round(data.comFreqMhz * 1000) / 1000 : null,
      onGround, phase: this._phase,
      aglFt: fast && Number.isFinite(fast.agl) ? Math.round(fast.agl) : null,
      windDir: fast && Number.isFinite(fast.windDir) ? Math.round(fast.windDir) : null,
      windKt: fast && Number.isFinite(fast.windKt) ? Math.round(fast.windKt) : null,
      gForce: fast && Number.isFinite(fast.g) ? Math.round(fast.g * 100) / 100 : null,
      sys: this._sys && Date.now() - this._sys.ts < 5000 ? this._sys : null,
      endHint: this._endHint(now)
    });
  }

  // Diffuse au renderer un instantané du vol en cours : trajet parcouru jusqu'ici,
  // phases/segments déjà identifiés et quelques stats, pour que la carte, les phases
  // et le rapport détaillé se complètent dans l'app au fil du vol (et pas seulement
  // une fois le vol terminé, dans la vue synthétique du logbook).
  _syncLive() {
    if (!this._live) { this._live = new LivePhases(this._liveDepGuess && this._liveDepGuess.elevFt, this._rendererDir); this._liveN = 0; this._pathGen++; }
    while (this._liveN < this._path.length) this._live.add(this._path[this._liveN++]);
    return this._live;
  }
  _emitProgress(now, forceSnapshot) {
    if (!this._path.length) return;
    const first = this._path[0];
    if (!this._liveDepGuess) this._liveDepGuess = nearestAirport(first.lat, first.lon, this._rendererDir);

    const live = this._syncLive();
    const phases = live.phases(), distanceNm = live.distanceNm;
    const durationMin = this._start ? Math.round((now - this._start - this._pausedMs) / 60000) : 0;

    this.emit('flight-progress', {
      phase: this._phase,
      startedAt: this._start ? new Date(this._start).toISOString() : null,
      durationMin,
      distanceNm: Math.round(distanceNm),
      maxAltFt: Math.round(this._maxAltFt),
      maxIasKt: Math.round(this._maxIasKt),
      depGuess: this._liveDepGuess,
      gen: this._pathGen,   // main.js n'envoie à l'interface que les points ajoutés depuis le dernier message
      path: live.points,
      phases
    });

    // Sauvegarde de secours sur disque, au plus une fois par minute (pas à chaque mise à
    // jour du trajet) : en cas de crash ou de fermeture inattendue en plein vol, il reste
    // une trace récupérable au prochain lancement plutôt que de tout perdre. Marquée
    // final:false — moins complète qu'un vol terminé normalement (pas de taux
    // d'atterrissage, zone de toucher, carburant...), mais mieux que rien.
    if (forceSnapshot || now - this._lastSnapshotAt >= 60000) {
      this._lastSnapshotAt = now;
      this._writeSnapshot({
        startedAt: this._start ? new Date(this._start).toISOString() : null,
        simAircraft: this._simTitle || null,
        durationMin,
        totalDurationMin: durationMin,
        distanceNm: Math.round(distanceNm),
        maxAltFt: Math.round(this._maxAltFt),
        maxIasKt: Math.round(this._maxIasKt),
        landingRateFpm: null,
        bounceCount: this._bounceCount,
        landings: this._landings.slice(), goArounds: this._goArounds.slice(),
        turnStats: { totalTurns: this._turns.length, maxBankDeg: Math.round(this._maxBankDeg), steepTurnCount: 0, aggressiveTurnCount: 0 },
        depGuess: this._liveDepGuess,
        arrGuess: null,
        path: this._path,
        phases,
        touchdown: null
      }, false);
    }
  }

  _terminateFlight() {
    // Vol suspendu (liaison perdue) : il s'arrête à la dernière mesure reçue.
    const now = this._suspended ? this._suspended.at : Date.now();
    this._end = now;
    if (!this._hasBeenAirborne || !this._takeoffAt) { this._resetFlightState(); return { ok: false, reason: 'no_flight' }; }

    const airDuration = (this._touchdownAt || now) - this._takeoffAt - this._pausedMs;
    const tooShort = airDuration < MIN_FLIGHT_MIN * 60 * 1000;
    // Vol clôturé juste après le toucher (arrêt manuel) : on fige les mesures tout de suite.
    this._flushTouchdown();

    const first = this._path[0], last = this._path[this._path.length - 1];
    const depAirport = nearestAirport(first.lat, first.lon, this._rendererDir);
    const arrAirport = nearestAirport(last.lat, last.lon, this._rendererDir);

    // Distance parcourue en vol uniquement (hors roulage)
    const distanceNm = this._syncLive().distanceNm;

    const fuelUsedLbs = (this._initFuel != null && this._lastFuel != null)
      ? Math.max(0, Math.round(this._initFuel - this._lastFuel)) : null;

    const phases = computePhases(this._path, depAirport && depAirport.elevFt, arrAirport && arrAirport.elevFt);
    const touchdownZone = this._touchdownPoint
      ? computeTouchdownZone(this._touchdownPoint, arrAirport && arrAirport.icao, this._rendererDir)
      : null;
    if (this._touchdownPoint && touchdownZone) {
      const wc = windComponents(this._touchdownPoint.windDir, this._touchdownPoint.windKt, touchdownZone.runwayHdg);
      if (wc) { this._touchdownPoint.headwindKt = wc.headwindKt; this._touchdownPoint.crosswindKt = wc.crosswindKt; }
    }

    const turnStats = {
      totalTurns: this._turns.length,
      maxBankDeg: Math.round(this._maxBankDeg),
      steepTurnCount: this._turns.filter(t => t.maxBankDeg >= STEEP_TURN_BANK_DEG).length,
      aggressiveTurnCount: this._turns.filter(t => t.maxBankDeg >= AGGRESSIVE_TURN_BANK_DEG).length
    };

    const result = {
      startedAt: new Date(this._start).toISOString(),
      endedAt: new Date(now).toISOString(),
      simAircraft: this._simTitle || null,
      simulator: this._simName || null,
      durationMin: Math.round(airDuration / 60000),
      totalDurationMin: Math.round((now - this._start - this._pausedMs) / 60000),
      // Temps réel hors pause ci-dessus ; détail des horloges ici (absent d'un vol sans particularité).
      clock: this._pausedMs >= 5000 || this._simExtraMs >= 60000 || this._interruptions.length ? {
        pausedSec: Math.round(this._pausedMs / 1000), simMin: Math.round((airDuration + this._simExtraMs) / 60000), interruptions: this._interruptions.slice()
      } : null,
      distanceNm: Math.round(distanceNm),
      maxAltFt: Math.round(this._maxAltFt),
      maxIasKt: Math.round(this._maxIasKt),
      fuelUsedLbs,
      parked: this._parked,
      landingRateFpm: this._landingRate,
      bounceCount: this._bounceCount,
      landings: this._touchdownPoint ? [...this._landings, this._landingSummary(false)] : this._landings.slice(),
      goArounds: this._goArounds.slice(),
      turnStats,
      depGuess: depAirport,
      arrGuess: arrAirport,
      path: this._path,
      phases,
      touchdown: this._touchdownPoint ? { ...this._touchdownPoint, landingZone: undefined, zone: touchdownZone } : null,
      takeoff: computeTakeoff(this._path, depAirport && depAirport.icao, this._rendererDir)
    };
    // Sauvegarde finale AVANT l'émission de l'événement : même si l'IPC vers le renderer
    // échoue (fenêtre détruite, exception quelconque côté UI), le vol complet reste
    // récupérable sur disque au prochain lancement plutôt que perdu silencieusement.
    this._writeSnapshot(result, true);
    // v1.8 : un vol jugé trop court n'est plus effacé en silence : il reste en sauvegarde de
    // secours et l'interface propose de l'enregistrer quand même (pop-up « flight-rejected »).
    if (tooShort) {
      this.emit('flight-rejected', { reason: 'too_short', airSec: Math.round(airDuration / 1000), result });
      this._resetFlightState();
      return { ok: false, reason: 'too_short' };
    }
    this.emit('flight-end', result);
    this._resetFlightState();
    return { ok: true };
  }

  // Arrête le suivi du vol en cours immédiatement (sans attendre le délai de parking à
  // l'arrêt), pour permettre de clôturer le vol et déclencher l'envoi du PIREP en un seul
  // clic depuis le renderer, plutôt que d'attendre la détection automatique. La connexion
  // SimConnect elle-même reste active (ne se déconnecte pas), prête pour un prochain vol.
  stopTracking() {
    // 'ground' couvre aussi bien "connecté, avion immobile" que "roulage avant décollage" :
    // dans ce dernier cas, _terminateFlight() gère déjà proprement l'absence de vol réel
    // (this._hasBeenAirborne == false -> reset silencieux, sans PIREP à envoyer).
    if (this._phase === 'idle' || !this._firstMoveTs) {
      return { ok: false, reason: 'not_tracking' };
    }
    this._stationarySince = null;
    return this._terminateFlight();
  }
}

// Ce qui part vers l'interface : seulement les points ajoutés depuis le dernier envoi (« sent » : { gen, n }).
function progressDelta(sent, d) {
  const { path: pts, ...rest } = d, from = sent.gen === d.gen ? sent.n : 0;
  sent.gen = d.gen; sent.n = pts.length;
  return { ...rest, from, points: pts.slice(from) };
}

module.exports = { FlightTracker, progressDelta, nearestAirport, loadAirports, loadRunways, computeTouchdownZone, computeTakeoff, computePhases, LivePhases, windComponents, attitudeFromFast, crabFromPath };
