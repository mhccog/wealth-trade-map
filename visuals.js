/* The Curiosity Atlas: visuals.
   Created illustrations (two-colour linocut prints, bottle-green ink on parchment, drawn in code) for categories, the Playbook and learning sections,
   plus genuine, openly licensed photographs of real named places (credits in visuals/photos.json).
   A place without a photo shows its category illustration, marked as an illustration, never as the place itself.
   Everything added here is marked .novoice, so the text the Listen player reads (and the recordings matched to it) stays exactly as before. */
'use strict';
let PHOTOS = {};
const V_CATS = ['rare', 'bespoke', 'property', 'toys', 'time', 'access', 'wealth', 'health', 'kids', 'travel', 'makers', 'hidden', 'hands', 'screen', 'antiques'];
const V_KIND_CAT = { maker: 'makers', place: 'hidden', workshop: 'hands', object: 'rare', screen: 'screen', dealer: 'antiques', person: null, other: null };
const V_LEARN = {
  overview: 'overview', quick: 'overview', how: 'how', clients: 'clients', customers: 'customers', money: 'money', problems: 'problems',
  terms: 'terms', trends: 'trends', say: 'say', links: 'links', origins: 'origins', players: 'players', rules: 'rules', stories: 'stories', future: 'future'
};
const catImg = (id, small = true) => `visuals/cat/${V_CATS.includes(id) ? id : 'rare'}${small ? '-sm' : ''}.webp`;

/* picture for a place: real photo if we have one, otherwise the category illustration */
function placePic(b, cls = '') {
  if (!b) return '';
  if (PHOTOS[b.id]) return `<img class="vpic vphoto ${cls}" src="visuals/photos/${esc(b.id)}-sm.webp" alt="Photo of ${esc(b.name)}" loading="lazy" decoding="async" width="240" height="180">`;
  const c = cat(b.cat);
  return `<img class="vpic villus ${cls}" src="${catImg(b.cat)}" alt="Illustration for ${esc(c.name)}" title="Illustration for ${esc(c.name)}, not a photo of this place" loading="lazy" decoding="async" width="160" height="160">`;
}
function photoCredit(id) {
  const p = PHOTOS[id]; if (!p) return '';
  return `<span class="vcredit novoice">Photo: <a href="${esc(p.s)}" target="_blank" rel="noopener">${esc(p.a)}</a>, <a href="${esc(p.lu || p.s)}" target="_blank" rel="noopener">${esc(p.l)}</a>, via Wikimedia Commons</span>`;
}
/* large picture at the top of a place card, only when there is a real photo */
function cardHero(b) {
  if (!PHOTOS[b.id]) return '';
  return `<figure class="vhero novoice"><img src="visuals/photos/${esc(b.id)}.webp" alt="Photo of ${esc(b.name)}" loading="lazy" decoding="async" width="800" height="600">${photoCredit(b.id)}</figure>`;
}
function catPic(id, cls = '') {
  return `<img class="vcat ${cls}" src="${catImg(id)}" alt="" loading="lazy" decoding="async" width="160" height="160">`;
}
function pbPic(id, cls = '') {
  return `<img class="vpb ${cls}" src="visuals/pb-${esc(id)}.webp" alt="" loading="lazy" decoding="async" width="480" height="480">`;
}
function learnPic(slot, cls = '') {
  const f = V_LEARN[slot]; if (!f) return '';
  return `<img class="vlearn ${cls} novoice" src="visuals/learn/${f}.webp" alt="" loading="lazy" decoding="async" width="320" height="320">`;
}
function kindPic(kind) {
  const c = V_KIND_CAT[kind] || null;
  if (c) return `<img class="nkind-img" src="${catImg(c)}" alt="" loading="lazy" decoding="async" width="160" height="160">`;
  if (kind === 'person') return `<img class="nkind-img" src="visuals/learn/clients.webp" alt="" loading="lazy" decoding="async" width="320" height="320">`;
  return `<img class="nkind-img" src="visuals/atlas-hero.webp" alt="" loading="lazy" decoding="async" width="640" height="640">`;
}

async function loadPhotos() {
  try { const r = await fetch('visuals/photos.json'); if (r.ok) PHOTOS = await r.json(); } catch (e) { }
  if (S) render(); else document.addEventListener('atlas:ready', () => render(), { once: true });
}

/* ---------- picture credits, listed in About ---------- */
function creditsHtml() {
  const ids = Object.keys(PHOTOS).filter(id => bizBy(id));
  if (!ids.length) return '';
  return `<details class="asec fold vcredits novoice"><summary><div class="asec-h"><h2>Picture credits</h2></div><span class="chev" aria-hidden="true"></span></summary>
    <div class="hsec-b"><p class="vnote">Photographs show the real places and come from Wikimedia Commons, under the licences below. ${SHOW_PLAYBOOK ? 'The category, Playbook and learning pictures' : 'The category and learning pictures'} are illustrations made for the atlas.</p>
    <ul class="vclist">${ids.map(id => { const p = PHOTOS[id]; return `<li><b>${esc(bizBy(id).name)}</b>: ${esc(p.a)}, <a href="${esc(p.lu || p.s)}" target="_blank" rel="noopener">${esc(p.l)}</a>, <a href="${esc(p.s)}" target="_blank" rel="noopener">Wikimedia Commons</a></li>`; }).join('')}</ul></div></details>`;
}

/* ---------- Playbook: optional picture rounds ---------- */
const V_ROUNDS = [
  { photo: 'rosslyn-chapel', q: 'Which place is this?', opts: ['rosslyn-chapel', 'highclere-castle', 'crossness-pumping-station'], why: 'Look at the stonework: rows of carved pinnacles and buttresses packed along the walls. This is the small 15th-century chapel at Roslin, famous for its carving.' },
  { photo: 'strahov-library', q: 'Which place is this?', opts: ['strahov-library', 'bodleian-library-tours', 'marshs-library'], why: 'A long barrel-vaulted hall with painted ceilings and bookcases lining both walls, in a monastery above Prague. The Bodleian and Marsh\'s have flatter ceilings and bookcases in bays.' },
  { photo: 'biblioteca-joanina', q: 'Which place is this?', opts: ['biblioteca-joanina', 'sir-john-soanes-museum', 'wiltons-music-hall'], why: 'A carved stone doorway with a coat of arms above it, set in a plain wall. This is the entrance to the 18th-century library of the University of Coimbra.' },
  { photo: 'crossness-pumping-station', q: 'Which place is this?', opts: ['crossness-pumping-station', 'national-archives-behind-scenes', 'blenheim-palace'], why: 'A Victorian brick engine house with a rounded roof and arched windows, standing by open water. It was built to pump London\'s sewage and is known for its ironwork.' },
  { photo: 'puces-saint-ouen', q: 'Which market is this?', opts: ['puces-saint-ouen', 'alfies-antique-market', 'petworth-antiques-market'], why: 'Tall signs line a street of market buildings. This is the famous flea market on the northern edge of Paris.' },
  { photo: 'castle-howard', q: 'Which of these houses is this?', opts: ['castle-howard', 'alnwick-castle', 'highclere-castle'], why: 'A long, low country house with a central dome, sitting in open parkland. Alnwick and Highclere are taller castles with towers.' },
  { ill: 'visuals/pb-instrument-scout.webp', q: 'Which line of work does this picture belong to?', opts: ['instrument-scout', 'manuscript-hunter', 'garden-opener'], names: true, why: 'A violin and bow in an open case. An instrument scout finds fine instruments and the makers who can restore them.' },
  { ill: 'visuals/pb-dinner-host.webp', q: 'Which line of work does this picture belong to?', opts: ['dinner-host', 'house-dresser', 'residency-host'], names: true, why: 'A laid table with candles, glasses and chairs pulled up. A curated dinner host brings a hand-picked group of strangers together over dinner.' }
];
const VR = { i: 0, picked: null, score: 0, order: {} };
function roundName(r, id) { if (!S) return ''; if (r.names) { const l = pbBy(id); return l ? l.name : id; } const b = bizBy(id); return b ? b.name : id; }
function roundsHtml() {
  if (!SHOW_PLAYBOOK) return '';
  const n = V_ROUNDS.length;
  if (!S) { document.addEventListener('atlas:ready', () => { if (typeof renderPlaybook === 'function') renderPlaybook(); }, { once: true }); return ''; }
  if (VR.i >= n) return `<section class="vrounds novoice" id="vrounds"><div class="eyebrow">Optional picture rounds</div><h3>Rounds finished</h3><p>You placed ${VR.score} of ${n} pictures.</p><button type="button" class="btn" data-vr="again">Play again</button></section>`;
  const r = V_ROUNDS[VR.i];
  if (!VR.order[VR.i]) { const o = r.opts.slice(); for (let k = o.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [o[k], o[j]] = [o[j], o[k]]; } VR.order[VR.i] = o; }
  const answered = VR.picked != null;
  const right = answered && VR.picked === r.opts[0];
  const img = r.photo ? `<img src="visuals/photos/${esc(r.photo)}.webp" alt="Picture for this round" decoding="async" width="800" height="600">` : `<img src="${esc(r.ill)}" alt="Picture for this round" decoding="async" width="480" height="480">`;
  return `<section class="vrounds novoice" id="vrounds"><div class="vr-head"><div><div class="eyebrow">Optional picture rounds</div><h3>Look closely</h3></div><span class="vr-n">${VR.i + 1} of ${n}</span></div>
    <figure class="vr-fig">${img}</figure>
    <p class="vr-q">${esc(r.q)}</p>
    <div class="vr-opts">${VR.order[VR.i].map(id => `<button type="button" class="vr-opt ${answered ? (id === r.opts[0] ? 'right' : (id === VR.picked ? 'wrong' : 'dim')) : ''}" data-vr="pick" data-id="${esc(id)}" ${answered ? 'disabled' : ''}>${esc(roundName(r, id))}</button>`).join('')}</div>
    ${answered ? `<div class="vr-fb ${right ? 'ok' : 'no'}" role="status"><b>${right ? 'Yes.' : 'Not this one.'}</b> ${esc(r.why)}${r.photo && PHOTOS[r.photo] ? ' ' + photoCredit(r.photo) : ''}</div><button type="button" class="btn primary" data-vr="next">${VR.i + 1 < n ? 'Next picture' : 'See your score'}</button>` : ''}
  </section>`;
}
function refreshRounds() { const el = $('#vrounds'); if (!el) return; const box = document.createElement('div'); box.innerHTML = roundsHtml(); el.replaceWith(box.firstElementChild); }
document.addEventListener('click', e => {
  const t = e.target.closest('[data-vr]'); if (!t) return;
  const a = t.dataset.vr;
  if (a === 'pick' && VR.picked == null) { VR.picked = t.dataset.id; if (VR.picked === V_ROUNDS[VR.i].opts[0]) VR.score++; }
  else if (a === 'next') { VR.i++; VR.picked = null; }
  else if (a === 'again') { VR.i = 0; VR.picked = null; VR.score = 0; VR.order = {}; }
  refreshRounds();
});
loadPhotos();
