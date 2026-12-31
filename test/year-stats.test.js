// v2.6 — Périodes, bilan annuel et invitation de nouvelle année : node --test
const test = require('node:test');
const assert = require('node:assert');
const Y = require('../renderer/year-stats.js');
const F = (date, o = {}) => ({ date, dep: 'LFPG', arr: 'LFBO', durationMin: 60, distanceNm: 300, ...o });
const LOG = [F('2024-06-01', { durationMin: 90 }), F('2026-12-31', { arr: 'KJFK', durationMin: 480 }), F('2027-01-01', { aircraft: 'A320' }), F('2026-01-01', { landingRateFpm: -80 }), F(''), F('31/12/2026'), F('2026-13-45')];
const NOW = new Date(2027, 0, 1, 10);

test('périodes : bornes comprises, année du départ, vols sans date à part', () => {
  const n = p => Y.flightsIn(LOG, p, NOW).length;
  assert.deepStrictEqual([n('all'), n('this'), n('prev'), n('2024'), n('2025')], [7, 1, 2, 1, 0]);
  assert.strictEqual(n({ from: '2026-12-31', to: '2027-01-01' }), 2);
  assert.strictEqual(n({ to: '2026-06-30' }), 2);
  assert.strictEqual(Y.undated(LOG).length, 3);
  assert.deepStrictEqual(Y.years(LOG, NOW), [2027, 2026, 2024]);
  const copy = JSON.stringify(LOG); Y.summary(Y.flightsIn(LOG, 'prev', NOW)); assert.strictEqual(JSON.stringify(LOG), copy, 'logbook intact');
});

test('résumé : totaux, année vide', () => {
  const s = Y.summary(Y.flightsIn(LOG, '2026', NOW));
  assert.deepStrictEqual([s.flights, s.min, s.nm, s.airports.length, s.longest.arr], [2, 540, 600, 3, 'KJFK']);
  assert.strictEqual(s.best.r, -80);
  const e = Y.summary([]);
  assert.deepStrictEqual([e.flights, e.min, e.avgMin, e.avgFpm, e.best, e.longest, e.favAc], [0, 0, null, null, null, null, null]);
});

test('invitation : une fois par an, rappel le lendemain, horloge reculée', () => {
  const at = (y, m, d) => new Date(y, m - 1, d, 12), inv = (s, now) => Y.newYear(s, LOG, now).invite;
  // Installation en cours d'année : on note l'année sans rien proposer.
  const first = Y.newYear(undefined, LOG, at(2026, 12, 31));
  assert.deepStrictEqual([first.invite, first.state.decision], [false, 'init']);
  assert.strictEqual(inv(first.state, at(2027, 1, 1)), true);
  assert.strictEqual(inv(undefined, at(2027, 1, 5)), true, 'mise à jour faite en janvier');
  assert.strictEqual(Y.newYear(undefined, [], at(2027, 1, 5)).invite, false, 'logbook vide');
  const later = Y.decide('later', at(2027, 1, 31));
  assert.strictEqual(later.remindOn, '2027-02-01');
  assert.strictEqual(inv(later, at(2027, 1, 31)), false);
  assert.strictEqual(inv(later, at(2027, 2, 1)), true);
  const done = Y.decide('done', at(2027, 1, 1));
  assert.strictEqual(inv(done, at(2027, 7, 1)), false);
  assert.strictEqual(inv(done, at(2026, 12, 31)), false, 'horloge reculée');
  assert.strictEqual(inv(done, at(2030, 3, 1)), true);
  assert.strictEqual(inv(Y.decide('done', at(2030, 3, 1)), at(2030, 3, 2)), false, 'une seule invitation après plusieurs années');
  assert.strictEqual(Y.recapYear(LOG, at(2026, 5, 1)), 2024);
  assert.strictEqual(Y.recapYear([], at(2027, 1, 1)), 2026);
});
