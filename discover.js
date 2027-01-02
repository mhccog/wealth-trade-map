/* The Curiosity Atlas: private field notes (discoveries) and the Playbook of lines of work.
   Field notes live in the private "cabinet" document on the sync Worker (shared with The Seekers' Cabinet).
   Every read and write needs the same passphrase as the atlas. Nothing private is written to data.json or git. */
'use strict';
const CAB_LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const CAB_URL = CAB_LOCAL ? 'http://127.0.0.1:8797' : SYNC_URL;
const CAB = { data: null, rev: 0, dirty: false, loaded: false, state: '', conflict: null, view: 'notes', open: null, kind: '', play: null, pbGroup: '' };
const CAB_LS = 'ca:cabinet';
let PLAYBOOK = { lines: [] };
const DISC_KINDS = [['maker', 'Maker or craft'], ['place', 'Hidden place'], ['workshop', 'Hands-on workshop'], ['object', 'Rare object'], ['screen', 'Place on screen'], ['dealer', 'Dealer or market'], ['person', 'Person worth knowing'], ['other', 'Something else']];
const DISC_STATUS = [['noted', 'Noted'], ['to-visit', 'Want to visit'], ['visited', 'Visited'], ['connected', 'Led to an introduction']];
const kindName = k => (DISC_KINDS.find(x => x[0] === k) || [k, k || 'Find'])[1];
const statusName = k => (DISC_STATUS.find(x => x[0] === k) || [k, k || 'Noted'])[1];
const cabKey = () => localStorage.getItem(LS.key);
const cabNow = () => new Date().toISOString();
const cabId = p => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
function emptyCab() { return { discoveries: [], quests: [], seekers: [], gatherings: [], pairings: [], commissions: [], questStages: null, commissionStages: null, enquiryKinds: {} }; }
function normCab(d) { const e = emptyCab(); d = d && typeof d === 'object' ? d : {}; for (const k of Object.keys(e)) if (d[k] !== undefined) e[k] = d[k]; for (const k of ['discoveries', 'quests', 'seekers', 'gatherings', 'pairings', 'commissions']) if (!Array.isArray(e[k])) e[k] = []; return e; }
const todayISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
function fmtDayShort(s) { if (!s) return ''; const d = new Date(s + 'T12:00:00'); return isNaN(d) ? s : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }

/* ---------- storage ---------- */
function cabSaveLocal() { try { if (CAB.data) localStorage.setItem(CAB_LS, JSON.stringify({ data: CAB.data, rev: CAB.rev, dirty: CAB.dirty })); } catch (e) { } }
function cabLoadLocal() { try { const j = JSON.parse(localStorage.getItem(CAB_LS) || 'null'); if (j && j.data) { CAB.data = normCab(j.data); CAB.rev = j.rev || 0; CAB.dirty = !!j.dirty; } } catch (e) { } }
let cabTimer = null, cabPushing = false;
function cabCommit() { CAB.dirty = true; cabSaveLocal(); renderDiscover(); renderPlaybook(); clearTimeout(cabTimer); cabTimer = setTimeout(cabPush, 900); }
async function cabPush() {
  if (PREVIEW || !cabKey() || !CAB.dirty || CAB.conflict) return;
  if (cabPushing) { clearTimeout(cabTimer); cabTimer = setTimeout(cabPush, 800); return; }
  cabPushing = true; const snap = JSON.stringify(CAB.data);
  try {
    const r = await fetch(CAB_URL + '/cabinet', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-App-Key': cabKey() }, body: JSON.stringify({ baseRev: CAB.rev, data: CAB.data, device: 'curiosity-atlas' }) });
    if (r.status === 401) { CAB.state = 'Locked'; return; }
    if (r.status === 409) { const j = await r.json(); CAB.conflict = { data: normCab(j.data), rev: j.rev }; renderDiscover(); return; }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json(); CAB.rev = j.rev; if (JSON.stringify(CAB.data) === snap) CAB.dirty = false; cabSaveLocal(); CAB.state = CAB.dirty ? 'Saving…' : 'Saved';
    if (CAB.dirty) { clearTimeout(cabTimer); cabTimer = setTimeout(cabPush, 600); }
  } catch (e) { CAB.state = 'Saved on this device'; clearTimeout(cabTimer); cabTimer = setTimeout(cabPush, 20000); }
  finally { cabPushing = false; const el = $('#cabstate'); if (el) el.textContent = CAB.state; }
}
async function cabPull(force) {
  if (!cabKey() || PREVIEW) return;
  try {
    const r = await fetch(CAB_URL + '/cabinet', { headers: { 'X-App-Key': cabKey() }, cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    if (CAB.dirty && j.rev > CAB.rev) { CAB.conflict = { data: normCab(j.data), rev: j.rev }; }
    else if (!CAB.dirty && (force || j.rev !== CAB.rev || !CAB.data)) { CAB.data = normCab(j.data); CAB.rev = j.rev; CAB.state = 'Saved'; cabSaveLocal(); }
    CAB.loaded = true; renderDiscover(); renderPlaybook();
  } catch (e) { CAB.state = 'Saved on this device'; }
}
function cabForget() { try { localStorage.removeItem(CAB_LS); } catch (e) { } Object.assign(CAB, { data: null, rev: 0, dirty: false, loaded: false, conflict: null }); }

/* ---------- visual status ---------- */
function statusStrip(all) {
  return '<div class="sstrip" role="group" aria-label="Finds by status">' + DISC_STATUS.map((s, i) => {
    const n = all.filter(d => (d.status || 'noted') === s[0]).length;
    return '<div class="sstep s-' + s[0] + (n ? ' has' : '') + '"><span class="sstep-dot">' + (i + 1) + '</span><b>' + n + '</b><span class="sstep-l">' + esc(s[1]) + '</span></div>';
  }).join('') + '</div>';
}
function statusSteps(d) {
  const cur = d.status || 'noted', at = Math.max(0, DISC_STATUS.findIndex(s => s[0] === cur));
  return '<div class="ssteps" role="group" aria-label="Status">' + DISC_STATUS.map((s, i) => '<button type="button" class="sstepbtn' + (i < at ? ' past' : '') + '" data-cab="status" data-id="' + esc(d.id) + '" data-status="' + s[0] + '" aria-pressed="' + (cur === s[0]) + '"><span class="sstep-dot">' + (i < at ? '✓' : i + 1) + '</span><span>' + esc(s[1]) + '</span></button>').join('') + '</div>';
}

/* ---------- field notes ---------- */
function discLockedHtml() {
  return '<div class="lock-card cab-lock"><div class="lock-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg></div>' +
    '<h2>Your field notes are private</h2><p>Log what you find on your visits: a maker, a hidden room, an object, a person worth knowing. Notes are kept behind your passphrase.</p>' +
    '<button class="btn primary" data-cab="unlock">Unlock with your passphrase</button></div>';
}
function discRow(d) {
  const b = d.businessId ? bizBy(d.businessId) : null;
  return '<button class="nrow" data-cab="open" data-id="' + esc(d.id) + '"><span class="nrow-pic" aria-hidden="true">' + kindPic(d.kind) + '</span><span class="nrow-main"><span class="nrow-t">' + esc(d.title || 'Untitled find') + '</span>' +
    '<span class="nrow-s">' + esc([kindName(d.kind), d.place || (b && b.name), d.town, fmtDayShort(d.foundOn)].filter(Boolean).join(' · ')) + '</span></span>' +
    '<span class="ntag s-' + esc(d.status || 'noted') + '">' + esc(statusName(d.status)) + '</span></button>';
}
function discNext(list) {
  const tv = list.filter(d => d.status === 'to-visit');
  if (!list.length) return { t: 'Log your first find', d: 'After your next visit, write down one thing you discovered: a maker, a room, an object or a person.', a: 'add', l: 'Log a find' };
  if (tv.length) return { t: 'Plan a visit to ' + (tv[0].title || 'your next find'), d: tv.length + (tv.length === 1 ? ' find is' : ' finds are') + ' marked "Want to visit".', a: 'open', id: tv[0].id, l: 'Open the note' };
  return { t: 'Log what you find next', d: 'You have ' + list.length + (list.length === 1 ? ' find' : ' finds') + ' in your notebook.', a: 'add', l: 'Log a find' };
}
function renderDiscover() {
  const pane = $('#pane-notes'); if (!pane || !SHOW_FIELD_NOTES) return;
  if (!cabKey()) { pane.innerHTML = discLockedHtml(); return; }
  if (!CAB.data) { cabLoadLocal(); if (!CAB.data) CAB.data = emptyCab(); if (!CAB.loaded) cabPull(true); }
  const st = pane.scrollTop;
  if (CAB.open) { pane.innerHTML = discDetail(CAB.open); pane.scrollTop = st; return; }
  const all = CAB.data.discoveries.slice().sort((a, b) => String(b.foundOn || b.createdAt).localeCompare(String(a.foundOn || a.createdAt)));
  const list = CAB.kind ? all.filter(d => d.kind === CAB.kind) : all;
  const nx = discNext(all);
  const visited = all.filter(d => d.status === 'visited' || d.status === 'connected').length;
  let h = '<div class="cabhead" data-lkey="notes:home"><div class="eyebrow">Field notes</div><div class="cabhead-h"><h2>What you have found</h2>' + listenBtn('notes:home', 'Listen: field notes') + '</div>' +
    '<p class="csub">Your private notebook of discoveries. Only you can see it.</p></div>';
  if (CAB.conflict) h += '<div class="bconflict">Your field notes were changed on another device. <button class="mini" data-cab="useother">Use the other version</button> <button class="mini" data-cab="keepmine">Keep this device\'s version</button></div>';
  h += '<section class="nextcard"><div class="eyebrow">Next</div><h3>' + esc(nx.t) + '</h3><p>' + esc(nx.d) + '</p><button class="btn primary" data-cab="' + nx.a + '"' + (nx.id ? ' data-id="' + esc(nx.id) + '"' : '') + '>' + esc(nx.l) + '</button></section>';
  h += '<div class="cabstats"><span><b>' + all.length + '</b> finds logged</span><span><b>' + visited + '</b> visited</span><span id="cabstate" class="cabstate">' + esc(CAB.state || '') + '</span></div>';
  if (all.length) h += statusStrip(all);
  if (all.length) {
    const kinds = DISC_KINDS.filter(k => all.some(d => d.kind === k[0]));
    h += '<div class="chips kchips"><button class="chip" data-cab="kind" data-kind="" aria-pressed="' + (!CAB.kind) + '">All</button>' + kinds.map(k => '<button class="chip vtile vtile-sm" data-cab="kind" data-kind="' + k[0] + '" aria-pressed="' + (CAB.kind === k[0]) + '">' + kindPic(k[0]) + '<span class="vtile-t">' + esc(k[1]) + '</span></button>').join('') + '</div>';
    h += '<div class="nlist">' + (list.map(discRow).join('') || '<p class="empty">Nothing of this kind yet.</p>') + '</div>';
    h += '<div class="row"><button class="btn" data-cab="add">+ Log a find</button></div>';
  } else {
    h += '<div class="empty nb-empty"><svg viewBox="0 0 64 64" aria-hidden="true"><path d="M14 8h30a6 6 0 0 1 6 6v42H20a6 6 0 0 1-6-6V8Z"/><path d="M14 50a6 6 0 0 1 6-6h30"/><path d="M24 20h18M24 28h14"/></svg><p>Your notebook is empty. Every discovery starts with one note.</p></div>';
  }
  h += '<p class="cabfoot">Quests from clients, gatherings and commissions are kept in <a href="https://mhccog.github.io/seekers-cabinet/">The Seekers\' Cabinet</a>.</p>';
  pane.innerHTML = h; pane.scrollTop = st;
}
const discBy = id => CAB.data && CAB.data.discoveries.find(d => d.id === id);
function discDetail(id) {
  const d = discBy(id); if (!d) { CAB.open = null; return ''; }
  const b = d.businessId ? bizBy(d.businessId) : null;
  const q = d.questId && CAB.data.quests.find(x => x.id === d.questId);
  return '<div class="bback"><button class="mini" data-cab="back">‹ Field notes</button></div>' +
    '<article class="ndetail" data-lkey="note:' + esc(d.id) + '">' + '<div class="nd-pic" aria-hidden="true">' + (b && PHOTOS[b.id] ? '<img src="visuals/photos/' + esc(b.id) + '.webp" alt="" loading="lazy" decoding="async">' : kindPic(d.kind)) + '</div>' + '<div class="cabhead-h"><h2>' + esc(d.title || 'Untitled find') + '</h2>' + listenBtn('note:' + d.id, 'Listen: ' + (d.title || 'find')) + '</div>' +
    (b && PHOTOS[b.id] ? '<div class="nd-credit">' + photoCredit(b.id) + '</div>' : '') +
    '<div class="meta">' + esc([kindName(d.kind), d.place, [d.town, d.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ')) + '</div>' +
    statusSteps(d) +
    (d.note ? '<p class="nnote">' + esc(d.note).replace(/\n/g, '<br>') + '</p>' : '') +
    '<dl class="nkv">' + (d.foundOn ? '<div><dt>Found on</dt><dd>' + esc(fmtDayShort(d.foundOn)) + '</dd></div>' : '') +
    (b ? '<div><dt>On the atlas</dt><dd><button class="linkbtn" data-cab="showbiz" data-id="' + esc(b.id) + '">' + esc(b.name) + '</button></dd></div>' : '') +
    (q ? '<div><dt>For the quest</dt><dd>' + esc(q.title) + '</dd></div>' : '') +
    (d.source ? '<div><dt>Source</dt><dd>' + (/^https?:\/\//.test(d.source) ? '<a href="' + esc(d.source) + '" target="_blank" rel="noopener">' + esc(d.source) + '</a>' : esc(d.source)) + '</dd></div>' : '') + '</dl>' +
    '<div class="row"><button class="btn" data-cab="edit" data-id="' + esc(d.id) + '">Edit</button><button class="mini danger" data-cab="del" data-id="' + esc(d.id) + '">Delete note</button></div></article>';
}
function discForm(d, preset) {
  const n = d || Object.assign({ kind: 'maker', status: 'noted', foundOn: todayISO() }, preset || {});
  const opts = (arr, v) => arr.map(x => '<option value="' + esc(x[0]) + '"' + (x[0] === v ? ' selected' : '') + '>' + esc(x[1]) + '</option>').join('');
  const places = S.businesses.slice().sort((a, b) => a.name.localeCompare(b.name));
  const quests = (CAB.data && CAB.data.quests) || [];
  dialog('<h2>' + (d ? 'Edit find' : 'Log a find') + '</h2>' +
    '<label>What did you find?</label><input name="title" required value="' + esc(n.title || '') + '" placeholder="e.g. A bookbinder who still marbles paper by hand">' +
    '<div class="fgrid"><label>Kind<select name="kind">' + opts(DISC_KINDS, n.kind || 'other') + '</select></label><label>Status<select name="status">' + opts(DISC_STATUS, n.status || 'noted') + '</select></label></div>' +
    '<label>Where (place or person)</label><input name="place" value="' + esc(n.place || '') + '">' +
    '<div class="fgrid"><label>Town or city<input name="town" value="' + esc(n.town || '') + '"></label><label>Country<input name="country" value="' + esc(n.country || '') + '"></label></div>' +
    '<label>Found on</label><input name="foundOn" type="date" value="' + esc(n.foundOn || '') + '">' +
    '<label>Notes</label><textarea name="note" rows="4" placeholder="What made it special, who you met, what to follow up">' + esc(n.note || '') + '</textarea>' +
    '<label>Linked place on the atlas</label><select name="businessId"><option value="">None</option>' + places.map(b => '<option value="' + esc(b.id) + '"' + (b.id === n.businessId ? ' selected' : '') + '>' + esc(b.name + ' · ' + b.town) + '</option>').join('') + '</select>' +
    (quests.length ? '<label>For a quest</label><select name="questId"><option value="">None</option>' + quests.map(q => '<option value="' + esc(q.id) + '"' + (q.id === n.questId ? ' selected' : '') + '>' + esc(q.title) + '</option>').join('') + '</select>' : '') +
    '<label>Source or link</label><input name="source" value="' + esc(n.source || '') + '">' +
    '<div class="btns"><button value="cancel" class="btn ghost" formnovalidate>Cancel</button><button value="ok" class="btn primary">' + (d ? 'Save' : 'Add to notebook') + '</button></div>',
    f => {
      const v = { title: f.title.value.trim(), kind: f.kind.value, status: f.status.value, place: f.place.value.trim(), town: f.town.value.trim(), country: f.country.value.trim(), foundOn: f.foundOn.value, note: f.note.value.trim(), businessId: f.businessId.value, questId: f.questId ? f.questId.value : (n.questId || ''), source: f.source.value.trim(), updatedAt: cabNow() };
      if (!v.title) { toast('Give the find a name'); return false; }
      if (d) Object.assign(d, v); else CAB.data.discoveries.push(Object.assign({ id: cabId('d'), createdAt: cabNow() }, v));
      cabCommit(); toast(d ? 'Saved' : 'Added to your notebook'); return true;
    });
}

/* ---------- playbook ---------- */
async function loadPlaybook() { try { const r = await fetch('playbook.json'); if (r.ok) PLAYBOOK = await r.json(); } catch (e) { } renderPlaybook(); }
const pbBy = id => (PLAYBOOK.lines || []).find(l => l.id === id);
function pbTried() { try { return JSON.parse(localStorage.getItem('ca:tried') || '{}'); } catch (e) { return {}; } }
function renderPlaybook() {
  const pane = $('#pane-play'); if (!pane || !SHOW_PLAYBOOK) return;
  const st = pane.scrollTop;
  if (CAB.play && pbBy(CAB.play)) { pane.innerHTML = pbDetail(pbBy(CAB.play)); pane.scrollTop = 0; return; }
  const lines = PLAYBOOK.lines || [];
  const tried = pbTried();
  const groups = [];
  for (const l of lines) { let g = groups.find(x => x[0] === l.group); if (!g) { g = [l.group, []]; groups.push(g); } g[1].push(l); }
  const nTried = lines.filter(l => tried[l.id]).length;
  let h = '<div class="cabhead" data-lkey="play:home"><div class="eyebrow">Playbook</div><div class="cabhead-h"><h2>Ways to make a living by connecting</h2>' + listenBtn('play:home', 'Listen: playbook') + '</div>' +
    '<p class="csub">' + lines.length + ' lines of work built on discovery: finding hidden things, getting into closed rooms, and bringing interesting people together. Pick one that sounds like a good Tuesday.</p></div>';
  h += '<div class="cabstats"><span><b>' + nTried + '</b> of ' + lines.length + ' tried</span></div>';
  if (lines.length) h += '<div class="pbmeter novoice" aria-hidden="true">' + lines.map(l => '<i class="' + (tried[l.id] ? 'on' : '') + '" title="' + esc(l.name) + '"></i>').join('') + '</div>';
  for (const [g, ls] of groups) {
    h += '<section class="pbgroup"><h3 class="pbgroup-h">' + esc(g) + '</h3><div class="pblist pbcards">' + ls.map(l => '<button class="pbrow pbcard" data-cab="pb" data-id="' + esc(l.id) + '">' + pbPic(l.id, 'pbcard-img') + '<span class="pbrow-main"><span class="pbrow-t">' + esc(l.name) + '</span><span class="pbrow-s">' + esc(l.short) + '</span><span class="pbtags">' +
      (tried[l.id] ? '<span class="ntag s-visited">Tried</span>' : '') + (l.site === 'seekers' ? '<span class="ntag">Seekers\' Cabinet</span>' : '') + '</span></span></button>').join('') + '</div></section>';
  }
  if (typeof roundsHtml === 'function') h += roundsHtml();
  pane.innerHTML = h; pane.scrollTop = st;
}
function pbDetail(l) {
  const tried = pbTried();
  const places = (l.finds || []).length ? S.businesses.filter(b => l.finds.includes(b.cat)).slice(0, 6) : [];
  const sec = (k, title, text) => text ? '<details class="pbsec pbfold" data-lkey="pb:' + esc(l.id) + ':' + k + '"><summary><span class="cabhead-h"><h3>' + esc(title) + '</h3>' + listenBtn('pb:' + l.id + ':' + k, 'Listen: ' + title) + '</span><span class="chev" aria-hidden="true"></span></summary><p>' + esc(text) + '</p></details>' : '';
  return '<div class="bback"><button class="mini" data-cab="pbback">‹ Playbook</button></div>' +
    '<article class="pbdetail">' + pbPic(l.id, 'pbdetail-img') + '<div class="eyebrow">' + esc(l.group) + '</div><div class="cabhead-h"><h2>' + esc(l.name) + '</h2>' + listenBtn('pb:' + l.id + ':intro', 'Listen: ' + l.name) + '</div>' +
    '<p class="pblede" data-lkey="pb:' + esc(l.id) + ':intro">' + esc(l.short) + '</p>' +
    sec('day', 'What a day looks like', l.day) + sec('paid', 'How you get paid', l.paid) + sec('start', 'How to start this week', l.start) +
    (l.say ? '<section class="pbsec sayline" data-lkey="pb:' + esc(l.id) + ':say"><div class="cabhead-h"><h3>What to say</h3>' + listenBtn('pb:' + l.id + ':say', 'Listen: what to say') + '</div><blockquote>“' + esc(l.say) + '”</blockquote></section>' : '') +
    (l.licence ? '<p class="pblicence"><b>Rules to check:</b> ' + esc(l.licence) + '</p>' : '') +
    (places.length ? '<section class="pbsec"><h3>Places on the atlas to start with</h3><div class="pbplaces">' + places.map(b => '<button class="chip vplace" data-cab="showbiz" data-id="' + esc(b.id) + '">' + placePic(b, 'vplace-img') + '<span>' + esc(b.name) + '<span class="n">' + esc(b.town) + '</span></span></button>').join('') + '</div></section>' : '') +
    (l.site === 'seekers' ? '<p class="cabfoot">This line lives mainly in <a href="https://mhccog.github.io/seekers-cabinet/">The Seekers\' Cabinet</a>, with quests, gatherings and pairings.</p>' : '') +
    '<label class="switchrow"><input type="checkbox" class="switch" data-cab="tried" data-id="' + esc(l.id) + '"' + (tried[l.id] ? ' checked' : '') + '><span>I have tried this</span></label>' +
    '</article>';
}

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-cab]'); if (!t) return;
  const a = t.dataset.cab, id = t.dataset.id;
  if ((a === 'pb' || a === 'pbback') ? !SHOW_PLAYBOOK : !SHOW_FIELD_NOTES) return;
  if (a === 'unlock') { askUnlock('Enter your passphrase to open your private field notes.'); return; }
  if (a === 'add') { discForm(null); return; }
  if (a === 'open') { CAB.open = id; renderDiscover(); $('#pane-notes').scrollTop = 0; return; }
  if (a === 'back') { CAB.open = null; renderDiscover(); return; }
  if (a === 'edit') { discForm(discBy(id)); return; }
  if (a === 'status') { const d = discBy(id); if (d) { d.status = t.dataset.status; d.updatedAt = cabNow(); cabCommit(); } return; }
  if (a === 'del') { const d = discBy(id); if (!d) return; if (await askConfirm('Delete this note?', '“' + (d.title || 'Untitled find') + '” will be removed from your field notes.')) { CAB.data.discoveries = CAB.data.discoveries.filter(x => x.id !== id); CAB.open = null; cabCommit(); toast('Note deleted'); } return; }
  if (a === 'kind') { CAB.kind = t.dataset.kind; renderDiscover(); return; }
  if (a === 'showbiz') { const b = bizBy(id); if (!b) return; setTab(mobile() ? 'list' : 'list'); pick(id, false); return; }
  if (a === 'pb') { CAB.play = id; renderPlaybook(); return; }
  if (a === 'pbback') { CAB.play = null; renderPlaybook(); return; }
  if (a === 'useother') { CAB.data = CAB.conflict.data; CAB.rev = CAB.conflict.rev; CAB.dirty = false; CAB.conflict = null; cabSaveLocal(); renderDiscover(); return; }
  if (a === 'keepmine') { CAB.rev = CAB.conflict.rev; CAB.conflict = null; cabCommit(); return; }
});
document.addEventListener('change', e => {
  const t = e.target.closest('[data-cab="tried"]'); if (!t) return;
  const s = pbTried(); if (t.checked) s[t.dataset.id] = 1; else delete s[t.dataset.id];
  try { localStorage.setItem('ca:tried', JSON.stringify(s)); } catch (x) { }
});
// Card button: log a find about this place
document.addEventListener('click', e => {
  const t = e.target.closest('[data-logfind]'); if (!t || !SHOW_FIELD_NOTES) return;
  const b = bizBy(t.dataset.logfind); if (!b) return;
  if (!cabKey()) { askUnlock('Enter your passphrase to keep private field notes.'); return; }
  if (!CAB.data) { cabLoadLocal(); if (!CAB.data) CAB.data = emptyCab(); }
  const map = { makers: 'maker', hidden: 'place', hands: 'workshop', screen: 'screen', antiques: 'dealer' };
  discForm(null, { title: b.name, place: b.name, town: b.town, country: b.country || '', businessId: b.id, kind: map[b.cat] || 'place', source: b.url || '' });
});
addEventListener('storage', e => { if (e.key === LS.key) { if (!e.newValue) cabForget(); renderDiscover(); } });
document.addEventListener('visibilitychange', () => { if (SHOW_FIELD_NOTES && document.visibilityState === 'visible' && cabKey()) cabPull(); });
if (SHOW_PLAYBOOK) loadPlaybook();
