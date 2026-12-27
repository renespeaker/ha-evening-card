// Reine Logik ohne DOM. Kalender, Müll, Route, Regen und Wettersymbole wie in ha-start2-card,
// damit beide Karten dieselben Aussagen treffen.

export const WET_CONDITIONS = ['rainy', 'pouring', 'snowy', 'snowy-rainy', 'hail', 'lightning-rainy'];
export const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const WD_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
export const BAD_STATES = ['unavailable', 'unknown', ''];

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const pad = (n) => String(n).padStart(2, '0');
export const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const ddmm = (d) => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`;
export const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const dayDiff = (a, b) => Math.round((startOfDay(a) - startOfDay(b)) / 86400000);
export const num = (v) => { const n = Number(v); return v === null || v === undefined || v === '' || Number.isNaN(n) ? null : n; };

/** Kalendereintrag aus der HA-API in {title, note, start, end, allDay} umrechnen (lokale Zeit). */
export function parseEvent(raw, cal = {}) {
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
export function dropRoutine(events, hide = [], routine = true) {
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
export function eventsForDay(events, day) {
  const from = startOfDay(day); const to = addDays(day, 1);
  return events
    .filter((e) => e.start < to && (e.end > from || (+e.end === +e.start && e.start >= from)))
    .sort((a, b) => (b.allDay - a.allDay) || (a.start - b.start) || a.title.localeCompare(b.title));
}

/** Stundenplan eines Tages: Stunden mit Uhrzeit, Beginn und Schluss. null, wenn keine Schule ist. */
export function schoolDay(events, day) {
  const lessons = eventsForDay(events, day).filter((e) => !e.allDay).sort((a, b) => a.start - b.start);
  if (!lessons.length) return null;
  return { lessons, begin: lessons[0].start, end: new Date(Math.max(...lessons.map((l) => +l.end))) };
}

export const dayWord = (n) => (n === 0 ? 'heute' : n === 1 ? 'morgen' : n === 2 ? 'übermorgen' : `in ${n} Tagen`);

/**
 * Tage bis zur Abholung aus einem Müll-Sensor lesen: Attribut daysTo, eine Zahl, ein Datum
 * oder Text wie „morgen“ / „in 5 Tagen“. null, wenn sich nichts erkennen lässt.
 */
export function wasteDays(state, attributes, now) {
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

export const WET_HOURLY_MM = 0.1;
export function normHourly(hourly) {
  return (hourly || [])
    .map((h) => ({ t: new Date(h.datetime).getTime(), mm: Number(h.precipitation) || 0, cond: h.condition, temp: num(h.temperature), prob: num(h.precipitation_probability) }))
    .filter((h) => !Number.isNaN(h.t))
    .sort((a, b) => a.t - b.t);
}
export function precipWord(cond) {
  if (cond === 'snowy') return 'Schnee';
  if (cond === 'snowy-rainy') return 'Schneeregen';
  if (cond === 'hail') return 'Hagel';
  return 'Regen';
}
export const isWet = (h) => h.mm >= WET_HOURLY_MM || (h.mm === 0 && h.prob != null && h.prob >= 50 && WET_CONDITIONS.includes(h.cond));

export const CLOUD = 'M18 50h30a11 11 0 0 0 1-22 15 15 0 0 0-29-3 12.5 12.5 0 0 0-2 25z';
export const sunG = (cx, cy, r) => {
  const rays = Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    const p = (k) => [cx + Math.cos(a) * r * k, cy + Math.sin(a) * r * k].map((v) => v.toFixed(1)).join(' ');
    return `M${p(1.45)}L${p(1.95)}`;
  }).join('');
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="var(--sun)"/><path d="${rays}" stroke="var(--sun)" stroke-width="${(r / 3.4).toFixed(1)}" stroke-linecap="round"/>`;
};
export const moonG = (cx, cy, r) => `<path d="M${cx + r * 0.35} ${cy - r}a${r} ${r} 0 1 0 ${r * 0.65} ${r * 1.55}A${r * 0.85} ${r * 0.85} 0 0 1 ${cx + r * 0.35} ${cy - r}z" fill="var(--moon)"/>`;
export const cloudG = (dark, dy = 0) => `<path d="${CLOUD}" transform="translate(0 ${dy})" fill="var(${dark ? '--cloud-dark' : '--cloud'})"/>`;
export const drops = (n) => (n === 3 ? [22, 33, 44] : [18, 26, 34, 42, 50]).map((x) => `<path d="M${x} 48l-3 9" stroke="var(--rain)" stroke-width="3.2" stroke-linecap="round"/>`).join('');
export const flakes = (xs) => xs.map((x, i) => `<circle cx="${x}" cy="${i % 2 ? 57 : 52}" r="2.8" fill="var(--snow)" stroke="var(--cloud-dark)" stroke-width=".8"/>`).join('');
export const bolt = '<path d="M34 40l-7 12h6l-3 10 10-14h-6l4-8z" fill="var(--sun)"/>';

/** Wettersymbol, gleiche Zeichnung wie in ha-weather-card. */
export function wxIcon(cond, size = 48) {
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
export function targetDay(now) { return now.getHours() < 4 ? startOfDay(now) : addDays(now, 1); }

/**
 * Route für einen künftigen Morgen. Abends sagt die aktuelle Fahrzeit nichts über morgen früh,
 * deshalb zählt die übliche Zeit `usual`; der Sensorwert (`live`) springt nur ein, wenn sie fehlt.
 * Der erste Halt mit arrive_by bestimmt die Abfahrt; extra = zusätzliche Minuten (Scheiben kratzen).
 */
export function planRoute(stops, day, buffer = 5, extra = 0) {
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
export function kitaClosed(events, day) {
  return day.getDay() % 6 === 0 || eventsForDay(events, day).some((e) => e.allDay && CLOSED.test(e.title));
}

/** Gleiche Fächer hintereinander zusammenfassen: [{ title, from, to, notes }] mit Stundennummern. */
export function mergeLessons(lessons) {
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
export function packingList({ lessons = [], kita = [], school = {}, kitaCfg = {}, rules = [], kitaOpen = false, wetMorning = false }) {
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
export function dayForecast(hourly, day, minMm = 1) {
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
export const isRunning = (op) => ACTIVE_OP.includes(op);

/** Zustand eines Eintrags: open (offen/an), ok (zu/aus) oder none (kein Signal). Ein fehlendes Signal gilt nie als ok. */
export function itemState(kind, x, states) {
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
export function houseCheck(house, states) {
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
export function applianceState(a, states, now) {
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
export function batteryInfo(b, states, now) {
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
export function bedtimes(list, now, free) {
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
export function unusualHints(states, only) {
  const ids = Array.isArray(only) ? only : Object.keys(states).filter((id) => id.startsWith('binary_sensor.') && (states[id].attributes || {}).ungewoehnlich === true);
  return ids.map((id) => [id, states[id]]).filter(([, s]) => s && s.state === 'on').map(([id, s]) => {
    const a = s.attributes || {}; const urgent = a.stufe === 'dringend';
    return {
      key: a.hinweis || '', title: a.titel || a.friendly_name || id, sub: a.text || '', cls: urgent ? 'b' : a.stufe === 'klingel' ? 'ring' : 'y', icon: a.symbol || '',
      link: typeof a.link === 'string' && /^\/(?!\/)/.test(a.link) ? a.link : '', sources: Array.isArray(a.quelle) ? a.quelle : [], urgent, at: +new Date(s.last_changed) || 0,
    };
  }).sort((x, y) => (y.urgent - x.urgent) || (y.at - x.at));
}
