const test = require('node:test'), assert = require('node:assert');
const A = require('../renderer/aircraft-profile'), { create, DEFAULTS } = require('../renderer/copilot');

test('profil nettoyé : valeurs inconnues écartées, profil vide = rien', () => {
  assert.strictEqual(A.clean(null), null);
  assert.strictEqual(A.clean({ units: 'gal', vapp: '', mute: ['x'], ignore: 'ap', notes: ' ' }), null);
  assert.deepStrictEqual(A.clean({ units: 'kg', vapp: '999', mute: ['ra', 'x'], ignore: ['ap'], notes: ' a ' }), { units: 'kg', vapp: 220, fixedGear: false, mute: ['ra'], ignore: ['ap'], notes: 'a' });
});
test('état mal transmis = inconnu, sans toucher à la mesure d\'origine', () => {
  const t = { altFt: 1, sys: { gearDown: 0, apMaster: 0, flapsIdx: 0 } };
  assert.deepStrictEqual(A.telemetry(t, { ignore: ['ap', 'flaps'] }).sys, { gearDown: 0 });
  assert.strictEqual(A.telemetry(t, { fixedGear: true, ignore: ['gear'] }).sys.gearDown, 1);
  assert.strictEqual(t.sys.apMaster, 0);
  assert.strictEqual(A.telemetry(t, null), t);
});
test('vitesse d\'approche : suit l\'avion, sans reprendre celle du précédent ni effacer une saisie', () => {
  const a = { id: 'a1', profile: { vapp: 137 } }, b = { id: 'b' };
  assert.deepStrictEqual(A.approachSpeed({ vapp: 0 }, a), { vapp: 137, vappFrom: 'a1' });
  assert.deepStrictEqual(A.approachSpeed({ vapp: 137, vappFrom: 'a1' }, b), { vapp: 0, vappFrom: '' });
  assert.deepStrictEqual(A.approachSpeed({ vapp: 120, vappFrom: '' }, b), { vapp: 120, vappFrom: '' });
});

// Une finale de 1 200 ft à 9 ft, avec un vario au choix.
function final(mute, vs, sys) {
  let clock = 0; const cp = create(() => clock), said = [], ctx = { cfg: { ...DEFAULTS, vapp: 140, mute, groups: { ...DEFAULTS.groups, cabin: true } }, airliner: true, airbus: true };
  for (const agl of [1200, 950, 480, 290, 190]) { clock += 20000; said.push(...cp.tick({ phase: 'airborne', altFt: agl + 100, aglFt: agl, vsFpm: vs, iasKt: 140, bankDeg: 0, sys: { gearDown: 1, flapsIdx: 3, ...sys } }, ctx)); }
  [120, 95, 48, 39, 29, 19, 9].forEach(agl => said.push(...cp.fast({ agl }, ctx)));
  return said;
}
test('annonces déjà faites par l\'avion : coupées une à une, l\'instabilité reste dite', () => {
  assert.ok(final([], -700).includes('Mille. Stabilisé.') && final([], -700).includes('Vingt. Retard.'));
  assert.deepStrictEqual(final(A.COCKPIT, -700), []);
  assert.deepStrictEqual(final(['ra', 'mins'], -700), ['Mille. Stabilisé.', 'Cinq cents.']);
  const bad = final(A.COCKPIT, -1500);
  assert.ok(bad.some(x => /^Mille\. Instable/.test(x)) && !bad.includes('Taux de descente !'));
});
test('chaque annonce coupée existe dans le copilote', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../renderer/copilot.js'), 'utf-8');
  A.MUTES.forEach(([k]) => assert.ok(src.includes(`quiet('${k}')`), k));
});
