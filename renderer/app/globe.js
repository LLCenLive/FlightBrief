/* =========================================================
   PROFIL — globe 3D des vols déjà effectués (logbook)
   ---------------------------------------------------------
   v1.3 — lisibilité au zoom dans les zones denses :
   • points aéroports en sprites à taille CONSTANTE à l'écran (ils ne gonflent plus
     quand on zoome, ce qui les faisait se chevaucher en Europe), avec liseré sombre
     pour séparer deux aéroports voisins ;
   • arcs beaucoup plus bas pour les vols courts (avant : 15 unités de "bosse" minimum,
     d'où le nœud de lignes au-dessus de l'Europe) ;
   • trajets identiques dédoublonnés (un seul arc, plus opaque selon le nombre de vols) ;
   • étiquettes OACI qui apparaissent en zoomant, sans jamais se chevaucher ;
   • survol d'un aéroport = ses trajets en surbrillance, le reste s'estompe ;
   • double-clic sur un aéroport = zoom centré dessus, bouton "Vue d'ensemble" ;
   • rotation/zoom ralentis automatiquement quand on est proche du sol.
   ========================================================= */
let flightsGlobeScene = null, flightsGlobeCamera = null, flightsGlobeRenderer = null, flightsGlobeControls = null;
let flightsGlobeGroup = null, flightsGlobeContentGroup = null, flightsGlobeRaycaster = null;
let flightsGlobeSphere = null; // sphère pleine : sert d'écran pour ignorer ce qui est caché derrière
let _flightsGlobeMeshes = []; // arcs + points aéroports, pour le hover/click
let _flightsGlobeArcs = [], _flightsGlobeDots = [], _flightsGlobeLabels = [];
let _flightsGlobeFilters = { rules: 'all', search: '', network: 'all' };
let _airportCoordCache = {}; // ICAO -> {icao,name,lat,lon,elevFt} | null, mémorisé entre 2 rendus
let _flightsGlobeHighlight = null; // clé de ce qui est actuellement mis en évidence
let _flightsGlobeFly = null; // animation de caméra en cours (double-clic / vue d'ensemble)
let _flightsGlobeViewKey = ''; // pour ne recalculer les étiquettes que si la vue a bougé
const GLOBE_RADIUS = 100;
const GLOBE_DEFAULT_DISTANCE = 260;
const GLOBE_FOV = 45;

// Conversion latitude/longitude -> position 3D sur la sphère (convention Three.js standard),
// réutilisée pour les points aéroports et les arcs de trajet.
function latLonToVector3(lat, lon, radius){
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  return new THREE.Vector3(
    -(radius * Math.sin(phi) * Math.cos(theta)),
    (radius * Math.cos(phi)),
    (radius * Math.sin(phi) * Math.sin(theta))
  );
}
function globePointerToNDC(evt, container){
  const rect = container.getBoundingClientRect();
  return {
    x: ((evt.clientX - rect.left) / rect.width) * 2 - 1,
    y: -((evt.clientY - rect.top) / rect.height) * 2 + 1
  };
}

let _flightsGlobeAutoRotate = true; // coupée dès que l'utilisateur clique/interagit avec le globe

/* Zoom molette progressif pour OrbitControls (v1.6.2). La version r128 applique chaque cran de
   molette d'un coup (sans amortissement), d'où des sauts saccadés. Ici la molette fixe une
   distance cible, rejointe en douceur image par image. `floor` = distance du « sol » (rayon du
   globe) : le zoom agit sur l'altitude, donc reste aussi précis de près que de loin. */
function attachSmoothZoom(controls, camera, dom, opts){
  const o = Object.assign({ floor: 0, speed: 0.0014 }, opts || {});
  const off = new THREE.Vector3();
  const st = { target: null };
  controls.enableZoom = false;
  dom.addEventListener('wheel', e => {
    e.preventDefault();
    let dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    dy = Math.max(-240, Math.min(240, dy));
    const cur = st.target != null ? st.target : camera.position.distanceTo(controls.target);
    const alt = Math.max(1e-3, cur - o.floor) * Math.exp(dy * o.speed);
    st.target = Math.max(controls.minDistance, Math.min(controls.maxDistance, o.floor + alt));
    if(o.onStart) o.onStart();
  }, { passive: false });
  // À appeler à chaque image : renvoie true tant que le zoom est en cours.
  st.step = () => {
    if(st.target == null) return false;
    off.copy(camera.position).sub(controls.target);
    const d = off.length(), nd = d + (st.target - d) * 0.22;
    const done = Math.abs(st.target - nd) < Math.max(0.005, (st.target - o.floor) * 0.002);
    off.setLength(done ? st.target : nd);
    camera.position.copy(controls.target).add(off);
    if(done) st.target = null;
    return true;
  };
  st.cancel = () => { st.target = null; };
  return st;
}

// Le globe n'est redessiné que lorsqu'il change (rotation, zoom, survol, données) : à l'arrêt,
// il ne consomme plus de GPU pendant que le simulateur tourne.
let _flightsGlobeDirty = 2, _flightsGlobeZoom = null, _flightsGlobeW = 600, _flightsGlobeH = 480;
function markFlightsGlobeDirty(){ _flightsGlobeDirty = 2; }
function initFlightsGlobe(){
  if(flightsGlobeScene || !window.THREE) return;
  const container = el('flightsGlobe');
  if(!container) return;
  const w = container.clientWidth || 600, h = container.clientHeight || 480;
  _flightsGlobeW = w; _flightsGlobeH = h;

  flightsGlobeScene = new THREE.Scene();
  flightsGlobeCamera = new THREE.PerspectiveCamera(GLOBE_FOV, w / h, 0.1, 2000);
  flightsGlobeCamera.position.set(0, 0, GLOBE_DEFAULT_DISTANCE);

  flightsGlobeRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  flightsGlobeRenderer.setSize(w, h);
  flightsGlobeRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  container.appendChild(flightsGlobeRenderer.domElement);

  // Éclairage léger pour donner un vrai relief 3D à la sphère.
  flightsGlobeScene.add(new THREE.AmbientLight(0x8fb8c9, 0.55));
  const globeSun = new THREE.DirectionalLight(0xffffff, 1.1);
  globeSun.position.set(120, 90, 160);
  flightsGlobeScene.add(globeSun);

  flightsGlobeControls = new THREE.OrbitControls(flightsGlobeCamera, flightsGlobeRenderer.domElement);
  flightsGlobeControls.enableDamping = true;
  flightsGlobeControls.dampingFactor = 0.08;
  // On peut maintenant descendre bien plus près du sol (8 unités ≈ 500 km) : les points
  // gardent leur taille à l'écran, donc un zoom fort écarte réellement les aéroports voisins.
  flightsGlobeControls.minDistance = GLOBE_RADIUS + 8;
  flightsGlobeControls.maxDistance = 520;
  flightsGlobeControls.rotateSpeed = 0.5;
  flightsGlobeControls.enablePan = false;
  flightsGlobeControls.addEventListener('start', () => { _flightsGlobeAutoRotate = false; _flightsGlobeFly = null; });
  _flightsGlobeZoom = attachSmoothZoom(flightsGlobeControls, flightsGlobeCamera, flightsGlobeRenderer.domElement, {
    floor: GLOBE_RADIUS, speed: 0.0014, onStart: () => { _flightsGlobeAutoRotate = false; _flightsGlobeFly = null; }
  });

  flightsGlobeGroup = new THREE.Group();
  flightsGlobeSphere = new THREE.Mesh(
    new THREE.SphereGeometry(GLOBE_RADIUS - 0.6, 64, 48),
    new THREE.MeshPhongMaterial({ color: 0x0d1620, emissive: 0x050a10, shininess: 4, transparent: true, opacity: .95 })
  );
  flightsGlobeGroup.add(flightsGlobeSphere);
  flightsGlobeGroup.add(new THREE.Mesh(
    new THREE.SphereGeometry(GLOBE_RADIUS + 6, 32, 24),
    new THREE.MeshBasicMaterial({ color: 0x39e88f, transparent: true, opacity: .035, side: THREE.BackSide })
  ));
  flightsGlobeScene.add(flightsGlobeGroup);

  // Arcs de trajet + points aéroports, enfants du globe pour tourner avec lui.
  flightsGlobeContentGroup = new THREE.Group();
  flightsGlobeGroup.add(flightsGlobeContentGroup);

  loadFlightsGlobeCoastlines();
  addFlightsGlobeGraticule();

  flightsGlobeRaycaster = new THREE.Raycaster();
  flightsGlobeRaycaster.params.Line = { threshold: 2 };

  container.addEventListener('mousemove', onFlightsGlobePointerMove);
  container.addEventListener('mouseleave', () => { hideFlightsGlobeTooltip(); setFlightsGlobeHighlight(null); });
  container.addEventListener('pointerdown', e => { _flightsGlobeAutoRotate = false; _flightsGlobeDown = { x: e.clientX, y: e.clientY }; });
  container.addEventListener('click', onFlightsGlobeClick);
  container.addEventListener('dblclick', e => { clearTimeout(_flightsGlobeClickTimer); onFlightsGlobeDblClick(e); });
  window.addEventListener('resize', resizeFlightsGlobe);
  document.addEventListener('visibilitychange', () => {
    if(document.hidden) pauseFlightsGlobe();
    else if(el('view-profil') && el('view-profil').classList.contains('active')) resumeFlightsGlobe();
  });

  resumeFlightsGlobe();
}

// Tracé simplifié des côtes (renderer/data/coastlines.json, dérivé de Natural Earth 110m).
let _flightsGlobeCoastlinesLoaded = false;
async function loadFlightsGlobeCoastlines(){
  if(_flightsGlobeCoastlinesLoaded || !flightsGlobeGroup) return;
  _flightsGlobeCoastlinesLoaded = true;
  try{
    const res = await fetch('data/coastlines.json');
    const lines = await res.json();
    const coastR = GLOBE_RADIUS - 0.15;
    // Un peu moins opaques qu'avant (.8 -> .55) : au zoom, les côtes restent lisibles
    // mais ne rivalisent plus avec les points et les trajets, qui sont l'information utile.
    const material = new THREE.LineBasicMaterial({ color: 0xcfe9f2, transparent: true, opacity: .55 });
    const glowMaterial = new THREE.LineBasicMaterial({ color: 0x54d6e8, transparent: true, opacity: .16 });
    // Toutes les côtes dans 2 géométries (segments) au lieu de ~250 lignes séparées :
    // 2 appels de dessin par image au lieu de ~250.
    const segs = r => {
      const arr = [];
      lines.forEach(line => {
        if(!Array.isArray(line) || line.length < 2) return;
        let prev = null;
        line.forEach(([lon, lat]) => {
          const v = latLonToVector3(lat, lon, r);
          if(prev) arr.push(prev.x, prev.y, prev.z, v.x, v.y, v.z);
          prev = v;
        });
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      return g;
    };
    const coastGroup = new THREE.Group();
    coastGroup.add(new THREE.LineSegments(segs(coastR), material));
    coastGroup.add(new THREE.LineSegments(segs(coastR - 0.35), glowMaterial));
    flightsGlobeGroup.add(coastGroup);
    markFlightsGlobeDirty();
  }catch(e){ /* fichier de côtes indisponible -> globe seul, sans bloquer le reste */ }
}

// Quadrillage latitude/longitude discret (tous les 30°).
function addFlightsGlobeGraticule(){
  if(!flightsGlobeGroup) return;
  const r = GLOBE_RADIUS + 0.05;
  const graticule = new THREE.Group();
  const normalMat = new THREE.LineBasicMaterial({ color: 0x3d6b7a, transparent: true, opacity: .1 });
  const majorMat = new THREE.LineBasicMaterial({ color: 0x54d6e8, transparent: true, opacity: .2 });
  for(let lat = -60; lat <= 60; lat += 30){
    const pts = [];
    for(let lon = -180; lon <= 180; lon += 5) pts.push(latLonToVector3(lat, lon, r));
    graticule.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lat === 0 ? majorMat : normalMat));
  }
  for(let lon = -180; lon < 180; lon += 30){
    const pts = [];
    for(let lat = -90; lat <= 90; lat += 5) pts.push(latLonToVector3(lat, lon, r));
    graticule.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lon === 0 ? majorMat : normalMat));
  }
  flightsGlobeGroup.add(graticule);
}

function resizeFlightsGlobe(){
  const container = el('flightsGlobe');
  if(!container || !flightsGlobeRenderer || !flightsGlobeCamera) return;
  const w = container.clientWidth || 600, h = container.clientHeight || 480;
  _flightsGlobeW = w; _flightsGlobeH = h;
  flightsGlobeCamera.aspect = w / h;
  flightsGlobeCamera.updateProjectionMatrix();
  flightsGlobeRenderer.setSize(w, h);
  _flightsGlobeViewKey = '';
  updateFlightsGlobeDotScales(true);
  markFlightsGlobeDirty();
}

// Boucle de rendu : ne tourne QUE pendant que l'onglet Profil est affiché (voir switchView).
let _flightsGlobeAnimHandle = null;
function resumeFlightsGlobe(){
  if(_flightsGlobeAnimHandle || !flightsGlobeRenderer) return;
  markFlightsGlobeDirty();
  animateFlightsGlobe();
}
function pauseFlightsGlobe(){
  if(_flightsGlobeAnimHandle){ cancelAnimationFrame(_flightsGlobeAnimHandle); _flightsGlobeAnimHandle = null; }
}

function animateFlightsGlobe(){
  _flightsGlobeAnimHandle = requestAnimationFrame(animateFlightsGlobe);
  let changed = _flightsGlobeDirty > 0;
  if(_flightsGlobeDirty > 0) _flightsGlobeDirty--;
  if(_flightsGlobeFly){ stepFlightsGlobeFly(); changed = true; }
  if(_flightsGlobeZoom && _flightsGlobeZoom.step()) changed = true;
  if(flightsGlobeControls){
    // Plus on est près du sol, plus la rotation est lente : avant, un glisser de souris
    // à fort zoom faisait défiler un continent entier d'un coup.
    const alt = flightsGlobeCamera.position.length() - GLOBE_RADIUS;
    const k = Math.max(0.06, Math.min(1.2, alt / (GLOBE_DEFAULT_DISTANCE - GLOBE_RADIUS)));
    flightsGlobeControls.rotateSpeed = 0.5 * k;
    if(flightsGlobeControls.update()) changed = true;
  }
  if(flightsGlobeGroup && _flightsGlobeAutoRotate){ flightsGlobeGroup.rotation.y += 0.0006; changed = true; }
  if(!changed) return; // rien n'a bougé : pas de rendu
  updateFlightsGlobeDotScales(false);
  updateFlightsGlobeLabels();
  if(flightsGlobeRenderer && flightsGlobeScene && flightsGlobeCamera) flightsGlobeRenderer.render(flightsGlobeScene, flightsGlobeCamera);
}

function flightsGlobeColor(rules){
  return rules === 'VFR' ? 0xffb020 : 0x54d6e8; // mêmes teintes que --accent-vfr / --accent-ifr
}

function filteredFlightsGlobeData(){
  const q = (_flightsGlobeFilters.search || '').trim().toUpperCase();
  return (window.FBv26 ? FBv26.flights() : db.logbook).filter(f => {
    if(!f.dep || !f.arr) return false;
    if(_flightsGlobeFilters.rules !== 'all' && f.rules !== _flightsGlobeFilters.rules) return false;
    if(_flightsGlobeFilters.network !== 'all' && (f.network || '').trim() !== _flightsGlobeFilters.network) return false;
    if(q){
      const hay = `${f.callsign || ''} ${f.aircraft || ''}`.toUpperCase();
      if(!hay.includes(q)) return false;
    }
    return true;
  });
}

// Résout les coordonnées de chaque OACI via l'index local (main process), avec cache mémoire.
async function resolveAirportCoords(icaoList){
  const results = {};
  await Promise.all(icaoList.map(async icao => {
    if(_airportCoordCache[icao] !== undefined){ results[icao] = _airportCoordCache[icao]; return; }
    let info = null, failed = false;
    try{ info = (window.api && window.api.lookupAirport) ? await window.api.lookupAirport(icao) : null; }
    catch(e){ info = null; failed = true; }
    // Un échec technique (IPC) n'est PAS mémorisé comme "aéroport inconnu" : on retentera.
    if(!failed && info) _airportCoordCache[icao] = info;
    else if(!failed) _airportCoordCache[icao] = null;
    results[icao] = info;
  }));
  return results;
}
// Lecture synchrone du cache (après resolveAirportCoords) — utilisée par les calculs partagés.
function cachedAirportLookup(icao){
  const v = _airportCoordCache[String(icao || '').toUpperCase()];
  return v || null;
}

// Arc de grand cercle stylisé. Hauteur proportionnelle à la distance, SANS plancher fixe :
// un saut de puce Paris–Lyon reste collé au sol au lieu de faire une grande boucle.
function buildArcPoints(startLatLon, endLatLon, radius){
  const startVec = latLonToVector3(startLatLon.lat, startLatLon.lon, radius);
  const endVec = latLonToVector3(endLatLon.lat, endLatLon.lon, radius);
  const distance = startVec.distanceTo(endVec);
  const mid = startVec.clone().add(endVec).multiplyScalar(0.5);
  const bulge = Math.min(radius * 0.32, 0.4 + distance * 0.26);
  if(mid.length() < 1e-6) mid.set(0, radius, 0); // antipodes : cas dégénéré
  mid.normalize().multiplyScalar(radius + bulge);
  const segments = Math.max(12, Math.min(64, Math.round(distance * 0.8)));
  return new THREE.QuadraticBezierCurve3(startVec, mid, endVec).getPoints(segments);
}

/* ---------------- Sprites des points aéroports ---------------- */
let _globeDotTexture = null, _globeHubTexture = null;
function globeDotTexture(){
  if(_globeDotTexture) return _globeDotTexture;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.beginPath(); ctx.arc(32, 32, 30, 0, Math.PI * 2); ctx.fillStyle = 'rgba(6,10,14,.95)'; ctx.fill(); // liseré sombre
  ctx.beginPath(); ctx.arc(32, 32, 22, 0, Math.PI * 2); ctx.fillStyle = '#39e88f'; ctx.fill();
  ctx.beginPath(); ctx.arc(27, 27, 7, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fill(); // reflet
  _globeDotTexture = new THREE.CanvasTexture(c);
  return _globeDotTexture;
}
function globeHubTexture(){
  if(_globeHubTexture) return _globeHubTexture;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 10, 32, 32, 32);
  g.addColorStop(0, 'rgba(57,232,143,.55)'); g.addColorStop(1, 'rgba(57,232,143,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  ctx.beginPath(); ctx.arc(32, 32, 24, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(57,232,143,.7)'; ctx.lineWidth = 2; ctx.stroke();
  _globeHubTexture = new THREE.CanvasTexture(c);
  return _globeHubTexture;
}
// Taille des sprites en pixels écran -> échelle Three.js (sprites sans atténuation de taille).
function globePxToSpriteScale(px){
  return px * 2 * Math.tan((GLOBE_FOV / 2) * Math.PI / 180) / (_flightsGlobeH || 480);
}
let _flightsGlobeLastScaleKey = '';
function updateFlightsGlobeDotScales(force){
  if(!flightsGlobeCamera || !_flightsGlobeDots.length) return;
  const dist = flightsGlobeCamera.position.length();
  // Légère croissance au zoom (x1 à x1.35) pour garder le "relief" sans jamais retomber
  // dans le chevauchement : bien moins que la croissance x5 d'avant (taille en unités monde).
  const zoomBoost = Math.pow(Math.max(1, (GLOBE_DEFAULT_DISTANCE - GLOBE_RADIUS) / Math.max(4, dist - GLOBE_RADIUS)), 0.16);
  const key = zoomBoost.toFixed(3) + '|' + _flightsGlobeH;
  if(!force && key === _flightsGlobeLastScaleKey) return;
  _flightsGlobeLastScaleKey = key;
  const boost = Math.min(1.35, zoomBoost);
  _flightsGlobeDots.forEach(d => {
    const s = globePxToSpriteScale(d.userData.px * boost);
    d.scale.set(s, s, 1);
    if(d.userData.halo){ const hs = s * 2.3; d.userData.halo.scale.set(hs, hs, 1); }
  });
}

function clearFlightsGlobeContent(){
  while(flightsGlobeContentGroup.children.length){
    const m = flightsGlobeContentGroup.children.pop();
    if(m.geometry && !m.isSprite) m.geometry.dispose(); // la géométrie des sprites est partagée par Three.js
    if(m.material) m.material.dispose(); // les textures (partagées) ne sont pas libérées par dispose()
  }
  _flightsGlobeMeshes = []; _flightsGlobeArcs = []; _flightsGlobeDots = [];
  const labels = el('fgLabels'); if(labels) labels.innerHTML = '';
  _flightsGlobeLabels = [];
  _flightsGlobeHighlight = null;
  _flightsGlobeViewKey = '';
  markFlightsGlobeDirty();
}

async function renderFlightsGlobeArcs(){
  if(!flightsGlobeContentGroup) return;
  const statusEl = el('fgStatusMsg');

  const flights = filteredFlightsGlobeData();
  if(!flights.length){
    clearFlightsGlobeContent();
    if(statusEl){ statusEl.textContent = 'Aucun vol avec départ/arrivée renseignés ne correspond aux filtres actuels.'; statusEl.className = 'status-msg'; }
    return;
  }

  if(statusEl){ statusEl.textContent = 'Chargement des coordonnées aéroports…'; statusEl.className = 'status-msg'; }
  const icaos = Array.from(new Set(flights.flatMap(f => [f.dep, f.arr]).filter(Boolean).map(x => x.toUpperCase())));
  const coords = await resolveAirportCoords(icaos);

  clearFlightsGlobeContent();

  // 1) Regroupement par trajet (A–B et B–A = même arc) : 10 allers-retours LFPG–LFBO ne
  //    dessinent plus 10 lignes superposées, mais un seul arc plus lumineux.
  const routes = {};
  const airportUsage = {}; // ICAO -> { info, count, icao }
  flights.forEach(f => {
    const depK = f.dep.toUpperCase(), arrK = f.arr.toUpperCase();
    const dep = coords[depK], arr = coords[arrK];
    if(!dep || !arr) return;
    const key = [depK, arrK].sort().join('|');
    if(!routes[key]) routes[key] = { key, a: depK, b: arrK, aInfo: dep, bInfo: arr, flights: [], ifr: 0, vfr: 0 };
    routes[key].flights.push(f);
    if(f.rules === 'VFR') routes[key].vfr++; else routes[key].ifr++;
    [[depK, dep], [arrK, arr]].forEach(([icao, info]) => {
      if(!airportUsage[icao]) airportUsage[icao] = { info, count: 0, icao };
      airportUsage[icao].count++;
    });
  });

  const routeList = Object.values(routes);
  const maxRoute = Math.max(1, ...routeList.map(r => r.flights.length));
  routeList.forEach(r => {
    const same = r.a === r.b; // tour de piste / vol local : pas d'arc, juste le point
    if(same) return;
    const rules = r.vfr > r.ifr ? 'VFR' : 'IFR';
    const baseOpacity = 0.3 + 0.55 * Math.sqrt(r.flights.length / maxRoute);
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(buildArcPoints(r.aInfo, r.bInfo, GLOBE_RADIUS)),
      new THREE.LineBasicMaterial({ color: flightsGlobeColor(rules), transparent: true, opacity: baseOpacity })
    );
    line.userData.route = r;
    line.userData.baseOpacity = baseOpacity;
    flightsGlobeContentGroup.add(line);
    _flightsGlobeMeshes.push(line);
    _flightsGlobeArcs.push(line);
  });

  // 2) Points aéroports : sprites à taille fixe à l'écran (6 à 15 px selon la fréquentation).
  const airports = Object.values(airportUsage);
  const maxUsage = Math.max(1, ...airports.map(a => a.count));
  airports.sort((a, b) => a.count - b.count); // les plus fréquentés dessinés en dernier (au-dessus)
  airports.forEach((a, i) => {
    const ratio = Math.sqrt(a.count / maxUsage);
    const px = 6 + ratio * 9;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: globeDotTexture(), sizeAttenuation: false, depthWrite: false, transparent: true }));
    sprite.position.copy(latLonToVector3(a.info.lat, a.info.lon, GLOBE_RADIUS + 0.6));
    sprite.renderOrder = 10 + i;
    sprite.userData.airport = a;
    sprite.userData.px = px;
    if(a.count / maxUsage > 0.5 && airports.length > 2){
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: globeHubTexture(), sizeAttenuation: false, depthWrite: false, transparent: true, opacity: .8 }));
      halo.position.copy(sprite.position);
      halo.renderOrder = 5;
      flightsGlobeContentGroup.add(halo);
      sprite.userData.halo = halo; // décoratif : jamais dans _flightsGlobeMeshes (pas de raycast)
    }
    flightsGlobeContentGroup.add(sprite);
    _flightsGlobeMeshes.push(sprite);
    _flightsGlobeDots.push(sprite);
  });
  updateFlightsGlobeDotScales(true);
  markFlightsGlobeDirty();

  // 3) Étiquettes OACI (HTML par-dessus le canvas, positionnées à chaque changement de vue).
  const labelsEl = el('fgLabels');
  if(labelsEl){
    const byImportance = [...airports].sort((a, b) => b.count - a.count);
    labelsEl.innerHTML = byImportance.map(a => `<span class="globe-label" data-icao="${escapeHtml(a.icao)}">${escapeHtml(a.icao)}</span>`).join('');
    const nodes = labelsEl.querySelectorAll('.globe-label');
    _flightsGlobeLabels = byImportance.map((a, i) => ({
      airport: a, node: nodes[i],
      local: latLonToVector3(a.info.lat, a.info.lon, GLOBE_RADIUS + 0.6),
      w: a.icao.length * 7.2 + 10
    }));
  }

  if(statusEl && flights.length && !airports.length){
    // Diagnostic explicite plutôt qu'un globe vide sans explication.
    let why = '';
    try{
      const info = window.api && window.api.airportIndexInfo ? await window.api.airportIndexInfo() : null;
      if(info && !info.count) why = `l'index des aéroports (renderer/data/airports.json) n'a pas pu être chargé${info.error ? ' : ' + info.error : ''}.`;
      else why = `aucun des codes du logbook n'a été trouvé dans l'index (${(info && info.count) || '?'} aéroports). Exemples : ${icaos.slice(0, 5).map(x => '« ' + x + ' »').join(', ')}.`;
    }catch(e){ why = 'recherche des aéroports impossible.'; }
    statusEl.innerHTML = `⚠️ Aucun aéroport placé sur le globe : ${escapeHtml(why)} <a href="#" onclick="retryFlightsGlobe(); return false;">Réessayer</a>`;
    statusEl.className = 'status-msg warn';
    return;
  }
  if(statusEl){
    const airportCount = airports.length;
    statusEl.textContent = flights.length
      ? `${flights.length} vol${flights.length > 1 ? 's' : ''} · ${routeList.length} trajet${routeList.length > 1 ? 's' : ''} distinct${routeList.length > 1 ? 's' : ''} · ${airportCount} aéroport${airportCount > 1 ? 's' : ''}. Double-clic sur un aéroport pour zoomer dessus.`
      : "Aucun des vols filtrés n'a pu être placé sur le globe (aéroport introuvable dans l'index local).";
    statusEl.className = 'status-msg';
  }
}

/* ---------------- Étiquettes OACI sans chevauchement ---------------- */
const _globeTmpVec = typeof THREE !== 'undefined' ? new THREE.Vector3() : null;
const _globeTmpVec2 = typeof THREE !== 'undefined' ? new THREE.Vector3() : null;
function updateFlightsGlobeLabels(){
  if(!_flightsGlobeLabels.length || !flightsGlobeCamera || !flightsGlobeGroup) return;
  const W = _flightsGlobeW, H = _flightsGlobeH; // tailles en cache : aucune lecture de mise en page par image
  const cam = flightsGlobeCamera.position;
  const viewKey = `${cam.x.toFixed(2)},${cam.y.toFixed(2)},${cam.z.toFixed(2)},${flightsGlobeGroup.rotation.y.toFixed(4)},${W},${H},${_flightsGlobeHighlight || ''}`;
  if(viewKey === _flightsGlobeViewKey) return;
  _flightsGlobeViewKey = viewKey;
  // Matrices à jour AVANT la projection (sinon décalage d'une image, visible quand la
  // rotation s'arrête : les étiquettes restaient figées à côté de leur point).
  flightsGlobeScene.updateMatrixWorld();
  flightsGlobeCamera.updateMatrixWorld(); // la caméra n'est pas dans la scène : sa matrice inverse doit être recalculée ici

  const alt = cam.length() - GLOBE_RADIUS;
  // Loin : aucune étiquette (le globe entier est visible, elles seraient illisibles).
  // Moyen : seulement les plus fréquentés. Près : toutes celles qui tiennent sans se chevaucher.
  const maxLabels = alt > 230 ? 0 : alt > 140 ? 10 : alt > 70 ? 30 : 400;
  const camDir = _globeTmpVec2.copy(cam).normalize();
  const placed = [];
  let shown = 0;
  const hl = _flightsGlobeHighlight;
  const hlAirports = hl && hl.startsWith('ap:') ? flightsGlobeConnectedAirports(hl.slice(3)) : (hl && hl.startsWith('rt:') ? new Set(hl.slice(3).split('|')) : null);

  _flightsGlobeLabels.forEach(l => {
    const world = _globeTmpVec.copy(l.local).applyMatrix4(flightsGlobeContentGroup.matrixWorld);
    const facing = world.dot(camDir) / (world.length() || 1);
    const forced = hlAirports && hlAirports.has(l.airport.icao); // toujours afficher ceux mis en évidence
    let visible = facing > 0.25 && (forced || shown < maxLabels);
    let x = 0, y = 0;
    if(visible){
      const p = world.project(flightsGlobeCamera);
      x = (p.x * 0.5 + 0.5) * W; y = (-p.y * 0.5 + 0.5) * H;
      if(x < 0 || x > W || y < 0 || y > H) visible = false;
    }
    if(visible){
      const box = { x1: x + 7, y1: y - 8, x2: x + 7 + l.w, y2: y + 8 };
      if(!forced && placed.some(b => box.x1 < b.x2 && box.x2 > b.x1 && box.y1 < b.y2 && box.y2 > b.y1)) visible = false;
      else { placed.push(box); shown++; }
    }
    if(visible){
      l.node.style.transform = `translate(${Math.round(x + 7)}px, ${Math.round(y - 8)}px)`;
      l.node.classList.add('show');
      l.node.classList.toggle('dim', !!hlAirports && !hlAirports.has(l.airport.icao));
    } else {
      l.node.classList.remove('show');
    }
  });

  // Points situés sur la face cachée : masqués (sinon ils "saignent" à travers la sphère
  // semi-transparente et parasitent le survol).
  _flightsGlobeDots.forEach(d => {
    d.getWorldPosition(_globeTmpVec);
    const vis = _globeTmpVec.normalize().dot(camDir) > -0.02;
    d.visible = vis;
    if(d.userData.halo) d.userData.halo.visible = vis;
  });
}

// Aéroports reliés à un aéroport donné (lui compris), pour la surbrillance au survol.
function flightsGlobeConnectedAirports(icao){
  const set = new Set([icao]);
  _flightsGlobeArcs.forEach(a => { const r = a.userData.route; if(r.a === icao) set.add(r.b); if(r.b === icao) set.add(r.a); });
  return set;
}

// Surbrillance : survol d'un aéroport -> ses trajets à 100 %, les autres presque effacés ;
// survol d'un trajet -> ce trajet seul. null = retour à l'affichage normal.
function setFlightsGlobeHighlight(key){
  if(key === _flightsGlobeHighlight) return;
  _flightsGlobeHighlight = key;
  _flightsGlobeViewKey = '';
  markFlightsGlobeDirty();
  const apIcao = key && key.startsWith('ap:') ? key.slice(3) : null;
  const rtKey = key && key.startsWith('rt:') ? key.slice(3) : null;
  const related = apIcao ? flightsGlobeConnectedAirports(apIcao) : (rtKey ? new Set(rtKey.split('|')) : null);
  _flightsGlobeArcs.forEach(a => {
    const r = a.userData.route;
    let on;
    if(apIcao) on = r.a === apIcao || r.b === apIcao;
    else if(rtKey) on = r.key === rtKey;
    a.material.opacity = key ? (on ? 1 : 0.07) : a.userData.baseOpacity;
  });
  _flightsGlobeDots.forEach(d => {
    d.material.opacity = related ? (related.has(d.userData.airport.icao) ? 1 : 0.35) : 1;
  });
}

function retryFlightsGlobe(){
  Object.keys(_airportCoordCache).forEach(k => { if(_airportCoordCache[k] === null) delete _airportCoordCache[k]; });
  renderFlightsGlobeArcs();
}

function setFlightsGlobeRulesFilter(rules){
  _flightsGlobeFilters.rules = rules;
  el('fgRulesToggle').dataset.rules = rules;
  const order = ['all', 'IFR', 'VFR'];
  document.querySelectorAll('#fgRulesToggle button').forEach((b, i) => {
    b.classList.remove('active-vfr', 'active-ifr');
    if(order[i] === rules) b.classList.add(rules === 'VFR' ? 'active-vfr' : 'active-ifr');
  });
  renderFlightsGlobeArcs();
}

function populateFlightsGlobeNetworkFilter(){
  const sel = el('fgNetwork');
  if(!sel) return;
  const current = sel.value || 'all';
  const networks = Array.from(new Set(db.logbook.map(f => (f.network || '').trim()).filter(Boolean))).sort();
  sel.innerHTML = '<option value="all">Tous les réseaux</option>' + networks.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
  sel.value = networks.includes(current) ? current : 'all';
  _flightsGlobeFilters.network = sel.value;
}

// Raycast commun (survol + double-clic) : ignore tout ce qui se trouve derrière la sphère,
// et donne la priorité aux aéroports sur les arcs (un point est une cible bien plus petite).
function flightsGlobePick(evt){
  if(!flightsGlobeRaycaster || !flightsGlobeCamera || !_flightsGlobeMeshes.length) return null;
  const container = el('flightsGlobe');
  const ndc = globePointerToNDC(evt, container);
  flightsGlobeRaycaster.setFromCamera(ndc, flightsGlobeCamera);
  // Tolérance de survol des arcs proportionnelle à l'altitude (fine au zoom, large de loin).
  const alt = flightsGlobeCamera.position.length() - GLOBE_RADIUS;
  flightsGlobeRaycaster.params.Line.threshold = Math.max(0.12, alt * 0.011);
  const sphereHit = flightsGlobeSphere ? flightsGlobeRaycaster.intersectObject(flightsGlobeSphere)[0] : null;
  const maxDist = sphereHit ? sphereHit.distance + 1.2 : Infinity;
  const hits = flightsGlobeRaycaster.intersectObjects(_flightsGlobeMeshes.filter(m => m.visible)).filter(h => h.distance <= maxDist);
  if(!hits.length) return null;
  return hits.find(h => h.object.userData.airport) || hits[0];
}

function onFlightsGlobePointerMove(evt){
  const container = el('flightsGlobe');
  const hit = flightsGlobePick(evt);
  if(hit){
    const obj = hit.object;
    if(obj.userData.route){
      showFlightsGlobeRouteTooltip(obj.userData.route, evt, container);
      setFlightsGlobeHighlight('rt:' + obj.userData.route.key);
    } else if(obj.userData.airport){
      showFlightsGlobeAirportTooltip(obj.userData.airport, evt, container);
      setFlightsGlobeHighlight('ap:' + obj.userData.airport.icao);
    }
    container.style.cursor = 'pointer';
  } else {
    hideFlightsGlobeTooltip();
    setFlightsGlobeHighlight(null);
    container.style.cursor = 'grab';
  }
}

function positionFlightsGlobeTooltip(tip, evt, container){
  const rect = container.getBoundingClientRect();
  const x = evt.clientX - rect.left, y = evt.clientY - rect.top;
  tip.style.left = Math.max(135, Math.min(rect.width - 135, x)) + 'px';
  tip.style.top = y + 'px';
  // Près du haut du globe, l'infobulle passe sous le curseur au lieu d'être coupée.
  tip.style.transform = y < 150 ? 'translate(-50%, 18px)' : 'translate(-50%, -115%)';
}
function showFlightsGlobeRouteTooltip(r, evt, container){
  const tip = el('fgTooltip');
  if(!tip) return;
  positionFlightsGlobeTooltip(tip, evt, container);
  const recent = [...r.flights].sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 4);
  const nm = FBShared.haversineNm(r.aInfo.lat, r.aInfo.lon, r.bInfo.lat, r.bInfo.lon);
  tip.innerHTML = `
    <div class="tt-title ${r.vfr > r.ifr ? 'vfr' : 'ifr'}">${escapeHtml(r.a)} ↔ ${escapeHtml(r.b)}</div>
    <div class="tt-line">${r.flights.length} vol${r.flights.length > 1 ? 's' : ''} · ${Math.round(nm).toLocaleString(FBI18N.locale())} NM</div>
    ${recent.map(f => `<div class="tt-line tt-small">${escapeHtml(FBShared.fmtDateFr(f.date))} · ${escapeHtml(f.callsign || '—')} · ${escapeHtml(f.aircraft || '—')}</div>`).join('')}
    ${r.flights.length > recent.length ? `<div class="tt-line tt-small">+ ${r.flights.length - recent.length} autre(s)</div>` : ''}
  `;
  tip.classList.remove('hidden');
}
function showFlightsGlobeAirportTooltip(a, evt, container){
  const tip = el('fgTooltip');
  if(!tip) return;
  positionFlightsGlobeTooltip(tip, evt, container);
  const connected = flightsGlobeConnectedAirports(a.icao).size - 1;
  tip.innerHTML = `
    <div class="tt-title">${escapeHtml(a.icao)}</div>
    <div class="tt-line">${escapeHtml((a.info && a.info.name) || '')}</div>
    <div class="tt-line">${a.count} départ${a.count > 1 ? 's' : ''}/arrivée${a.count > 1 ? 's' : ''} · ${connected} destination${connected > 1 ? 's' : ''}</div>
    <div class="tt-line tt-small">Clic : départs & arrivées · double-clic : zoom</div>
  `;
  tip.classList.remove('hidden');
}
function hideFlightsGlobeTooltip(){
  const tip = el('fgTooltip');
  if(tip) tip.classList.add('hidden');
}

/* ---------------- Déplacements de caméra animés ---------------- */
function flyFlightsGlobeTo(dirWorld, distance){
  if(!flightsGlobeCamera) return;
  if(_flightsGlobeZoom) _flightsGlobeZoom.cancel();
  _flightsGlobeAutoRotate = false;
  _flightsGlobeFly = {
    fromDir: flightsGlobeCamera.position.clone().normalize(),
    toDir: dirWorld.clone().normalize(),
    fromDist: flightsGlobeCamera.position.length(),
    toDist: Math.max(flightsGlobeControls.minDistance, Math.min(flightsGlobeControls.maxDistance, distance)),
    t: 0
  };
}
function stepFlightsGlobeFly(){
  const fly = _flightsGlobeFly;
  if(!fly) return;
  fly.t = Math.min(1, fly.t + 0.035);
  const e = fly.t < 0.5 ? 2 * fly.t * fly.t : 1 - Math.pow(-2 * fly.t + 2, 2) / 2; // easeInOutQuad
  const dir = fly.fromDir.clone().lerp(fly.toDir, e);
  if(dir.lengthSq() < 1e-6) dir.copy(fly.toDir);
  dir.normalize();
  flightsGlobeCamera.position.copy(dir.multiplyScalar(fly.fromDist + (fly.toDist - fly.fromDist) * e));
  flightsGlobeCamera.lookAt(0, 0, 0);
  if(fly.t >= 1) _flightsGlobeFly = null;
}
function onFlightsGlobeDblClick(evt){
  const hit = flightsGlobePick(evt);
  if(!hit || !hit.object.userData.airport) return;
  const world = new THREE.Vector3();
  hit.object.getWorldPosition(world);
  const alt = flightsGlobeCamera.position.length() - GLOBE_RADIUS;
  flyFlightsGlobeTo(world, GLOBE_RADIUS + Math.max(12, Math.min(45, alt * 0.45)));
}
// Clic simple sur un aéroport : encadré avec tous ses départs et arrivées.
// Ignoré si la souris a bougé (rotation du globe) ; différé de 260 ms pour laisser
// passer un éventuel double-clic (qui, lui, zoome sur l'aéroport).
let _flightsGlobeDown = null, _flightsGlobeClickTimer = null;
function onFlightsGlobeClick(evt){
  if(_flightsGlobeDown && Math.hypot(evt.clientX - _flightsGlobeDown.x, evt.clientY - _flightsGlobeDown.y) > 5) return;
  const hit = flightsGlobePick(evt);
  if(!hit || !hit.object.userData.airport) return;
  const icao = hit.object.userData.airport.icao;
  clearTimeout(_flightsGlobeClickTimer);
  _flightsGlobeClickTimer = setTimeout(() => openAirportModal(icao), 260);
}
function openAirportModal(icao){
  const F = FBShared;
  icao = String(icao || '').toUpperCase();
  const byDate = (a, b) => (b.date || '').localeCompare(a.date || '') || (b.id || '').localeCompare(a.id || '');
  const deps = db.logbook.filter(f => F.up(f.dep) === icao).sort(byDate);
  const arrs = db.logbook.filter(f => F.up(f.arr) === icao).sort(byDate);
  const all = new Set([...deps, ...arrs]);
  const info = cachedAirportLookup(icao);
  const minutes = [...all].reduce((n, f) => n + (f.durationMin || 0), 0);
  const others = new Set([...deps.map(f => F.up(f.arr)), ...arrs.map(f => F.up(f.dep))].filter(k => k && k !== icao));
  const lrs = arrs.map(F.flightLandingRate).filter(v => v != null);
  const avgLr = lrs.length ? -(lrs.reduce((n, v) => n + Math.abs(v), 0) / lrs.length) : null;
  const hangar = FBShared.assignFlightsToHangar(db.hangar, db.logbook);
  const acName = f => { for(const a of db.hangar) if(hangar[a.id].flights.includes(f)) return a.name; return f.aircraft || '—'; };
  const table = (list, otherKey, otherLabel, showLanding) => list.length ? `<div style="overflow-x:auto;"><table class="phase-table">
      <thead><tr><th>Date</th><th>Indicatif</th><th>${otherLabel}</th><th>Appareil</th><th>Durée</th>${showLanding ? '<th>Toucher</th>' : ''}<th></th></tr></thead>
      <tbody>${list.map(f => {
        const lr = F.flightLandingRate(f), g = F.flightLandingGrade(f);
        return `<tr>
          <td>${F.fmtDateFr(f.date)}</td>
          <td>${escapeHtml(f.callsign || '—')}</td>
          <td class="mono">${escapeHtml(f[otherKey] || '----')}</td>
          <td>${escapeHtml(acName(f))}</td>
          <td>${F.fmtHm(f.durationMin)}</td>
          ${showLanding ? `<td>${lr != null ? `<span class="grade-dot" style="background:${g.color}"></span>${F.fmtFpm(lr)}` : '—'}</td>` : ''}
          <td>${f.trackData ? `<button class="icon-btn" onclick="openRouteModal('${f.id}')">Carte</button>` : ''}</td>
        </tr>`;
      }).join('')}</tbody></table></div>` : '<div class="hint">Aucun vol.</div>';
  el('airportModal').innerHTML = `
    <div class="modal-head">
      <div>
        <div class="eyebrow">Aéroport</div>
        <h3 style="font-size:18px;">${escapeHtml(icao)}${info && info.name ? ` <span class="hint" style="font-size:13px; font-family:var(--font-body);">— ${escapeHtml(info.name)}</span>` : ''}</h3>
      </div>
      <button class="icon-btn" onclick="closeAirportModal()">Fermer</button>
    </div>
    <div class="telemetry-grid">
      <div class="tstat"><div class="cap">Départs</div><div class="val">${deps.length}</div></div>
      <div class="tstat"><div class="cap">Arrivées</div><div class="val">${arrs.length}</div></div>
      <div class="tstat"><div class="cap">Heures de vol</div><div class="val">${F.fmtHm(minutes)}</div></div>
      <div class="tstat"><div class="cap">Terrains reliés</div><div class="val">${others.size}</div></div>
      <div class="tstat"><div class="cap">Toucher moyen ici</div><div class="val">${F.fmtFpm(avgLr)}</div></div>
      <div class="tstat"><div class="cap">Dernière visite</div><div class="val">${F.fmtDateFr([...all].map(f => f.date).filter(Boolean).sort().pop())}</div></div>
    </div>
    <h4 class="modal-subhead">🛫 Départs (${deps.length})</h4>
    ${table(deps, 'arr', 'Destination', false)}
    <h4 class="modal-subhead">🛬 Arrivées (${arrs.length})</h4>
    ${table(arrs, 'dep', 'Provenance', true)}
  `;
  el('airportModalOverlay').classList.remove('hidden');
  el('airportModal').scrollTop = 0;
  hideFlightsGlobeTooltip();
}
function closeAirportModal(){ el('airportModalOverlay').classList.add('hidden'); }

function resetFlightsGlobeView(){
  if(!flightsGlobeCamera) return;
  flyFlightsGlobeTo(flightsGlobeCamera.position.clone(), GLOBE_DEFAULT_DISTANCE);
}

function bindFlightsGlobeControls(){
  const search = el('fgSearch');
  if(search){
    search.addEventListener('input', debounce(() => {
      _flightsGlobeFilters.search = search.value;
      renderFlightsGlobeArcs();
    }, 200));
  }
  const network = el('fgNetwork');
  if(network){
    network.addEventListener('change', () => {
      _flightsGlobeFilters.network = network.value;
      renderFlightsGlobeArcs();
    });
  }
}

