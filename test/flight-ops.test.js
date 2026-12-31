// v2.7 — Plan de vol, prévu / réalisé, arrivée et entraînement : node --test
const test = require('node:test');
const assert = require('node:assert');
const O = require('../renderer/flight-ops.js');
const NOW = Date.parse('2027-01-10T12:00:00Z');
// Route le long de l'équateur : 600 NM, un point tous les 100 NM, 20 lbs par NM, 400 kt.
const sb = units => { const u = units === 'kgs' ? 1 / 2.20462 : 1; return {
  params: { units }, origin: { pos_lat: '0', pos_long: '0', plan_rwy: '09' }, destination: { plan_rwy: '27', metar: 'X' }, alternate: { icao_code: 'altn', name: 'Alt' }, aircraft: { icaocode: 'A20N' },
  fuel: { plan_ramp: String(20400 * u), plan_takeoff: String(20000 * u), plan_landing: String(8000 * u), reserve: String(3000 * u), alternate_burn: {} },
  fix: [1, 2, 3, 4, 5, 6].map(i => ({ ident: 'P' + i, pos_lat: '0', pos_long: String(i * 100 / 60), fuel_plan_onboard: String((20000 - 2000 * i) * u), time_total: String(900 * i) })) }; };
const plan = (units = 'lbs') => { const d = sb(units), p = O.planFrom(d); return { dep: 'AAAA', arr: 'BBBB', callsign: 'AFR1', aircraft: 'A320-251N', generatedAt: new Date(NOW - 36e5).toISOString(), plan: p,
  navlog: d.fix.map(f => ({ id: f.ident, lat: +f.pos_lat, lon: +f.pos_long, ...O.fixPlan(f, p.units) })) }; };
const tel = (d, o) => ({ phase: 'airborne', lat: 0, lon: d / 60, gsKt: 400, vsFpm: 0, fuelLbs: 20000 - 20 * d, ...o });
// speed : accélération du temps ; un relevé toutes les 9 s réelles.
function fly(to, { from = 0, speed = 1, extra = () => ({}), fx, st = O.track(O.start(), { phase: 'ground', lat: 0, lon: from / 60 }, NOW), t0 = NOW } = {}){
  let now = t0; for(let d = from; d <= to + 1e-6; d += speed, now += 9000) O.track(st, tel(d, extra(d)), now, fx); return { st, now };
}

test('plan SimBrief : kg et lbs donnent la même chose, champs vides ignorés', () => {
  const a = plan('lbs'), b = plan('kgs');
  assert.strictEqual(a.plan.fuel.takeoff, 20000); assert.ok(Math.abs(b.plan.fuel.takeoff - 20000) <= 1);
  assert.ok(Math.abs(b.navlog[2].fuelLbs - 14000) <= 1);
  assert.strictEqual(a.plan.fuel.alternate, null); assert.strictEqual(a.plan.alternate.icao, 'ALTN');
  assert.strictEqual(O.weight(20000, 'kg'), '9\u202f070 kg'); assert.strictEqual(O.weight(-503, 'lbs', true), '−500 lbs');
  assert.doesNotThrow(() => O.planFrom({}));
});
test('cohérence : rien à dire quand tout va, sinon chaque écart une fois', () => {
  const o = plan(), b = { dep: 'AAAA', arr: 'BBBB', callsign: 'afr1' }, dep = { lat: 0, lon: 0 };
  const t = { phase: 'ground', lat: 0.01, lon: 0, title: 'Airbus A320neo FlyByWire', fuelLbs: 20300 };
  assert.deepStrictEqual(O.check(o, b, t, dep, NOW), []);
  const keys = (bb, tt, now) => O.check(o, bb, tt, dep, now || NOW).map(x => x.key);
  assert.deepStrictEqual(keys({ dep: 'CCCC', arr: 'BBBB', callsign: 'X' }, null, NOW + 3 * 864e5), ['route', 'callsign', 'age']);
  assert.deepStrictEqual(keys(b, { ...t, title: 'PMDG 737-800', lat: 1, fuelLbs: 9000 }), ['aircraft', 'position', 'fuel']);
  assert.deepStrictEqual(keys(b, { ...t, title: 'Cessna Skyhawk G1000' }), [], 'avion non reconnu : pas de faux écart');
  assert.deepStrictEqual(keys(b, { ...t, phase: 'airborne', fuelLbs: 5000 }), [], 'en vol : plus de contrôle au sol');
  assert.deepStrictEqual(O.check(null, b, t, dep, NOW), []);
});
test('prévu / réalisé : écarts, points passés, atterrissage estimé', () => {
  const o = plan(), fx = O.route(o), { st } = fly(250, { fx, extra: d => ({ fuelLbs: 20000 - 22 * d }) });
  const p = O.progress(st, tel(250, { fuelLbs: 14500 }), fx, 350, o.plan);
  assert.ok(Math.abs(p.dFuelLbs + 500) < 5); assert.ok(Math.abs(p.landingLbs - 7500) < 5); assert.ok(Math.abs(p.dSec) < 20, String(p.dSec));
  assert.deepStrictEqual(st.passed.map(x => x.id), ['P1', 'P2']); assert.strictEqual(p.low, false);
  assert.strictEqual(O.progress(st, tel(250, { fuelLbs: 9000 }), fx, 350, o.plan).low, true);
});
test('accélération ×4 et pause : le temps de vol reste juste', () => {
  const o = plan(), fx = O.route(o), a = fly(200, { fx, speed: 4 });
  for(let i = 1; i < 60; i++) O.track(a.st, tel(200), a.now + i * 10000, fx); // pause de 10 min
  assert.ok(Math.abs(O.progress(a.st, tel(200), fx, 400, o.plan).dSec) < 40);
});
test('loin de la route ou sans plan : consommation observée, sinon rien', () => {
  const o = plan(), fx = O.route(o), { st } = fly(60);
  assert.ok(Math.abs(O.perNm(st) - 20) < 0.05);
  const r = O.progress(st, tel(60, { lat: 2 }), fx, 200, o.plan);
  assert.deepStrictEqual([r.offRoute, r.method, r.dFuelLbs], [true, 'observed', null]); assert.ok(Math.abs(r.landingLbs - 14800) < 5);
  assert.strictEqual(O.progress(fly(10).st, tel(10), null, 200, null).landingLbs, null);
  O.track(st, tel(61, { vsFpm: -1500 }), NOW + 1e7); assert.strictEqual(O.perNm(st), null, 'suspendue en descente');
});
test('ravitaillement et avion déplacé : projections remises à zéro', () => {
  const { st, now } = fly(60); O.track(st, tel(61, { fuelLbs: 30000 }), now); assert.ok(st.refuel); assert.strictEqual(O.perNm(st), null);
  const b = fly(60); O.track(b.st, tel(500), b.now); assert.strictEqual(b.st.sec, null);
  const mid = O.start(); O.track(mid, tel(50), NOW); O.track(mid, tel(51), NOW + 9000); assert.strictEqual(mid.sec, null, 'suivi commencé en vol : durée inconnue');
});
test('piste face au vent', () => {
  const r = [{ le: '09', leHdg: 90, he: '27', heHdg: 270, lengthFt: 8000 }, { le: '18', leHdg: 180, he: '36', heHdg: 360, lengthFt: 9000 }, { le: 'H1', leHdg: 260, he: null, heHdg: null }];
  const w = O.runwaysForWind(r, 260, 12)[0]; assert.deepStrictEqual([w.id, w.head, w.cross], ['27', 12, 2]);
  assert.deepStrictEqual(O.runwaysForWind(r, 'VRB', 5), []); assert.deepStrictEqual(O.runwaysForWind(r, 260, 2), []);
});
test('entraînement : trois essais, touch-and-go compris, régularité', () => {
  const L = (ts, dist, fpm = -150, o) => ({ ts, icao: 'LFPN', runway: '25L', fpm, distanceFromThresholdFt: dist, lateralOffsetFt: 5, ...o });
  const s = { createdAt: 1000, icao: 'LFPN', rwy: '25L', aircraft: 'C172' };
  const tg = { id: 'a', arr: 'LFPN', aircraft: 'c172', trackData: { landings: [L(1100, 900), L(1200, 1000), L(1250, 0, -100, { uncertain: true })], touchdown: {} } };
  const one = { id: 'b', arr: 'LFPN', aircraft: 'C172', trackData: { landingRateFpm: -160, touchdown: { ts: 1300, zone: { thresholdIdent: '25L', distanceFromThresholdFt: 2400, lateralOffsetFt: 8 } } } };
  const list = O.attempts(s, [one, tg, { ...one, id: 'c', aircraft: 'DA42' }]);
  assert.deepStrictEqual(list.map(x => x.dist), [900, 1000, 2400]);
  const r = O.regularity(list); assert.deepStrictEqual([r.steady, r.work, r.dist], [false, 'dist', 1500]);
  assert.strictEqual(O.regularity(list.slice(0, 2)), null);
  assert.strictEqual(O.attempts({ ...s, createdAt: 1301 }, [one, tg]).length, 0);
});
