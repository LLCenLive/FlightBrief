// v2.5 — Connexion X-Plane 11/12 (RREF UDP) : node --test
const test = require('node:test');
const assert = require('node:assert');
const dgram = require('dgram');
const path = require('path');
const { XPlaneConnection, rrefPacket, engineTypeFromXp } = require('../xplane');
const { FlightTracker } = require('../tracker');

// Faux X-Plane : mémorise les abonnements RREF et renvoie les valeurs demandées.
function fakeXPlane(values) {
  return new Promise(resolve => {
    const sock = dgram.createSocket('udp4');
    const subs = new Map(); let client = null;
    sock.on('message', (msg, rinfo) => {
      if (msg.toString('ascii', 0, 4) !== 'RREF') return;
      client = rinfo;
      const hz = msg.readInt32LE(5), idx = msg.readInt32LE(9), ref = msg.toString('ascii', 13).replace(/\0.*$/s, '');
      if (hz) subs.set(idx, ref); else subs.delete(idx);
    });
    const timer = setInterval(() => {
      if (!client || !subs.size) return;
      const pairs = [...subs].filter(([, ref]) => ref in values);
      const b = Buffer.alloc(5 + pairs.length * 8);
      b.write('RREF,', 0, 'ascii');
      pairs.forEach(([idx, ref], i) => { b.writeInt32LE(idx, 5 + i * 8); b.writeFloatLE(values[ref], 9 + i * 8); });
      sock.send(b, client.port, client.address);
    }, 50);
    sock.bind(0, '127.0.0.1', () => resolve({ port: sock.address().port, subs, close: () => { clearInterval(timer); sock.close(); } }));
  });
}

const VALUES = {
  'sim/flightmodel/position/latitude': 41.2579,
  'sim/flightmodel/position/longitude': 69.2812,
  'sim/cockpit2/gauges/indicators/altitude_ft_pilot': 1500,
  'sim/cockpit2/gauges/indicators/airspeed_kts_pilot': 0,
  'sim/flightmodel/position/groundspeed': 10, // m/s
  'sim/flightmodel/position/vh_ind_fpm': 0,
  'sim/flightmodel/position/true_psi': 90,
  'sim/flightmodel/position/mag_psi': 85,
  'sim/flightmodel/position/true_theta': 3,
  'sim/flightmodel/position/true_phi': 10,
  'sim/flightmodel/failures/onground_any': 1,
  'sim/flightmodel/position/local_vx': 10, // vers l'est = droit devant (cap 090)
  'sim/flightmodel/position/local_vz': 0,
  'sim/cockpit2/gauges/indicators/wind_heading_deg_mag': 355,
  'sim/flightmodel/weight/m_fuel_total': 1000,
  'sim/version/xplane_internal_version': 120100,
  'sim/flightmodel/engine/ENGN_running[0]': 1,
  'sim/aircraft/prop/acf_en_type[0]': 5,
  'sim/cockpit2/radios/actuators/transponder_mode': 3,
  'sim/aircraft/view/acf_ICAO[0]': 'A'.charCodeAt(0), 'sim/aircraft/view/acf_ICAO[1]': 51, 'sim/aircraft/view/acf_ICAO[2]': 50, 'sim/aircraft/view/acf_ICAO[3]': 48
};

test('paquet RREF : en-tête, fréquence, index et dataref', () => {
  const b = rrefPacket(10, 7, 'sim/flightmodel/position/latitude');
  assert.strictEqual(b.length, 413);
  assert.strictEqual(b.toString('ascii', 0, 4), 'RREF');
  assert.strictEqual(b.readInt32LE(5), 10);
  assert.strictEqual(b.readInt32LE(9), 7);
  assert.strictEqual(b.toString('ascii', 13, 13 + 33), 'sim/flightmodel/position/latitude');
  assert.strictEqual(engineTypeFromXp(5), 1);
  assert.strictEqual(engineTypeFromXp(8), 5);
});

test('X-Plane : valeurs converties aux unités et conventions SimConnect', async () => {
  const xp = await fakeXPlane(VALUES);
  const conn = new XPlaneConnection({ host: '127.0.0.1', port: xp.port });
  const res = await conn.open(3000);
  assert.strictEqual(res.sim, 'X-Plane 12');
  const main = await new Promise(r => conn.once('main', r));
  const fast = await new Promise(r => conn.once('fast', r));
  const sys = await new Promise(r => conn.once('sys', r));
  conn.close();
  xp.close();
  assert.ok(Math.abs(main.lat - 41.2579) < 1e-4);
  assert.ok(Math.abs(main.gsKt - 19.44) < 0.1);
  assert.strictEqual(main.onGround, 1);
  assert.strictEqual(main.pitchDeg, -3);           // nez haut = négatif, comme SimConnect
  assert.strictEqual(main.bankDeg, -10);           // inclinaison à droite = négative
  assert.ok(Math.abs(main.fuelLbs - 2204.6) < 1);
  assert.strictEqual(main.title, 'A320');
  assert.ok(Math.abs(fast.windDir - 0) < 0.01 || Math.abs(fast.windDir - 360) < 0.01); // 355° mag + 5° de déclinaison
  assert.ok(Math.abs(fast.vbz - 32.8) < 0.2 && Math.abs(fast.vbx) < 0.01); // droit devant, pas de crabe
  assert.strictEqual(sys.eng1, 1);
  assert.strictEqual(sys.engType, 1);
  assert.strictEqual(sys.xpdrState, 4);
});

test('tracker : connexion X-Plane puis télémétrie', async () => {
  const xp = await fakeXPlane(VALUES);
  const t = new FlightTracker(path.join(__dirname, '..', 'renderer'), null);
  const res = await t.connect({ sim: 'xplane', xplaneHost: '127.0.0.1', xplanePort: xp.port });
  assert.ok(res.ok);
  assert.strictEqual(t.simSource(), 'xplane');
  const tel = await new Promise(r => t.once('telemetry', r));
  assert.ok(Math.abs(tel.lat - 41.2579) < 1e-4);
  t.disconnect();
  assert.strictEqual(t.isConnected(), false);
  xp.close();
});
