// v2.7 — Journal de navigation VFR : node --test
const test = require('node:test');
const assert = require('node:assert');
const N = require('../renderer/nav-log.js');
const P = (name, nmN, nmE) => ({ name, lat: nmN / 60, lon: nmE / 60 }); // près de l'équateur : 1' = 1 NM
const near = (a, b, e) => assert.ok(Math.abs(a - b) <= e, `${a} au lieu de ${b}`);

test('caps, vent de face, de travers et trop fort', () => {
  near(N.course(P('', 0, 0), P('', 10, 0)), 0, .01); near(N.course(P('', 0, 0), P('', 0, -10)), 270, .1);
  near(N.wind(90, 100, 90, 20).gs, 80, .01); near(N.wind(90, 100, 270, 20).gs, 120, .01);
  const x = N.wind(0, 100, 90, 20); near(x.hdg, 11.54, .05); near(x.gs, 97.98, .05);
  near(N.wind(0, 100, 270, 20).hdg, 348.46, .05);
  assert.strictEqual(N.wind(0, 60, 90, 70), null); assert.strictEqual(N.wind(0, 60, 0, 60), null); assert.strictEqual(N.wind(0, null, 0, 0), null);
});
test('journal : totaux, déclinaison, carburant avec réserve', () => {
  const pts = [P('A', 0, 0), P('B', 30, 0), P('C', 30, 40)], r = N.log(pts, { tas: 100, windDir: 0, windKt: 0, varE: 2, flow: 30, reserveMin: 30 });
  near(r.nm, 70, .3); near(r.min, 42, .2); near(r.trip, 21, .1); near(r.need, 36, .1); near(r.legs[0].track, 358, .01); near(r.legs[1].hdg, 88, .2); assert.ok(r.magnetic);
  const v = N.log(pts, {}); near(v.nm, 70, .3); assert.deepStrictEqual([v.min, v.trip, v.need, v.legs[0].hdg, v.magnetic], [null, null, null, null, false]);
  const w = N.log(pts, { tas: 60, windDir: 0, windKt: 80 }); assert.strictEqual(w.min, null, 'une branche infaisable : pas de total');
});
test('insertion au bon endroit, boucle comprise', () => {
  const a = P('A', 0, 0), b = P('B', 50, 0), c = P('C', 100, 0);
  assert.strictEqual(N.insertAt([a, b, c], P('', 25, 3)), 1); assert.strictEqual(N.insertAt([a, b, c], P('', 75, 3)), 2);
  assert.strictEqual(N.insertAt([a, a], P('', 5, 5)), 1);
});
test('suivi : aller-retour sur la même route, reprise en vol', () => {
  const pts = [P('A', 0, 0), P('B', 20, 0), P('A', 0, 0)]; let n = 1;
  let f = N.follow(n, pts, P('', 0.1, 0.2)); assert.strictEqual(f.next, 1); near(f.remainingNm, 40, .5);
  for(const d of [5, 12, 19.5]) n = N.follow(n, pts, P('', d, .3)).next;
  assert.strictEqual(n, 2); f = N.follow(n, pts, P('', 10, .3)); assert.strictEqual(f.next, 2); near(f.remainingNm, 10, .2); near(f.track, 181.7, .5);
  const line = [P('A', 0, 0), P('B', 20, 0), P('C', 20, 30), P('D', 60, 30)];
  assert.strictEqual(N.follow(1, line, P('', 45, 30)).next, 3);
  assert.strictEqual(N.follow(1, line, P('', 60, 30)).next, 3);
});
test('tombée de la nuit', () => {
  const paris = { lat: 48.8, lon: 2.3 }, t = N.nightfall(paris, Date.parse('2027-01-10T12:00:00Z'));
  assert.ok(t > Date.parse('2027-01-10T16:30:00Z') && t < Date.parse('2027-01-10T17:30:00Z'), new Date(t).toISOString());
  assert.strictEqual(N.nightfall(paris, Date.parse('2027-01-10T23:00:00Z')), null);
  assert.strictEqual(N.nightfall({ lat: 75, lon: 20 }, Date.parse('2027-06-20T12:00:00Z')), null);
});
