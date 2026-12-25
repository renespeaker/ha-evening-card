import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../src/logic.js';
import { sunWindow, profile, dayStart, HOUR } from '../src/sun.js';

const D = (n, h = 0, m = 0) => new Date(2027, 0, 14 + n, h, m); // Donnerstag, 14.1.
const s = (state, attributes = {}) => ({ state, attributes, last_changed: D(0, 18).toISOString() });

test('Zieltag: abends morgen, kurz nach Mitternacht schon heute', () => {
  assert.equal(+L.targetDay(D(0, 20)), +D(1)); assert.equal(+L.targetDay(D(1, 1)), +D(1)); assert.equal(+L.targetDay(D(1, 9)), +D(2));
});

test('Route rechnet mit der üblichen Zeit, nicht mit dem Abendverkehr', () => {
  const stops = [{ name: 'A' }, { name: 'Schule', usual: 12, live: 30, arrive_by: '07:50', stay: 2 }, { name: 'KiTa', live: 8, stay: 5 }, { name: 'Büro', travel: 10 }];
  const r = L.planRoute(stops, D(1), 5);
  assert.equal(L.hhmm(r.depart), '07:33'); assert.deepEqual(r.stops.slice(1).map((x) => L.hhmm(x.eta)), ['07:45', '07:55', '08:10']);
  const f = L.planRoute(stops, D(1), 5, 5);
  assert.equal(L.hhmm(f.depart), '07:28'); assert.equal(L.hhmm(f.stops[1].eta), '07:45');
  assert.equal(L.planRoute([{}, { arrive_by: '07:50' }], D(1)).reason, 'travel');
});

test('Rollo vor einer offenen oder stummen Tür wird nie geschaltet', () => {
  const house = { covers: [{ entity: 'cover.a', door: 'binary_sensor.t' }, { entity: 'cover.b' }] };
  const base = { 'cover.a': s('open'), 'cover.b': s('open') };
  for (const door of [s('on'), s('unavailable'), undefined]) {
    const r = L.houseCheck(house, { ...base, 'binary_sensor.t': door });
    assert.deepEqual(r.covers, ['cover.b']); assert.equal(r.blocked.length, 1);
  }
  assert.deepEqual(L.houseCheck(house, { ...base, 'binary_sensor.t': s('off') }).covers, ['cover.a', 'cover.b']);
});

test('fehlendes Signal gilt nie als zu', () => {
  for (const k of ['opening', 'cover', 'light', 'device']) for (const x of [undefined, s('unavailable'), s('unknown')]) assert.equal(L.itemState(k, { entity: 'x.y' }, { 'x.y': x }), 'none');
  assert.equal(L.itemState('cover', { entity: 'x' }, { x: s('open', { current_position: 40 }) }), 'open');
  assert.equal(L.itemState('device', { entity: 'x', operation: 'o' }, { x: s('on'), o: s('run') }), 'open');
});

test('Einpacken: Regeln, Notizen, täglich, ohne Doppelte', () => {
  const ev = (title, note) => ({ title, note, start: D(1, 8), end: D(1, 9) });
  const out = L.packingList({ lessons: [ev('Mathe', 'Lineal'), ev('Transport'), ev('Sport'), ev('Sport')], school: { name: 'Mia', daily: ['Brotdose'] }, rules: [{ match: 'Sport', item: 'Turnbeutel' }], kitaOpen: true, kitaCfg: { name: 'Ben', rain: 'Matschhose' }, wetMorning: true });
  assert.deepEqual(out.map((x) => x.item), ['Lineal', 'Turnbeutel', 'Brotdose', 'Matschhose']);
  assert.equal(out[1].why, 'Mia · Sport, 3.–4. Stunde');
});

test('KiTa zu am Wochenende und am Schließtag', () => {
  assert.equal(L.kitaClosed([], D(2)), true); assert.equal(L.kitaClosed([], D(1)), false);
  assert.equal(L.kitaClosed([{ title: 'Schließtag', allDay: true, start: D(1), end: D(2) }], D(1)), true);
});

test('Wettersatz für den Morgen', () => {
  const f = (wet) => L.dayForecast(Array.from({ length: 24 }, (_, h) => ({ datetime: D(1, h).toISOString(), temperature: h, precipitation: wet.includes(h) ? 1 : 0, condition: wet.includes(h) ? 'rainy' : 'cloudy' })), D(1));
  assert.equal(f([]).text, 'Bleibt trocken'); assert.equal(f([6, 7, 8]).text, 'Regen bis 9 Uhr, danach trocken');
  assert.equal(f([6, 15]).text, 'Regen bis 7 Uhr, später wieder'); assert.equal(f([14]).text, 'Trocken, ab 14 Uhr Regen'); assert.equal(f([14]).wetMorning, false);
});

test('Ins Bett: Reihenfolge, freie Tage, Zeitfenster', () => {
  const list = [{ name: 'Mia', time: '20:00', free: '21:00' }, { name: 'Ben', time: '19:15' }];
  assert.deepEqual(L.bedtimes(list, D(0, 18, 50), false).map((x) => [x.name, x.left]), [['Ben', 25], ['Mia', 70]]);
  assert.deepEqual(L.bedtimes(list, D(0, 19, 40), true).map((x) => [x.name, x.left]), [['Mia', 80]]);
  assert.equal(L.bedtimes(list, D(0, 12), false).length, 0);
});

test('Speicher: Reserve zählt nicht mit', () => {
  const st = (soc, p) => ({ a: s(String(soc)), b: s(String(p), { unit_of_measurement: 'W' }) }); const b = { soc: 'a', power: 'b', capacity: 10, reserve: 20 };
  assert.equal(L.batteryInfo(b, st(40, -500), D(0, 20)).text, 'reicht so bis etwa 00:00');
  assert.equal(L.batteryInfo(b, st(20, -500), D(0, 20)).text, 'Notstromreserve (20 %) erreicht');
  assert.equal(L.batteryInfo(b, st(90, 1500), D(0, 20)).text, 'lädt mit 1,5 kW');
});

test('Sonnenfenster: morgen, wenn es reicht, sonst keins', () => {
  const now = +D(0, 20); const map = (v) => new Map(Array.from({ length: 48 }, (_, i) => [dayStart(now) + i * HOUR, i >= 35 && i <= 38 ? v : 0]));
  const w = sunWindow(map(4), profile([]), now);
  assert.equal(w.day, 1); assert.equal(new Date(w.first).getHours(), 11);
  assert.equal(sunWindow(map(1), profile([]), now), null);
});
