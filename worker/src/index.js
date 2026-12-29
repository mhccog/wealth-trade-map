// Wealth Trade Map save server. Stores the whole site data (one JSON doc) in Cloudflare KV.
// Secret: APP_KEY (passphrase). Var: ALLOWED_ORIGINS. Binding: STORE (KV).
//
// Buyers (private): a separate KV key "buyers" holds buyer profiles, introductions (deals), editable deal stages,
// private "open to selling" marks and anonymous summaries. Reads and writes both need the passphrase (X-App-Key).
// It is never part of the "doc" key, so the public map data and the buyer data stay apart.
//   GET /buyers                      -> { schema, data, rev, savedAt }
//   PUT /buyers  { baseRev, data }   -> { ok, rev, savedAt }   409 { error:'stale', rev, data, savedAt } if baseRev is old
// Reserved for a later public buyer sign-up form (not built yet): KV key "buyers-intake".
const MAX = 4_000_000;
const BUYERS_MAX = 1_500_000;
const BUYERS_SCHEMA = 1;
async function sha(s) { return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s || ''))); }
async function keyOk(given, real) {
  if (!given || !real) return false;
  const [a, b] = await Promise.all([sha(given.trim()), sha(real)]);
  let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0;
}
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const str = (v, n) => (v == null ? '' : String(v)).slice(0, n);
const idOk = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v);
const TRI = ['', 'yes', 'no', 'maybe'];
const tri = v => (TRI.includes(v) ? v : '');
const money = v => { if (v === '' || v == null) return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n) : null; };
const strList = (v, n, len) => (Array.isArray(v) ? v : []).map(x => str(x, len).trim()).filter(Boolean).slice(0, n);
const iso = v => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : new Date().toISOString());

const DEFAULT_STAGES = [
  { id: 'shortlisted', name: 'Shortlisted' },
  { id: 'fee', name: 'Fee agreed' },
  { id: 'nda', name: 'Confidentiality agreement' },
  { id: 'introduced', name: 'Introduced' },
  { id: 'closed', name: 'Closed' },
];
function emptyBuyers() {
  return { buyers: [], deals: [], stages: DEFAULT_STAGES.map(s => ({ ...s })), sale: {}, summaries: {} };
}
// Keep only known fields, with sane types and lengths. Returns null if the top level is not a buyers document.
function cleanBuyers(d) {
  if (!isObj(d)) return null;
  const out = emptyBuyers();
  const seen = new Set();
  for (const b of Array.isArray(d.buyers) ? d.buyers.slice(0, 2000) : []) {
    if (!isObj(b) || !idOk(b.id) || seen.has(b.id)) continue;
    seen.add(b.id);
    const trades = [];
    for (const t of Array.isArray(b.trades) ? b.trades.slice(0, 60) : []) {
      if (isObj(t) && (t.kind === 'cat' || t.kind === 'ind') && idOk(t.id) && !trades.some(x => x.kind === t.kind && x.id === t.id)) trades.push({ kind: t.kind, id: t.id });
    }
    out.buyers.push({
      id: b.id, name: str(b.name, 120).trim(), contact: str(b.contact, 600), trades,
      budgetMin: money(b.budgetMin), budgetMax: money(b.budgetMax), locations: strList(b.locations, 30, 80),
      runsDayToDay: tri(b.runsDayToDay), keepName: tri(b.keepName), keepCraft: tri(b.keepCraft), keepStaff: tri(b.keepStaff),
      fundsChecked: b.fundsChecked === true, source: str(b.source, 300), notes: str(b.notes, 4000),
      createdAt: iso(b.createdAt), updatedAt: iso(b.updatedAt),
    });
  }
  const stages = [];
  for (const s of Array.isArray(d.stages) ? d.stages.slice(0, 30) : []) {
    if (isObj(s) && idOk(s.id) && !stages.some(x => x.id === s.id)) stages.push({ id: s.id, name: str(s.name, 60).trim() || 'Stage' });
  }
  if (stages.length) out.stages = stages;
  const stageIds = new Set(out.stages.map(s => s.id));
  const dseen = new Set();
  for (const x of Array.isArray(d.deals) ? d.deals.slice(0, 5000) : []) {
    if (!isObj(x) || !idOk(x.id) || dseen.has(x.id) || !idOk(x.buyerId) || !idOk(x.businessId)) continue;
    if (!seen.has(x.buyerId)) continue;                       // a deal needs its buyer
    dseen.add(x.id);
    const history = (Array.isArray(x.history) ? x.history.slice(-60) : []).filter(h => isObj(h) && idOk(h.stage)).map(h => ({ stage: h.stage, at: iso(h.at) }));
    out.deals.push({
      id: x.id, buyerId: x.buyerId, businessId: x.businessId,
      stage: stageIds.has(x.stage) ? x.stage : out.stages[0].id,
      note: str(x.note, 2000), history, createdAt: iso(x.createdAt), updatedAt: iso(x.updatedAt),
    });
  }
  if (isObj(d.sale)) for (const [k, v] of Object.entries(d.sale).slice(0, 5000)) {
    if (!idOk(k) || !isObj(v)) continue;
    out.sale[k] = { open: v.open === true, askingPrice: money(v.askingPrice), note: str(v.note, 1000), updatedAt: iso(v.updatedAt) };
  }
  if (isObj(d.summaries)) for (const [k, v] of Object.entries(d.summaries).slice(0, 5000)) {
    if (!idOk(k) || !isObj(v)) continue;
    const f = isObj(v.fields) ? v.fields : {};
    const fields = {};
    for (const fk of ['headline', 'trade', 'location', 'about', 'known', 'asking', 'looking']) fields[fk] = str(f[fk], 3000);
    out.summaries[k] = { fields, permission: v.permission === true, updatedAt: iso(v.updatedAt) };
  }
  return out;
}

async function buyersRoute(req, env, json, url) {
  if (req.method === 'GET') {
    const doc = await env.STORE.get('buyers', 'json');
    return json(200, doc ? { schema: doc.schema || BUYERS_SCHEMA, data: doc.data, rev: doc.rev, savedAt: doc.savedAt } : { schema: BUYERS_SCHEMA, data: emptyBuyers(), rev: 0, savedAt: null });
  }
  if (req.method === 'PUT') {
    const text = await req.text();
    if (text.length > BUYERS_MAX) return json(413, { error: 'too_big' });
    let body; try { body = JSON.parse(text); } catch { return json(400, { error: 'bad_json' }); }
    if (!isObj(body) || !Number.isInteger(body.baseRev) || body.baseRev < 0) return json(400, { error: 'need_baseRev' });
    const clean = cleanBuyers(body.data);
    if (!clean) return json(400, { error: 'bad_shape' });
    const cur = await env.STORE.get('buyers', 'json');
    const curRev = (cur && cur.rev) || 0;
    if (body.baseRev !== curRev) return json(409, { error: 'stale', rev: curRev, data: (cur && cur.data) || emptyBuyers(), savedAt: (cur && cur.savedAt) || null });
    const rev = curRev + 1;
    const doc = { schema: BUYERS_SCHEMA, data: clean, rev, savedAt: new Date().toISOString(), device: str(body.device, 40) };
    await env.STORE.put('buyers', JSON.stringify(doc));
    // snapshot the previous version now and then (90 days) so a bad edit can be undone
    if (cur && (rev % 10 === 0 || !cur.savedAt || Date.now() - Date.parse(cur.savedAt) > 6 * 3600e3)) {
      await env.STORE.put('buyersbak:' + cur.savedAt, JSON.stringify(cur), { expirationTtl: 90 * 86400 });
    }
    return json(200, { ok: true, rev, savedAt: doc.savedAt });
  }
  return json(405, { error: 'method_not_allowed' });
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin');
    const allowed = (env.ALLOWED_ORIGINS || 'https://mhccog.github.io').split(',').map(s => s.trim()).filter(Boolean);
    const okOrigin = origin && allowed.includes(origin);
    const cors = okOrigin ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-App-Key', 'Access-Control-Max-Age': '86400', Vary: 'Origin' } : { Vary: 'Origin' };
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors } });
    if (req.method === 'OPTIONS') return new Response(null, { status: okOrigin ? 204 : 403, headers: cors });
    if (origin && !okOrigin) return json(403, { error: 'origin_not_allowed' });
    const url = new URL(req.url);
    if (url.pathname === '/' || url.pathname === '/health') return json(200, { ok: true, service: 'wealth-trade-map-sync' });
    if (!env.APP_KEY || !env.STORE) return json(500, { error: 'not_configured' });
    if (!(await keyOk(req.headers.get('X-App-Key'), env.APP_KEY))) return json(401, { error: 'bad_passphrase' });
    if (url.pathname === '/check') return json(200, { ok: true });
    if (url.pathname === '/buyers') return buyersRoute(req, env, json, url);
    if (url.pathname !== '/data') return json(404, { error: 'not_found' });
    if (req.method === 'GET') {
      const doc = await env.STORE.get('doc', 'json');
      return json(200, doc || { data: null, rev: 0, savedAt: null });
    }
    if (req.method === 'PUT') {
      const text = await req.text();
      if (text.length > MAX) return json(413, { error: 'too_big' });
      let body; try { body = JSON.parse(text); } catch { return json(400, { error: 'bad_json' }); }
      const d = body && body.data;
      if (!d || typeof d !== 'object' || !Array.isArray(d.businesses) || !Array.isArray(d.categories)) return json(400, { error: 'bad_shape' });
      const cur = await env.STORE.get('doc', 'json');
      const rev = ((cur && cur.rev) || 0) + 1;
      const doc = { data: d, rev, savedAt: new Date().toISOString(), device: String(body.device || '').slice(0, 40) };
      await env.STORE.put('doc', JSON.stringify(doc));
      // keep an occasional snapshot (90 days) so a bad edit can be undone
      if (cur && (rev % 25 === 0 || !cur.savedAt || Date.now() - Date.parse(cur.savedAt) > 6 * 3600e3)) {
        await env.STORE.put('bak:' + cur.savedAt, JSON.stringify(cur), { expirationTtl: 90 * 86400 });
      }
      return json(200, { ok: true, rev, savedAt: doc.savedAt });
    }
    return json(405, { error: 'method_not_allowed' });
  },
};
