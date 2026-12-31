// v2.7 — Note d'atterrissage : couverture des mesures et longueur de piste : node --test
const test = require('node:test');
const assert = require('node:assert');
const S = require('../renderer/fb-shared.js');
const zone = (d, len, o) => ({ distanceFromThresholdFt: d, lengthFt: len, lateralOffsetFt: 5, ...o });
const pts = (z, k) => { const p = S.landingScore({ fpm: -150, gForce: 1.2, bounces: 0, zone: z }, null).parts.find(x => x.key === k); return p && p.pts; };

test('taux seul : note partielle, douceur et précision séparées', () => {
  const r = S.landingScore({ fpm: -75 }, null);
  assert.deepStrictEqual([r.partial, r.coverage, r.precision], [true, 50, null]);
  assert.strictEqual(r.missing.length, 3);
  const full = S.landingScore({ fpm: -75, gForce: 1.1, bounces: 0, zone: zone(4900, 9000, { lateralOffsetFt: 75 }) }, null);
  assert.ok(!full.partial && full.soft > 90 && full.precision < 30, JSON.stringify(full));
});

test('zone de toucher : selon la longueur de la piste', () => {
  assert.strictEqual(pts(zone(1900, 9000), 'zone'), 15);
  assert.ok(pts(zone(1900, 2300), 'zone') < 2, '1 900 ft sur une piste de 2 300 ft');
  assert.strictEqual(pts(zone(600, 2300), 'zone'), 15);
  assert.strictEqual(pts(zone(1900), 'zone'), 15, 'longueur inconnue : barème habituel');
});

test('géométrie incertaine : position non notée', () => {
  for (const z of [zone(0, 8000), zone(900, 8000, { uncertain: true }), zone(900, 8000, { lateralOffsetFt: 900 })]) {
    const r = S.landingScore({ fpm: -150, gForce: 1.2, bounces: 0, zone: z }, null);
    assert.ok(r.partial && r.precision === null);
  }
  assert.ok(!S.plausibleRate(-1) && S.plausibleRate(-45) && !S.plausibleRate(null));
});
