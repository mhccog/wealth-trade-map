// Wealth Trade Map save server. Stores the whole site data (one JSON doc) in Cloudflare KV.
// Secret: APP_KEY (passphrase). Var: ALLOWED_ORIGINS. Binding: STORE (KV).
//
// Buyers (private): a separate KV key "buyers" holds buyer profiles, introductions (deals), editable deal stages,
// private "open to selling" marks and anonymous summaries. Reads and writes both need the passphrase (X-App-Key).
// It is never part of the "doc" key, so the public map data and the buyer data stay apart.
//   GET /buyers                      -> { schema, data, rev, savedAt }
//   PUT /buyers  { baseRev, data }   -> { ok, rev, savedAt }   409 { error:'stale', rev, data, savedAt } if baseRev is old
// Legacy Buyers extras (29 Dec 2026): each buyer may also carry pipeline/follow-up/sign-up fields (see BUYER_EXTRA).
// They are kept as stored so the Legacy Buyers site and the map's Buyers tab can share one document without dropping
// each other's fields. Unknown fields are still dropped.
// Public buyer sign-up inbox: each submission is stored separately under "intake:<id>".
//   POST /intake                 public, write-only (honeypot, size caps, per-visitor and daily caps, inbox cap)
//   GET  /intake                 passphrase: list submissions
//   POST /intake/approve {id}    passphrase: move a submission into the buyer list, then delete it
//   POST /intake/decline {id}    passphrase: delete a submission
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

// Optional Legacy Buyers fields on a buyer. Added to the cleaned buyer only if the incoming buyer has them.
const PIPELINE = ['', 'prospect', 'contacted', 'talking', 'qualified', 'active'];
const ROLE = ['', 'operator', 'investor', 'both'];
const FUNDING = ['', 'self', 'investors', 'loan', 'mixed'];
const day = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
function keepBuyerExtra(b, o) {
  if ('status' in b) o.status = PIPELINE.includes(b.status) ? b.status : '';
  if ('followUp' in b) o.followUp = day(b.followUp);
  if ('followNote' in b) o.followNote = str(b.followNote, 1000);
  if ('email' in b) o.email = str(b.email, 200).trim();
  if ('phone' in b) o.phone = str(b.phone, 60).trim();
  if ('background' in b) o.background = str(b.background, 3000);
  if ('role' in b) o.role = ROLE.includes(b.role) ? b.role : '';
  if ('funding' in b) o.funding = FUNDING.includes(b.funding) ? b.funding : '';
  if ('tradesText' in b) o.tradesText = str(b.tradesText, 400);
  if ('budgetText' in b) o.budgetText = str(b.budgetText, 120);
  if ('plans' in b) o.plans = str(b.plans, 3000);
  if ('prospectId' in b) o.prospectId = idOk(b.prospectId) ? b.prospectId : '';
  if ('website' in b) o.website = /^https?:\/\//.test(String(b.website || '')) ? str(b.website, 300) : '';
  if ('intakeId' in b) o.intakeId = idOk(b.intakeId) ? b.intakeId : '';
  if ('log' in b) o.log = (Array.isArray(b.log) ? b.log.slice(-80) : []).filter(isObj).map(x => ({ at: iso(x.at), text: str(x.text, 600) }));
}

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
    keepBuyerExtra(b, out.buyers[out.buyers.length - 1]);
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

/* ---------------- public buyer sign-up inbox ---------------- */
const INTAKE_MAX_BODY = 20_000;
const INTAKE_INBOX_CAP = 60;        // pending submissions kept at most
const INTAKE_PER_VISITOR_DAY = 3;   // accepted submissions per visitor per day
const INTAKE_PER_DAY = 40;          // accepted submissions per day in total
const INTAKE_TEXT = { kind: 20, name: 120, email: 200, phone: 60, background: 2000, trades: 400, budget: 120, locations: 300, funding: 20, role: 20, plans: 2000 };
const INTAKE_FUNDING = ['self', 'investors', 'loan', 'mixed'];
const INTAKE_ROLE = ['operator', 'investor', 'both'];
const utcDay = () => new Date().toISOString().slice(0, 10);
async function visitorHash(req, env) {
  const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
  const h = await sha('intake|' + utcDay() + '|' + ip + '|' + (env.APP_KEY || ''));
  return [...h].slice(0, 10).map(x => x.toString(16).padStart(2, '0')).join('');
}
async function bump(env, key, ttl) {
  const n = Number(await env.STORE.get(key)) || 0;
  await env.STORE.put(key, String(n + 1), { expirationTtl: ttl });
  return n + 1;
}
async function intakeSubmit(req, env, json) {
  const len = Number(req.headers.get('Content-Length') || 0);
  if (len > INTAKE_MAX_BODY) return json(413, { error: 'too_big' });
  const text = await req.text();
  if (text.length > INTAKE_MAX_BODY) return json(413, { error: 'too_big' });
  let b; try { b = JSON.parse(text); } catch { return json(400, { error: 'bad_json' }); }
  if (!isObj(b)) return json(400, { error: 'bad_shape' });
  // Honeypot: bots fill the hidden field. Pretend it worked and store nothing.
  if (str(b.website_confirm, 200).trim()) return json(200, { ok: true });
  const f = {};
  for (const [k, n] of Object.entries(INTAKE_TEXT)) f[k] = str(b[k], n).trim();
  const problems = [];
  if (f.name.length < 2) problems.push('name');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email)) problems.push('email');
  if (b.consent !== true) problems.push('consent');
  if (f.funding && !INTAKE_FUNDING.includes(f.funding)) f.funding = '';
  if (f.role && !INTAKE_ROLE.includes(f.role)) f.role = '';
  if (problems.length) return json(400, { error: 'invalid', fields: problems });
  // Caps, checked with reads before any write.
  const day = utcDay();
  const [listed, dayN] = await Promise.all([env.STORE.list({ prefix: 'intake:', limit: 1000 }), env.STORE.get('intakecount:' + day)]);
  if (listed.keys.length >= INTAKE_INBOX_CAP) return json(503, { error: 'inbox_full' });
  if ((Number(dayN) || 0) >= INTAKE_PER_DAY) return json(429, { error: 'daily_limit' });
  const vkey = 'intakeip:' + day + ':' + (await visitorHash(req, env));
  if ((Number(await env.STORE.get(vkey)) || 0) >= INTAKE_PER_VISITOR_DAY) return json(429, { error: 'too_many' });
  const id = Date.now().toString(36) + '-' + crypto.randomUUID().replace(/-/g, '').slice(0, 10);
  if (f.kind && !ENQUIRY_KINDS.includes(f.kind)) f.kind = '';
  const rec = { id, receivedAt: new Date().toISOString(), ...f, consent: true };
  if (!f.kind) delete rec.kind;   // older sign-ups keep their old shape
  await env.STORE.put('intake:' + id, JSON.stringify(rec));
  await bump(env, vkey, 2 * 86400);
  await bump(env, 'intakecount:' + day, 2 * 86400);
  return json(200, { ok: true });
}
async function intakeList(env) {
  const out = []; let cursor;
  do {
    const page = await env.STORE.list({ prefix: 'intake:', cursor, limit: 1000 });
    for (const k of page.keys) { const v = await env.STORE.get(k.name, 'json'); if (v) out.push(v); }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  out.sort((a, b) => String(b.receivedAt).localeCompare(String(a.receivedAt)));
  return out;
}
function buyerFromIntake(s) {
  const now = new Date().toISOString();
  const fundingWords = { self: 'own money', investors: 'investors', loan: 'a loan', mixed: 'a mix of funding' };
  const roleWords = { operator: 'Would run it', investor: 'Investor, not running it day to day', both: 'Operator or investor' };
  const noteLines = [
    'Signed up on the Legacy Buyers sign-up page on ' + String(s.receivedAt || '').slice(0, 10) + '.',
    s.background ? 'Background: ' + s.background : '',
    s.trades ? 'Trades wanted (their words): ' + s.trades : '',
    s.budget ? 'Budget (their words): ' + s.budget : '',
    s.funding ? 'Funding: ' + (fundingWords[s.funding] || s.funding) : '',
    s.role ? 'Role: ' + (roleWords[s.role] || s.role) : '',
    s.plans ? 'Plans for the name and staff: ' + s.plans : '',
  ].filter(Boolean);
  const b = {
    id: 'b' + crypto.randomUUID().replace(/-/g, '').slice(0, 12), name: str(s.name, 120), contact: [s.email, s.phone].filter(Boolean).join(' · ').slice(0, 600),
    trades: [], budgetMin: null, budgetMax: null,
    locations: str(s.locations, 300).split(/[,;\n]/).map(x => x.trim().slice(0, 80)).filter(Boolean).slice(0, 30),
    runsDayToDay: s.role === 'operator' ? 'yes' : s.role === 'investor' ? 'no' : '', keepName: '', keepCraft: '', keepStaff: '',
    fundsChecked: false, source: 'Sign-up page', notes: noteLines.join('\n').slice(0, 4000), createdAt: now, updatedAt: now,
  };
  Object.assign(b, {
    status: 'prospect', followUp: '', followNote: '', email: str(s.email, 200), phone: str(s.phone, 60), background: str(s.background, 3000),
    role: INTAKE_ROLE.includes(s.role) ? s.role : '', funding: INTAKE_FUNDING.includes(s.funding) ? s.funding : '',
    tradesText: str(s.trades, 400), budgetText: str(s.budget, 120), plans: str(s.plans, 3000), intakeId: idOk(s.id) ? s.id : '',
    log: [{ at: now, text: 'Approved from the sign-up page' }],
  });
  return b;
}
async function intakeRoute(req, env, json, url) {
  if (url.pathname === '/intake') {
    if (req.method === 'GET') return json(200, { items: await intakeList(env) });
    return json(405, { error: 'method_not_allowed' });
  }
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  let body; try { body = await req.json(); } catch { return json(400, { error: 'bad_json' }); }
  const id = isObj(body) ? body.id : null;
  if (!idOk(id)) return json(400, { error: 'bad_id' });
  const s = await env.STORE.get('intake:' + id, 'json');
  if (!s) return json(404, { error: 'not_found' });
  if (url.pathname === '/intake/decline') { await env.STORE.delete('intake:' + id); return json(200, { ok: true }); }
  if (url.pathname === '/intake/approve') {
    if (s.kind) {
      // Enquiry page submissions (29 Dec 2026) become quests in the private cabinet, not buyers.
      const curC = await env.STORE.get('cabinet', 'json');
      const cab = cleanCabinet((curC && curC.data) || emptyCabinet());
      const quest = questFromEnquiry(s);
      if (!cab.quests.some(q => q.intakeId && q.intakeId === quest.intakeId)) cab.quests.push(quest);
      const crev = ((curC && curC.rev) || 0) + 1;
      await env.STORE.put('cabinet', JSON.stringify({ schema: CABINET_SCHEMA, data: cab, rev: crev, savedAt: new Date().toISOString(), device: 'enquiry-approve' }));
      await env.STORE.delete('intake:' + id);
      return json(200, { ok: true, questId: quest.id, rev: crev, cabinet: true });
    }
    const cur = await env.STORE.get('buyers', 'json');
    const data = cleanBuyers((cur && cur.data) || emptyBuyers());
    const buyer = buyerFromIntake(s);
    data.buyers.push(buyer);
    const rev = ((cur && cur.rev) || 0) + 1;
    await env.STORE.put('buyers', JSON.stringify({ schema: BUYERS_SCHEMA, data, rev, savedAt: new Date().toISOString(), device: 'intake-approve' }));
    if (cur && (rev % 10 === 0 || !cur.savedAt || Date.now() - Date.parse(cur.savedAt) > 6 * 3600e3)) {
      await env.STORE.put('buyersbak:' + cur.savedAt, JSON.stringify(cur), { expirationTtl: 90 * 86400 });
    }
    await env.STORE.delete('intake:' + id);
    return json(200, { ok: true, buyerId: buyer.id, rev });
  }
  return json(404, { error: 'not_found' });
}


/* ---------------- The Curiosity Cabinet (29 Dec 2026 makeover) ----------------
   A separate private KV key "cabinet" for the discovery-led work: field notes (discoveries), quests (client briefs),
   seekers and patrons, gatherings (dinners and salons), unlikely pairings, commissions, and enquiries approved from the
   public enquiry page. It is kept apart from "buyers", so the older buyer document is never rewritten by these sites.
   GET /cabinet  -> { schema, data, rev, savedAt }      PUT /cabinet { baseRev, data } -> { ok, rev, savedAt } | 409 stale
   Both need the passphrase. Unknown fields are dropped; unknown top-level keys are not kept. */
const CABINET_SCHEMA = 1;
const CABINET_MAX = 1_500_000;
const pick = (v, list, dflt = '') => (list.includes(v) ? v : dflt);
const bool = v => v === true;
function listOf(v, n, fn) { const out = [], seen = new Set(); for (const x of Array.isArray(v) ? v.slice(0, n) : []) { const o = fn(x); if (o && !seen.has(o.id)) { seen.add(o.id); out.push(o); } } return out; }
const logOf = v => (Array.isArray(v) ? v.slice(-80) : []).filter(isObj).map(x => ({ at: iso(x.at), text: str(x.text, 600) }));
const idOr = v => (idOk(v) ? v : '');
function emptyCabinet() {
  return { discoveries: [], quests: [], seekers: [], gatherings: [], pairings: [], commissions: [], questStages: null, commissionStages: null, enquiryKinds: {} };
}
function cleanCabinet(d) {
  if (!isObj(d)) return null;
  const out = emptyCabinet();
  out.discoveries = listOf(d.discoveries, 3000, x => isObj(x) && idOk(x.id) ? {
    id: x.id, title: str(x.title, 160).trim(), kind: str(x.kind, 40), place: str(x.place, 160), town: str(x.town, 80), country: str(x.country, 80),
    businessId: idOr(x.businessId), questId: idOr(x.questId), note: str(x.note, 3000), source: str(x.source, 400),
    status: pick(x.status, ['', 'noted', 'to-visit', 'visited', 'connected']), foundOn: day(x.foundOn),
    createdAt: iso(x.createdAt), updatedAt: iso(x.updatedAt) } : null);
  out.quests = listOf(d.quests, 3000, x => isObj(x) && idOk(x.id) ? {
    id: x.id, title: str(x.title, 200).trim(), seekerId: idOr(x.seekerId), seeker: str(x.seeker, 160), line: str(x.line, 40),
    brief: str(x.brief, 4000), where: str(x.where, 200), budget: str(x.budget, 120), by: day(x.by), stage: str(x.stage, 40) || 'new',
    next: str(x.next, 400), followUp: day(x.followUp), notes: str(x.notes, 4000), fee: str(x.fee, 120), source: str(x.source, 200),
    intakeId: idOr(x.intakeId), log: logOf(x.log), createdAt: iso(x.createdAt), updatedAt: iso(x.updatedAt) } : null);
  out.seekers = listOf(d.seekers, 3000, x => isObj(x) && idOk(x.id) ? {
    id: x.id, name: str(x.name, 160).trim(), kind: pick(x.kind, ['', 'client', 'patron', 'commissioner', 'organisation', 'host', 'maker', 'guest']),
    org: str(x.org, 160), contact: str(x.contact, 600), email: str(x.email, 200).trim(), phone: str(x.phone, 60).trim(),
    interests: str(x.interests, 1000), notes: str(x.notes, 4000), website: /^https?:\/\//.test(String(x.website || '')) ? str(x.website, 300) : '',
    prospectId: idOr(x.prospectId), intakeId: idOr(x.intakeId), followUp: day(x.followUp), followNote: str(x.followNote, 600),
    log: logOf(x.log), createdAt: iso(x.createdAt), updatedAt: iso(x.updatedAt) } : null);
  out.gatherings = listOf(d.gatherings, 1000, x => isObj(x) && idOk(x.id) ? {
    id: x.id, title: str(x.title, 200).trim(), date: day(x.date), place: str(x.place, 200), theme: str(x.theme, 600),
    guests: (Array.isArray(x.guests) ? x.guests.slice(0, 60) : []).filter(isObj).map(g => ({ id: idOr(g.id) || ('g' + Math.random().toString(36).slice(2, 9)), name: str(g.name, 120), world: str(g.world, 120), note: str(g.note, 400), seekerId: idOr(g.seekerId), confirmed: bool(g.confirmed) })),
    status: pick(x.status, ['', 'idea', 'planning', 'invited', 'held']), notes: str(x.notes, 3000), fee: str(x.fee, 120),
    createdAt: iso(x.createdAt), updatedAt: iso(x.updatedAt) } : null);
  out.pairings = listOf(d.pairings, 2000, x => isObj(x) && idOk(x.id) ? {
    id: x.id, a: str(x.a, 160), b: str(x.b, 160), aId: idOr(x.aId), bId: idOr(x.bId), idea: str(x.idea, 2000),
    status: pick(x.status, ['', 'idea', 'suggested', 'met', 'making', 'shown']), notes: str(x.notes, 3000),
    createdAt: iso(x.createdAt), updatedAt: iso(x.updatedAt) } : null);
  out.commissions = listOf(d.commissions, 3000, x => isObj(x) && idOk(x.id) ? {
    id: x.id, title: str(x.title, 200).trim(), questId: idOr(x.questId), seekerId: idOr(x.seekerId), maker: str(x.maker, 160), makerId: idOr(x.makerId),
    fee: str(x.fee, 120), stage: str(x.stage, 40) || 'enquiry', due: day(x.due), notes: str(x.notes, 3000), log: logOf(x.log),
    createdAt: iso(x.createdAt), updatedAt: iso(x.updatedAt) } : null);
  const stages = (v, n) => { const s = []; for (const x of Array.isArray(v) ? v.slice(0, n) : []) if (isObj(x) && idOk(x.id) && !s.some(y => y.id === x.id)) s.push({ id: x.id, name: str(x.name, 60).trim() || 'Stage' }); return s.length ? s : null; };
  out.questStages = stages(d.questStages, 20);
  out.commissionStages = stages(d.commissionStages, 20);
  if (isObj(d.enquiryKinds)) for (const [k, v] of Object.entries(d.enquiryKinds).slice(0, 3000)) if (idOk(k)) out.enquiryKinds[k] = str(v, 40);
  return out;
}
async function cabinetRoute(req, env, json) {
  if (req.method === 'GET') {
    const doc = await env.STORE.get('cabinet', 'json');
    return json(200, doc ? { schema: doc.schema || CABINET_SCHEMA, data: doc.data, rev: doc.rev, savedAt: doc.savedAt } : { schema: CABINET_SCHEMA, data: emptyCabinet(), rev: 0, savedAt: null });
  }
  if (req.method === 'PUT') {
    const text = await req.text();
    if (text.length > CABINET_MAX) return json(413, { error: 'too_big' });
    let body; try { body = JSON.parse(text); } catch { return json(400, { error: 'bad_json' }); }
    if (!isObj(body) || !Number.isInteger(body.baseRev) || body.baseRev < 0) return json(400, { error: 'need_baseRev' });
    const clean = cleanCabinet(body.data);
    if (!clean) return json(400, { error: 'bad_shape' });
    const cur = await env.STORE.get('cabinet', 'json');
    const curRev = (cur && cur.rev) || 0;
    if (body.baseRev !== curRev) return json(409, { error: 'stale', rev: curRev, data: (cur && cur.data) || emptyCabinet(), savedAt: (cur && cur.savedAt) || null });
    const rev = curRev + 1;
    await env.STORE.put('cabinet', JSON.stringify({ schema: CABINET_SCHEMA, data: clean, rev, savedAt: new Date().toISOString(), device: str(body.device, 40) }));
    if (cur && (rev % 10 === 0 || !cur.savedAt || Date.now() - Date.parse(cur.savedAt) > 6 * 3600e3)) {
      await env.STORE.put('cabinetbak:' + cur.savedAt, JSON.stringify(cur), { expirationTtl: 90 * 86400 });
    }
    return json(200, { ok: true, rev, savedAt: new Date().toISOString() });
  }
  return json(405, { error: 'method_not_allowed' });
}
const ENQUIRY_KINDS = ['quest', 'maker', 'host', 'patron', 'gathering', 'other'];
function questFromEnquiry(s) {
  const now = new Date().toISOString();
  const kindWords = { quest: 'Looking for something or an experience', maker: 'Maker or workshop', host: 'Place that could host visits', patron: 'Patron or commissioner', gathering: 'Wants to join a gathering', other: 'Something else' };
  const lines = [
    'From the enquiry page on ' + String(s.receivedAt || '').slice(0, 10) + '.',
    s.kind ? 'They said: ' + (kindWords[s.kind] || s.kind) + '.' : '',
    s.background ? 'About them: ' + s.background : '',
    s.trades ? 'What they are looking for or offer: ' + s.trades : '',
    s.budget ? 'Budget (their words): ' + s.budget : '',
    s.plans ? 'More: ' + s.plans : '',
    'Contact: ' + [s.email, s.phone].filter(Boolean).join(' · '),
  ].filter(Boolean);
  return {
    id: 'q' + crypto.randomUUID().replace(/-/g, '').slice(0, 12), title: str(s.trades || s.name, 200).trim() || str(s.name, 120),
    seekerId: '', seeker: str(s.name, 160), line: '', brief: lines.join('\n').slice(0, 4000), where: str(s.locations, 200),
    budget: str(s.budget, 120), by: '', stage: 'new', next: '', followUp: '', notes: '', fee: '', source: 'Enquiry page',
    intakeId: idOk(s.id) ? s.id : '', log: [{ at: now, text: 'Approved from the enquiry page' }], createdAt: now, updatedAt: now,
  };
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin');
    const allowed = (env.ALLOWED_ORIGINS || 'https://mhccog.github.io').split(',').map(s => s.trim()).filter(Boolean);
    const okOrigin = origin && allowed.includes(origin);
    const cors = okOrigin ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-App-Key', 'Access-Control-Max-Age': '86400', Vary: 'Origin' } : { Vary: 'Origin' };
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors } });
    if (req.method === 'OPTIONS') return new Response(null, { status: okOrigin ? 204 : 403, headers: cors });
    if (origin && !okOrigin) return json(403, { error: 'origin_not_allowed' });
    const url = new URL(req.url);
    if (url.pathname === '/' || url.pathname === '/health') return json(200, { ok: true, service: 'wealth-trade-map-sync' });
    if (!env.APP_KEY || !env.STORE) return json(500, { error: 'not_configured' });
    // Public, write-only sign-up. Everything else needs the passphrase.
    if (url.pathname === '/intake' && req.method === 'POST') return intakeSubmit(req, env, json);
    if (!(await keyOk(req.headers.get('X-App-Key'), env.APP_KEY))) return json(401, { error: 'bad_passphrase' });
    if (url.pathname === '/intake' || url.pathname.startsWith('/intake/')) return intakeRoute(req, env, json, url);
    if (url.pathname === '/check') return json(200, { ok: true });
    if (url.pathname === '/buyers') return buyersRoute(req, env, json, url);
    if (url.pathname === '/cabinet') return cabinetRoute(req, env, json);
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
