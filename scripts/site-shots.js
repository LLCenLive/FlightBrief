/* Captures de la page de téléchargement (docs/img/app-*.jpg) — npm run site-shots
   Vidéo de 45 s (docs/img/demo-*.mp4, ffmpeg nécessaire)      — npm run site-video
   Lance la vraie appli avec un profil temporaire et un carnet de démonstration, fait voler
   LFPG → LFBO au vrai moteur de suivi (télémétrie simulée), puis photographie l'interface en
   français, anglais et espagnol. Ne lit et ne modifie jamais les données du pilote. */
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path');
const root = path.join(__dirname, '..'), OUT = path.join(root, 'docs', 'img');
for (const d of fs.readdirSync(os.tmpdir())) if (d.startsWith('fb-shots-')) { try { fs.rmSync(path.join(os.tmpdir(), d), { recursive: true, force: true }); } catch (e) { /* encore ouvert */ } } // Windows garde le dernier profil verrouillé jusqu'à la fermeture
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-shots-'));
app.setPath('userData', profile);
app.commandLine.appendSwitch('force-device-scale-factor', '1.5');

/* ---------------- Profil et carnet de démonstration ---------------- */
const now = Date.now(), YEAR = new Date().getFullYear(), FL = 35000;
const TRIPS = [['LFPG', 'LFMN', 'A20N', 82, 375], ['LFMN', 'LIRF', 'A20N', 65, 253], ['LIRF', 'LGAV', 'A20N', 108, 577], ['LGAV', 'LFPG', 'A20N', 195, 1145], ['LFPG', 'EIDW', 'A20N', 88, 425], ['EIDW', 'EGPH', 'B738', 58, 182],
  ['EGPH', 'ENGM', 'B738', 92, 505], ['ENGM', 'ESSA', 'B738', 55, 209], ['ESSA', 'EFHK', 'B738', 50, 215], ['LFPN', 'LFRD', 'C172', 128, 176], ['LFRD', 'LFRQ', 'C172', 74, 92], ['LFPG', 'LPPT', 'A20N', 140, 795], ['LPPT', 'LEMD', 'A20N', 66, 277], ['LEMD', 'LFBO', 'A20N', 68, 293]];
const logbook = Array.from({ length: 34 }, (_, i) => {
  const [dep, arr, aircraft, durationMin, distanceNm] = TRIPS[i % TRIPS.length], d = new Date(YEAR, 11, 28 - i * 19);
  return { id: 'demo' + i, date: d.toISOString().slice(0, 10), dep, arr, aircraft, callsign: aircraft === 'C172' ? 'FGDEM' : 'DEMO' + (100 + i), rules: aircraft === 'C172' ? 'VFR' : 'IFR', durationMin, distanceNm, createdAt: d.getTime() };
});
fs.writeFileSync(path.join(profile, 'flightbrief-data.json'), JSON.stringify({ logbook, careers: [], hangar: [], lastSeenVersion: '99.0.0', newYear: { seen: YEAR + 1 },
  userProfile: { firstName: 'Alex', homeBase: 'LFPG', onboarded: true, tourDone: true, twitchFeatures: false }, eventsCfg: { map: false }, shotsCfg: { autoEnabled: false, hotkey: '' }, atcMap: { vatsim: false, ivao: false, friendsOn: false } }));

/* ---------------- Vol simulé : 1 point par seconde, posé en 14R ---------------- */
// Les captures auto photographient l'écran du PC : jamais ici, l'image finirait sur la page publique.
require('../shots').Shots.prototype.capture = async () => null;
const T = require('../tracker'), Base = T.FlightTracker; let tracker = null;
T.FlightTracker = class extends Base { constructor(...a) { super(...a); tracker = this; } };
const rad = Math.PI / 180, THR = { lat: 43.6441, lon: 1.34593 }, RWY = 143, ELEV = 499;
const nm = (a, b) => Math.hypot((b.lat - a.lat) * 60, (b.lon - a.lon) * 60 * Math.cos(a.lat * rad));
const brg = (a, b) => (Math.atan2((b.lon - a.lon) * Math.cos(a.lat * rad), b.lat - a.lat) / rad + 360) % 360;
const move = (p, h, d) => ({ lat: p.lat + d / 60 * Math.cos(h * rad), lon: p.lon + d / 60 * Math.sin(h * rad) / Math.cos(p.lat * rad) });
const onAxis = d => move(THR, RWY + 180, d); // point de l'axe à d NM du seuil
const FIX = [{ id: 'PTV', lat: 48.155, lon: 2.265 }, { id: 'AMB', lat: 47.43, lon: 1.064 }, { id: 'LMG', lat: 45.816, lon: 1.026 }];
function* flight() {
  let p = { lat: 48.9987, lon: 2.6085 }, h = 265, alt = 392, gs = 0, fuel = 11600;
  const out = (o = {}) => ({ lat: p.lat, lon: p.lon, altFt: alt, iasKt: gs * (1 - alt / 90000), gsKt: gs, vsFpm: 0, headingDeg: h, bankDeg: 0, pitchDeg: 0, onGround: 0, fuelLbs: fuel, comFreqMhz: 128.305, title: 'Airbus A320neo Demo', agl: alt - (o.end ? ELEV : 392), ...o });
  for (let i = 0; i < 45; i++) { gs = 8; p = move(p, h, gs / 3600); yield out({ onGround: 1 }); }
  while (gs < 148) { gs += 4.2; p = move(p, h, gs / 3600); yield out({ onGround: 1 }); }
  const pts = [{ lat: 48.985, lon: 2.36 }, ...FIX, onAxis(14)]; let k = 0;
  for (;;) {
    const d0 = nm(p, THR), final = k >= pts.length, along = final ? d0 * Math.cos((brg(p, THR) - RWY) * rad) : 0;
    if (final && along < 0.15) break;
    const aim = final ? move(onAxis(Math.max(0, along - 1)), RWY + 90, 0.02 * Math.sin(along * 1.3)) : pts[k];
    let turn = ((brg(p, aim) - h + 540) % 360) - 180; const rate = Math.max(-2.2, Math.min(2.2, turn)); h = (h + rate + 360) % 360;
    let dtg = d0; if (!final) { dtg = nm(p, pts[k]) + 14; for (let i = k; i < pts.length - 1; i++) dtg += nm(pts[i], pts[i + 1]); }
    const path3 = ELEV + 50 + dtg * 318 + (final ? 110 * Math.sin(along * 1.1) * Math.min(1, along / 4) : 0), was = alt;
    alt = path3 < alt || (alt < FL && path3 < alt + 40) ? Math.max(alt - 45, path3) : Math.min(FL, alt + (alt < 10000 ? 42 : 30));
    const want = dtg < 7 ? 138 : dtg < 14 ? 180 : alt < 10000 ? 265 : 265 + (alt - 10000) / 25000 * 190; gs += Math.max(-1.1, Math.min(1.4, want - gs));
    p = move(p, h, gs / 3600); fuel -= alt > was ? 2.4 : alt < was ? 0.5 : 1.35;
    if (!final && nm(p, pts[k]) < (k ? 2.5 : 1)) k++;
    yield out({ vsFpm: (alt - was) * 60, bankDeg: -rate * 10, pitchDeg: alt > was ? -5 : -1, end: dtg < 60 });
  }
  for (const [a, vs] of [[46, -640], [34, -700], [20, -520], [10, -330], [4, -138], [0, -138]]) { alt = ELEV + a; p = move(p, RWY, gs / 3600); yield out({ vsFpm: vs, onGround: a ? 0 : 1, end: 1, touch: !a, pitchDeg: -4 }); }
  while (gs > 12) { gs -= 3.4; p = move(p, RWY, gs / 3600); yield out({ onGround: 1, end: 1 }); }
  for (let i = 0; i < 20; i++) yield out({ onGround: 1, end: 1 });
}
const realNow = Date.now; let clock = 0, settle = 0;
function feed(s) {
  Date.now = () => clock;
  try {
    tracker._sys = { ts: clock, eng1: 1, engines: 1, parkBrake: 0 };
    tracker._onFastSample({ ts: clock, vs: s.vsFpm, g: s.touch ? 1.18 : 1, tdv: null, windDir: 190, windKt: 9, agl: Math.max(0, s.agl), onGround: !!s.onGround, pitch: s.pitchDeg, vbx: 0, vbz: s.gsKt });
    tracker._processTelemetry(s); clock += 1000;
    // Le tracker attend 2 s réelles avant de noter le toucher : trop long en temps accéléré, ses mesures seraient déjà effacées.
    if (s.touch) settle = 3; else if (settle && !--settle) tracker._finalizeTouchdown(tracker._flightToken);
  } finally { Date.now = realNow; }
}

/* ---------------- Prises de vue ---------------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
let main = null;
const win = () => main || (main = BrowserWindow.getAllWindows()[0]);
const js = code => win().webContents.executeJavaScript(`(async()=>{${code}})()`, true);
async function ready() { for (let i = 0; i < 200; i++) { try { if (await js('return !!window.__fbAppReady')) return; } catch (e) { /* page en chargement */ } await sleep(100); } throw new Error("L'appli n'a pas démarré"); }
async function lang(l) { await js(`await window.api.setLang('${l}')`); win().webContents.reload(); await sleep(800); await ready(); await sleep(1500); }
// Fenêtre entière, défilée jusqu'à l'élément demandé.
async function shot(name, l, sel, crop) {
  if (win().isMaximized()) win().unmaximize();
  win().setContentSize(1240, 780);
  await js(`document.querySelectorAll('.notice-host,.fx-host,.shot-toast').forEach(x=>x.remove());${sel ? `document.querySelector('${sel}').scrollIntoView({block:'center'})` : 'window.scrollTo(0,0)'};await new Promise(r=>setTimeout(r,2500))`);
  const file = path.join(OUT, `app-${name}-${l}.jpg`), img = await win().webContents.capturePage(crop);
  fs.writeFileSync(file, img.toJPEG(80)); console.log(path.basename(file), img.getSize(), Math.round(fs.statSync(file).size / 1024) + ' Ko');
}
const plan = () => ({ origin: { icao_code: 'LFPG', name: 'Paris Charles de Gaulle' }, destination: { icao_code: 'LFBO', name: 'Toulouse Blagnac', elevation: String(ELEV) }, aircraft: { name: 'A320neo', icaocode: 'A20N' },
  general: { route: 'PTV DCT AMB DCT LMG', initial_altitude: String(FL) }, times: { est_time_enroute: '3900' }, atc: { callsign: 'DEMO14' }, text: { plan_html: '<pre>Demo</pre>' }, params: {},
  navlog: { fix: [{ ident: 'LFPG', pos_lat: '49.0097', pos_long: '2.5478' }, ...[FIX[0], { id: 'TOC', lat: 47.62, lon: 1.38 }, FIX[1], FIX[2], { id: 'TOD', lat: 45.42, lon: 1.054 }, { id: 'IF14R', ...onAxis(14) }].map(f => ({ ident: f.id, pos_lat: String(f.lat), pos_long: String(f.lon) })), { ident: 'LFBO', pos_lat: '43.629', pos_long: '1.3638' }] } });
const LANGS = (process.env.LANGS || 'fr,en,es').split(','), load = () => js(`const d=${JSON.stringify(plan())};setFlightRules('IFR');applySimbriefData(d);storeOfpFromSimbrief(d);await saveDbNow()`);

/* ---------------- Vidéo : cinq scènes de durée fixe, les sous-titres (demo-*.vtt) en dépendent ---------------- */
const FRAMES = path.join(profile, 'frames');
let frame = 0;
async function record(list, seconds, w, action) {
  const start = realNow(), stop = start + seconds * 1000, done = Promise.resolve(action && action());
  let prev = null;
  while (realNow() < stop) {
    const t = realNow(), img = await w.webContents.capturePage(), file = path.join(FRAMES, `${frame++}.jpg`);
    await fs.promises.writeFile(file, img.toJPEG(92));
    if (prev) prev.d = (t - prev.t) / 1000;
    list.push(prev = { file, t, d: 0.04 }); await sleep(Math.max(0, 33 - (realNow() - t)));
  }
  prev.d = (stop - prev.t) / 1000; await done;
}
const clean = () => js(`document.querySelectorAll('.notice-host,.fx-host').forEach(x=>x.remove())`);
async function tablet() {
  const st = await js(`return window.mobile.setEnabled(true)`), token = fs.readFileSync(path.join(profile, 'mobile-token.txt'), 'utf-8').trim();
  const w = new BrowserWindow({ width: 1100, height: 720, useContentSize: true, frame: false, webPreferences: { partition: 'demo-tablet-' + realNow(), backgroundThrottling: false } });
  w.webContents.session.setCertificateVerifyProc((r, cb) => cb(r.hostname === '127.0.0.1' ? 0 : -3)); // certificat local de l'appli, sur cette fenêtre seulement
  await w.loadURL('https://127.0.0.1:4816/?t=' + encodeURIComponent(token)); await sleep(2500);
  await w.webContents.insertCSS('::-webkit-scrollbar{display:none}'); // comme sur une vraie tablette
  await w.webContents.executeJavaScript(`toggleAtcNet('vatsim');document.querySelector('[data-tab=live]').click()`); await sleep(2500);
  return w;
}
async function video(l) {
  fs.mkdirSync(FRAMES, { recursive: true });
  if (win().isMaximized()) win().unmaximize();
  win().setContentSize(1240, 780);
  const desk = [], tab = [], late = [], all = [...flight()], cut = all.findIndex(s => s.lat < 46.9);
  await js(`db.logbook=db.logbook.filter(f=>f.id!=='demoflight');db.ofp=null;db.simbriefUsername='';await saveDbNow()`); await lang(l); await clean();
  // 1. Import SimBrief : la vraie fonction, avec une réponse de démonstration à la place du site.
  await js(`window.scrollTo(0,0);const real=window.fetch;window.fetch=async(u,o)=>String(u).includes('simbrief.com')?(await new Promise(r=>setTimeout(r,900)),new Response(${JSON.stringify(JSON.stringify(plan()))},{status:200})):real(u,o)`);
  await sleep(1500);
  await record(desk, 8, win(), async () => {
    await sleep(900); await js(`const i=el('sbUsername');i.spellcheck=false;i.focus();for(const c of 'demo'){i.value+=c;i.dispatchEvent(new Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,170))}`);
    await sleep(500); await js(`setFlightRules('IFR');importFromSimbrief()`); await sleep(1800); await clean(); await js(`FBv15.mapFitRoute()`);
  });
  // 2. Suivi sur le PC puis sur la tablette (temps accéléré).
  clock = realNow() - cut * 1000; tracker._connected = true; tracker._simName = 'MSFS 2024'; tracker.emit('status', { connected: true, sim: 'MSFS 2024' });
  all.slice(0, cut).forEach(feed); let i = cut, on = true;
  const fly = (async () => { while (on) { for (let n = 0; n < 3; n++) feed(all[i++]); await sleep(120); } })();
  await sleep(2500); await js(`FBv15.mapFitRoute()`); await clean(); await sleep(1500);
  await record(desk, 6, win());
  const w = await tablet(); await record(tab, 6, w); w.destroy(); await js(`window.mobile.setEnabled(false)`); on = false; await fly;
  // 3. Arrivée, du dernier mille au parking.
  const near = all.findIndex(s => s.end && s.agl < 420); all.slice(i, near).forEach(feed); i = near;
  let end = null; const got = d => { end = d; }; tracker.on('flight-end', got);
  await js(`FBv15.centerPlane?0:0;trackMap.setView([43.64,1.35],12);window.scrollTo(0,0)`); await sleep(2500); await clean();
  await record(late, 10, win(), async () => { while (i < all.length) { feed(all[i++]); await sleep(130); } Date.now = () => clock; try { if (!end) tracker.stopTracking(); } finally { Date.now = realNow; } });
  tracker.off('flight-end', got); await saveDemo(end); tracker._connected = false; tracker.emit('status', { connected: false });
  // 4. Rejeu 3D. 5. Carnet et statistiques.
  await lang(l); await clean(); await js(`openRouteModal('demoflight')`); await sleep(2500);
  await js(`document.querySelector('#approach3dSection').scrollIntoView({block:'center'});FBv15.approachSetView('side')`); await sleep(1500);
  await record(late, 10, win(), () => js(`const s=el('ap3dScrub');s.value=550;s.dispatchEvent(new Event('input',{bubbles:true}));FBv15.approachPlayToggle()`));
  await js(`closeRouteModal();document.querySelector('.tabs [data-view="logbook"]').click();window.scrollTo(0,0)`); await sleep(1500); await clean();
  await record(late, 5, win(), async () => { await sleep(2300); await js(`document.querySelector('.tabs [data-view="profil"]').click();window.scrollTo(0,0)`); });
  // Montage : la tablette est posée sur un fond, les scènes s'enchaînent sans son.
  const part = (list, name) => { const f = path.join(profile, name + '.txt'); fs.writeFileSync(f, list.map(x => `file '${x.file.replace(/\\/g, '/')}'\nduration ${x.d.toFixed(3)}`).join('\n') + `\nfile '${list[list.length - 1].file.replace(/\\/g, '/')}'\n`); return ['-f', 'concat', '-safe', '0', '-i', f]; };
  const full = 'fps=25,scale=1240:780:flags=lanczos,setsar=1', out = path.join(OUT, `demo-${l}.mp4`);
  require('child_process').execFileSync('ffmpeg', ['-v', 'error', '-y', ...part(desk, 'desk'), ...part(tab, 'tab'), ...part(late, 'late'), '-filter_complex',
    `[0]${full},trim=0:14[a];[1]fps=25,scale=1070:700:flags=lanczos,pad=1098:728:14:14:0x05070f,pad=1240:780:(ow-iw)/2:(oh-ih)/2:0x2b2a5e,setsar=1,trim=0:6[b];[2]${full},trim=0:25[c];[a][b][c]concat=n=3:v=1[v]`,
    '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '27', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-t', '45', out], { stdio: 'inherit' });
  console.log(path.basename(out), desk.length + tab.length + late.length, 'images,', Math.round(fs.statSync(out).size / 1024) + ' Ko');
}
async function saveDemo(end) {
  console.log('atterrissage', end && end.landingRateFpm, 'ft/min,', end && end.distanceNm, 'NM,', end && end.durationMin, 'min');
  const entry = { id: 'demoflight', date: new Date(now).toISOString().slice(0, 10), dep: 'LFPG', arr: 'LFBO', aircraft: 'A20N', callsign: 'DEMO14', rules: 'IFR', durationMin: Math.round(end.durationMin), distanceNm: Math.round(end.distanceNm), landingRate: end.landingRateFpm, createdAt: now, trackData: end };
  await js(`db.logbook=[${JSON.stringify(entry)},...db.logbook.filter(f=>f.id!=='demoflight')];db.statsPeriod='this';await saveDbNow()`); await sleep(1500);
}

async function run() {
  fs.mkdirSync(OUT, { recursive: true });
  while (!win()) await sleep(100);
  win().setContentSize(1240, 780); await ready();
  if (process.argv.includes('--video')) { for (const l of LANGS) await video(l); return; }
  for (const l of LANGS) { await lang(l); await load(); await js(`FBv15.mapFitRoute&&FBv15.mapFitRoute()`); await sleep(2500); await shot('briefing', l); }
  const f = flight(), all = [...f], cut = all.findIndex(s => s.lat < 46.5);
  clock = realNow() - cut * 1000; tracker._connected = true; tracker._simName = 'MSFS 2024'; tracker.emit('status', { connected: true, sim: 'MSFS 2024' });
  all.slice(0, cut).forEach(feed);
  let i = cut;
  for (const l of LANGS) { await lang(l); await load(); for (let n = 0; n < 12; n++) { feed(all[i++]); await sleep(150); } await js(`FBv15.mapFitRoute&&FBv15.mapFitRoute()`); await sleep(1500); feed(all[i++]); await shot('vol', l); }
  let end = null; tracker.on('flight-end', d => { end = d; });
  all.slice(i).forEach(feed); Date.now = () => clock; try { if (!end) tracker.stopTracking(); } finally { Date.now = realNow; }
  await saveDemo(end);
  tracker._connected = false; tracker.emit('status', { connected: false });
  for (const l of LANGS) {
    await lang(l); await js(`document.querySelector('.tabs [data-view="profil"]').click()`); await shot('profil', l, '#pfPeriod', { x: 396, y: 178, width: 816, height: 526 });
    await js(`openRouteModal('demoflight')`); await sleep(2500); await js(`const s=document.getElementById('ap3dScrub');s.value=${process.env.U || 880};s.dispatchEvent(new Event('input',{bubbles:true}));const v=document.getElementById('ap3dView');v.value='${process.env.VIEW || 'side'}';FBv15.approachSetView(v.value)`); await shot('rejeu', l, '#approach3dSection');
  }
}
app.whenReady().then(run).catch(e => { console.error(e); process.exitCode = 1; }).finally(() => { app.exit(process.exitCode || 0); });
process.on('exit', () => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* laissé dans le dossier temporaire */ } });
