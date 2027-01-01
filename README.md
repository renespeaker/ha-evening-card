# Abendkarte fürs Wall Panel

Eine Home-Assistant-Dashboard-Karte für den letzten Blick am Abend: Ist alles fertig für die Nacht und für morgen? Eine Seite ohne Scrollen, gestaltet für 1280 × 1024 und auf andere Größen skaliert.

![Abends ist noch etwas offen](docs/vorschau.png)

| Dunkel | Alles fertig | Morgen keine Schule |
| --- | --- | --- |
| ![Dunkel](docs/vorschau-dunkel.png) | ![Alles fertig](docs/vorschau-fertig.png) | ![Schulfrei](docs/vorschau-frei.png) |

Alle Namen, Termine und Werte in den Bildern sind erfunden.

## Was die Karte zeigt

- **Kopf:** was noch offen ist, dazu „Ins Bett“ mit Countdown. Werden morgen Tonnen abgeholt, steht dort groß „Gelbe Tonne rausstellen“, bis jemand „Steht draußen“ tippt. Rechts unter „Müll“ lässt sich das zurücknehmen.
- **Links, Morgen:** Losfahrzeit, Einpack-Liste zum Abhaken, Stundenplan, Termine. Bei Frost zur Abfahrt kommt Zeit zum Scheibenkratzen dazu.
- **Mitte, Haus-Check:** Türen, Rollos, Lichter und Geräte. Offenes steht oben, Rollos und Lichter lassen sich direkt schalten.
- **Rechts:** Wetter am Morgen, Müll, Akkus unter der Schwelle, Einkaufsliste.
- **Unten:** Geräte mit Restzeit, der Rat „jetzt“ oder „morgen mit eigener Sonne“ und der Hausspeicher.

**Ungewöhnlich** (oben in der Mitte): Hinweise, die Home Assistant selbst erkennt, z. B. Garagentor zu ungewohnter Zeit. Ohne Hinweis ist der Abschnitt weg.

![Ungewöhnlich](docs/vorschau-ungewoehnlich.png)

„Gute Nacht“ schließt offene Rollos und schaltet Lichter aus und braucht zwei Tipps. Ein Rollo mit `door` fährt nur zu, wenn dieser Kontakt sicher „geschlossen“ meldet. Ein Gerät ohne Signal erscheint als „Kein Signal“, nie als „zu“ oder „aus“.

## Installation über HACS

1. HACS → ⋮ → Benutzerdefinierte Repositories → `https://github.com/renespeaker/ha-evening-card`, Typ **Dashboard**.
2. `ha-evening-card` herunterladen und das Dashboard neu laden.
3. Neue Ansicht anlegen und [examples/wandpanel.yaml](examples/wandpanel.yaml) im YAML-Editor der Ansicht einfügen, Entitäten anpassen.

## Optionen

Alle Abschnitte sind freiwillig. Was nicht eingetragen ist, erscheint nicht.

| Option | Bedeutung | Standard |
| --- | --- | --- |
| `theme` | `auto`, `light` oder `dark` | `auto` |
| `weather` | Wetter-Entität mit stündlicher Vorhersage | `weather.forecast_home` |
| `warnings` | NINA-Warnungen: `auto`, Liste von `binary_sensor` oder `false`. Antippen öffnet das Warnfenster mit Landkarte aus `ha-news-card` (ab 0.6.0) | `auto` |
| `rain_hint`, `rain_min_mm` | Hinweis bei Regen und Schwelle in mm | „Schirm, Jacke, Matschhose“, `1` |
| `frost_below`, `frost_minutes` | unter dieser Temperatur so viele Minuten früher los; `false` schaltet ab | `0`, `5` |
| `waste_calendar` / `waste` | Abfallkalender oder Liste `{entity, name}` | – |
| `waste_done` | Helfer `input_datetime` (nur Datum): Das Müll-Häkchen gilt damit auf allen Geräten und in der ha-start2-card, sonst nur auf diesem Gerät | – |
| `route` | `buffer` und `variants` mit `stops` (`name`, `info`, `travel`, `usual`, `arrive_by`, `stay`), wie in der Startkarte. Abends zählt `usual`, weil die Fahrzeit von jetzt nichts über morgen früh sagt | – |
| `school` | `name`, `lessons`, `dates`, `daily` (jeden Schultag einpacken), `notes` | – |
| `kita` | `name`, `calendar`, `hide`, `daily`, `rain`, `notes` | – |
| `packing` | `{match, item}`: Fach oder Termin enthält `match` → `item` einpacken | Sport, Schwimmen |
| `family` | Kalender `{entity, name}` | – |
| `bedtime` | `{name, time, free}`; `free` gilt, wenn morgen keine Schule ist | – |
| `house` | `openings`, `covers` (mit `door`), `lights`, `devices` (mit `operation`) | – |
| `unusual` | `auto` findet die Hinweise selbst, sonst Liste von `binary_sensor` oder `false` | `auto` |
| `unusual_mute` | Skript für „Heute Ruhe“, bekommt `hinweis`; ohne dieses Skript kein Knopf | `script.ungewoehnlich_ruhe` |
| `good_night`, `night_action` | Knopf anzeigen; zusätzlich ein Skript oder eine Szene starten | `true`, – |
| `batteries`, `battery_min` | `{entity, name, charging}` und Schwelle in % | –, `40` |
| `shopping` | `todo`-Liste, `auto` oder `false` | `auto` |
| `appliances` | `{name, operation, progress, finish, done, sun}`; `sun: true` gibt den Rat jetzt oder morgen | – |
| `sun` | `roof` (`azimuth`, `tilt`, `kwp`), `house`, `need` (kW), `hours` | – |
| `battery` | `soc`, `power` (plus = lädt, sonst `invert: true`), `capacity` in kWh, `reserve` in % | – |
| `links` | Pfade zum Antippen: `weather`, `house`, `kitchen`, `energy` | – |

Hinweise in der Beschreibung eines Termins oder einer Schulstunde landen in der Einpack-Liste (`notes: false` schaltet das ab). Häkchen speichert der Browser je Gerät, sie sind also nur auf dem Panel zu sehen, auf dem sie gesetzt wurden.

Für den Sonnen-Rat nutzt die Karte zuerst die Prognose des Energie-Dashboards, sonst Strahlungswerte von [Open-Meteo](https://open-meteo.com/) und zuletzt die Bewölkung. Für Open-Meteo wird der in Home Assistant hinterlegte Standort, auf zwei Nachkommastellen gerundet, übertragen.

## Eigene Hinweise für „Ungewöhnlich“

Jeder `binary_sensor` mit dem Attribut `ungewoehnlich: true` erscheint von selbst, solange er an ist. Beispiel als Vorlage in Home Assistant:

```yaml
template:
  - binary_sensor:
      - name: Kellerfenster nachts offen
        state: "{{ is_state('binary_sensor.kellerfenster', 'on') and now().hour >= 23 }}"
        attributes:
          ungewoehnlich: true
          titel: Kellerfenster offen
          text: Es ist nach 23 Uhr
          stufe: dringend
          symbol: tuer
          hinweis: kellerfenster
          quelle: "{{ ['binary_sensor.kellerfenster'] }}"
```

| Attribut | Bedeutung |
| --- | --- |
| `titel`, `text` | die beiden Zeilen |
| `stufe` | `dringend` (rot, führt die Kopfkarte an), `leise` (gelb), `klingel` (violett) |
| `symbol` | `garage`, `strom`, `klingel`, `bewegung`, `herd`, `tuer`; sonst ein Warndreieck |
| `hinweis` | Kurzname für „Heute Ruhe“ |
| `link` | Pfad im Dashboard, zeigt „Ansehen“ statt „Heute Ruhe“ |
| `quelle` | Entitäten, die dann nicht noch einmal im Haus-Check stehen |

## Entwickeln

```sh
npm ci
npm test
```

Der Quelltext liegt in `src/`, `build.mjs` schreibt daraus `dist/ha-evening-card.js`. `test/preview.mjs` erzeugt mit Playwright die Vorschaubilder.
