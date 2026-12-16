#!/usr/bin/env python3
"""Pre-generate the recorded (natural) listening voices with Kokoro-82M, a free open-source TTS that runs on this box.

    python3 scripts/build-audio.py                    # dump texts (needs Node + Chrome), then make any missing audio
    python3 scripts/build-audio.py --no-dump          # reuse audio/texts.json
    python3 scripts/build-audio.py --voice bf_emma    # one voice only
    python3 scripts/build-audio.py --check            # report what is missing/stale, change nothing
    python3 scripts/build-audio.py --prune            # also delete audio files no section uses any more
    python3 scripts/build-audio.py --manifest-only    # just rewrite audio/manifest.json from what exists
    python3 scripts/build-audio.py --primers          # the Industries primers instead (see below)

What it does
  1. scripts/dump-listen-text.mjs opens the real app and writes audio/texts.json: the exact lines the Listen player reads for
     every learning section, hub section and "who needs whom" view.
  2. Each section gets a hash of its lines (same function as listen.js, see h53). The audio file is audio/<voice>/<hash>.mp3.
     Unchanged text means the file already exists and is skipped. Edited research text gets a new hash, so it is regenerated
     (the old file is removed with --prune). The app finds the file by hashing the text it is about to read, so any text that has no
     recording (a business you added or edited, say) is simply read by the device voice instead.
  3. The text is lightly normalised for speaking (money, percentages, acronyms) before synthesis. Change NORMALISE_VERSION if you
     change normalise(), so everything is regenerated.
  4. Audio is mono MP3, 24 kHz, 40 kbps. audio/manifest.json lists the voices and the section hashes.

Industry primers (--primers): the same thing for the Industries section of the Learn tab, but kept out of git. 37 primers of ~15 min in two
voices is far more audio than the repo should carry, so they are encoded at 32 kbps mono into audio-primers/<voice>/<hash>.mp3 (git-ignored),
with their own manifest, and published to a free Cloudflare Pages project (scripts/deploy-primer-audio.sh). industries.json says where
(audioBase). Only primers that exist (ready in industries.json) AND are marked final in research/industries/_final.json are recorded
(--include-provisional overrides).

One-time setup on the box (about 350 MB, not committed; lives outside the repo):
    python3 -m venv tts/venv && tts/venv/bin/pip install kokoro-onnx soundfile
    download kokoro-v1.0.onnx and voices-v1.0.bin from
    https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0 into tts/models/
Set KOKORO_DIR to the folder holding venv/ and models/ (default: ../tts next to the repo's parent folder).
"""
import os, sys, re, json, subprocess, time, argparse, shutil
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUDIO = os.path.join(ROOT, 'audio')
AUDIO_PRIMERS = os.path.join(ROOT, 'audio-primers')
BITRATE = '40k'
KDIR = os.environ.get('KOKORO_DIR') or os.path.join(os.path.dirname(ROOT), 'tts')
NORMALISE_VERSION = 1
VOICES = [  # id (Kokoro voice), display name, description
    ('bf_emma', 'Emma', 'British · female'),
    ('bm_george', 'George', 'British · male'),
]
GAP_LINES = 0.45   # seconds of silence between lines

def h53(s, seed=0):
    """cyrb53: the same 53-bit hash as h53() in listen.js (works on UTF-16 code units, like JS)."""
    M = 0xffffffff
    b = s.encode('utf-16-le'); units = [b[i] | (b[i + 1] << 8) for i in range(0, len(b), 2)]
    h1 = (0xdeadbeef ^ seed) & M; h2 = (0x41c6ce57 ^ seed) & M
    for ch in units:
        h1 = ((h1 ^ ch) * 2654435761) & M
        h2 = ((h2 ^ ch) * 1597334677) & M
    h1 = ((h1 ^ (h1 >> 16)) * 2246822507) & M
    h1 ^= ((h2 ^ (h2 >> 13)) * 3266489909) & M
    h2 = ((h2 ^ (h2 >> 16)) * 2246822507) & M
    h2 ^= ((h1 ^ (h1 >> 13)) * 3266489909) & M
    return format(4294967296 * (2097151 & h2) + (h1 & M), 'x')

def lines_hash(lines): return h53('\n'.join(lines))

# ---------- speaking-friendly text ----------
SPELL_WORDS = {'HOOKE': 'Hooke', 'ATOL': 'Attol', 'SEND': 'send', 'FIG': 'fig', 'AIM': 'aim', 'STEP': 'step', 'COVID': 'Covid',
               'CASC': 'Cask', 'UCAS': 'Yoo-cass', 'RICS': 'Ricks', 'OFSI': 'Off-see', 'PHIN': 'Fin', 'EBITDAR': 'ebit-dar',
               'MYBA': 'My-ba', 'PAYE': 'pay', 'QEST': 'Quest', 'AXA': 'Axa', 'NATO': 'Nato', 'LTT': 'L T T', 'VAT': 'V A T'}
UNITS = {'bn': 'billion', 'm': 'million', 'k': 'thousand'}
CUR = {'£': 'pounds', '$': 'dollars', '€': 'euros'}

def normalise(t):
    t = t.replace('\u2212', '-').replace('\u00a0', ' ')
    t = re.sub(r'\bAPR/BPR\b', 'A P R and B P R', t)
    t = re.sub(r'\b(\d{2,4})/(\d{2})\b', r'\1 to \2', t)                       # 24/25, 2024/25
    def money(m):
        cur, num, unit = m.group(1), m.group(2), m.group(3)
        return f"{num}{' ' + UNITS[unit] if unit else ''} {CUR[cur]}"
    t = re.sub(r'([£$€])\s?(\d[\d,]*(?:\.\d+)?)\s?(bn|m|k)?(?![A-Za-z])', money, t)
    t = re.sub(r'(?<![\w.])(\d+(?:\.\d+)?)(bn|m|k)\b', lambda m: f"{m.group(1)} {UNITS[m.group(2)]}", t)
    t = re.sub(r'(\d)\s?[–—]\s?(\d)', r'\1 to \2', t)                          # ranges
    t = re.sub(r'\s?[–—]\s?(?=[£$€\d])', ' to ', t)
    t = t.replace('%', ' percent')
    t = re.sub(r'(?<![\w])\+(?=\d)', 'plus ', t); t = re.sub(r'(?<![\w])-(?=\d)', 'minus ', t)
    t = re.sub(r'/hr\b', ' an hour', t)
    t = t.replace('≈', 'about ').replace('~', 'about ').replace('÷', ' divided by ').replace('×', ' times ')
    t = re.sub(r'(?<=\w)\s?&\s?(?=\w)', ' and ', t); t = t.replace('&', ' and ')
    t = re.sub(r'\bB2B\b', 'B to B', t)
    def acr(m):
        w = m.group(0)
        if w in SPELL_WORDS: return SPELL_WORDS[w]
        if not re.search(r'[A-Z]{2}|[A-Z]\d', w): return w
        return ' '.join(re.findall(r'[A-Z]|\d+', w))          # IHT -> I H T, FY2024 -> F Y 2024
    t = re.sub(r'\b[A-Z][A-Z0-9]{1,7}\b', acr, t)
    t = re.sub(r'(?<=\d)/(?=\d)', ' slash ', t)
    t = re.sub(r'\s+', ' ', t).strip()
    return t

def sanity():
    assert h53('hello') and normalise('£1.5bn') == '1.5 billion pounds'
    assert normalise('£2,000–£3,000 a year') == '2,000 pounds to 3,000 pounds a year', normalise('£2,000–£3,000 a year')
    assert 'percent' in normalise('10–25%') and normalise('10–25%').startswith('10 to 25')

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--no-dump', action='store_true'); ap.add_argument('--check', action='store_true')
    ap.add_argument('--primers', action='store_true'); ap.add_argument('--include-provisional', action='store_true'); ap.add_argument('--prune', action='store_true'); ap.add_argument('--manifest-only', action='store_true'); ap.add_argument('--voice'); ap.add_argument('--shard', default=''); ap.add_argument('--threads', type=int, default=0); ap.add_argument('--limit', type=int, default=0)
    a = ap.parse_args(); sanity()
    global AUDIO, BITRATE
    core_texts, primer_texts = os.path.join(AUDIO, 'texts.json'), os.path.join(AUDIO_PRIMERS, 'texts.json')
    if a.primers: AUDIO, BITRATE = AUDIO_PRIMERS, '32k'
    texts_path = primer_texts if a.primers else core_texts
    if not a.no_dump:
        env = dict(os.environ)
        subprocess.check_call(['node', os.path.join(ROOT, 'scripts', 'dump-listen-text.mjs'), core_texts, primer_texts], env=env)
    items = json.load(open(texts_path, encoding='utf8'))['items'] if os.path.exists(texts_path) else []
    if a.primers and not a.include_provisional:       # only primers Friday has marked final (research/industries/_final.json)
        fin = json.load(open(os.path.join(ROOT, 'research', 'industries', '_final.json')))['final']
        ids = {e['id'] for e in json.load(open(os.path.join(ROOT, 'industries.json')))['industries'] if e['n'] in fin}
        skipped = {it['key'].split(':')[1] for it in items if it['key'].split(':')[1] not in ids}
        items = [it for it in items if it['key'].split(':')[1] in ids]
        print(f"final primers: {sorted(fin)}; {len(skipped)} provisional primers not recorded")
    secs = {}
    for it in items: secs.setdefault(lines_hash(it['lines']), it)           # identical text shares one file
    voices = [v for v in VOICES if not a.voice or v[0] == a.voice]
    os.makedirs(AUDIO, exist_ok=True)
    manifest_path = os.path.join(AUDIO, 'manifest.json')
    man = json.load(open(manifest_path)) if os.path.exists(manifest_path) else {}
    man_items = man.get('items', {})
    todo = {}
    for vid, _, _ in voices:
        for h, it in secs.items():
            norm = h53(NORMALISE_VERSION.__str__() + '|' + vid + '|' + '\n'.join(normalise(l) for l in it['lines']))
            f = os.path.join(AUDIO, vid, h + '.mp3')
            if not os.path.exists(f) or man_items.get(h, {}).get('n', {}).get(vid) != norm:
                todo.setdefault(vid, []).append((h, it, norm))
    if a.manifest_only: todo = {}
    if a.shard:                       # --shard i/n : this worker takes every n-th missing section (run n workers in parallel)
        si, sn = (int(x) for x in a.shard.split('/'))
        todo = {v: [t for j, t in enumerate(l) if j % sn == si] for v, l in todo.items()}
    print(f"{len(secs)} sections x {len(voices)} voices; to make: " + ', '.join(f'{v}={len(todo.get(v, []))}' for v, _, _ in voices))
    if a.check: return
    if todo:
        import numpy as np
        sys.path.insert(0, '')
        from kokoro_onnx import Kokoro
        mp, vp = os.path.join(KDIR, 'models', 'kokoro-v1.0.onnx'), os.path.join(KDIR, 'models', 'voices-v1.0.bin')
        if a.threads:                 # one thread per worker is the most efficient way to use many cores
            import onnxruntime as rt
            so = rt.SessionOptions(); so.intra_op_num_threads = a.threads; so.inter_op_num_threads = 1
            sess = rt.InferenceSession(mp, sess_options=so, providers=['CPUExecutionProvider']); sess._model_path = mp
            k = Kokoro.from_session(sess, vp)
        else:
            k = Kokoro(mp, vp)
        for vid, lst in todo.items():
            os.makedirs(os.path.join(AUDIO, vid), exist_ok=True)
            for n, (h, it, norm) in enumerate(lst[:a.limit] if a.limit else lst, 1):
                t0 = time.time(); chunks = []
                for l in it['lines']:
                    s = normalise(l)
                    if not s: continue
                    audio, sr = k.create(s, voice=vid, speed=1.0, lang='en-gb')
                    chunks.append(audio.astype('float32')); chunks.append(np.zeros(int(sr * GAP_LINES), dtype='float32'))
                wav = np.concatenate(chunks[:-1]) if chunks else np.zeros(1, dtype='float32')
                out = os.path.join(AUDIO, vid, h + '.mp3'); tmp = out + '.tmp.mp3'
                p = subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'f32le', '-ar', str(sr), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', BITRATE, '-ar', '24000', '-ac', '1', tmp], input=wav.tobytes())
                if p.returncode: sys.exit('ffmpeg failed')
                os.replace(tmp, out)
                # record this file in its own sidecar so parallel voice runs never fight over manifest.json
                side = os.path.join(AUDIO, vid, 'index.json')
                import fcntl
                with open(side + '.lock', 'w') as lk:
                    fcntl.flock(lk, fcntl.LOCK_EX)
                    idx = json.load(open(side)) if os.path.exists(side) else {}
                    idx[h] = {'k': it['key'] + ((':' + it['variant']) if it['variant'] else ''), 'n': norm, 'd': round(len(wav) / sr, 1)}
                    json.dump(idx, open(side + '.tmp', 'w')); os.replace(side + '.tmp', side)
                print(f"[{vid} {n}/{len(lst)}] {it['key']} {len(wav)/sr:.0f}s audio in {time.time()-t0:.0f}s -> {os.path.getsize(out)//1024} KB", flush=True)
    # (re)write manifest from the sidecars
    man = {'version': 1, 'engine': 'Kokoro-82M (open source, run on the box)', 'bitrate': BITRATE[:-1] + ' kbps mono MP3',
           'voices': [{'id': v, 'name': n, 'desc': d} for v, n, d in VOICES], 'items': {}}
    for vid, _, _ in VOICES:
        side = os.path.join(AUDIO, vid, 'index.json')
        if not os.path.exists(side): continue
        for h, e in json.load(open(side)).items():
            if h not in secs or not os.path.exists(os.path.join(AUDIO, vid, h + '.mp3')): continue
            m = man['items'].setdefault(h, {'k': e['k'], 'n': {}, 'd': {}, 'v': []})
            m['n'][vid] = e['n']; m['d'][vid] = e['d']; m['v'].append(vid)
    if a.prune:
        for vid, _, _ in VOICES:
            d = os.path.join(AUDIO, vid)
            if not os.path.isdir(d): continue
            for f in os.listdir(d):
                if f.endswith('.mp3') and f[:-4] not in secs: os.remove(os.path.join(d, f)); print('pruned', vid, f)
    json.dump(man, open(manifest_path, 'w'), indent=0)
    tot = sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(AUDIO) for f in fs if f.endswith('.mp3'))
    print(f"manifest: {len(man['items'])} sections; audio total {tot/1e6:.1f} MB")

main()
