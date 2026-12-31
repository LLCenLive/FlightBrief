const test = require('node:test');
const assert = require('node:assert');
const S = require('../renderer/share');

const T = s => s, t0 = Date.parse('2026-12-30T10:00:00Z'), at = min => t0 + min * 60000;
const pt = (min, subPhase, o) => ({ lat: 48 + min / 100, lon: 2, altFt: 1000, bankDeg: 0, ts: at(min), phase: 'air', subPhase, onGround: false, ...o });
const zone = id => ({ runway: id, thresholdIdent: id, distanceFromThresholdFt: 1234, lateralOffsetFt: 12, side: 'droite' });
const flight = () => ({
  id: 'f1', date: '2026-12-30', callsign: 'AFR123', dep: 'LFPG', arr: 'LFBO', aircraft: 'A320', rules: 'IFR', durationMin: 70, network: 'VATSIM', remarks: 'Mon nom de streamer', careerId: 'c1', aircraftId: 'h1', pirep: 'ok',
  trackData: {
    path: [pt(0, 'taxi_out', { onGround: true }), pt(10, 'liftoff'), pt(15, 'climb'), pt(25, 'cruise', { altFt: 36000 }), pt(45, 'cruise', { altFt: 36000 }), pt(46, 'descent', { bankDeg: -34 }), pt(58, 'approach'), pt(63, 'final_approach'), pt(65, 'touchdown'), pt(72, 'taxi_in', { onGround: true })],
    phases: [{ phase: 'climb', durationSec: 600 }], takeoff: { lat: 48, lon: 2, ts: at(10), zone: zone('26R') }, touchdown: { lat: 43, lon: 1, ts: at(65), vsFpm: -142, zone: zone('32L') },
    landingRateFpm: -142, fuelUsedLbs: 8818, distanceNm: 330, maxAltFt: 36000, parked: { lat: 43, lon: 1, stand: 'B12' }, goArounds: [{ ts: at(55), icao: 'LFBO', minAglFt: 300 }], passengers: ['viewer42'], cabinKey: 12, postcard: 'x.jpg', screenshots: ['FB_a.jpg']
  }
});
const photo = { ts: at(30), dataUrl: 'data:image/jpeg;base64,AAAA' };

test('un vol partagé se relit à l\'identique, sans les données privées', () => {
  const f = flight(), src = S.flightFile(f, {}, [photo]), r = S.read(src);
  assert.strictEqual(r.kind, 'flight');
  assert.deepStrictEqual(r.flight.trackData.path, f.trackData.path);
  assert.deepStrictEqual(r.flight.trackData.touchdown, f.trackData.touchdown);
  assert.deepStrictEqual(r.flight.trackData.goArounds, f.trackData.goArounds);
  assert.deepStrictEqual(r.flight.trackData.parked, f.trackData.parked);
  assert.deepStrictEqual(r.photos, [photo]);
  for (const secret of ['AFR123', 'streamer', 'viewer42', 'x.jpg', 'c1', 'h1', 'FB_a']) assert.ok(!src.includes(secret), secret);
  const all = S.read(S.flightFile(f, { callsign: true, remarks: true })).flight;
  assert.strictEqual(all.callsign, 'AFR123'); assert.strictEqual(all.remarks, 'Mon nom de streamer');
  const e = S.entry(all, 'f2', t0);
  assert.strictEqual(e.id, 'f2'); assert.strictEqual(e.careerId, null); assert.strictEqual(e.aircraftId, null);
});

test('un fichier piégé ou abîmé ne passe pas', () => {
  const bad = f => S.read(JSON.stringify({ format: 'flightbrief-flight', version: 1, flight: f, photos: [{ ts: 1, dataUrl: 'data:text/html;base64,AAAA' }, { ts: 1, dataUrl: 'javascript:alert(1)' }] }));
  const x = '"><img src=x onerror=alert(1)>', r = bad({ date: '2026-01-01', dep: "LF');alert(1)//", arr: 'LFBO', callsign: x, aircraft: "a'&#39;b", id: x, trackData: { path: [{ lat: 1, lon: 2, altFt: x, ts: 5 }, { lat: 'x', lon: 2 }, null], phases: 'non', touchdown: { lat: 1, lon: 'x' }, takeoff: [], simAircraft: x, evil: x, maxAltFt: x } });
  assert.ok(!/[<>"'&]/.test(JSON.stringify(Object.values({ ...r.flight, trackData: 0 }).join('')).slice(1, -1)));
  assert.deepStrictEqual(r.flight.trackData.path, [{ lat: 1, lon: 2, ts: 5 }]);
  assert.deepStrictEqual(r.flight.trackData.phases, []);
  assert.strictEqual(r.flight.trackData.touchdown, null);
  assert.ok(!('takeoff' in r.flight.trackData) && !('evil' in r.flight.trackData) && !('maxAltFt' in r.flight.trackData) && !('id' in r.flight));
  assert.ok(!r.flight.trackData.simAircraft.includes('<'));
  assert.deepStrictEqual(r.photos, []);
  for (const s of ['', '{', '[]', '{"format":"autre","version":1}', '{"format":"flightbrief-flight","version":1}']) assert.throws(() => S.read(s));
  assert.throws(() => S.read('{"format":"flightbrief-flight","version":2,"flight":{}}'), /plus récente/);
});

test('doublons : même enregistrement, ou même jour et même trajet', () => {
  const f = S.read(S.flightFile(flight(), {})).flight;
  const same = { ...flight(), dep: 'XXXX' }, maybe = { id: 'm', date: '2026-12-30', dep: 'lfpg', arr: 'LFBO' }, other = { id: 'o', date: '2026-12-29', dep: 'LFPG', arr: 'LFBO' };
  assert.deepStrictEqual(S.duplicates(f, [other, maybe, same]).map(d => [d.flight.id, d.same]), [['f1', true], ['m', false]]);
});

test('PIREP : seulement les données connues, identifiants sur demande', () => {
  const p = S.pirep(flight(), T, {});
  assert.match(p, /Trajet : LFPG → LFBO/); assert.match(p, /Décollage : 10:10 UTC, piste 26R/); assert.match(p, /Carburant utilisé : 4 000 kg \(8 818 lbs\)/); assert.match(p, /Taux d'atterrissage : -142 ft\/min/);
  assert.doesNotMatch(p, /AFR123|streamer/);
  assert.strictEqual(S.pirep({ date: '2026-01-01', dep: 'LFPG', arr: '' }, T, { callsign: true, remarks: true }), 'Trajet : LFPG → ----\nDate : 2026-01-01');
});

test('chapitres : calés sur le début de la vidéo, règles de YouTube', () => {
  const f = flight(), ev = S.events(f, [{ ts: at(30), name: 'FB_a.jpg' }]);
  assert.strictEqual(S.anchor(f).ts, at(10));
  const c = S.lines(S.chapters(ev, at(-5)), T);
  assert.strictEqual(c, ['0:00 Introduction', '5:00 Au sol à LFPG', '15:00 Décollage à LFPG, piste 26R', '30:00 Croisière', '50:00 Début de la descente', '1:00:00 Remise de gaz à LFBO', '1:03:00 Approche de LFBO', '1:10:00 Atterrissage à LFBO, piste 32L', '1:17:00 Fin du roulage'].join('\n'));
  // Vidéo lancée en croisière : le chapitre en cours ouvre la vidéo.
  assert.strictEqual(S.chapters(ev, at(30))[0].label, 'Croisière');
  const o = S.lines(S.outline(ev, at(0)), T);
  assert.match(o, /30:00 Capture : FB_a\.jpg/); assert.match(o, /46:00 Virage le plus serré : 34°/);
  // Deux moments à moins de 10 s : le plus important reste.
  const close = S.chapters([{ ts: 0, label: 'a' }, { ts: 60000, label: 'b' }, { ts: 65000, label: 'c', must: true }, { ts: 70000, label: 'd' }], 0);
  assert.deepStrictEqual(close.map(x => [x.sec, x.label]), [[0, 'a'], [60, 'c'], [70, 'd']]);
  assert.strictEqual(S.parseClock('1:02:30'), 3750); assert.strictEqual(S.parseClock('75:10'), 4510); assert.strictEqual(S.parseClock('1:75:10'), null); assert.strictEqual(S.parseClock('abc'), null);
});

test('défi : tiré d\'un vol, relu, et jugé sur les vols suivants', () => {
  const c = S.challengeFrom(flight());
  assert.deepStrictEqual(c.goals, { fpm: 150, distFt: 1300, offFt: 15 });
  const back = S.read(S.challengeFile({ ...c, name: 'Toulouse <b>', id: 'x' }));
  assert.strictEqual(back.kind, 'challenge'); assert.strictEqual(back.challenge.name, 'Toulouse b'); assert.strictEqual(back.challenge.rwy, '32L'); assert.ok(!('id' in back.challenge));
  assert.throws(() => S.read(S.challengeFile({ dep: 'LFPG' })), /arrivée/);
  const list = [flight()];
  assert.strictEqual(S.attempts({ ...c, createdAt: at(100) }, list).length, 0); // vol d'avant le défi
  assert.strictEqual(S.attempts({ ...c, createdAt: at(0) }, list)[0].ok, true);
  assert.deepStrictEqual(S.attempts({ ...c, goals: { fpm: 100 }, createdAt: at(0) }, list)[0].miss, ['fpm']);
  const blind = flight(); delete blind.trackData.touchdown.zone;
  const b = S.attempts({ ...c, createdAt: at(0) }, [blind])[0];
  assert.strictEqual(b.ok, false); assert.deepStrictEqual(b.unknown, ['rwy', 'distFt', 'offFt']);
});

test('photo reçue : enregistrée sans rien écraser, refusée si ce n\'est pas une image', () => {
  const fs = require('fs'), path = require('path'), dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'fbshare-'));
  try {
    const { Shots } = require('../shots'), sh = new Shots({}, dir), jpg = 'data:image/jpeg;base64,' + Buffer.from('ffd8ffe000104a46494600010100', 'hex').toString('base64');
    const a = sh.add({ ts: t0, dataUrl: jpg }), b = sh.add({ ts: t0, dataUrl: jpg });
    assert.ok(a && b && a.name !== b.name); assert.strictEqual(sh.list().length, 2);
    for (const x of [{ ts: t0, dataUrl: 'data:image/jpeg;base64,' + Buffer.from('MZ pas une image').toString('base64') }, { ts: NaN, dataUrl: jpg }, { ts: t0, dataUrl: 'data:text/html;base64,AAAA' }, {}]) assert.strictEqual(sh.add(x), null);
    assert.strictEqual(sh.list().length, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('chapitres et PIREP traduits en entier', () => {
  const I = require('../renderer/i18n'), fs = require('fs'), path = require('path');
  if (!I.rows().length) I.load(fs.readFileSync(path.join(__dirname, '../renderer/i18n/translations.js'), 'utf8').split('`')[1]);
  const f = flight(); f.trackData.landings = [{ ts: at(40), icao: 'LFBO', runway: '14R' }, { ts: at(65), icao: 'LFBO', runway: '32L' }];
  try {
    for (const l of ['en', 'es']) {
      I.use(l);
      const s = S.lines(S.outline(S.events(f, [{ ts: at(30), name: 'a.jpg' }]), at(0)), I.tr) + S.pirep(f, I.tr, { callsign: true, colon: ': ' });
      assert.doesNotMatch(s, /piste|Décollage|Atterrissage|Toucher|Remise|Au sol|Croisière|Début|Fin du|Approche|Virage|Point le|Trajet|Appareil|Carburant|Durée|Réseau/, l);
    }
  } finally { I.use('fr'); }
});
