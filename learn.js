/* Learning content: draws the 9 learning sections of each type, the "Learn" hub (learning path + who needs whom),
   and the done ticks. Content comes from learning.json, which scripts/build-learning.py builds from research/*.md.
   Progress ticks are stored on this device only (localStorage "wtm:learn"). Nothing here touches the saved map data. */
'use strict';
const LK = 'wtm:learn';
const LU = { needs: null, ind: null, io: {} };
const WIB_URL_DEFAULT = 'https://app.notion.com/p/3ff9ffdbce5481ea9cc5c7679000f0fa';

function lstate() { try { const j = JSON.parse(localStorage.getItem(LK) || '{}'); return { types: j.types || {}, path: j.path || {}, ind: j.ind || {} }; } catch (e) { return { types: {}, path: {}, ind: {} }; } }
function lsave(st) { try { localStorage.setItem(LK, JSON.stringify(st)); } catch (e) { } }
const lt = id => (LEARN.types && LEARN.types[id] && LEARN.types[id].slots) ? LEARN.types[id] : null;
const lcat = id => S.categories.find(c => c.id === id);
const tname = id => { const c = lcat(id); return c ? c.name : (lt(id) && lt(id).title) || id; };
const wibUrl = () => LEARN.wib || WIB_URL_DEFAULT;
const RATE_LABEL = { high: 'High', med: 'Medium', low: 'Low', na: 'Not rated' };

/* ---------- inline text: **bold**, *italic*, [n] source marks, estimate tag ---------- */
function srcIndex(tid) { const t = String(tid).startsWith('ind:') ? indBy(tid.slice(4)) : (LEARN.types && LEARN.types[tid]); const o = {}; if (t && t.sources) for (const s of t.sources) o[s.n] = s.rating; return o; }
const EST_RE = /\(Low\b|indicative|our calculation|our estimate|estimate|not quantified|illustrative|rule of thumb/i;
function isEstimate(raw, idx) {
  if (/^\s*\*\(/.test(raw)) return false;                  // an italic caveat line already says it
  const hasNum = /\d/.test(raw);
  const cites = [...raw.matchAll(/\[(\d+[a-z]?)\]/g)].map(m => idx[m[1]] || idx[m[1].replace(/[a-z]$/, '')]);
  if (hasNum && cites.includes('low')) return true;
  if (hasNum && /\*\*[A-Za-z/]*Low[A-Za-z/]*\*\*/.test(raw)) return true;     // a source cell rated Low or Low/Medium
  return (hasNum && EST_RE.test(raw)) || /not quantified/i.test(raw);
}
/* The hub and path text (files 00 and 11) refer to types by file number. Show the names instead (no lookbehind, for older Safari). */
const NUM_NAME = { '01': 'Rare items', '02': 'Bespoke', '03': 'Property', '04': 'Big toys', '05': 'Time back', '06': 'Clubs', '07': 'Wealth', '08': 'Health', '09': 'Kids', '10': 'Travel' };
function hubText(s) {
  return s.replace(/\bin 00 §7/, 'in “What to say, and what to avoid”').replace(/\bread 00\b/, 'read “The big picture”')
    .replace(/\s\((0[1-9]|10)\)/g, '')
    .replace(/\b(0[1-9]|10) (?=(Rare|Bespoke|Property|Big toys|Time back|Clubs|Travel|Health|Kids|Wealth|Auctions)\b)/g, '')
    .replace(/\b(0[1-9]|10)\b/g, (m, _g, off, str) => {
      const prev = str[off - 1] || '', after = str.slice(off + m.length, off + m.length + 3);
      if (/[\d£§.\[]/.test(prev) || /^[\d%]/.test(after) || /^ ?§/.test(after) || !/^( ?[↔→,/)*.]|\*|$)/.test(after)) return m;
      return NUM_NAME[m];
    });
}
function lfmt(s, tid, est) {
  if (tid == null) s = hubText(s);
  else if (!String(tid).startsWith('ind:')) s = s.replace(/\s\((0[1-9]|10)\)/g, '').replace(/\(see (0[1-9]|10)\)/g, (m, n) => '(see ' + NUM_NAME[n] + ')');   // “(01)” file numbers → names
  const idx = srcIndex(tid), rate = n => idx[n] || idx[n.replace(/[a-z]$/, '')];     // [24b] is a sub-source of row 24
  let h = esc(s);
  h = h.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  h = h.replace(/(^|[\s(>])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
  h = h.replace(/\[(\d+[a-z]?)\]/g, (m, n) => { const r = rate(n); return `<sup class="cite${r ? ' r-' + r : ''}" data-cite="${n}" title="${r ? 'Source ' + n + ': ' + RATE_LABEL[r] + ' reliability' : 'Source ' + n}">${n}</sup>`; });
  h = h.replace(/\[(\d\d §[^\]]*)\]/g, '<sup class="cite">$1</sup>');
  if (tid != null && String(tid).startsWith('ind:')) h = h.replace(/£218m/g, '£218m <span class="unv" title="Only one unfamiliar outlet reports this; no official source found">unverified</span>');
  if (est && isEstimate(s, idx)) h += ' <span class="est" title="Weak or indicative evidence: treat as an estimate">estimate</span>';
  return h;
}
function lblocks(bl, tid) {
  let out = '', ul = false, box = false;
  const close = () => { if (ul) { out += '</ul>'; ul = false; } };
  const closeBox = () => { close(); if (box) { out += '</div>'; box = false; } };   // "Say it better" / "Words to own" boxes
  for (const b of bl || []) {
    const o = typeof b === 'string' ? { x: b } : b;
    if (o.h) {
      closeBox();
      const vb = /^say it better$/i.test(o.h) ? 'sayb' : /^words to own$/i.test(o.h) ? 'wown' : '';
      if (vb) { out += `<div class="vbox ${vb}">`; box = true; }
      out += `<h5 class="lh">${lfmt(o.h, tid)}</h5>`;
    }
    else if (o.p) { closeBox(); out += `<p${/^\*\*The point:\*\*/.test(o.p) ? ' class="pt"' : ''}>${lfmt(o.p, tid, true)}</p>`; }
    else if (o.soc) {
      if (!ul) { out += '<ul>'; ul = true; }
      let lab = '';
      if (o.soc === 1) {          // first note of a social group: label it, rated by the weakest source cited in the group
        const idx = srcIndex(tid); let worst = '';
        for (let j = bl.indexOf(b); j < bl.length; j++) {
          const q = bl[j]; if (!q || typeof q === 'string' || !q.soc || (j > bl.indexOf(b) && q.soc === 1)) break;
          for (const m of String(q.x).matchAll(/\[(\d+[a-z]?)\]/g)) { const r = idx[m[1]] || idx[m[1].replace(/[a-z]$/, '')]; if (r === 'low') worst = 'low'; else if (r === 'med' && worst !== 'low') worst = 'medium'; }
        }
        lab = `<span class="soclab" title="Posts, threads and comments from social media. Colour, not evidence: nobody has checked them.">Social chatter${worst ? ' (' + worst + ' reliability)' : ''}:</span> `;
      }
      out += `<li class="d0 soc">${lab}${lfmt(o.x, tid, true)}</li>`;
    }
    else {
      if (!ul) { out += '<ul>'; ul = true; }
      const to = (o.to || []).filter(x => lcat(x));
      out += `<li class="d${o.d || 0}">${lfmt(o.x, tid, true)}${to.map(x => ` <button type="button" class="xopen" data-gotype="${esc(x)}">Open ${esc(tname(x))} ›</button>`).join('')}</li>`;
    }
  }
  closeBox(); return out;
}

/* ---------- one type's learning card (inside the Businesses list) ---------- */
function learnBlock(c) {
  const T = lt(c.id); if (!T) return '';
  const done = !!lstate().types[c.id];
  const slots = LEARN.slots || [];
  const body = slots.map(sl => {
    const bl = (T.slots[sl.id] || []).filter(Boolean);
    let content = !bl.length ? `<p class="ph">${esc(LEARN.placeholder || 'Research coming from Friday')}</p>` : lblocks(bl, c.id);
    if (sl.id === 'money' && T.weak && bl.length) content = `<p class="weaknote">Treat these figures as estimates. The evidence is thinnest for ${esc(T.weak)}.</p>` + content;
    if (sl.id === 'say') content += `<p class="wibrow"><a class="wib" href="${esc(wibUrl())}" target="_blank" rel="noopener">Who I’m Becoming ↗</a></p>`;
    return `<section class="lslot" data-lkey="learn:${esc(c.id)}:${esc(sl.id)}">
      <div class="lslot-h">${learnPic(sl.id)}<h4 class="lslot-t">${esc(sl.title)}</h4>${listenBtn(`learn:${c.id}:${sl.id}`, 'Listen: ' + sl.title)}</div>
      <div class="lslot-b">${content}</div></section>`;
  }).join('');
  const mix = T.mix || {}, srcs = T.sources || [];
  const srcHtml = srcs.length ? `<details class="srcs"><summary>Sources <span class="mix">${[mix.high ? mix.high + ' High' : '', mix.med ? mix.med + ' Medium' : '', mix.low ? mix.low + ' Low' : ''].filter(Boolean).join(' · ')}</span></summary>
      <ol class="srclist">${srcs.map(s => `<li class="r-${s.rating}" data-src="${esc(s.n)}"><span class="sn">${esc(s.n)}</span><span class="st">${srcText(s)}</span><span class="rate">${esc(RATE_LABEL[s.rating])}</span></li>`).join('')}</ol>
      <p class="srcnote">Ratings are the researcher’s own view of how reliable each source is.</p></details>` : '';
  return `<details class="learn" data-learn="${esc(c.id)}" ${LEARN_OPEN.has(c.id) ? 'open' : ''}>
    <summary><span class="learn-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5v-15Z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5"/></svg></span><span class="learn-l">Learn about this type</span>${done ? '<span class="donetag">✓ Done</span>' : ''}<span class="learn-n">${T.readMin ? 'about ' + T.readMin + ' min' : ''}</span><span class="chev" aria-hidden="true"></span></summary>
    <div class="learn-body">
      ${body}
      <div class="learn-foot">
        <button type="button" class="mini donebtn ${done ? 'on' : ''}" data-ldone="${esc(c.id)}" aria-pressed="${done}">${done ? '✓ Marked as done' : 'Mark as done'}</button>
        ${srcHtml}
      </div>
    </div></details>`;
}
function srcText(s) {
  const t = esc(s.text).replace(/(^|[\s(>])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
  return t.replace(/https?:\/\/[^\s)<]+/g, u => { const clean = u.replace(/[.,;]+$/, ''); let host = clean; try { host = new URL(clean).hostname.replace(/^www\./, ''); } catch (e) { } return `<a href="${clean}" target="_blank" rel="noopener">${host}</a>`; });
}

/* ---------- the Learn hub tab ---------- */
function hsec(key, title, inner, opts = {}) {
  const hk = { 'hub:map': 'overview', 'hub:types': 'players', 'hub:path': 'future', 'hub:needs': 'links', 'hub:intros': 'clients', 'hub:playbook': 'say' }[key];
  const head = `<div class="hsec-h">${hk ? learnPic(hk) : ''}<h3>${esc(title)}</h3>${listenBtn(key, 'Listen: ' + title)}</div>`;
  if (opts.fold) return `<details class="hsec fold" data-lkey="${key}" ${opts.open ? 'open' : ''}><summary>${head}<span class="chev" aria-hidden="true"></span></summary><div class="hsec-b">${inner}</div></details>`;
  return `<section class="hsec" data-lkey="${key}">${head}<div class="hsec-b">${inner}</div></section>`;
}
const cap = s => /^[a-z]/.test(s) ? s[0].toUpperCase() + s.slice(1) : s;
function renderLearn() {
  const pane = $('#pane-learn'); if (!pane) return;
  if (!LU.hashDone && (IND.industries || []).length) {          // a shared link like  …/#industry=auction-houses
    LU.hashDone = true; const m = /#industry=([\w-]+)/.exec(location.hash);
    if (m && indBy(m[1])) { LU.ind = m[1]; if (U.tab !== 'learn') setTab('learn'); try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { } }
  }
  if (LU.ind && indBy(LU.ind)) { pane.innerHTML = primerHtml(indBy(LU.ind)); return; }
  LU.ind = null;
  const indHtml = industriesHtml();
  const H = LEARN.hub, ids = Object.keys(LEARN.types || {}).filter(id => lt(id) && lcat(id));
  if (!H || !ids.length) { pane.innerHTML = indHtml || `<div class="empty">${esc(LEARN.placeholder || 'Research coming from Friday')}</div>`; return; }
  const st = lstate();
  if (!LU.needs || !ids.includes(LU.needs)) LU.needs = ids[0];
  const nDone = ids.filter(id => st.types[id]).length;
  const dot = id => `<i class="tg-dot" style="background:${esc((lcat(id) || {}).color || '#999')}" aria-hidden="true"></i>`;
  const openBtn = (id, label) => `<button type="button" class="xopen" data-gotype="${esc(id)}">${esc(label || 'Open')} ›</button>`;

  // 1. the ten types + progress
  const typesList = `<p class="hmeta lstate">${nDone} of ${ids.length} types marked done</p>
    <ul class="tlist vtlist">${ids.map(id => { const T = lt(id); return `<li class="${st.types[id] ? 'done' : ''}" style="--c:${esc(lcat(id).color)}">
      <button type="button" class="tick ${st.types[id] ? 'on' : ''}" data-ldone="${esc(id)}" aria-pressed="${!!st.types[id]}" aria-label="Mark ${esc(tname(id))} as done"></button>
      ${catPic(id, 'tl-pic novoice')}<span class="tl-n">${esc(tname(id))}</span><span class="tl-m">about ${T.readMin} min<span class="lstate">${st.types[id] ? ', done' : ''}</span></span>${openBtn(id)}</li>`; }).join('')}</ul>`;

  // 2. learning path
  const path = LEARN.path || [];
  const pathHtml = path.length ? `<ol class="plist">${path.map(p => { const d = !!st.path[p.n]; return `<li class="${d ? 'done' : ''}">
      <button type="button" class="tick ${d ? 'on' : ''}" data-lpath="${p.n}" aria-pressed="${d}" aria-label="Mark session ${p.n} as done"></button>
      <div class="pl-t"><b>Session ${p.n}, ${esc(p.when)}, ${esc(p.time)}.</b> ${lfmt(p.what, null)}
      ${(p.types || []).filter(x => lcat(x)).length ? `<span class="pl-chips">${p.types.filter(x => lcat(x)).map(x => openBtn(x, tname(x))).join('')}</span>` : ''}</div></li>`; }).join('')}</ol>
    <p class="hmeta">The path mentions flashcards and quizzes. Those are not in the app yet; the sessions work with the learning cards above.</p>` : '';

  // 3. who needs whom
  const pairs = (H.pairs[LU.needs] || []).slice().sort((a, b) => (a.v === b.v ? 0 : a.v === 'H' ? -1 : 1)).filter(p => lcat(p.to));
  const chips = ids.map(id => `<button type="button" class="nchip vtile vtile-sm" data-needs="${esc(id)}" aria-pressed="${id === LU.needs}" style="--c:${esc(lcat(id).color)}">${catPic(id)}${esc(tname(id))}</button>`).join('');
  const needs = `<div class="nchips" role="group" aria-label="Pick a type">${chips}</div>
    <h4 class="needs-h">${esc(tname(LU.needs))} needs…</h4>
    <ul class="needs">${pairs.map(p => `<li><div class="np"><span class="pn">${dot(p.to)}${esc(tname(p.to))}</span> <span class="pv v-${p.v}">${p.v === 'H' ? 'High value' : 'Medium value'}</span></div>
      <div class="nt">${lfmt(cap(p.x), null)}</div>${openBtn(p.to)}</li>`).join('')}</ul>
    <p class="hmeta">High value means the top partner in that type’s file. Medium means a useful partner. Lower matches are left out. ${esc(H.note)}</p>
    <div class="row"><button type="button" class="mini" data-gotype="${esc(LU.needs)}" data-goslot="links">Open “${esc(tname(LU.needs))}: who could solve its problems”</button></div>`;

  // 4. ten best introductions
  const intros = (H.intros || []).map(i => `<li><b>${lfmt(i.intro, null)}.</b> <span class="k">When:</span> ${lfmt(i.trigger, null)}. <span class="k">Why:</span> ${lfmt(i.problem, null)}.${i.evidence ? ` <span class="ev">${lfmt(i.evidence, null)}</span>` : ''}
    <span class="pl-chips">${(i.types || []).filter(x => lcat(x)).map(x => openBtn(x, tname(x))).join('')}</span></li>`).join('');

  // 5. playbook
  const pb = `<h5 class="lh">Triggers beat sectors</h5>${lblocks(H.patterns, null)}
    <h5 class="lh">Before you introduce anyone</h5>${lblocks(H.etiquette, null)}
    ${H.template ? `<h5 class="lh">Introduction template</h5><p class="tpl">${lfmt(H.template, null)}</p>` : ''}
    <p class="wibrow"><a class="wib" href="${esc(wibUrl())}" target="_blank" rel="noopener">Who I’m Becoming ↗</a></p>`;

  pane.innerHTML = indHtml + `<div class="learnhub">
    ${indHtml ? `<h2 class="ih-t ih-t2">Sales &amp; introductions</h2>` : ''}
    <p class="line">Ten types, one map. Learn each type, then see who solves whose problem.</p>
    ${H.tldr && H.tldr.length ? hsec('hub:map', 'The big picture', `<ul>${H.tldr.map(x => `<li>${lfmt(x, null)}</li>`).join('')}</ul>`) : ''}
    ${hsec('hub:types', 'The ten types', typesList)}
    ${path.length ? hsec('hub:path', 'A short learning path', pathHtml) : ''}
    ${hsec('hub:needs', 'Who needs whom', needs)}
    ${hsec('hub:intros', 'The ten best introductions', `<ol class="intros">${intros}</ol>`, { fold: true })}
    ${hsec('hub:playbook', 'What to say, and what to avoid', pb, { fold: true })}
  </div>`;
  $$('details.hsec', pane).forEach(d => d.addEventListener('toggle', () => { if (d.open) LU['o_' + d.dataset.lkey] = 1; else delete LU['o_' + d.dataset.lkey]; }));
  $$('details.hsec', pane).forEach(d => { if (LU['o_' + d.dataset.lkey]) d.open = true; });
}

/* ---------- Industries: one primer per industry (industries.json, built by scripts/build-industries.py from research/industries/) ---------- */
const indBy = id => (IND.industries || []).find(x => x.id === id);
const indReady = i => !!(i && i.ready && i.slots);
const indSlots = i => (IND.sections || []).filter(sl => i && i.slots && i.slots[sl.id] && i.slots[sl.id].length);
const indKeys = id => indSlots(indBy(id)).map(sl => `ind:${id}:${sl.id}`);
const indBiz = id => S.businesses.filter(b => (IND.subs || {})[b.sub] === id);
const indDot = i => `<i class="tg-dot" style="background:${esc((lcat(i.sector) || {}).color || '#999')}" aria-hidden="true"></i>`;
function indLink(b) {                                    // the subtle link on a business card
  const id = (IND.subs || {})[b.sub], i = id && indBy(id); if (!i) return '';
  return `<div class="indrow"><button type="button" class="indlink" data-goind="${esc(id)}" title="${esc(i.title)}">About this industry<span class="indlink-n"> · ${esc(i.title)}</span> ›</button></div>`;
}
function industriesHtml() {
  const inds = IND.industries || []; if (!inds.length) return '';
  const st = lstate(), ready = inds.filter(indReady), nDone = ready.filter(i => st.ind[i.id]).length;
  const sectors = S.categories.filter(c => inds.some(i => i.sector === c.id));
  const row = i => { const ok = indReady(i), d = !!st.ind[i.id], n = indBiz(i.id).length;
    return `<li class="irow ${ok ? 'ready' : 'soon'} ${d ? 'done' : ''}" style="--c:${esc((lcat(i.sector) || {}).color || '#999')}">
      <button type="button" class="tick ${d ? 'on' : ''}" data-idone="${esc(i.id)}" aria-pressed="${d}" aria-label="Mark ${esc(i.title)} as done" ${ok ? '' : 'disabled'}></button>
      ${catPic(i.sector, 'irow-pic novoice')}
      <button type="button" class="irow-main" data-goind="${esc(i.id)}"><span class="irow-t">${esc(i.title)}</span>${i.scope ? `<span class="irow-s">${esc(i.scope)}</span>` : ''}</button>
      <span class="irow-m">${ok ? `about ${i.readMin} min` : `<span class="researching">${esc(IND.placeholder || 'Researching…')}</span>`}</span>${n ? `<span class="irow-b" title="${n} on the map">${n}</span>` : ''}<span class="chev r" aria-hidden="true"></span></li>`; };
  return `<section class="indhub">
    <h2 class="ih-t">Industries</h2>
    <p class="line">One primer for each industry: where it came from, how it works, who the names are, and where it is heading. Tap any business card’s “About this industry” to land here.</p>
    <p class="hmeta lstate">${ready.length} of ${inds.length} primers ready${ready.length ? ` · ${nDone} marked done` : ''}</p>
    ${sectors.map(c => { const list = inds.filter(i => i.sector === c.id), r = list.filter(indReady).length;
      return `<div class="isector"><div class="is-h"><i class="tg-dot" style="background:${esc(c.color)}" aria-hidden="true"></i><h3>${esc(c.name)}</h3><span class="is-n">${r ? r + ' of ' + list.length + ' ready' : list.length + (list.length === 1 ? ' industry' : ' industries')}</span></div>
        <ul class="ilist">${list.map(row).join('')}</ul></div>`; }).join('')}
  </section>`;
}
function primerHtml(I) {
  const st = lstate(), ok = indReady(I), done = !!st.ind[I.id], c = lcat(I.sector) || {}, biz = indBiz(I.id);
  const all = (IND.industries || []), at = all.indexOf(I), prev = all[at - 1], next = all[at + 1];
  const slots = indSlots(I), tid = 'ind:' + I.id;
  const openOf = (sl, k) => { const v = LU.io[I.id + ':' + sl.id]; return v === undefined ? k === 0 : v; };
  const bizList = biz.length ? `<section class="p-biz"><h3>On the map (${biz.length})</h3><ul>${biz.map(b => `<li><button type="button" class="p-bizb" data-act="open" data-id="${esc(b.id)}"><b>${esc(b.name)}</b><span>${esc(b.town)}</span></button></li>`).join('')}</ul></section>` : '';
  const nav = `<div class="p-nav">${prev ? `<button type="button" class="p-navb" data-goind="${esc(prev.id)}"><small>Previous</small>‹ ${esc(prev.title)}</button>` : '<span></span>'}${next ? `<button type="button" class="p-navb r" data-goind="${esc(next.id)}"><small>Next</small>${esc(next.title)} ›</button>` : '<span></span>'}</div>`;
  const head = `<button type="button" class="backlink" data-ind-back>‹ Industries</button>
    <header class="p-head">${catPic(I.sector, 'p-pic novoice')}<div class="p-sector">${indDot(I)}${esc(c.name || '')}</div>
      <h2 class="p-title">${esc(I.title)}</h2>${I.scope ? `<p class="p-scope">${esc(I.scope)}</p>` : ''}
      <p class="p-meta lstate">${ok ? `about ${I.readMin} min` : esc(IND.placeholder || 'Researching…')}${biz.length ? ` · ${biz.length} on the map` : ''}${done ? ' · done' : ''}${ok && I.researched ? `<span class="lstate"> · researched ${esc(I.researched)}</span>` : ''}</p>`;
  if (!ok) return `<article class="primer soon" data-ind="${esc(I.id)}">${head}</header>
    <div class="p-soon"><p><b>This primer is still being researched.</b></p><p>It will appear here, with a listen button for each section, once the research is in.</p></div>
    ${bizList}${nav}</article>`;
  const toc = slots.map(sl => `<button type="button" class="toc-b" data-igo="${esc(sl.id)}">${esc(sl.title)}</button>`).join('');
  const allOpen = slots.every((sl, k) => openOf(sl, k));
  const body = slots.map((sl, k) => { const key = `ind:${I.id}:${sl.id}`;
    return `<details class="isec" data-lkey="${esc(key)}" data-isec="${esc(sl.id)}" ${openOf(sl, k) ? 'open' : ''}><summary>${learnPic(sl.id)}<h3 class="isec-t">${esc(sl.title)}</h3>${listenBtn(key, 'Listen: ' + sl.title)}<span class="chev" aria-hidden="true"></span></summary>
      <div class="isec-b">${lblocks(I.slots[sl.id], tid)}</div></details>`; }).join('');
  const mix = I.mix || {}, srcs = I.sources || [];
  const srcHtml = srcs.length || I.weak ? `<details class="srcs"><summary>Sources <span class="mix">${[mix.high ? mix.high + ' High' : '', mix.med ? mix.med + ' Medium' : '', mix.low ? mix.low + ' Low' : ''].filter(Boolean).join(' · ')}</span></summary>
      ${I.weak ? `<div class="weakbox"><b>Weak spots</b><p>${lfmt(I.weak, tid)}</p></div>` : ''}
      <ol class="srclist">${srcs.map(s => `<li class="r-${s.rating}" data-src="${esc(s.n)}"><span class="sn">${esc(s.n)}</span><span class="st">${srcText(s)}</span><span class="rate">${esc(RATE_LABEL[s.rating])}</span></li>`).join('')}</ol>
      <p class="srcnote">Ratings are the researcher’s own view of how reliable each source is.</p></details>` : '';
  return `<article class="primer" data-ind="${esc(I.id)}">${head}
      <div class="p-actions"><button type="button" class="playall primer-play" data-playprimer="${esc(I.id)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14l12-7z"/></svg>Listen to whole primer</button>
        <button type="button" class="mini donebtn ${done ? 'on' : ''}" data-idone="${esc(I.id)}" aria-pressed="${done}">${done ? '✓ Marked as done' : 'Mark as done'}</button></div></header>
    <nav class="p-toc" aria-label="Contents"><div class="toc-h"><span>Contents</span><button type="button" class="toc-all" data-iall="${allOpen ? 'close' : 'open'}">${allOpen ? 'Collapse all' : 'Expand all'}</button></div><div class="toc-l">${toc}${srcs.length ? '<button type="button" class="toc-b" data-igo="__src">Sources</button>' : ''}</div></nav>
    <div class="p-body">${body}</div>
    ${srcHtml ? `<div class="p-foot">${srcHtml}</div>` : ''}${bizList}${nav}</article>`;
}
function openInd(id, push = true) {
  if (!indBy(id)) return;
  LU.ind = id; if (push) { try { history.pushState({ ind: id }, '', '#industry=' + id); } catch (e) { } }
  setTab('learn'); renderLearn(); const pane = $('#pane-learn'); if (pane) pane.scrollTop = 0; scrollTo(0, 0);
}
function closeInd() {
  if (history.state && history.state.ind) { history.back(); return; }
  LU.ind = null; renderLearn(); const pane = $('#pane-learn'); if (pane) pane.scrollTop = 0; scrollTo(0, 0);
}
try { history.scrollRestoration = 'manual'; } catch (e) { }
addEventListener('popstate', e => { LU.ind = (e.state && e.state.ind && indBy(e.state.ind)) ? e.state.ind : null; if (U.tab === 'learn') { renderLearn(); const pane = $('#pane-learn'); if (pane) pane.scrollTop = 0; scrollTo(0, 0); } });

/* ---------- jumping into a type ---------- */
function openType(id, slot) {
  if (U.cats.size && !U.cats.has(id)) U.cats.clear();
  if (U.q || U.towns.size) { U.q = ''; $('#q').value = ''; U.towns.clear(); }
  LEARN_OPEN.add(id); setTab('list'); render();
  setTimeout(() => {
    const el = slot ? $(`.lslot[data-lkey="learn:${CSS.escape(id)}:${CSS.escape(slot)}"]`) : $(`.tgroup[data-type="${CSS.escape(id)}"]`);
    (el || $(`.tgroup[data-type="${CSS.escape(id)}"]`))?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, 80);
}

document.addEventListener('click', e => {
  const t = e.target;
  const gi = t.closest('[data-goind]'); if (gi) { e.preventDefault(); e.stopPropagation(); openInd(gi.dataset.goind); return; }
  if (t.closest('[data-ind-back]')) { e.preventDefault(); e.stopPropagation(); closeInd(); return; }
  const id2 = t.closest('[data-idone]'); if (id2) { e.preventDefault(); e.stopPropagation(); const st = lstate(); const k = id2.dataset.idone; st.ind[k] ? delete st.ind[k] : (st.ind[k] = 1); lsave(st); renderLearn(); return; }
  const ig = t.closest('[data-igo]'); if (ig) { e.preventDefault(); e.stopPropagation(); const k = ig.dataset.igo;
    const el = k === '__src' ? $('.primer .srcs') : $(`.primer .isec[data-isec="${CSS.escape(k)}"]`);
    if (el) { el.open = true; if (k !== '__src') LU.io[LU.ind + ':' + k] = true; el.scrollIntoView({ block: 'start', behavior: 'smooth' }); } return; }
  const ia = t.closest('[data-iall]'); if (ia) { e.preventDefault(); e.stopPropagation(); const op = ia.dataset.iall === 'open'; $$('.primer .isec').forEach(d => { d.open = op; LU.io[LU.ind + ':' + d.dataset.isec] = op; }); ia.dataset.iall = op ? 'close' : 'open'; ia.textContent = op ? 'Collapse all' : 'Expand all'; return; }
  const g = t.closest('[data-gotype]'); if (g) { e.preventDefault(); e.stopPropagation(); openType(g.dataset.gotype, g.dataset.goslot); return; }
  const d = t.closest('[data-ldone]'); if (d) { e.preventDefault(); e.stopPropagation(); const st = lstate(); const id = d.dataset.ldone; st.types[id] ? delete st.types[id] : (st.types[id] = 1); lsave(st); const open = $(`.learn[data-learn="${CSS.escape(id)}"]`)?.open; render(); if (open) LEARN_OPEN.add(id); return; }
  const p = t.closest('[data-lpath]'); if (p) { e.preventDefault(); e.stopPropagation(); const st = lstate(); const n = p.dataset.lpath; st.path[n] ? delete st.path[n] : (st.path[n] = 1); lsave(st); renderLearn(); return; }
  const n = t.closest('[data-needs]'); if (n) { e.preventDefault(); e.stopPropagation(); LU.needs = n.dataset.needs; renderLearn(); return; }
  const c = t.closest('.cite[data-cite]'); if (c) { const L0 = c.closest('.learn, .primer'); const s = L0 && $('.srcs', L0); if (s) { s.open = true; const li = $(`li[data-src="${CSS.escape(c.dataset.cite)}"]`, s) || $(`li[data-src="${CSS.escape(c.dataset.cite.replace(/[a-z]$/, ''))}"]`, s); if (li) { li.scrollIntoView({ block: 'center', behavior: 'smooth' }); li.classList.add('flash'); setTimeout(() => li.classList.remove('flash'), 1600); } } }
}, true);

document.addEventListener('toggle', e => { const d = e.target; if (d && d.matches && d.matches('.primer .isec') && LU.ind) LU.io[LU.ind + ':' + d.dataset.isec] = d.open; }, true);
