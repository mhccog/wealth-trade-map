// Writes audio/texts.json: the exact lines the Listen player reads for every section that gets a recorded voice.
// Uses the real app in headless Chrome, so the text is exactly what listen.js would speak.
//   node scripts/dump-listen-text.mjs [out.json] [primers-out.json]
// The Industries primers (only those marked ready in industries.json) go to the second file, kept out of git (audio-primers/).
// Needs puppeteer-core (set PUPPETEER_CORE=/path/to/puppeteer-core if it isn't installed here) and Chrome (CHROME=/usr/bin/google-chrome).
import http from 'http'; import fs from 'fs'; import path from 'path'; import { fileURLToPath, pathToFileURL } from 'url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.argv[2] || path.join(ROOT, 'audio', 'texts.json');
const OUT_P = process.argv[3] || path.join(ROOT, 'audio-primers', 'texts.json');
const pp = await import(process.env.PUPPETEER_CORE ? pathToFileURL(path.join(process.env.PUPPETEER_CORE, 'lib/esm/puppeteer/puppeteer-core.js')).href : 'puppeteer-core');
const puppeteer = pp.default || pp;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.webmanifest': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(0);
const port = srv.address().port;
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const p = await b.newPage(); await p.setViewport({ width: 1200, height: 900 });
await p.setRequestInterception(true); p.on('request', r => r.url().includes('workers.dev') ? r.abort() : r.continue());   // never contacts the sync Worker
await p.evaluateOnNewDocument(() => { localStorage.setItem('wtm:skipunlock', '1'); });
await p.goto(`http://localhost:${port}/?preview=1`, { waitUntil: 'networkidle2' });
await new Promise(r => setTimeout(r, 1500));
const { items, primers } = await p.evaluate(() => {
  const out = [], pri = [], P = window.WTMListen;
  const add = (key, variant, to) => { const i = P.sectionInfo(key); if (i) (to || out).push({ key, variant: variant || '', title: i.title, lines: i.lines }); };
  const types = Object.keys(LEARN.types).filter(id => lt(id) && lcat(id));
  for (const id of types) for (const s of LEARN.slots) add(`learn:${id}:${s.id}`);
  setTab('learn');
  for (const k of ['hub:map', 'hub:types', 'hub:path', 'hub:intros', 'hub:playbook']) add(k);
  for (const id of types) { LU.needs = id; renderLearn(); add('hub:needs', id); }
  for (const I of (IND.industries || [])) {            // industry primers: one section per heading, only the ones that exist
    if (!I.ready) continue;
    LU.ind = I.id; renderLearn();
    for (const k of indKeys(I.id)) add(k, '', pri);
  }
  LU.ind = null; renderLearn();
  return { items: out, primers: pri };
});
const words = list => list.reduce((n, i) => n + i.lines.join(' ').split(/\s+/).length, 0);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ items }, null, 1));
console.log('wrote', OUT, items.length, 'sections,', words(items), 'words');
fs.mkdirSync(path.dirname(OUT_P), { recursive: true });
fs.writeFileSync(OUT_P, JSON.stringify({ items: primers }, null, 1));
console.log('wrote', OUT_P, primers.length, 'primer sections,', words(primers), 'words');
await b.close(); srv.close();
