(function(){
'use strict';
const FBv15 = window.FBv15;
const $ = id => document.getElementById(id);

/* =========================================================
   4. APPROCHE FINALE EN 3D
   ========================================================= */
const ap3d = { renderer: null, raf: null, scene: null, camera: null, controls: null, curve: null, plane: null, pts: [], playing: false, u: 1, exag: 1, view: 'chase', build: null, ro: null };
const FT = 0.3048;
function enu(origin, lat, lon){
  const cos = Math.cos(origin.lat * Math.PI / 180);
  return { x: (lon - origin.lon) * 111320 * cos, n: (lat - origin.lat) * 111320 };
}
FBv15.disposeApproach3D = function(){
  if(ap3d.raf) cancelAnimationFrame(ap3d.raf);
  ap3d.raf = null; ap3d.playing = false;
  if(ap3d.ro){ ap3d.ro.disconnect(); ap3d.ro = null; }
  if(ap3d.controls){ ap3d.controls.dispose(); ap3d.controls = null; }
  if(ap3d.scene){ ap3d.scene.traverse(o => { if(o.geometry) o.geometry.dispose(); if(o.material){ (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose()); } }); }
  if(ap3d.renderer){ ap3d.renderer.dispose(); if(ap3d.renderer.domElement.parentNode) ap3d.renderer.domElement.remove(); }
  ap3d.renderer = null; ap3d.scene = null; ap3d.camera = null; ap3d.curve = null; ap3d.plane = null; ap3d.zoom = null;
};
FBv15.renderApproach3D = async function(f){
  FBv15.disposeApproach3D();
  if(window.FBCabin) FBCabin.renderRouteCabin(f).catch(() => {});
  ap3d.flight = f;
  return load3D(f);
};
// v2.2 : rejeu 3D de l'approche OU du décollage (menu « Approche / Décollage »).
async function load3D(f){
  const sec = $('approach3dSection');
  if(!sec) return;
  const td = f && f.trackData;
  const hasArr = !!(td && td.touchdown), hasDep = !!(td && td.takeoff && Array.isArray(td.path));
  sec.classList.toggle('hidden', !hasArr && !hasDep);
  if(!hasArr && !hasDep) return;
  const mode = ap3d.mode === 'dep' && hasDep ? 'dep' : hasArr ? 'arr' : 'dep';
  const sel = $('ap3dMode');
  if(sel){
    [...sel.options].forEach(o => { o.disabled = o.value === 'dep' ? !hasDep : !hasArr; });
    sel.value = mode;
  }
  return mode === 'dep' ? loadDeparture3D(f) : loadApproach3D(f);
}
FBv15.approachSetMode = m => {
  ap3d.mode = m === 'dep' ? 'dep' : 'arr';
  if(ap3d.flight){ FBv15.disposeApproach3D(); load3D(ap3d.flight); }
};
async function loadDeparture3D(f){
  const sec = $('approach3dSection');
  const td = f.trackData, k = td.takeoff, z = k && k.zone;
  sec.classList.remove('hidden');
  if(!window.THREE || !z || z.thresholdLat == null){
    $('approach3dHint').textContent = !window.THREE ? 'Moteur 3D indisponible (fichier renderer/vendor/three manquant).' : 'Piste de départ non identifiée pour ce vol : décollage 3D indisponible.';
    $('approach3d').innerHTML = '';
    return;
  }
  // Course au décollage (au sol, > 10 kt, dans la minute qui précède) puis montée initiale,
  // jusqu'à 6 NM du lâcher des roues ou 6 min après.
  const P = td.path;
  const li = P.findIndex(p => p.phase === 'liftoff');
  const t0 = li >= 0 ? P[li].ts : k.ts;
  const offLat = k.liftoffLat != null ? k.liftoffLat : k.lat, offLon = k.liftoffLon != null ? k.liftoffLon : k.lon;
  const raw = [];
  for(const p of P){
    if(p.ts < t0 - 60000) continue;
    if(p.phase === 'taxi_out'){ if((p.gsKt || 0) >= 10) raw.push(p); continue; }
    if(p.phase !== 'liftoff' && p.phase !== 'air') break;
    if(p.ts > t0 + 6 * 60000 || FBShared.haversineNm(p.lat, p.lon, offLat, offLon) > 6) break;
    raw.push(p);
  }
  const pts = [];
  raw.forEach(p => {
    const prev = pts[pts.length - 1];
    if(prev && FBShared.haversineNm(prev.lat, prev.lon, p.lat, p.lon) * 1852 < 4) pts[pts.length - 1] = p;
    else pts.push(p);
  });
  if(pts.length < 4){
    $('approach3d').innerHTML = '';
    $('approach3dHint').textContent = "Pas assez de points enregistrés après le décollage pour le reconstituer.";
    return;
  }
  const depIcao = FBShared.up(f.dep || (td.depGuess && td.depGuess.icao));
  const ap = depIcao ? (await resolveAirportCoords([depIcao]))[depIcao] : null;
  const elevFt = ap && ap.elevFt != null ? ap.elevFt : (pts[0].altFt != null ? pts[0].altFt : 0);
  const air = pts.filter(p => p.phase === 'air');
  const fine = air.length > 3 && air.filter((p, i) => i && p.ts - air[i - 1].ts <= 1500).length > air.length / 2;
  $('approach3dHint').innerHTML = `Course au décollage et montée initiale réelles (<span style="color:#dfe6ec">blanc</span> au sol, <span style="color:#54d6e8">cyan</span> en vol, <span style="color:#39e88f">●</span> lâcher des roues). ${fine ? 'Un point par seconde.' : 'Vol enregistré avant la v2.2 : un point toutes les 5 s, trajectoire lissée.'} Glisser pour tourner, molette pour zoomer.`;
  ap3d.build = { mode: 'dep', pts, z, t: k, elevFt };
  ap3d.exag = $('ap3dExag').checked ? 3 : 1;
  buildApproachScene();
}
async function loadApproach3D(f){
  const sec = $('approach3dSection');
  const td = f && f.trackData;
  const t = td && td.touchdown;
  const z = t && t.zone;
  if(!window.THREE || !t || !z || z.thresholdLat == null || !Array.isArray(td.path)){
    sec.classList.toggle('hidden', !t);
    if(t) $('approach3dHint').textContent = !window.THREE ? 'Moteur 3D indisponible (fichier renderer/vendor/three manquant).' : 'Piste non identifiée pour ce vol : approche 3D indisponible.';
    if(t) $('approach3d').innerHTML = '';
    return;
  }
  const tdTs = t.ts || Infinity;
  const raw = td.path.filter(p => (p.phase === 'air' || p.phase === 'touchdown') && p.ts <= tdTs + 500 && FBShared.haversineNm(p.lat, p.lon, t.lat, t.lon) <= 6);
  if(!raw.some(p => p.phase === 'touchdown')) raw.push({ ...t, phase: 'touchdown' });
  // v1.8 : au toucher, le tracker enregistre un point « air » et un point « touchdown » au même
  // endroit (hauteur altimètre puis 0) : la courbe faisait alors un segment vertical et l'avion
  // se dressait à la verticale. On écarte les points à moins de 4 m du précédent (le dernier gagne).
  const pts = [];
  raw.forEach(p => {
    const prev = pts[pts.length - 1];
    if(prev && FBShared.haversineNm(prev.lat, prev.lon, p.lat, p.lon) * 1852 < 4) pts[pts.length - 1] = p;
    else pts.push(p);
  });
  if(pts.length < 4){
    sec.classList.remove('hidden');
    $('approach3d').innerHTML = '';
    $('approach3dHint').textContent = "Pas assez de points enregistrés sur les 6 derniers NM pour reconstituer l'approche.";
    return;
  }
  sec.classList.remove('hidden');
  const arrIcao = FBShared.up(f.arr || (td.arrGuess && td.arrGuess.icao));
  const ap = arrIcao ? (await resolveAirportCoords([arrIcao]))[arrIcao] : null;
  const elevFt = ap && ap.elevFt != null ? ap.elevFt : (t.altFt != null ? t.altFt : 0);
  const fine = pts.filter(p => p.aglFt != null).length > pts.length / 2;
  $('approach3dHint').innerHTML = `Trajectoire réelle (couleur = écart au plan de descente de 3° : <span style="color:#39e88f">vert</span> ±50 ft, <span style="color:#ffb020">orange</span> ±150 ft, <span style="color:#ff5c5c">rouge</span> au-delà). ${fine ? 'Un point par seconde sous 2 500 ft.' : 'Vol enregistré avant la v1.5 : un point toutes les 5 s, trajectoire lissée.'} Glisser pour tourner, molette pour zoomer.`;
  ap3d.build = { mode: 'arr', pts, z, t, elevFt };
  ap3d.exag = $('ap3dExag').checked ? 3 : 1;
  buildApproachScene();
}
function buildApproachScene(){
  const B = ap3d.build; if(!B) return;
  const THREE = window.THREE;
  const host = $('approach3d');
  const keepView = ap3d.view;
  FBv15.disposeApproach3D();
  ap3d.view = keepView;
  host.innerHTML = '';
  const W = host.clientWidth || 860, H = host.clientHeight || 380;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setSize(W, H);
  renderer.setClearColor(0x0a0d11);
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, W / H, 5, 60000);
  scene.add(new THREE.AmbientLight(0xffffff, 0.75));
  const dl = new THREE.DirectionalLight(0xffffff, 0.6); dl.position.set(-2000, 4000, 1500); scene.add(dl);

  const { z, pts, elevFt } = B;
  const dep = B.mode === 'dep';
  const origin = { lat: z.thresholdLat, lon: z.thresholdLon };
  const toV = (lat, lon, hFt) => { const e = enu(origin, lat, lon); return new THREE.Vector3(e.x, Math.max(0, hFt) * FT * ap3d.exag, -e.n); };
  const opp = enu(origin, z.oppositeLat, z.oppositeLon);
  const rwyLen = Math.hypot(opp.x, opp.n) || (z.lengthFt * FT);
  const ux = opp.x / rwyLen, un = opp.n / rwyLen; // axe de piste (vers l'extrémité opposée)
  const rwyW = (z.widthFt || 148) * FT;

  // Sol + grille
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000), new THREE.MeshLambertMaterial({ color: 0x0f1419 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.5; scene.add(ground);
  const grid = new THREE.GridHelper(30000, 60, 0x1e2a33, 0x151d24); grid.position.y = -0.3; scene.add(grid);

  // Piste (orientée selon l'axe réel)
  const rwyGroup = new THREE.Group();
  const yaw = Math.atan2(ux, un); // cap de l'axe
  rwyGroup.rotation.y = -yaw;
  scene.add(rwyGroup);
  const rwy = new THREE.Mesh(new THREE.PlaneGeometry(rwyW, rwyLen), new THREE.MeshLambertMaterial({ color: 0x2a3138 }));
  rwy.rotation.x = -Math.PI / 2; rwy.position.set(0, 0.2, -rwyLen / 2); rwyGroup.add(rwy);
  const white = new THREE.MeshBasicMaterial({ color: 0xdfe6ec });
  const addMark = (wM, lM, xM, alongM) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(wM, lM), white); m.rotation.x = -Math.PI / 2; m.position.set(xM, 0.4, -alongM); rwyGroup.add(m); };
  for(let a = 120; a < rwyLen - 120; a += 60) addMark(0.9, 36, 0, a);                       // axe
  for(let i = -3; i <= 3; i++) if(i) addMark(1.8, 45, i * (rwyW / 9), 30);                   // seuil
  for(let i = -3; i <= 3; i++) if(i) addMark(1.8, 45, i * (rwyW / 9), rwyLen - 30);
  [-1, 1].forEach(sd => addMark(9, 45, sd * rwyW * 0.25, 305));                            // aiming point
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x54d6e8, transparent: true, opacity: 0.5 });
  const edgeGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-rwyW/2, 0.5, 0), new THREE.Vector3(-rwyW/2, 0.5, -rwyLen), new THREE.Vector3(rwyW/2, 0.5, -rwyLen), new THREE.Vector3(rwyW/2, 0.5, 0), new THREE.Vector3(-rwyW/2, 0.5, 0)]);
  rwyGroup.add(new THREE.Line(edgeGeo, edgeMat));

  // Plan de descente théorique de 3° depuis le point d'aboutissement (1 000 ft après le seuil)
  const aimM = 305, tan3 = Math.tan(3 * Math.PI / 180);
  const gsPts = [];
  for(let d = 0; d <= 6 * 1852; d += 200){
    const along = aimM - d;
    gsPts.push(new THREE.Vector3(ux * along, d * tan3 * ap3d.exag, -un * along));
  }
  if(!dep){
    const gsLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(gsPts), new THREE.LineDashedMaterial({ color: 0xa06cf5, dashSize: 60, gapSize: 40, transparent: true, opacity: 0.85 }));
    gsLine.computeLineDistances(); scene.add(gsLine);
  }

  // Trajectoire réelle
  // Hauteur sol : la radiosonde (aglFt, v1.5+) fait foi ; sinon altimètre − altitude du terrain.
  const hOf = p => (p.phase === 'touchdown' || p.onGround === true || p.phase === 'taxi_out') ? 0 : (p.aglFt != null ? p.aglFt : (p.altFt != null ? p.altFt - elevFt : 0));
  const v3 = pts.map(p => toV(p.lat, p.lon, hOf(p)));
  const curve = new THREE.CatmullRomCurve3(v3, false, 'centripetal');
  const span = Math.max(1500, v3[0].distanceTo(v3[v3.length - 1]));
  scene.fog = new THREE.Fog(0x0a0d11, span * 1.6, span * 4.5);
  const tubular = Math.min(600, Math.max(80, pts.length * 6));
  const tube = new THREE.TubeGeometry(curve, tubular, Math.max(6, span / 650), 8, false);
  // Couleur par anneau : écart au plan de 3° à cette distance du point d'aboutissement.
  const colors = [];
  const cGood = new THREE.Color(0x39e88f), cMid = new THREE.Color(0xffb020), cBad = new THREE.Color(0xff5c5c);
  const cGround = new THREE.Color(0xdfe6ec), cAir = new THREE.Color(0x54d6e8);
  for(let i = 0; i <= tubular; i++){
    const p = curve.getPointAt(i / tubular);
    if(dep){
      const c = p.y / ap3d.exag / FT < 3 ? cGround : cAir;
      for(let j = 0; j <= 8; j++) colors.push(c.r, c.g, c.b);
      continue;
    }
    const along = p.x * ux + (-p.z) * un;
    const dist = Math.max(0, aimM - along);
    const devFt = (p.y / ap3d.exag - dist * tan3) / FT;
    const c = Math.abs(devFt) <= 50 ? cGood : Math.abs(devFt) <= 150 ? cGood.clone().lerp(cMid, (Math.abs(devFt) - 50) / 100) : cMid.clone().lerp(cBad, Math.min(1, (Math.abs(devFt) - 150) / 200));
    for(let j = 0; j <= 8; j++) colors.push(c.r, c.g, c.b);
  }
  tube.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  scene.add(new THREE.Mesh(tube, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x111111 })));
  // Rideau vertical léger sous la trajectoire (lecture de la hauteur)
  const curtain = [];
  for(let i = 0; i <= 60; i++){ const p = curve.getPointAt(i / 60); curtain.push(p.x, p.y, p.z, p.x, 0, p.z); }
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(curtain, 3));
  scene.add(new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: 0x54d6e8, transparent: true, opacity: 0.16 })));
  // Point de toucher (approche) ou de lâcher des roues (décollage)
  const tdV = dep ? toV(B.t.liftoffLat != null ? B.t.liftoffLat : B.t.lat, B.t.liftoffLon != null ? B.t.liftoffLon : B.t.lon, 0) : toV(B.t.lat, B.t.lon, 0);
  const tdm = new THREE.Mesh(new THREE.CylinderGeometry(Math.max(9, span / 500), Math.max(9, span / 500), 1.5, 24), new THREE.MeshBasicMaterial({ color: dep ? 0x39e88f : 0xff5c5c }));
  tdm.position.copy(tdV).setY(0.8); scene.add(tdm);

  // Avion
  const plane = makePlaneMesh(THREE);
  plane.scale.setScalar(Math.max(1.5, span / 2000)); // grossi pour rester visible à l'échelle de l'approche
  scene.add(plane);

  // Caméra + contrôles
  let controls = null;
  let zoom = null;
  if(THREE.OrbitControls){
    controls = new THREE.OrbitControls(camera, renderer.domElement); controls.enableDamping = true; controls.dampingFactor = 0.08; controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controls.minDistance = 40; controls.maxDistance = Math.max(8000, span * 6);
    if(typeof attachSmoothZoom === 'function') zoom = attachSmoothZoom(controls, camera, renderer.domElement, { floor: 0, speed: 0.0016 });
  }
  Object.assign(ap3d, { renderer, scene, camera, controls, zoom, curve, plane, pts, aimM, tan3, ux, un, elevFt, span, rwyLen, rwyHdg: (Math.atan2(ux, un) * 180 / Math.PI + 360) % 360, mode: dep ? 'dep' : 'arr', dirty: 2 });
  const pfdOn = db.ap3dPfd !== false;
  if($('ap3dPfdOn')) $('ap3dPfdOn').checked = pfdOn;
  if($('ap3dPfd')) $('ap3dPfd').classList.toggle('hidden', !pfdOn);
  ap3d.u = 0; $('ap3dScrub').value = 0;
  $('ap3dScrub').oninput = e => { ap3d.playing = false; $('ap3dPlay').textContent = '▶ Rejouer'; ap3d.u = e.target.value / 1000; placePlane(); };
  $('ap3dView').value = ap3d.view;
  setCamera(ap3d.view);
  placePlane();
  ap3d.ro = new ResizeObserver(() => {
    const w = host.clientWidth, h = host.clientHeight;
    if(!w || !h || !ap3d.renderer) return;
    ap3d.renderer.setSize(w, h); ap3d.camera.aspect = w / h; ap3d.camera.updateProjectionMatrix(); ap3d.dirty = 2;
  });
  ap3d.ro.observe(host);
  let last = performance.now();
  const loop = now => {
    ap3d.raf = requestAnimationFrame(loop);
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if(ap3d.playing){
      ap3d.u = Math.min(1, ap3d.u + dt / 14); // ~14 s pour toute l'approche
      $('ap3dScrub').value = Math.round(ap3d.u * 1000);
      placePlane();
      if(ap3d.u >= 1){ ap3d.playing = false; $('ap3dPlay').textContent = '▶ Rejouer'; }
    }
    // Rendu seulement quand quelque chose bouge (lecture, souris, zoom, réglage).
    let changed = ap3d.playing || ap3d.dirty > 0;
    if(ap3d.dirty > 0) ap3d.dirty--;
    if(ap3d.view === 'pilot'){ if(changed) pilotCam(); }
    else {
      if(ap3d.zoom && ap3d.zoom.step()) changed = true;
      if(ap3d.controls && ap3d.controls.update()) changed = true;
    }
    if(changed) renderer.render(scene, camera);
  };
  ap3d.raf = requestAnimationFrame(loop);
}
function makePlaneMesh(THREE){
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: 0xe7edf2, emissive: 0x1a2028 });
  const acc = new THREE.MeshLambertMaterial({ color: 0x54d6e8, emissive: 0x0b2a30 });
  const fus = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, 38, 12), mat); fus.rotation.x = Math.PI / 2; g.add(fus);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(2.1, 12, 8), mat); nose.position.z = -19; g.add(nose);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(36, 0.6, 6), acc); wing.position.z = -1; g.add(wing);
  const stab = new THREE.Mesh(new THREE.BoxGeometry(13, 0.5, 3.5), acc); stab.position.z = 16.5; g.add(stab);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.5, 7, 4.5), acc); fin.position.set(0, 3.8, 16.5); g.add(fin);
  [-8, 8].forEach(x => { const e = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 5, 10), mat); e.rotation.x = Math.PI / 2; e.position.set(x, -1.2, -3); g.add(e); });
  return g;
}
function placePlane(){
  $('ap3dScrub').style.setProperty('--range-fill', ap3d.u * 100 + '%');
  if(!ap3d.curve) return;
  ap3d.dirty = 2;
  const u = Math.max(0.0001, Math.min(1, ap3d.u));
  const p = ap3d.curve.getPointAt(u);
  const tan = ap3d.curve.getTangentAt(Math.min(0.999, u)).normalize();
  ap3d.plane.position.copy(p).setY(p.y + 4);
  // v1.8 : orientation calculée (cap + assiette réelle + inclinaison enregistrée) plutôt qu'un
  // lookAt sur la tangente : une tangente presque verticale dressait l'avion. L'assiette est
  // recalculée sans l'exagération verticale et bornée à ±20°.
  const back = ap3d.curve.getPointAt(Math.max(0, u - 0.01)), fwd = ap3d.curve.getPointAt(Math.min(1, u + 0.01));
  const dx = fwd.x - back.x, dz = fwd.z - back.z, dy = (fwd.y - back.y) / (ap3d.exag || 1);
  const horiz = Math.hypot(dx, dz);
  if(horiz > 0.01){
    const ii = Math.min(ap3d.pts.length - 1, Math.round(ptIndexF(u)));
    const bank = Number.isFinite((ap3d.pts[ii] || {}).bankDeg) ? ap3d.pts[ii].bankDeg : 0;
    ap3d.plane.rotation.order = 'YXZ';
    ap3d.plane.rotation.y = Math.atan2(-dx, -dz);                                   // nez (-z local) vers l'avant
    ap3d.plane.rotation.x = Math.max(-0.35, Math.min(0.35, Math.atan2(dy, horiz)));  // assiette
    ap3d.plane.rotation.z = Math.max(-60, Math.min(60, bank)) * Math.PI / 180;       // inclinaison (simu : virage à droite = négatif)
  }
  // HUD
  const along = p.x * ap3d.ux + (-p.z) * ap3d.un;
  const distM = Math.max(0, -along); // avant le seuil
  const hFt = p.y / ap3d.exag / FT;
  const gsFt = Math.max(0, (ap3d.aimM - along)) * ap3d.tan3 / FT;
  const dev = Math.round(hFt - gsFt);
  const idx = Math.min(ap3d.pts.length - 1, Math.round(ptIndexF(u)));
  const sp = ap3d.pts[idx] || {};
  if(ap3d.mode === 'dep'){
    $('approach3dHud').innerHTML = `
    <div><span>Depuis le seuil</span><b>${(Math.max(0, along) / 1852).toFixed(2)} NM</b></div>
    <div><span>Hauteur</span><b>${Math.round(Math.max(0, hFt))} ft</b></div>
    <div><span>Vario</span><b>${sp.vsFpm != null && !sp.onGround ? sp.vsFpm + ' ft/min' : '—'}</b></div>
    <div><span>IAS</span><b>${sp.iasKt != null ? sp.iasKt + ' kt' : '—'}</b></div>`;
  } else $('approach3dHud').innerHTML = `
    <div><span>Distance seuil</span><b>${(distM / 1852).toFixed(2)} NM</b></div>
    <div><span>Hauteur</span><b>${Math.round(hFt)} ft</b></div>
    <div><span>Plan 3°</span><b style="color:${Math.abs(dev) <= 50 ? '#39e88f' : Math.abs(dev) <= 150 ? '#ffb020' : '#ff5c5c'}">${dev > 0 ? '+' : ''}${dev} ft</b></div>
    <div><span>Vario</span><b>${sp.vsFpm != null ? sp.vsFpm + ' ft/min' : '—'}</b></div>
    <div><span>IAS</span><b>${sp.iasKt != null ? sp.iasKt + ' kt' : '—'}</b></div>`;
  if(ap3d.view === 'chase' && ap3d.playing) followChase(p, tan);
  drawPfd(u, p, hFt, distM, along);
}

/* ---- v2.1 — PFD reconstitué pendant la rediffusion de l'approche ----
   Valeurs interpolées entre deux points enregistrés : assiette, inclinaison, IAS, hauteur,
   vario, cap ; écarts ILS calculés par rapport à l'axe de piste et au plan de 3°. */
// v2.2 : u est une abscisse curviligne (getPointAt) ; les points enregistrés sont aux paramètres
// uniformes de la courbe. On convertit pour lire les valeurs du point réellement affiché.
function ptIndexF(u){
  const n = ap3d.pts.length;
  const uu = Math.max(0, Math.min(1, u));
  const t = ap3d.curve && ap3d.curve.getUtoTmapping ? ap3d.curve.getUtoTmapping(uu) : uu;
  return Math.max(0, Math.min(1, t)) * (n - 1);
}
function lerpPt(u, key){
  const P = ap3d.pts, n = P.length;
  if(!n) return null;
  const f = ptIndexF(u), i = Math.floor(f), t = f - i;
  const j = Math.min(n - 1, i + 1);
  const a = P[i] && P[i][key], b = P[j] && P[j][key];
  if(!Number.isFinite(a)) return Number.isFinite(b) ? b : null;
  if(!Number.isFinite(b)) return a;
  if(key === 'hdg'){ const d = ((b - a + 540) % 360) - 180; return (a + d * t + 360) % 360; }
  return a + (b - a) * t;
}
function drawPfd(u, p, hFt, distM, along){
  const cv = $('ap3dPfd');
  if(!cv || cv.classList.contains('hidden')) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = cv.clientWidth || 300, H = cv.clientHeight || 230;
  if(cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)){ cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const x = cv.getContext('2d');
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.clearRect(0, 0, W, H);
  x.save(); x.scale(W / 300, H / 230); // dessin prévu pour 300 × 230
  const dep = ap3d.mode === 'dep';
  const td = ap3d.build && ap3d.build.t;
  const touchdown = !dep && u >= 0.999;
  const rawPitch = lerpPt(u, 'pitchDeg'), rawBank = lerpPt(u, 'bankDeg');
  // SimConnect : assiette négative = nez haut, inclinaison négative = virage à droite.
  const pitch = touchdown && td && td.tdPitchDeg != null ? td.tdPitchDeg : (rawPitch != null ? -rawPitch : 0);
  const roll = rawBank != null ? -rawBank : 0;
  const ias = lerpPt(u, 'iasKt'), vs = touchdown && td && td.vsFpm != null ? td.vsFpm : lerpPt(u, 'vsFpm'), hdg = lerpPt(u, 'hdg');
  const MONO = '"JetBrains Mono", Consolas, monospace';
  const SKY = '#1f6fb8', GND = '#7a4a22', WHITE = '#f2f5f7', MAG = '#ff5cf2', GREEN = '#39e88f', AMBER = '#ffb020', DIM = '#9aa7b3';

  // --- Horizon artificiel ---
  const cx = 150, cy = 95, R = 64, ppd = 4.0; // pixels par degré d'assiette
  x.save();
  x.beginPath(); x.rect(cx - R, cy - R, R * 2, R * 2); x.clip();
  x.translate(cx, cy); x.rotate(-roll * Math.PI / 180);
  const off = pitch * ppd;
  x.fillStyle = SKY; x.fillRect(-300, -600 + off, 600, 600);
  x.fillStyle = GND; x.fillRect(-300, off, 600, 600);
  x.strokeStyle = WHITE; x.lineWidth = 1.4;
  x.beginPath(); x.moveTo(-300, off); x.lineTo(300, off); x.stroke();
  x.fillStyle = WHITE; x.font = `600 9px ${MONO}`; x.textAlign = 'right'; x.textBaseline = 'middle'; x.lineWidth = 1;
  for(let d = -20; d <= 20; d += 2.5){
    if(!d) continue;
    const yy = off - d * ppd, w = d % 10 === 0 ? 30 : d % 5 === 0 ? 18 : 8;
    x.beginPath(); x.moveTo(-w, yy); x.lineTo(w, yy); x.stroke();
    if(d % 10 === 0) x.fillText(String(Math.abs(d)), -w - 3, yy);
  }
  x.restore();
  // Échelle d'inclinaison + index
  x.save(); x.translate(cx, cy);
  x.strokeStyle = WHITE; x.lineWidth = 1.2;
  x.beginPath(); x.arc(0, 0, R - 6, (-90 - 60) * Math.PI / 180, (-90 + 60) * Math.PI / 180); x.stroke();
  [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60].forEach(a => {
    const r1 = R - 6, r2 = R - (Math.abs(a) % 30 === 0 ? 14 : 10), t = (a - 90) * Math.PI / 180;
    x.beginPath(); x.moveTo(Math.cos(t) * r1, Math.sin(t) * r1); x.lineTo(Math.cos(t) * r2, Math.sin(t) * r2); x.stroke();
  });
  x.rotate(-roll * Math.PI / 180);
  x.fillStyle = Math.abs(roll) > 30 ? AMBER : WHITE;
  x.beginPath(); x.moveTo(0, -R + 7); x.lineTo(-5, -R + 15); x.lineTo(5, -R + 15); x.closePath(); x.fill();
  x.restore();
  // Maquette avion
  x.strokeStyle = '#ffd400'; x.lineWidth = 2.5;
  x.beginPath(); x.moveTo(cx - 44, cy); x.lineTo(cx - 17, cy); x.lineTo(cx - 17, cy + 7); x.stroke();
  x.beginPath(); x.moveTo(cx + 44, cy); x.lineTo(cx + 17, cy); x.lineTo(cx + 17, cy + 7); x.stroke();
  x.fillStyle = '#ffd400'; x.fillRect(cx - 2.5, cy - 2.5, 5, 5);

  // --- Écarts ILS : glide à droite de l'horizon, localizer dessous ---
  const dotGs = 0.35, dotLoc = 1.25, dotPx = 15;
  const distAim = Math.max(1, ap3d.aimM - along);
  const gsDev = Math.atan2(Math.max(0, hFt) * FT, distAim) * 180 / Math.PI - 3; // > 0 : au-dessus du plan
  const east = p.x, north = -p.z, cross = east * ap3d.un - north * ap3d.ux;        // > 0 : à droite de l'axe
  const locDev = Math.atan2(cross, Math.max(1, (ap3d.rwyLen || 3000) - along)) * 180 / Math.PI;
  const clamp = v => Math.max(-2.3, Math.min(2.3, v));
  const gx = cx + R + 9, ly = cy + R + 9;
  if(!dep){
  x.strokeStyle = WHITE; x.lineWidth = 1.1;
  for(let i = -2; i <= 2; i++){
    if(!i) continue;
    x.beginPath(); x.arc(gx, cy + i * dotPx, 2.5, 0, Math.PI * 2); x.stroke();
    x.beginPath(); x.arc(cx + i * dotPx, ly, 2.5, 0, Math.PI * 2); x.stroke();
  }
  x.beginPath(); x.moveTo(gx - 6, cy); x.lineTo(gx + 6, cy); x.stroke();
  x.beginPath(); x.moveTo(cx, ly - 6); x.lineTo(cx, ly + 6); x.stroke();
  const diamond = (dx, dy) => { x.fillStyle = MAG; x.beginPath(); x.moveTo(dx, dy - 6); x.lineTo(dx + 4.5, dy); x.lineTo(dx, dy + 6); x.lineTo(dx - 4.5, dy); x.closePath(); x.fill(); };
  if(!touchdown){
    diamond(gx, cy + clamp(gsDev / dotGs) * dotPx);     // trop haut : le glide est sous l'avion
    diamond(cx - clamp(locDev / dotLoc) * dotPx, ly);   // à droite de l'axe : le localizer est à gauche
  }
  }

  // --- Bandes de vitesse (gauche) et de hauteur (droite) ---
  const tape = (x0, w, value, step, pxPer, label, col) => {
    const left = x0 < cx;
    x.save();
    x.fillStyle = 'rgba(30,36,44,.92)'; x.fillRect(x0, cy - R, w, R * 2);
    x.beginPath(); x.rect(x0, cy - R, w, R * 2); x.clip();
    x.strokeStyle = WHITE; x.fillStyle = WHITE; x.lineWidth = 1; x.font = `600 10px ${MONO}`; x.textBaseline = 'middle';
    if(value != null){
      const base = Math.floor(value / step) * step;
      for(let v = base - step * 8; v <= base + step * 8; v += step){
        if(v < 0) continue;
        const yy = cy - (v - value) * pxPer;
        x.beginPath(); x.moveTo(left ? x0 + w - 6 : x0, yy); x.lineTo(left ? x0 + w : x0 + 6, yy); x.stroke();
        x.textAlign = left ? 'right' : 'left'; x.fillText(String(v), left ? x0 + w - 9 : x0 + 9, yy);
      }
    }
    x.restore();
    x.fillStyle = '#000'; x.strokeStyle = col || WHITE; x.lineWidth = 1.4;
    x.fillRect(x0 - 2, cy - 10, w + 4, 20); x.strokeRect(x0 - 2, cy - 10, w + 4, 20);
    x.fillStyle = col || WHITE; x.font = `700 12px ${MONO}`; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(value != null ? String(Math.round(value)) : '---', x0 + w / 2, cy + 1);
    x.font = `600 8px ${MONO}`; x.fillStyle = DIM; x.fillText(label, x0 + w / 2, cy - R - 7);
  };
  tape(16, 42, ias, 10, 2.2, 'IAS KT');
  const agl = touchdown ? 0 : Math.max(0, hFt);
  tape(234, 44, agl, 50, 0.45, FBI18N.tr('HAUT FT'), agl < 100 ? AMBER : null);

  // --- Vario (v2.2 : comme sur un vrai PFD) ---
  // Échelle graduée à gauche du bandeau ; l'aiguille part d'un pivot situé à DROITE, hors
  // de l'écran, et pointe vers la graduation : en descente elle descend vers le bas à gauche.
  const vx0 = 281, vx1 = 300, pivX = 330;
  const vsY = v => cy - Math.sign(v) * Math.min(R - 8, Math.sqrt(Math.min(6000, Math.abs(v)) / 6000) * (R - 8));
  x.fillStyle = 'rgba(30,36,44,.92)';
  x.beginPath(); x.moveTo(vx0, cy - R + 10); x.lineTo(vx1, cy - 22); x.lineTo(vx1, cy + 22); x.lineTo(vx0, cy + R - 10); x.closePath(); x.fill();
  x.strokeStyle = WHITE; x.lineWidth = 1; x.fillStyle = WHITE; x.font = `600 7px ${MONO}`; x.textAlign = 'left'; x.textBaseline = 'middle';
  [[500, 3], [1000, 6], [1500, 3], [2000, 6], [6000, 6]].forEach(([v, w]) => [1, -1].forEach(sg => {
    const yy = vsY(sg * v);
    x.beginPath(); x.moveTo(vx0, yy); x.lineTo(vx0 + w, yy); x.stroke();
    if(v === 1000 || v === 2000 || v === 6000) x.fillText(String(v / 1000), vx0 + 8, yy);
  }));
  x.beginPath(); x.moveTo(vx0, cy); x.lineTo(vx0 + 8, cy); x.strokeStyle = '#ffd400'; x.lineWidth = 1.6; x.stroke();
  if(vs != null){
    const c = vs < -1000 ? AMBER : GREEN;
    const tipY = Math.abs(vs) < 20 ? cy : vsY(vs);
    x.save(); x.beginPath(); x.rect(vx0, cy - R, vx1 - vx0, R * 2); x.clip();
    x.strokeStyle = c; x.lineWidth = 2.4;
    x.beginPath(); x.moveTo(pivX, cy); x.lineTo(vx0 + 2, tipY); x.stroke();
    x.restore();
    if(Math.abs(vs) >= 200){
      x.fillStyle = c; x.font = `700 9px ${MONO}`; x.textAlign = 'center';
      x.fillText(String(Math.round(Math.abs(vs) / 100)).padStart(2, '0'), (vx0 + vx1) / 2 + 1, vs < 0 ? cy + R - 2 : cy - R + 2);
    }
  }

  // --- Cap ---
  const hy = 210;
  x.fillStyle = 'rgba(30,36,44,.92)'; x.fillRect(70, hy - 12, 160, 24);
  x.save(); x.beginPath(); x.rect(70, hy - 12, 160, 24); x.clip();
  x.strokeStyle = WHITE; x.fillStyle = WHITE; x.lineWidth = 1; x.font = `600 9px ${MONO}`; x.textAlign = 'center'; x.textBaseline = 'middle';
  if(hdg != null){
    const ppdH = 3.2, base = Math.floor(hdg / 5) * 5;
    for(let d = base - 30; d <= base + 30; d += 5){
      const xx = cx + (d - hdg) * ppdH, dd = ((d % 360) + 360) % 360;
      x.beginPath(); x.moveTo(xx, hy - 12); x.lineTo(xx, hy - (dd % 10 === 0 ? 5 : 8)); x.stroke();
      if(dd % 10 === 0) x.fillText(String(dd / 10).padStart(2, '0'), xx, hy + 4);
    }
    const rd = ((ap3d.rwyHdg - hdg + 540) % 360) - 180; // axe de piste en magenta
    x.fillStyle = MAG; x.fillRect(cx + rd * ppdH - 1.5, hy - 12, 3, 8);
  }
  x.restore();
  x.strokeStyle = '#ffd400'; x.lineWidth = 2; x.beginPath(); x.moveTo(cx, hy - 13); x.lineTo(cx, hy - 5); x.stroke();
  x.fillStyle = '#000'; x.fillRect(cx - 17, hy - 27, 34, 14); x.strokeStyle = WHITE; x.lineWidth = 1; x.strokeRect(cx - 17, hy - 27, 34, 14);
  x.fillStyle = WHITE; x.font = `700 10px ${MONO}`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(hdg != null ? String(Math.round(hdg) % 360).padStart(3, '0') : '---', cx, hy - 20);

  // --- Bandeau : distance au seuil, assiette, inclinaison, annonces ---
  // v2.2 : piste + distance (DME) en bas à gauche, comme sur un vrai PFD.
  const rwyId = ap3d.build && ap3d.build.z && ap3d.build.z.thresholdIdent;
  const dme = dep ? Math.max(0, along) / 1852 : distM / 1852;
  x.textBaseline = 'middle'; x.textAlign = 'left';
  x.fillStyle = MAG; x.font = `700 9px ${MONO}`;
  x.fillText(rwyId ? 'RWY ' + rwyId : (dep ? 'DEP' : 'ILS'), 8, 202);
  x.fillStyle = WHITE; x.font = `700 11px ${MONO}`;
  x.fillText(dme < 10 ? dme.toFixed(1) : String(Math.round(dme)), 8, 216);
  const dmeW = x.measureText(dme < 10 ? dme.toFixed(1) : String(Math.round(dme))).width;
  x.fillStyle = DIM; x.font = `600 8px ${MONO}`; x.fillText('NM', 11 + dmeW, 217);
  x.font = `600 9px ${MONO}`; x.fillStyle = DIM;
  x.textAlign = 'right'; x.fillText(`P ${pitch > 0 ? '+' : ''}${pitch.toFixed(1)}°  R ${Math.abs(roll).toFixed(0)}°${Math.abs(roll) >= 1 ? (roll > 0 ? 'D' : 'G') : ''}`, 292, 11);
  x.textAlign = 'center';
  if(dep){
    const ts = lerpPt(u, 'ts');
    if(td && td.liftoffTs != null && ts != null && ts >= td.liftoffTs - 500 && ts <= td.liftoffTs + 2500){ x.fillStyle = GREEN; x.font = `700 11px ${MONO}`; x.fillText('LIFTOFF', cx, cy - R + 26); }
  } else if(touchdown){
    x.fillStyle = GREEN; x.font = `700 11px ${MONO}`; x.fillText('TOUCHDOWN', cx, cy - R + 26);
    if(td && td.crabDeg != null){ x.font = `600 9px ${MONO}`; x.fillText(`CRABE ${Math.abs(td.crabDeg).toFixed(1)}°`, cx, cy + 38); }
  } else if(hFt < 2600 && hFt > 5){
    const callout = [2500, 1000, 500, 400, 300, 200, 100, 50, 40, 30, 20, 10].find(c => Math.abs(hFt - c) <= Math.max(6, c * 0.03));
    if(callout){ x.fillStyle = AMBER; x.font = `700 12px ${MONO}`; x.fillText(String(callout), cx, cy + 40); }
  }
  x.restore();
}
FBv15.approachTogglePfd = on => {
  const cv = $('ap3dPfd'); if(!cv) return;
  cv.classList.toggle('hidden', !on);
  db.ap3dPfd = !!on; queueSaveDb();
  if(on && ap3d.curve) placePlane();
};

function followChase(p, tan){
  const s = ap3d.span || 8000;
  const back = new THREE.Vector3(tan.x, 0, tan.z).normalize().multiplyScalar(-s * 0.16);
  const side = new THREE.Vector3(-tan.z, 0, tan.x).normalize().multiplyScalar(s * 0.08);
  ap3d.camera.position.lerp(new THREE.Vector3(p.x + back.x + side.x, p.y + s * 0.035, p.z + back.z + side.z), 0.05);
  if(ap3d.controls){ ap3d.controls.target.lerp(p, 0.12); }
}
function pilotCam(){
  const u = Math.max(0.0001, Math.min(0.995, ap3d.u));
  const p = ap3d.curve.getPointAt(u), tan = ap3d.curve.getTangentAt(u).normalize();
  ap3d.camera.position.set(p.x, p.y + 6, p.z);
  const target = p.clone().add(tan.clone().multiplyScalar(900)); target.y = Math.max(0, p.y + tan.y * 900 - 25);
  ap3d.camera.lookAt(target);
}
function setCamera(view){
  ap3d.view = view;
  ap3d.dirty = 2;
  if(ap3d.zoom) ap3d.zoom.cancel();
  if(!ap3d.camera || !ap3d.curve) return;
  const start = ap3d.curve.getPointAt(0), end = ap3d.curve.getPointAt(1);
  const len = ap3d.span || start.distanceTo(end);
  const back = new THREE.Vector3(start.x - end.x, 0, start.z - end.z).normalize(); // vers l'arrière de l'approche
  const perp = new THREE.Vector3(-back.z, 0, back.x);                               // perpendiculaire (côté)
  const target = ap3d.mode === 'dep' ? start.clone().lerp(end, 0.35).setY(end.y * 0.2) : start.clone().lerp(end, 0.7).setY(start.y * 0.25);
  if(ap3d.plane) ap3d.plane.visible = view !== 'pilot';
  if(ap3d.controls) ap3d.controls.enabled = view !== 'pilot';
  if(view === 'side') ap3d.camera.position.copy(target.clone().add(perp.clone().multiplyScalar(len * 0.95))).setY(start.y * 0.45 + len * 0.04);
  else if(view === 'top') ap3d.camera.position.copy(target.clone().add(new THREE.Vector3(0.01, len * 1.15, 0.01)));
  else if(view === 'chase') ap3d.camera.position.copy(end.clone().add(back.clone().multiplyScalar(len * 0.95)).add(perp.clone().multiplyScalar(len * 0.6))).setY(start.y + len * 0.12);
  if(view !== 'pilot'){
    if(ap3d.controls){ ap3d.controls.target.copy(target); ap3d.controls.update(); }
    ap3d.camera.lookAt(target);
  }
  if($('ap3dView').value !== view) $('ap3dView').value = view;
}
FBv15.approachSetView = v => { setCamera(v); };
FBv15.approachSetExag = on => { ap3d.exag = on ? 3 : 1; buildApproachScene(); };
// v2.6 : place le rejeu de l'approche à un instant du vol (depuis le débrief) et le lance.
FBv15.approachSeek = async ts => {
  if(ap3d.mode === 'dep' || !ap3d.curve){ ap3d.mode = 'arr'; if(ap3d.flight){ FBv15.disposeApproach3D(); await load3D(ap3d.flight); } }
  if(!ap3d.curve || !ap3d.pts) return false;
  const i = ap3d.pts.findIndex(p => p.ts >= ts); let u = 0;
  while(u < 1 && ptIndexF(u) < i) u += 0.005;
  ap3d.u = Math.min(1, u); $('ap3dScrub').value = Math.round(ap3d.u * 1000); placePlane();
  if(!ap3d.playing) FBv15.approachPlayToggle();
  $('approach3dSection').scrollIntoView({ block: 'center' });
  return true;
};
FBv15.approachPlayToggle = () => {
  if(!ap3d.curve) return;
  if(ap3d.playing){ ap3d.playing = false; $('ap3dPlay').textContent = '▶ Rejouer'; return; }
  if(ap3d.u >= 0.999) ap3d.u = 0;
  ap3d.playing = true; $('ap3dPlay').textContent = '❚❚ Pause';
};
})();
