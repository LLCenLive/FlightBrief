// Détection décollage / atterrissage du tracker : node --test
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const { FlightTracker } = require('../tracker');

// Rejoue une suite d'échantillons (1 par seconde) dans le tracker, horloge simulée.
function run(segments) {
  const t = new FlightTracker(path.join(__dirname, '..', 'renderer'));
  const realNow = Date.now;
  let now = Date.parse('2026-10-14T12:00:00Z');
  Date.now = () => now;
  const ends = [];
  t.on('flight-end', r => ends.push(r));
  try {
    for (const seg of segments) {
      if (seg.sys !== undefined) t._sys = seg.sys;
      for (let i = 0; i < seg.n; i++) {
        if (t._sys) t._sys.ts = now;
        const f = seg.n > 1 ? i / (seg.n - 1) : 0;
        const lat = seg.from.lat + (seg.to.lat - seg.from.lat) * f;
        const lon = seg.from.lon + (seg.to.lon - seg.from.lon) * f;
        t._processTelemetry({ lat, lon, altFt: seg.alt || 0, iasKt: seg.gs, gsKt: seg.gs, vsFpm: seg.vs || 0, headingDeg: 0, bankDeg: 0, pitchDeg: 0, onGround: seg.ground ? 1 : 0, fuelLbs: 1000, comFreqMhz: 122.8, title: 'TBM 850' });
        now += 1000;
      }
    }
    const autoEnds = ends.length; // vols clôturés tout seuls, avant l'arrêt manuel ci-dessous
    return { tracker: t, ends, autoEnds, stop: t.stopTracking() };
  } finally { Date.now = realNow; }
}

const LEMD = { lat: 40.4888, lon: -3.5875 }, LEPP = { lat: 42.775, lon: -1.650 };

test('roulage rapide (> 40 kt au sol) puis vrai vol : pas de faux atterrissage au départ', () => {
  const { ends, stop } = run([
    { n: 30, from: LEMD, to: LEMD, gs: 15, ground: true },
    { n: 3, from: LEMD, to: LEMD, gs: 42, ground: true },      // pointe de vitesse au roulage
    { n: 120, from: LEMD, to: LEMD, gs: 15, ground: true },    // > 90 s encore au sol
    { n: 20, from: LEMD, to: LEMD, gs: 90, ground: true },     // course au décollage
    { n: 3000, from: LEMD, to: LEPP, gs: 250, alt: 20000 },    // vol
    { n: 20, from: LEPP, to: LEPP, gs: 20, ground: true }      // atterrissage + roulage
  ]);
  assert.deepStrictEqual(stop, { ok: true });
  const r = ends[0];
  assert.strictEqual(r.depGuess.icao, 'LEMD');
  assert.strictEqual(r.arrGuess.icao, 'LEPP');
  assert.strictEqual(r.bounceCount, 0);
  assert.ok(r.durationMin >= 49, 'durée en vol complète');
  const lifts = r.path.filter(p => p.phase === 'liftoff');
  assert.strictEqual(lifts.length, 1, 'un seul décollage');
  assert.strictEqual(lifts[0].gsKt, 90, 'le décollage retenu est la vraie course au décollage');
});

test('vol normal toujours enregistré', () => {
  const { ends, stop } = run([
    { n: 30, from: LEMD, to: LEMD, gs: 15, ground: true },
    { n: 20, from: LEMD, to: LEMD, gs: 90, ground: true },
    { n: 600, from: LEMD, to: LEPP, gs: 250, alt: 10000 },
    { n: 20, from: LEPP, to: LEPP, gs: 20, ground: true }
  ]);
  assert.deepStrictEqual(stop, { ok: true });
  assert.strictEqual(ends.length, 1);
  assert.strictEqual(ends[0].bounceCount, 0);
});

const FLIGHT = [
  { n: 30, from: LEMD, to: LEMD, gs: 15, ground: true },
  { n: 20, from: LEMD, to: LEMD, gs: 90, ground: true },
  { n: 600, from: LEMD, to: LEPP, gs: 250, alt: 10000 },
  { n: 15, from: LEPP, to: LEPP, gs: 20, ground: true }
];

test('fin de vol : arrêt moteurs allumés (point d\'attente) → le vol continue', () => {
  const { autoEnds } = run([...FLIGHT, { n: 120, from: LEPP, to: LEPP, gs: 0, ground: true, sys: { eng1: 1, engines: 1, parkBrake: 0 } }]);
  assert.strictEqual(autoEnds, 0, 'pas de clôture tant que les moteurs tournent');
});

test('fin de vol : moteurs coupés → clôture en quelques secondes', () => {
  const { autoEnds } = run([...FLIGHT,
    { n: 60, from: LEPP, to: LEPP, gs: 0, ground: true, sys: { eng1: 1, engines: 1, parkBrake: 1 } },
    { n: 8, from: LEPP, to: LEPP, gs: 0, ground: true, sys: { eng1: 0, engines: 1, parkBrake: 1 } }]);
  assert.strictEqual(autoEnds, 1);
});

test('fin de vol : frein de parc serré 3 min moteurs allumés → clôture (filet de sécurité)', () => {
  const { autoEnds } = run([...FLIGHT, { n: 190, from: LEPP, to: LEPP, gs: 0, ground: true, sys: { eng1: 1, engines: 1, parkBrake: 1 } }]);
  assert.strictEqual(autoEnds, 1);
});

test('fin de vol : sans infos systèmes → 25 s d\'immobilité comme avant', () => {
  const { autoEnds } = run([...FLIGHT, { n: 30, from: LEPP, to: LEPP, gs: 0, ground: true, sys: null }]);
  assert.strictEqual(autoEnds, 1);
});

test('vol trop court : proposé (flight-rejected) au lieu d\'être effacé', () => {
  const t = new FlightTracker(path.join(__dirname, '..', 'renderer'));
  const realNow = Date.now; let now = Date.parse('2026-10-14T12:00:00Z'); Date.now = () => now;
  const rejected = [];
  t.on('flight-rejected', d => rejected.push(d));
  try {
    const tick = (o) => { t._processTelemetry({ lat: LEMD.lat, lon: LEMD.lon, altFt: o.alt || 0, iasKt: o.gs, gsKt: o.gs, vsFpm: 0, headingDeg: 0, bankDeg: 0, pitchDeg: 0, onGround: o.ground ? 1 : 0, fuelLbs: 1000, comFreqMhz: 122.8, title: 'C172' }); now += 1000; };
    for (let i = 0; i < 20; i++) tick({ gs: 15, ground: true });
    for (let i = 0; i < 60; i++) tick({ gs: 80, alt: 500 });   // 1 min en l'air
    for (let i = 0; i < 5; i++) tick({ gs: 10, ground: true });
    const r = t.stopTracking();
    assert.strictEqual(r.reason, 'too_short');
    assert.strictEqual(rejected.length, 1);
    assert.ok(rejected[0].result && Array.isArray(rejected[0].result.path) && rejected[0].result.path.length > 0);
  } finally { Date.now = realNow; }
});

test('v2.2 décollage : point « roues en l\'air », un point par seconde en montée initiale, piste de départ', () => {
  const { ends } = run([
    { n: 30, from: LEMD, to: LEMD, gs: 15, ground: true },
    { n: 20, from: LEMD, to: LEMD, gs: 90, ground: true },
    { n: 600, from: LEMD, to: LEPP, gs: 250, alt: 10000 },
    { n: 20, from: LEPP, to: LEPP, gs: 20, ground: true }
  ]);
  const r = ends[0];
  const offs = r.path.filter(p => p.wheelsOff);
  assert.strictEqual(offs.length, 1, 'un seul lâcher des roues');
  assert.ok(r.takeoff && r.takeoff.exact, 'décollage mesuré');
  assert.strictEqual(r.takeoff.liftoffTs, offs[0].ts);
  const lift = r.path.find(p => p.phase === 'liftoff');
  const roll = r.path.filter(p => p.phase === 'taxi_out' && p.gsKt > 25);
  assert.ok(roll.length === 0 || roll.every((p, i) => !i || p.ts - roll[i - 1].ts <= 1000), 'course au décollage à 1 Hz');
  const climb = r.path.filter(p => p.phase === 'air' && p.ts < lift.ts + 60000);
  assert.ok(climb.length >= 55, `montée initiale à 1 Hz (${climb.length} points)`);
  const later = r.path.filter(p => p.phase === 'air' && p.ts > lift.ts + 300000 && p.ts < lift.ts + 360000);
  assert.ok(later.length <= 13, 'retour à 1 point / 5 s ensuite');
});

test('v2.2 computeTakeoff : vols d\'avant la 2.2 (sans point « roues en l\'air »)', () => {
  const { computeTakeoff } = require('../tracker');
  const P = [
    { phase: 'taxi_out', lat: 1, lon: 1, ts: 0, onGround: true },
    { phase: 'liftoff', lat: 1, lon: 1, ts: 5000, onGround: true, gsKt: 45 },
    { phase: 'air', lat: 1.01, lon: 1, ts: 10000, onGround: false, iasKt: 140, pitchDeg: -8 }
  ];
  const k = computeTakeoff(P, '', path.join(__dirname, '..', 'renderer'));
  assert.strictEqual(k.liftoffTs, 10000);
  assert.strictEqual(k.liftoffIasKt, 140);
  assert.strictEqual(k.liftoffPitchDeg, 8);
  assert.strictEqual(k.exact, false);
  assert.strictEqual(computeTakeoff([{ phase: 'taxi_out' }], 'LEMD', ''), null);
});

// ---------- v2.7 : contacts multiples, remise de gaz, horloges, coupures ----------
// Avion simulé en 1 Hz, avec flux rapide : cap au nord depuis LEMD, position cohérente avec la vitesse.
function sim(opts = {}) {
  const t = new FlightTracker(path.join(__dirname, '..', 'renderer'));
  const realNow = Date.now; let now = Date.parse('2026-10-14T12:00:00Z'); Date.now = () => now;
  const ev = { landed: [], end: [], rejected: [], ga: [], tg: [], status: [], resumed: [], progress: [] };
  t.on('flight-landed', d => ev.landed.push(d)); t.on('flight-end', d => ev.end.push(d)); t.on('flight-rejected', d => ev.rejected.push(d));
  t.on('go-around', d => ev.ga.push(d)); t.on('touch-and-go', d => ev.tg.push(d)); t.on('status', d => ev.status.push(d));
  t.on('flight-resumed', d => ev.resumed.push(d)); t.on('flight-progress', d => ev.progress.push(d));
  const a = { lat: opts.lat ?? LEMD.lat, lon: opts.lon ?? LEMD.lon, alt: 0, dir: 1 };
  // n secondes ; agl final (interpolé) ; rate = vitesse du temps ; frozen = pause
  const fly = (n, gs, agl, o = {}) => {
    const from = a.alt;
    for (let i = 1; i <= n; i++) {
      now += 1000;
      if (!o.frozen) { a.lat += a.dir * gs / 3600 / 60 * (o.rate || 1); a.alt = from + (agl - from) * i / n; }
      const ground = a.alt <= 0, vs = o.frozen ? 0 : (agl - from) / n * 60;
      if (!o.noFast) t._onFastSample({ ts: now, vs, g: 1.1, tdv: null, windDir: 0, windKt: 5, agl: a.alt, onGround: ground, pitch: 0, vbx: 0, vbz: 200 });
      t._processTelemetry({ lat: a.lat, lon: a.lon, altFt: 2000 + a.alt, iasKt: gs, gsKt: gs, vsFpm: vs, headingDeg: 0, bankDeg: 0, pitchDeg: 0, onGround: ground ? 1 : 0, fuelLbs: 1000, comFreqMhz: 122.8, title: 'C172' });
    }
  };
  const circuit = () => { fly(40, 80, 1000); a.dir = -1; fly(120, 90, 1000); fly(60, 70, 0); a.dir = 1; };
  return { t, a, ev, fly, circuit, skip: ms => { now += ms; }, done: () => { const r = t.stopTracking(); Date.now = realNow; return r; }, restore: () => { Date.now = realNow; clearTimeout(t._suspendTimer); clearTimeout(t._tdTimer); } };
}

test('deux touch-and-go puis un complet : un vol, trois atterrissages, zéro rebond', () => {
  const s = sim();
  try {
    s.fly(10, 15, 0); s.fly(15, 60, 0);
    s.circuit(); s.fly(8, 50, 0); s.circuit(); s.fly(8, 50, 0); s.circuit(); s.fly(20, 20, 0);
    s.done();
    assert.strictEqual(s.ev.end.length, 1);
    const r = s.ev.end[0];
    assert.strictEqual(r.landings.length, 3);
    assert.deepStrictEqual(r.landings.map(l => l.touchAndGo), [true, true, false]);
    assert.strictEqual(r.bounceCount, 0);
    assert.strictEqual(r.landings.reduce((n, l) => n + l.bounces, 0), 0);
    assert.strictEqual(s.ev.landed.length, 3, 'chaque atterrissage est mesuré');
    assert.strictEqual(r.goArounds.length, 0);
    assert.ok(r.touchdown.ts > r.landings[1].ts, 'le bilan du vol décrit le dernier atterrissage');
  } finally { s.restore(); }
});

test('rebond bref : un seul atterrissage, un rebond, premier impact conservé', () => {
  const s = sim();
  try {
    s.fly(15, 60, 0); s.circuit(); s.fly(1, 60, 0); s.fly(2, 58, 8); s.fly(2, 55, 0); s.fly(20, 20, 0);
    s.done();
    const r = s.ev.end[0];
    assert.strictEqual(r.landings.length, 1);
    assert.strictEqual(r.bounceCount, 1);
    assert.strictEqual(r.landings[0].fpm, -1000);
  } finally { s.restore(); }
});

test('retour immédiat à 70 s : contact compté, marqué incertain', () => {
  const s = sim();
  try {
    s.fly(15, 60, 0); s.fly(35, 75, 500); s.fly(35, 70, 0); s.fly(20, 15, 0);
    s.done();
    const r = s.ev.rejected[0].result; // moins de 2 min en l'air : enregistrement proposé
    assert.strictEqual(r.landings.length, 1);
    assert.strictEqual(r.landings[0].uncertain, true);
  } finally { s.restore(); }
});

test('perte de contact fugitive au roulage : aucun atterrissage inventé', () => {
  const s = sim();
  try {
    s.fly(20, 15, 0); s.fly(2, 45, 3); s.fly(3, 45, 0); s.fly(200, 15, 0);
    assert.strictEqual(s.done().reason, 'no_flight');
    assert.strictEqual(s.ev.landed.length, 0);
  } finally { s.restore(); }
});

test('remise de gaz : tentative archivée, vol toujours en cours, puis atterrissage', () => {
  const s = sim();
  try {
    s.fly(15, 60, 0); s.fly(40, 80, 1000); s.a.dir = -1; s.fly(120, 90, 1000); s.fly(50, 70, 200); s.fly(40, 70, 1000);
    assert.strictEqual(s.ev.ga.length, 1);
    assert.strictEqual(s.ev.ga[0].minAglFt, 200);
    assert.strictEqual(s.ev.landed.length, 0);
    s.a.dir = 1; s.fly(60, 80, 1000); s.fly(60, 70, 0); s.fly(20, 15, 0); s.done();
    const r = s.ev.end[0];
    assert.deepStrictEqual([r.goArounds.length, r.landings.length, r.bounceCount], [1, 1, 0]);
  } finally { s.restore(); }
});

test('pause de 10 min : exclue de la durée ; ×4 : temps simulé noté ; saut de position : hors distance', () => {
  const s = sim();
  try {
    s.fly(15, 60, 0); s.fly(60, 120, 3000);
    s.fly(600, 120, 3000, { frozen: true });
    s.fly(300, 120, 3000);
    const before = s.t._syncLive().distanceNm;
    s.fly(300, 120, 3000, { rate: 4 });
    const nm = s.t._syncLive().distanceNm - before;
    assert.ok(Math.abs(nm - 40) < 1, `×4 : ${nm} NM`);
    s.a.lat += 5; s.fly(60, 120, 3000); s.fly(100, 80, 0); s.fly(10, 15, 0); s.done();
    const r = s.ev.end[0];
    assert.ok(Math.abs(r.durationMin - 14) <= 1, `durée ${r.durationMin} min`);
    assert.ok(Math.abs(r.clock.pausedSec - 600) < 10);
    assert.ok(Math.abs(r.clock.simMin - r.durationMin - 15) <= 1);
    assert.ok(r.distanceNm < 80, `saut ignoré (${r.distanceNm} NM)`);
    assert.ok(r.phases.reduce((n, p) => n + p.durationSec, 0) < 1000, 'les phases excluent la pause');
  } finally { s.restore(); }
});

test('liaison perdue en vol puis retrouvée : même vol, une seule fin', () => {
  const s = sim();
  try {
    s.fly(15, 60, 0); s.fly(300, 120, 3000);
    s.t._connected = true; s.t._handleDisconnect();
    assert.strictEqual(s.ev.end.length, 0);
    assert.deepStrictEqual(s.ev.status.pop(), { connected: false, suspended: true });
    s.skip(120000); s.a.lat += 120 / 60 * 2 / 60; s.t._connected = true;
    s.fly(60, 120, 3000); s.fly(100, 80, 0); s.fly(10, 15, 0); s.done();
    assert.strictEqual(s.ev.resumed.length, 1);
    assert.strictEqual(s.ev.end.length, 1);
    assert.strictEqual(s.ev.end[0].clock.interruptions.length, 1);
    assert.strictEqual(s.ev.landed.length, 1);
  } finally { s.restore(); }
});

test('liaison retrouvée ailleurs : l\'ancien vol est clôturé, un autre commence', () => {
  const s = sim();
  try {
    s.fly(15, 60, 0); s.fly(300, 120, 3000);
    s.t._connected = true; s.t._handleDisconnect();
    s.skip(60000); s.a.lat += 6; s.a.alt = 0; s.t._connected = true;
    s.fly(20, 15, 0);
    assert.strictEqual(s.ev.end.length, 1);
    assert.strictEqual(s.ev.resumed.length, 0);
    assert.strictEqual(s.t._phase, 'ground');
  } finally { s.restore(); }
});

test('progression : chaque point n\'est ajouté qu\'une fois, même génération', () => {
  const s = sim();
  try {
    s.fly(15, 60, 0); s.fly(600, 200, 8000);
    const p = s.ev.progress, last = p[p.length - 1];
    assert.strictEqual(last.path.length, s.t._path.length);
    assert.strictEqual(new Set(p.map(x => x.gen)).size, 1);
    assert.ok(last.path.every(x => x.phase !== 'air' || x.subPhase));
  } finally { s.restore(); }
});

test('parking : dernier arrêt après le toucher, le retour au menu ne compte pas', () => {
  const base = FLIGHT, stop = { n: 5, from: LEPP, to: LEPP, gs: 0, ground: true };
  assert.deepStrictEqual(run([...base, stop, { n: 3, from: { lat: 0, lon: 0 }, to: { lat: 0, lon: 0 }, gs: 0, ground: true }]).ends[0].parked, { lat: LEPP.lat, lon: LEPP.lon, fuelLbs: 1000 });
  assert.strictEqual(run(base).ends[0].parked, null, 'arrêt du suivi en roulant : position inconnue');
});

test('interface rechargée en vol : le vol suivi n\'est pas proposé comme « interrompu »', () => {
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'fbsnap-')), s = sim();
  try {
    s.t._userDataDir = dir; s.fly(10, 15, 0); s.fly(15, 60, 0); s.fly(300, 120, 3000);
    assert.ok(fs.existsSync(s.t._snapshotPath()), 'sauvegarde de secours écrite');
    assert.deepStrictEqual(s.t.loadPendingSnapshot(), { live: true });
    s.t._resetFlightState(); // comme au lancement suivant, après un plantage
    assert.strictEqual(s.t.loadPendingSnapshot().final, false);
  } finally { s.restore(); fs.rmSync(dir, { recursive: true, force: true }); }
});
