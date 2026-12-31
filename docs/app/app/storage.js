/* =========================================================
   STORAGE (fichier local sur le disque, via le processus principal)
   ========================================================= */
const defaultTheme = {
  bg:'#0a0d11', panel:'#12171c', text:'#e7edf2', textSec:'#7c8894',
  vfr:'#ffb020', ifr:'#54d6e8',
  fontDisplay:"'Space Grotesk',sans-serif", fontMono:"'IBM Plex Mono',monospace", fontBody:"'Inter',sans-serif",
  radius:10, glow:true,
  cardWidth:820, cardHeight:0, fontScale:100,
  showAircraft:true, showAltitude:true, showDuration:true,
  showWeather:true, showApproach:true, showNotes:true,
  cardBorder:true, cardShadow:true, cardTransparentBg:false,
  tileColumns:3, headerAlign:'left', brandText:''
};

// Configuration par défaut de l'overlay Twitch personnalisable (onglet Outil Live) :
// tous les champs visibles, style calé sur le thème sombre par défaut de l'appli.
const LIVE_OVERLAY_FIELD_ORDER = ['callsign','route','phase','altitude','heading','radio','distance','progress','tod','eta'];
const LIVE_OVERLAY_DEFAULT_LABELS = { callsign:'Indicatif', route:'Trajet', phase:'Phase', altitude:'Altitude', heading:'Cap', radio:'Fréquence radio', distance:'Distance', progress:'Progression', tod:'Début de descente', eta:'Arrivée' };
const LIVE_OVERLAY_ICONS = { callsign:'✈', route:'→', phase:'◎', altitude:'▲', heading:'◈', radio:'▮', distance:'↦', progress:'%', tod:'↘', eta:'◷' };
const defaultLiveOverlay = {
  fields: { callsign:true, route:true, progress:true, distance:true, radio:true, heading:true, altitude:true, phase:true, tod:false, eta:false },
  labels: {...LIVE_OVERLAY_DEFAULT_LABELS},
  // Jusqu'à 2 textes libres, entièrement facultatifs : si le champ est vide, rien ne
  // s'affiche dans l'overlay (contrairement aux champs de télémétrie qui affichent "—").
  custom: { text1:'', text2:'' },
  style: {
    bg:'#0a0d11', text:'#e7edf2', accent:'#39e88f', bgOpacity:78, font:"'Space Grotesk',sans-serif", scale:100, radius:12, layout:'bar',
    border:true, borderColor:'#ffffff', shadow:true, blur:true, gap:1, icons:false, uppercase:false, divider:true,
    anchor:'top-left', margin:18
  },
  // v1.6 : ordre des blocs (glisser-déposer) et positions du mode « Libre » (% de 1920×1080).
  order: [...LIVE_OVERLAY_FIELD_ORDER, 'custom1', 'custom2'],
  positions: {}
};
// Ordre complet et valide : clés connues, sans doublon, avec les clés manquantes ajoutées à la fin.
function normLiveOverlayOrder(order){
  const all = [...LIVE_OVERLAY_FIELD_ORDER, 'custom1', 'custom2'];
  const out = (Array.isArray(order) ? order : []).filter((k, i, a) => all.includes(k) && a.indexOf(k) === i);
  all.forEach(k => { if(!out.includes(k)) out.push(k); });
  return out;
}

// Profil utilisateur, récupéré au premier lancement (onboarding) et modifiable
// ensuite depuis l'onglet Profil. `onboarded`/`tourDone` pilotent respectivement
// l'affichage automatique de la modale d'accueil et de la visite guidée.
const defaultUserProfile = {
  firstName:'', network:'', vatsimId:'', ivaoId:'', twitchHandle:'', homeBase:'',
  onboarded:false, tourDone:false
  // twitchFeatures : absent = activé (utilisateurs d'avant la v1.7) ; l'accueil le demande aux nouveaux.
};

let db = { logbook: [], careers: [], hangar: [], mobile: { enabled:false }, theme: {...defaultTheme}, simbriefUsername: '', ofp: null, trackFollow: true, updateDismissed: '', lastSeenVersion: '', liveOverlay: {...defaultLiveOverlay, fields:{...defaultLiveOverlay.fields}, labels:{...defaultLiveOverlay.labels}, custom:{...defaultLiveOverlay.custom}, style:{...defaultLiveOverlay.style}, order:[...defaultLiveOverlay.order], positions:{}}, userProfile: {...defaultUserProfile} };

/* v2.6 — Trajets GPS : ils pèsent 97 % des données et ne changent plus une fois le vol enregistré.
   L'appli de bureau les garde dans le processus principal (backups.js) : `trackData.path` va les
   chercher au premier accès, et une sauvegarde n'envoie que leur repère. En ligne : inchangé. */
const _trackKeys = new WeakMap(); // trackData -> repère de son trajet
let _trackSeq = 0;
function lazyTracks(data){
  (data && data.logbook || []).forEach(f => {
    const td = f.trackData, key = td && td.path && td.path.$ref;
    if(!key) return;
    _trackKeys.set(td, key);
    const plain = value => Object.defineProperty(td, 'path', { value, writable:true, enumerable:true, configurable:true });
    Object.defineProperty(td, 'path', { enumerable:true, configurable:true,
      get(){ const p = JSON.parse(window.api.trackPath(key) || '[]'); plain(p); return p; },
      set(v){ _trackKeys.delete(td); plain(v); } });
  });
  return data;
}
async function sendDb(){
  if(!window.api.trackPath) return window.api.saveDb(db);
  const fresh = [];
  const logbook = db.logbook.map(f => {
    const td = f.trackData;
    if(!td) return f;
    let key = _trackKeys.get(td), path = key && { $ref:key };
    if(!key){
      if(!Array.isArray(td.path) || !td.path.length) return f;
      key = 'N' + (++_trackSeq) + 'x' + Date.now().toString(36);
      path = { $ref:key, points:td.path };
      fresh.push([td, key]);
    }
    const light = {};
    for(const k in td) light[k] = k === 'path' ? path : td[k];
    return { ...f, trackData: light };
  });
  const r = await window.api.saveDb(JSON.stringify({ ...db, logbook }));
  fresh.forEach(([td, key]) => _trackKeys.set(td, key));
  return r;
}

async function loadDb(){
  try{
    let stored = await window.api.loadDb();
    if(typeof stored === 'string') stored = lazyTracks(JSON.parse(stored));
    if(stored){
      db.logbook = stored.logbook || [];
      db.careers = stored.careers || [];
      db.hangar = stored.hangar || [];
      db.mobile = { enabled:false, ...(stored.mobile || {}) };
      db.theme = {...defaultTheme, ...(stored.theme || {})};
      db.simbriefUsername = stored.simbriefUsername || '';
      db.ofp = stored.ofp && stored.ofp.planHtml ? stored.ofp : null;
      db.trackFollow = stored.trackFollow !== false;
      db.updateDismissed = stored.updateDismissed || '';
      db.lastSeenVersion = stored.lastSeenVersion || '';
      const storedLo = stored.liveOverlay || {};
      db.liveOverlay = {
        fields: {...defaultLiveOverlay.fields, ...(storedLo.fields || {})},
        labels: {...defaultLiveOverlay.labels, ...(storedLo.labels || {})},
        custom: {...defaultLiveOverlay.custom, ...(storedLo.custom || {})},
        style: {...defaultLiveOverlay.style, ...(storedLo.style || {})},
        order: normLiveOverlayOrder(storedLo.order),
        positions: {...(storedLo.positions || {})}
      };
      db.userProfile = {...defaultUserProfile, ...(stored.userProfile || {})};
      // v1.5 : on conserve aussi les sections ajoutées par les nouveautés (bot Twitch, alertes,
      // succès…) et toute clé inconnue, pour ne jamais en perdre une à la sauvegarde suivante.
      Object.keys(stored).forEach(k => { if(!(k in db)) db[k] = stored[k]; });
      // v2.5 : vols déjà rattachés à un avion du hangar mais enregistrés sous son code OACI
      // (« A320 ») → renommés avec le nom du hangar (« A320-200 »), une fois pour toutes.
      db.logbook.forEach(f => {
        const a = f.aircraftId && db.hangar.find(x => x.id === f.aircraftId);
        if(a && a.icaoType && String(f.aircraft || '').trim().toUpperCase() === a.icaoType.toUpperCase() && a.name.trim().toUpperCase() !== a.icaoType.toUpperCase()) f.aircraft = a.name;
      });
    }
    FBShared.setLandingThresholds(db.userProfile.landingThresholds); FBShared.setUnits(db.units);
  }catch(e){
    _dbUnread = true; // on n'écrira rien par-dessus un fichier qu'on n'a pas su lire
    console.warn('FlightBrief: lecture du fichier local impossible, valeurs par défaut utilisées.', e);
  }
}
// Écriture disque décalée (debounce) : évite une écriture synchrone à chaque
// pixel de glissement d'un slider ou d'un color-picker, principale source de
// ralentissement perçu dans l'onglet Réglages.
const queueSaveDb = debounce(() => saveDbNow(), 350);
let _dbUnread = false;
async function saveDbNow(){
  try{ if(_dbUnread) throw new Error('données non lues au démarrage'); await sendDb(); }
  catch(e){
    console.warn('FlightBrief: sauvegarde locale impossible.', e);
    if(window.FBNotice && window.api.trackPath) FBNotice.show({ kind:'err', key:'save', title:'Sauvegarde impossible', text:'Tes dernières modifications ne sont pas encore enregistrées sur le disque.', ms:9000 });
  }
}

