// Vorschaubilder mit ausgedachten Daten: npm run build && NODE_PATH=$(npm root -g) node test/preview.mjs [Zielordner]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { CONFIG, makeHass, addHints } from './fixture.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] || 'docs';
const card = readFileSync('dist/ha-evening-card.js', 'utf8');
const browser = await chromium.launch();
for (const [file, scene, dark, time] of [['vorschau', 'offen', false, '18:50'], ['vorschau-dunkel', 'offen', true, '18:50'], ['vorschau-fertig', 'fertig', true, '22:10'], ['vorschau-frei', 'frei', true, '20:20'], ['vorschau-ungewoehnlich', 'fertig', false, '23:14'], ['vorschau-ungewoehnlich-dunkel', 'fertig', true, '23:14']]) {
  const now = new Date(`2027-01-14T${time}:00+01:00`);
  const page = await browser.newPage({ viewport: { width: 1280, height: 1024 }, deviceScaleFactor: 2, timezoneId: 'Europe/Berlin', locale: 'de-DE' });
  page.on('pageerror', (e) => console.log('Seitenfehler:', e.message));
  await page.clock.setFixedTime(now);
  await page.route('**/*', (r) => (r.request().url() === 'http://preview.local/' ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><body style="margin:0"></body>' }) : r.abort()));
  await page.goto('http://preview.local/');
  await page.addScriptTag({ content: card });
  await page.evaluate(`(() => { const p2 = (n) => String(n).padStart(2, '0'); const el = document.createElement('ha-evening-card'); el.setConfig(${JSON.stringify(CONFIG)}); document.body.append(el); const hass = (${makeHass.toString()})(new Date(${+now}), '${scene}', ${dark}); if (${file.includes('ungewoehnlich')}) (${addHints.toString()})(hass, new Date(${+now})); el.hass = hass; })()`);
  await page.waitForTimeout(500);
  if (scene === 'fertig') await page.evaluate(() => { const r = document.querySelector('ha-evening-card').shadowRoot; while (r.querySelector('.ck:not(.d)')) r.querySelector('.ck:not(.d)').click(); });
  if (scene === 'offen') await page.evaluate(() => { const r = document.querySelector('ha-evening-card').shadowRoot; r.querySelectorAll('.ck')[1].click(); });
  const over = await page.evaluate(() => [...document.querySelector('ha-evening-card').shadowRoot.querySelectorAll('.card,.cut')].filter((e) => e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 1).map((e) => `${e.id || e.textContent} ${e.scrollHeight}/${e.clientHeight}`));
  console.log(file, over);
  await page.screenshot({ path: `${out}/${file}.png` });
  await page.close();
}
await browser.close();
