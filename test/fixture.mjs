// Ausgedachte Beispieldaten für Tests und Vorschaubilder. Personen, Termine, Zeiten und Werte sind erfunden.
export const CONFIG = {
  height: '1024px',
  weather: 'weather.forecast_home',
  waste_calendar: 'calendar.abfall',
  route: { buffer: 5, variants: [
    { name: 'Büro', stops: [{ name: 'Zuhause' }, { name: 'Schule', info: 'Mia', travel: 'sensor.fahrzeit_schule', usual: 12, arrive_by: '07:50', stay: 2 }, { name: 'KiTa', info: 'Ben', travel: 'sensor.fahrzeit_kita', usual: 7, stay: 5 }, { name: 'Büro', info: 'Alex', travel: 18 }] },
    { name: 'Home-Office', stops: [{ name: 'Zuhause' }, { name: 'Schule', travel: 'sensor.fahrzeit_schule', usual: 12, arrive_by: '07:50' }, { name: 'Zuhause', usual: 12 }] },
  ] },
  school: { name: 'Mia', lessons: 'calendar.stundenplan', dates: 'calendar.schultermine', daily: ['Brotdose, Flasche'] },
  kita: { name: 'Ben', calendar: 'calendar.kita', rain: 'Matschhose' },
  family: [{ entity: 'calendar.familie', name: 'Familie' }, { entity: 'calendar.sam', name: 'Sam' }],
  bedtime: [{ name: 'Ben', time: '19:15', free: '20:00' }, { name: 'Mia', time: '20:00', free: '21:00' }],
  house: {
    openings: [{ entity: 'binary_sensor.garagentor', name: 'Garagentor' }, { entity: 'binary_sensor.schiebetuer', name: 'Schiebetür' }],
    covers: [{ entity: 'cover.terrasse', name: 'Terrasse', door: 'binary_sensor.schiebetuer' }, { entity: 'cover.kueche', name: 'Küche' }, { entity: 'cover.buero', name: 'Arbeitszimmer' }, { entity: 'cover.bad', name: 'Bad' }],
    lights: [{ entity: 'light.terrasse', name: 'Terrasse' }, { entity: 'switch.flur', name: 'Flur' }],
    devices: [{ entity: 'switch.kochfeld', name: 'Kochfeld', operation: 'sensor.kochfeld_zustand' }, { entity: 'switch.backofen', name: 'Backofen' }],
  },
  batteries: [{ entity: 'sensor.tablet_akku', name: 'Tablet' }, { entity: 'sensor.handy_sam', name: 'Handy Sam' }, { entity: 'sensor.handy_alex', name: 'Handy Alex' }],
  appliances: [
    { name: 'Spülmaschine', operation: 'sensor.spuelmaschine_zustand', progress: 'sensor.spuelmaschine_fortschritt', finish: 'sensor.spuelmaschine_ende', sun: true },
    { name: 'Waschmaschine', operation: 'sensor.waschmaschine_zustand', progress: 'sensor.waschmaschine_fortschritt', finish: 'sensor.waschmaschine_ende', done: 'Wäsche herausnehmen' },
  ],
  sun: { roof: [{ azimuth: 180, tilt: 30, kwp: 10 }] },
  battery: { soc: 'sensor.speicher', power: 'sensor.speicher_leistung', capacity: 10, reserve: 20 },
};

const p2 = (n) => String(n).padStart(2, '0');
/** scene: offen | fertig | frei */
export function makeHass(now, scene = 'offen', dark = false, calls = []) {
  const done = scene !== 'offen';
  const day = (n, h = 0, m = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n, h, m);
  const date = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const st = (state, attributes = {}, changed = day(0, 17, 52)) => ({ state: String(state), attributes, last_changed: changed.toISOString() });
  const ev = (summary, a, b, description) => ({ summary, description, start: { dateTime: a.toISOString() }, end: { dateTime: b.toISOString() } });
  const all = (summary, n, days = 1) => ({ summary, start: { date: date(day(n)) }, end: { date: date(day(n + days)) } });
  const slots = [[8, 0, 8, 45], [8, 50, 9, 35], [9, 55, 10, 40], [10, 45, 11, 30], [11, 45, 12, 30], [12, 30, 13, 15]];
  const first = scene === 'frei' ? 4 : 1; // Tage bis zum nächsten Schultag
  const lessons = ['Mathe', 'Deutsch', 'Sport', 'Englisch', 'Kunst', 'Kunst'].map((s, i) => ev(s, day(first, slots[i][0], slots[i][1]), day(first, slots[i][2], slots[i][3]), i === 0 ? 'Lineal' : undefined));
  const CAL = {
    'calendar.stundenplan': lessons,
    'calendar.schultermine': scene === 'frei' ? [all('Beweglicher Ferientag', 1), ev('Elternsprechtag', day(5, 15), day(5, 18)), all('Wandertag', 12)] : [all('Wandertag', 12)],
    'calendar.kita': [all('Spielzeugtag', 1), ev('Laternenbasteln', day(6, 15), day(6, 17)), ...[1, 2, 3, 4].map((n) => ev('Freispiel', day(n, 9), day(n, 10)))].map((e) => (e.summary === 'Spielzeugtag' ? { ...e, description: 'Kuscheltier mitbringen' } : e)),
    'calendar.familie': [ev('Kinderturnen', day(1, 15, 30), day(1, 16, 30))],
    'calendar.sam': [ev('Elternabend Musikschule', day(1, 19), day(1, 20, 30))],
    'calendar.abfall': [all('Gelbe Tonne', 1), all('Restmüll', 5)],
  };
  const hourly = Array.from({ length: 40 }, (_, i) => {
    const t = new Date(+now + i * 3600000); t.setMinutes(0, 0, 0); const h = t.getHours(); const tomorrow = t.getDate() === day(1).getDate(); const wet = tomorrow && h >= 5 && h < 9;
    return { datetime: t.toISOString(), temperature: tomorrow ? (h < 9 ? 2 : h < 12 ? 4 : 6) : 3, condition: wet ? 'rainy' : 'sunny', precipitation: wet ? 1.2 : 0, precipitation_probability: wet ? 80 : 10, cloud_coverage: wet ? 95 : 10 };
  });
  return {
    themes: { darkMode: dark },
    config: { latitude: 51, longitude: 10 },
    states: {
      'weather.forecast_home': st('cloudy', { temperature: 3 }),
      'sensor.fahrzeit_schule': st(9), 'sensor.fahrzeit_kita': st(5),
      'binary_sensor.garagentor': st(done ? 'off' : 'on'), 'binary_sensor.schiebetuer': st('off'),
      'cover.terrasse': st('closed', { current_position: 0 }), 'cover.kueche': st(done ? 'closed' : 'open', { current_position: done ? 0 : 100 }),
      'cover.buero': st(done ? 'closed' : 'open', { current_position: done ? 0 : 60 }), 'cover.bad': st('closed', { current_position: 0 }),
      'light.terrasse': st(done ? 'off' : 'on'), 'switch.flur': st('off'),
      'switch.kochfeld': st('off'), 'sensor.kochfeld_zustand': st('inactive'), 'switch.backofen': st('off'),
      'sensor.tablet_akku': st(done ? 64 : 14), 'sensor.handy_sam': st(done ? 71 : 31), 'sensor.handy_alex': st(82),
      'sensor.spuelmaschine_zustand': st(done ? 'run' : 'ready'), 'sensor.spuelmaschine_fortschritt': st(done ? 38 : 'unknown'), 'sensor.spuelmaschine_ende': st(done ? new Date(+now + 85 * 60000).toISOString() : 'unknown'),
      'sensor.waschmaschine_zustand': st(done ? 'finished' : 'run', {}, day(0, 20, 15)), 'sensor.waschmaschine_fortschritt': st(72), 'sensor.waschmaschine_ende': st(new Date(+now + 35 * 60000).toISOString()),
      'sensor.speicher': st(64), 'sensor.speicher_leistung': st(-450, { unit_of_measurement: 'W' }),
      'todo.einkauf': st(5, { friendly_name: 'Einkauf' }),
      ...Object.fromEntries(Object.keys(CAL).map((k) => [k, st('off')])),
    },
    callApi: async (method, path) => CAL[path.split('?')[0].replace('calendars/', '')] || [],
    callWS: async (m) => { if (m.type !== 'todo/item/list') throw new Error('unbekannt'); return { items: ['Milch', 'Brot', 'Äpfel', 'Kaffee', 'Backpapier'].map((summary) => ({ summary, status: 'needs_action' })) }; },
    callService: async (domain, service, data) => { calls.push([domain, service, data]); },
    connection: { subscribeMessage: (cb) => { setTimeout(() => cb({ forecast: hourly }), 5); return Promise.resolve(() => {}); } },
  };
}

/** Drei „Ungewöhnlich“-Hinweise, wie sie Vorlagen in Home Assistant liefern. */
export function addHints(hass, now) {
  const at = (h, m) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m).toISOString();
  const hint = (state, attributes, changed) => ({ state, attributes: { ungewoehnlich: true, ...attributes }, last_changed: changed });
  hass.states['binary_sensor.garagentor'] = { state: 'on', attributes: {}, last_changed: at(17, 40) };
  hass.states['binary_sensor.hinweis_garage'] = hint('on', { hinweis: 'garagentor', stufe: 'dringend', symbol: 'garage', quelle: ['binary_sensor.garagentor'], titel: 'Garagentor offen', text: 'Seit 23:04, sonst ab 19:10 zu' }, at(17, 50));
  hass.states['binary_sensor.hinweis_strom'] = hint('on', { hinweis: 'nachtverbrauch', stufe: 'leise', symbol: 'strom', titel: 'Nachts +270 W', text: '520 statt etwa 250 W' }, at(6, 30));
  hass.states['binary_sensor.hinweis_klingel'] = hint('on', { hinweis: 'klingeln', stufe: 'klingel', symbol: 'klingel', link: '/kamera/haustuer', titel: '2× geklingelt', text: '16:20, niemand war da' }, at(16, 20));
  hass.states['binary_sensor.hinweis_herd'] = hint('off', { titel: 'Kochfeld an' }, at(6, 0));
  hass.states['script.ungewoehnlich_ruhe'] = { state: 'off', attributes: {}, last_changed: at(6, 0) };
}
