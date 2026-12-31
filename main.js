const { app, BrowserWindow, ipcMain, clipboard, shell, net, safeStorage, desktopCapturer, screen, globalShortcut, dialog, Notification, powerSaveBlocker, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { startServer, startLiveOverlayServer, startMobileAppServer, startMobileSetupServer, setLang: setServerLang } = require('./server');
const { LocalTls, startMdnsResponder, localIPv4s, HOSTNAME: MOBILE_HOSTNAME } = require('./mobile-tls');
const { FlightTracker, progressDelta, computeTouchdownZone, computeTakeoff, windComponents } = require('./tracker');
const { DataStore, writeJsonSafe, readJsonSafe } = require('./backups');
const I18N = require('./renderer/i18n.js');
require('./renderer/i18n/translations.js');
const T = s => I18N.tr(s);
const { fetchAtc, findPilots } = require('./atc');
const NetImport = require('./netimport');
const NetEvents = require('./events');
const { TwitchAuth, TwitchChat, FlightBot, mergeConfig: mergeTwitchConfig } = require('./twitch');
const Commands = require('./commands');
const { Shots } = require('./shots');
const { Cabin, mergeCfg: mergeCabinCfg } = require('./cabin');
const { exportPublicLogbook } = require('./public-logbook');
const { GitHubPages, checkToken: checkGithubToken } = require('./github-pages');
const { Prediction, SCOPE: PREDICTION_SCOPE } = require('./predictions');
const { parseAirports, createFlyData } = require('./flydata');
const { Tts } = require('./tts');
const { findStands, nearestStand } = require('./stands');
const Discord = require('./discord');

const OBS_PORT = 4813;
const LIVE_OVERLAY_PORT = 4814; // port distinct -> URL OBS différente de celle du briefing
const MOBILE_PORT = 4815; // compagnon téléphone : page d'installation (HTTP, réseau local, désactivé par défaut)
const MOBILE_HTTPS_PORT = 4816; // compagnon téléphone : l'appli (HTTPS, installable, hors ligne)
let liveState = { theme: null };
let liveOverlayState = { config: null, telemetry: null }; // overlay Twitch personnalisable (page Outil Live)
let mainWindow = null;
let obsServer = null;
let liveOverlayServer = null;
let mobileServer = null; // serveur HTTPS de l'appli
let mobileSetupServer = null; // serveur HTTP de la page d'installation
let mobileMdns = null;
let mobileServerError = null;
let mobileMdnsError = null;
let localTls = null;
let liveOverlayUpdatedAt = 0;
const tracker = new FlightTracker(path.join(__dirname, 'renderer'), app.getPath('userData'));

// Index des aéroports (OACI -> coordonnées), utilisé pour estimer la distance totale
// du trajet (départ -> arrivée saisis dans le briefing) et donc la progression en %
// affichée sur l'overlay live personnalisable.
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

let airportsByIcao = null;
let airportIndexError = null;
function loadAirportIndex() {
  if (airportsByIcao && airportsByIcao.size) return airportsByIcao;
  let map = new Map();
  try {
    map = parseAirports(JSON.parse(fs.readFileSync(findDataFile('airports.json'), 'utf-8')));
    airportIndexError = map.size ? null : 'fichier lu mais aucun aéroport reconnu (format inattendu)';
  } catch (e) {
    airportIndexError = e.message || String(e);
    logFatalError('airports-index', e);
  }
  // Index vide = on retentera au prochain appel au lieu de rester bloqué jusqu'au redémarrage.
  airportsByIcao = map;
  return map;
}
function lookupAirport(icao) {
  if (!icao) return null;
  return loadAirportIndex().get(String(icao).trim().toUpperCase()) || null;
}

/* ---------------- Robustesse au démarrage / à la fermeture ----------------
   Avant : une exception non interceptée (ex. port OBS déjà occupé par une
   précédente instance qui ne s'est pas fermée proprement, ou une autre appli)
   remontait telle quelle et faisait planter le process principal Electron
   avec une boîte de dialogue d'erreur générique et un stack trace technique
   au lancement ou à la fermeture. On journalise maintenant systématiquement
   ces erreurs dans un fichier (consultable depuis Réglages) au lieu de crasher
   silencieusement, et on empêche les causes les plus probables (deux
   instances de l'appli en même temps, port déjà utilisé). */
function crashLogPath() {
  try { return path.join(app.getPath('userData'), 'flightbrief-crash.log'); }
  catch (e) { return path.join(__dirname, 'flightbrief-crash.log'); }
}
function logFatalError(context, err) {
  const line = `[${new Date().toISOString()}] ${context} : ${err && err.stack ? err.stack : err}\n`;
  console.error(line);
  try { fs.appendFileSync(crashLogPath(), line); } catch (e) { /* rien de plus à faire */ }
}
process.on('uncaughtException', (err) => logFatalError('uncaughtException', err));
process.on('unhandledRejection', (err) => logFatalError('unhandledRejection', err));

// Empêche deux instances de FlightBrief de tourner en même temps (source la plus
// probable d'un plantage au lancement : la 2e instance ne peut pas se lier au port
// OBS déjà pris par la 1ère). Si une 2e instance est lancée, on redonne le focus
// à la fenêtre existante au lieu de planter.
// Windows : identifiant d'appli identique à "appId" (package.json). Sans lui, Windows rattache
// la fenêtre à electron.exe et affiche l'icône Electron (atome) dans la barre des tâches.
if (process.platform === 'win32') app.setAppUserModelId('com.flightbrief.app');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function dataFilePath() {
  return path.join(app.getPath('userData'), 'flightbrief-data.json');
}

// v1.5 : lecture/écriture via DataStore (écriture atomique + sauvegarde quotidienne, 7 jours
// gardés, restauration automatique si le fichier est illisible) — voir backups.js.
let _store = null;
function store() { if (!_store) _store = new DataStore(app.getPath('userData')); return _store; }
function readDb() {
  // v2.6 : données gardées en mémoire, trajets remplacés par un repère (store().points pour les lire).
  try { return store().current(); }
  catch (e) { logFatalError('db-read', e); return null; }
}

// Icône de la fenêtre : .ico sous Windows (toutes les tailles pour la barre des tâches et
// Alt+Tab), sinon .png — en prenant le premier fichier qui existe vraiment, pour ne jamais
// retomber sur l'icône Electron par défaut si l'arborescence locale diffère.
function appIconPath() {
  const names = process.platform === 'win32'
    ? ['icon.ico', 'icons/icon.ico', 'icon.png', 'icons/png/256x256.png']
    : ['icon.png', 'icons/png/512x512.png', 'icon.ico'];
  for (const n of names) {
    const p = path.join(__dirname, 'build', n);
    try { if (fs.existsSync(p)) return p; } catch (e) { /* suivant */ }
  }
  return undefined;
}

const { fit } = require('./window-state');
const MIN_SIZE = [900, 560], MINI_SIZE = [460, 118], ZOOMS = [0.9, 1, 1.1, 1.25, 1.5];
let miniFrom = null;
function createWindow() {
  const prefs = readJsonSafe(prefsFile()) || {}, first = screen.getPrimaryDisplay();
  const areas = [first, ...screen.getAllDisplays().filter(d => d.id !== first.id)].map(d => d.workArea);
  mainWindow = new BrowserWindow({
    ...fit(prefs.window, areas, { width: 1440, height: 920 }),
    minWidth: MIN_SIZE[0],
    minHeight: MIN_SIZE[1],
    backgroundColor: '#0a0d11',
    icon: appIconPath(),
    frame: false,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      zoomFactor: ZOOMS.includes(prefs.zoom) ? prefs.zoom : 1
    }
  });
  if (prefs.window && prefs.window.max) mainWindow.maximize();
  mainWindow.on('close', () => { // place et taille reprises au prochain lancement
    try { const b = miniFrom || { ...mainWindow.getNormalBounds(), max: mainWindow.isMaximized() }; savePrefs({ window: b }); } catch (e) { /* place non retenue */ }
  });
  mainWindow.webContents.on('did-start-loading', () => { progressSent.gen = null; }); // interface rechargée : tout le trajet sera renvoyé
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('maximize', () => mainWindow.webContents.send('win:maximized-change', true));
  mainWindow.on('unmaximize', () => mainWindow.webContents.send('win:maximized-change', false));
  // Sans ça, mainWindow garde une référence vers une fenêtre déjà détruite après la
  // fermeture — inoffensif la plupart du temps, mais source d'erreurs sourdes si un
  // handler IPC est appelé entre la fermeture et la fin réelle du process (cf. le
  // filet de sécurité process.exit ci-dessous, qui peut laisser une fenêtre de temps
  // avant que le process ne meure si SimConnect traîne à se libérer).
  mainWindow.on('closed', () => { mainWindow = null; miniFrom = null; });
}

// Démarre le petit serveur HTTP local qui sert la source OBS. Avant : aucune gestion
// de l'événement 'error' du serveur -> si le port était déjà occupé (ex. instance
// précédente pas totalement fermée), Node remontait une exception non interceptée
// qui plantait l'appli entière au lancement. On journalise et on continue sans
// bloquer le reste de l'appli (le briefing/logbook restent utilisables même si la
// source OBS n'a pas pu démarrer).
// Démarre les deux petits serveurs HTTP locaux (briefing + overlay live, ports
// distincts). Avant : aucune gestion de l'événement 'error' du serveur -> si un
// port était déjà occupé (ex. instance précédente pas totalement fermée), Node
// remontait une exception non interceptée qui plantait l'appli entière au
// lancement. On journalise et on continue sans bloquer le reste de l'appli.
function startObsServerSafely() {
  try {
    obsServer = startServer(OBS_PORT, () => liveState);
    obsServer.on('error', (err) => {
      logFatalError('obs-server', err);
      if (mainWindow) {
        mainWindow.webContents.send('obs:serverError',
          err.code === 'EADDRINUSE'
            ? `Le port ${OBS_PORT} est déjà utilisé (une autre instance de FlightBrief tourne peut-être déjà) — la source OBS du briefing est indisponible.`
            : (err.message || 'Erreur inconnue du serveur OBS.'));
      }
    });
  } catch (err) {
    logFatalError('obs-server-start', err);
  }
}
function startLiveOverlayServerSafely() {
  try {
    liveOverlayServer = startLiveOverlayServer(LIVE_OVERLAY_PORT, () => liveOverlayState, alertsSince, {
      getCabin: () => ({ ...cabin.publicState(), style: alertsConfig.style || {}, cmds: overlayCommandNames() }), postcardDir: postcardDir(),
      deck: { token: deckToken, state: deckState, action: deckAction },
      efb: { token: deckToken, lang: () => I18N.lang, state: efbData, action: efbAction }
    });
    liveOverlayServer.on('error', (err) => {
      logFatalError('live-overlay-server', err);
      if (mainWindow) {
        mainWindow.webContents.send('liveOverlay:serverError',
          err.code === 'EADDRINUSE'
            ? `Le port ${LIVE_OVERLAY_PORT} est déjà utilisé — l'overlay live est indisponible.`
            : (err.message || "Erreur inconnue du serveur de l'overlay live."));
      }
    });
  } catch (err) {
    logFatalError('live-overlay-server-start', err);
  }
}

/* ---- v1.7 — langue de l'appli (FR / EN / ES) : interface, overlays, mobile et messages du bot ---- */
const prefsFile = () => path.join(app.getPath('userData'), 'prefs.json');
const savePrefs = p => writeJsonSafe(prefsFile(), { ...(readJsonSafe(prefsFile()) || {}), ...p });
function applyLang(l) { I18N.use(l); setServerLang(I18N.lang); }
ipcMain.on('i18n:getLang', evt => { evt.returnValue = I18N.lang; });
ipcMain.handle('i18n:setLang', (evt, l) => {
  applyLang(I18N.pick(l));
  try { savePrefs({ lang: I18N.lang }); } catch (e) { /* best effort */ }
  return I18N.lang;
});

app.whenReady().then(() => {
  if (!gotLock) return;
  applyLang((readJsonSafe(prefsFile()) || {}).lang || I18N.pick(app.getLocale()));
  startObsServerSafely();
  startLiveOverlayServerSafely();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  try { store().flushSync(); } catch (e) { /* ignoré */ }
  tracker.disconnect();
  try { twitchChat.stop(true); } catch (e) { /* ignoré */ }
  stopMobileServer();
  if (obsServer) { try { obsServer.close(); } catch (e) { /* déjà fermé */ } }
  if (liveOverlayServer) { try { liveOverlayServer.close(); } catch (e) { /* déjà fermé */ } }
  if (process.platform !== 'darwin') {
    app.quit();
    // Filet de sécurité : si un vol était en cours de tracking au moment de la fermeture,
    // le handle SimConnect natif (node-simconnect, hors de notre contrôle) peut rester
    // ouvert un instant et empêcher le process de terminer complètement — obligeant
    // jusqu'ici à le tuer depuis le Gestionnaire des tâches avant de pouvoir relancer
    // l'appli (le verrou d'instance unique refusant la nouvelle instance tant que
    // l'ancien process est encore vivant). On force donc la sortie du process 1,5 s après
    // app.quit() si celui-ci n'a pas suffi entre-temps.
    setTimeout(() => { app.exit(0); }, 1500);
  }
});

app.on('before-quit', () => {
  try { store().flushSync(); } catch (e) { /* ignoré */ }
  tracker.disconnect();
  try { twitchChat.stop(true); } catch (e) { /* ignoré */ }
  stopMobileServer();
  if (obsServer) { try { obsServer.close(); } catch (e) { /* déjà fermé */ } }
  if (liveOverlayServer) { try { liveOverlayServer.close(); } catch (e) { /* déjà fermé */ } }
});

/* ---------------- Stockage local ---------------- */
// Texte JSON sans les trajets ; l'interface les demande un par un (db:path) quand elle en a besoin.
ipcMain.handle('db:load', () => {
  if (!store().load()) return null;
  return JSON.stringify(fixTouchdownZones(store().current()));
});
ipcMain.on('db:path', (evt, key) => { evt.returnValue = store().pathJson(String(key)); });

// Correctif pistes parallèles (v1.3.3) : les vols déjà enregistrés gardaient une zone de
// toucher calculée sur la mauvaise piste (34C au lieu de 34R…). On la recalcule à la lecture
// à partir du point de toucher mémorisé ; le renderer réenregistre le fichier à sa prochaine
// sauvegarde. Idempotent : sans effet quand la piste trouvée est déjà la bonne.
function fixTouchdownZones(db) {
  if (!db || !Array.isArray(db.logbook)) return db;
  for (const f of db.logbook) {
    // v2.2 : décollage (piste de départ, lâcher des roues) complété pour les vols déjà enregistrés.
    const tk = f && f.trackData;
    if (tk && tk.takeoff === undefined && tk.path) {
      const dep = String(f.dep || (tk.depGuess && tk.depGuess.icao) || '').toUpperCase();
      try { tk.takeoff = computeTakeoff(store().points(tk.path), dep, path.join(__dirname, 'renderer')); } catch (e) { tk.takeoff = null; }
    }
    const td = f && f.trackData && f.trackData.touchdown;
    if (!td || !td.zone || td.lat == null || td.lon == null) continue;
    const arr = String(f.arr || (f.trackData.arrGuess && f.trackData.arrGuess.icao) || '').toUpperCase();
    // Zone déjà complète et calculée pour le bon terrain : rien à refaire (évite de lire runways.json au démarrage).
    if (td.zone.thresholdLat != null && (td.windDir == null || td.crosswindKt != null) && (!f.trackData.arrGuess || f.trackData.arrGuess.icao === arr)) continue;
    try {
      const zone = computeTouchdownZone(td, arr, path.join(__dirname, 'renderer'));
      // v1.5 : on complète aussi les zones d'avant la 1.5 (sans géométrie de piste, utile à
      // l'approche 3D) et le vent traversier quand le vent a été mesuré.
      if (zone && (zone.runway !== td.zone.runway || td.zone.thresholdLat == null)) td.zone = zone;
      if (td.windDir != null && td.crosswindKt == null && td.zone && td.zone.runwayHdg != null) {
        const wc = windComponents(td.windDir, td.windKt, td.zone.runwayHdg);
        if (wc) { td.headwindKt = wc.headwindKt; td.crosswindKt = wc.crosswindKt; }
      }
    } catch (e) { /* on garde l'ancienne zone */ }
  }
  return db;
}
ipcMain.handle('db:save', (evt, text) => store().saveText(String(text)));

/* ---------------- v1.5 — sauvegardes ---------------- */
ipcMain.handle('backups:list', () => store().list().map(b => store().summary(b)));
ipcMain.handle('backups:now', () => { const p = store().dailyBackup(true); return { ok: !!p }; });
ipcMain.handle('backups:restore', (evt, name) => {
  try { store().restore(name); return { ok: true }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('backups:openFolder', () => { fs.mkdirSync(store().backupDir, { recursive: true }); shell.openPath(store().backupDir); return true; });
ipcMain.handle('backups:recoveryInfo', () => store().lastRecovery);
ipcMain.handle('app:reload', () => { if (mainWindow) mainWindow.reload(); return true; });
ipcMain.handle('obs:getPort', () => OBS_PORT);
ipcMain.handle('obs:getLiveOverlayPort', () => LIVE_OVERLAY_PORT);
ipcMain.handle('clipboard:write', (evt, text) => { clipboard.writeText(text); return true; });
ipcMain.handle('shell:openExternal', (evt, url) => {
  const u = String(url || '');
  // Liens web, ou fichiers de l'appli (cartes postales) : rien d'autre ne s'ouvre d'ici.
  const ok = /^https?:\/\//i.test(u) || (/^file:/i.test(u) && (() => { try { return require('url').fileURLToPath(u).startsWith(app.getPath('userData')); } catch (e) { return false; } })());
  if (ok) shell.openExternal(u);
  return ok;
});
ipcMain.handle('app:getDataPath', () => dataFilePath());

/* ---------------- Vérification des mises à jour ----------------
   Interroge l'API GitHub (dernière release publiée du dépôt) et compare le tag à la
   version installée. Aucune donnée n'est envoyée : simple GET public, sans jeton.
   Le téléchargement se fait depuis la landing page, jamais automatiquement. */
const UPDATE_REPO = 'LLCenLive/FlightBrief';
const UPDATE_LANDING_URL = 'https://llcenlive.github.io/FlightBrief/';
function parseSemver(v) {
  const m = String(v || '').trim().replace(/^v/i, '').match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  return m ? [+m[1], +(m[2] || 0), +(m[3] || 0)] : null;
}
function isNewerVersion(remote, local) {
  const a = parseSemver(remote), b = parseSemver(local);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) { if (a[i] !== b[i]) return a[i] > b[i]; }
  return false;
}
// v1.9 — version Microsoft Store (MSIX) : c'est le Store qui installe les mises à jour.
// On n'annonce rien et on ne télécharge rien depuis GitHub (interdit par les règles du Store).
const IS_STORE = !!process.windowsStore;
async function checkForUpdate() {
  const current = app.getVersion();
  if (IS_STORE) return { ok: true, current, latest: current, available: false, store: true };
  try {
    const res = await net.fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, {
      headers: { 'Accept': 'application/vnd.github+json', 'User-Agent': `FlightBrief/${current}` }
    });
    if (!res.ok) return { ok: false, current, error: 'HTTP ' + res.status };
    const rel = await res.json();
    const latest = String(rel.tag_name || rel.name || '').replace(/^v/i, '');
    return {
      ok: true, current, latest,
      available: !rel.draft && !rel.prerelease && isNewerVersion(latest, current),
      name: rel.name || ('v' + latest),
      notes: typeof rel.body === 'string' ? rel.body.slice(0, 4000) : '',
      publishedAt: rel.published_at || null,
      url: UPDATE_LANDING_URL
    };
  } catch (e) {
    return { ok: false, current, error: e && e.message ? e.message : String(e) };
  }
}
ipcMain.handle('app:getVersion', () => app.getVersion());

/* ---- v1.9 — « Signaler un bug » (voir bugreport.js) : rien n'est envoyé sans le pilote ---- */
const BugReport = require('./bugreport');
ipcMain.handle('bug:prepare', (evt, o) => {
  o = o || {};
  const ctx = { home: os.homedir(), user: (() => { try { return os.userInfo().username; } catch (e) { return ''; } })() };
  let crash = '';
  try { crash = fs.readFileSync(crashLogPath(), 'utf-8').slice(-20000); } catch (e) { /* pas d'erreur enregistrée */ }
  const ui = (Array.isArray(o.uiErrors) ? o.uiErrors : []).slice(-20).map(String).join('\n');
  const st = twitchStatus || {};
  const diag = {
    'FlightBrief': app.getVersion() + (app.isPackaged ? '' : ' (dev)'),
    'Windows / système': `${os.type()} ${os.release()} ${process.arch}`,
    'Electron / Chrome': `${process.versions.electron} / ${process.versions.chrome}`,
    'Langue': I18N.lang,
    'Simulateur': liveTrack.connected ? `connecté${liveTrack.sim ? ' (' + liveTrack.sim + ')' : ''}${liveTrack.tracking ? ', vol en cours' : ''}` : 'non connecté',
    'Bot Twitch': twitchConfig.enabled ? `activé, ${st.state || 'déconnecté'}${st.anonymous ? ' (lecture seule)' : ''}` : 'désactivé',
    'À bord': cabin.cfg.enabled ? 'activé' : 'désactivé',
    'Fonctions streaming': o.streamer == null ? null : (o.streamer ? 'oui' : 'non'),
    'Vols dans le logbook': o.flights,
    'Écran': o.screen,
    'Appli ouverte depuis': `${Math.round(process.uptime() / 60)} min`
  };
  const logs = BugReport.tailLog(crash, ctx, 30).concat(BugReport.tailLog(ui, ctx, 10).map(l => '[interface] ' + l));
  return { diag, logs };
});
ipcMain.handle('bug:open', (evt, r) => {
  const { url, truncated } = BugReport.issueUrl(r || {}, (require('./package.json').repository || {}).url);
  if (!url.startsWith(BugReport.REPO_URL + '/issues/new?')) return { ok: false };
  shell.openExternal(url);
  return { ok: true, truncated, text: BugReport.reportMarkdown(r || {}) };
});
ipcMain.handle('bug:text', (evt, r) => BugReport.reportMarkdown(r || {}));
// Notes de la release GitHub d'une version donnée (repli du changelog intégré à l'appli).
ipcMain.handle('app:releaseNotes', async (evt, version) => {
  const v = String(version || '').replace(/^v/i, '');
  if (!/^\d+\.\d+\.\d+$/.test(v)) return null;
  for (const tag of ['v' + v, v]) {
    try {
      const res = await net.fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/tags/${tag}`, {
        headers: { 'Accept': 'application/vnd.github+json', 'User-Agent': `FlightBrief/${app.getVersion()}` }
      });
      if (!res.ok) continue;
      const rel = await res.json();
      return { version: v, name: rel.name || tag, notes: typeof rel.body === 'string' ? rel.body.slice(0, 6000) : '', publishedAt: rel.published_at || null };
    } catch (e) { /* hors ligne : pas de notes */ }
  }
  return null;
});
ipcMain.handle('app:checkUpdate', () => checkForUpdate());
ipcMain.on('live:update', (evt, data) => { liveState = data; });
// Overlay Twitch personnalisable (Outil Live) : le renderer pousse à la fois la
// config (champs affichés + style, choisis par le user) et la télémétrie live ;
// l'overlay servi par le serveur local (route /live) affiche le tout en direct.
ipcMain.on('live:updateOverlay', (evt, data) => {
  liveOverlayState = { ...liveOverlayState, ...data };
  if (data && data.telemetry) liveOverlayUpdatedAt = Date.now();
});
ipcMain.handle('airport:lookup', (evt, icao) => lookupAirport(icao));
ipcMain.handle('airport:runways', (evt, icao) => runwayIndex()[String(icao || '').toUpperCase()] || []);
ipcMain.handle('airport:indexInfo', () => { const m = loadAirportIndex(); return { count: m.size, error: airportIndexError }; });

/* ---------------- Compagnon mobile (PWA sur le réseau local) ----------------
   Le téléphone ouvre http://<IP du PC>:4815/?t=<jeton>. Le jeton (aléatoire, stocké à
   côté des données) empêche un autre appareil du même réseau de lire le logbook sans
   avoir scanné le QR code. Régénérer le jeton invalide les anciens liens installés. */
function mobileTokenPath() { return path.join(app.getPath('userData'), 'mobile-token.txt'); }
let _mobileToken = null;
function getMobileToken() {
  if (_mobileToken) return _mobileToken;
  try { _mobileToken = fs.readFileSync(mobileTokenPath(), 'utf-8').trim(); } catch (e) { _mobileToken = null; }
  if (!_mobileToken || _mobileToken.length < 8) regenMobileToken();
  return _mobileToken;
}
function regenMobileToken() {
  _mobileToken = crypto.randomBytes(9).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  try { fs.mkdirSync(path.dirname(mobileTokenPath()), { recursive: true }); fs.writeFileSync(mobileTokenPath(), _mobileToken, 'utf-8'); } catch (e) { logFatalError('mobile-token', e); }
  return _mobileToken;
}

// Adresses IPv4 locales de ce PC (Wi-Fi / Ethernet), les réseaux privés en premier.
function lanAddresses() {
  const out = [];
  const ifaces = os.networkInterfaces();
  Object.keys(ifaces).forEach(name => (ifaces[name] || []).forEach(i => {
    const fam = typeof i.family === 'string' ? i.family : (i.family === 4 ? 'IPv4' : 'IPv6');
    if (fam !== 'IPv4' || i.internal) return;
    if (/^169\.254\./.test(i.address)) return; // auto-IP sans réseau
    const priv = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address);
    const virtual = /vethernet|virtualbox|vmware|wsl|hyper-v|docker|loopback|tailscale|zerotier/i.test(name);
    out.push({ name, address: i.address, score: (priv ? 2 : 0) + (virtual ? -3 : 0) });
  }));
  return out.sort((a, b) => b.score - a.score);
}

// Données envoyées au téléphone : le logbook, les carrières/tours, le hangar et le profil,
// avec les trajets GPS allégés (≤ 150 points par vol) pour rester léger sur mobile.
let _mobileDbCache = { rev: -1, payloadBase: null };
const _mobilePaths = new Map(); // repère -> trajet allégé (un trajet enregistré ne change plus)
function mobilePath(p) {
  if (!p || !p.$ref) return downsamplePath(p, 150);
  const k = p.$ref + '@' + store().loads;
  if (!_mobilePaths.has(k)) _mobilePaths.set(k, downsamplePath(store().points(p), 150));
  return _mobilePaths.get(k);
}
function downsamplePath(pathPts, max) {
  if (!Array.isArray(pathPts) || pathPts.length < 2) return [];
  const step = Math.max(1, Math.ceil(pathPts.length / max));
  const out = [];
  for (let i = 0; i < pathPts.length; i += step) out.push([+pathPts[i].lat.toFixed(4), +pathPts[i].lon.toFixed(4)]);
  const last = pathPts[pathPts.length - 1];
  out.push([+last.lat.toFixed(4), +last.lon.toFixed(4)]);
  return out;
}
function buildMobilePayloadBase() {
  const db = readDb() || {};
  if (_mobileDbCache.payloadBase && _mobileDbCache.rev === store().rev) return _mobileDbCache.payloadBase;
  let mtimeMs = 0;
  try { mtimeMs = fs.statSync(dataFilePath()).mtimeMs; } catch (e) { mtimeMs = 0; }
  const logbook = (db.logbook || []).map(f => {
    const out = { ...f };
    if (f.trackData) {
      const td = f.trackData;
      out.trackData = {
        distanceNm: td.distanceNm, maxAltFt: td.maxAltFt, maxIasKt: td.maxIasKt,
        landingRateFpm: td.landingRateFpm != null ? td.landingRateFpm : td.landingRate,
        fuelUsedLbs: td.fuelUsedLbs, bounceCount: td.bounceCount, turnStats: td.turnStats,
        simAircraft: td.simAircraft || null,
        touchdown: td.touchdown ? { lat: td.touchdown.lat, lon: td.touchdown.lon, vsFpm: td.touchdown.vsFpm, zone: td.touchdown.zone || null } : null,
        phases: Array.isArray(td.phases) ? td.phases.map(p => ({ phase: p.phase, durationSec: p.durationSec, distanceNm: p.distanceNm, minAltFt: p.minAltFt, maxAltFt: p.maxAltFt, avgIasKt: p.avgIasKt, maxIasKt: p.maxIasKt })) : [],
        path: mobilePath(td.path),
        screenshots: Array.isArray(td.screenshots) ? td.screenshots : [] // v1.8 : photos du vol sur le téléphone
      };
    }
    return out;
  });
  const icaos = new Set();
  logbook.forEach(f => { if (f.dep) icaos.add(String(f.dep).toUpperCase()); if (f.arr) icaos.add(String(f.arr).toUpperCase()); });
  (db.careers || []).forEach(c => (c.tours || []).forEach(t => (t.legs || []).forEach(l => { if (l.dep) icaos.add(l.dep); if (l.arr) icaos.add(l.arr); })));
  const airports = {};
  icaos.forEach(icao => { const a = lookupAirport(icao); if (a) airports[icao] = [a.lat, a.lon, a.name]; });
  const p = db.userProfile || {};
  const base = {
    appVersion: app.getVersion(),
    profile: { firstName: p.firstName || '', network: p.network || '', homeBase: p.homeBase || '', twitchHandle: p.twitchHandle || '', landingThresholds: p.landingThresholds || null, planeIcon: db.planeIcon || 'airliner', units: db.units || null, streamer: p.twitchFeatures !== false },
    logbook, careers: db.careers || [], hangar: db.hangar || [], airports,
    dataUpdatedAt: mtimeMs ? new Date(mtimeMs).toISOString() : null
  };
  _mobileDbCache = { rev: store().rev, payloadBase: base };
  return base;
}
function buildMobilePayload() {
  const t = liveOverlayState.telemetry || null;
  const fresh = t && t.altFt != null && (Date.now() - liveOverlayUpdatedAt) < 20000;
  return { ...buildMobilePayloadBase(), generatedAt: new Date().toISOString(), live: fresh ? t : null };
}

/* ---- v1.8 — Téléphone : onglet Stream (bot, paris, passagers, télécommande) et photos ---- */
function buildMobileStream() {
  const bet = flightBot.betState();
  const cs = cabin.publicState ? cabin.publicState() : {};
  const st = twitchStatus || {};
  return {
    at: new Date().toISOString(),
    enabled: !!twitchConfig.enabled,
    bot: { name: (twitchConfig.botName || 'FlightBot').trim(), state: st.state || 'disconnected', channel: st.channel || twitchConfig.channel || '', anonymous: !!st.anonymous, canSpeak: twitchChat.canSpeak() },
    bet: { state: bet.state, count: bet.count, openedAt: bet.openedAt, lockedAt: bet.lockedAt,
      guesses: bet.guesses.slice(-12).reverse().map(g => ({ name: g.name, fpm: g.fpm })),
      result: bet.result ? { actual: bet.result.actual, icao: bet.result.icao, winner: bet.result.winner ? { name: bet.result.winner.name, fpm: bet.result.winner.fpm, diff: bet.result.winner.diff } : null, podium: bet.result.podium || [] } : null },
    leaderboard: flightBot.leaderboard(5).map(p => ({ name: p.name || p.user, wins: p.wins || 0, bets: p.bets || 0 })),
    log: flightBot.log.slice(0, 20).map(e => ({ at: e.at, kind: e.kind, user: e.user || null, text: String(e.text || '').slice(0, 280) })),
    cabin: cs.enabled ? { flight: cs.flight ? { dep: cs.flight.dep, arr: cs.flight.arr, boarding: cs.flight.boarding, landed: cs.flight.landed } : null,
      passengers: (cs.passengers || []).slice(0, 60).map(p => ({ name: p.name, miles: p.miles, tier: p.tier, tierIcon: p.tierIcon, present: p.present })), nextFlyover: cs.nextFlyover || null } : null,
    remote: deckState()
  };
}
const MOBILE_REMOTE_ACTIONS = new Set(['tracker', 'shot', 'copilot', 'boarding', 'bets', 'alerts-mute', 'copilot-brief', 'watch', 'watch-ack']);
function mobileRemoteAction(a) {
  if (!MOBILE_REMOTE_ACTIONS.has(a)) return { ok: false, error: 'action' };
  return deckAction(a);
}
function mobileListShots() {
  return getShots().list().map(s => ({ name: s.name, ts: s.ts }));
}
// Miniatures redimensionnées une fois puis gardées en mémoire (le téléphone en affiche beaucoup).
const _thumbCache = new Map();
function mobileShot(name, w) {
  const file = path.join(getShots().dir, name);
  if (!fs.existsSync(file)) return null;
  const width = w ? Math.max(160, Math.min(1600, Math.round(w))) : 0;
  if (!width) return { type: /\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : 'image/jpeg', buf: fs.readFileSync(file) };
  const key = name + '@' + width;
  if (_thumbCache.has(key)) return _thumbCache.get(key);
  const img = nativeImage.createFromPath(file);
  if (img.isEmpty()) return null;
  const out = { type: 'image/jpeg', buf: img.resize({ width, quality: 'good' }).toJPEG(78) };
  _thumbCache.set(key, out);
  if (_thumbCache.size > 300) _thumbCache.delete(_thumbCache.keys().next().value);
  return out;
}

function getLocalTls() {
  if (!localTls) localTls = new LocalTls(path.join(app.getPath('userData'), 'mobile-tls'));
  return localTls;
}
// Certificat serveur à jour (IP du PC changée -> ré-émission + rechargement à chaud).
function refreshMobileCert() {
  const tls = getLocalTls().ensureServerCert();
  if (tls.changed && mobileServer && mobileServer.setSecureContext) {
    try { mobileServer.setSecureContext({ key: tls.key, cert: tls.cert }); } catch (e) { logFatalError('mobile-tls-reload', e); }
  }
  return tls;
}

function mobileStatus() {
  const token = getMobileToken();
  const addrs = lanAddresses();
  let caName = null, caFingerprint = null;
  try { caName = getLocalTls().caName(); caFingerprint = getLocalTls().caFingerprint(); } catch (e) { /* CA pas encore créée */ }
  return {
    running: !!mobileServer && !!mobileSetupServer && !mobileServerError,
    port: MOBILE_PORT, httpsPort: MOBILE_HTTPS_PORT, hostname: MOBILE_HOSTNAME, token,
    error: mobileServerError, mdnsError: mobileMdnsError, caName, caFingerprint,
    appUrl: `https://${MOBILE_HOSTNAME}:${MOBILE_HTTPS_PORT}/?t=${encodeURIComponent(token)}`,
    // Le QR code pointe vers la page d'installation (HTTP) : c'est elle qui guide l'installation
    // du certificat puis ouvre l'appli en HTTPS.
    urls: addrs.map(a => ({ iface: a.name, url: `http://${a.address}:${MOBILE_PORT}/setup?t=${encodeURIComponent(token)}` }))
  };
}

function onMobileServerError(which, port) {
  return (err) => {
    logFatalError('mobile-server-' + which, err);
    mobileServerError = err.code === 'EADDRINUSE'
      ? `Le port ${port} est déjà utilisé — le compagnon mobile est indisponible.`
      : (err.message || 'Erreur inconnue du serveur mobile.');
    stopMobileServer();
    if (mainWindow) mainWindow.webContents.send('mobile:status', mobileStatus());
  };
}

function startMobileServerSafely() {
  if (mobileServer && mobileSetupServer) { refreshMobileCert(); return mobileStatus(); }
  mobileServerError = null;
  try {
    refreshMobileCert();
    mobileServer = startMobileAppServer(MOBILE_HTTPS_PORT, {
      appVersion: app.getVersion(),
      getToken: getMobileToken, getPayload: buildMobilePayload, getLive: buildLivePayload, getAtc: buildAtcForEfb, getOfp: efbOfp,
      getStream: buildMobileStream, remoteAction: mobileRemoteAction, listShots: mobileListShots, getShot: mobileShot,
      getTls: () => refreshMobileCert()
    });
    mobileServer.on('error', onMobileServerError('https', MOBILE_HTTPS_PORT));
    mobileSetupServer = startMobileSetupServer(MOBILE_PORT, {
      getToken: getMobileToken,
      getCaDer: () => getLocalTls().caDer(),
      getSetupInfo: () => {
        refreshMobileCert();
        const st = mobileStatus();
        return { hostname: MOBILE_HOSTNAME, httpsPort: MOBILE_HTTPS_PORT, ips: localIPv4s().map(i => i.address), caName: st.caName, caFingerprint: st.caFingerprint, appVersion: app.getVersion() };
      }
    });
    mobileSetupServer.on('error', onMobileServerError('http', MOBILE_PORT));
  } catch (err) {
    logFatalError('mobile-server-start', err);
    mobileServerError = err.message || String(err);
    stopMobileServer();
  }
  // Annonce de flightbrief.local sur le réseau (Bonjour/mDNS). En cas d'échec, l'appli
  // reste joignable par l'adresse IP du PC (voir la page d'installation).
  if (!mobileMdns) {
    mobileMdnsError = null;
    mobileMdns = startMdnsResponder(err => {
      logFatalError('mobile-mdns', err);
      mobileMdnsError = `Annonce de ${MOBILE_HOSTNAME} impossible (${err.code || err.message}) — utilise l'adresse IP du PC.`;
    });
  }
  return mobileStatus();
}
function stopMobileServer() {
  [mobileServer, mobileSetupServer].forEach(s => { if (s) { try { s.close(); } catch (e) { /* déjà fermé */ } } });
  mobileServer = null;
  mobileSetupServer = null;
  if (mobileMdns) { try { mobileMdns.destroy(); } catch (e) { /* déjà fermé */ } }
  mobileMdns = null;
}
ipcMain.handle('mobile:setEnabled', (evt, enabled) => {
  if (enabled) return startMobileServerSafely();
  stopMobileServer();
  mobileServerError = null;
  return mobileStatus();
});
ipcMain.handle('mobile:getStatus', () => mobileStatus());
ipcMain.handle('mobile:regenToken', () => { regenMobileToken(); return mobileStatus(); });

/* ---------------- Barre de titre custom ---------------- */
ipcMain.handle('win:minimize', () => mainWindow && mainWindow.minimize());
ipcMain.handle('win:maximizeToggle', () => {
  if (!mainWindow) return false;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
  return mainWindow.isMaximized();
});
ipcMain.handle('win:close', () => mainWindow && mainWindow.close());
ipcMain.handle('win:isMaximized', () => mainWindow ? mainWindow.isMaximized() : false);
ipcMain.handle('win:platform', () => process.platform);
// v2.6 — taille de l'interface et mini-fenêtre. miniFrom : place de la grande fenêtre pendant la mini.
ipcMain.handle('win:zoom', (evt, f) => {
  if (!mainWindow) return 1;
  if (ZOOMS.includes(f)) { mainWindow.webContents.setZoomFactor(f); try { savePrefs({ zoom: f }); } catch (e) { /* taille non retenue */ } }
  return Math.round(mainWindow.webContents.getZoomFactor() * 100) / 100;
});
// Veille long-courrier : le PC ne se met pas en veille tout seul, l'écran peut s'éteindre.
let awakeId = null;
ipcMain.on('win:keepAwake', (evt, on) => {
  if (awakeId != null) { powerSaveBlocker.stop(awakeId); awakeId = null; }
  if (on) awakeId = powerSaveBlocker.start('prevent-app-suspension');
});
ipcMain.on('win:attention', (evt, text) => {
  if (!mainWindow || mainWindow.isFocused()) return;
  mainWindow.flashFrame(true);
  try {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title: 'FlightBrief', body: String(text).slice(0, 200), silent: true }); // le son vient de l'appli
    n.on('click', () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } });
    n.show();
  } catch (e) { /* notifications indisponibles */ }
});
// opt : en ouvrant, place pour les sous-titres ; en fermant, demande du Stream Deck (la fenêtre retourne d'où elle vient).
ipcMain.handle('win:mini', async (evt, on, opt) => {
  if (!mainWindow || !!miniFrom === on) return;
  if (on) {
    const min = mainWindow.isMinimized();
    if (min) {
      mainWindow.showInactive(); // sans prendre le clavier au simulateur
      await new Promise(r => setTimeout(r, 250)); // Windows finit de restaurer la fenêtre, sinon il remplace la taille de la mini
      if (!mainWindow || miniFrom) return;
    }
    const max = mainWindow.isMaximized(), z = mainWindow.webContents.getZoomFactor(), size = [MINI_SIZE[0], MINI_SIZE[1] + (opt ? 60 : 0)].map(v => Math.round(v * z)); // une bande en bas pour les sous-titres
    if (max) mainWindow.unmaximize();
    const b = mainWindow.getNormalBounds(), a = screen.getDisplayMatching(b).workArea;
    miniFrom = { ...b, max, min };
    mainWindow.setMinimumSize(...size);
    mainWindow.setBounds({ x: a.x + a.width - size[0] - 16, y: a.y + 16, width: size[0], height: size[1] });
    mainWindow.setAlwaysOnTop(true, 'screen-saver'); // au-dessus d'un simulateur en plein écran fenêtré
  } else {
    const { max, min, ...b } = miniFrom; miniFrom = null;
    mainWindow.setAlwaysOnTop(false);
    mainWindow.setBounds(b);
    mainWindow.setMinimumSize(...MIN_SIZE);
    if (max) mainWindow.maximize();
    if (min && opt) mainWindow.minimize();
  }
});

/* ---------------- Suivi de vol (SimConnect / X-Plane) ---------------- */
// v2.5 — simulateur choisi dans Réglages → Simulateur : 'auto' (MSFS ou X-Plane), 'msfs', 'xplane'.
let simCfg = { sim: 'auto', xplaneHost: '127.0.0.1', xplanePort: 49000 };
function trackerOpts() { return { ...simCfg }; }
ipcMain.handle('tracker:setSimConfig', (evt, c) => {
  c = c || {};
  simCfg = {
    sim: ['auto', 'msfs', 'xplane'].includes(c.sim) ? c.sim : 'auto',
    xplaneHost: String(c.xplaneHost || '127.0.0.1').trim().slice(0, 100) || '127.0.0.1',
    xplanePort: Math.min(65535, Math.max(1, parseInt(c.xplanePort, 10) || 49000))
  };
  return simCfg;
});
ipcMain.handle('tracker:connect', async () => {
  try {
    const res = await tracker.connect(trackerOpts());
    return res;
  } catch (e) {
    return { ok: false, error: e.message };
  }
});
ipcMain.handle('tracker:disconnect', () => { tracker.disconnect(); return true; });
ipcMain.handle('tracker:isConnected', () => tracker.isConnected());
ipcMain.handle('tracker:stopTracking', () => tracker.stopTracking());
// Récupération après crash/fermeture inattendue : voir tracker.js _writeSnapshot/loadPendingSnapshot.
ipcMain.handle('tracker:loadPendingFlight', evt => {
  if (tracker._connected) evt.sender.send('tracker:status', { connected: true, sim: tracker._simName }); // interface rechargée : elle a oublié la liaison
  return tracker.loadPendingSnapshot();
});
ipcMain.handle('tracker:clearPendingFlight', () => { tracker.clearPendingSnapshot(); return true; });

/* ---------------- Vol en direct pour le téléphone (/api/live) ----------------
   Le process principal reçoit directement les événements du tracker : il garde ici un
   état compact du vol en cours (position, télémétrie, trajet allégé, phases) que l'appli
   téléphone interroge toutes les 2 s sur l'onglet « Vol en direct ». */
let liveTrack = { connected: false, tracking: false, sim: null, startedAt: null, aircraft: null, pos: null, path: [], phases: [], distanceNm: 0, durationMin: 0, landed: null, ended: null, updatedAt: 0 };
function liveTrackPath(pathPts) {
  if (!Array.isArray(pathPts) || !pathPts.length) return [];
  const max = 400, step = Math.max(1, Math.ceil(pathPts.length / max)), out = [];
  for (let i = 0; i < pathPts.length; i += step) out.push([+pathPts[i].lat.toFixed(4), +pathPts[i].lon.toFixed(4)]);
  const last = pathPts[pathPts.length - 1];
  out.push([+last.lat.toFixed(4), +last.lon.toFixed(4)]);
  return out;
}
tracker.on('status', d => {
  liveTrack.connected = !!(d && d.connected);
  if (d && d.sim) liveTrack.sim = d.sim;
  if (!liveTrack.connected && !d.suspended) { liveTrack.tracking = false; liveTrack.pos = null; }
  liveTrack.updatedAt = Date.now();
});
tracker.on('flight-start', d => {
  liveTrack = { ...liveTrack, connected: true, tracking: true, startedAt: new Date(d.startedAt).toISOString(), aircraft: d.aircraft || null, path: [], phases: [], distanceNm: 0, durationMin: 0, landed: null, ended: null, updatedAt: Date.now() };
});
tracker.on('telemetry', d => {
  if (d.lat == null || d.lon == null) return;
  liveTrack.pos = { lat: d.lat, lon: d.lon, altFt: d.altFt, iasKt: d.iasKt, gsKt: d.gsKt, vsFpm: d.vsFpm, headingDeg: d.headingDeg, comFreqMhz: d.comFreqMhz, onGround: !!d.onGround, phase: d.phase };
  liveTrack.connected = true;
  liveTrack.updatedAt = Date.now();
});
tracker.on('flight-progress', d => {
  liveTrack.path = liveTrackPath(d.path);
  liveTrack.phases = (d.phases || []).map(p => ({ phase: p.phase, durationSec: p.durationSec }));
  liveTrack.distanceNm = d.distanceNm || 0;
  liveTrack.durationMin = d.durationMin || 0;
  liveTrack.maxAltFt = d.maxAltFt;
  liveTrack.depGuess = d.depGuess ? { icao: d.depGuess.icao, name: d.depGuess.name } : null;
});
tracker.on('flight-landed', d => { liveTrack.landed = { landingRateFpm: d.landingRate, bounceCount: d.bounceCount }; });
tracker.on('flight-end', d => {
  liveTrack.tracking = false;
  liveTrack.ended = { at: new Date().toISOString(), durationMin: d.durationMin, distanceNm: d.distanceNm, landingRateFpm: d.landingRateFpm, bounceCount: d.bounceCount, maxAltFt: d.maxAltFt, dep: d.depGuess && d.depGuess.icao, arr: d.arrGuess && d.arrGuess.icao };
  liveTrack.path = liveTrackPath(d.path);
});
function buildLivePayload() {
  const t = liveOverlayState.telemetry || {};
  const dep = (t.dep || (liveTrack.depGuess && liveTrack.depGuess.icao) || '').toUpperCase() || null;
  const arr = (t.arr || '').toUpperCase() || null;
  const pos = liveTrack.pos;
  const posAgeSec = liveTrack.updatedAt ? Math.round((Date.now() - liveTrack.updatedAt) / 1000) : null;
  const ap = icao => { const a = icao && lookupAirport(icao); return a ? { icao: a.icao, name: a.name, lat: a.lat, lon: a.lon } : null; };
  return {
    serverTime: new Date().toISOString(),
    connected: liveTrack.connected, tracking: liveTrack.tracking, sim: liveTrack.sim,
    startedAt: liveTrack.startedAt, aircraft: liveTrack.aircraft,
    callsign: t.callsign || null, dep: ap(dep) || (dep ? { icao: dep } : null), arr: ap(arr) || (arr ? { icao: arr } : null),
    pos, posAgeSec,
    phase: (liveTrack.phases.length ? liveTrack.phases[liveTrack.phases.length - 1].phase : null) || (pos && pos.phase) || null,
    phases: liveTrack.phases, path: liveTrack.path,
    distanceNm: liveTrack.distanceNm, durationMin: liveTrack.durationMin, maxAltFt: liveTrack.maxAltFt || null,
    progressPct: t.progressPct != null ? t.progressPct : null,
    landed: liveTrack.landed, watch: watchUi,
    // Résumé du dernier vol terminé, gardé 45 min pour l'afficher sur le téléphone.
    ended: liveTrack.ended && (Date.now() - new Date(liveTrack.ended.at)) < 45 * 60000 ? liveTrack.ended : null
  };
}

// Dernière télémétrie reçue (état affiché sur le Stream Deck).
let lastTelemetry = null;
tracker.on('telemetry', d => { lastTelemetry = d; });
tracker.on('status', d => { if (!(d && d.connected)) lastTelemetry = null; });

tracker.on('status', data => mainWindow && mainWindow.webContents.send('tracker:status', data));
tracker.on('telemetry', data => mainWindow && mainWindow.webContents.send('tracker:telemetry', data));
tracker.on('fast-agl', data => mainWindow && mainWindow.webContents.send('tracker:fastAgl', data));
tracker.on('flight-start', data => mainWindow && mainWindow.webContents.send('tracker:flight-start', data));
tracker.on('flight-landed', data => mainWindow && mainWindow.webContents.send('tracker:flight-landed', data));
tracker.on('flight-end', data => mainWindow && mainWindow.webContents.send('tracker:flight-end', data));
tracker.on('flight-rejected', data => mainWindow && mainWindow.webContents.send('tracker:flight-rejected', data));
// Phases + rapport détaillé mis à jour en direct au fil du vol (voir tracker.js) —
// affichés désormais directement dans la page Briefing, plus seulement à la fin
// dans la vue synthétique de l'onglet Carte du Logbook.
const progressSent = { gen: null, n: 0 }; // remis à zéro au rechargement de l'interface (createWindow)
tracker.on('flight-progress', data => { if (mainWindow) mainWindow.webContents.send('tracker:progress', progressDelta(progressSent, data)); });
['flight-resumed', 'go-around', 'touch-and-go'].forEach(n => tracker.on(n, data => mainWindow && mainWindow.webContents.send('tracker:' + n, data)));
// v2.6 — Liaison perdue en vol : nouvelle tentative toutes les 15 s tant que le vol est gardé.
let resumeTimer = null;
tracker.on('status', d => {
  clearInterval(resumeTimer); resumeTimer = null;
  if (d && d.suspended) resumeTimer = setInterval(() => { if (tracker.isSuspended() && !tracker.isConnected()) tracker.connect(trackerOpts()).catch(() => {}); }, 15000);
});
tracker.on('error', err => logFatalError('tracker', err));


/* =========================================================
   v1.5 — Mise à jour en un clic (electron-updater, Releases GitHub)
   ---------------------------------------------------------
   La détection reste celle d'avant (API GitHub, voir checkForUpdate). Quand l'utilisateur
   clique « Mettre à jour maintenant », electron-updater lit latest.yml dans la Release,
   télécharge l'installeur, puis relance l'appli à jour. L'installeur n'étant pas signé,
   aucune vérification de signature n'est configurée (publisherName absent).
   Si la Release ne contient pas latest.yml, on retombe sur la page de téléchargement.
   ========================================================= */
let _autoUpdater = null;
function getAutoUpdater() {
  if (_autoUpdater) return _autoUpdater;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.setFeedURL({ provider: 'github', owner: 'LLCenLive', repo: 'FlightBrief' });
  const send = (ch, d) => mainWindow && mainWindow.webContents.send(ch, d);
  autoUpdater.on('download-progress', p => send('update:progress', { percent: Math.round(p.percent || 0), transferred: p.transferred, total: p.total, bytesPerSecond: p.bytesPerSecond }));
  autoUpdater.on('update-downloaded', info => send('update:downloaded', { version: info && info.version }));
  autoUpdater.on('error', err => send('update:error', { error: (err && err.message) || String(err) }));
  _autoUpdater = autoUpdater;
  return autoUpdater;
}
ipcMain.handle('update:download', async () => {
  if (IS_STORE) return { ok: false, error: 'Version Microsoft Store : les mises à jour arrivent par le Store.' };
  if (!app.isPackaged) return { ok: false, error: "Mise à jour automatique indisponible en mode développement (npm start).", fallbackUrl: UPDATE_LANDING_URL };
  try {
    const u = getAutoUpdater();
    const r = await u.checkForUpdates();
    if (!r || !r.updateInfo || !isNewerVersion(r.updateInfo.version, app.getVersion())) return { ok: false, error: 'Aucune version plus récente trouvée dans la Release.', fallbackUrl: UPDATE_LANDING_URL };
    u.downloadUpdate().catch(err => mainWindow && mainWindow.webContents.send('update:error', { error: err.message || String(err) }));
    return { ok: true, version: r.updateInfo.version };
  } catch (e) {
    return { ok: false, error: e.message || String(e), fallbackUrl: UPDATE_LANDING_URL };
  }
});
ipcMain.handle('update:install', () => {
  try {
    tracker.disconnect();
    try { twitchChat.stop(true); } catch (e) { /* ignoré */ }
    setImmediate(() => getAutoUpdater().quitAndInstall(true, true));
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});

/* =========================================================
   v1.5 — Contrôleurs en ligne VATSIM + IVAO (carte et panneau ATC du Briefing)
   ========================================================= */
// v1.7 — EFB : contrôleurs en ligne autour de l'avion (ou du départ), contours allégés pour le téléphone.
async function buildAtcForEfb(q) {
  const nets = { vatsim: q.get('vatsim') !== '0', ivao: q.get('ivao') !== '0' };
  const r = await fetchAtc((url, o) => net.fetch(url, o), { networks: nets, cacheDir: path.join(app.getPath('userData'), 'atc-data'), lookupAirport });
  const t = liveOverlayState.telemetry || {};
  const c = liveTrack.pos || lookupAirport((t.arr || t.dep || '').toUpperCase()) || null;
  const near = (lat, lon) => !c || (Math.abs(lat - c.lat) < 12 && Math.abs(((lon - c.lon + 540) % 360) - 180) < 18);
  const thin = ring => ring.filter((p, i) => i % Math.max(1, Math.ceil(ring.length / 80)) === 0).map(p => [+p[0].toFixed(3), +p[1].toFixed(3)]);
  const stations = [];
  ['vatsim', 'ivao'].forEach(n => (((r[n] && r[n].ok) ? r[n].stations : null) || []).forEach(s => {
    const at = s.ap || (s.pos ? { lat: s.pos[0], lon: s.pos[1] } : null) || (s.poly && s.poly[0] && s.poly[0][0] ? { lat: s.poly[0][0][0], lon: s.poly[0][0][1] } : null);
    if (!at || !near(at.lat, at.lon)) return;
    stations.push({ network: s.network || n, callsign: s.callsign, facility: s.facility, frequency: s.frequency, name: s.name || s.sector || null,
      ap: s.ap ? { icao: s.ap.icao, lat: s.ap.lat, lon: s.ap.lon } : null, pos: s.pos || null, poly: s.poly ? s.poly.map(thin) : null });
  }));
  return { at: new Date().toISOString(), stations };
}
function efbOfp() {
  const o = (readDb() || {}).ofp;
  return o ? { dep: o.dep, arr: o.arr, callsign: o.callsign, aircraft: o.aircraft, route: o.route, airac: o.airac, cruiseAltFt: o.cruiseAltFt, generatedAt: o.generatedAt, navlog: o.navlog || [], planHtml: o.planHtml || '' } : null;
}

/* ---- v1.7 — plugin Stream Deck : code d'appairage, état affiché sur les touches, actions ---- */
let _deckToken = null, deckUi = {}, watchUi = null; // watchUi : veille long-courrier
function deckToken() {
  if (_deckToken) return _deckToken;
  const p = readJsonSafe(prefsFile()) || {};
  if (!p.deckToken) { p.deckToken = crypto.randomBytes(12).toString('hex'); try { writeJsonSafe(prefsFile(), p); } catch (e) { /* best effort */ } }
  return (_deckToken = p.deckToken);
}
function deckState() {
  const t = lastTelemetry || {}, ot = liveOverlayState.telemetry || {};
  return {
    ok: true, lang: I18N.lang, connected: !!liveTrack.connected, flying: t.phase === 'airborne', phase: currentDetailedPhase(),
    altFt: t.altFt != null ? t.altFt : null, gsKt: t.gsKt != null ? t.gsKt : null, vsFpm: t.vsFpm != null ? t.vsFpm : null, hdg: t.headingDeg != null ? t.headingDeg : null,
    etaIso: ot.etaIso || null, todMin: ot.todMin != null ? ot.todMin : null, arr: (ot.arr || '').toUpperCase() || null,
    bets: flightBot.betState().state, boarding: !!(cabin.flight && cabin.flight.boarding), ...deckUi, watch: watchUi, mini: !!miniFrom
  };
}
const DECK_ACTIONS = new Set(['tracker', 'shot', 'copilot', 'copilot-vol+', 'copilot-vol-', 'alerts-vol+', 'alerts-vol-', 'alerts-mute', 'boarding', 'bets', 'copilot-brief', 'watch', 'watch-ack', 'mini']);
function deckAction(a) {
  if (!DECK_ACTIONS.has(a)) return { ok: false, error: 'action' };
  if (mainWindow) mainWindow.webContents.send('deck:action', a); // mêmes fonctions que les boutons de l'appli
  return deckState();
}
/* ---- v1.9 — appli FlightBrief dans l'EFB de MSFS 2024 (dossier efb/, page renderer/efb-sim) ---- */
const EfbPackage = require('./efb-package');
const efbSrc = () => path.join(__dirname, 'efb');
ipcMain.handle('efb:status', () => {
  const f = EfbPackage.findCommunity();
  return { found: !!f, community: f ? f.community : null, edition: f ? f.edition : null, installed: f ? EfbPackage.installedVersion(f.community) : null, current: app.getVersion(),
    blocked: !!(f && IS_STORE && EfbPackage.underAppData(f.community)) };
});
// Dépose le paquet dans le dossier Community. Version Store de FlightBrief + Community dans AppData :
// l'écriture resterait privée (virtualisation MSIX), on prépare donc le paquet dans Téléchargements.
ipcMain.handle('efb:install', () => {
  try {
    const f = EfbPackage.findCommunity();
    if (f && !(IS_STORE && EfbPackage.underAppData(f.community))) {
      fs.mkdirSync(f.community, { recursive: true });
      const r = EfbPackage.writePackage(efbSrc(), path.join(f.community, EfbPackage.PACKAGE), app.getVersion());
      return { ok: true, installed: true, dest: r.dest };
    }
    const dest = path.join(app.getPath('downloads'), 'FlightBrief', EfbPackage.PACKAGE);
    EfbPackage.writePackage(efbSrc(), dest, app.getVersion());
    shell.showItemInFolder(dest);
    return { ok: true, installed: false, dest, reason: f ? 'store' : 'notfound' };
  } catch (e) { return { ok: false, error: e.message || String(e) }; }
});
// Réseau lent (VATSIM, IVAO, METAR) : l'EFB reçoit quand même le vol au bout de 4 s, le reste suivra.
const efbWithin = (p, ms) => Promise.race([Promise.resolve(p).catch(() => null), new Promise(r => setTimeout(() => r(null), ms))]);
// Rubrique demandée par l'EFB : 'state' (briefing + vol + live, toutes les 3 s), 'logbook', 'careers', 'ofp' (voir efb-data.js).
const EfbData = require('./efb-data');
function efbData(part) {
  if (part === 'logbook') return EfbData.logbook(readDb(), lookupAirport);
  if (part === 'careers') return EfbData.careers(readDb());
  if (part === 'ofp') return EfbData.ofpText(readDb());
  return efbState();
}
async function efbState() {
  const t = lastTelemetry || {}, ot = liveOverlayState.telemetry || {};
  const dep = String(ot.dep || liveState.dep || (liveTrack.depGuess && liveTrack.depGuess.icao) || '').toUpperCase() || null;
  const arr = String(ot.arr || liveState.arr || '').toUpperCase() || null;
  const atcOpts = { cacheDir: path.join(app.getPath('userData'), 'atc-data'), lookupAirport };
  const dbNow = readDb() || {}, atcCfg = Object.assign({ vatsim: true, ivao: true, friends: [], viewers: true }, dbNow.atcMap || {});
  const [mDep, mArr, atc, friends] = await Promise.all([
    dep ? efbWithin(fetchMetar(dep), 4000) : null, arr && arr !== dep ? efbWithin(fetchMetar(arr), 4000) : null,
    (atcCfg.vatsim || atcCfg.ivao) ? efbWithin(fetchAtc((u, o) => net.fetch(u, o), { ...atcOpts, networks: { vatsim: !!atcCfg.vatsim, ivao: !!atcCfg.ivao } }), 4000) : null,
    efbWithin(findPilots((u, o) => net.fetch(u, o), atcOpts, (atcCfg.friends || []).concat(atcCfg.viewers !== false ? cabin.netIds() : [])), 4000)
  ]);
  const stations = [];
  ['vatsim', 'ivao'].forEach(n => ((atc && atc[n] && atc[n].ok) ? atc[n].stations : []).forEach(s => {
    if (s.ap && (s.ap.icao === dep || s.ap.icao === arr)) stations.push({ network: n, icao: s.ap.icao, callsign: s.callsign, facility: s.facility, frequency: s.frequency, atisCode: s.atisCode || null });
  }));
  const bet = flightBot.betState(), cs = cabin.publicState ? cabin.publicState() : {}, st = twitchStatus || {};
  return {
    ok: true, lang: I18N.lang, connected: !!liveTrack.connected, sim: liveTrack.sim || null, phase: currentDetailedPhase(),
    callsign: ot.callsign || liveState.callsign || null, aircraft: liveState.aircraft || liveTrack.aircraft || null, route: liveState.route || null, dep, arr,
    briefing: { rules: liveState.rules || null, depName: liveState.depName || null, arrName: liveState.arrName || null, altitude: liveState.altitude || null, duration: liveState.duration || null,
      approach: liveState.approach || null, weather: liveState.weather || null, notes: liveState.notes || null, hasOfp: !!((readDb() || {}).ofp || {}).planHtml },
    progressPct: ot.progressPct != null ? ot.progressPct : null,
    altFt: t.altFt != null ? t.altFt : null, gsKt: t.gsKt != null ? t.gsKt : null, vsFpm: t.vsFpm != null ? t.vsFpm : null, hdg: t.headingDeg != null ? t.headingDeg : null,
    etaIso: ot.etaIso || null, etaMin: ot.etaMin != null ? ot.etaMin : null, remainingNm: ot.remainingNm != null ? Math.round(ot.remainingNm) : null, todMin: ot.todMin != null ? ot.todMin : null,
    watch: watchUi,
    metar: { dep: mDep || null, arr: mArr || null },
    atc: stations, friends: (friends && friends.pilots) || [],
    stream: {
      enabled: !!twitchConfig.enabled, state: st.state || 'disconnected', canSpeak: twitchChat.canSpeak(), channel: st.channel || twitchConfig.channel || '',
      botName: (twitchConfig.botName || 'FlightBot').trim(),
      bets: { state: bet.state, count: bet.count, guesses: bet.guesses.slice(-10).reverse().map(g => ({ name: g.name, fpm: g.fpm })),
        result: bet.result ? { actual: bet.result.actual, winner: bet.result.winner ? { name: bet.result.winner.name, fpm: bet.result.winner.fpm, diff: bet.result.winner.diff } : null } : null },
      prediction: !!twitchConfig.bets.prediction,
      leaderboard: flightBot.leaderboard(5).map(p => ({ name: p.name || p.user, wins: p.wins || 0, bets: p.bets || 0 })),
      cabin: cs.enabled ? { boarding: !!(cs.flight && cs.flight.boarding), pax: (cs.passengers || []).length, turbulence: cs.turbulence || null, turbOn: !!cabin.cfg.turbulence.enabled,
        passengers: (cs.passengers || []).slice().sort((a, b) => b.miles - a.miles).slice(0, 40).map(p => ({ name: p.name, miles: p.miles, tierIcon: p.tierIcon, tier: p.tier, present: p.present, leg: p.leg, look: p.look || null })),
        nextFlyover: cs.nextFlyover || null, quiz: cs.quiz ? { text: cs.quiz.text } : null,
        ranking: cabin.ranking(10).map(r => ({ name: r.name, miles: r.miles, tierIcon: r.tier.icon, tier: r.tier.name, flights: r.flights, look: r.look || null })) } : null,
      log: flightBot.log.slice(0, 15).map(e => ({ kind: e.kind, user: e.user || null, text: String(e.text || '').slice(0, 200) }))
    }
  };
}
const EFB_ACTIONS = {
  'bets-open': () => flightBot.openBets('EFB'), 'bets-lock': () => flightBot.lockBets('EFB'), 'bets-cancel': () => flightBot.cancelBets(),
  'boarding-open': () => cabin.openBoarding(true), 'boarding-close': () => cabin.closeBoarding(),
  'turbulence': () => cabin.startTurbulence('manual'), 'shot': () => deckAction('shot'),
  'watch': () => deckAction('watch'), 'watch-ack': () => deckAction('watch-ack')
};
function efbAction(a) {
  const fn = EFB_ACTIONS[a];
  if (!fn) return { ok: false, error: 'action' };
  try { const r = fn(); sendTwitchState(); return { ok: r !== false }; } catch (e) { return { ok: false, error: e.message }; }
}
// v1.9 — copilote vocal sur une sortie audio au choix (casque, VoiceMeeter…) : voir tts.js.
const tts = new Tts();
ipcMain.handle('tts:available', () => tts.available());
ipcMain.handle('tts:speak', (evt, text, opts) => tts.speak(text, opts));
ipcMain.on('tts:warm', () => tts.warm());
app.on('will-quit', () => tts.stop());
ipcMain.on('deck:watch', (evt, w) => {
  const s = v => (v == null ? null : String(v).slice(0, 120)), n = w && w.next;
  watchUi = w && typeof w === 'object' ? { on: !!w.on, alert: s(w.alert), next: n ? { text: s(n.text), at: s(n.at), min: +n.min || 0, sim: s(n.sim) } : null } : null;
});
ipcMain.on('deck:ui', (evt, s) => { if (s && typeof s === 'object') deckUi = { copilot: !!s.copilot, copilotVol: +s.copilotVol || 0, alertsVol: +s.alertsVol || 0, alertsSound: !!s.alertsSound, stream: !!s.stream }; });
// Installation en un clic : fichier .streamDeckPlugin (zip du dossier du plugin) avec le code
// d'appairage, puis ouverture -> le logiciel Stream Deck propose de l'installer.
ipcMain.handle('deck:install', async () => {
  try {
    const PLUGIN = 'com.flightbrief.deck.sdPlugin', src = path.join(__dirname, 'streamdeck', PLUGIN), files = [];
    const walk = rel => fs.readdirSync(path.join(src, rel), { withFileTypes: true }).forEach(e => {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(r); else if (r !== 'config.js') files.push({ name: PLUGIN + '/' + r, data: fs.readFileSync(path.join(src, r)) });
    });
    walk('');
    files.push({ name: PLUGIN + '/config.js', data: Buffer.from(`window.FB_DECK = ${JSON.stringify({ port: LIVE_OVERLAY_PORT, token: deckToken(), lang: I18N.lang })};\n`) });
    // Version Store : ce qui est écrit dans AppData reste privé à l'appli (virtualisation MSIX) et le
    // logiciel Stream Deck ne le verrait pas. Le fichier va donc dans Téléchargements.
    const outDir = IS_STORE ? path.join(app.getPath('downloads'), 'FlightBrief') : path.join(app.getPath('userData'), 'streamdeck');
    fs.mkdirSync(outDir, { recursive: true });
    const out = path.join(outDir, 'FlightBrief.streamDeckPlugin');
    fs.writeFileSync(out, require('./zip').zip(files));
    const err = await shell.openPath(out); // ouvert par le logiciel Stream Deck s'il est installé
    if (err) shell.showItemInFolder(out);
    return { ok: true, file: out, opened: !err };
  } catch (e) { return { ok: false, error: e.message || String(e) }; }
});
ipcMain.handle('deck:newToken', () => { _deckToken = null; const p = readJsonSafe(prefsFile()) || {}; delete p.deckToken; try { writeJsonSafe(prefsFile(), p); } catch (e) { /* best effort */ } return deckToken(); });

/* ---- v1.7 — gratte-pays et « Où voler aujourd'hui ? » (voir flydata.js) ---- */
let _runwayIndex = null;
function runwayIndex() { try { _runwayIndex = _runwayIndex || JSON.parse(fs.readFileSync(findDataFile('runways.json'), 'utf-8')); } catch (e) { _runwayIndex = {}; } return _runwayIndex; }
const flyData = createFlyData({
  fetch: (u, o) => net.fetch(u, o), airports: loadAirportIndex, rendererDir: path.join(__dirname, 'renderer'),
  runways: runwayIndex,
  fetchAtc: () => fetchAtc((u, o) => net.fetch(u, o), { networks: { vatsim: true, ivao: true }, cacheDir: path.join(app.getPath('userData'), 'atc-data'), lookupAirport })
});
ipcMain.handle('geo:countries', (evt, icaos) => flyData.countries(icaos));
ipcMain.handle('fly:suggest', (evt, o) => flyData.suggest(o));

ipcMain.handle('atc:get', (evt, opts) => fetchAtc((url, o) => net.fetch(url, o), {
  networks: (opts && opts.networks) || { vatsim: true, ivao: false }, force: !!(opts && opts.force),
  cacheDir: path.join(app.getPath('userData'), 'atc-data'), lookupAirport
}));
// v2.1 — logbook : export CSV dans le dossier « exports » de l'appli, import des vols VATSIM / IVAO.
const exportsDir = () => path.join(app.getPath('userData'), 'exports');
ipcMain.handle('logbook:exportCsv', (evt, o) => {
  try {
    const dir = exportsDir();
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const file = path.join(dir, `logbook-${stamp}.csv`);
    fs.writeFileSync(file, '\ufeff' + String((o && o.csv) || ''), 'utf-8'); // BOM : Excel lit les accents
    return { ok: true, file, dir };
  } catch (e) { return { ok: false, error: e.message }; }
});
// v2.6 — vol ou défi à partager (contenu préparé par renderer/share.js).
ipcMain.handle('logbook:exportFile', (evt, o) => {
  try {
    const m = /^([\w-]{1,90})(\.fbflight|\.fbchallenge|\.fbgroup)$/.exec(String((o && o.name) || ''));
    if (!m) return { ok: false, error: 'nom de fichier refusé' };
    const dir = exportsDir();
    fs.mkdirSync(dir, { recursive: true });
    let file = path.join(dir, m[1] + m[2]), i = 2;
    while (fs.existsSync(file)) file = path.join(dir, `${m[1]}_${i++}${m[2]}`);
    fs.writeFileSync(file, String(o.text || ''), 'utf-8');
    return { ok: true, file, dir };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('logbook:openExports', () => { fs.mkdirSync(exportsDir(), { recursive: true }); shell.openPath(exportsDir()); return true; });
ipcMain.handle('logbook:revealExport', (evt, file) => {
  if (file && path.dirname(path.resolve(file)) === path.resolve(exportsDir()) && fs.existsSync(file)) shell.showItemInFolder(file);
  return true;
});
// v2.1 — events VATSIM + IVAO (onglet Outils, carte du Briefing).
ipcMain.handle('events:get', (evt, o) => NetEvents.fetchEvents((u, op) => net.fetch(u, op), { force: !!(o && o.force), lookupAirport }));
ipcMain.handle('netimport:vatsim', (evt, o) => NetImport.importVatsim((u, op) => net.fetch(u, op), o && o.cid));
ipcMain.handle('netimport:ivao', (evt, o) => NetImport.importIvao((u, op) => net.fetch(u, op), o && o.vid, o && o.apiKey));
// v1.9 — amis sur la carte du Briefing : ceux du pilote (réglage) + les viewers inscrits avec !vatsim / !ivao.
ipcMain.handle('atc:friends', (evt, o) => {
  o = o || {};
  const friends = (Array.isArray(o.friends) ? o.friends : []).slice(0, 50).map(f => ({ network: f.network, id: String(f.id || ''), label: f.label || '' }));
  const viewers = o.viewers === false ? [] : cabin.netIds();
  return findPilots((url, op) => net.fetch(url, op), { cacheDir: path.join(app.getPath('userData'), 'atc-data'), lookupAirport }, friends.concat(viewers));
});

/* =========================================================
   v1.5 — Alertes à l'écran (source OBS http://localhost:4814/alerts)
   ---------------------------------------------------------
   File d'événements courte (atterrissage, paris, succès, réponses du bot) que la page
   d'alertes interroge chaque seconde. Les événements sont produits ici (bot Twitch) ou
   poussés par l'interface (carte d'atterrissage, succès débloqués).
   ========================================================= */
let alertSeq = 0;
let alertsQueue = [];
let alertsConfig = { durationSec: 9, position: 'top-right', scale: 100, accent: '#39e88f', types: { landing: true, achievement: true, bet: true, chat: true } };
function pushAlert(a) {
  // v1.9 — commandes renommées : le texte est traduit ici pour pouvoir y remplacer les noms d'origine.
  try {
    if (a && a.text && Object.keys(twitchConfig.cmdNames || {}).length) {
      const tr = T(a.text), rn = Commands.renameInText(tr, twitchConfig);
      if (rn !== tr) a = { ...a, text: rn };
    }
  } catch (e) { /* config du bot pas encore chargée */ }
  const ev = { id: ++alertSeq, ts: Date.now(), ...a };
  alertsQueue.push(ev);
  alertsQueue = alertsQueue.filter(x => Date.now() - x.ts < 5 * 60000).slice(-40);
  return ev;
}
function alertsSince(sinceId) {
  return { config: alertsConfig, cmds: overlayCommandNames(), lastId: alertSeq, events: alertsQueue.filter(e => e.id > (sinceId || 0)) };
}
// v1.9 — noms des commandes (langue de l'appli + noms choisis) pour les overlays, qui les affichent en <code>.
function overlayCommandNames() {
  try { return Object.fromEntries(Commands.CATALOG.map(c => [c.key, Commands.displayName(c.key, twitchConfig, I18N.lang)])); } catch (e) { return {}; }
}
ipcMain.on('alerts:push', (evt, a) => { if (a && a.type) pushAlert(a); });
ipcMain.on('alerts:config', (evt, c) => { alertsConfig = { ...alertsConfig, ...(c || {}), types: { ...alertsConfig.types, ...((c && c.types) || {}) }, style: { ...((c && c.style) || alertsConfig.style || {}) } }; });
ipcMain.handle('alerts:getPort', () => LIVE_OVERLAY_PORT);

/* =========================================================
   v1.5 — Bot Twitch (commandes de vol + paris d'atterrissage)
   ========================================================= */
const twitchCrypt = {
  encrypt: s => (safeStorage && safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(s) : Buffer.from(s, 'utf-8')),
  decrypt: b => (safeStorage && safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(b) : b.toString('utf-8'))
};
let twitchAuth = null;
function getTwitchAuth() {
  if (!twitchAuth) twitchAuth = new TwitchAuth((u, o) => net.fetch(u, o), path.join(app.getPath('userData'), 'twitch-auth.bin'), twitchCrypt);
  return twitchAuth;
}
const twitchChat = new TwitchChat();
// Messages du bot dans la langue de l'appli, avec les noms de commandes choisis par le streamer (v1.9).
twitchChat.translate = s => Commands.renameInText(T(s), twitchConfig);
let twitchStatus = { state: 'disconnected' };
let twitchConfig = mergeTwitchConfig(null);
let lastLanding = null; // { fpm, icao, gForce, grade, bounces, at }
const metarCache = new Map();
async function fetchMetar(icao) {
  const c = metarCache.get(icao);
  if (c && Date.now() - c.at < 5 * 60000) return c.text;
  try {
    const res = await net.fetch(`https://aviationweather.gov/api/data/metar?ids=${encodeURIComponent(icao)}&format=raw`);
    const text = res.ok ? (await res.text()).trim().split('\n')[0] : '';
    metarCache.set(icao, { at: Date.now(), text: text || null });
    return text || null;
  } catch (e) { return null; }
}
function lastLandingFromLogbook() {
  const db = readDb();
  const f = (db && db.logbook || []).filter(x => x.trackData && (x.trackData.landingRateFpm != null || x.trackData.landingRate != null))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0];
  if (!f) return null;
  const td = f.trackData;
  return { fpm: td.landingRateFpm ?? td.landingRate, icao: f.arr || null, gForce: td.touchdown && td.touchdown.gForce, bounces: td.bounceCount || 0, grade: td.landingScore && td.landingScore.letter };
}
const PHASE_LABELS_FR = { taxi_out: 'roulage', liftoff: 'décollage', initial_climb: 'montée initiale', climb: 'montée', cruise: 'croisière', descent: 'descente', approach: 'approche', final_approach: 'approche finale', touchdown: 'toucher', taxi_in: 'roulage' };
function currentDetailedPhase() {
  return (liveTrack.phases.length ? liveTrack.phases[liveTrack.phases.length - 1].phase : null);
}
const flightBot = new FlightBot(twitchChat, {
  statsFile: path.join(app.getPath('userData'), 'twitch-bets.json'),
  fetchMetar,
  cabinOn: () => cabin.cfg.enabled,
  getContext: () => {
    const t = { ...(liveOverlayState.telemetry || {}) };
    if (liveTrack.pos) { t.gsKt = liveTrack.pos.gsKt; if (t.altFt == null) t.altFt = liveTrack.pos.altFt; }
    const ph = currentDetailedPhase();
    t.phaseLabel = ph ? PHASE_LABELS_FR[ph] : (liveTrack.pos && liveTrack.pos.onGround ? 'au sol' : null);
    const fresh = liveTrack.connected && liveTrack.pos && (Date.now() - liveTrack.updatedAt) < 20000;
    return {
      connected: !!fresh, telemetry: t,
      briefing: { dep: liveState.dep, arr: liveState.arr, route: liveState.route, aircraft: liveState.aircraft, callsign: liveState.callsign },
      simAircraft: liveTrack.aircraft, lastLanding: lastLanding || lastLandingFromLogbook()
    };
  }
});
function twitchPublicState() {
  return {
    status: twitchStatus, config: twitchConfig, auth: getTwitchAuth().publicInfo(),
    bet: flightBot.betState(), prediction: prediction.publicState(), leaderboard: flightBot.leaderboard(10), log: flightBot.log.slice(0, 25),
    betsResolved: (flightBot.stats.history || []).length,
    cmdConflicts: Commands.conflicts(twitchConfig)
  };
}
const sendTwitchState = (() => {
  let t = null;
  return () => { if (t) return; t = setTimeout(() => { t = null; if (mainWindow) mainWindow.webContents.send('twitch:state', twitchPublicState()); }, 150); };
})();
twitchChat.on('status', st => { twitchStatus = st; sendTwitchState(); });
twitchChat.on('log', msg => { flightBot._pushLog({ kind: 'info', text: msg }); });
twitchChat.on('auth-failed', async () => {
  // Jeton refusé : une tentative de rafraîchissement, sinon on repasse en lecture anonyme.
  const ok = await getTwitchAuth().refresh().catch(() => false);
  if (ok) applyTwitchConnection(); else { getTwitchAuth().logout(); applyTwitchConnection(); }
});
flightBot.on('state', sendTwitchState);
// v1.7 — Prédiction Twitch (points de chaîne) calquée sur les paris d'atterrissage du bot.
const prediction = new Prediction({
  fetch: (u, o) => net.fetch(u, o), getAuth: () => getBroadcasterAuth(), tr: T,
  log: text => { flightBot._pushLog({ kind: 'bet', text }); sendTwitchState(); }
});
flightBot.on('bet', (what, d) => {
  if (what === 'cancel') return prediction.cancel().then(sendTwitchState);
  if (!twitchConfig.bets.prediction) return;
  const p = what === 'open' ? prediction.open() : what === 'lock' ? prediction.lock() : what === 'resolve' ? prediction.resolve(d.fpm) : null;
  if (p) p.then(sendTwitchState);
});
flightBot.on('alert', a => pushAlert(a));
function applyTwitchConnection() {
  flightBot.setConfig(twitchConfig);
  if (!twitchConfig.enabled || !twitchConfig.channel) { twitchChat.stop(); return; }
  twitchChat.start({
    channel: twitchConfig.channel,
    getToken: async () => {
      const a = getTwitchAuth();
      const token = await a.ensureToken().catch(() => null);
      return token && a.data.login ? { login: a.data.login, token } : null;
    }
  });
}
ipcMain.handle('twitch:getState', () => twitchPublicState());
ipcMain.handle('twitch:setConfig', (evt, cfg) => {
  const prev = twitchConfig;
  twitchConfig = mergeTwitchConfig(cfg);
  // Client ID propre à l'utilisateur : changer d'application déconnecte le compte lié à l'ancienne.
  const loggedOut = getTwitchAuth().setClientId(twitchConfig.clientId);
  flightBot.setConfig(twitchConfig);
  if (loggedOut || prev.enabled !== twitchConfig.enabled || prev.channel !== twitchConfig.channel) applyTwitchConnection();
  sendTwitchState();
  return twitchPublicState();
});
let _twitchDevice = null;
ipcMain.handle('twitch:startLogin', async () => {
  try {
    const a = getTwitchAuth();
    _twitchDevice = await a.startDevice(twitchConfig.clientId);
    shell.openExternal(_twitchDevice.verificationUri);
    a.pollDevice(_twitchDevice)
      .then(info => { _twitchDevice = null; if (mainWindow) mainWindow.webContents.send('twitch:loginResult', { ok: true, ...info }); applyTwitchConnection(); sendTwitchState(); })
      .catch(err => { _twitchDevice = null; if (mainWindow) mainWindow.webContents.send('twitch:loginResult', { ok: false, error: err.message }); });
    return { ok: true, userCode: _twitchDevice.userCode, verificationUri: _twitchDevice.verificationUri, expiresIn: _twitchDevice.expiresIn };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('twitch:checkClientId', (evt, id) => getTwitchAuth().checkClientId(id));
ipcMain.handle('twitch:cancelLogin', () => { getTwitchAuth().cancelPoll(); _twitchDevice = null; return true; });
ipcMain.handle('twitch:logout', () => { getTwitchAuth().logout(); applyTwitchConnection(); sendTwitchState(); return twitchPublicState(); });
ipcMain.handle('twitch:bet', (evt, action) => {
  if (action === 'open') flightBot.openBets('manuel');
  else if (action === 'lock') flightBot.lockBets('manuel');
  else if (action === 'cancel') flightBot.cancelBets();
  else if (action === 'reset-leaderboard') flightBot.resetLeaderboard();
  sendTwitchState();
  return flightBot.betState();
});
ipcMain.handle('twitch:test', (evt, kind) => {
  if (kind === 'bet') {
    pushAlert({ type: 'bet-result', title: 'Pari gagné ! (test)', text: '🎯 Toucher à −142 ft/min ! Bravo Viewer42 (150, à 8 près) sur 12 pronostics.', data: { actual: 142, winner: { name: 'Viewer42', fpm: 150, diff: 8 }, podium: [{ name: 'Viewer42', fpm: 150, diff: 8 }, { name: 'PiloteDu59', fpm: 120, diff: 22 }, { name: 'Kéro', fpm: 180, diff: 38 }], count: 12 } });
  } else {
    pushAlert({ type: 'chat-answer', title: twitchConfig.botName || 'FlightBot', text: 'ETA LFBO : 21:47 (dans 38 min) · 212 NM restants · début de descente dans 12 min', user: 'Viewer42' });
  }
  return true;
});
// L'interface transmet la note calculée de l'atterrissage (catégorie du hangar) pour !landing.
ipcMain.on('twitch:landingInfo', (evt, info) => { if (info && info.fpm != null) lastLanding = { ...info, at: Date.now() }; });

tracker.on('flight-start', () => flightBot.onFlightStart());
tracker.on('telemetry', d => {
  if (!twitchConfig.enabled) return;
  if (d.phase === 'airborne') flightBot.onFlightTick(currentDetailedPhase(), d.aglFt, d.vsFpm);
  flightBot.onTaxiTick(d);
});
// v1.9 — nouveau METAR à destination : vérifié toutes les 2 min pendant le vol (cache METAR de 5 min).
setInterval(() => { if (twitchConfig.enabled) flightBot.checkArrivalMetar().catch(() => {}); }, 2 * 60000);
tracker.on('flight-landed', d => {
  flightBot.onLanded();
  lastLanding = { fpm: d.landingRate, icao: d.arr && d.arr.icao, gForce: d.gForce, bounces: d.bounceCount || 0, at: Date.now() };
  if (twitchConfig.enabled) flightBot.resolveBets({ fpm: d.landingRate, icao: d.arr && d.arr.icao });
});


/* =========================================================
   v1.7 — « À bord » : passagers du chat, miles, passeport, survols, croisière (cabin.js)
   ========================================================= */
const postcardDir = () => path.join(app.getPath('userData'), 'postcards');
const botPrefix = t => (twitchConfig.prefixMessages && (twitchConfig.botName || '').trim() ? `[${twitchConfig.botName.trim()}] ${t}` : t);
const cabin = new Cabin({
  file: path.join(app.getPath('userData'), 'cabin.json'),
  rendererDir: path.join(__dirname, 'renderer'),
  say: text => { if (twitchConfig.enabled) twitchChat.say(botPrefix(text)); flightBot._pushLog({ kind: 'reply', text, inChat: twitchChat.canSpeak() }); },
  reply: (text, user) => { if (twitchConfig.enabled) flightBot.reply(text, { user }); },
  alert: a => { if (twitchConfig.enabled) pushAlert(a); },
  lookupAirport: icao => lookupAirport(icao),
  getBriefing: () => ({ dep: liveState.dep, arr: liveState.arr, callsign: liveState.callsign, aircraft: liveState.aircraft }),
  getPhase: () => currentDetailedPhase(),
  getCommandConfig: () => twitchConfig
});
const cabinOn = () => twitchConfig.enabled && cabin.cfg.enabled;
const sendCabinState = (() => {
  let t = null;
  return () => { if (t) return; t = setTimeout(() => { t = null; if (mainWindow) mainWindow.webContents.send('cabin:state', cabin.publicState()); }, 250); };
})();
cabin.on('state', sendCabinState);
twitchChat.on('message', m => { if (cabinOn()) cabin.onMessage(m); });
let _trackerWasConnected = false;
tracker.on('status', d => {
  if (d && d.suspended) return; // le vol peut reprendre : ni passagers débarqués, ni paris remboursés
  const on = !!(d && d.connected);
  if (on && !_trackerWasConnected) {
    if (cabinOn() && !cabin.flight) cabin.openBoarding(false);
    if (cabin.cfg.title.autoPropose && mainWindow) mainWindow.webContents.send('cabin:proposeTitle', buildTitleSuggestion());
  }
  if (!on && _trackerWasConnected && cabin.flight && !cabin.flight.landedAt) cabin.abort();
  if (!on && _trackerWasConnected) flightBot.cancelBets(); // tracker coupé avant le toucher : la prédiction est remboursée
  _trackerWasConnected = on;
});
tracker.on('telemetry', d => { if (cabinOn()) cabin.onTick(d, currentDetailedPhase()); });
tracker.on('flight-landed', d => {
  if (!cabinOn()) return;
  const rec = cabin.onLanded({ icao: d.arr && d.arr.icao });
  if (rec && mainWindow) mainWindow.webContents.send('cabin:landed', { ...rec, landingRate: d.landingRate, startedAt: liveTrack.startedAt });
});
tracker.on('flight-end', () => cabin.onFlightEnd());

ipcMain.handle('cabin:getState', () => cabin.publicState());
ipcMain.handle('cabin:setConfig', (evt, c) => { cabin.setConfig(c); return cabin.publicState(); });
ipcMain.on('cabin:setPlan', (evt, p) => cabin.setPlan(p));
ipcMain.handle('cabin:shop', () => require('./dutyfree').ITEMS.map(it => ({ code: it.code, cat: it.cat, name: it.name, icon: it.icon, color: it.color || null, price: require('./dutyfree').priceOf(it, cabin.cfg.dutyFree.priceMult) })));
ipcMain.handle('cabin:turbulence', () => ({ ok: cabin.startTurbulence('manual'), state: cabin.publicState() })); // v1.9 — bouton « Turbulences ! »
ipcMain.handle('cabin:quizNow', (evt, id) => ({ ok: cabin.quizNow(id ? String(id) : null), state: cabin.publicState() })); // v2.5 — quiz à la demande
ipcMain.handle('cabin:boarding', (evt, action) => {
  if (action === 'open') cabin.openBoarding(true);
  else if (action === 'close') cabin.closeBoarding();
  else if (action === 'end') cabin.abort();
  return cabin.publicState();
});
ipcMain.handle('cabin:ranking', () => cabin.ranking(500));
ipcMain.handle('cabin:viewer', (evt, user) => cabin.viewerDetail(String(user || '')));
ipcMain.handle('cabin:removeViewer', (evt, user) => { cabin.removeViewer(String(user || '')); return true; });
ipcMain.handle('cabin:forgetCity', (evt, user) => { cabin.forgetCity(String(user || '')); return true; });
ipcMain.handle('cabin:flights', () => cabin.data.flights.slice(0, 100));
ipcMain.handle('cabin:flightInfo', (evt, r) => cabin.flightRecordAround(+(r && r.from) || 0, +(r && r.to) || Date.now()));
// Carte postale dessinée par l'interface (canvas) puis enregistrée ici en JPEG.
ipcMain.handle('cabin:savePostcard', (evt, p) => {
  try {
    const m = String((p && p.dataUrl) || '').match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
    if (!m || m[1].length > 12e6) return { ok: false, error: 'Image invalide.' };
    const key = String(+p.key || Date.now()), name = `carte-${key}.jpg`;
    fs.mkdirSync(postcardDir(), { recursive: true });
    fs.writeFileSync(path.join(postcardDir(), name), Buffer.from(m[1], 'base64'));
    cabin.setPostcard(+key, name);
    pushAlert({ type: 'cabin-postcard', title: 'Carte postale', data: { url: '/postcards/' + name, city: p.city || null } });
    return { ok: true, name, file: require('url').pathToFileURL(path.join(postcardDir(), name)).href };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('cabin:postcardUrl', (evt, name) => /^[A-Za-z0-9_-]{1,64}\.jpg$/.test(name || '') && fs.existsSync(path.join(postcardDir(), name)) ? require('url').pathToFileURL(path.join(postcardDir(), name)).href : null);
ipcMain.handle('cabin:openPostcards', () => { fs.mkdirSync(postcardDir(), { recursive: true }); shell.openPath(postcardDir()); return true; });
ipcMain.handle('shots:dataUrl', (evt, name) => {
  try {
    if (!name || /[\\/]/.test(name)) return null;
    const buf = fs.readFileSync(path.join(getShots().dir, name));
    return 'data:image/' + (/\.png$/i.test(name) ? 'png' : /\.webp$/i.test(name) ? 'webp' : 'jpeg') + ';base64,' + buf.toString('base64');
  } catch (e) { return null; }
});

/* ---- Titre du stream : proposé au lancement du vol, envoyé seulement après validation ---- */
let broadcasterAuth = null;
function getBroadcasterAuth() {
  if (!broadcasterAuth) broadcasterAuth = new TwitchAuth((u, o) => net.fetch(u, o), path.join(app.getPath('userData'), 'twitch-channel.bin'), twitchCrypt, 'channel:manage:broadcast ' + PREDICTION_SCOPE);
  if (twitchConfig.clientId) broadcasterAuth.setClientId(twitchConfig.clientId); // même application Twitch que le bot
  return broadcasterAuth;
}
// Remplit le modèle de titre ; les morceaux dont toutes les variables sont vides disparaissent
// avec leur séparateur (« · » ou « | »), et une flèche sans ville d'un côté est retirée.
function fillTitleTemplate(tpl, vals) {
  const parts = String(tpl).split(/(\s*[·|]\s*)/), out = [];
  for (let i = 0; i < parts.length; i += 2) {
    const seg = parts[i], keys = [...seg.matchAll(/\{(\w+)\}/g)].map(m => m[1]);
    let txt = seg.replace(/\{(\w+)\}/g, (m, k) => vals[k] != null ? vals[k] : m).replace(/^\s*→\s*|\s*→\s*$/g, '').trim();
    const bare = !txt.replace(/[\s\p{Extended_Pictographic}\uFE0F\u200D]/gu, '');
    if (keys.length && keys.every(k => !vals[k]) && i > 0) continue;
    if (!txt) continue;
    out.push({ sep: parts[i - 1], txt, bare });
  }
  return out.map((o, i) => (i ? (out[i - 1].bare ? ' ' : (o.sep || ' · ')) : '') + o.txt).join('').replace(/\s{2,}/g, ' ').trim();
}
function buildTitleSuggestion() {
  const ls = liveState || {};
  const city = (icao, name) => cabin.cityForIcao(icao) || (name || '').replace(/\s*(international\s*)?airport.*$/i, '').trim() || (icao || '').toUpperCase();
  const vals = {
    indicatif: (ls.callsign || '').trim(), dep: (ls.dep || '').toUpperCase(), arr: (ls.arr || '').toUpperCase(),
    depart: ls.dep ? city(ls.dep, ls.depName) : '', arrivee: ls.arr ? city(ls.arr, ls.arrName) : '', avion: (ls.aircraft || '').trim()
  };
  const t = Commands.renameInText(fillTitleTemplate(T(cabin.cfg.title.template || ''), vals), twitchConfig); // modèle par défaut traduit, modèle perso inchangé ; commandes renommées
  return { title: t.slice(0, 140), category: cabin.cfg.title.category || '', channel: twitchConfig.channel || '', auth: getBroadcasterAuth().publicInfo() };
}
ipcMain.handle('cabin:titleSuggest', () => buildTitleSuggestion());
ipcMain.handle('cabin:channelAuthInfo', () => getBroadcasterAuth().publicInfo());
let _chanDevice = null;
ipcMain.handle('cabin:channelLogin', async () => {
  try {
    const a = getBroadcasterAuth();
    _chanDevice = await a.startDevice(twitchConfig.clientId);
    shell.openExternal(_chanDevice.verificationUri);
    a.pollDevice(_chanDevice)
      .then(info => { _chanDevice = null; if (mainWindow) mainWindow.webContents.send('cabin:channelLoginResult', { ok: true, ...info }); })
      .catch(err => { _chanDevice = null; if (mainWindow) mainWindow.webContents.send('cabin:channelLoginResult', { ok: false, error: err.message }); });
    return { ok: true, userCode: _chanDevice.userCode };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('cabin:channelCancel', () => { getBroadcasterAuth().cancelPoll(); _chanDevice = null; return true; });
ipcMain.handle('cabin:channelLogout', () => { getBroadcasterAuth().logout(); return getBroadcasterAuth().publicInfo(); });
ipcMain.handle('cabin:setTitle', async (evt, p) => {
  const a = getBroadcasterAuth();
  const title = String((p && p.title) || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 140);
  if (!title) return { ok: false, error: 'Le titre est vide.' };
  const token = await a.ensureToken().catch(() => null);
  if (!token || !a.data.userId) return { ok: false, error: 'Connecte d\'abord le compte de ta chaîne (bouton ci-dessous).' };
  const headers = { Authorization: 'Bearer ' + token, 'Client-Id': a.clientId(), 'Content-Type': 'application/json' };
  const body = { title };
  try {
    const cat = String((p && p.category) || '').trim();
    if (cat) {
      const r = await net.fetch('https://api.twitch.tv/helix/games?name=' + encodeURIComponent(cat), { headers });
      const j = await r.json().catch(() => ({}));
      if (j.data && j.data[0]) body.game_id = j.data[0].id;
    }
    const res = await net.fetch('https://api.twitch.tv/helix/channels?broadcaster_id=' + encodeURIComponent(a.data.userId), { method: 'PATCH', headers, body: JSON.stringify(body) });
    if (res.status === 204 || res.ok) return { ok: true, title, category: body.game_id ? (p.category || '') : null };
    const j = await res.json().catch(() => ({}));
    if (res.status === 401) return { ok: false, error: 'Autorisation refusée : reconnecte le compte de ta chaîne.' };
    return { ok: false, error: j.message || ('Twitch a répondu HTTP ' + res.status) };
  } catch (e) { return { ok: false, error: 'Twitch injoignable : ' + (e.message || e) }; }
});

/* ---- Carnet de vol public (site statique, sans serveur ni compte) ---- */
ipcMain.handle('cabin:chooseExportDir', async () => {
  const r = await dialog.showOpenDialog(mainWindow, { title: T('Dossier du carnet de vol public'), properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('cabin:exportPublic', async (evt, opts) => {
  try {
    const dir = String((opts && opts.dir) || '');
    if (!dir) return { ok: false, error: 'Choisis d\'abord un dossier.' };
    const res = exportPublicLogbook({
      dir, rendererDir: path.join(__dirname, 'renderer'), db: store().full() || {}, cabin: cabin.publicExport(), postcardDir: postcardDir(),
      options: (opts && opts.options) || {}, version: app.getVersion()
    });
    return { ok: true, ...res };
  } catch (e) { return { ok: false, error: e.message || String(e) }; }
});
ipcMain.handle('cabin:openDir', (evt, dir) => { if (dir && fs.existsSync(dir)) shell.openPath(dir); return true; });

/* ---- v1.9 — publication du carnet public sur GitHub Pages (voir github-pages.js) ---- */
const githubPages = new GitHubPages((u, o) => net.fetch(u, o));
const githubTokenFile = () => path.join(app.getPath('userData'), 'github-token.bin');
function readGithubToken() {
  try { const raw = fs.readFileSync(githubTokenFile()); return twitchCrypt.decrypt(raw); } catch (e) { return ''; }
}
function githubInfo() {
  const t = readGithubToken();
  return { hasToken: !!t, tokenMasked: t ? t.slice(0, 15) + '…' + t.slice(-4) : null };
}
ipcMain.handle('publish:info', () => githubInfo());
ipcMain.handle('publish:setToken', (evt, token) => {
  const c = checkGithubToken(token);
  if (!c.ok) return c;
  try { fs.writeFileSync(githubTokenFile(), twitchCrypt.encrypt(c.token)); } catch (e) { return { ok: false, error: e.message }; }
  return { ok: true, ...githubInfo() };
});
ipcMain.handle('publish:clearToken', () => { try { fs.unlinkSync(githubTokenFile()); } catch (e) { /* déjà absent */ } return githubInfo(); });
ipcMain.handle('publish:check', (evt, o) => githubPages.check({ token: readGithubToken(), repo: o && o.repo }));
// Génère le site dans son dossier (celui de l'export manuel, sinon un dossier de l'appli) puis l'envoie sur GitHub.
ipcMain.handle('publish:run', async (evt, o) => {
  o = o || {};
  const token = readGithubToken();
  if (!token) return { ok: false, error: "Enregistre d'abord ton jeton GitHub." };
  try {
    const dir = String(o.dir || '') || path.join(app.getPath('userData'), 'carnet-public');
    fs.mkdirSync(dir, { recursive: true });
    const res = exportPublicLogbook({
      dir, rendererDir: path.join(__dirname, 'renderer'), db: store().full() || {}, cabin: cabin.publicExport(), postcardDir: postcardDir(),
      options: o.options || {}, version: app.getVersion()
    });
    const last = (cabin.data.flights || [])[0];
    const message = `FlightBrief : carnet de vol mis à jour (${res.flights} vols${last && last.dep && last.arr ? `, dernier ${last.dep} → ${last.arr}` : ''})`;
    const pub = await githubPages.publish({ token, repo: o.repo, branch: o.branch, dir, message });
    return pub.ok ? { ...pub, flights: res.flights, viewers: res.viewers, postcards: res.postcards } : pub;
  } catch (e) { return { ok: false, error: e.message || String(e) }; }
});

/* =========================================================
   v1.6 — Captures d'écran des vols (voir shots.js)
   ========================================================= */
let shots = null;
function getShots() {
  if (!shots) {
    shots = new Shots({ desktopCapturer, screen, globalShortcut }, app.getPath('userData'));
    shots.onTaken = shot => { if (mainWindow) mainWindow.webContents.send('shots:taken', shot); };
  }
  return shots;
}
ipcMain.handle('shots:setConfig', (evt, c) => getShots().setConfig(c));
ipcMain.handle('shots:capture', (evt, reason) => getShots().capture(reason || 'manuel'));
ipcMain.handle('shots:list', (evt, range) => getShots().list(range));
ipcMain.handle('shots:resolve', (evt, names) => getShots().resolve(names));
ipcMain.handle('shots:delete', (evt, name) => getShots().remove(name));
ipcMain.handle('shots:stats', () => getShots().stats());
ipcMain.handle('shots:original', (evt, name) => getShots().original(String(name || '')));
// dataUrl null = retour à l'image d'origine.
ipcMain.handle('shots:saveEdit', (evt, name, dataUrl, edit) => {
  const img = dataUrl ? Discord.parseImage(dataUrl) : null;
  if (dataUrl && !img) return { ok: false, error: 'Image invalide.' };
  return getShots().saveEdit(String(name || ''), img && img.buf, edit);
});
ipcMain.handle('app:logo', () => nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png')).resize({ width: 256 }).toDataURL());
ipcMain.handle('shots:openFolder', () => { fs.mkdirSync(getShots().dir, { recursive: true }); shell.openPath(getShots().dir); return true; });
ipcMain.handle('shots:openFile', (evt, name) => { if (name && !/[\\/]/.test(name)) shell.openPath(path.join(getShots().dir, name)); return true; });
ipcMain.handle('shots:import', async () => {
  const r = await dialog.showOpenDialog(mainWindow, { title: T('Ajouter des images au vol'), properties: ['openFile', 'multiSelections'], filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }] });
  if (r.canceled) return [];
  return getShots().importFiles(r.filePaths);
});
ipcMain.handle('shots:add', (evt, o) => getShots().add(o || {}));
app.on('will-quit', () => { try { if (shots) shots.dispose(); globalShortcut.unregisterAll(); } catch (e) { /* ignoré */ } });

// Captures automatiques : décollage (+15 s), première croisière, atterrissage (+4 s).
let autoShot = { flightKey: 0, takeoff: false, cruise: false };
tracker.on('flight-start', () => { autoShot = { flightKey: Date.now(), takeoff: false, cruise: false }; });
tracker.on('telemetry', d => {
  const sh = getShots();
  if (sh.autoOn('takeoff') && !autoShot.takeoff && d.phase === 'airborne' && (d.aglFt == null || d.aglFt > 150)) {
    autoShot.takeoff = true;
    setTimeout(() => { if (sh.autoOn('takeoff')) sh.capture('décollage'); }, 15000);
  }
  if (sh.autoOn('cruise') && !autoShot.cruise && currentDetailedPhase() === 'cruise') {
    autoShot.cruise = true;
    setTimeout(() => { if (sh.autoOn('cruise')) sh.capture('croisière'); }, 20000);
  }
});
tracker.on('flight-landed', () => { if (getShots().autoOn('landing')) setTimeout(() => { if (getShots().autoOn('landing')) getShots().capture('atterrissage'); }, 4000); });

/* =========================================================
   v1.6 — Rappel « tracker non lancé »
   ---------------------------------------------------------
   Tant que le suivi n'est pas connecté, une connexion SimConnect LÉGÈRE et séparée
   (« FlightBrief Watch », 3 variables toutes les 2 s) surveille le simulateur. Dès que
   l'avion roule ou vole, l'interface joue une alerte sonore et une notification Windows
   rappelle de lancer le tracker (ou le lance toute seule si l'option est cochée).
   La surveillance s'arrête dès que le vrai tracker est connecté.
   ========================================================= */
let watchCfg = { enabled: true, autoStart: false };
let watchHandle = null, watchTimer = null, watchConnecting = false, watchState = { moving: false, movingSince: 0, notifiedAt: 0 };
// v1.8 : le 1er rappel n'arrive qu'après 5 min de mouvement continu (l'avion a eu le temps de
// rouler un peu : on ne bipe plus au lancement du simu, sur un repositionnement ou un pushback).
const WATCH_GRACE_MS = 5 * 60000;
// v2.5 — X-Plane : même surveillance, via les datarefs UDP (voir xplane.js).
async function watchTryXPlane() {
  const { XPlaneConnection } = require('./xplane');
  const conn = new XPlaneConnection({ host: simCfg.xplaneHost, port: simCfg.xplanePort });
  await conn.open(4000);
  watchHandle = conn;
  conn.on('main', d => { if (Number.isFinite(d.gsKt)) watchOnSample({ gs: d.gsKt, onGround: d.onGround > 0.5, agl: null }); });
  conn.on('close', () => { if (watchHandle === conn) watchHandle = null; watchState.moving = false; watchState.movingSince = 0; });
}
async function watchTryConnect() {
  if (!watchCfg.enabled || watchHandle || watchConnecting || tracker.isConnected()) return;
  watchConnecting = true;
  try {
    if (simCfg.sim !== 'xplane') {
      try { await watchTryMsfs(); } catch (e) { watchHandle = null; }
    }
    if (!watchHandle && simCfg.sim !== 'msfs') {
      try { await watchTryXPlane(); } catch (e) { watchHandle = null; }
    }
  } finally { watchConnecting = false; }
}
async function watchTryMsfs() {
  { // (bloc conservé tel quel depuis la v1.x)
    const sc = require('node-simconnect');
    const res = await Promise.race([sc.open('FlightBrief Watch', sc.Protocol.KittyHawk), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 5000))]);
    const h = res.handle;
    watchHandle = h;
    ['GROUND VELOCITY|knots', 'SIM ON GROUND|bool', 'PLANE ALT ABOVE GROUND|feet'].forEach((v, i) => { const [n, u] = v.split('|'); h.addToDataDefinition(9, n, u, sc.SimConnectDataType.FLOAT64, 0, i); });
    h.requestDataOnSimObject(9, 9, 0, sc.SimConnectPeriod.SECOND, 0, 0, 1, 0);
    h.on('simObjectData', p => {
      if (p.requestID !== 9) return;
      const gs = p.data.readFloat64(), onGround = p.data.readFloat64() > 0.5, agl = p.data.readFloat64();
      watchOnSample({ gs, onGround, agl });
    });
    const drop = () => { if (watchHandle === h) watchHandle = null; watchState.moving = false; watchState.movingSince = 0; };
    h.on('quit', drop); h.on('close', drop); h.on('error', () => {}); h.on('exception', () => {});
  }
}
function watchStop() {
  if (watchHandle) { try { watchHandle.close(); } catch (e) { /* ignoré */ } }
  watchHandle = null; watchState.moving = false; watchState.movingSince = 0;
}
function watchOnSample(s) {
  if (tracker.isConnected()) { watchStop(); return; }
  // v1.8 : vitesse sol exigée aussi « en l'air » — au menu de MSFS, l'avion de fond est souvent
  // vu hors sol à vitesse nulle, ce qui déclenchait l'alarme dès le lancement de l'appli.
  const moving = s.gs > 8;
  if (moving && !watchState.moving) {
    watchState.moving = true;
    watchState.movingSince = Date.now();
    if (watchCfg.autoStart) { watchStop(); tracker.connect(trackerOpts()).catch(() => {}); if (mainWindow) mainWindow.webContents.send('watch:autostarted'); return; }
  }
  // Un arrêt court (point d'attente, feu rouge du roulage…) ne remet pas le délai à zéro : il
  // faut 2 min immobile pour considérer que l'avion est vraiment arrêté.
  if (moving) watchState.stoppedSince = 0;
  else if (watchState.moving) {
    if (!watchState.stoppedSince) watchState.stoppedSince = Date.now();
    else if (Date.now() - watchState.stoppedSince > 120000) { watchState.moving = false; watchState.movingSince = 0; watchState.stoppedSince = 0; }
  }
  // Rappel après 5 min de mouvement, puis toutes les 60 s tant que l'avion bouge sans tracker.
  if (watchState.moving && Date.now() - watchState.movingSince >= WATCH_GRACE_MS && Date.now() - watchState.notifiedAt > 60000) {
    watchState.notifiedAt = Date.now();
    if (mainWindow) {
      mainWindow.webContents.send('watch:moving', { gs: Math.round(s.gs), airborne: !s.onGround });
      if (!mainWindow.isFocused()) mainWindow.flashFrame(true);
    }
    try {
      if (Notification.isSupported()) {
        const n = new Notification({ title: T('FlightBrief — le tracker ne tourne pas'), body: T(s.onGround ? "Ton avion roule mais le vol n'est pas suivi. Clique pour lancer le tracker." : "Tu voles mais le vol n'est pas suivi ! Clique pour lancer le tracker."), silent: true });
        n.on('click', () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); mainWindow.webContents.send('watch:focus-tracker'); } });
        n.show();
      }
    } catch (e) { /* notifications indisponibles */ }
  }
}
function watchLoop() {
  clearInterval(watchTimer);
  watchTimer = setInterval(() => {
    if (!watchCfg.enabled || tracker.isConnected()) { watchStop(); return; }
    watchTryConnect();
  }, 20000);
  setTimeout(watchTryConnect, 4000);
}
ipcMain.handle('watch:setConfig', (evt, c) => {
  watchCfg = { ...watchCfg, ...(c || {}) };
  if (!watchCfg.enabled) watchStop(); else watchLoop();
  return watchCfg;
});
tracker.on('status', d => { if (d && d.connected) watchStop(); });
app.whenReady().then(() => watchLoop());
app.on('before-quit', () => { watchStop(); clearInterval(watchTimer); });

/* =========================================================
   v2.3 — Parkings et Discord
   ========================================================= */
ipcMain.handle('stands:find', (evt, o) => findStands((u, i) => net.fetch(u, i), path.join(app.getPath('userData'), 'stands'), o || {}));
ipcMain.handle('stands:nearest', (evt, o) => nearestStand((u, i) => net.fetch(u, i), path.join(app.getPath('userData'), 'stands'), o || {}));

const discordFile = () => path.join(app.getPath('userData'), 'discord-webhook.bin');
function discordWebhook() { try { return twitchCrypt.decrypt(fs.readFileSync(discordFile())); } catch (e) { return ''; } }
ipcMain.handle('discord:info', () => ({ configured: !!discordWebhook() }));
ipcMain.handle('discord:setWebhook', (evt, url) => {
  const u = String(url || '').trim();
  if (!u) { fs.rmSync(discordFile(), { force: true }); return { ok: true, configured: false }; }
  if (!Discord.isWebhookUrl(u)) return { ok: false, error: "Ce n'est pas une adresse de webhook Discord (https://discord.com/api/webhooks/…)." };
  try { fs.writeFileSync(discordFile(), twitchCrypt.encrypt(u)); return { ok: true, configured: true }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('discord:post', (evt, text, dataUrl) => {
  const img = dataUrl ? Discord.parseImage(dataUrl) : null;
  if (dataUrl && !img) return { ok: false, error: 'Image invalide.' };
  return Discord.postDiscord((u, o) => net.fetch(u, o), discordWebhook(), text, img);
});
