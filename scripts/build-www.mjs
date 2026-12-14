// Copies the web app into www/ for Capacitor, bundling Leaflet locally so the app shell works offline.
import {cpSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
const out = 'www';
rmSync(out, {recursive: true, force: true});
mkdirSync(out + '/vendor/leaflet', {recursive: true});
for (const f of ['style.css', 'app.js', 'plants.js', 'calendar.js', 'privacy.html', 'manifest.webmanifest']) cpSync(f, `${out}/${f}`);
cpSync('icons', `${out}/icons`, {recursive: true});
cpSync('node_modules/leaflet/dist', `${out}/vendor/leaflet`, {recursive: true});
let html = readFileSync('index.html', 'utf8')
  .replace('https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css', 'vendor/leaflet/leaflet.css')
  .replace('https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js', 'vendor/leaflet/leaflet.js');
writeFileSync(`${out}/index.html`, html);
console.log('Built www/');
