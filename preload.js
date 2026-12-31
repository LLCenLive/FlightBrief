const { contextBridge, ipcRenderer } = require('electron');
ipcRenderer.setMaxListeners(40); // un écouteur par module de l'interface, posé une seule fois

// v1.7 — langue choisie (lue avant le premier affichage pour éviter un flash en français)
contextBridge.exposeInMainWorld('fbLang', ipcRenderer.sendSync('i18n:getLang'));

contextBridge.exposeInMainWorld('api', {
  setLang: (l) => ipcRenderer.invoke('i18n:setLang', l),
  loadDb: () => ipcRenderer.invoke('db:load'),
  saveDb: (data) => ipcRenderer.invoke('db:save', data),
  trackPath: (key) => ipcRenderer.sendSync('db:path', key),
  getObsPort: () => ipcRenderer.invoke('obs:getPort'),
  getLiveOverlayPort: () => ipcRenderer.invoke('obs:getLiveOverlayPort'),
  copyToClipboard: (text) => ipcRenderer.invoke('clipboard:write', text),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  getDataPath: () => ipcRenderer.invoke('app:getDataPath'),
  getVersion: () => ipcRenderer.invoke('app:getVersion'),
  checkUpdate: () => ipcRenderer.invoke('app:checkUpdate'),
  releaseNotes: (version) => ipcRenderer.invoke('app:releaseNotes', version),
  reload: () => ipcRenderer.invoke('app:reload'),
  pushLiveUpdate: (data) => ipcRenderer.send('live:update', data),
  onObsServerError: (cb) => ipcRenderer.on('obs:serverError', (_, msg) => cb(msg)),
  onLiveOverlayServerError: (cb) => ipcRenderer.on('liveOverlay:serverError', (_, msg) => cb(msg)),
  pushLiveOverlayUpdate: (data) => ipcRenderer.send('live:updateOverlay', data),
  lookupAirport: (icao) => ipcRenderer.invoke('airport:lookup', icao),
  airportRunways: (icao) => ipcRenderer.invoke('airport:runways', icao),
  airportIndexInfo: () => ipcRenderer.invoke('airport:indexInfo')
});

// v1.5 — sauvegardes automatiques du fichier de données
contextBridge.exposeInMainWorld('backups', {
  list: () => ipcRenderer.invoke('backups:list'),
  now: () => ipcRenderer.invoke('backups:now'),
  restore: (name) => ipcRenderer.invoke('backups:restore', name),
  openFolder: () => ipcRenderer.invoke('backups:openFolder'),
  recoveryInfo: () => ipcRenderer.invoke('backups:recoveryInfo')
});

// v1.5 — mise à jour en un clic
contextBridge.exposeInMainWorld('updater', {
  download: () => ipcRenderer.invoke('update:download'),
  install: () => ipcRenderer.invoke('update:install'),
  onProgress: (cb) => ipcRenderer.on('update:progress', (_, d) => cb(d)),
  onDownloaded: (cb) => ipcRenderer.on('update:downloaded', (_, d) => cb(d)),
  onError: (cb) => ipcRenderer.on('update:error', (_, d) => cb(d))
});

// v1.5 — contrôleurs en ligne (VATSIM + IVAO)
// v2.1 — logbook : export CSV (dossier exports de l'appli) et import des vols VATSIM / IVAO
contextBridge.exposeInMainWorld('logbookIO', {
  exportCsv: (csv) => ipcRenderer.invoke('logbook:exportCsv', { csv }),
  exportFile: (name, text) => ipcRenderer.invoke('logbook:exportFile', { name, text }),
  openExports: () => ipcRenderer.invoke('logbook:openExports'),
  reveal: (file) => ipcRenderer.invoke('logbook:revealExport', file),
  vatsim: (cid) => ipcRenderer.invoke('netimport:vatsim', { cid }),
  ivao: (vid, apiKey) => ipcRenderer.invoke('netimport:ivao', { vid, apiKey })
});

// v2.1 — events VATSIM + IVAO
contextBridge.exposeInMainWorld('netEvents', {
  get: (force) => ipcRenderer.invoke('events:get', { force: !!force })
});

contextBridge.exposeInMainWorld('atc', {
  get: (opts) => ipcRenderer.invoke('atc:get', opts || {}),
  friends: (opts) => ipcRenderer.invoke('atc:friends', opts || {})
});

// v1.5 — overlay d'alertes (OBS) et bot Twitch
contextBridge.exposeInMainWorld('alerts', {
  push: (a) => ipcRenderer.send('alerts:push', a),
  setConfig: (c) => ipcRenderer.send('alerts:config', c),
  getPort: () => ipcRenderer.invoke('alerts:getPort')
});
contextBridge.exposeInMainWorld('twitch', {
  getState: () => ipcRenderer.invoke('twitch:getState'),
  setConfig: (c) => ipcRenderer.invoke('twitch:setConfig', c),
  startLogin: () => ipcRenderer.invoke('twitch:startLogin'),
  cancelLogin: () => ipcRenderer.invoke('twitch:cancelLogin'),
  checkClientId: (id) => ipcRenderer.invoke('twitch:checkClientId', id),
  logout: () => ipcRenderer.invoke('twitch:logout'),
  bet: (action) => ipcRenderer.invoke('twitch:bet', action),
  test: (kind) => ipcRenderer.invoke('twitch:test', kind),
  landingInfo: (info) => ipcRenderer.send('twitch:landingInfo', info),
  onState: (cb) => ipcRenderer.on('twitch:state', (_, s) => cb(s)),
  onLoginResult: (cb) => ipcRenderer.on('twitch:loginResult', (_, r) => cb(r))
});

// v1.6 — captures d'écran des vols
contextBridge.exposeInMainWorld('shots', {
  setConfig: (c) => ipcRenderer.invoke('shots:setConfig', c),
  capture: (reason) => ipcRenderer.invoke('shots:capture', reason),
  list: (range) => ipcRenderer.invoke('shots:list', range),
  resolve: (names) => ipcRenderer.invoke('shots:resolve', names),
  remove: (name) => ipcRenderer.invoke('shots:delete', name),
  stats: () => ipcRenderer.invoke('shots:stats'),
  openFolder: () => ipcRenderer.invoke('shots:openFolder'),
  openFile: (name) => ipcRenderer.invoke('shots:openFile', name),
  importFiles: () => ipcRenderer.invoke('shots:import'),
  add: (photo) => ipcRenderer.invoke('shots:add', photo),
  dataUrl: (name) => ipcRenderer.invoke('shots:dataUrl', name),
  original: (name) => ipcRenderer.invoke('shots:original', name),
  saveEdit: (name, dataUrl, edit) => ipcRenderer.invoke('shots:saveEdit', name, dataUrl, edit),
  logo: () => ipcRenderer.invoke('app:logo'),
  onTaken: (cb) => ipcRenderer.on('shots:taken', (_, s) => cb(s))
});
// v1.7 — « À bord » : passagers du chat, miles, passeport, cartes postales, titre du stream, carnet public
contextBridge.exposeInMainWorld('cabin', {
  getState: () => ipcRenderer.invoke('cabin:getState'),
  setConfig: (c) => ipcRenderer.invoke('cabin:setConfig', c),
  setPlan: (p) => ipcRenderer.send('cabin:setPlan', p),
  boarding: (action) => ipcRenderer.invoke('cabin:boarding', action),
  turbulence: () => ipcRenderer.invoke('cabin:turbulence'),
  quizNow: (id) => ipcRenderer.invoke('cabin:quizNow', id || null), // v2.5
  shop: () => ipcRenderer.invoke('cabin:shop'),
  // v1.9 — publication GitHub Pages du carnet public (le jeton ne revient jamais vers l'interface)
  publishInfo: () => ipcRenderer.invoke('publish:info'),
  publishSetToken: (t) => ipcRenderer.invoke('publish:setToken', t),
  publishClearToken: () => ipcRenderer.invoke('publish:clearToken'),
  publishCheck: (o) => ipcRenderer.invoke('publish:check', o),
  publishRun: (o) => ipcRenderer.invoke('publish:run', o),
  ranking: () => ipcRenderer.invoke('cabin:ranking'),
  viewer: (user) => ipcRenderer.invoke('cabin:viewer', user),
  removeViewer: (user) => ipcRenderer.invoke('cabin:removeViewer', user),
  forgetCity: (user) => ipcRenderer.invoke('cabin:forgetCity', user),
  flights: () => ipcRenderer.invoke('cabin:flights'),
  flightInfo: (range) => ipcRenderer.invoke('cabin:flightInfo', range),
  savePostcard: (p) => ipcRenderer.invoke('cabin:savePostcard', p),
  postcardUrl: (name) => ipcRenderer.invoke('cabin:postcardUrl', name),
  openPostcards: () => ipcRenderer.invoke('cabin:openPostcards'),
  titleSuggest: () => ipcRenderer.invoke('cabin:titleSuggest'),
  setTitle: (p) => ipcRenderer.invoke('cabin:setTitle', p),
  channelAuthInfo: () => ipcRenderer.invoke('cabin:channelAuthInfo'),
  channelLogin: () => ipcRenderer.invoke('cabin:channelLogin'),
  channelCancel: () => ipcRenderer.invoke('cabin:channelCancel'),
  channelLogout: () => ipcRenderer.invoke('cabin:channelLogout'),
  chooseExportDir: () => ipcRenderer.invoke('cabin:chooseExportDir'),
  exportPublic: (o) => ipcRenderer.invoke('cabin:exportPublic', o),
  openDir: (d) => ipcRenderer.invoke('cabin:openDir', d),
  onState: (cb) => ipcRenderer.on('cabin:state', (_, s) => cb(s)),
  onLanded: (cb) => ipcRenderer.on('cabin:landed', (_, d) => cb(d)),
  onProposeTitle: (cb) => ipcRenderer.on('cabin:proposeTitle', (_, d) => cb(d)),
  onChannelLogin: (cb) => ipcRenderer.on('cabin:channelLoginResult', (_, d) => cb(d))
});
// v1.6 — rappel « tracker non lancé »
contextBridge.exposeInMainWorld('watch', {
  setConfig: (c) => ipcRenderer.invoke('watch:setConfig', c),
  onMoving: (cb) => ipcRenderer.on('watch:moving', (_, d) => cb(d)),
  onAutoStarted: (cb) => ipcRenderer.on('watch:autostarted', () => cb()),
  onFocusTracker: (cb) => ipcRenderer.on('watch:focus-tracker', () => cb())
});

// Compagnon mobile (PWA servie sur le réseau local, voir main.js / server.js)
contextBridge.exposeInMainWorld('mobile', {
  setEnabled: (enabled) => ipcRenderer.invoke('mobile:setEnabled', !!enabled),
  getStatus: () => ipcRenderer.invoke('mobile:getStatus'),
  regenToken: () => ipcRenderer.invoke('mobile:regenToken'),
  onStatus: (cb) => ipcRenderer.on('mobile:status', (_, s) => cb(s))
});

contextBridge.exposeInMainWorld('winCtl', {
  minimize: () => ipcRenderer.invoke('win:minimize'),
  maximizeToggle: () => ipcRenderer.invoke('win:maximizeToggle'),
  close: () => ipcRenderer.invoke('win:close'),
  isMaximized: () => ipcRenderer.invoke('win:isMaximized'),
  platform: () => ipcRenderer.invoke('win:platform'),
  mini: (on, opt) => ipcRenderer.invoke('win:mini', !!on, !!opt), // v2.6 — mini-fenêtre au premier plan
  keepAwake: on => ipcRenderer.send('win:keepAwake', !!on), // v2.6 — veille long-courrier
  attention: text => ipcRenderer.send('win:attention', String(text || '')),
  zoom: f => ipcRenderer.invoke('win:zoom', f), // sans valeur : lit la taille en cours
  onMaximizedChange: (cb) => ipcRenderer.on('win:maximized-change', (_, v) => cb(v))
});

contextBridge.exposeInMainWorld('tracker', {
  connect: () => ipcRenderer.invoke('tracker:connect'),
  setSimConfig: (c) => ipcRenderer.invoke('tracker:setSimConfig', c), // v2.5 — MSFS / X-Plane
  disconnect: () => ipcRenderer.invoke('tracker:disconnect'),
  isConnected: () => ipcRenderer.invoke('tracker:isConnected'),
  stopTracking: () => ipcRenderer.invoke('tracker:stopTracking'),
  loadPendingFlight: () => ipcRenderer.invoke('tracker:loadPendingFlight'),
  clearPendingFlight: () => ipcRenderer.invoke('tracker:clearPendingFlight'),
  onStatus: (cb) => ipcRenderer.on('tracker:status', (_, d) => cb(d)),
  onTelemetry: (cb) => ipcRenderer.on('tracker:telemetry', (_, d) => cb(d)),
  onFlightStart: (cb) => ipcRenderer.on('tracker:flight-start', (_, d) => cb(d)),
  onFlightLanded: (cb) => ipcRenderer.on('tracker:flight-landed', (_, d) => cb(d)),
  onFlightEnd: (cb) => ipcRenderer.on('tracker:flight-end', (_, d) => cb(d)),
  onFlightRejected: (cb) => ipcRenderer.on('tracker:flight-rejected', (_, d) => cb(d)),
  onFlightResumed: (cb) => ipcRenderer.on('tracker:flight-resumed', (_, d) => cb(d)),
  onGoAround: (cb) => ipcRenderer.on('tracker:go-around', (_, d) => cb(d)),
  onTouchAndGo: (cb) => ipcRenderer.on('tracker:touch-and-go', (_, d) => cb(d)),
  onProgress: (cb) => ipcRenderer.on('tracker:progress', (_, d) => cb(d)),
  onFastAgl: (cb) => ipcRenderer.on('tracker:fastAgl', (_, d) => cb(d))
});

// v1.7 — plugin Stream Deck
// v1.9 — voix du copilote rendue en WAV pour la jouer sur la sortie audio choisie
contextBridge.exposeInMainWorld('tts', {
  available: () => ipcRenderer.invoke('tts:available'),
  speak: (text, opts) => ipcRenderer.invoke('tts:speak', text, opts),
  warm: () => ipcRenderer.send('tts:warm')
});

// v1.9 — appli FlightBrief dans l'EFB de MSFS 2024 (paquet du dossier Community)
contextBridge.exposeInMainWorld('efbPkg', {
  status: () => ipcRenderer.invoke('efb:status'),
  install: () => ipcRenderer.invoke('efb:install')
});

contextBridge.exposeInMainWorld('deck', {
  pushWatch: w => ipcRenderer.send('deck:watch', w),
  onAction: (cb) => ipcRenderer.on('deck:action', (_, a) => cb(a)),
  pushUi: (s) => ipcRenderer.send('deck:ui', s),
  install: () => ipcRenderer.invoke('deck:install'),
  newToken: () => ipcRenderer.invoke('deck:newToken')
});

// v2.3 — parkings, Discord (l'adresse du webhook ne revient jamais vers l'interface)
contextBridge.exposeInMainWorld('stands', { find: (o) => ipcRenderer.invoke('stands:find', o), nearest: (o) => ipcRenderer.invoke('stands:nearest', o) });
contextBridge.exposeInMainWorld('discord', {
  info: () => ipcRenderer.invoke('discord:info'),
  setWebhook: (url) => ipcRenderer.invoke('discord:setWebhook', url),
  post: (text, dataUrl) => ipcRenderer.invoke('discord:post', text, dataUrl)
});

// v1.7 — « Où voler aujourd'hui ? »
// v1.9 — « Signaler un bug » : prépare le rapport, ouvre l'issue GitHub pré-remplie (le pilote l'envoie lui-même).
contextBridge.exposeInMainWorld('bugReport', {
  prepare: (o) => ipcRenderer.invoke('bug:prepare', o || {}),
  open: (r) => ipcRenderer.invoke('bug:open', r),
  text: (r) => ipcRenderer.invoke('bug:text', r)
});
contextBridge.exposeInMainWorld('fly', { suggest: (o) => ipcRenderer.invoke('fly:suggest', o), countries: (icaos) => ipcRenderer.invoke('geo:countries', icaos) });

