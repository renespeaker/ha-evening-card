// Sonnenprognose und Startfenster, übernommen aus ha-energy-card (gleiche Rechnung, gleiche Empfehlung).

export const HOUR = 3600000;
export const SLOT = HOUR / 2; // Raster für Empfehlungen
const RAD = Math.PI / 180;
export const hourStart = (t) => new Date(t).setMinutes(0, 0, 0);
export const dayStart = (t, add = 0) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + add).getTime();
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Sonnenstand in Grad (Näherung, auf etwa 0,1° genau). */
export function sunAt(t, lat, lon) {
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
export function facing(sun, azimuth, tilt) {
  if (sun.el <= 0) return 0;
  const e = sun.el * RAD;
  const t = tilt * RAD;
  return Math.max(0, Math.cos(t) * Math.sin(e) + Math.sin(t) * Math.cos(e) * Math.cos((sun.az - azimuth) * RAD));
}

/** Leistung einer Dachseite bei klarem Himmel, in kW. */
export function clearSky(sun, face) {
  if (sun.el <= 0) return 0;
  const s = Math.sin(sun.el * RAD);
  const mass = 1 / (s + 0.50572 * (sun.el + 6.07995) ** -1.6364);
  const beam = 1.353 * 0.7 ** (mass ** 0.678);
  const diffuse = 0.12 * beam * (0.4 + s);
  return face.kwp * 0.85 * (beam * facing(sun, face.azimuth, face.tilt) + diffuse);
}

const CLOUDS = { sunny: 5, 'clear-night': 5, windy: 20, partlycloudy: 45, 'windy-variant': 60, cloudy: 90, fog: 95, hail: 95, rainy: 95, pouring: 100, snowy: 100, 'snowy-rainy': 100, lightning: 95, 'lightning-rainy': 100, exceptional: 70 };

/** Antwort von energy/solar_forecast; mehrere Anlagen werden addiert. */
export function fromEnergy(res) {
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
export function fromWeather(list, roof, lat, lon, now) {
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
export const openMeteoUrl = (lat, lon) => `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&hourly=direct_normal_irradiance,diffuse_radiation,shortwave_radiation&past_days=1&forecast_days=3&timeformat=unixtime`;

/** Ertrag aus der Strahlung (W/m²) von Open-Meteo: direkte Sonne je Dachseite, dazu Himmelslicht und Bodenreflexion. */
export function fromRadiation(json, roof, lat, lon, now) {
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
export function plausible(map, roof, lat, lon, now) {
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
export function profile(rows) {
  const by = Array.from({ length: 24 }, () => []);
  for (const r of rows || []) if (Number.isFinite(r.mean)) by[new Date(ms(r.start)).getHours()].push(Math.abs(r.mean));
  const med = (a) => (a.sort((x, y) => x - y), a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2);
  const all = by.flat();
  const base = all.length ? med(all.slice()) : 0.6;
  return by.map((a) => (a.length ? med(a) : base));
}

/** Freie Sonnenleistung (kW) je halber Stunde eines Tages, ab jetzt. */
export function slots(map, use, now, from, to, live) {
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
export function findWindow(list, need, hours, notBefore) {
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
export function sunWindow(map, use, now, need = 1, hours = 2) {
  for (const day of [0, 1]) {
    const w = findWindow(slots(map, use, now, dayStart(now, day), dayStart(now, day + 1), null), need, hours, 0);
    if (w) return { day, first: Math.max(w.first, now) };
  }
  return null;
}
