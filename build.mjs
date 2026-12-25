// Fügt src/logic.js, src/sun.js und src/card.js zu einer einzigen Datei ohne Abhängigkeiten zusammen.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const logic = ['logic', 'sun'].map((f) => readFileSync(`src/${f}.js`, 'utf8').replace(/^export /gm, '')).join('\n');
const card = readFileSync('src/card.js', 'utf8').replace(/^import \{[^}]*\} from '\.\/[a-z]+\.js';\n/gm, '');
if (/^import /m.test(card) || /^export /m.test(logic)) throw new Error('Unerwarteter import/export im Quelltext');

mkdirSync('dist', { recursive: true });
writeFileSync('dist/ha-evening-card.js', `/* ha-evening-card – erzeugt aus src/, nicht von Hand ändern */\n(() => {\n${logic}\n${card}\n})();\n`);
console.log('dist/ha-evening-card.js geschrieben');
