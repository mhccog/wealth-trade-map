/* Buyers: a private tab for buyer profiles, matches, introductions and anonymous summaries.
   Private data lives in its own KV key on the sync Worker (/buyers). Every read and write needs the passphrase.
   It is never written to data.json, the synced map document, git, or any committed listen text.
   Offline copy: localStorage "wtm:buyers", removed when the passphrase is forgotten on this device. */
'use strict';
const BUY = {
  data: null, rev: 0, dirty: false, loaded: false, loading: false, conflict: null, state: '',
  view: 'home', open: null, biz: null, q: '', unlocked: false, sources: null, editing: false, summaryFor: null,
};
const BLS = 'wtm:buyers';
const BKEY = () => localStorage.getItem(LS.key);
const DEFAULT_STAGES = [
  { id: 'shortlisted', name: 'Shortlisted' }, { id: 'fee', name: 'Fee agreed' }, { id: 'nda', name: 'Confidentiality agreement' },
  { id: 'introduced', name: 'Introduced' }, { id: 'closed', name: 'Closed' },
];
const emptyBuyers = () => ({ buyers: [], deals: [], stages: DEFAULT_STAGES.map(s => ({ ...s })), sale: {}, summaries: {} });
function normBuyers(d) {
  const e = emptyBuyers(); d = d && typeof d === 'object' ? d : {};
  return { buyers: Array.isArray(d.buyers) ? d.buyers : [], deals: Array.isArray(d.deals) ? d.deals : [], stages: Array.isArray(d.stages) && d.stages.length ? d.stages : e.stages, sale: d.sale && typeof d.sale === 'object' ? d.sale : {}, summaries: d.summaries && typeof d.summaries === 'object' ? d.summaries : {} };
}
const buyerBy = id => BUY.data && BUY.data.buyers.find(b => b.id === id);
const dealBy = id => BUY.data && BUY.data.deals.find(d => d.id === id);
const stageName = id => { const s = BUY.data.stages.find(x => x.id === id); return s ? s.name : id; };
const nowIso = () => new Date().toISOString();
const TRI_LABEL = { '': 'Not known yet', yes: 'Yes', no: 'No', maybe: 'Maybe' };
const gbp = n => n == null || n === '' ? '' : '£' + Number(n).toLocaleString('en-GB');
function budgetText(b) {
  if (b.budgetMin != null && b.budgetMax != null) return gbp(b.budgetMin) + ' to ' + gbp(b.budgetMax);
  if (b.budgetMax != null) return 'Up to ' + gbp(b.budgetMax);
  if (b.budgetMin != null) return 'From ' + gbp(b.budgetMin);
  return '';
}
function parseMoney(s) { s = String(s || '').trim().toLowerCase().replace(/[£,\s]/g, ''); if (!s) return null; const m = s.match(/^(\d+(?:\.\d+)?)(k|m)?$/); if (!m) return NaN; return Math.round(+m[1] * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1)); }

/* ---------------- trade helpers ---------------- */
const indOfBiz = b => (IND.subs || {})[b.sub] || '';
const indById = id => (IND.industries || []).find(i => i.id === id);
function tradeName(t) { if (t.kind === 'cat') return cat(t.id).name; const i = indById(t.id); return i ? i.title : t.id; }
function buyerTradesText(b) { return (b.trades || []).map(tradeName).join(', '); }

/* ---------------- matching: trade and location only ---------------- */
const REGIONS = {
  Scotland: ['scotland', 'edinburgh', 'glasgow', 'aberdeen', 'dundee', 'inverness', 'perth', 'stirling', 'st andrews', 'ayr', 'highlands'],
  Wales: ['wales', 'cardiff', 'swansea', 'newport'],
  'Northern Ireland': ['northern ireland', 'belfast'],
  London: ['london'],
  'South East': ['south east', 'brighton', 'oxford', 'guildford', 'canterbury', 'windsor', 'reading', 'tunbridge wells', 'henley'],
  'South West': ['south west', 'bristol', 'bath', 'exeter', 'plymouth', 'salisbury', 'cheltenham', 'gloucester', 'cornwall', 'devon'],
  'East of England': ['east of england', 'east anglia', 'cambridge', 'norwich', 'ipswich', 'colchester'],
  Midlands: ['midlands', 'birmingham', 'nottingham', 'leicester', 'coventry', 'worcester', 'stratford', 'derby', 'northampton'],
  'North West': ['north west', 'manchester', 'liverpool', 'chester', 'preston', 'lancashire', 'cumbria'],
  'North East': ['north east', 'newcastle', 'durham', 'sunderland', 'yorkshire', 'york', 'leeds', 'sheffield', 'harrogate'],
  'Anywhere in the UK': ['uk', 'united kingdom', 'anywhere', 'nationwide', 'britain', 'great britain', 'england', 'any'],
};
const regionOfTown = town => { const t = String(town || '').toLowerCase(); for (const [r, list] of Object.entries(REGIONS)) if (r !== 'Anywhere in the UK' && list.some(x => t === x || t.includes(x))) return r; return ''; };
function locationMatch(buyer, b) {
  const locs = (buyer.locations || []).map(l => l.trim()).filter(Boolean); if (!locs.length) return null;
  const town = String(b.town || '').toLowerCase(), region = regionOfTown(b.town);
  for (const l of locs) {
    const x = l.toLowerCase();
    if (town && (x === town || town.includes(x) || x.includes(town))) return { kind: 'town', text: 'Same place: ' + b.town };
  }
  for (const l of locs) {
    const x = l.toLowerCase();
    for (const [r, list] of Object.entries(REGIONS)) if (list.includes(x) || r.toLowerCase() === x) {
      if (r === 'Anywhere in the UK') return { kind: 'any', text: 'Buyer looks anywhere in the UK' };
      if (region && r === region) return { kind: 'region', text: 'Same area: ' + r };
    }
  }
  return { kind: 'none', text: '' };
}
// Returns null when there is no trade overlap. Otherwise { score, reasons }.
function matchScore(buyer, b) {
  const trades = buyer.trades || []; if (!trades.length) return null;
  const ind = indOfBiz(b), reasons = []; let score = 0;
  if (ind && trades.some(t => t.kind === 'ind' && t.id === ind)) { score += 3; reasons.push('Same industry: ' + (indById(ind) ? indById(ind).title : ind)); }
  else if (trades.some(t => t.kind === 'cat' && t.id === b.cat)) { score += 2; reasons.push('Same type: ' + cat(b.cat).name); }
  else if (ind && trades.some(t => { if (t.kind !== 'ind') return false; const i = indById(t.id); return i && i.sector === b.cat; })) { score += 1; reasons.push('Related trade in ' + cat(b.cat).name); }
  if (!score) return null;
  const lm = locationMatch(buyer, b);
  if (lm && lm.kind !== 'none') { score += lm.kind === 'town' ? 2 : lm.kind === 'region' ? 1 : 0.5; reasons.push(lm.text); }
  else if (lm && lm.kind === 'none') reasons.push('Different area from the buyer’s list');
  const sale = BUY.data && BUY.data.sale[b.id];
  if (sale && sale.open) { score += 1; reasons.push('You marked it open to selling'); }
  return { score, reasons };
}
function matchesForBuyer(buyer, n = 8) {
  return S.businesses.map(b => ({ b, m: matchScore(buyer, b) })).filter(x => x.m).sort((x, y) => y.m.score - x.m.score || x.b.name.localeCompare(y.b.name)).slice(0, n);
}
function matchesForBiz(b, n = 6) {
  if (!BUY.data) return [];
  return BUY.data.buyers.map(buyer => ({ buyer, m: matchScore(buyer, b) })).filter(x => x.m).sort((x, y) => y.m.score - x.m.score || x.buyer.name.localeCompare(y.buyer.name)).slice(0, n);
}

/* ---------------- storage & sync ---------------- */
function bSaveLocal() { try { if (BUY.data) localStorage.setItem(BLS, JSON.stringify({ data: BUY.data, rev: BUY.rev, dirty: BUY.dirty })); } catch (e) { } }
function bForgetLocal() { try { localStorage.removeItem(BLS); } catch (e) { } BUY.data = null; BUY.rev = 0; BUY.dirty = false; BUY.loaded = false; BUY.unlocked = false; BUY.conflict = null; }
function bHeaders() { return { 'X-App-Key': BKEY() || '' }; }
async function bLoad(force) {
  const k = BKEY(); if (!k) { bForgetLocal(); return; }
  if (PREVIEW) {   // preview copies never contact the Worker: buyers stay on this device only
    if (!BUY.data) { try { const c = JSON.parse(localStorage.getItem(BLS) || 'null'); if (c && c.data) BUY.data = normBuyers(c.data); } catch (e) { } }
    if (!BUY.data) BUY.data = emptyBuyers();
    BUY.loaded = true; BUY.unlocked = true; BUY.dirty = false; BUY.state = 'Preview: stays on this device'; return;
  }
  if (BUY.loading || (BUY.loaded && !force)) return;
  BUY.loading = true;
  if (!BUY.data) { try { const c = JSON.parse(localStorage.getItem(BLS) || 'null'); if (c && c.data) { BUY.data = normBuyers(c.data); BUY.rev = c.rev || 0; BUY.dirty = !!c.dirty; } } catch (e) { } }
  try {
    const r = await fetch(SYNC_URL + '/buyers', { headers: bHeaders(), cache: 'no-store' });
    if (r.status === 401) { localStorage.removeItem(LS.key); bForgetLocal(); render(); return; }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    if (BUY.dirty) {
      if (j.rev === BUY.rev) { BUY.unlocked = true; BUY.loaded = true; bPush(); }
      else { BUY.conflict = { data: normBuyers(j.data), rev: j.rev }; BUY.unlocked = true; BUY.loaded = true; }
    } else { BUY.data = normBuyers(j.data); BUY.rev = j.rev || 0; BUY.unlocked = true; BUY.loaded = true; BUY.conflict = null; bSaveLocal(); }
    BUY.state = BUY.dirty ? 'Not saved yet' : 'Saved privately ✓';
  } catch (e) {
    BUY.unlocked = !!BKEY(); BUY.loaded = true; if (!BUY.data) BUY.data = emptyBuyers();
    BUY.state = 'Offline · showing the copy on this device';
  } finally { BUY.loading = false; }
  render();
}
let bPushTimer = null, bPushing = false;
function bCommit(opts = {}) {
  if (!BUY.data) return;
  BUY.dirty = true; bSaveLocal(); BUY.state = 'Saving…';
  if (!opts.quiet) render();
  clearTimeout(bPushTimer); bPushTimer = setTimeout(bPush, 900);
}
async function bPush(force) {
  if (PREVIEW) { BUY.dirty = false; BUY.state = 'Preview: stays on this device'; bSaveLocal(); renderBuyers(); return; }
  if (!BKEY() || !BUY.dirty || !BUY.data) return;
  if (BUY.conflict && !force) return;
  if (bPushing) { clearTimeout(bPushTimer); bPushTimer = setTimeout(bPush, 800); return; }
  bPushing = true; const snap = JSON.stringify(BUY.data);
  try {
    const r = await fetch(SYNC_URL + '/buyers', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...bHeaders() }, body: JSON.stringify({ baseRev: BUY.rev, data: BUY.data, device }) });
    if (r.status === 401) { localStorage.removeItem(LS.key); bForgetLocal(); render(); return; }
    if (r.status === 409) { const j = await r.json(); BUY.conflict = { data: normBuyers(j.data), rev: j.rev }; BUY.state = 'Newer changes on another device'; render(); return; }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json(); BUY.rev = j.rev; BUY.conflict = null;
    if (JSON.stringify(BUY.data) === snap) BUY.dirty = false;
    bSaveLocal(); BUY.state = BUY.dirty ? 'Saving…' : 'Saved privately ✓';
    if (BUY.dirty) { clearTimeout(bPushTimer); bPushTimer = setTimeout(bPush, 600); }
  } catch (e) { BUY.state = 'Offline · will save when back online'; clearTimeout(bPushTimer); bPushTimer = setTimeout(bPush, 20000); }
  finally { bPushing = false; }
  bPaintState();
}
function bPaintState() { const el = $('#bstate'); if (el) el.textContent = BUY.state || ''; }
async function loadSources() {
  if (BUY.sources) return;
  try { const r = await fetch('buyer-sources.json'); if (r.ok) BUY.sources = await r.json(); } catch (e) { }
  BUY.sources = BUY.sources || { groups: [], items: [] };
  renderBuyers();
}

/* ---------------- listen ---------------- */
const bListen = (key, label) => listenBtn(key, label, 'blisten');

/* ---------------- views ---------------- */
function sourcesHtml() {
  const s = BUY.sources; if (!s) return '<p class="bmuted">Loading…</p>';
  return '<section class="bsec" data-lkey="buyers:sources"><div class="bsec-h"><h2>Where to find buyers</h2>' + bListen('buyers:sources', 'Listen: Where to find buyers') + '</div>' +
    '<p class="bmuted">Real organisations, UK first. Links checked ' + esc(s.checked || '') + '. None of them lists private contact details here.</p>' +
    s.groups.map(g => { const items = s.items.filter(i => i.group === g.id); if (!items.length) return ''; return '<div class="bsgroup"><h3>' + esc(g.name) + '</h3><p class="bmuted">' + esc(g.note || '') + '</p><div class="bslist">' +
      items.map(i => '<a class="bsitem" href="' + esc(i.url) + '" target="_blank" rel="noopener"><span class="bsname">' + esc(i.name) + '</span><span class="bswhere">' + esc(i.where) + '</span><span class="bswhat">' + esc(i.what) + '</span></a>').join('') + '</div></div>'; }).join('') + '</section>';
}
function lockedHtml() {
  return '<div class="buyers"><section class="block-card"><div class="block-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg></div>' +
    '<h2>Buyers are private</h2><p>Buyer profiles, introductions and sale notes are locked. Enter your passphrase to see and edit them. They are never shown on the public map.</p>' +
    (PREVIEW ? '' : '<button class="btn primary" data-bact="unlock">Enter passphrase</button>') + '</section>' + sourcesHtml() + '</div>';
}
function subnav() {
  const tabs = [['home', 'Overview'], ['buyers', 'Buyers'], ['deals', 'Introductions'], ['sources', 'Find buyers']];
  return '<div class="bsub" role="tablist">' + tabs.map(([v, n]) => '<button role="tab" data-bact="view" data-view="' + v + '" aria-selected="' + ((BUY.view === v) || (v === 'buyers' && BUY.view === 'buyer') || (v === 'deals' && (BUY.view === 'deal' || BUY.view === 'biz'))) + '">' + n + '</button>').join('') + '</div>';
}
function dealLine(d) {
  const by = buyerBy(d.buyerId), b = bizBy(d.businessId);
  return '<button class="brow" data-bact="deal" data-id="' + esc(d.id) + '"><span class="brow-t">' + esc(by ? by.name || 'Unnamed buyer' : 'Deleted buyer') + ' <span class="bmuted">and</span> ' + esc(b ? b.name : 'Removed business') + '</span><span class="bstage">' + esc(stageName(d.stage)) + '</span></button>';
}
// One clear next action, calm progress.
function nextAction() {
  const D = BUY.data, last = D.stages[D.stages.length - 1].id;
  if (!D.buyers.length) return { text: 'Add your first buyer.', why: 'Start with someone you have met or spoken to. Nothing is added for you.', act: 'addbuyer', label: 'Add a buyer' };
  const open = D.deals.filter(d => d.stage !== last);
  const noFunds = D.buyers.find(b => !b.fundsChecked);
  const order = D.stages.map(s => s.id);
  const sorted = open.slice().sort((a, b) => order.indexOf(a.stage) - order.indexOf(b.stage));
  const d = sorted[0];
  if (d) {
    const by = buyerBy(d.buyerId), b = bizBy(d.businessId), i = order.indexOf(d.stage), nx = D.stages[i + 1];
    const who = (by ? by.name || 'this buyer' : 'this buyer') + ' and ' + (b ? b.name : 'the business');
    const hints = { shortlisted: 'Agree your fee in writing before you introduce anyone.', fee: 'Ask the buyer to sign a confidentiality agreement before sharing the name.', nda: 'Introduce them in person, and stay for the first meeting.', introduced: 'Keep in touch while they talk, and bring in a solicitor when it gets serious.' };
    return { text: 'Next: move ' + who + ' on from “' + stageName(d.stage) + '”' + (nx ? ' to “' + nx.name + '”.' : '.'), why: hints[d.stage] || 'Check what this introduction needs next.', act: 'deal', id: d.id, label: 'Open introduction' };
  }
  if (noFunds) return { text: 'Check the funds of ' + (noFunds.name || 'a buyer') + '.', why: 'Only introduce a buyer once you know their money is real, for example through their accountant.', act: 'buyer', id: noFunds.id, label: 'Open buyer' };
  const withMatch = D.buyers.find(b => matchesForBuyer(b, 1).length);
  if (withMatch) return { text: 'Look at the best matches for ' + (withMatch.name || 'a buyer') + '.', why: 'Matches use trade and location only. They do not mean a business is for sale.', act: 'buyer', id: withMatch.id, label: 'See matches' };
  return { text: 'Add the trades each buyer wants.', why: 'Matches need at least one trade on the buyer’s profile.', act: 'view', view: 'buyers', label: 'Open buyers' };
}
function progressHtml() {
  const D = BUY.data; if (!D.deals.length) return '';
  return '<div class="bprog">' + D.stages.map(s => '<span class="bprog-s"><b>' + D.deals.filter(d => d.stage === s.id).length + '</b>' + esc(s.name) + '</span>').join('') + '</div>';
}
function homeHtml() {
  const D = BUY.data, n = nextAction();
  return '<section class="bnext" data-lkey="buyers:home"><div class="bsec-h"><span class="beyebrow">Your next step</span>' + bListen('buyers:home', 'Listen: overview') + '</div><h2>' + esc(n.text) + '</h2><p>' + esc(n.why) + '</p>' +
    '<button class="btn primary" data-bact="' + n.act + '"' + (n.id ? ' data-id="' + esc(n.id) + '"' : '') + (n.view ? ' data-view="' + n.view + '"' : '') + '>' + esc(n.label) + '</button></section>' +
    '<div class="bstats"><span><b>' + D.buyers.length + '</b>buyers</span><span><b>' + D.buyers.filter(b => b.fundsChecked).length + '</b>funds checked</span><span><b>' + D.deals.length + '</b>introductions</span><span><b>' + Object.values(D.sale).filter(s => s.open).length + '</b>marked open to selling</span></div>' +
    progressHtml() +
    (D.deals.length ? '<section class="bsec"><div class="bsec-h"><h3>Introductions</h3><button class="mini" data-bact="stages">Edit stages</button></div>' + D.deals.slice().reverse().slice(0, 6).map(dealLine).join('') + '</section>' : '') +
    '<p class="bnote">Matches are based on trade and location only. The map does not say whether a business is for sale or what it is worth.</p>' +
    '<p class="bnote"><a href="https://mhccog.github.io/legacy-buyers/" target="_blank" rel="noopener">Legacy Buyers workspace ›</a> <span class="bmuted">The buyer side: today, pipeline, follow-ups, prospects and sign-ups. Same private buyer list.</span></p>';
}
function buyerRow(b) {
  const m = matchesForBuyer(b, 99).length;
  return '<button class="brow" data-bact="buyer" data-id="' + esc(b.id) + '"><span class="brow-t">' + esc(b.name || 'Unnamed buyer') + (b.fundsChecked ? ' <span class="bok" title="Funds checked">✓ funds</span>' : '') + '</span><span class="brow-s">' + esc(buyerTradesText(b) || 'No trades yet') + (budgetText(b) ? ' · ' + esc(budgetText(b)) : '') + '</span><span class="brow-m">' + m + ' match' + (m === 1 ? '' : 'es') + '</span></button>';
}
function buyersHtml() {
  const q = BUY.q.trim().toLowerCase();
  const list = BUY.data.buyers.filter(b => !q || [b.name, b.contact, buyerTradesText(b), (b.locations || []).join(' '), b.source, b.notes].join(' ').toLowerCase().includes(q));
  return '<div class="bbar"><input type="search" id="bq" placeholder="Search buyers…" value="' + esc(BUY.q) + '" aria-label="Search buyers"><button class="btn primary" data-bact="addbuyer">Add a buyer</button></div>' +
    (list.length ? '<div class="blist">' + list.map(buyerRow).join('') + '</div>' : '<div class="empty">' + (BUY.data.buyers.length ? 'No buyers match that search.' : 'No buyers yet. Add the first one when you meet them.') + '</div>');
}
function tri(label, v) { return '<div class="bkv"><span>' + esc(label) + '</span><b>' + esc(TRI_LABEL[v || ''] || 'Not known yet') + '</b></div>'; }
function matchItemBiz(buyer, x) {
  const b = x.b, sale = BUY.data.sale[b.id], existing = BUY.data.deals.find(d => d.buyerId === buyer.id && d.businessId === b.id);
  return '<div class="bmatch"><div class="bmatch-h"><button class="blink" data-act="open" data-id="' + esc(b.id) + '">' + esc(b.name) + '</button><span class="bmuted">' + esc(b.sub || cat(b.cat).name) + ' · ' + esc(b.town) + '</span>' + (sale && sale.open ? '<span class="bopen">Open to selling' + (sale.askingPrice != null ? ' · asking ' + gbp(sale.askingPrice) : '') + '</span>' : '') + '</div>' +
    '<div class="bwhy">' + esc(x.m.reasons.join(' · ')) + '</div><div class="row">' +
    (existing ? '<button class="mini" data-bact="deal" data-id="' + esc(existing.id) + '">Introduction: ' + esc(stageName(existing.stage)) + '</button>' : '<button class="mini" data-bact="shortlist" data-buyer="' + esc(buyer.id) + '" data-biz="' + esc(b.id) + '">Shortlist introduction</button>') +
    '<button class="mini" data-bact="summary" data-biz="' + esc(b.id) + '">Anonymous summary</button><button class="mini" data-bact="biz" data-biz="' + esc(b.id) + '">Sale notes</button></div></div>';
}
function buyerHtml(b) {
  if (!b) return '<p>That buyer is gone.</p>';
  const ms = matchesForBuyer(b, 10), deals = BUY.data.deals.filter(d => d.buyerId === b.id);
  return '<button class="bback" data-bact="view" data-view="buyers">‹ Buyers</button>' +
    '<section class="bprofile" data-lkey="buyer:' + esc(b.id) + '"><div class="bsec-h"><h2>' + esc(b.name || 'Unnamed buyer') + '</h2>' + bListen('buyer:' + b.id, 'Listen: buyer profile') + '</div>' +
    '<div class="bkv"><span>Contact</span><b>' + esc(b.contact || '—') + '</b></div>' +
    '<div class="bkv"><span>Trades wanted</span><b>' + esc(buyerTradesText(b) || '—') + '</b></div>' +
    '<div class="bkv"><span>Budget</span><b>' + esc(budgetText(b) || '—') + '</b></div>' +
    '<div class="bkv"><span>Locations</span><b>' + esc((b.locations || []).join(', ') || '—') + '</b></div>' +
    tri('Would run it day to day', b.runsDayToDay) + tri('Would keep the name', b.keepName) + tri('Would keep the craft', b.keepCraft) + tri('Would keep the staff', b.keepStaff) +
    '<div class="bkv"><span>Funds checked</span><b>' + (b.fundsChecked ? 'Yes' : 'Not yet') + '</b></div>' +
    '<div class="bkv"><span>Source</span><b>' + esc(b.source || '—') + '</b></div>' +
    (b.notes ? '<div class="bkv bnotes"><span>Notes</span><b>' + esc(b.notes) + '</b></div>' : '') +
    '<div class="row bacts"><button class="mini" data-bact="editbuyer" data-id="' + esc(b.id) + '">Edit</button><button class="mini bdel" data-bact="delbuyer" data-id="' + esc(b.id) + '">Delete buyer</button></div></section>' +
    (deals.length ? '<section class="bsec"><h3>Introductions</h3>' + deals.map(dealLine).join('') + '</section>' : '') +
    '<section class="bsec"><h3>Best-fitting businesses</h3><p class="bmuted">Matched on trade and location only. A match does not mean the business is for sale.</p>' +
    (ms.length ? ms.map(x => matchItemBiz(b, x)).join('') : '<p class="bmuted">' + ((b.trades || []).length ? 'No businesses on the map share these trades yet.' : 'Add the trades this buyer wants to see matches.') + '</p>') + '</section>';
}
function dealsHtml() {
  const D = BUY.data;
  return '<div class="bbar"><h2 class="bh2">Introductions</h2><button class="mini" data-bact="stages">Edit stages</button></div>' + progressHtml() +
    (D.stages.map(s => { const ds = D.deals.filter(d => d.stage === s.id); return ds.length ? '<section class="bsec"><h3>' + esc(s.name) + ' <span class="bmuted">' + ds.length + '</span></h3>' + ds.map(dealLine).join('') + '</section>' : ''; }).join('') || '<div class="empty">No introductions yet. Open a buyer and shortlist one of their matches.</div>');
}
function dealHtml(d) {
  if (!d) return '<p>That introduction is gone.</p>';
  const by = buyerBy(d.buyerId), b = bizBy(d.businessId), i = BUY.data.stages.findIndex(s => s.id === d.stage);
  return '<button class="bback" data-bact="view" data-view="deals">‹ Introductions</button>' +
    '<section class="bprofile" data-lkey="deal:' + esc(d.id) + '"><div class="bsec-h"><h2>' + esc(by ? by.name || 'Unnamed buyer' : 'Deleted buyer') + ' and ' + esc(b ? b.name : 'Removed business') + '</h2>' + bListen('deal:' + d.id, 'Listen: introduction') + '</div>' +
    '<div class="bstages">' + BUY.data.stages.map((s, k) => '<button class="bstagebtn' + (k < i ? ' past' : '') + '" data-bact="setstage" data-id="' + esc(d.id) + '" data-stage="' + esc(s.id) + '" aria-pressed="' + (s.id === d.stage) + '">' + esc(s.name) + '</button>').join('') + '</div>' +
    '<label class="blabel" for="dnote">Notes</label><textarea id="dnote" class="binput" rows="3" data-dnote="' + esc(d.id) + '" placeholder="Fee agreed in writing? Confidentiality agreement signed?">' + esc(d.note || '') + '</textarea>' +
    '<div class="row bacts">' + (by ? '<button class="mini" data-bact="buyer" data-id="' + esc(by.id) + '">Open buyer</button>' : '') + (b ? '<button class="mini" data-bact="summary" data-biz="' + esc(b.id) + '">Anonymous summary</button><button class="mini" data-bact="biz" data-biz="' + esc(b.id) + '">Sale notes</button>' : '') + '<button class="mini bdel" data-bact="deldeal" data-id="' + esc(d.id) + '">Remove introduction</button></div></section>';
}
function bizHtml(id) {
  const b = bizBy(id); if (!b) return '<p>That business is gone.</p>';
  const sale = BUY.data.sale[id] || { open: false, askingPrice: null, note: '' }, ms = matchesForBiz(b, 8);
  return '<button class="bback" data-bact="view" data-view="deals">‹ Back</button>' +
    '<section class="bprofile" data-lkey="salebiz:' + esc(id) + '"><div class="bsec-h"><h2>' + esc(b.name) + '</h2>' + bListen('salebiz:' + id, 'Listen: business sale notes') + '</div><p class="bmuted">' + esc(b.sub || '') + ' · ' + esc(b.town) + '</p>' +
    '<p class="bnote">Private to you. Marking a business here does not change the map and is never shown publicly.</p>' +
    '<label class="bcheck"><input type="checkbox" data-saleopen="' + esc(id) + '"' + (sale.open ? ' checked' : '') + '> Open to selling (you heard this yourself)</label>' +
    '<label class="blabel">Asking price (£, optional)</label><input class="binput" inputmode="decimal" data-saleprice="' + esc(id) + '" value="' + esc(sale.askingPrice != null ? sale.askingPrice : '') + '" placeholder="e.g. 450000 or 450k">' +
    '<label class="blabel">Private note</label><textarea class="binput" rows="2" data-salenote="' + esc(id) + '">' + esc(sale.note || '') + '</textarea>' +
    '<div class="row bacts"><button class="mini" data-bact="summary" data-biz="' + esc(id) + '">Anonymous summary</button><button class="mini" data-act="open" data-id="' + esc(id) + '">Open on the map list</button></div></section>' +
    '<section class="bsec"><h3>Best-fitting buyers</h3><p class="bmuted">Matched on trade and location only.</p>' +
    (ms.length ? ms.map(x => '<div class="bmatch"><div class="bmatch-h"><button class="blink" data-bact="buyer" data-id="' + esc(x.buyer.id) + '">' + esc(x.buyer.name || 'Unnamed buyer') + '</button>' + (budgetText(x.buyer) ? '<span class="bmuted">' + esc(budgetText(x.buyer)) + '</span>' : '') + '</div><div class="bwhy">' + esc(x.m.reasons.join(' · ')) + '</div></div>').join('') : '<p class="bmuted">No buyers match this trade yet.</p>') + '</section>';
}

/* ---------------- anonymous summary ---------------- */
const SUM_FIELDS = [['headline', 'Headline'], ['trade', 'Trade'], ['location', 'Location'], ['about', 'About the business'], ['known', 'What it is known for'], ['asking', 'Asking price'], ['looking', 'What the owner hopes for']];
function defaultSummary(b) {
  const ind = indOfBiz(b), sale = BUY.data.sale[b.id];
  return { headline: 'Established ' + (ind && indById(ind) ? indById(ind).title.toLowerCase().replace(/s$/, '') : (b.sub || 'heritage').toLowerCase()) + ' business', trade: (b.sub || '') + (ind && indById(ind) ? ' (' + indById(ind).title + ')' : ''), location: 'United Kingdom', about: '', known: '', asking: sale && sale.open && sale.askingPrice != null ? gbp(sale.askingPrice) : '', looking: '' };
}
function summaryOf(id) { const b = bizBy(id); const s = BUY.data.summaries[id]; return s && s.fields ? s : { fields: defaultSummary(b), permission: false }; }
function summaryText(id) { const s = summaryOf(id); return SUM_FIELDS.map(([k, l]) => s.fields[k] ? l + ': ' + s.fields[k] : '').filter(Boolean).join('\n'); }
function summaryHtml(id) {
  const b = bizBy(id); if (!b) return '<p>That business is gone.</p>';
  const s = summaryOf(id);
  return '<button class="bback" data-bact="view" data-view="deals">‹ Back</button>' +
    '<div class="bwarn"><b>Before you share:</b> get the owner’s permission first. Check every line for anything that could identify the business, such as its name, street, website, phone number or a famous detail.</div>' +
    '<p class="bmuted">Private reference, not part of the summary: ' + esc(b.name) + ', ' + esc(b.town) + '.</p>' +
    '<section class="bsummary" id="bsummary" data-lkey="summary:' + esc(id) + '"><div class="bsec-h"><span class="beyebrow">Anonymous summary</span>' + bListen('summary:' + id, 'Listen: anonymous summary') + '</div>' +
    SUM_FIELDS.map(([k, l]) => '<label class="blabel">' + esc(l) + '</label><textarea class="binput bsum" rows="' + (k === 'about' || k === 'known' || k === 'looking' ? 3 : 1) + '" data-sum="' + esc(id) + '" data-f="' + k + '" placeholder="' + (k === 'location' ? 'Keep it broad, e.g. the region' : '') + '">' + esc(s.fields[k] || '') + '</textarea>').join('') +
    '<label class="bcheck"><input type="checkbox" data-sumperm="' + esc(id) + '"' + (s.permission ? ' checked' : '') + '> The owner has given permission to share this summary</label></section>' +
    '<div class="row bacts"><button class="btn" data-bact="copysum" data-biz="' + esc(id) + '">Copy text</button><button class="btn" data-bact="printsum" data-biz="' + esc(id) + '">Print / save as PDF</button><button class="mini" data-bact="resetsum" data-biz="' + esc(id) + '">Start again</button></div>';
}
function printSummary(id) {
  const s = summaryOf(id);
  if (!s.permission) { toast('Tick the permission box once the owner agrees'); }
  const w = window.open('', '_blank'); if (!w) { toast('Allow pop-ups to print'); return; }
  w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>Anonymous business summary</title><style>body{font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;color:#1d1d1f;max-width:680px;margin:48px auto;padding:0 24px}h1{font-size:24px;margin:0 0 18px}dt{color:#6e6e73;font-size:13px;margin-top:14px}dd{margin:2px 0 0;white-space:pre-wrap}p.f{color:#6e6e73;font-size:12px;margin-top:36px}</style></head><body><h1>' + esc(s.fields.headline || 'Anonymous business summary') + '</h1><dl>' +
    SUM_FIELDS.filter(([k]) => k !== 'headline' && s.fields[k]).map(([k, l]) => '<dt>' + esc(l) + '</dt><dd>' + esc(s.fields[k]) + '</dd>').join('') + '</dl><p class="f">Shared privately. Details that identify the business are left out.</p></body></html>');
  w.document.close(); setTimeout(() => { w.focus(); w.print(); }, 300);
}

/* ---------------- business card addition (only when unlocked) ---------------- */
function buyersOnCard(b) {
  if (!BUY.unlocked || !BUY.data) return '';
  const ms = matchesForBiz(b, 3), sale = BUY.data.sale[b.id];
  return '<details class="bbiz"><summary>Buyers' + (ms.length ? ' · ' + ms.length + ' possible match' + (ms.length === 1 ? '' : 'es') : '') + (sale && sale.open ? ' · <span class="bopen">open to selling</span>' : '') + '</summary>' +
    (ms.length ? '<ul>' + ms.map(x => '<li><button class="blink" data-bact="buyer" data-id="' + esc(x.buyer.id) + '">' + esc(x.buyer.name || 'Unnamed buyer') + '</button> <span class="bwhy">' + esc(x.m.reasons.join(' · ')) + '</span></li>').join('') + '</ul>' : '<p class="bmuted">No buyers match this trade yet.</p>') +
    '<p class="bmuted">Matched on trade and location only. Private to you.</p><div class="row"><button class="mini" data-bact="biz" data-biz="' + esc(b.id) + '">Sale notes</button><button class="mini" data-bact="summary" data-biz="' + esc(b.id) + '">Anonymous summary</button></div></details>';
}

/* ---------------- render ---------------- */
function renderBuyers() {
  const pane = $('#pane-buyers'); if (!pane) return;
  loadSourcesSoon();
  const unlocked = !!BKEY();   // preview copies also need the passphrase; they just never contact the Worker
  if (!unlocked) { if (BUY.data) bForgetLocal(); pane.innerHTML = lockedHtml(); return; }
  if (!BUY.loaded) { bLoad(); pane.innerHTML = '<div class="buyers"><p class="bmuted">Opening your private buyers…</p></div>' + ''; return; }
  if (!BUY.data) BUY.data = emptyBuyers();
  const st = pane.scrollTop;
  let body = '';
  if (BUY.view === 'home') body = homeHtml();
  else if (BUY.view === 'buyers') body = buyersHtml();
  else if (BUY.view === 'buyer') body = buyerHtml(buyerBy(BUY.open));
  else if (BUY.view === 'deals') body = dealsHtml();
  else if (BUY.view === 'deal') body = dealHtml(dealBy(BUY.open));
  else if (BUY.view === 'biz') body = bizHtml(BUY.biz);
  else if (BUY.view === 'summary') body = summaryHtml(BUY.biz);
  else if (BUY.view === 'sources') body = sourcesHtml();
  const conflict = BUY.conflict ? '<div class="bconflict"><b>Another device saved newer buyer changes.</b> Your unsaved changes on this device are kept until you choose.<div class="row"><button class="mini" data-bact="taketheirs">Use the newer version</button><button class="mini" data-bact="keepmine">Keep mine</button></div></div>' : '';
  pane.innerHTML = '<div class="buyers"><div class="bhead"><h2 class="btitle">Buyers</h2><span id="bstate" class="bstate">' + esc(PREVIEW ? 'Preview: stays on this device' : BUY.state) + '</span></div>' + conflict + subnav() + body + '</div>';
  pane.scrollTop = st;
}
let sourcesStarted = false;
function loadSourcesSoon() { if (!sourcesStarted) { sourcesStarted = true; loadSources(); } }
function goBuyers(view, opts = {}) { BUY.view = view; Object.assign(BUY, opts); setTab('buyers'); render(); const p = $('#pane-buyers'); if (p) p.scrollTop = 0; }

/* ---------------- forms ---------------- */
function tradeChecks(b) {
  const has = t => (b.trades || []).some(x => x.kind === t.kind && x.id === t.id);
  return S.categories.map(c => { const inds = (IND.industries || []).filter(i => i.sector === c.id); return '<fieldset class="btrades"><legend><label><input type="checkbox" name="t" value="cat:' + esc(c.id) + '"' + (has({ kind: 'cat', id: c.id }) ? ' checked' : '') + '> <b>' + esc(c.name) + '</b> (whole type)</label></legend>' +
    inds.map(i => '<label><input type="checkbox" name="t" value="ind:' + esc(i.id) + '"' + (has({ kind: 'ind', id: i.id }) ? ' checked' : '') + '> ' + esc(i.title) + '</label>').join('') + '</fieldset>'; }).join('');
}
function triSelect(name, label, v) { return '<label class="blabel">' + label + '</label><select class="binput" name="' + name + '">' + ['', 'yes', 'no', 'maybe'].map(x => '<option value="' + x + '"' + ((v || '') === x ? ' selected' : '') + '>' + TRI_LABEL[x] + '</option>').join('') + '</select>'; }
function buyerForm(b) {
  const isNew = !b; b = b || { trades: [], locations: [] };
  dialog('<h2>' + (isNew ? 'Add a buyer' : 'Edit buyer') + '</h2><div class="bform">' +
    '<label class="blabel">Name</label><input class="binput" name="name" value="' + esc(b.name || '') + '" required>' +
    '<label class="blabel">Contact (phone, email or how you met)</label><input class="binput" name="contact" value="' + esc(b.contact || '') + '">' +
    '<label class="blabel">Trades wanted</label><div class="btradepick">' + tradeChecks(b) + '</div>' +
    '<div class="btwo"><div><label class="blabel">Budget from (£)</label><input class="binput" name="bmin" inputmode="decimal" value="' + esc(b.budgetMin != null ? b.budgetMin : '') + '" placeholder="e.g. 250k"></div><div><label class="blabel">Budget to (£)</label><input class="binput" name="bmax" inputmode="decimal" value="' + esc(b.budgetMax != null ? b.budgetMax : '') + '" placeholder="e.g. 1m"></div></div>' +
    '<label class="blabel">Locations (separate with commas)</label><input class="binput" name="locations" value="' + esc((b.locations || []).join(', ')) + '" placeholder="e.g. Edinburgh, Scotland, Anywhere in the UK">' +
    triSelect('runs', 'Would run it day to day', b.runsDayToDay) + triSelect('keepName', 'Plans to keep the name', b.keepName) + triSelect('keepCraft', 'Plans to keep the craft', b.keepCraft) + triSelect('keepStaff', 'Plans to keep the staff', b.keepStaff) +
    '<label class="bcheck"><input type="checkbox" name="funds"' + (b.fundsChecked ? ' checked' : '') + '> Funds checked</label>' +
    '<label class="blabel">Where they came from</label><input class="binput" name="source" value="' + esc(b.source || '') + '" placeholder="e.g. met at a trade fair">' +
    '<label class="blabel">Notes</label><textarea class="binput" name="notes" rows="3">' + esc(b.notes || '') + '</textarea></div>' +
    '<div class="btns"><button value="cancel" class="btn ghost" formnovalidate>Cancel</button><button value="ok" class="btn primary">Save</button></div>',
    f => {
      const mn = parseMoney(f.bmin.value), mx = parseMoney(f.bmax.value);
      if (Number.isNaN(mn) || Number.isNaN(mx)) { toast('Budget should be a number, like 250000 or 250k'); return false; }
      const trades = [...f.querySelectorAll('input[name=t]:checked')].map(i => { const [kind, id] = i.value.split(':'); return { kind, id }; });
      const vals = { name: f.name.value.trim(), contact: f.contact.value.trim(), trades, budgetMin: mn, budgetMax: mx, locations: f.locations.value.split(',').map(s => s.trim()).filter(Boolean), runsDayToDay: f.runs.value, keepName: f.keepName.value, keepCraft: f.keepCraft.value, keepStaff: f.keepStaff.value, fundsChecked: f.funds.checked, source: f.source.value.trim(), notes: f.notes.value.trim(), updatedAt: nowIso() };
      if (isNew) { const nb = { id: 'b' + uid(), createdAt: nowIso(), ...vals }; BUY.data.buyers.push(nb); bCommit(); goBuyers('buyer', { open: nb.id }); }
      else { Object.assign(b, vals); bCommit(); }
      toast('Saved'); return true;
    });
}
function stagesForm() {
  const draw = () => BUY.data.stages.map((s, i) => '<div class="bstageedit"><input class="binput" data-stagename="' + esc(s.id) + '" value="' + esc(s.name) + '"><button type="button" class="mini" data-smove="-1" data-sid="' + esc(s.id) + '" aria-label="Move up"' + (i === 0 ? ' disabled' : '') + '>↑</button><button type="button" class="mini" data-smove="1" data-sid="' + esc(s.id) + '" aria-label="Move down"' + (i === BUY.data.stages.length - 1 ? ' disabled' : '') + '>↓</button><button type="button" class="mini bdel" data-sdel="' + esc(s.id) + '" aria-label="Remove stage">Remove</button></div>').join('');
  dialog('<h2>Deal stages</h2><p class="hint">Rename, reorder, add or remove stages. Removing a stage moves its introductions to the stage before it.</p><div id="bstagebox">' + draw() + '</div><button type="button" class="mini" id="bstageadd">+ Add a stage</button><div class="btns"><button value="ok" class="btn primary">Done</button></div>', () => true);
  const box = $('#bstagebox');
  const refresh = () => { box.innerHTML = draw(); bCommit({ quiet: true }); };
  $('#dlgform').addEventListener('click', e => {
    const mv = e.target.closest('[data-smove]'); if (mv) { const st = BUY.data.stages, i = st.findIndex(s => s.id === mv.dataset.sid), j = i + (+mv.dataset.smove); if (j >= 0 && j < st.length) { [st[i], st[j]] = [st[j], st[i]]; refresh(); } return; }
    const del = e.target.closest('[data-sdel]'); if (del) { const st = BUY.data.stages; if (st.length < 2) { toast('Keep at least one stage'); return; } const i = st.findIndex(s => s.id === del.dataset.sdel); const n = BUY.data.deals.filter(d => d.stage === st[i].id).length;
      askConfirm('Remove the stage “' + st[i].name + '”?', n ? n + ' introduction' + (n === 1 ? '' : 's') + ' will move to the stage before it.' : '', 'Remove').then(ok => { if (!ok) return; const fallback = st[i - 1] || st[i + 1]; BUY.data.deals.forEach(d => { if (d.stage === st[i].id) d.stage = fallback.id; }); st.splice(i, 1); refresh(); $('#dlg').showModal(); });
      return; }
  });
  box.addEventListener('input', e => { const s = BUY.data.stages.find(x => x.id === e.target.dataset.stagename); if (s) { s.name = e.target.value.trim() || s.name; bCommit({ quiet: true }); } });
  $('#bstageadd').onclick = () => { BUY.data.stages.push({ id: 's' + uid(), name: 'New stage' }); refresh(); };
}

/* ---------------- events ---------------- */
document.addEventListener('click', e => {
  const a = e.target.closest('[data-bact]'); if (!a) return;
  e.preventDefault(); e.stopPropagation();
  const act = a.dataset.bact, id = a.dataset.id;
  if (!BUY.data && act !== 'unlock') return;
  switch (act) {
    case 'unlock': askUnlock(); break;
    case 'view': goBuyers(a.dataset.view); break;
    case 'buyer': goBuyers('buyer', { open: id }); break;
    case 'deal': goBuyers('deal', { open: id }); break;
    case 'biz': goBuyers('biz', { biz: a.dataset.biz }); break;
    case 'summary': goBuyers('summary', { biz: a.dataset.biz }); break;
    case 'addbuyer': buyerForm(null); break;
    case 'editbuyer': buyerForm(buyerBy(id)); break;
    case 'delbuyer': { const b = buyerBy(id); const n = BUY.data.deals.filter(d => d.buyerId === id).length; askConfirm('Delete “' + (b.name || 'this buyer') + '”?', n ? 'Their ' + n + ' introduction' + (n === 1 ? '' : 's') + ' will be removed too.' : 'This removes the buyer profile.').then(ok => { if (!ok) return; BUY.data.buyers = BUY.data.buyers.filter(x => x.id !== id); BUY.data.deals = BUY.data.deals.filter(d => d.buyerId !== id); bCommit({ quiet: true }); goBuyers('buyers'); toast('Buyer deleted'); }); break; }
    case 'shortlist': { const buyerId = a.dataset.buyer, businessId = a.dataset.biz; if (BUY.data.deals.some(d => d.buyerId === buyerId && d.businessId === businessId)) break; const d = { id: 'd' + uid(), buyerId, businessId, stage: BUY.data.stages[0].id, note: '', history: [{ stage: BUY.data.stages[0].id, at: nowIso() }], createdAt: nowIso(), updatedAt: nowIso() }; BUY.data.deals.push(d); bCommit(); toast('Shortlisted'); break; }
    case 'setstage': { const d = dealBy(id); if (!d || d.stage === a.dataset.stage) break; d.stage = a.dataset.stage; d.history = (d.history || []).concat([{ stage: d.stage, at: nowIso() }]); d.updatedAt = nowIso(); bCommit(); break; }
    case 'deldeal': askConfirm('Remove this introduction?', 'The buyer and the business stay as they are.').then(ok => { if (!ok) return; BUY.data.deals = BUY.data.deals.filter(x => x.id !== id); bCommit({ quiet: true }); goBuyers('deals'); }); break;
    case 'stages': stagesForm(); break;
    case 'copysum': { const t = summaryText(a.dataset.biz); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('Summary copied'), () => toast('Couldn’t copy. Select the text instead.')); break; }
    case 'printsum': printSummary(a.dataset.biz); break;
    case 'resetsum': askConfirm('Start this summary again?', 'Your edits to this summary will be replaced with the starting version.', 'Start again').then(ok => { if (!ok) return; delete BUY.data.summaries[a.dataset.biz]; bCommit(); }); break;
    case 'taketheirs': BUY.data = BUY.conflict.data; BUY.rev = BUY.conflict.rev; BUY.dirty = false; BUY.conflict = null; bSaveLocal(); render(); break;
    case 'keepmine': askConfirm('Keep your version?', 'This replaces the newer buyer changes saved from the other device.', 'Keep mine').then(ok => { if (!ok) return; BUY.rev = BUY.conflict.rev; BUY.conflict = null; BUY.dirty = true; bPush(true); }); break;
  }
}, true);
document.addEventListener('input', e => {
  const t = e.target; if (!BUY.data) return;
  if (t.id === 'bq') { BUY.q = t.value; const pos = t.selectionStart; renderBuyers(); const n = $('#bq'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } return; }
  if (t.dataset.dnote) { const d = dealBy(t.dataset.dnote); if (d) { d.note = t.value; d.updatedAt = nowIso(); bCommit({ quiet: true }); bPaintState(); } return; }
  if (t.dataset.sum) { const id = t.dataset.sum; const s = BUY.data.summaries[id] || (BUY.data.summaries[id] = { fields: defaultSummary(bizBy(id)), permission: false }); s.fields[t.dataset.f] = t.value; s.updatedAt = nowIso(); bCommit({ quiet: true }); bPaintState(); return; }
  if (t.dataset.saleprice) { const id = t.dataset.saleprice, v = parseMoney(t.value); if (Number.isNaN(v)) return; const s = BUY.data.sale[id] || (BUY.data.sale[id] = { open: false, askingPrice: null, note: '' }); s.askingPrice = v; s.updatedAt = nowIso(); bCommit({ quiet: true }); bPaintState(); return; }
  if (t.dataset.salenote) { const id = t.dataset.salenote; const s = BUY.data.sale[id] || (BUY.data.sale[id] = { open: false, askingPrice: null, note: '' }); s.note = t.value; s.updatedAt = nowIso(); bCommit({ quiet: true }); bPaintState(); return; }
});
document.addEventListener('change', e => {
  const t = e.target; if (!BUY.data) return;
  if (t.dataset.saleopen) { const id = t.dataset.saleopen; const s = BUY.data.sale[id] || (BUY.data.sale[id] = { open: false, askingPrice: null, note: '' }); s.open = t.checked; s.updatedAt = nowIso(); bCommit(); return; }
  if (t.dataset.sumperm) { const id = t.dataset.sumperm; const s = BUY.data.summaries[id] || (BUY.data.summaries[id] = { fields: defaultSummary(bizBy(id)), permission: false }); s.permission = t.checked; s.updatedAt = nowIso(); bCommit({ quiet: true }); return; }
});
// Lock: when the passphrase is forgotten, drop the private copy from this device.
(() => { const orig = syncDialog; syncDialog = function () { orig(); const f = $('#dlgform'); const prev = f.onsubmit; f.onsubmit = async ev => { const v = ev.submitter && ev.submitter.value; await prev(ev); if (v === 'lock') { bForgetLocal(); render(); } }; }; })();
addEventListener('online', () => { if (BUY.dirty) bPush(); else if (BUY.loaded) bLoad(true); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && BUY.loaded && !BUY.dirty && !(document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName))) bLoad(true); });
