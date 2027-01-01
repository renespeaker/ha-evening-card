/* ha-evening-card – erzeugt aus src/, nicht von Hand ändern */
(() => {
// Reine Logik ohne DOM. Kalender, Müll, Route, Regen und Wettersymbole wie in ha-start2-card,
// damit beide Karten dieselben Aussagen treffen.

const WET_CONDITIONS = ['rainy', 'pouring', 'snowy', 'snowy-rainy', 'hail', 'lightning-rainy'];
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WD_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const BAD_STATES = ['unavailable', 'unknown', ''];

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const ddmm = (d) => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`;
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dayDiff = (a, b) => Math.round((startOfDay(a) - startOfDay(b)) / 86400000);
const num = (v) => { const n = Number(v); return v === null || v === undefined || v === '' || Number.isNaN(n) ? null : n; };

/** Kalendereintrag aus der HA-API in {title, note, start, end, allDay} umrechnen (lokale Zeit). */
function parseEvent(raw, cal = {}) {
  const part = (p) => {
    if (!p) return null;
    if (p.dateTime) return { d: new Date(p.dateTime), allDay: false };
    if (p.date) { const [y, m, dd] = p.date.split('-').map(Number); return { d: new Date(y, m - 1, dd), allDay: true }; }
    if (typeof p === 'string') return p.length <= 10 ? part({ date: p }) : part({ dateTime: p });
    return null;
  };
  const s = part(raw.start); const e = part(raw.end);
  if (!s) return null;
  return {
    title: raw.summary || '(ohne Titel)', note: raw.description || raw.location || '', start: s.d,
    end: e ? e.d : s.d, allDay: s.allDay, who: cal.name || '', recurring: !!(raw.rrule || raw.recurrence_id),
  };
}

/**
 * Tagesablauf aus einem Kalender entfernen (z. B. Freispiel, Mittagessen, Ruhezeit im KiTa-Kalender):
 * Termine mit Uhrzeit, die sich wiederholen oder deren Titel an mindestens 3 Tagen vorkommt,
 * dazu alles, was ein Wort aus `hide` im Titel trägt.
 */
function dropRoutine(events, hide = [], routine = true) {
  const words = (Array.isArray(hide) ? hide : [hide]).filter(Boolean).map((w) => String(w).toLowerCase());
  const days = new Map();
  for (const e of events) {
    if (e.allDay) continue;
    const key = e.title.trim().toLowerCase();
    if (!days.has(key)) days.set(key, new Set());
    days.get(key).add(+startOfDay(e.start));
  }
  return events.filter((e) => {
    const t = e.title.toLowerCase();
    if (words.some((w) => t.includes(w))) return false;
    if (!routine || e.allDay) return true;
    return !(e.recurring || days.get(t.trim()).size >= 3);
  });
}

/** Termine, die den Tag `day` berühren, ganztägige zuerst, dann nach Uhrzeit. */
function eventsForDay(events, day) {
  const from = startOfDay(day); const to = addDays(day, 1);
  return events
    .filter((e) => e.start < to && (e.end > from || (+e.end === +e.start && e.start >= from)))
    .sort((a, b) => (b.allDay - a.allDay) || (a.start - b.start) || a.title.localeCompare(b.title));
}

/** Stundenplan eines Tages: Stunden mit Uhrzeit, Beginn und Schluss. null, wenn keine Schule ist. */
function schoolDay(events, day) {
  const lessons = eventsForDay(events, day).filter((e) => !e.allDay).sort((a, b) => a.start - b.start);
  if (!lessons.length) return null;
  return { lessons, begin: lessons[0].start, end: new Date(Math.max(...lessons.map((l) => +l.end))) };
}

const dayWord = (n) => (n === 0 ? 'heute' : n === 1 ? 'morgen' : n === 2 ? 'übermorgen' : `in ${n} Tagen`);

/**
 * Tage bis zur Abholung aus einem Müll-Sensor lesen: Attribut daysTo, eine Zahl, ein Datum
 * oder Text wie „morgen“ / „in 5 Tagen“. null, wenn sich nichts erkennen lässt.
 */
function wasteDays(state, attributes, now) {
  const today = startOfDay(now);
  const diff = (d) => Math.round((startOfDay(d) - today) / 86400000);
  const a = attributes && attributes.daysTo;
  if (a != null && a !== '' && Number.isFinite(Number(a))) return Number(a);
  const t = String(state ?? '').trim();
  if (/^\d{1,3}$/.test(t)) return Number(t);
  let m = t.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return diff(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  m = t.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (m) return diff(new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])));
  if (/übermorgen/i.test(t)) return 2;
  if (/heute|today/i.test(t)) return 0;
  if (/morgen|tomorrow/i.test(t)) return 1;
  m = t.match(/in\s+(\d{1,3})\s+(tag|day)/i);
  if (m) return Number(m[1]);
  return null;
}

const WET_HOURLY_MM = 0.1;
function normHourly(hourly) {
  return (hourly || [])
    .map((h) => ({ t: new Date(h.datetime).getTime(), mm: Number(h.precipitation) || 0, cond: h.condition, temp: num(h.temperature), prob: num(h.precipitation_probability) }))
    .filter((h) => !Number.isNaN(h.t))
    .sort((a, b) => a.t - b.t);
}
function precipWord(cond) {
  if (cond === 'snowy') return 'Schnee';
  if (cond === 'snowy-rainy') return 'Schneeregen';
  if (cond === 'hail') return 'Hagel';
  return 'Regen';
}
const isWet = (h) => h.mm >= WET_HOURLY_MM || (h.mm === 0 && h.prob != null && h.prob >= 50 && WET_CONDITIONS.includes(h.cond));

const CLOUD = 'M18 50h30a11 11 0 0 0 1-22 15 15 0 0 0-29-3 12.5 12.5 0 0 0-2 25z';
const sunG = (cx, cy, r) => {
  const rays = Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    const p = (k) => [cx + Math.cos(a) * r * k, cy + Math.sin(a) * r * k].map((v) => v.toFixed(1)).join(' ');
    return `M${p(1.45)}L${p(1.95)}`;
  }).join('');
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="var(--sun)"/><path d="${rays}" stroke="var(--sun)" stroke-width="${(r / 3.4).toFixed(1)}" stroke-linecap="round"/>`;
};
const moonG = (cx, cy, r) => `<path d="M${cx + r * 0.35} ${cy - r}a${r} ${r} 0 1 0 ${r * 0.65} ${r * 1.55}A${r * 0.85} ${r * 0.85} 0 0 1 ${cx + r * 0.35} ${cy - r}z" fill="var(--moon)"/>`;
const cloudG = (dark, dy = 0) => `<path d="${CLOUD}" transform="translate(0 ${dy})" fill="var(${dark ? '--cloud-dark' : '--cloud'})"/>`;
const drops = (n) => (n === 3 ? [22, 33, 44] : [18, 26, 34, 42, 50]).map((x) => `<path d="M${x} 48l-3 9" stroke="var(--rain)" stroke-width="3.2" stroke-linecap="round"/>`).join('');
const flakes = (xs) => xs.map((x, i) => `<circle cx="${x}" cy="${i % 2 ? 57 : 52}" r="2.8" fill="var(--snow)" stroke="var(--cloud-dark)" stroke-width=".8"/>`).join('');
const bolt = '<path d="M34 40l-7 12h6l-3 10 10-14h-6l4-8z" fill="var(--sun)"/>';

/** Wettersymbol, gleiche Zeichnung wie in ha-weather-card. */
function wxIcon(cond, size = 48) {
  let g;
  switch (cond) {
    case 'sunny': g = sunG(32, 32, 12); break;
    case 'clear-night': g = moonG(30, 32, 16); break;
    case 'partlycloudy': g = `${sunG(24, 24, 9)}${cloudG(false, 6)}`; break;
    case 'cloudy': g = `<path d="${CLOUD}" transform="translate(8 -8) scale(.8)" fill="var(--cloud-dark)"/>${cloudG(false, 4)}`; break;
    case 'rainy': g = `${cloudG(true, -6)}${drops(3)}`; break;
    case 'pouring': g = `${cloudG(true, -6)}${drops(5)}`; break;
    case 'snowy': g = `${cloudG(false, -6)}${flakes([22, 33, 44])}`; break;
    case 'snowy-rainy': g = `${cloudG(true, -6)}<path d="M24 48l-3 9M44 48l-3 9" stroke="var(--rain)" stroke-width="3.2" stroke-linecap="round"/>${flakes([33])}`; break;
    case 'hail': g = `${cloudG(true, -6)}${[22, 33, 44].map((x, i) => `<circle cx="${x}" cy="${i % 2 ? 56 : 52}" r="3" fill="var(--snow)" stroke="var(--rain)" stroke-width="1.4"/>`).join('')}`; break;
    case 'lightning': g = `${cloudG(true, -6)}${bolt}`; break;
    case 'lightning-rainy': g = `${cloudG(true, -6)}${bolt}<path d="M20 48l-3 9M47 48l-3 9" stroke="var(--rain)" stroke-width="3.2" stroke-linecap="round"/>`; break;
    case 'fog': g = `${cloudG(false, -8)}<path d="M14 48h36M20 55h30" stroke="var(--cloud-dark)" stroke-width="3.4" stroke-linecap="round"/>`; break;
    case 'windy':
    case 'windy-variant': g = '<path d="M8 26h30a7 7 0 1 0-7-7M8 36h40a7 7 0 1 1-7 7M8 46h22" fill="none" stroke="var(--cloud-dark)" stroke-width="4" stroke-linecap="round"/>'; break;
    case 'exceptional': g = '<path d="M32 10l24 42H8z" fill="var(--accent)"/><path d="M32 26v12M32 44v1" stroke="#0F1418" stroke-width="4" stroke-linecap="round"/>'; break;
    default: g = cloudG(false, 0);
  }
  return `<svg class="wx" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">${g}</svg>`;
}


// ---------- Morgen ----------

/** Der Tag, für den vorbereitet wird: nach Mitternacht bis 4 Uhr ist das schon der angebrochene Tag. */
function targetDay(now) { return now.getHours() < 4 ? startOfDay(now) : addDays(now, 1); }

/**
 * Route für einen künftigen Morgen. Abends sagt die aktuelle Fahrzeit nichts über morgen früh,
 * deshalb zählt die übliche Zeit `usual`; der Sensorwert (`live`) springt nur ein, wenn sie fehlt.
 * Der erste Halt mit arrive_by bestimmt die Abfahrt; extra = zusätzliche Minuten (Scheiben kratzen).
 */
function planRoute(stops, day, buffer = 5, extra = 0) {
  const list = stops.map((s, i) => {
    const minutes = i === 0 ? 0 : [s.usual, typeof s.travel === 'number' ? s.travel : null, s.live].map(num).find((v) => v != null) ?? null;
    return { name: s.name || `Halt ${i + 1}`, info: s.info || '', stay: Number(s.stay) || 0, arrive_by: s.arrive_by, minutes, eta: null };
  });
  const a = list.findIndex((s, i) => i > 0 && /^\d{1,2}:\d{2}$/.test(s.arrive_by || ''));
  if (a < 0) return { depart: null, reason: 'arrive_by', anchor: null, stops: list };
  let before = 0;
  for (let i = 1; i <= a; i++) {
    if (list[i].minutes == null) return { depart: null, reason: 'travel', anchor: list[a], stops: list };
    before += list[i].minutes + (i < a ? list[i].stay : 0);
  }
  const [h, m] = list[a].arrive_by.split(':').map(Number);
  const drive = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m - before - buffer);
  let t = +drive;
  for (let i = 1; i < list.length; i++) {
    if (list[i].minutes == null) break;
    t += list[i].minutes * 60000; list[i].eta = new Date(t); t += list[i].stay * 60000;
  }
  return { depart: new Date(+drive - extra * 60000), drive, reason: '', anchor: list[a], stops: list };
}

const CLOSED = /geschlossen|schlie(ß|ss)|ferien|feiertag|keine kita/i;
/** KiTa zu? Wochenende oder ein ganztägiger Termin wie „Schließtag“. */
function kitaClosed(events, day) {
  return day.getDay() % 6 === 0 || eventsForDay(events, day).some((e) => e.allDay && CLOSED.test(e.title));
}

/** Gleiche Fächer hintereinander zusammenfassen: [{ title, from, to, notes }] mit Stundennummern. */
function mergeLessons(lessons) {
  const out = [];
  lessons.forEach((l, i) => {
    const last = out[out.length - 1];
    if (last && last.title === l.title) { last.to = i + 1; if (l.note) last.notes.push(l.note); }
    else out.push({ title: l.title, from: i + 1, to: i + 1, notes: l.note ? [l.note] : [] });
  });
  return out;
}

const plain = (v) => (String(v || '').replace(/<[^>]*>/g, ' ').split('\n').map((x) => x.trim()).filter(Boolean)[0] || '').replace(/\s*(bitte )?(mitbringen|mitnehmen|nicht vergessen)[.!]*$/i, '');
const startsWord = (text, word) => {
  const t = String(text).toLowerCase(); const w = String(word).toLowerCase();
  for (let i = t.indexOf(w); w && i >= 0; i = t.indexOf(w, i + 1)) if (i === 0 || !/[a-zäöüß0-9]/.test(t[i - 1])) return true;
  return false;
};

/**
 * Was morgen in Ranzen und Rucksack muss: [{ key, item, why }].
 * daily = jeden Tag dabei, rules = [{ match, item }] gegen Fach bzw. KiTa-Termin,
 * dazu die Beschreibung der Termine (abschaltbar) und bei Regen am Morgen die Regensachen fürs KiTa-Kind.
 */
function packingList({ lessons = [], kita = [], school = {}, kitaCfg = {}, rules = [], kitaOpen = false, wetMorning = false }) {
  const out = []; const seen = new Set();
  const add = (who, item, why) => {
    const key = `${who}|${item}`.toLowerCase();
    if (!item || seen.has(key)) return;
    seen.add(key); out.push({ key, item, why: [who, why].filter(Boolean).join(' · ') });
  };
  const sName = school.name || 'Schule'; const kName = kitaCfg.name || 'KiTa';
  const merged = mergeLessons(lessons);
  for (const l of merged) {
    const nr = l.from === l.to ? `${l.from}. Stunde` : `${l.from}.–${l.to}. Stunde`;
    for (const r of rules) if (startsWord(l.title, r.match)) add(sName, r.item, `${l.title}, ${nr}`);
    if (school.notes !== false) for (const n of l.notes) { const p = plain(n); if (p.length <= 40) add(sName, p, l.title); }
  }
  if (merged.length) for (const d of school.daily || []) add(sName, d, 'jeden Schultag');
  if (kitaOpen) {
    for (const e of kita) {
      for (const r of rules) if (startsWord(e.title, r.match)) add(kName, r.item, e.title);
      const p = plain(e.note);
      if (kitaCfg.notes !== false && p && p.length <= 40) add(kName, p, e.title);
    }
    if (wetMorning && kitaCfg.rain) add(kName, kitaCfg.rain, 'Regen am Morgen');
    for (const d of kitaCfg.daily || []) add(kName, d, 'jeden KiTa-Tag');
  }
  return out;
}

/** Vorhersage eines Tages: Stunden, Regen am Morgen (6–10 Uhr), deutlicher Regen (6–18 Uhr) und ein Satz dazu. */
function dayForecast(hourly, day, minMm = 1) {
  const hrs = normHourly(hourly).map((h) => ({ ...h, d: new Date(h.t) })).filter((h) => +startOfDay(h.d) === +startOfDay(day)).map((h) => ({ ...h, h: h.d.getHours() }));
  const active = hrs.filter((h) => h.h >= 6 && h.h <= 20);
  const wet = active.filter(isWet);
  let text = '';
  if (active.length && !wet.length) text = active[active.length - 1].h >= 18 ? 'Bleibt trocken' : 'Erst mal trocken';
  else if (wet.length) {
    const word = precipWord(wet[0].cond);
    const dry = active.find((h) => h.h > wet[0].h && !isWet(h));
    if (wet[0].h <= 7) {
      const again = dry && active.some((h) => h.h > dry.h && isWet(h));
      text = !dry ? `${word} hält an` : again ? `${word} bis ${dry.h} Uhr, später wieder` : `${word} bis ${dry.h} Uhr, danach trocken`;
    } else text = `Trocken, ab ${wet[0].h} Uhr ${word}`;
  }
  return {
    hours: hrs, text,
    wetMorning: active.some((h) => h.h <= 9 && isWet(h)),
    gear: active.some((h) => h.h <= 18 && (h.mm >= minMm || ['pouring', 'hail', 'lightning-rainy'].includes(h.cond) || (h.prob != null && h.prob >= 80 && h.mm >= 0.5))),
    /** Wert der Stunde h oder der nächstgelegenen (höchstens 2 Stunden entfernt). */
    at: (h) => hrs.filter((x) => Math.abs(x.h - h) <= 2).sort((a, b) => Math.abs(a.h - h) - Math.abs(b.h - h))[0] || null,
  };
}

// ---------- Haus-Check ----------

const DEAD = [undefined, null, '', 'unavailable', 'unknown'];
const ACTIVE_OP = ['run', 'running', 'pause', 'delayedstart', 'actionrequired', 'aborting', 'preheating'];
const opState = (states, id) => { const s = id && states[id]; return s && !DEAD.includes(s.state) ? String(s.state).toLowerCase().replace(/_/g, '').split('.').pop() : null; };
const isRunning = (op) => ACTIVE_OP.includes(op);

/** Zustand eines Eintrags: open (offen/an), ok (zu/aus) oder none (kein Signal). Ein fehlendes Signal gilt nie als ok. */
function itemState(kind, x, states) {
  const s = states[x.entity];
  if (kind === 'device') {
    const op = opState(states, x.operation);
    if (op) return isRunning(op) ? 'open' : 'ok';
  }
  if (!s || DEAD.includes(s.state)) return 'none';
  if (kind === 'cover') {
    const p = s.attributes && num(s.attributes.current_position);
    if (p != null) return p <= 5 ? 'ok' : 'open';
    return s.state === 'closed' ? 'ok' : 'open';
  }
  if (['off', 'closed', 'locked'].includes(s.state)) return 'ok';
  return 'open';
}

/**
 * Alles prüfen. Ergebnis: { open, ok, none, blocked, lights, covers }
 * covers/lights = Entitäten, die „Gute Nacht“ schalten würde. Ein Rollo mit `door` bleibt oben,
 * solange diese Tür nicht nachweislich zu ist, damit niemand ausgesperrt wird (blocked).
 */
function houseCheck(house, states) {
  const out = { open: [], ok: [], none: [], blocked: [], lights: [], covers: [] };
  const put = (kind, list) => (list || []).map((x) => {
    const st = states[x.entity];
    const r = { kind, idle: kind === 'device' && !!st && st.state === 'on', name: x.name || (st && st.attributes && st.attributes.friendly_name) || x.entity, entity: x.entity, door: x.door, state: itemState(kind, x, states), since: st && st.last_changed ? new Date(st.last_changed) : null };
    out[r.state].push(r);
    return r;
  });
  put('opening', house.openings);
  for (const r of put('cover', house.covers)) {
    if (r.state !== 'open') continue;
    if (r.door && itemState('opening', { entity: r.door }, states) !== 'ok') out.blocked.push(r); else out.covers.push(r.entity);
  }
  for (const r of put('light', house.lights)) if (r.state === 'open') out.lights.push(r.entity);
  put('device', house.devices);
  return out;
}

/** Gerät mit Laufzeit (Home Connect): { phase: run|done|off|none, progress, finish }. */
function applianceState(a, states, now) {
  const op = opState(states, a.operation);
  const s = a.finish && states[a.finish]; const fin = s && !DEAD.includes(s.state) ? new Date(s.state) : null;
  const finish = fin && !Number.isNaN(+fin) ? fin : null;
  const pr = a.progress && states[a.progress] ? num(states[a.progress].state) : null;
  if (!op) return { phase: 'none', progress: 0, finish: null };
  if (isRunning(op)) return { phase: 'run', op, progress: pr ?? 0, finish, left: finish ? Math.max(0, Math.round((finish - now) / 60000)) : null };
  if (op === 'finished') return { phase: 'done', progress: 100, finish: finish && finish <= now ? finish : new Date(states[a.operation].last_changed) };
  return { phase: 'off', progress: 0, finish: null };
}

/** Speicher: Ladestand und ein Satz. Leistung in W oder kW, minus = entlädt. Die Notstromreserve zählt nicht mit. */
function batteryInfo(b, states, now) {
  const soc = states[b.soc] ? num(states[b.soc].state) : null;
  if (soc == null) return null;
  const p = states[b.power]; let kw = p ? num(p.state) : null;
  if (kw != null) { if (String((p.attributes || {}).unit_of_measurement || 'W').toLowerCase() === 'w') kw /= 1000; if (b.invert) kw = -kw; }
  const reserve = Number(b.reserve) || 0;
  const kwText = (v) => `${Math.abs(v).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kW`;
  let text = '';
  if (reserve && soc <= reserve) text = `Notstromreserve (${reserve} %) erreicht`;
  else if (kw != null && kw >= 0.05) text = `lädt mit ${kwText(kw)}`;
  else if (kw != null && kw <= -0.05) {
    const h = b.capacity ? ((soc - reserve) / 100) * b.capacity / -kw : null;
    if (h == null) text = `gibt ${kwText(kw)} ab`;
    else if (h >= 14) text = 'reicht bis morgen früh';
    else text = `reicht so bis etwa ${hhmm(new Date(Math.round((+now + h * 3600000) / 900000) * 900000))}`;
  } else if (kw != null) text = 'ruht gerade';
  return { soc, text };
}

// ---------- Ins Bett ----------

/**
 * Wer als Nächstes ins Bett muss: [{ name, time, left }] nach Uhrzeit, left in Minuten (0 oder kleiner = jetzt).
 * Sichtbar ab 3 Stunden vorher bis 20 Minuten danach. free: morgen ist frei, dann gilt die Zeit `free`.
 */
function bedtimes(list, now, free) {
  return list.map((b) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String((free && b.free) || b.time || ''));
    if (!m) return null;
    const t = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(m[1]), Number(m[2]));
    return { name: b.name || '', time: t, left: Math.ceil((t - now) / 60000) };
  }).filter((b) => b && b.left <= 180 && b.left > -20).sort((a, b) => a.time - b.time);
}

// ---------- Ungewöhnlich ----------

/**
 * Hinweise aus Home Assistant: jeder binary_sensor mit dem Attribut `ungewoehnlich: true`, der an ist.
 * So erscheint ein neuer Hinweis ohne Änderung an der Karte. only = Liste von Entitäten statt der Suche.
 * Ergebnis: [{ key, title, sub, cls, icon, link, sources, urgent }], Dringendes zuerst, dann das Neueste.
 */
function unusualHints(states, only) {
  const ids = Array.isArray(only) ? only : Object.keys(states).filter((id) => id.startsWith('binary_sensor.') && (states[id].attributes || {}).ungewoehnlich === true);
  return ids.map((id) => [id, states[id]]).filter(([, s]) => s && s.state === 'on').map(([id, s]) => {
    const a = s.attributes || {}; const urgent = a.stufe === 'dringend';
    return {
      key: a.hinweis || '', title: a.titel || a.friendly_name || id, sub: a.text || '', cls: urgent ? 'b' : a.stufe === 'klingel' ? 'ring' : 'y', icon: a.symbol || '',
      link: typeof a.link === 'string' && /^\/(?!\/)/.test(a.link) ? a.link : '', sources: Array.isArray(a.quelle) ? a.quelle : [], urgent, at: +new Date(s.last_changed) || 0,
    };
  }).sort((x, y) => (y.urgent - x.urgent) || (y.at - x.at));
}

// Sonnenprognose und Startfenster, übernommen aus ha-energy-card (gleiche Rechnung, gleiche Empfehlung).

const HOUR = 3600000;
const SLOT = HOUR / 2; // Raster für Empfehlungen
const RAD = Math.PI / 180;
const hourStart = (t) => new Date(t).setMinutes(0, 0, 0);
const dayStart = (t, add = 0) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + add).getTime();
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Sonnenstand in Grad (Näherung, auf etwa 0,1° genau). */
function sunAt(t, lat, lon) {
  const n = t / 86400000 - 10957.5;
  const g = (357.528 + 0.9856003 * n) * RAD;
  const l = (280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = 23.44 * RAD;
  const dec = Math.asin(Math.sin(e) * Math.sin(l));
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
  const h = ((18.697374558 + 24.06570982441908 * n) * 15 + lon) * RAD - ra;
  const f = lat * RAD;
  const el = Math.asin(Math.sin(f) * Math.sin(dec) + Math.cos(f) * Math.cos(dec) * Math.cos(h));
  const az = Math.atan2(-Math.sin(h), Math.tan(dec) * Math.cos(f) - Math.sin(f) * Math.cos(h));
  return { az: (az / RAD + 360) % 360, el: el / RAD };
}

/** Wie direkt die Sonne auf eine Dachseite scheint: 0 (gar nicht) bis 1 (senkrecht). */
function facing(sun, azimuth, tilt) {
  if (sun.el <= 0) return 0;
  const e = sun.el * RAD;
  const t = tilt * RAD;
  return Math.max(0, Math.cos(t) * Math.sin(e) + Math.sin(t) * Math.cos(e) * Math.cos((sun.az - azimuth) * RAD));
}

/** Leistung einer Dachseite bei klarem Himmel, in kW. */
function clearSky(sun, face) {
  if (sun.el <= 0) return 0;
  const s = Math.sin(sun.el * RAD);
  const mass = 1 / (s + 0.50572 * (sun.el + 6.07995) ** -1.6364);
  const beam = 1.353 * 0.7 ** (mass ** 0.678);
  const diffuse = 0.12 * beam * (0.4 + s);
  return face.kwp * 0.85 * (beam * facing(sun, face.azimuth, face.tilt) + diffuse);
}

const CLOUDS = { sunny: 5, 'clear-night': 5, windy: 20, partlycloudy: 45, 'windy-variant': 60, cloudy: 90, fog: 95, hail: 95, rainy: 95, pouring: 100, snowy: 100, 'snowy-rainy': 100, lightning: 95, 'lightning-rainy': 100, exceptional: 70 };

/** Antwort von energy/solar_forecast; mehrere Anlagen werden addiert. */
function fromEnergy(res) {
  const out = new Map();
  for (const one of Object.values(res || {})) {
    for (const [iso, wh] of Object.entries((one && one.wh_hours) || {})) {
      const t = Date.parse(iso);
      if (!Number.isFinite(t) || !(wh >= 0)) continue;
      const h = hourStart(t);
      out.set(h, (out.get(h) || 0) + wh / 1000);
    }
  }
  return out.size ? out : null;
}

/** Eigene Schätzung für heute und morgen aus Dach, Sonnenstand und der stündlichen Bewölkung. */
function fromWeather(list, roof, lat, lon, now) {
  if (!roof.length || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const known = [];
  for (const e of list || []) {
    const t = Date.parse(e.datetime);
    const c = Number.isFinite(e.cloud_coverage) ? e.cloud_coverage : CLOUDS[e.condition];
    if (Number.isFinite(t) && c !== undefined) known.push([t, c]);
  }
  if (!known.length) return null;
  const out = new Map();
  for (let h = dayStart(now); h < dayStart(now, 2); h += HOUR) {
    const near = known.reduce((a, b) => (Math.abs(b[0] - h) < Math.abs(a[0] - h) ? b : a));
    // Zu weit weg vom Wetterbericht (mehr als 12 Stunden): lieber keine Zahl als eine erfundene
    if (Math.abs(near[0] - h) > 12 * HOUR && h > now) continue;
    let sum = 0;
    for (const m of [10, 30, 50]) for (const f of roof) sum += clearSky(sunAt(h + m * 60000, lat, lon), f) / 3;
    out.set(h, sum * (1 - 0.75 * (clamp(near[1], 0, 100) / 100) ** 3.4));
  }
  return out;
}

/** Adresse der Strahlungsprognose; der Ort ist auf etwa einen Kilometer gerundet, feiner rechnet das Wettermodell nicht. */
const openMeteoUrl = (lat, lon) => `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&hourly=direct_normal_irradiance,diffuse_radiation,shortwave_radiation&past_days=1&forecast_days=3&timeformat=unixtime`;

/** Ertrag aus der Strahlung (W/m²) von Open-Meteo: direkte Sonne je Dachseite, dazu Himmelslicht und Bodenreflexion. */
function fromRadiation(json, roof, lat, lon, now) {
  const r = json && json.hourly;
  if (!roof.length || !Number.isFinite(lat) || !Number.isFinite(lon) || !r || !Array.isArray(r.time)) return null;
  const out = new Map();
  r.time.forEach((s, i) => {
    const h = hourStart(s * 1000 - HOUR); // Die Werte sind Mittel der Stunde davor
    const [direct, diffuse, global] = [r.direct_normal_irradiance, r.diffuse_radiation, r.shortwave_radiation].map((a) => (a || [])[i]);
    if (h < dayStart(now) || h >= dayStart(now, 2) || ![direct, diffuse, global].every(Number.isFinite)) return;
    let sum = 0;
    for (const f of roof) {
      const up = Math.cos(f.tilt * RAD);
      const beam = [10, 30, 50].reduce((a, m) => a + facing(sunAt(h + m * 60000, lat, lon), f.azimuth, f.tilt) / 3, 0);
      sum += (f.kwp * 0.85 * (direct * beam + (diffuse * (1 + up)) / 2 + (global * 0.2 * (1 - up)) / 2)) / 1000;
    }
    out.set(h, sum);
  });
  return out.size ? out : null;
}

/**
 * Ist eine fremde Prognose glaubwürdig? Unter 3 % des klaren Himmels bleibt selbst ein trüber Wintertag nicht;
 * dann ist sie falsch eingerichtet, zum Beispiel mit 15 statt 15000 Watt.
 */
function plausible(map, roof, lat, lon, now) {
  if (!roof.length || !Number.isFinite(lat) || !Number.isFinite(lon)) return true;
  let clear = 0;
  let got = 0;
  for (let h = dayStart(now); h < dayStart(now, 2); h += HOUR) {
    if (!map.has(h)) continue;
    got += map.get(h);
    for (const f of roof) clear += clearSky(sunAt(h + HOUR / 2, lat, lon), f);
  }
  return clear > 0 && got >= 0.03 * clear;
}

const ms = (v) => (typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v));

/** Üblicher Verbrauch je Tagesstunde (kW): Median der letzten Tage; ohne Daten 0,6 kW. */
function profile(rows) {
  const by = Array.from({ length: 24 }, () => []);
  for (const r of rows || []) if (Number.isFinite(r.mean)) by[new Date(ms(r.start)).getHours()].push(Math.abs(r.mean));
  const med = (a) => (a.sort((x, y) => x - y), a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2);
  const all = by.flat();
  const base = all.length ? med(all.slice()) : 0.6;
  return by.map((a) => (a.length ? med(a) : base));
}

/** Freie Sonnenleistung (kW) je halber Stunde eines Tages, ab jetzt. */
function slots(map, use, now, from, to, live) {
  const out = [];
  const start = Math.max(from, Math.floor(now / SLOT) * SLOT);
  for (let t = start; t < to; t += SLOT) {
    let v = Math.max(0, (map.get(hourStart(t)) || 0) - use[new Date(t).getHours()]);
    if (live !== null && live !== undefined && t <= now) v = Math.max(0, live);
    out.push({ t, free: v });
  }
  return out;
}

/** Startzeiten, bei denen mindestens 90 % des Bedarfs von der Sonne kommen; das erste zusammenhängende Fenster. */
function findWindow(list, need, hours, notBefore) {
  const n = Math.max(1, Math.round((hours * HOUR) / SLOT));
  let first = null;
  let last = null;
  for (let i = 0; i + n <= list.length; i += 1) {
    if (list[i].t < notBefore) continue;
    const got = list.slice(i, i + n).reduce((a, s) => a + Math.min(s.free, need), 0) / n;
    if (got >= 0.9 * need) {
      if (first === null) first = i;
      last = i;
    } else if (first !== null) break;
  }
  return first === null ? null : { first: list[first].t, last: list[last].t, i: first, n };
}

/** Nächstes Startfenster für ein Gerät: { day: 0 | 1, first } oder null, wenn die Sonne an beiden Tagen nicht reicht. */
function sunWindow(map, use, now, need = 1, hours = 2) {
  for (const day of [0, 1]) {
    const w = findWindow(slots(map, use, now, dayStart(now, day), dayStart(now, day + 1), null), need, hours, 0);
    if (w) return { day, first: Math.max(w.first, now) };
  }
  return null;
}


const VERSION = '0.2.1';
const DESIGN_W = 1280;
const DESIGN_H = 1024;
const STORE = 'ha-evening-card';

const DEFAULTS = {
  theme: 'auto', // light | dark | auto
  height: 'calc(100vh - var(--header-height, 56px))',
  weather: 'weather.forecast_home',
  warnings: 'auto', // NINA: 'auto' = selbst finden, Liste von binary_sensor.x, false = aus
  rain_hint: 'Schirm, Jacke, Matschhose',
  rain_min_mm: 1,
  frost_below: 0, // unter dieser Temperatur zur Abfahrt: Scheiben kratzen; false = aus
  frost_minutes: 5, // so viel früher losfahren
  waste_calendar: '',
  waste_done: '', // Helfer input_datetime (nur Datum): Abholdatum, dessen Tonnen schon draußen stehen, gilt dann auf allen Geräten
  waste: [], // [{ entity, name }]
  route: null, // wie in ha-start2-card: { buffer, variants: [{ name, stops: [...] }] }
  school: null, // { name, lessons, dates, daily: [], notes: true }
  kita: null, // { name, calendar, hide: [], routine: true, daily: [], rain: 'Matschhose', notes: true }
  packing: [{ match: 'Sport', item: 'Turnbeutel' }, { match: 'Schwimm', item: 'Schwimmsachen' }],
  family: [], // [{ entity, name }]
  house: {}, // { openings, covers, lights, devices }
  unusual: 'auto', // „Ungewöhnlich“: 'auto' = binary_sensor mit Attribut ungewoehnlich: true, Liste von Entitäten, false = aus
  unusual_mute: 'script.ungewoehnlich_ruhe', // Knopf „Heute Ruhe“, bekommt { hinweis }; false = kein Knopf
  good_night: true, // Knopf „Gute Nacht“
  night_action: '', // zusätzlich ausführen, z. B. scene.gute_nacht oder script.gute_nacht
  batteries: [], // [{ entity, name, charging }]
  battery_min: 40, // darunter steht das Gerät unter „Über Nacht laden“
  shopping: 'auto', // todo.x, 'auto' = selbst suchen, false = aus
  bedtime: [], // [{ name, time: '19:30', free: '20:30' }] – free gilt, wenn morgen keine Schule ist
  appliances: [], // [{ name, operation, progress, finish, sun: true }] – sun: jetzt starten oder auf die Sonne warten?
  sun: null, // { roof: [{ azimuth, tilt, kwp }], house: sensor.x, need: 1, hours: 2 }
  battery: null, // { soc, power, capacity, reserve, invert }
  links: {}, // { weather, house, calendar, kitchen, energy }: Pfade zum Antippen
};
const LISTS = ['waste', 'packing', 'family', 'batteries', 'bedtime', 'appliances'];

const svg = (d) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  bin: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v5M14 11v5"/>',
  moon: '<path d="M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z"/>',
  check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  done: '<circle cx="12" cy="12" r="9"/><path d="m8 12.300 2.800 2.800L16 9.800"/>',
  warn: '<path d="M12 4 2.500 20h19zM12 10v4M12 17h.01"/>',
  opening: '<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M15 12h.01"/>',
  cover: '<path d="M4 4h16M6 4v16M18 4v16M6 8h12M6 12h12M4 20h16"/>',
  light: '<path d="M9 18h6M10 21h4M8.500 15c-1.500-1.200-2.500-3-2.500-5a6 6 0 0 1 12 0c0 2-1 3.800-2.500 5z"/>',
  device: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 8h16M8 5.500h.01M11 5.500h.01M8 12h8v5H8z"/>',
  garage: '<path d="M3 20V9l9-5 9 5v11M7 20v-8h10v8M7 15h10M7 18h10"/>',
  strom: '<path d="M13 3 5 14h6l-1 7 8-11h-6z"/>',
  klingel: '<path d="M6 17V11a6 6 0 0 1 12 0v6l1.500 2h-15zM10 21.500h4"/>',
  bewegung: '<circle cx="13" cy="4.500" r="1.800"/><path d="M7 21l3.500-6L8 12l1.500-4.500L13 8l2 3 3 1M10.500 15l3 2 1 4M9.500 7.500 6 10v3"/>',
  herd: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.500" cy="9" r="2"/><circle cx="15.500" cy="9" r="2"/><circle cx="8.500" cy="15" r="2"/><circle cx="15.500" cy="15" r="2"/>',
  tuer: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M12 4v16M9 11v2M15 11v2"/>',
  none: '<path d="M5 12.500a10 10 0 0 1 14 0M8.500 16a5 5 0 0 1 7 0M12 19.500h.01M4 4l16 16"/>',
};
const ic = (n) => svg(ICON[n]);

const STYLE = `
:host{display:block;position:relative;overflow:hidden;box-sizing:border-box;font-family:Inter,Roboto,system-ui,sans-serif;background:var(--bg);
  --bg:#F2F4F6;--card:#FFFFFF;--inner:#EEF1F4;--line:#D9DFE5;--text:#16202A;--muted:#55626E;--border:#B5C0CA;
  --accent:#F2B544;--accent-soft:#FFF4D6;--accent-text:#8A5800;--good:#1E9E7A;--good-soft:rgba(30,158,122,.14);--good-text:#126B53;
  --warn:#C98A00;--bad:#D64545;--bad-soft:#FDE7E7;--bad-text:#B42F2F;
  --rain:#3D8FE6;--rain-text:#2A73C2;--sun:#F2B544;--moon:#B9C3CD;--cloud:#CBD3DB;--cloud-dark:#97A4B1;--snow:#FFFFFF;--on:#FFFFFF;--ring:#7C4DDB;--ring-soft:#EEE8FA}
:host([data-theme="dark"]){--bg:#0F1418;--card:#182028;--inner:#1F2933;--line:#26313B;--text:#E8EEF2;--muted:#9AA8B4;--border:#33414D;
  --accent-soft:#3A2F12;--accent-text:#F2B544;--good:#5FD4B1;--good-soft:rgba(95,212,177,.16);--good-text:#5FD4B1;--warn:#F2B544;--bad:#FF6B6B;--bad-soft:rgba(255,107,107,.16);--bad-text:#FF8A8A;
  --rain:#6CB6FF;--rain-text:#6CB6FF;--moon:#E8EEF2;--cloud:#8896A3;--cloud-dark:#5E6B77;--snow:#E8EEF2;--on:#0F1418;--ring:#B49CFF;--ring-soft:rgba(180,156,255,.16)}
*{box-sizing:border-box}
.stage{position:absolute;left:0;top:0;width:${DESIGN_W}px;height:${DESIGN_H}px;transform-origin:0 0;padding:16px;display:grid;gap:12px;
  grid-template-columns:480px 400px 344px;grid-template-rows:112px 744px 112px;background:var(--bg);color:var(--text);font-size:15px;line-height:1.35;font-variant-numeric:tabular-nums}
.card{background:var(--card);border-radius:12px;padding:18px 20px;display:flex;flex-direction:column;overflow:hidden;min-width:0;min-height:0}
svg.i{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none;display:block}
h2{font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--muted);margin:0 0 10px;display:flex;align-items:center;min-height:18px;white-space:nowrap;flex:none}
h2 .r{margin-left:auto;letter-spacing:0;text-transform:none;font-weight:600;font-size:13px}
.sp{margin-top:auto;padding-top:14px}
.tight{margin-bottom:2px}
.cut{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.op .two{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.25}
.mu{color:var(--muted)}
.hint{color:var(--bad-text);font-weight:600}
.y{background:var(--accent-soft);color:var(--accent-text)}
.g{background:var(--good-soft);color:var(--good-text)}
.b{background:var(--bad-soft);color:var(--bad-text)}
.ring{background:var(--ring-soft);color:var(--ring)}
.n{background:var(--inner);color:var(--muted)}
[data-go]{cursor:pointer}
button{font:inherit;color:inherit;text-align:left;border:0;background:none;padding:0;cursor:pointer}
button:active{opacity:.7}
/* Kopfkarte: überall gleich – 112 px, 64-px-Zeichen, Titel 30 px, Unterzeile 14 px, rechts ein Feld in --inner */
#top{grid-column:1/-1;flex-direction:row;align-items:center;gap:20px;padding:0 20px}
.sign{width:64px;height:64px;border-radius:14px;display:grid;place-items:center;flex:none}.sign svg{width:34px;height:34px}
.ttl{font-size:30px;font-weight:800;letter-spacing:-.5px;line-height:1.3}
.subl{font-size:14px;color:var(--muted);margin-top:4px}
.chips{display:flex;flex-direction:column;gap:6px;align-items:flex-end;flex:none;max-width:400px}
.chip{border-radius:99px;padding:9px 16px;font-weight:600;font-size:14px;display:flex;gap:8px;align-items:center;max-width:100%}.chip svg{width:18px;height:18px}
.field{height:80px;flex:none;background:var(--inner);border-radius:12px;padding:0 18px;display:flex;align-items:center;gap:18px}
.field .vr{width:1px;height:52px;background:var(--line)}.bed{font-size:16px;font-weight:600;line-height:1.35;white-space:nowrap}.bed.now{color:var(--accent-text);font-weight:700}
.field h2{font-size:11px;margin:0;min-height:0}.clock{font-size:30px;font-weight:800;line-height:1.05;margin-top:2px}
/* Morgen */
.go{display:flex;align-items:flex-end;gap:16px;margin-bottom:14px;flex:none}
.go b{font-size:76px;line-height:.86;letter-spacing:-2px;font-weight:700}.go b.w{white-space:nowrap;flex:none;font-size:48px;line-height:1;letter-spacing:-1px}
.go div{font-size:18px;font-weight:700;line-height:1.25;min-width:0}.go div span{display:block;font-size:14px;font-weight:500;color:var(--muted)}.go div .f{color:var(--accent-text);font-weight:700}
.tab{height:30px;padding:0 12px;border-radius:99px;border:1px solid var(--border);font-size:13px;font-weight:600;letter-spacing:0;text-transform:none;color:var(--text);margin-left:6px}
.tab.on{background:var(--text);border-color:var(--text);color:var(--card)}
.grid{display:grid;gap:8px;flex:none}
.cell{background:var(--inner);border-radius:8px;padding:6px 10px;font-weight:600;font-size:15px;min-width:0}
.cell span{display:block;font-size:12.5px;font-weight:500;color:var(--muted)}.cell b{font-size:18px;display:block}
.cell.y span{color:inherit}
.outbtn{flex:none;height:56px;padding:0 24px;border:0;border-radius:14px;background:var(--accent);color:#0F1418;font:inherit;font-size:18px;font-weight:700;white-space:nowrap;cursor:pointer}
.ck{display:flex;align-items:center;gap:12px;height:52px;border-radius:8px;padding:0 12px;line-height:1.25;background:var(--accent-soft);color:var(--text);min-width:0;width:100%;flex:none}
.ck>div{min-width:0}.ck b{font-size:16px;font-weight:700;display:block}.ck span{font-size:13px;color:var(--muted);display:block}
.ck i{width:24px;height:24px;border-radius:6px;border:2px solid var(--accent-text);flex:none;display:grid;place-items:center}
.ck.d{background:var(--inner)}.ck.d b{color:var(--muted)}.ck.d i{background:var(--good);border-color:var(--good);color:var(--on)}.ck i svg{width:16px;height:16px;stroke-width:3}
.row{display:flex;align-items:center;gap:14px;border-top:1px solid var(--line);height:42px;font-weight:600;font-size:16px;flex:none}
.row .w{width:66px;font-weight:700;flex:none}.row .p{margin-left:auto;color:var(--muted);font-size:14px;flex:none;max-width:120px}
.row.s{height:33px}
/* Haus-Check */
.op{border-radius:10px;padding:0 14px;height:84px;display:flex;align-items:center;gap:14px;margin-bottom:10px;flex:none}.op>svg{width:30px;height:30px}
.op div{color:var(--text);line-height:1.3;min-width:0}.op b{font-size:18px;display:block}.op div span{font-size:14px;color:var(--muted);display:block}
.btn{margin-left:auto;height:46px;padding:0 16px;border-radius:10px;border:1px solid var(--border);background:var(--card);color:var(--text);font-weight:700;font-size:15px;white-space:nowrap;flex:none}
.ok{display:flex;align-items:center;gap:14px;height:52px;border-top:1px solid var(--line);font-size:16px;font-weight:600;flex:none}.ok svg{color:var(--muted)}.ok span:last-child{margin-left:auto;color:var(--good-text);font-weight:700;flex:none}
.all{border-radius:10px;height:176px;display:flex;flex-direction:column;align-items:center;justify-content:center;margin-bottom:14px;flex:none}.all svg{width:64px;height:64px;margin-bottom:10px}.all b{font-size:26px}
.night{margin-top:auto;border-radius:12px;background:var(--text);color:var(--card);height:88px;display:flex;align-items:center;gap:18px;padding:0 22px;flex:none;width:100%}.night svg{width:36px;height:36px}
.night b{font-size:24px;display:block;line-height:1.2}.night span{font-size:14px;line-height:1.25;display:block}
.night.ask{background:var(--accent);color:#16202A}
/* Vorbereiten */
.wxr{display:flex;align-items:center;gap:12px;margin-bottom:12px;flex:none}.wxr b{font-size:44px;line-height:1;white-space:nowrap}.wxr div{font-weight:600;line-height:1.3}
.hrs{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;text-align:center;flex:none}.hrs div{background:var(--inner);border-radius:8px;padding:7px 0;font-size:13px;color:var(--muted)}.hrs b{display:block;font-size:17px;color:var(--text)}.hrs em{font-style:normal;font-weight:700}.hrs em.n1{color:var(--rain-text)}
.gear{font-weight:700;font-size:17px;margin-top:10px;flex:none}
.bat{display:grid;grid-template-columns:110px 1fr 46px;gap:12px;align-items:center;font-weight:600;height:32px;flex:none}.bat b{text-align:right}
.bar{height:8px;border-radius:4px;background:var(--inner);overflow:hidden}.bar i{display:block;height:100%;border-radius:4px}
/* Geräte */
#foot{grid-column:1/-1;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);padding:16px 0}
#foot>div{padding:0 20px;border-left:1px solid var(--line);min-width:0}#foot>div:first-child{border:0}
#foot .l{display:flex;align-items:baseline;gap:10px;margin-bottom:9px;font-weight:700;font-size:18px;height:27px}#foot .l .v{margin-left:auto;font-size:14px;font-weight:500;color:var(--muted);flex:none}#foot .l .v b{font-size:20px;color:var(--text)}
#foot .bar{height:12px;border-radius:6px}#foot p{font-size:14px;color:var(--muted);margin:8px 0 0}
`;

class HaEveningCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._cal = {}; this._sig = {}; this._timers = []; this._unsubs = []; this._variant = 0; this._night = '';
    this.shadowRoot.addEventListener('click', (ev) => this._onClick(ev));
  }

  static getStubConfig() { return {}; }

  getCardSize() { return 12; }

  setConfig(config) {
    if (config && typeof config !== 'object') throw new Error('Ungültige Konfiguration');
    const c = { ...DEFAULTS, ...(config || {}) };
    for (const k of LISTS) if (!Array.isArray(c[k])) throw new Error(`"${k}" muss eine Liste sein`);
    if (c.route) {
      if (!Array.isArray(c.route.variants) || !c.route.variants.length) throw new Error('"route.variants" muss eine Liste mit mindestens einem Eintrag sein');
      for (const v of c.route.variants) if (!Array.isArray(v.stops) || v.stops.length < 2) throw new Error('Jede Routen-Variante braucht mindestens zwei Halte unter "stops"');
    }
    for (const k of ['school', 'kita', 'battery', 'house', 'links', 'sun']) if (c[k] && (typeof c[k] !== 'object' || Array.isArray(c[k]))) throw new Error(`"${k}" muss ein Block sein`);
    if (c.unusual !== 'auto' && c.unusual !== false && !Array.isArray(c.unusual)) throw new Error('"unusual" muss auto, false oder eine Liste sein');
    c.house = { ...(c.house || {}) }; c.links = c.links || {};
    for (const k of ['openings', 'covers', 'lights', 'devices']) {
      if (c.house[k] !== undefined && !Array.isArray(c.house[k])) throw new Error(`"house.${k}" muss eine Liste sein`);
      c.house[k] = (c.house[k] || []).map((x) => (typeof x === 'string' ? { entity: x } : x));
    }
    c.family = c.family.map((f) => (typeof f === 'string' ? { entity: f } : f));
    c.batteries = c.batteries.map((f) => (typeof f === 'string' ? { entity: f } : f));
    this._config = c; this._built = false; this._sig = {};
    this._variant = Number(this._read('variant')) || 0;
    if (!c.route || this._variant >= c.route.variants.length) this._variant = 0;
    if (this._hass) this._update();
    if (this._started) this._loadAll();
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (!this._config) return;
    this._update();
    if (first && this.isConnected) this._start(); else this._watchShopping();
  }

  connectedCallback() {
    if (typeof ResizeObserver !== 'undefined' && !this._ro) { this._ro = new ResizeObserver(() => this._fit()); this._ro.observe(this); }
    if (this._hass && this._config) this._start();
  }

  disconnectedCallback() {
    this._timers.forEach(clearInterval); this._timers = []; clearTimeout(this._nightTimer); this._night = '';
    this._unsubs.forEach((p) => p.then((u) => u && u()).catch(() => {})); this._unsubs = [];
    if (this._ro) { this._ro.disconnect(); this._ro = null; }
    this._started = false;
  }

  _start() {
    if (this._started) return;
    this._started = true;
    this._timers.push(setInterval(() => this._tick(), 10000), setInterval(() => this._loadAll(), 5 * 60000), setInterval(() => this._loadSun(), 30 * 60000));
    this._loadAll(); this._subscribeForecast(); this._loadSun(); this._fit();
  }

  _tick() {
    const day = +targetDay(new Date());
    if (this._loadedDay && this._loadedDay !== day) this._loadAll();
    this._renderAll();
  }

  _fit() {
    const stage = this.shadowRoot.querySelector('.stage');
    const w = this.clientWidth; const h = this.clientHeight;
    if (!stage || !w || !h) return;
    const k = Math.min(w / DESIGN_W, h / DESIGN_H);
    stage.style.transform = `translate(${Math.max(0, (w - DESIGN_W * k) / 2)}px, ${Math.max(0, (h - DESIGN_H * k) / 2)}px) scale(${k})`;
  }

  // ---------- Merken (nur auf diesem Gerät) ----------

  _read(k) { try { return localStorage.getItem(`${STORE}.${k}`); } catch (err) { return null; } }

  _write(k, v) { try { localStorage.setItem(`${STORE}.${k}`, v); } catch (err) { /* ohne Merken weiter */ } }

  /** Abgehaktes gilt nur für den einen Morgen; am nächsten Abend beginnt die Liste leer. */
  _done() {
    const day = +targetDay(new Date());
    if (!this._doneSet || this._doneDay !== day) {
      let s = null; try { s = JSON.parse(this._read('done')); } catch (err) { /* leer */ }
      this._doneSet = new Set(s && s.day === day && Array.isArray(s.keys) ? s.keys : []); this._doneDay = day;
    }
    const w = this._wasteHelper();
    if (w) { if (String(w.state).slice(0, 10) === isoDate(new Date(day))) this._doneSet.add('waste'); else this._doneSet.delete('waste'); }
    return this._doneSet;
  }

  /** Helfer „Müll draußen“ (input_datetime), falls eingetragen und vorhanden; sonst gilt das Häkchen nur auf diesem Gerät. */
  _wasteHelper() { const s = this._state(this._config.waste_done); return s && s.state !== 'unavailable' ? s : null; }

  _toggle(key) {
    const d = this._done();
    if (key === 'waste' && this._wasteHelper()) {
      const date = isoDate(addDays(new Date(this._doneDay), d.has('waste') ? -2 : 0)); // zurücknehmen = altes Datum
      Promise.resolve(this._hass.callService('input_datetime', 'set_datetime', { entity_id: this._config.waste_done, date }))
        .then(() => { this._wasteFail = false; }, () => { this._wasteFail = true; }).then(() => this._renderAll());
      return; // neu gezeichnet wird, sobald Home Assistant den Helfer meldet
    }
    if (d.has(key)) d.delete(key); else d.add(key);
    this._write('done', JSON.stringify({ day: this._doneDay, keys: [...d] }));
    this._renderAll();
  }

  // ---------- Daten ----------

  _state(id) { return id && this._hass ? this._hass.states[id] : undefined; }

  _number(id) { const s = this._state(id); return !s || BAD_STATES.includes(s.state) ? null : num(s.state); }

  async _fetchCal(entity, from, to, meta = {}) {
    const hass = this._hass;
    if (!hass.states[entity]) return 'missing';
    try {
      const raw = await hass.callApi('GET', `calendars/${entity}?start=${encodeURIComponent(from.toISOString())}&end=${encodeURIComponent(to.toISOString())}`);
      return (raw || []).map((e) => { const x = parseEvent(e, meta); return x && { ...x, note: e.description || '' }; }).filter(Boolean);
    } catch (err) { return 'error'; }
  }

  async _loadAll() {
    const c = this._config; const hass = this._hass;
    if (!hass) return;
    const day = targetDay(new Date()); this._loadedDay = +day;
    const to = addDays(day, 28); const cal = {}; const jobs = [];
    const load = (key, entity, end = to) => { if (entity) jobs.push(this._fetchCal(entity, day, end).then((r) => { cal[key] = r; })); };
    load('waste', c.waste_calendar, addDays(day, 1));
    if (c.school) { load('lessons', c.school.lessons); load('dates', c.school.dates); }
    if (c.kita) load('kita', c.kita.calendar);
    jobs.push(Promise.all(c.family.map((f) => this._fetchCal(f.entity, day, addDays(day, 7), { name: f.name }).then((r) => ({ f, r })))).then((all) => {
      cal.family = all.flatMap((x) => (Array.isArray(x.r) ? x.r : []));
      cal.familyFailed = all.filter((x) => !Array.isArray(x.r)).map((x) => x.f.name || x.f.entity);
    }));
    jobs.push(this._loadShopping());
    await Promise.all(jobs);
    if (this._config !== c) return; // inzwischen neu konfiguriert
    this._cal = cal;
    this._renderAll();
  }

  _shoppingEntity() {
    const c = this._config; const hass = this._hass;
    if (!c.shopping || !hass) return '';
    if (c.shopping !== 'auto') return c.shopping;
    const ids = Object.keys(hass.states).filter((id) => id.startsWith('todo.')); const reg = hass.entities || {};
    return ids.find((id) => reg[id] && reg[id].platform === 'bring')
      || ids.find((id) => /einkauf|bring|shopping/i.test(`${id} ${hass.states[id].attributes.friendly_name || ''}`)) || '';
  }

  _loadShopping() {
    const ent = this._shoppingEntity();
    if (!this._state(ent) || !this._hass.callWS) return Promise.resolve();
    return this._hass.callWS({ type: 'todo/item/list', entity_id: ent })
      .then((r) => { this._shop = (r && r.items ? r.items : []).filter((i) => i.status !== 'completed').map((i) => i.summary); })
      .catch(() => { this._shop = 'error'; });
  }

  _watchShopping() {
    const s = this._state(this._shoppingEntity()); const sig = s ? s.state : '';
    if (sig === this._shopSig) return;
    const had = this._shopSig !== undefined; this._shopSig = sig;
    if (had) this._loadShopping().then(() => this._renderAll());
  }

  _subscribeForecast() {
    const c = this._config; const hass = this._hass;
    if (!hass.connection || !this._state(c.weather)) return;
    try {
      const p = hass.connection.subscribeMessage((msg) => { this._hourly = msg.forecast || []; this._renderAll(); if (!this._sunMap) this._loadSun(); },
        { type: 'weather/subscribe_forecast', forecast_type: 'hourly', entity_id: c.weather });
      p.catch(() => {}); this._unsubs.push(p);
    } catch (err) { /* ohne Vorhersage weiter */ }
  }

  // ---------- Sonne für die Spülmaschine ----------

  /** Reihenfolge wie in ha-energy-card: Energie-Dashboard, Strahlung von Open-Meteo, Bewölkung der Wetter-Entität. */
  async _loadSun() {
    const c = this._config; const hass = this._hass; const s = c && c.sun;
    if (!s || !hass || !hass.callWS || !c.appliances.some((a) => a.sun)) return;
    const roof = (Array.isArray(s.roof) ? s.roof : []).map((x) => ({ azimuth: Number(x.azimuth), tilt: Number(x.tilt ?? 30), kwp: Number(x.kwp ?? 1) }));
    const cfg = hass.config || {}; const lat = Number(cfg.latitude ?? NaN); const lon = Number(cfg.longitude ?? NaN); const now = Date.now();
    const sources = [
      async () => { const m = fromEnergy(await hass.callWS({ type: 'energy/solar_forecast' })); return m && plausible(m, roof, lat, lon, now) ? m : null; },
      async () => {
        if (!roof.length || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 20000);
        try { const res = await fetch(openMeteoUrl(lat, lon), { signal: ctrl.signal }); return res.ok ? fromRadiation(await res.json(), roof, lat, lon, now) : null; } finally { clearTimeout(timer); }
      },
      async () => fromWeather(this._hourly, roof, lat, lon, now),
    ];
    let map = null;
    for (const get of sources) { try { map = await get(); } catch (err) { /* nächste Quelle */ } if (map) break; }
    if (map) this._sunMap = { map, at: now };
    if (s.house && (!this._use || now - this._useAt > 6 * HOUR)) {
      try {
        const rows = await hass.callWS({ type: 'recorder/statistics_during_period', start_time: new Date(dayStart(now, -14)).toISOString(), statistic_ids: [s.house], period: 'hour', types: ['mean'], units: { power: 'kW' } });
        this._use = profile(rows && rows[s.house]); this._useAt = now;
      } catch (err) { /* üblicher Verbrauch geschätzt */ }
    }
    this._renderAll();
  }

  /** Ein Satz für ein Gerät, das nicht läuft: [Angabe rechts, Text darunter] oder null ohne Prognose. */
  _sunAdvice(now) {
    const f = this._sunMap; const s = this._config.sun;
    if (!f || +now - f.at > 6 * HOUR) return null;
    // Ohne Stunden für den nächsten Tag nichts behaupten.
    if (![...f.map.keys()].some((t) => t >= dayStart(+now, 1) + 9 * HOUR)) return null;
    const w = sunWindow(f.map, this._use || profile([]), +now, Number(s.need) || 1, Number(s.hours) || 2);
    if (!w) return ['<b>jetzt</b>', 'morgen reicht die Sonne nicht'];
    if (w.first <= +now) return ['<b>jetzt</b>', 'die Sonne reicht gerade'];
    const h = new Date(w.first);
    return [`<b>${w.day ? 'morgen' : 'warten'}</b>`, `ab ${hhmm(h)} läuft sie mit eigener Sonne`];
  }

  _warnings() {
    const c = this._config; const hass = this._hass;
    if (!c.warnings) return [];
    const reg = hass.entities || {};
    const ids = Array.isArray(c.warnings) ? c.warnings
      : Object.keys(hass.states).filter((id) => id.startsWith('binary_sensor.') && ((reg[id] && reg[id].platform === 'nina') || /(^|_)(nina|warnung|warning)_\d+$/.test(id.split('.')[1])));
    const LEVEL = { extreme: 4, severe: 3, moderate: 2, minor: 1 };
    const sibling = (id, keys) => {
      const dev = reg[id] && reg[id].device_id;
      const hit = dev && Object.keys(reg).find((e) => e !== id && reg[e].device_id === dev && keys.some((k) => (reg[e].translation_key || '') === k || e.includes(k)));
      const s = hit && hass.states[hit];
      return s && !BAD_STATES.includes(s.state) ? s.state : undefined;
    };
    return ids.map((id) => {
      const s = hass.states[id];
      if (!s || s.state !== 'on') return null;
      const a = s.attributes || {};
      return { id, headline: a.headline || sibling(id, ['headline', 'uberschrift']) || a.friendly_name || 'Warnung', level: LEVEL[String(a.severity || sibling(id, ['severity', 'schwere']) || '').toLowerCase()] || 1 };
    }).filter(Boolean).sort((x, y) => y.level - x.level);
  }

  /** Alles für den nächsten Morgen aus Kalendern, Route und Wetter. */
  _plan() {
    const c = this._config; const now = new Date(); const day = targetDay(now); const cal = this._cal;
    const p = { now, day, problems: [], loading: false };
    const read = (key, name) => {
      const v = cal[key];
      if (v === undefined) { p.loading = true; return []; }
      if (!Array.isArray(v)) { p.problems.push(`${name} ${v === 'missing' ? 'nicht gefunden' : 'nicht lesbar'}`); return null; }
      return v;
    };
    const lessons = c.school && c.school.lessons ? read('lessons', 'Stundenplan') : undefined;
    p.dates = c.school && c.school.dates ? read('dates', 'Schultermine') || [] : [];
    const kita = c.kita && c.kita.calendar ? read('kita', 'KiTa-Kalender') || [] : [];
    p.kitaDates = c.kita ? dropRoutine(kita, c.kita.hide, c.kita.routine !== false) : [];
    p.school = lessons ? schoolDay(lessons, day) : null;
    // Ohne lesbaren Stundenplan nie „frei“ behaupten; ohne eingetragenen Stundenplan zählt das Wochenende.
    p.free = lessons === undefined ? day.getDay() % 6 === 0 : lessons ? !p.school && !p.loading : false;
    if (p.free && lessons) for (let d = 1; d < 28 && !p.next; d++) p.next = schoolDay(lessons, addDays(day, d));
    p.kitaOpen = !!c.kita && !kitaClosed(kita, day) && !(p.loading);
    p.fc = dayForecast(this._hourly, day, Number(c.rain_min_mm) || 1);
    if (c.route && !p.free) {
      const v = c.route.variants[this._variant] || c.route.variants[0];
      const stops = v.stops.map((s) => ({ ...s, live: typeof s.travel === 'string' ? this._number(s.travel) : null }));
      const buffer = c.route.buffer != null ? Number(c.route.buffer) : 5;
      p.route = planRoute(stops, day, buffer);
      const at = p.route.depart && p.fc.at(p.route.depart.getHours());
      p.frost = c.frost_below !== false && !!at && at.temp != null && at.temp <= Number(c.frost_below);
      if (p.frost) p.route = planRoute(stops, day, buffer, Number(c.frost_minutes) || 0);
    }
    p.pack = packingList({
      lessons: p.school ? p.school.lessons : [], kita: eventsForDay(kita, day).filter((e) => p.kitaDates.includes(e) || c.packing.some((r) => e.title.toLowerCase().includes(String(r.match).toLowerCase()))),
      school: c.school || {}, kitaCfg: c.kita || {}, rules: c.packing, kitaOpen: p.kitaOpen, wetMorning: p.fc.wetMorning,
    });
    const allDay = (e, who) => ({ ...e, who: e.who || who });
    p.events = eventsForDay([...(cal.family || []), ...p.dates.map((e) => allDay(e, 'Schule')), ...p.kitaDates.map((e) => allDay(e, c.kita.name || 'KiTa'))], day);
    if ((cal.familyFailed || []).length) p.problems.push(`Kalender nicht lesbar: ${cal.familyFailed.join(', ')}`);
    p.waste = this._waste(day);
    if (c.waste_calendar && cal.waste !== undefined && !Array.isArray(cal.waste)) p.problems.push('Müllkalender nicht lesbar');
    p.low = c.batteries.map((b) => ({ name: b.name || b.entity, v: this._number(b.entity), charging: ['on', 'charging', 'full'].includes(String((this._state(b.charging) || {}).state).toLowerCase()) }))
      .filter((b) => b.v != null && b.v < Number(c.battery_min)).sort((a, b) => a.v - b.v);
    p.house = houseCheck(c.house, this._hass.states);
    p.unusual = c.unusual === false ? [] : unusualHints(this._hass.states, c.unusual);
    // Was schon als Hinweis dasteht, erscheint im Haus-Check nicht noch einmal
    const told = new Set(p.unusual.flatMap((x) => x.sources));
    p.house.open = p.house.open.filter((x) => !told.has(x.entity));
    p.hasHouse = ['openings', 'covers', 'lights', 'devices'].some((k) => c.house[k].length);
    p.done = this._done();
    p.packLeft = p.pack.filter((x) => !p.done.has(x.key)).length;
    p.wasteLeft = p.waste && !p.done.has('waste');
    p.lowLeft = p.low.filter((b) => !b.charging).length;
    return p;
  }

  /** Tonnen, die am Tag `day` abgeholt werden, als Text („Gelbe Tonne + Papier“), sonst ''. */
  _waste(day) {
    const now = new Date(); const names = [];
    if (Array.isArray(this._cal.waste)) for (const e of eventsForDay(this._cal.waste, day)) names.push(e.title);
    for (const w of this._config.waste) {
      const s = this._state(w.entity);
      if (s && !BAD_STATES.includes(s.state) && wasteDays(s.state, s.attributes, now) === dayDiff(day, now)) names.push(w.name || s.attributes.friendly_name || w.entity);
    }
    return [...new Set(names)].join(' + ');
  }

  // ---------- Aufbau ----------

  _update() {
    const c = this._config; const hass = this._hass;
    const dark = c.theme === 'dark' || (c.theme === 'auto' && hass.themes && hass.themes.darkMode);
    this.setAttribute('data-theme', dark ? 'dark' : 'light');
    if (!this._built) {
      this.style.height = c.height;
      this.shadowRoot.innerHTML = `<style>${STYLE}</style><div class="stage">${['top', 'morgen', 'haus', 'prep', 'foot'].map((id) => `<section class="card" id="${id}"></section>`).join('')}</div>`;
      this._built = true; this._fit();
    }
    this._renderAll();
  }

  _set(id, html) {
    if (this._sig[id] === html) return;
    this._sig[id] = html; this.shadowRoot.getElementById(id).innerHTML = html;
  }

  _renderAll() {
    if (!this._built || !this._hass) return;
    const p = this._plan();
    this._renderTop(p); this._renderMorning(p); this._renderHouse(p); this._renderPrep(p); this._renderFoot(p.now);
  }

  _go(name) { const v = this._config.links[name]; return v ? ` data-go="${esc(v)}"` : ''; }

  _check(key, title, why, done) {
    return `<button class="ck${done ? ' d' : ''}" data-check="${esc(key)}" role="checkbox" aria-checked="${done}"><i>${done ? ic('check') : ''}</i><div><b class="cut">${esc(title)}</b><span class="cut">${esc(why)}</span></div></button>`;
  }

  // ---------- Kopfkarte ----------

  _renderTop(p) {
    const n = this._groups(p.house).length + p.unusual.filter((x) => x.sources.length).length; const none = p.house.none.map((x) => x.name); const rest = [];
    if (p.wasteLeft) rest.push(p.waste);
    if (p.packLeft) rest.push(`${p.packLeft} ${p.packLeft === 1 ? 'Sache' : 'Sachen'} einpacken`);
    if (p.lowLeft) rest.push(`${p.lowLeft} ${p.lowLeft === 1 ? 'Gerät' : 'Geräte'} laden`);
    let cls = 'y'; let icon = 'moon'; let title; let sub = rest.length ? `Noch: ${rest.join(', ')}` : '';
    if (n) { title = n === 1 ? 'Im Haus ist noch eine Sache offen' : `Im Haus noch ${n} Dinge offen`; if (rest.length) sub = `Dazu: ${rest.join(', ')}`; }
    else if (none.length) { title = 'Haus-Check unvollständig'; sub = [`Kein Signal: ${none.join(', ')}`, ...rest].join(' · '); }
    else if (rest.length) title = p.hasHouse ? 'Das Haus ist zu' : 'Noch etwas vorzubereiten';
    else if (p.problems.length) title = 'Nicht alles prüfbar';
    else if (p.loading) { title = 'Guten Abend'; sub = 'Kalender werden geladen …'; }
    else { title = 'Alles fertig für die Nacht'; cls = 'g'; icon = 'done'; sub = p.free ? 'Morgen ist frei' : 'Haus, Taschen und Tonne sind erledigt'; }
    if (n && none.length) sub = [sub, `kein Signal: ${none.join(', ')}`].filter(Boolean).join(' · ');
    if (p.problems.length) sub = [sub, ...p.problems].filter(Boolean).join(' · ');
    // Tonnen gehen abends raus: Bis sie draußen stehen, führt der Müll die Kopfkarte an, alles andere rückt in die Unterzeile.
    let btn = '';
    if (p.wasteLeft) {
      title = `${esc(p.waste)} rausstellen`; icon = 'bin'; cls = 'y';
      const more = [n ? `${n} im Haus offen` : '', p.packLeft ? `${p.packLeft} einpacken` : '', p.lowLeft ? `${p.lowLeft} laden` : ''].filter(Boolean);
      sub = [this._wasteFail ? 'Speichern ging nicht, bitte noch einmal tippen' : `Abholung ${dayDiff(p.day, p.now) === 0 ? 'heute' : 'morgen'} früh`,
        none.length ? `kein Signal: ${none.join(', ')}` : '', more.length ? `Dazu: ${more.join(', ')}` : '', ...p.problems].filter(Boolean).join(' · ');
      btn = '<button class="outbtn" data-check="waste">Steht draußen</button>';
    }
    // Dringend Ungewöhnliches geht allem vor, der Müll-Knopf bleibt daneben stehen
    const u = p.unusual.find((x) => x.urgent);
    if (u) {
      title = esc(u.title); cls = 'b'; icon = ICON[u.icon] ? u.icon : 'warn';
      const more = [p.unusual.length > 1 ? `${p.unusual.length - 1} weitere Hinweise`.replace(/^1 weitere Hinweise/, '1 weiterer Hinweis') : '', p.wasteLeft ? `${p.waste} rausstellen` : ''].filter(Boolean);
      sub = [u.sub, ...more, p.wasteLeft && this._wasteFail ? 'Speichern ging nicht, bitte noch einmal tippen' : '', none.length ? `kein Signal: ${none.join(', ')}` : ''].filter(Boolean).join(' · ');
    } else if (p.unusual.length && cls === 'g') { title = 'Alles zu, aber etwas ist ungewöhnlich'; cls = 'y'; icon = 'warn'; sub = p.unusual.map((x) => x.title).join(' · '); }
    const w = this._warnings();
    const chips = w.slice(0, 2).map((x) => `<button class="chip ${x.level >= 3 ? 'b' : 'y'}" data-nina="${esc(x.id)}">${ic('warn')}<span class="cut">${esc(x.headline)}</span></button>`).join('');
    const beds = bedtimes(this._config.bedtime, p.now, p.free).slice(0, 2);
    const left = (m) => (m <= 0 ? 'jetzt' : m < 60 ? `in ${m} Min.` : `in ${Math.floor(m / 60)} Std.${m % 60 ? ` ${m % 60} Min.` : ''}`);
    const bed = beds.length ? `<div><h2>Ins Bett</h2>${beds.map((b) => `<div class="bed${b.left <= 15 ? ' now' : ''}"><b>${esc(b.name)}</b> ${left(b.left)}</div>`).join('')}</div><div class="vr"></div>` : '';
    this._set('top', `<div class="sign ${cls}">${ic(icon)}</div><div style="flex:1;min-width:0"><div class="ttl cut">${title}</div><div class="subl cut">${esc(sub)}</div></div>${btn}
<div class="chips">${chips}</div><div class="field">${bed}<div><h2>${WD_LONG[p.now.getDay()]}, ${ddmm(p.now)}</h2><div class="clock">${hhmm(p.now)}</div></div></div>`);
  }

  // ---------- Morgen ----------

  _renderMorning(p) {
    const c = this._config; const r = p.route; let h = ''; let used = 0;
    const word = dayDiff(p.day, p.now) === 0 ? 'Heute früh' : 'Morgen';
    const tabs = !p.free && c.route && c.route.variants.length > 1
      ? `<span class="r">${c.route.variants.map((v, i) => `<button class="tab${i === this._variant ? ' on' : ''}" data-variant="${i}">${esc(v.name || `Variante ${i + 1}`)}</button>`).join('')}</span>` : '';
    h += `<h2>${word} · ${WD[p.day.getDay()]} ${ddmm(p.day)}${tabs}</h2>`; used += tabs ? 40 : 28;
    if (p.free) {
      const nx = p.next && p.next.begin;
      h += `<div class="go"><b class="w">Keine Schule</b>${nx ? `<div>wieder ${WD[nx.getDay()]} ${ddmm(nx)}<span>${hhmm(nx)} Uhr</span></div>` : ''}</div>`; used += 62;
    } else if (r && r.depart) {
      h += `<div class="go"><b>${hhmm(r.depart)}</b><div>losfahren${p.frost ? '<span class="f">vorher Scheiben kratzen</span>' : ''}<span>${esc(r.anchor.name)} bis ${esc(r.anchor.arrive_by)}</span></div></div>
<div class="grid" style="grid-template-columns:repeat(${r.stops.length - 1},minmax(0,1fr))">${r.stops.slice(1).map((s) => `<div class="cell"><span class="cut">${esc([s.name, s.info].filter(Boolean).join(' · '))}</span><b>${s.eta ? hhmm(s.eta) : '–'}</b></div>`).join('')}</div>`; used += 79 + 56;
    } else if (r) { h += `<div class="hint">${r.reason === 'travel' ? 'Fahrzeit fehlt: usual in der Route eintragen' : 'Losfahrzeit fehlt: arrive_by in der Route eintragen'}</div>`; used += 24; }
    else if (p.school) { h += `<div class="go"><b>${hhmm(p.school.begin)}</b><div>Schulbeginn</div></div>`; used += 79; }

    const les = p.school ? mergeLessons(p.school.lessons) : [];
    const cols = les.length > 6 ? 4 : 3; const lesRows = Math.min(2, Math.ceil(les.length / cols));
    const lesH = les.length ? 34 + lesRows * 55 : 0;
    // Platz (708 px) von oben nach unten verteilen: Einpacken, Stundenplan, dann so viele Termine wie passen.
    const packRows = Math.min(3, Math.ceil(p.pack.length / 2));
    const packH = p.pack.length ? 34 + packRows * 60 : 0;
    if (p.pack.length) {
      const shown = [...p.pack].sort((a, b) => p.done.has(a.key) - p.done.has(b.key)).slice(0, 6);
      const more = p.pack.length - shown.length;
      h += `<h2 class="sp">Einpacken<span class="r">${p.packLeft ? `antippen, wenn drin${more > 0 ? ` · + ${more}` : ''}` : 'alles drin'}</span></h2>
<div class="grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">${(more > 0 ? shown : p.pack).map((x) => this._check(x.key, x.item, x.why, p.done.has(x.key))).join('')}</div>`;
    }
    if (les.length) {
      h += `<h2 class="sp">Stundenplan${c.school.name ? ` · ${esc(c.school.name)}` : ''}<span class="r">${hhmm(p.school.begin)} bis ${hhmm(p.school.end)}</span></h2>
<div class="grid" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">${les.slice(0, cols * 2).map((l) => `<div class="cell"><span>${l.from === l.to ? l.from : `${l.from}.–${l.to}`}. Stunde</span><div class="cut">${esc(l.title)}</div></div>`).join('')}</div>`;
    }
    const row = (w, e) => `<div class="row"><span class="w">${w}</span><span class="cut">${esc(e.title)}</span><span class="p cut">${esc(e.who)}</span></div>`;
    let fit = Math.floor((708 - used - packH - lesH - 34) / 42);
    // An freien Tagen ist Platz: Was kommt als Nächstes bei Schule und KiTa?
    const seen = new Set(p.events.map((e) => e.title));
    const soon = p.free ? [...p.dates.map((e) => ({ ...e, who: 'Schule' })), ...p.kitaDates.map((e) => ({ ...e, who: (c.kita && c.kita.name) || 'KiTa' }))]
      .filter((e) => e.start >= addDays(p.day, 1) && !seen.has(e.title)).sort((a, b) => a.start - b.start) : [];
    const max = Math.max(1, soon.length ? Math.min(fit, 6) : fit);
    const ev = p.events.slice(0, max);
    h += `<h2 class="sp tight">Termine${ev.length < p.events.length ? `<span class="r">+ ${p.events.length - ev.length} weitere</span>` : ''}</h2>
${ev.map((e) => row(e.allDay || e.start < p.day ? 'ganzt.' : hhmm(e.start), e)).join('') || `<div class="row mu">${p.loading ? 'lädt …' : p.problems.length ? 'nicht alle Kalender lesbar' : 'keine Termine'}</div>`}`;
    fit -= Math.max(1, ev.length) + 1;
    if (soon.length && fit > 0) h += `<h2 class="sp tight">Als Nächstes · Schule und KiTa</h2>${soon.slice(0, Math.min(fit, 6)).map((e) => row(ddmm(e.start), e)).join('')}`;
    if (p.free) h += '<div style="flex:1"></div>';
    this._set('morgen', h);
  }

  // ---------- Haus-Check ----------

  /** Offenes in Zeilen bündeln: Türen einzeln (ab 3 zusammen), Rollos, Lichter und Geräte je eine Zeile. */
  _groups(hc) {
    const out = []; const by = (k) => hc.open.filter((x) => x.kind === k); const names = (l) => l.map((x) => x.name).join(', ');
    const doors = by('opening'); const covers = by('cover'); const lights = by('light'); const dev = by('device');
    const since = (d) => (d ? `seit ${dayDiff(new Date(), d) === 0 ? '' : `${WD[d.getDay()]} `}${hhmm(d)}` : '');
    if (doors.length > 2) out.push({ cls: 'b', icon: 'opening', title: `${doors.length} Türen und Tore offen`, sub: names(doors) });
    else doors.forEach((d) => out.push({ cls: 'b', icon: 'opening', title: `${d.name} offen`, sub: since(d.since) }));
    if (dev.length) out.push({ cls: 'b', icon: 'device', title: `${names(dev)} an`, sub: 'bitte am Gerät ausschalten' });
    if (covers.length) {
      const moving = covers.some((x) => (this._state(x.entity) || {}).state === 'closing');
      const sub = hc.blocked.length ? `${names(hc.blocked)}: Tür nicht zu` : names(covers);
      out.push({ cls: 'y', icon: 'cover', title: `${covers.length} ${covers.length === 1 ? 'Rollo' : 'Rollos'} offen`, sub: moving ? 'fährt zu …' : sub, act: hc.covers.length && !moving ? ['covers', 'Schließen'] : null });
    }
    if (lights.length) out.push({ cls: 'y', icon: 'light', title: `${lights.length} ${lights.length === 1 ? 'Licht' : 'Lichter'} an`, sub: names(lights), act: ['lights', 'Ausschalten'] });
    return out;
  }

  _renderHouse(p) {
    const c = this._config; const hc = p.house;
    if (!p.hasHouse && !p.unusual.length) { this._set('haus', '<h2>Haus-Check</h2><div class="mu">Noch nichts eingetragen (house)</div>'); return; }
    const groups = this._groups(hc); let h = ''; let used = 28 + (c.good_night ? 98 : 0);
    if (p.unusual.length) {
      const mute = c.unusual_mute && this._state(c.unusual_mute); const show = p.unusual.length > 4 ? p.unusual.slice(0, 3) : p.unusual;
      h += `<h2>Ungewöhnlich<span class="r">${p.unusual.length === 1 ? '1 Hinweis' : `${p.unusual.length} Hinweise`}</span></h2>`;
      for (const x of show) {
        const btn = x.link ? `<button class="btn" data-go="${esc(x.link)}">Ansehen</button>` : x.key && mute ? `<button class="btn" data-act="mute" data-hint="${esc(x.key)}">${this._muteFail === x.key ? 'Noch einmal' : 'Heute Ruhe'}</button>` : '';
        h += `<div class="op ${x.cls}">${ic(ICON[x.icon] ? x.icon : 'warn')}<div><b class="cut">${esc(x.title)}</b><span class="two">${esc(x.sub)}</span></div>${btn}</div>`; used += 94;
      }
      if (show.length < p.unusual.length) { h += `<div class="mu" style="margin-bottom:10px;flex:none">+ ${esc(p.unusual.slice(3).map((x) => x.title).join(', '))}</div>`; used += 31; }
    }
    if (p.hasHouse && (groups.length || hc.none.length || !p.unusual.length)) { h += `<h2${this._go('house')}${p.unusual.length ? ' style="margin-top:8px"' : ''}>Haus-Check</h2>`; if (p.unusual.length) used += 36; }
    if (p.hasHouse && !p.unusual.length && !groups.length && !hc.none.length) { h += `<div class="all g">${ic('done')}<b>Alles zu und aus</b></div>`; used += 190; }
    for (const g of groups) {
      h += `<div class="op ${g.cls}">${ic(g.icon)}<div><b class="cut">${esc(g.title)}</b><span class="two">${esc(g.sub)}</span></div>${g.act ? `<button class="btn" data-act="${g.act[0]}">${g.act[1]}</button>` : ''}</div>`; used += 94;
    }
    if (hc.none.length) { h += `<div class="op n">${ic('none')}<div><b>Kein Signal</b><span class="two">${esc(hc.none.map((x) => x.name).join(', '))}</span></div></div>`; used += 94; }
    const rows = []; const cv = hc.ok.filter((x) => x.kind === 'cover'); const li = hc.ok.filter((x) => x.kind === 'light');
    hc.ok.filter((x) => x.kind === 'opening').forEach((x) => rows.push(['opening', x.name, 'zu']));
    if (cv.length) rows.push(['cover', cv.length === 1 ? cv[0].name : `${cv.length} Rollos`, 'zu']);
    if (li.length) rows.push(['light', li.length === 1 ? li[0].name : `${li.length} Lichter`, 'aus']);
    hc.ok.filter((x) => x.kind === 'device').forEach((x) => rows.push(['device', x.name, x.idle ? 'nicht in Betrieb' : 'aus']));
    const head = groups.length || hc.none.length || p.unusual.length; const fit = Math.floor((708 - used - (head ? 38 : 0)) / 52);
    if (rows.length && fit > 0) {
      const show = rows.length > fit ? rows.slice(0, fit - 1) : rows;
      if (head) h += '<h2 style="margin:14px 0 6px">In Ordnung</h2>';
      h += show.map((r) => `<div class="ok">${ic(r[0])}<span class="cut">${esc(r[1])}</span><span>${r[2]}</span></div>`).join('');
      if (show.length < rows.length) h += `<div class="ok mu">+ ${rows.length - show.length} weitere in Ordnung</div>`;
    }
    if (c.good_night) {
      const what = [];
      if (hc.covers.length) what.push(`schließt ${hc.covers.length} ${hc.covers.length === 1 ? 'Rollo' : 'Rollos'}`);
      if (hc.lights.length) what.push(`macht ${hc.lights.length} ${hc.lights.length === 1 ? 'Licht' : 'Lichter'} aus`);
      const text = { ask: 'zum Ausführen noch einmal tippen', run: 'wird ausgeführt …', fail: 'hat nicht geklappt, bitte noch einmal' }[this._night] || what.join(', ') || (c.night_action ? 'startet die Nacht' : 'nichts mehr zu schalten');
      h += `<button class="night${this._night === 'ask' ? ' ask' : ''}" data-act="night">${ic('moon')}<div><b>Gute Nacht</b><span>${text}</span></div></button>`;
    }
    this._set('haus', h);
  }

  // ---------- Vorbereiten ----------

  _renderPrep(p) {
    const c = this._config; const fc = p.fc; let h = `<h2${this._go('weather')}>Wetter ${dayDiff(p.day, p.now) === 0 ? 'heute' : 'morgen'} früh</h2>`;
    const m = fc.at(7); const deg = (x) => (x && x.temp != null ? `${Math.round(x.temp)}°`.replace('-', '−') : '–');
    if (!this._state(c.weather)) h += '<div class="hint">Wetter-Entität nicht gefunden</div>';
    else if (!m) h += `<div class="mu">${this._hourly ? 'noch keine Vorhersage' : 'lädt …'}</div>`;
    else {
      h += `<div class="wxr">${wxIcon(m.cond, 56)}<b>${deg(m)}</b><div>${esc(fc.text)}</div></div><div class="hrs">${[7, 10, 13, 16].map((t) => {
        const x = fc.at(t); const wet = x && (x.mm >= 0.1 || x.prob >= 50);
        const v = !x ? '–' : x.prob != null ? `${Math.round(x.prob)} %` : x.mm >= 0.1 ? `${x.mm.toLocaleString('de-DE', { maximumFractionDigits: 1 })} mm` : 'trocken';
        return `<div>${t} Uhr<b>${deg(x)}</b><em${wet ? ' class="n1"' : ''}>${v}</em></div>`;
      }).join('')}</div>`;
      if (fc.gear) h += `<div class="gear">${esc(c.rain_hint)}</div>`;
    }
    if (p.waste) h += `<h2 class="sp">Müll</h2>${this._check('waste', p.done.has('waste') ? `${p.waste} steht draußen` : `${p.waste} rausstellen`, 'Abholung morgen früh'.replace('morgen', dayDiff(p.day, p.now) === 0 ? 'heute' : 'morgen'), p.done.has('waste'))}`;
    if (c.batteries.length) {
      h += `<h2 class="sp">Über Nacht laden</h2>${p.low.slice(0, 4).map((b) => `<div class="bat"><span class="cut">${esc(b.name)}${b.charging ? ' ⚡' : ''}</span><div class="bar"><i style="width:${b.v}%;background:var(--${b.charging ? 'good' : b.v < 20 ? 'bad' : 'accent'})"></i></div><b>${Math.round(b.v)} %</b></div>`).join('') || `<div class="mu">Alle Geräte über ${esc(c.battery_min)} %</div>`}`;
    }
    const ent = this._shoppingEntity();
    if (ent) {
      const s = Array.isArray(this._shop) ? this._shop : []; const max = p.waste ? 5 : 8; const show = s.length > max ? s.slice(0, max - 1) : s;
      const msg = !this._state(ent) ? '<div class="hint">Einkaufsliste nicht gefunden</div>' : this._shop === 'error' ? '<div class="hint">Einkaufsliste nicht lesbar</div>' : !this._shop ? '<div class="mu">lädt …</div>' : '<div class="mu">nichts auf der Liste</div>';
      h += `<h2 class="sp tight">Einkauf${s.length ? `<span class="r">${s.length} ${s.length === 1 ? 'Sache' : 'Sachen'}</span>` : ''}</h2>${show.map((x) => `<div class="row s"><span class="cut">${esc(x)}</span></div>`).join('') || msg}${show.length < s.length ? `<div class="row s mu">+ ${s.length - show.length} weitere</div>` : ''}`;
    }
    this._set('prep', h);
  }

  // ---------- Geräte und Speicher ----------

  _renderFoot(now) {
    const c = this._config; const states = this._hass.states;
    const cell = (go, name, v, pct, color, text) => `<div${this._go(go)}><div class="l"><span class="cut">${esc(name)}</span><span class="v">${v}</span></div><div class="bar"><i style="width:${Math.max(0, Math.min(100, pct))}%;background:var(--${color})"></i></div><p class="cut">${esc(text)}</p></div>`;
    const out = c.appliances.map((a) => {
      const s = applianceState(a, states, now); const name = a.name || a.operation;
      if (s.phase === 'run') {
        const l = s.left; const left = l == null ? 'läuft' : l >= 60 ? `noch ${Math.floor(l / 60)} Std. ${l % 60} Min.` : `noch ${l} Min.`;
        return cell('kitchen', name, s.finish ? `fertig <b>${hhmm(s.finish)}</b>` : s.progress ? `<b>${Math.round(s.progress)} %</b>` : 'läuft', s.progress, 'text', s.op === 'pause' ? 'Pause' : s.op === 'delayedstart' ? 'startet später' : s.op === 'actionrequired' ? 'bitte ansehen' : left);
      }
      if (s.phase === 'done') return cell('kitchen', name, `fertig seit <b>${hhmm(s.finish)}</b>`, 100, 'good', a.done || 'ausräumen');
      const tip = a.sun && c.sun && this._sunAdvice(now);
      if (tip) return cell('kitchen', name, tip[0], 0, 'text', tip[1]);
      return cell('kitchen', name, s.phase === 'off' ? 'aus' : 'nicht verbunden', 0, 'text', s.phase === 'off' ? 'läuft nicht' : 'meldet sich, wenn sie an ist');
    });
    if (c.battery) {
      const b = batteryInfo(c.battery, states, now);
      out.push(b ? cell('energy', 'Speicher', `<b>${Math.round(b.soc)} %</b>`, b.soc, 'accent', b.text) : cell('energy', 'Speicher', 'kein Signal', 0, 'accent', ''));
    }
    this._set('foot', out.join('') || '<div class="mu">Keine Geräte eingetragen (appliances, battery)</div>');
  }

  // ---------- Bedienung ----------

  _onClick(ev) {
    const el = ev.target.closest && ev.target.closest('[data-check],[data-act],[data-variant],[data-go],[data-nina]');
    if (!el) return;
    const d = el.dataset;
    if (d.check !== undefined) this._toggle(d.check);
    else if (d.variant !== undefined) { this._variant = Number(d.variant); this._write('variant', d.variant); this._renderAll(); }
    else if (d.act === 'night') this._goodNight();
    else if (d.act === 'mute') {
      const [domain, service] = this._config.unusual_mute.split('.'); this._muteFail = '';
      Promise.resolve(this._hass.callService(domain, service, { hinweis: d.hint })).catch(() => { this._muteFail = d.hint; this._renderAll(); });
    } else if (d.act) { const hc = houseCheck(this._config.house, this._hass.states); this._switch(d.act === 'covers' ? hc.covers : [], d.act === 'lights' ? hc.lights : []).catch(() => {}); }
    // Das Warnfenster mit Landkarte kommt aus ha-news-card (ab 0.6.0); ohne sie passiert nichts.
    else if (d.nina) window.dispatchEvent(new CustomEvent('ha-nina-warnung', { detail: { entity_id: d.nina } }));
    else if (d.go) { window.history.pushState(null, '', d.go); window.dispatchEvent(new CustomEvent('location-changed', { detail: { replace: false } })); }
  }

  _switch(covers, lights) {
    const jobs = [];
    if (covers.length) jobs.push(this._hass.callService('cover', 'close_cover', { entity_id: covers }));
    if (lights.length) jobs.push(this._hass.callService('homeassistant', 'turn_off', { entity_id: lights }));
    return Promise.all(jobs);
  }

  _setNight(state, ms) {
    this._night = state; clearTimeout(this._nightTimer);
    if (ms) this._nightTimer = setTimeout(() => this._setNight(''), ms);
    this._renderAll();
  }

  /** Erst beim zweiten Tippen schalten, damit im Vorbeigehen nichts zufährt. */
  async _goodNight() {
    const c = this._config; const hc = houseCheck(c.house, this._hass.states);
    if (this._night === 'run' || (!hc.covers.length && !hc.lights.length && !c.night_action)) return;
    if (this._night !== 'ask') { this._setNight('ask', 6000); return; }
    this._setNight('run', 8000);
    try {
      await this._switch(hc.covers, hc.lights);
      if (c.night_action) await this._hass.callService('homeassistant', 'turn_on', { entity_id: c.night_action });
    } catch (err) { this._setNight('fail', 10000); }
  }
}

if (!customElements.get('ha-evening-card')) customElements.define('ha-evening-card', HaEveningCard);
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === 'ha-evening-card')) window.customCards.push({ type: 'ha-evening-card', name: 'ha-evening-card', description: 'Abendkarte fürs Wandpanel: morgen losfahren, einpacken, Haus-Check, Müll, laden, Einkauf.' });
console.info(`%c ha-evening-card %c ${VERSION} `, 'background:#F2B544;color:#0F1418;font-weight:700', 'background:#16202A;color:#fff');

})();
