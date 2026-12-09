/* Listen: reads the text that is on the page aloud with the browser's speechSynthesis.
   Nothing here changes the written content or the saved data. */
'use strict';
(() => {
  const synth = window.speechSynthesis;
  const player = $('#player');
  const SPEEDS = [0.8, 1, 1.25, 1.5];
  const P = { queue: [], i: 0, chunks: [], c: 0, state: 'idle', rate: +(localStorage.getItem('wtm:rate') || 1), token: 0 };
  if (!SPEEDS.includes(P.rate)) P.rate = 1;

  /* ---------- text extraction: exactly what's written, minus buttons/controls ---------- */
  const SKIP = 'button, select, input, textarea, svg, a.mini, .relabel, .ed, .learn-n, .tg-n, .tg-done, .links li .x, .cite, .wib, .wibrow, .xopen, .tick, .nchips, .donebtn, .srcs, .pl-chips, script, style, [hidden]';
  function readText(root) {
    let out = '';
    const walk = n => {
      if (n.nodeType === 3) { out += n.nodeValue.replace(/\s+/g, ' ').replace(/\s*→\s*/g, ' to ').replace(/\s*↔\s*/g, ' and ').replace(/\s*·\s*/g, ', ').replace(/\s*—\s*/g, ', '); return; }
      if (n.nodeType !== 1) return;
      if (n.matches(SKIP)) return;
      if (n.tagName === 'BR') { out += '\n'; return; }
      const block = /^(P|DIV|LI|UL|OL|H1|H2|H3|H4|SECTION|ARTICLE|HEADER|SUMMARY)$/.test(n.tagName);
      if (block && out && !/\n$/.test(out)) out += '\n';
      for (const ch of n.childNodes) walk(ch);
      if (block && out && !/\n$/.test(out)) out += '\n';
    };
    walk(root);
    return out.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  }
  const say = s => { s = s.trim(); return /[.!?:;]$/.test(s) ? s : s + '.'; };

  function sectionInfo(key) {
    const [kind, a, b] = key.split(':');
    if (kind === 'learn') {
      const el = $(`.lslot[data-lkey="${CSS.escape(key)}"]`); if (!el) return null;
      const lines = readText(el);
      const c = cat(a);
      return { key, title: $('.lslot-t', el).textContent.trim(), sub: c.name, lines, el };
    }
    if (kind === 'biz') {
      const el = $(`.card[data-id="${CSS.escape(a)}"]`); if (!el) return null;
      const bb = bizBy(a);
      return { key, title: bb ? bb.name : 'Business', sub: bb ? cat(bb.cat).name + ' · ' + bb.town : '', lines: readText(el), el };
    }
    if (kind === 'about') {
      const el = $(`.asec[data-lkey="${CSS.escape(key)}"]`); if (!el) return null;
      return { key, title: $('h2', el).textContent.trim(), sub: 'About', lines: readText(el), el };
    }
    if (kind === 'hub') {
      const el = $(`.hsec[data-lkey="${CSS.escape(key)}"]`); if (!el) return null;
      return { key, title: $('h3', el).textContent.trim(), sub: 'Learn', lines: readText(el), el };
    }
    return null;
  }
  // split into sentence-sized pieces (iOS Safari can stall on long utterances)
  function toChunks(lines) {
    const out = [];
    for (const l of lines) {
      const parts = say(l).match(/.+?(?:[.!?]+["'’)]*(?=\s|$)\s*|$)/g) || [l];   // split at sentence ends only, never inside £1.5m or 3.5%
      let buf = '';
      for (const p of parts) {
        if ((buf + p).length > 220 && buf) { out.push(buf.trim()); buf = ''; }
        buf += p;
      }
      if (buf.trim()) out.push(buf.trim());
    }
    return out;
  }
  // Context queue for a tapped listen button: a type's 9 learning sections, the businesses of that type, or the About sections.
  function contextKeys(key) {
    const [kind, a] = key.split(':');
    if (kind === 'learn') return typeKeys(a);
    if (kind === 'biz') { const b = bizBy(a); const g = b && b.cat; return S.businesses.filter(x => x.cat === g).map(x => 'biz:' + x.id); }
    if (kind === 'about') return $$('.asec[data-lkey]').map(e => e.dataset.lkey);
    if (kind === 'hub') return $$('#pane-learn .hsec[data-lkey]').map(e => e.dataset.lkey);
    return [key];
  }
  function typeKeys(cid) { return (LEARN.slots || []).map(s => `learn:${cid}:${s.id}`); }

  /* ---------- voice ---------- */
  let voice = null;
  function pickVoice() {
    const vs = synth ? synth.getVoices() : [];
    voice = vs.find(v => /^en[-_]GB/i.test(v.lang)) || vs.find(v => /^en/i.test(v.lang)) || null;
  }
  if (synth) { pickVoice(); synth.addEventListener?.('voiceschanged', pickVoice); }

  /* ---------- wake lock: keeps the screen from auto-locking while listening (iOS 16.4+, Android) ---------- */
  let wl = null;
  async function wake(on) {
    try {
      if (on && 'wakeLock' in navigator && !wl) { wl = await navigator.wakeLock.request('screen'); wl.addEventListener('release', () => (wl = null)); }
      if (!on && wl) { await wl.release(); wl = null; }
    } catch (e) { wl = null; }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (P.state === 'playing') { wake(true); try { synth.resume(); } catch (e) { } }
  });

  /* ---------- playback ---------- */
  function loadSection(i, autoplay = true) {
    const item = P.queue[i]; if (!item) return stop();
    P.i = i; P.chunks = toChunks(item.lines); P.c = 0;
    if (!P.chunks.length) P.chunks = [item.title];
    highlight();
    if (autoplay) speakChunk(); else updateUI();
  }
  function speakChunk() {
    if (!synth) { toast('This browser can’t read aloud'); return; }
    const my = ++P.token;
    synth.cancel();
    const text = P.chunks[P.c];
    const u = new SpeechSynthesisUtterance(text);
    u.rate = P.rate; u.lang = (voice && voice.lang) || 'en-GB'; if (voice) u.voice = voice;
    u.onend = () => { if (my !== P.token || P.state !== 'playing') return; nextChunk(); };
    u.onerror = e => {
      if (my !== P.token) return;
      if (e.error === 'interrupted' || e.error === 'canceled') return;
      // e.g. synthesis-failed / synthesis-unavailable / not-allowed: stop advancing, keep the player so it can be retried
      P.state = 'paused'; wake(false); updateUI(); mediaSession();
      if (!P.warned) { P.warned = true; toast('This browser couldn’t read aloud just now. Tap play to try again.'); }
    };
    P.state = 'playing';
    synth.speak(u);
    wake(true); updateUI(); mediaSession();
  }
  function nextChunk() {
    if (P.c + 1 < P.chunks.length) { P.c++; speakChunk(); }
    else if (P.i + 1 < P.queue.length) loadSection(P.i + 1);
    else { P.state = 'paused'; P.c = 0; synth.cancel(); wake(false); updateUI(); mediaSession(); }
  }
  function pause() {
    if (P.state !== 'playing') return;
    P.token++; synth.cancel();            // cancel + restart the chunk on resume: pause()/resume() is unreliable on iOS
    P.state = 'paused'; wake(false); updateUI(); mediaSession();
  }
  function resume() { if (P.state === 'paused') speakChunk(); }
  function stop() {
    P.token++; if (synth) synth.cancel();
    P.state = 'idle'; P.queue = []; wake(false); highlight(); updateUI();
  }
  function start(keys, from = 0) {
    P.queue = keys.map(sectionInfo).filter(Boolean);
    if (!P.queue.length) return;
    player.hidden = false;
    loadSection(Math.max(0, Math.min(from, P.queue.length - 1)));
  }
  function jump(d) {
    const n = P.i + d; if (n < 0 || n >= P.queue.length) return;
    const wasPlaying = P.state === 'playing';
    P.token++; synth && synth.cancel();
    loadSection(n, wasPlaying || P.state === 'paused');
  }

  /* ---------- UI ---------- */
  function highlight() {
    $$('.speaking').forEach(e => e.classList.remove('speaking'));
    $$('.listen.on, .playall.on').forEach(e => e.classList.remove('on'));
    if (P.state === 'idle') { highlight.last = null; return; }
    const item = P.queue[P.i]; if (!item) return;
    const el = sectionInfo(item.key)?.el;
    if (el) { for (let d = el.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) { if (!d.open) { d.open = true; if (d.dataset.learn) LEARN_OPEN.add(d.dataset.learn); } } el.classList.add('speaking'); if (highlight.last !== item.key) { highlight.last = item.key; setTimeout(() => el.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50); } }
    $$(`[data-listen="${CSS.escape(item.key)}"]`).forEach(b => b.classList.add('on'));
  }
  function updateUI() {
    const active = P.state !== 'idle';
    player.hidden = !active;
    document.body.classList.toggle('listening', active);
    const item = P.queue[P.i];
    $('#pl-title').textContent = item ? item.title : '';
    $('#pl-sub').textContent = item ? [item.sub, P.queue.length > 1 ? `${P.i + 1} of ${P.queue.length}` : ''].filter(Boolean).join(' · ') : '';
    player.classList.toggle('paused', P.state !== 'playing');
    $('.pl-play', player).setAttribute('aria-label', P.state === 'playing' ? 'Pause' : 'Play');
    $('.pl-speed', player).textContent = String(P.rate).replace(/\.0$/, '') + '×';
    $('[data-pl=prev]', player).disabled = P.i <= 0;
    $('[data-pl=next]', player).disabled = P.i >= P.queue.length - 1;
  }
  function mediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      const item = P.queue[P.i];
      if (item && window.MediaMetadata) navigator.mediaSession.metadata = new MediaMetadata({ title: item.title, artist: item.sub || 'The Wealth Trade Map', album: 'The Wealth Trade Map' });
      navigator.mediaSession.playbackState = P.state === 'playing' ? 'playing' : 'paused';
      const h = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch (e) { } };
      h('play', resume); h('pause', pause); h('previoustrack', () => jump(-1)); h('nexttrack', () => jump(1)); h('stop', stop);
    } catch (e) { }
  }

  player.addEventListener('click', e => {
    const b = e.target.closest('[data-pl]'); if (!b) return;
    const a = b.dataset.pl;
    if (a === 'toggle') P.state === 'playing' ? pause() : resume();
    if (a === 'prev') jump(-1);
    if (a === 'next') jump(1);
    if (a === 'speed') { P.rate = SPEEDS[(SPEEDS.indexOf(P.rate) + 1) % SPEEDS.length]; localStorage.setItem('wtm:rate', P.rate); if (P.state === 'playing') speakChunk(); else updateUI(); }
    if (a === 'close') stop();
  });

  // listen buttons and play-all (capture so edit-mode / card handlers don't swallow them)
  document.addEventListener('click', e => {
    const lb = e.target.closest('[data-listen]');
    if (lb) {
      e.preventDefault(); e.stopPropagation();
      const key = lb.dataset.listen;
      if (P.state !== 'idle' && P.queue[P.i] && P.queue[P.i].key === key) { P.state === 'playing' ? pause() : resume(); return; }
      const keys = contextKeys(key); start(keys, Math.max(0, keys.indexOf(key))); return;
    }
    const pa = e.target.closest('[data-playall]');
    if (pa) {
      e.preventDefault(); e.stopPropagation();
      const cid = pa.dataset.playall;
      const d = $(`.learn[data-learn="${CSS.escape(cid)}"]`); if (d && !d.open) { d.open = true; LEARN_OPEN.add(cid); }
      const keys = typeKeys(cid);
      if (P.state === 'playing' && P.queue.length === keys.length && P.queue.every((q, k) => q.key === keys[k])) { pause(); return; }
      start(keys, 0);
    }
  }, true);

  // after the app re-renders, re-apply highlight
  const mo = new MutationObserver(() => { if (P.state !== 'idle' && !$('.speaking')) highlight(); });
  mo.observe($('.panel'), { childList: true, subtree: true });

  addEventListener('pagehide', () => { P.token++; synth && synth.cancel(); });
  window.WTMListen = P; // for testing
})();
