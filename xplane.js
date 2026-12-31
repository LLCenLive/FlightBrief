/* =========================================================
   FlightBrief 2.5 — Connexion à X-Plane 11 / 12 (sans plugin)
   ---------------------------------------------------------
   X-Plane expose ses « datarefs » en UDP : on s'abonne avec des paquets RREF envoyés sur
   son port d'écoute (49000 par défaut) et il renvoie les valeurs à la fréquence demandée.
   Rien à installer côté simulateur ; pour un X-Plane sur un autre PC du réseau, indiquer
   son adresse IP dans les réglages (Admin → Simulateur).

   Ce module traduit les datarefs dans le même format que SimConnect (unités, conventions
   de signe) pour que tracker.js traite les deux simulateurs exactement pareil :
     'main' (1 Hz)  → mêmes clés que VARS      (lat, lon, altFt, iasKt, gsKt, vsFpm…)
     'fast' (10 Hz) → mêmes clés que FAST_VARS (vs, g, windDir, windKt, agl, pitch, vbx, vbz…)
     'sys'  (1 Hz)  → mêmes clés que SYS_VARS  (battery, parkBrake, gearDown, eng1…)
   ========================================================= */
const dgram = require('dgram');
const { EventEmitter } = require('events');

const KT_PER_MS = 1.943844;
const FT_PER_M = 3.28084;
const LBS_PER_KG = 2.204623;
const HPA_PER_INHG = 33.8639;

// [clé interne, dataref, fréquence (Hz)]
const DATAREFS = [
  ['lat', 'sim/flightmodel/position/latitude', 10],
  ['lon', 'sim/flightmodel/position/longitude', 10],
  ['altInd', 'sim/cockpit2/gauges/indicators/altitude_ft_pilot', 10],
  ['ias', 'sim/cockpit2/gauges/indicators/airspeed_kts_pilot', 10],
  ['gsMs', 'sim/flightmodel/position/groundspeed', 10],
  ['vsFpm', 'sim/flightmodel/position/vh_ind_fpm', 10],
  ['psi', 'sim/flightmodel/position/true_psi', 10],
  ['magPsi', 'sim/flightmodel/position/mag_psi', 10],
  ['phi', 'sim/flightmodel/position/true_phi', 10],
  ['theta', 'sim/flightmodel/position/true_theta', 10],
  ['onGround', 'sim/flightmodel/failures/onground_any', 10],
  ['gNrml', 'sim/flightmodel/forces/g_nrml', 10],
  ['aglM', 'sim/flightmodel/position/y_agl', 10],
  ['vx', 'sim/flightmodel/position/local_vx', 10],
  ['vz', 'sim/flightmodel/position/local_vz', 10],
  ['windMag', 'sim/cockpit2/gauges/indicators/wind_heading_deg_mag', 10],
  ['windKt', 'sim/cockpit2/gauges/indicators/wind_speed_kts', 10],
  ['fuelKg', 'sim/flightmodel/weight/m_fuel_total', 1],
  ['com1', 'sim/cockpit2/radios/actuators/com1_frequency_hz_833', 1],
  ['version', 'sim/version/xplane_internal_version', 1],
  // Systèmes (copilote vocal, fin de vol « moteurs coupés »)
  ['battery', 'sim/cockpit2/electrical/battery_on[0]', 1],
  ['parkBrake', 'sim/cockpit2/controls/parking_brake_ratio', 1],
  ['gearDown', 'sim/cockpit2/controls/gear_handle_down', 1],
  ['flapsReq', 'sim/cockpit2/controls/flap_ratio', 1],
  ['beacon', 'sim/cockpit2/switches/beacon_on', 1],
  ['navLight', 'sim/cockpit2/switches/navigation_lights_on', 1],
  ['strobe', 'sim/cockpit2/switches/strobe_lights_on', 1],
  ['landingLight', 'sim/cockpit2/switches/landing_lights_on', 1],
  ['taxiLight', 'sim/cockpit2/switches/taxi_light_on', 1],
  ['eng1', 'sim/flightmodel/engine/ENGN_running[0]', 1],
  ['engines', 'sim/aircraft/engine/acf_num_engines', 1],
  ['engTypeXp', 'sim/aircraft/prop/acf_en_type[0]', 1],
  ['baroInHg', 'sim/cockpit2/gauges/actuators/barometer_setting_in_hg_pilot', 1],
  ['speedbrake', 'sim/cockpit2/controls/speedbrake_ratio', 1],
  ['apServos', 'sim/cockpit2/autopilot/servos_on', 1],
  ['seatbelts', 'sim/cockpit/switches/fasten_seat_belts', 1],
  ['xpdrMode', 'sim/cockpit2/radios/actuators/transponder_mode', 1],
  ['zuluSec', 'sim/time/zulu_time_sec', 1],
  ['simRate', 'sim/time/sim_speed', 1]
];
// Nom de l'avion : chaînes d'octets, lues caractère par caractère (RREF ne renvoie que des nombres).
const STRING_REFS = [
  ['icao', 'sim/aircraft/view/acf_ICAO', 8],
  ['descrip', 'sim/aircraft/view/acf_descrip', 48]
];

function buildList() {
  const list = DATAREFS.map(([key, ref, hz]) => ({ key, ref, hz }));
  STRING_REFS.forEach(([key, ref, n]) => { for (let i = 0; i < n; i++) list.push({ key: `${key}#${i}`, ref: `${ref}[${i}]`, hz: 1 }); });
  return list;
}

// Paquet d'abonnement RREF : "RREF\0" + fréquence (int32) + index (int32) + dataref (400 octets).
function rrefPacket(hz, index, ref) {
  const b = Buffer.alloc(413);
  b.write('RREF\0', 0, 'ascii');
  b.writeInt32LE(hz, 5);
  b.writeInt32LE(index, 9);
  b.write(ref, 13, Math.min(ref.length, 399), 'ascii');
  return b;
}

// Moteur X-Plane (acf_en_type) → ENGINE TYPE SimConnect (0 piston, 1 jet, 5 turbopropulseur, 4 fusée).
function engineTypeFromXp(t) {
  if (!Number.isFinite(t)) return null;
  if (t === 0 || t === 1 || t === 3) return 0;
  if (t === 2 || t === 8 || t === 9) return 5;
  if (t === 4 || t === 5) return 1;
  if (t === 6 || t === 7) return 4;
  return null;
}
// transponder_mode X-Plane (0 off, 1 stby, 2 on, 3 alt, 4 test) → TRANSPONDER STATE SimConnect (0 off, 1 stby, 2 test, 3 on, 4 alt).
const XPDR_MAP = { 0: 0, 1: 1, 2: 3, 3: 4, 4: 2 };

class XPlaneConnection extends EventEmitter {
  constructor(opts) {
    super();
    opts = opts || {};
    this.host = String(opts.host || '127.0.0.1').trim() || '127.0.0.1';
    this.port = +opts.port || 49000;
    this._list = buildList();
    this._vals = new Array(this._list.length).fill(null);
    this._sock = null;
    this._lastRx = 0;
    this._timers = [];
    this._closed = false;
    this.simName = 'X-Plane';
  }

  // Résout quand X-Plane répond (premières valeurs reçues), rejette après timeoutMs.
  open(timeoutMs) {
    return new Promise((resolve, reject) => {
      const sock = dgram.createSocket('udp4');
      this._sock = sock;
      let done = false;
      const fail = err => { if (done) return; done = true; this.close(true); reject(err); };
      const to = setTimeout(() => fail(new Error(`X-Plane non détecté sur ${this.host}:${this.port} (X-Plane 11 ou 12 doit être lancé, avec un vol chargé).`)), timeoutMs || 6000);
      sock.on('error', err => { clearTimeout(to); if (!done) fail(err); else this._drop(); });
      sock.on('message', msg => {
        if (!this._onPacket(msg)) return;
        this._lastRx = Date.now();
        if (!done && Number.isFinite(this._vals[0]) && Number.isFinite(this._vals[1])) {
          done = true; clearTimeout(to);
          const v = this._get('version');
          this.simName = v >= 120000 ? 'X-Plane 12' : v >= 110000 ? 'X-Plane 11' : 'X-Plane';
          this._startTimers();
          resolve({ sim: this.simName });
        }
      });
      sock.bind(0, () => this._subscribe(true));
    });
  }

  _send(buf) { try { this._sock && this._sock.send(buf, this.port, this.host); } catch (e) { /* socket fermée */ } }
  _subscribe(on) { this._list.forEach((d, i) => this._send(rrefPacket(on ? d.hz : 0, i, d.ref))); }

  // Réponse : "RREF" + 1 octet, puis des paires (index int32, valeur float32).
  _onPacket(msg) {
    if (!msg || msg.length < 5 || msg.toString('ascii', 0, 4) !== 'RREF') return false;
    for (let o = 5; o + 8 <= msg.length; o += 8) {
      const idx = msg.readInt32LE(o), val = msg.readFloatLE(o + 4);
      if (idx >= 0 && idx < this._vals.length) this._vals[idx] = val;
    }
    return true;
  }
  _get(key) { const i = this._list.findIndex(d => d.key === key); return i < 0 ? null : this._vals[i]; }
  _str(key) {
    let s = '';
    for (let i = 0; ; i++) {
      const j = this._list.findIndex(d => d.key === `${key}#${i}`);
      if (j < 0) break;
      const c = Math.round(this._vals[j] || 0);
      if (!c) break;
      if (c >= 32 && c < 127) s += String.fromCharCode(c);
    }
    return s.trim();
  }

  _startTimers() {
    // Valeurs relues ici (et pas à chaque paquet) : les paquets arrivent par groupes de fréquence.
    const idx = {};
    this._list.forEach((d, i) => { idx[d.key] = i; });
    const g = k => { const v = this._vals[idx[k]]; return Number.isFinite(v) ? v : null; };
    this._timers.push(setInterval(() => {
      if (Date.now() - this._lastRx > 3000) return;
      this.emit('fast', this.fastSample(g));
    }, 100));
    this._timers.push(setInterval(() => {
      // Plus rien depuis 10 s : X-Plane fermé (ou réseau coupé).
      if (Date.now() - this._lastRx > 10000) return this._drop();
      // Abonnements renouvelés de temps en temps : un X-Plane relancé (ou un nouvel avion) les oublie.
      if ((this._tick = (this._tick || 0) + 1) % 15 === 0) this._subscribe(true);
      this.emit('main', this.mainSample(g));
      this.emit('sys', this.sysSample(g));
    }, 1000));
  }

  // Sens de la vitesse sol dans le repère de l'avion (comme VELOCITY BODY X/Z de SimConnect, en ft/s).
  _bodyVel(g) {
    const vx = g('vx'), vz = g('vz'), psi = g('psi');
    if (vx == null || vz == null || psi == null) return { vbx: null, vbz: null };
    const north = -vz, east = vx, h = psi * Math.PI / 180;
    const fwd = north * Math.cos(h) + east * Math.sin(h);
    const right = -north * Math.sin(h) + east * Math.cos(h);
    return { vbx: right * FT_PER_M, vbz: fwd * FT_PER_M };
  }
  _windTrue(g) {
    const wm = g('windMag'), psi = g('psi'), mag = g('magPsi');
    if (wm == null) return null;
    const decl = psi != null && mag != null ? psi - mag : 0; // vrai = magnétique + déclinaison
    return ((wm + decl) % 360 + 360) % 360;
  }

  mainSample(g) {
    const title = this._str('descrip') || this._str('icao') || null;
    const com = g('com1');
    return {
      lat: g('lat'), lon: g('lon'),
      altFt: g('altInd'), iasKt: g('ias'),
      gsKt: g('gsMs') != null ? g('gsMs') * KT_PER_MS : null,
      vsFpm: g('vsFpm'), headingDeg: g('psi'),
      bankDeg: g('phi') != null ? -g('phi') : null, // convention SimConnect : négatif = virage à droite
      pitchDeg: g('theta') != null ? -g('theta') : null, // convention SimConnect : négatif = nez haut
      onGround: g('onGround') > 0.5 ? 1 : 0,
      fuelLbs: g('fuelKg') != null ? g('fuelKg') * LBS_PER_KG : null,
      comFreqMhz: com ? com / 1000 : null,
      title
    };
  }
  fastSample(g) {
    const { vbx, vbz } = this._bodyVel(g);
    return {
      ts: Date.now(),
      vs: g('vsFpm'), g: g('gNrml'), tdv: null, // pas d'équivalent de PLANE TOUCHDOWN NORMAL VELOCITY : vario 10 Hz utilisé
      windDir: this._windTrue(g), windKt: g('windKt'),
      agl: g('aglM') != null ? g('aglM') * FT_PER_M : null,
      onGround: g('onGround') > 0.5,
      pitch: g('theta') != null ? -g('theta') : null,
      vbx, vbz
    };
  }
  sysSample(g) {
    const b = v => (v == null ? null : (v > 0.5 ? 1 : 0));
    const sb = g('speedbrake'), fl = g('flapsReq'), xp = g('xpdrMode');
    return {
      ts: Date.now(),
      battery: b(g('battery')), parkBrake: b(g('parkBrake')), gearDown: b(g('gearDown')),
      // FLAPS HANDLE INDEX : seul « 0 = rentrés » compte pour le copilote ; on renvoie un cran approximatif.
      flapsIdx: fl == null ? null : (fl < 0.01 ? 0 : Math.max(1, Math.round(fl * 4))),
      beacon: b(g('beacon')), navLight: b(g('navLight')), strobe: b(g('strobe')),
      landingLight: b(g('landingLight')), taxiLight: b(g('taxiLight')),
      eng1: b(g('eng1')), engines: g('engines'), engType: engineTypeFromXp(g('engTypeXp')),
      baroMb: g('baroInHg') != null ? g('baroInHg') * HPA_PER_INHG : null,
      spoilersArmed: sb == null ? null : (sb < -0.01 ? 1 : 0), // X-Plane : -0.5 = armés
      apMaster: b(g('apServos')), seatbelts: b(g('seatbelts')),
      xpdrState: xp == null ? null : (XPDR_MAP[Math.round(xp)] ?? null),
      zuluSec: g('zuluSec'), simRate: g('simRate')
    };
  }

  _drop() {
    if (this._closed) return;
    this.close();
    this.emit('close');
  }
  close(silent) {
    if (this._closed) return;
    this._closed = true;
    this._timers.forEach(t => clearInterval(t));
    this._timers = [];
    if (this._sock) {
      try { this._subscribe(false); } catch (e) { /* ignoré */ }
      const s = this._sock; this._sock = null;
      setTimeout(() => { try { s.close(); } catch (e) { /* déjà fermée */ } }, 50);
    }
  }
}

module.exports = { XPlaneConnection, rrefPacket, engineTypeFromXp, DATAREFS };
