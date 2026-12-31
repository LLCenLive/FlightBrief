'use strict';
// Plugin Stream Deck : le vrai app.js, avec un faux logiciel Stream Deck et un faux FlightBrief.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const dir = path.join(__dirname, '..', 'streamdeck', 'com.flightbrief.deck.sdPlugin');
const read = f => fs.readFileSync(path.join(dir, f), 'utf8');
const actions = JSON.parse(read('manifest.json')).Actions;

test('chaque action a ses icônes et ses traductions', () => {
  const fr = JSON.parse(read('fr.json')), es = JSON.parse(read('es.json'));
  for (const a of actions) {
    for (const base of [a.Icon, a.States[0].Image]) for (const s of ['', '@2x']) assert.ok(fs.existsSync(path.join(dir, base + s + '.png')), base + s);
    for (const l of [fr, es]) assert.ok(l[a.UUID] && l[a.UUID].Name && l[a.UUID].Tooltip, a.UUID);
  }
});

test('chaque touche dessine son état et demande une action connue de FlightBrief', async () => {
  const known = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8').match(/const DECK_ACTIONS = new Set\((\[.*?\])\)/)[1];
  const asked = [], images = {}; let ws, mini = false;
  const window = { FB_DECK: { port: 1, token: 'x', lang: 'fr' } };
  const ctx = vm.createContext({ window, URLSearchParams, encodeURIComponent, setTimeout: () => 0, setInterval: () => 0, console,
    WebSocket: class { constructor() { ws = this; this.readyState = 1; } send(t) { const m = JSON.parse(t); if (m.event === 'setImage') images[m.context] = decodeURIComponent(m.payload.image); } },
    fetch: async url => { const a = new URL(url).searchParams.get('a'); if (a) { asked.push(a); if (a === 'mini') mini = !mini; } return { ok: true, status: 200, json: async () => ({ ok: true, lang: 'fr', connected: true, mini }) }; } });
  vm.runInContext(read('app.js'), ctx);
  const tick = () => new Promise(r => setImmediate(r));
  window.connectElgatoStreamDeckSocket(1, 'u', 'registerPlugin'); ws.onopen(); await tick();
  const say = (event, a) => ws.onmessage({ data: JSON.stringify({ event, context: a.UUID, action: a.UUID, payload: { controller: 'Keypad' } }) });
  const keys = actions.filter(a => a.Controllers.includes('Keypad'));
  for (const a of keys) { say('willAppear', a); say('keyDown', a); await tick(); }
  assert.strictEqual(asked.length, keys.length - 1); // « Infos de vol » change seulement de page
  for (const a of asked) assert.ok(known.includes(`'${a}'`), a);
  const m = 'com.flightbrief.deck.mini';
  assert.match(images[m], /Mini-fen\..*ON/); say('keyDown', { UUID: m }); await tick(); assert.match(images[m], /Mini-fen\..*OFF/);
});
