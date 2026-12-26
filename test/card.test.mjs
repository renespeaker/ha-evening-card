import { test, before, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { CONFIG, makeHass } from './fixture.mjs';

before(async () => {
  const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://ha.local/' });
  for (const k of ['window', 'document', 'HTMLElement', 'customElements', 'CustomEvent', 'localStorage']) globalThis[k] = dom.window[k];
  await import('../dist/ha-evening-card.js');
});
afterEach(() => { document.querySelectorAll('ha-evening-card').forEach((e) => e.remove()); localStorage.clear(); mock.timers.reset(); });

async function mount(scene = 'offen', config = CONFIG, change = () => {}, time = [18, 50]) {
  const now = new Date(2027, 0, 14, ...time);
  mock.timers.enable({ apis: ['Date'], now });
  globalThis.fetch = async () => ({ ok: false });
  const calls = []; const hass = makeHass(now, scene, false, calls); change(hass);
  const el = document.createElement('ha-evening-card'); el.setConfig(config); document.body.appendChild(el); el.hass = hass;
  await new Promise((r) => setTimeout(r, 40));
  const root = el.shadowRoot;
  return { el, hass, calls, root, text: (id) => root.getElementById(id).textContent.replace(/\s+/g, ' '), tap: (sel) => root.querySelector(sel).dispatchEvent(new window.MouseEvent('click', { bubbles: true, composed: true })) };
}

test('Abend mit Offenem: alle Bereiche', async () => {
  const { text } = await mount();
  assert.match(text('top'), /Gelbe Tonne rausstellen/); assert.match(text('top'), /Abholung morgen früh · Dazu: 3 im Haus offen, \d einpacken, 2 laden/); assert.match(text('top'), /Ben in 25 Min\./);
  assert.match(text('morgen'), /07:33/); assert.match(text('morgen'), /Turnbeutel/); assert.match(text('morgen'), /Kuscheltier/); assert.doesNotMatch(text('morgen'), /Freispiel/);
  assert.match(text('haus'), /Garagentor offenseit 17:52/); assert.match(text('haus'), /schließt 2 Rollos, macht 1 Licht aus/);
  assert.match(text('prep'), /Gelbe Tonne rausstellen/); assert.match(text('prep'), /Tablet14 %|Tablet 14 %/); assert.match(text('prep'), /Backpapier/);
  assert.match(text('foot'), /morgen.*ab \d\d:\d\d läuft sie mit eigener Sonne/);
});

test('Gute Nacht schaltet erst beim zweiten Tippen und nur Offenes', async () => {
  const { tap, calls, text } = await mount();
  tap('.night'); assert.equal(calls.length, 0); assert.match(text('haus'), /noch einmal tippen/);
  tap('.night'); await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(calls, [['cover', 'close_cover', { entity_id: ['cover.kueche', 'cover.buero'] }], ['homeassistant', 'turn_off', { entity_id: ['light.terrasse'] }]]);
});

test('Fehler beim Schalten wird gezeigt', async () => {
  const { tap, text } = await mount('offen', CONFIG, (h) => { h.callService = async () => { throw new Error('x'); }; });
  tap('.night'); tap('.night'); await new Promise((r) => setTimeout(r, 5));
  assert.match(text('haus'), /hat nicht geklappt/);
});

test('Abhaken bleibt gemerkt, bis der Tag wechselt', async () => {
  const a = await mount('fertig'); a.root.querySelectorAll('.ck:not(.d)').length;
  while (a.root.querySelector('.ck:not(.d)')) a.tap('.ck:not(.d)');
  assert.match(a.text('top'), /Alles fertig für die Nacht/);
  const saved = JSON.parse(localStorage.getItem('ha-evening-card.done')); assert.ok(saved.keys.includes('waste'));
  a.el.remove(); mock.timers.reset(); const b = await mount('fertig'); assert.match(b.text('top'), /Alles fertig/);
  b.el.remove(); mock.timers.reset(); localStorage.setItem('ha-evening-card.done', JSON.stringify({ ...saved, day: 1 }));
  assert.doesNotMatch((await mount('fertig')).text('top'), /Alles fertig/);
});

test('kein Signal: nie grün', async () => {
  const { text, tap } = await mount('fertig', CONFIG, (h) => { h.states['binary_sensor.schiebetuer'].state = 'unavailable'; });
  assert.match(text('top'), /kein Signal: Schiebetür/); tap('.outbtn'); assert.match(text('top'), /Haus-Check unvollständig.*Schiebetür/); assert.doesNotMatch(text('haus'), /Alles zu und aus/); assert.match(text('haus'), /Kein SignalSchiebetür/);
});

test('freier Tag und unlesbarer Stundenplan', async () => {
  const a = await mount('frei'); assert.match(a.text('morgen'), /Keine Schule.*wieder Mo 18\.01\./); assert.match(a.text('morgen'), /Elternsprechtag/); assert.doesNotMatch(a.text('morgen'), /losfahren/);
  a.el.remove(); mock.timers.reset();
  const b = await mount('offen', CONFIG, (h) => { const f = h.callApi; h.callApi = (m, p) => (p.includes('stundenplan') ? Promise.reject(new Error('x')) : f(m, p)); });
  assert.doesNotMatch(b.text('morgen'), /Keine Schule/); assert.match(b.text('top'), /Stundenplan nicht lesbar/);
});

test('Frost: früher los', async () => {
  const { text } = await mount('offen', { ...CONFIG, frost_below: 3 });
  assert.match(text('morgen'), /07:28.*Scheiben kratzen/);
});

test('leere und falsche Konfiguration, HTML in Daten', async () => {
  const { root } = await mount('offen', {}); assert.equal(root.querySelectorAll('section.card').length, 5);
  const el = document.createElement('ha-evening-card');
  assert.throws(() => el.setConfig({ family: 'x' })); assert.throws(() => el.setConfig({ house: { covers: 'x' } }));
  root.host.remove(); mock.timers.reset();
  const b = await mount('offen', { ...CONFIG, house: { openings: [{ entity: 'binary_sensor.garagentor', name: '<img src=x>' }] } }); assert.equal(b.root.querySelector('img'), null);
});

test('Müll-Häkchen über den Helfer: gilt auf allen Geräten und lässt sich zurücknehmen', async () => {
  const cfg = { ...CONFIG, waste_done: 'input_datetime.out' };
  const { el, tap, calls, text } = await mount('offen', cfg, (h) => { h.states['input_datetime.out'] = { state: '2027-01-14', attributes: {} }; });
  assert.match(text('prep'), /Gelbe Tonne rausstellen/);
  tap('[data-check="waste"]');
  assert.deepEqual(calls.pop(), ['input_datetime', 'set_datetime', { entity_id: 'input_datetime.out', date: '2027-01-15' }]);
  assert.match(text('prep'), /Gelbe Tonne rausstellen/); // erst wenn Home Assistant es bestätigt
  el.hass = { ...el._hass, states: { ...el._hass.states, 'input_datetime.out': { state: '2027-01-15', attributes: {} } } };
  await new Promise((r) => setTimeout(r, 5));
  assert.match(text('prep'), /Gelbe Tonne steht draußen/);
  tap('[data-check="waste"]');
  assert.equal(calls.pop()[2].date, '2027-01-13');
});

test('Müll führt abends die Kopfkarte an, bis „Steht draußen“ getippt ist', async () => {
  const { root, tap, text } = await mount();
  tap('.outbtn');
  assert.equal(root.querySelector('.outbtn'), null);
  assert.match(text('top'), /Im Haus noch 3 Dinge offen/); assert.doesNotMatch(text('top'), /Gelbe Tonne/);
  assert.match(text('prep'), /Gelbe Tonne steht draußen/);
});

test('Müll: scheitert das Speichern im Helfer, bleibt der Hinweis mit Fehlertext', async () => {
  const { tap, text } = await mount('offen', { ...CONFIG, waste_done: 'input_datetime.out' }, (h) => { h.states['input_datetime.out'] = { state: '2020-01-01', attributes: {} }; h.callService = async () => { throw new Error('x'); }; });
  tap('.outbtn'); await new Promise((r) => setTimeout(r, 5));
  assert.match(text('top'), /Gelbe Tonne rausstellen/); assert.match(text('top'), /noch einmal tippen/);
});
