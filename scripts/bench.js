/* Banc de mesure du suivi de vol : node scripts/bench.js [heures] [dossier du code à mesurer]
   Rejoue un long-courrier à 1 Hz et donne le coût dans le processus principal et le volume envoyé à l'interface. */
const path = require('path'), v8 = require('v8');
const hours = +process.argv[2] || 12, root = path.resolve(process.argv[3] || path.join(__dirname, '..'));
const { FlightTracker, progressDelta } = require(path.join(root, 'tracker.js'));
const t = new FlightTracker(path.join(root, 'renderer'));
const realNow = Date.now, total = hours * 3600, ms = [], bytes = [];
let now = Date.parse('2026-10-14T12:00:00Z');
const sent = {};
t.on('flight-progress', d => bytes.push(v8.serialize(progressDelta ? progressDelta(sent, d) : d).length));
let spent = 0; // la sérialisation ci-dessus sert à la mesure du volume : elle est déduite
const emit = t.emit.bind(t);
t.emit = (...a) => { const s = process.hrtime.bigint(); const r = emit(...a); spent += Number(process.hrtime.bigint() - s) / 1e6; return r; };
Date.now = () => now;
for (let i = 0; i < total; i++) {
  const f = i / total, left = total - i;
  spent = 0;
  const s = process.hrtime.bigint();
  t._processTelemetry({ lat: 49 - 9 * f, lon: 2.5 - 76 * f, altFt: i < 1200 ? i * 29 : left < 1500 ? left * 23 : 35000, iasKt: 280, gsKt: 460, vsFpm: i < 1200 ? 1700 : left < 1500 ? -1400 : 0,
    headingDeg: 280, bankDeg: 0, pitchDeg: 0, onGround: 0, fuelLbs: 1e5, comFreqMhz: 122.8, title: 'A350' });
  ms.push(Number(process.hrtime.bigint() - s) / 1e6 - spent);
  now += 1000;
}
Date.now = realNow;
const q = (a, p) => { a = a.slice().sort((x, y) => x - y); return a.length ? +a[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(2) : 0; };
const sum = a => a.reduce((x, y) => x + y, 0), end = ms.slice(-3600).filter(x => x > 0.05);
console.log(JSON.stringify({ heures: hours, pointsDuTrajet: t._path.length, cpuTotalMs: Math.round(sum(ms)),
  derniereHeureParPointMs: { mediane: q(end, .5), p95: q(end, .95), max: q(end, 1) },
  versInterfaceMo: +(sum(bytes) / 1048576).toFixed(1), dernierMessageKo: Math.round(bytes[bytes.length - 1] / 1024) }, null, 1));
