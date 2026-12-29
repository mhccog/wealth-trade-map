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
  const SKIP = 'button, select, input, textarea, svg, a.mini, .relabel, .ed, .learn-n, .tg-n, .tg-done, .links li .x, .cite, .wib, .wibrow, .xopen, .tick, .nchips, .donebtn, .srcs, .pl-chips, .indrow, .lstate, script, style, [hidden], .novoice';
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
    if (kind === 'ind') {
      const el = $(`.isec[data-lkey="${CSS.escape(key)}"]`); if (!el) return null;
      const I = indBy(a);
      return { key, title: $('.isec-t', el).textContent.trim(), sub: I ? I.title : 'Industry', lines: readText(el), el };
    }
    if (kind === 'hub') {
      const el = $(`.hsec[data-lkey="${CSS.escape(key)}"]`); if (!el) return null;
      return { key, title: $('h3', el).textContent.trim(), sub: 'Learn', lines: readText(el), el };
    }
    if (kind === 'buyers' || kind === 'buyer' || kind === 'deal' || kind === 'summary' || kind === 'salebiz') {
      const el = $(`[data-lkey="${CSS.escape(key)}"]`); if (!el) return null;
      const h = $('h2', el);
      const titles = { sources: 'Where to find buyers', home: 'Buyers overview' };
      return { key, title: h ? h.textContent.trim() : (titles[a] || (kind === 'summary' ? 'Anonymous summary' : 'Buyers')), sub: 'Buyers (private)', lines: readText(el), el };
    }
    if (kind === 'notes' || kind === 'note' || kind === 'play' || kind === 'pb') {
      const el = $(`[data-lkey="${CSS.escape(key)}"]`); if (!el) return null;
      const h = $('h2, h3', el);
      return { key, title: h ? h.textContent.trim() : (kind === 'play' || kind === 'pb' ? 'Playbook' : 'Field notes'), sub: kind === 'play' || kind === 'pb' ? 'Playbook' : 'Field notes', lines: readText(el), el };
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
    if (kind === 'ind') return indKeys(a);
    if (kind === 'hub') return $$('#pane-learn .hsec[data-lkey]').map(e => e.dataset.lkey);
    if (kind === 'buyers' || kind === 'buyer' || kind === 'deal' || kind === 'summary' || kind === 'salebiz') return [key];
    return [key];
  }
  function typeKeys(cid) { return (LEARN.slots || []).map(s => `learn:${cid}:${s.id}`); }

  /* ---------- voices ----------
     1. Recorded natural voices (audio/<voice>/<hash>.mp3, made by scripts/build-audio.py), played through an <audio> element.
        That is what keeps playing with the iPhone screen locked, and it gets lock-screen controls through the Media Session API.
     2. The device's own speechSynthesis voices: used when the picked voice is a device voice, or when a section has no recording
        (text you added or edited yourself). The recording is found by hashing the exact text about to be read. */
  const AUD = new Audio(); AUD.preload = 'auto'; AUD.setAttribute('playsinline', '');
  let MAN = null;
  const VK = 'wtm:voice';
  let VSEL = localStorage.getItem(VK) || '';            // 'rec:<id>' | 'dev:<voiceURI>' | 'dev:' (automatic device voice) | '' (default)
  fetch('audio/manifest.json').then(r => (r.ok ? r.json() : null)).then(j => { MAN = j; updateUI(); }).catch(() => { });
  function h53(str, seed = 0) {                         // cyrb53: same hash as scripts/build-audio.py
    let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for (let i = 0, ch; i < str.length; i++) { ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507); h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507); h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  }
  const selId = () => VSEL || (MAN && MAN.voices && MAN.voices[0] ? 'rec:' + MAN.voices[0].id : 'dev:');
  function recUrl(item) {
    const s = selId(); if (!s.startsWith('rec:')) return null;
    const vid = s.slice(4), h = h53(item.lines.join('\n')).toString(16);
    let e = MAN && MAN.items && MAN.items[h];
    if (e && (e.v || []).includes(vid)) return `audio/${vid}/${h}.mp3`;
    e = PMAN && PMAN.items && PMAN.items[h];                                  // industry primers: hosted separately (IND.audioBase)
    if (e && (e.v || []).includes(vid) && IND.audioBase) return `${IND.audioBase}${vid}/${h}.mp3`;
    return null;
  }
  const isRich = v => /enhanced|premium|siri|neural|natural/i.test(v.name);
  const richTag = v => { const m = /premium|enhanced|siri|neural|natural/i.exec(v.name); return m ? (/neural|natural/i.test(m[0]) ? 'Natural' : m[0][0].toUpperCase() + m[0].slice(1).toLowerCase()) : ''; };
  const cleanName = v => v.name.replace(/\s*\((enhanced|premium|compact)[^)]*\)/i, '').replace(/^(Google|Microsoft)\s+/i, '').replace(/\s+Online\s*\(Natural\)/i, '');
  function deviceVoices() {
    const vs = synth ? synth.getVoices() : [];
    const rank = v => (/^en[-_]GB/i.test(v.lang) ? 0 : /^en/i.test(v.lang) ? 1 : 2) * 2 + (isRich(v) ? 0 : 1);
    return vs.filter(v => /^en/i.test(v.lang)).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  }
  function deviceVoice() {                              // the device voice to use right now
    const s = selId(); const list = deviceVoices();
    if (s.startsWith('dev:') && s.length > 4) { const v = (synth ? synth.getVoices() : []).find(x => x.voiceURI === s.slice(4)); if (v) return v; }
    return list[0] || null;
  }
  if (synth) synth.addEventListener?.('voiceschanged', () => { if (!$('#voicemenu').hidden) renderVoiceMenu(); });

  /* ---------- wake lock: keeps the screen from auto-locking while a device voice is reading (iOS 16.4+, Android) ---------- */
  let wl = null;
  async function wake(on) {
    try {
      if (on && 'wakeLock' in navigator && !wl) { wl = await navigator.wakeLock.request('screen'); wl.addEventListener('release', () => (wl = null)); }
      if (!on && wl) { await wl.release(); wl = null; }
    } catch (e) { wl = null; }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (P.state === 'playing' && P.mode === 'tts') { wake(true); try { synth.resume(); } catch (e) { } }
  });

  /* ---------- playback ---------- */
  function setAudioSrc() { if (AUD.dataset.src !== P.url) { P.swap = Date.now(); AUD.src = P.url; AUD.dataset.src = P.url; } }
  function stopAudio() { P.swap = Date.now(); AUD.pause(); if (AUD.dataset.src) { AUD.removeAttribute('src'); AUD.dataset.src = ''; AUD.load(); } }
  function stopTTS() { P.token++; if (synth) synth.cancel(); }
  function loadSection(i, autoplay = true) {
    const item = P.queue[i]; if (!item) return stop();
    P.i = i; P.chunks = toChunks(item.lines); P.c = 0;
    if (!P.chunks.length) P.chunks = [item.title];
    P.url = recUrl(item); P.mode = P.url ? 'audio' : 'tts';
    highlight();
    if (P.mode === 'audio') { stopTTS(); setAudioSrc(); AUD.currentTime = 0; AUD.playbackRate = P.rate; } else stopAudio();
    if (autoplay) play(); else { updateUI(); mediaSession(); }
  }
  function play() { P.mode === 'audio' ? playAudio() : speakChunk(); }
  function playAudio() {
    const my = ++P.token; setAudioSrc(); AUD.playbackRate = P.rate; P.state = 'playing';
    const pr = AUD.play();
    if (pr && pr.catch) pr.catch(err => {
      if (my !== P.token || P.mode !== 'audio') return;
      if (err && err.name === 'NotAllowedError') { P.state = 'paused'; updateUI(); mediaSession(); toast('Tap play to start'); }
      else if (err && err.name !== 'AbortError') toTTS();
    });
    wake(false); updateUI(); mediaSession(); prefetchNext();
  }
  function toTTS() {                                    // the recording could not be played (offline, missing): use the device voice
    P.mode = 'tts'; stopAudio();
    if (!P.warnedRec) { P.warnedRec = true; toast('The recorded voice isn’t available just now. Using this device’s voice.'); }
    if (P.state === 'playing') speakChunk(); else updateUI();
  }
  function prefetchNext() { const nx = P.queue[P.i + 1]; const u = nx && recUrl(nx); if (u) fetch(u).catch(() => { }); }
  AUD.addEventListener('ended', () => {
    if (P.mode !== 'audio' || P.state !== 'playing') return;
    if (P.i + 1 < P.queue.length) loadSection(P.i + 1);
    else { P.state = 'paused'; AUD.currentTime = 0; updateUI(); mediaSession(); }
  });
  AUD.addEventListener('error', () => { if (P.state !== 'idle' && P.mode === 'audio' && AUD.dataset.src) toTTS(); });
  AUD.addEventListener('pause', () => { if (P.mode === 'audio' && P.state === 'playing' && !AUD.ended && Date.now() - (P.swap || 0) > 400) { P.state = 'paused'; updateUI(); mediaSession(); } });   // phone call, headphones unplugged, lock screen
  AUD.addEventListener('play', () => { if (P.mode === 'audio' && P.state === 'paused' && P.queue.length) { P.state = 'playing'; updateUI(); mediaSession(); } });
  ['loadedmetadata', 'ratechange', 'seeked'].forEach(ev => AUD.addEventListener(ev, positionState));
  function positionState() {
    try { if (P.mode === 'audio' && isFinite(AUD.duration) && 'setPositionState' in navigator.mediaSession) navigator.mediaSession.setPositionState({ duration: AUD.duration, playbackRate: AUD.playbackRate || 1, position: Math.min(AUD.currentTime, AUD.duration) }); } catch (e) { }
  }
  function speakChunk() {
    if (!synth) { toast('This browser can’t read aloud'); return; }
    const my = ++P.token;
    synth.cancel();
    const text = P.chunks[P.c];
    const u = new SpeechSynthesisUtterance(text);
    const voice = deviceVoice();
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
    P.state = 'paused';
    if (P.mode === 'audio') AUD.pause(); else { P.token++; synth.cancel(); }   // TTS: cancel + restart the chunk on resume (pause()/resume() is unreliable on iOS)
    wake(false); updateUI(); mediaSession();
  }
  function resume() {
    if (P.state !== 'paused') return;
    if (P.mode === 'audio') playAudio(); else speakChunk();
  }
  function stop() {
    stopTTS(); stopAudio();
    P.state = 'idle'; P.queue = []; P.url = null; wake(false); closeVoiceMenu(); highlight(); updateUI();
    try { navigator.mediaSession.playbackState = 'none'; } catch (e) { }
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
    stopTTS();
    loadSection(n, wasPlaying || P.state === 'paused');
  }

  /* ---------- UI ---------- */
  function highlight() {
    $$('.speaking').forEach(e => e.classList.remove('speaking'));
    $$('.listen.on, .playall.on, .primer-play.on').forEach(e => e.classList.remove('on'));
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
    $('#pl-sub').textContent = item ? [P.queue.length > 1 ? `${P.i + 1} of ${P.queue.length}` : '', item.sub].filter(Boolean).join(' · ') : '';
    $('#pl-voice').textContent = voiceLabel();
    player.classList.toggle('paused', P.state !== 'playing');
    $('.pl-play', player).setAttribute('aria-label', P.state === 'playing' ? 'Pause' : 'Play');
    $('.pl-speed', player).textContent = String(P.rate).replace(/\.0$/, '') + '×';
    $('[data-pl=prev]', player).disabled = P.i <= 0;
    $('[data-pl=next]', player).disabled = P.i >= P.queue.length - 1;
  }
  function voiceLabel() {
    const s = selId();
    if (P.mode === 'audio' && s.startsWith('rec:')) { const v = MAN && MAN.voices.find(x => x.id === s.slice(4)); return v ? v.name : 'Voice'; }
    const dv = deviceVoice();
    return dv ? cleanName(dv) : 'Device voice';
  }
  /* ---------- voice picker ---------- */
  function closeVoiceMenu() { const m = $('#voicemenu'); if (!m) return; m.hidden = true; $('#pl-voice').setAttribute('aria-expanded', 'false'); }
  function renderVoiceMenu() {
    const m = $('#voicemenu'), cur = selId(), dev = deviceVoices();
    const row = (id, name, desc, tag) => `<button type="button" role="menuitemradio" class="vm-row" data-v="${esc(id)}" aria-checked="${id === cur}"><span class="vm-t"><span class="vm-n">${esc(name)}${tag ? ` <em>${esc(tag)}</em>` : ''}</span>${desc ? `<span class="vm-d">${esc(desc)}</span>` : ''}</span><i class="vm-ck" aria-hidden="true"></i></button>`;
    m.innerHTML = `<div class="vm-h">Voice</div>`
      + (MAN && MAN.voices && MAN.voices.length ? `<div class="vm-g">Recorded</div>${MAN.voices.map(v => row('rec:' + v.id, v.name, v.desc)).join('')}` : '')
      + `<div class="vm-g">This device</div>${row('dev:', 'Automatic', dev[0] ? 'Best English voice on this device' : 'Default device voice')}`
      + dev.map(v => row('dev:' + v.voiceURI, cleanName(v), v.lang.replace('_', '-'), richTag(v))).join('')
      + `<p class="vm-note">Recorded voices cover the learning sections. Anything else, such as businesses you add or edit, is read by a device voice.</p>`;
  }
  function openVoiceMenu() { renderVoiceMenu(); $('#voicemenu').hidden = false; $('#pl-voice').setAttribute('aria-expanded', 'true'); $('#voicemenu [aria-checked=true]')?.scrollIntoView({ block: 'nearest' }); }
  function chooseVoice(id) {
    VSEL = id; localStorage.setItem(VK, id); P.warnedRec = false; closeVoiceMenu();
    if (P.state !== 'idle') { const playing = P.state === 'playing'; stopTTS(); loadSection(P.i, playing); } else updateUI();   // restart this section in the new voice
  }
  $('#pl-voice').addEventListener('click', e => { e.stopPropagation(); $('#voicemenu').hidden ? openVoiceMenu() : closeVoiceMenu(); });
  $('#voicemenu').addEventListener('click', e => { e.stopPropagation(); const b = e.target.closest('[data-v]'); if (b) chooseVoice(b.dataset.v); });
  document.addEventListener('click', e => { if (!e.target.closest('#voicemenu, #pl-voice')) closeVoiceMenu(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeVoiceMenu(); });

  function mediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      const item = P.queue[P.i];
      if (item && window.MediaMetadata) navigator.mediaSession.metadata = new MediaMetadata({ title: item.title, artist: item.sub || 'The Curiosity Atlas', album: 'The Curiosity Atlas' });
      navigator.mediaSession.playbackState = P.state === 'playing' ? 'playing' : 'paused';
      const h = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch (e) { } };
      h('play', resume); h('pause', pause); h('previoustrack', () => jump(-1)); h('nexttrack', () => jump(1)); h('stop', stop);
      if (P.mode === 'audio') { h('seekbackward', () => { AUD.currentTime = Math.max(0, AUD.currentTime - 10); }); h('seekforward', () => { AUD.currentTime = Math.min(AUD.duration || 1e9, AUD.currentTime + 10); }); h('seekto', d => { if (d && d.seekTime != null) AUD.currentTime = d.seekTime; }); }
      else { h('seekbackward', null); h('seekforward', null); h('seekto', null); }
    } catch (e) { }
  }

  player.addEventListener('click', e => {
    const b = e.target.closest('[data-pl]'); if (!b) return;
    const a = b.dataset.pl;
    if (a === 'toggle') P.state === 'playing' ? pause() : resume();
    if (a === 'prev') jump(-1);
    if (a === 'next') jump(1);
    if (a === 'speed') { P.rate = SPEEDS[(SPEEDS.indexOf(P.rate) + 1) % SPEEDS.length]; localStorage.setItem('wtm:rate', P.rate); if (P.mode === 'audio') { AUD.playbackRate = P.rate; updateUI(); } else if (P.state === 'playing') speakChunk(); else updateUI(); }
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
    const pp = e.target.closest('[data-playprimer]');
    if (pp) {
      e.preventDefault(); e.stopPropagation();
      const keys = indKeys(pp.dataset.playprimer);
      if (P.queue.length === keys.length && keys.length && P.queue.every((q, k) => q.key === keys[k])) { if (P.state === 'playing') { pause(); return; } if (P.state === 'paused') { resume(); return; } }
      start(keys, 0); return;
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

  addEventListener('pagehide', () => { if (P.mode !== 'audio') { P.token++; synth && synth.cancel(); } });
  P.sectionInfo = sectionInfo; P.readText = readText; P.audio = AUD;
  window.WTMListen = P; // for testing and for scripts/dump-listen-text.mjs
})();
