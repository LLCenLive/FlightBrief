// v2.6 — veille long-courrier : node --test
const test = require('node:test');
const assert = require('node:assert');
const L = require('../renderer/long-haul.js');
const { fixPlan } = require('../renderer/flight-ops.js');
const p = (id, lon, altFt, fir) => ({ id, lat: 0, lon, altFt, fir });
const NAV = [p('DEP', 0, 0, 'AAAA'), p('TOC', 2, 34000, 'AAAA'), p('WPA', 10, 34000, 'BBBB'), p('WPB', 20, 36000, 'BBBB'), p('TOD', 30, 36000, 'BBBB'), p('ARR', 32, 0, 'BBBB')];

test('niveaux, secteurs, descente et arrivée, dans l\'ordre', () => {
  const l = L.events(NAV, { lat: 0, lon: 5, altFt: 34000 }, 1500, 1620);
  assert.deepStrictEqual(l.map(e => e.kind), ['fir', 'level', 'tod', 'arr']);
  assert.strictEqual(l[1].altFt, 36000); assert.ok(Math.abs(l[1].nm - 900) < 5);
  assert.deepStrictEqual(L.events(NAV, { lat: 0, lon: 12, altFt: 36000 }, 1080, 1200).map(e => e.kind), ['tod', 'arr'], 'niveau déjà pris : plus annoncé');
  assert.deepStrictEqual(L.events(NAV, { lat: 10, lon: 12, altFt: 34000 }, 1080, 1200).map(e => e.kind), ['tod', 'arr'], 'hors du plan');
  assert.deepStrictEqual(L.events(null, { lat: 0, lon: 0 }, null, null), []);
});
test('ancien plan sans niveau ni secteur : rien d\'inventé', () => {
  assert.deepStrictEqual(L.events(NAV.map(({ id, lat, lon }) => ({ id, lat, lon })), { lat: 0, lon: 5, altFt: 34000 }, null, null), []);
  assert.deepStrictEqual(fixPlan({ altitude_feet: '35000', fir: 'eggx' }, 'kg'), { altFt: 35000, fir: 'EGGX' });
  assert.deepStrictEqual(fixPlan({ altitude_feet: {}, fir: {} }, 'kg'), {});
});
test('temps réel accéléré, heure du simulateur au passage de minuit', () => {
  assert.strictEqual(L.minutes(480, 480), 60); assert.strictEqual(L.minutes(480, 480, 4), 15);
  assert.strictEqual(L.minutes(480, 480, 0), 60); assert.strictEqual(L.minutes(10, 20), null);
  assert.strictEqual(L.simClock(23.5 * 3600, 45), '00:15'); assert.strictEqual(L.simClock(null, 45), null);
});

const calm = { vsFpm: 0, sys: { apMaster: 1 } };
const base = o => ({ list: [], lead: 10, kinds: { level: true }, t: calm, lost: false, low: false, ...o });
test('réveil : sonne à l\'avance choisie, se répète, s\'arrête à la réponse', () => {
  const st = L.start(), tod = m => base({ list: [{ kind: 'tod', key: 'tod', min: m }] });
  assert.strictEqual(L.tick(st, tod(11), 0), false);
  assert.strictEqual(L.tick(st, tod(10), 1000), true); assert.strictEqual(st.alert.kind, 'tod');
  assert.strictEqual(L.tick(st, tod(9.9), 5000), false); assert.strictEqual(L.tick(st, tod(9.6), 21000), true);
  assert.strictEqual(L.ack(st).kind, 'tod'); assert.strictEqual(L.tick(st, tod(9), 60000), false);
});
test('les secteurs ne réveillent que si on l\'a demandé', () => {
  const list = [{ kind: 'fir', key: 'fir|EGGX|3', min: 3 }];
  assert.strictEqual(L.tick(L.start(), base({ list }), 0 + 1), false);
  assert.strictEqual(L.tick(L.start(), base({ list, kinds: { fir: true } }), 1e6), true);
});
test('montée ou descente imprévue', () => {
  const st = L.start(), dive = base({ t: { ...calm, vsFpm: -1500 } });
  L.tick(st, dive, 1); assert.strictEqual(L.tick(st, dive, 70000), false, 'lancée en pleine montée : attend le palier');
  L.tick(st, base(), 80000); L.tick(st, dive, 81000);
  assert.strictEqual(L.tick(st, dive, 100000), false); assert.strictEqual(L.tick(st, dive, 142000), true); assert.strictEqual(st.alert.kind, 'vs');
  const ok = L.start(); L.tick(ok, base({ list: [{ kind: 'level', key: 'l', min: 4 }] }), 1e6); L.ack(ok);
  L.tick(ok, dive, 1e6 + 1000); assert.strictEqual(L.tick(ok, dive, 1e6 + 90000), false, 'changement de niveau attendu');
});
test('pilote automatique coupé, mais pas une variable restée à 0', () => {
  const off = base({ t: { vsFpm: 0, sys: { apMaster: 0 } } }), a = L.start(), b = L.start();
  L.tick(a, off, 1e6); assert.strictEqual(L.tick(a, off, 1e6 + 60000), false);
  L.tick(b, base(), 1e6); L.tick(b, off, 1e6 + 1000); assert.strictEqual(L.tick(b, off, 1e6 + 12000), true); assert.strictEqual(b.alert.kind, 'ap');
});
test('liaison perdue : une alerte par coupure, même si une autre attend', () => {
  const st = L.start(), lost = base({ t: null, lost: true });
  assert.strictEqual(L.tick(st, lost, 1e6), true); L.ack(st); assert.strictEqual(L.tick(st, lost, 2e6), false);
  L.tick(st, base(), 3e6); assert.strictEqual(L.tick(st, lost, 4e6), true); assert.strictEqual(st.alert.kind, 'lost');
});
