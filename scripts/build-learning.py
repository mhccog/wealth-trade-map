#!/usr/bin/env python3
"""Rebuild learning.json from Friday's research files (research/*.md).

    python3 scripts/build-learning.py                 # reads ./research, writes ./learning.json
    python3 scripts/build-learning.py path/to/research

Nothing is invented here: every word in learning.json comes from the research files. The script only
(1) splits each sector file into the 9 learning slots, (2) turns tables into short bullets,
(3) keeps the sources table with its High/Medium/Low rating, and (4) parses file 00 (the hub) and
file 11 (the learning path). Re-run it whenever a research file changes (e.g. 06, 08, 09, 10 expanded).
Add the `--check` flag to print a short report instead of writing.
"""
import json, re, sys, os, glob, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
args = [a for a in sys.argv[1:] if not a.startswith('--')]
CHECK = '--check' in sys.argv
RDIR = args[0] if args else os.path.join(ROOT, 'research')

TYPES = {'01': 'rare', '02': 'bespoke', '03': 'property', '04': 'toys', '05': 'time',
         '06': 'access', '07': 'wealth', '08': 'health', '09': 'kids', '10': 'travel'}
SLOTS = [('overview', 'Quick overview'), ('how', 'How it works'), ('clients', 'Clients'),
         ('money', 'How it makes money'), ('problems', 'Problems'), ('terms', 'Insider terms'),
         ('trends', 'Trends'), ('say', 'What to say'), ('links', 'Problems → who could solve them')]
# README.md of the research pack ends its pricing section with a "Still weak" list. Each bullet is matched to a type by keyword
# (add a keyword here if Friday adds a new weak area; unmatched bullets are printed as a warning).
WEAK_KEYS = [('quintessentially', '05'), ('estate-manager', '05'), ('yacht', '04'), ('jet', '04'), ("annabel", '06'), ('club', '06'),
             ('bespoke', '02'), ('bupa', '08'), ('admissions', '09'), ('tutoring', '09'), ('travel commission', '10'),
             ('buying-agent', '03'), ('longevity', '08'), ('concierge', '05')]

def parse_weak(rdir):
    out, warn = {}, []
    path = os.path.join(rdir, 'README.md')
    if not os.path.exists(path): return out, warn
    txt = open(path, encoding='utf8').read()
    m = re.search(r'\*\*Still weak[^\n]*\n((?:\s*[-*] .*\n?)+)', txt)
    if not m: return out, warn
    for ln in m.group(1).split('\n'):
        ln = re.sub(r'^\s*[-*]\s+', '', ln).strip()
        if not ln: continue
        clean = re.sub(r'\*\*|\s*\([^)]*\)', '', ln).strip()
        for k, num in WEAK_KEYS:
            if k in ln.lower():
                out.setdefault(num, []).append(clean); break
        else: warn.append(ln)
    return out, warn

# links that no longer work: removed from the sources list (the citation itself stays, without a link)
DEAD_URL_PATTERNS = [r'\s*\(press release URL from search results; the fetch got a 404\):\s*https://www\.bain\.com/\S+',
                     r';?\s*comparison:\s*https://yourdreamschool\.com/\S+(?:\s*\([^)]*\))?',
                     r'https?://(?:www\.)?yourdreamschool\.com/\S+', r'https?://(?:www\.)?bain\.com/about/media-center/\S+']

def words(s): return len(re.findall(r"\w+", re.sub(r'\*|\[[^\]]*\]', '', s)))

def cells(line):
    line = line.strip()
    if line.startswith('|'): line = line[1:]
    if line.endswith('|'): line = line[:-1]
    return [c.strip() for c in line.split('|')]

def strip_bold(s):
    s = s.strip()
    m = re.fullmatch(r'\*\*(.+?)\*\*[:.]?', s)
    return m.group(1) if m else s

def sentences(p):
    out = re.findall(r'.+?(?:[.!?]+["\'’)\]*]*(?=\s+[A-Z0-9*(“"])|$)', p, flags=re.S)
    return [x.strip() for x in out if x.strip()]

# column headers that say nothing the first cell does not already say: shown without a label
GENERIC = {'what happens', 'examples', 'role', 'what it does', 'typical price', 'what it is', 'main revenue', 'price per year',
           'pay', 'number', 'what the filings show', 'what the accounts show', 'typical uk number', 'uk number', 'typical number', 'effect', 'meaning', 'uk numbers where sourced'}
EMPTY = {'', '–', '-', '—'}

def table_items(rows):
    """rows[0] = header, rows[1:] = body. One short bullet per row; source columns become a trailing note."""
    head, body = rows[0], rows[1:]
    out = []
    for r in body:
        r = r + [''] * (len(head) - len(r))
        first = r[0].strip()
        name = first if '**' in first else f"**{first}**"
        name = re.sub(r'\*\*(.+?)\*\*[:]?(?=\s|$)', r'**\1**', name, count=1) if False else name
        parts, srcs = [], []
        for k in range(1, len(head)):
            h, v = head[k].strip(), r[k].strip()
            if v in EMPTY: continue
            if h.lower().startswith('source'):
                srcs.append(v); continue
            parts.append(v if (k == 1 and h.lower() in GENERIC) else f"{h}: {v}")
        txt = name + (' — ' + '; '.join(parts) if parts else '')
        if srcs: txt += ' (' + '; '.join(srcs) + ')'
        out.append(txt)
    return out

def body_blocks(lines):
    """Markdown lines -> list of blocks: str (bullet), {'h':..}, {'p':..}, {'d':1,'x':..}."""
    blocks = []; i = 0
    while i < len(lines):
        ln = lines[i].rstrip()
        s = ln.strip()
        if not s or s == '---' or s.startswith('<!--'):
            i += 1; continue
        mh = re.match(r'^###\s+(.*)$', s)
        if mh:
            h = re.sub(r'^\d+\.\d+\s+', '', mh.group(1)).strip()
            h = re.sub(r'\s*\(upgraded and still weak\)', ' (still weak)', h)
            h = re.sub(r'\s*\(upgraded[^)]*\)', '', h)
            blocks.append({'h': h}); i += 1; continue
        if s.startswith('|'):                       # table
            rows = []
            while i < len(lines) and lines[i].strip().startswith('|'):
                cs = cells(lines[i])
                if not all(re.fullmatch(r':?-{2,}:?', c) for c in cs): rows.append(cs)
                i += 1
            if len(rows) > 1: blocks += table_items(rows)
            continue
        m = re.match(r'^(\s*)([-*]|\d+\.)\s+(.*)$', ln)
        if m and not re.match(r'^\*\*', s) or (m and re.match(r'^(\s*)([-*])\s+\*\*', ln)):
            depth = min(2, len(m.group(1)) // 2) if m.group(1) else 0
            txt = m.group(3).strip()
            blocks.append(txt if depth == 0 else {'d': depth, 'x': txt}); i += 1; continue
        if re.fullmatch(r'\*\*[^*]+\*\*(?:\s*\[[^\]]+\])*', s):   # a whole-line bold = sub-heading
            blocks.append({'h': re.sub(r'\*\*', '', s)}); i += 1; continue
        if s.startswith('>'): s = s.lstrip('> ').strip()
        # paragraph (may continue over following non-blank, non-structural lines)
        para = [s]; i += 1
        while i < len(lines) and lines[i].strip() and not re.match(r'^\s*([-*]|\d+\.)\s|^\s*\||^#', lines[i]):
            para.append(lines[i].strip()); i += 1
        p = ' '.join(para)
        if len(p) <= 260: blocks.append({'p': p})
        else:
            ss = sentences(p)
            blocks.append({'p': ss[0]})
            blocks += ss[1:]
    return blocks

def split_sections(text):
    parts = re.split(r'(?m)^## ', text)
    head = parts[0]; secs = {}
    for p in parts[1:]:
        title, _, body = p.partition('\n')
        m = re.match(r'(\d+)\.', title)
        key = m.group(1) if m else ('sources' if title.strip().lower().startswith('sources') else title.strip())
        secs[key] = body
    return head, secs

def rating_of(txt):
    m = re.search(r'\*\*(.+?)\*\*', txt)
    t = (m.group(1) if m else txt).lower()
    if 'low' in t: return 'low'
    if 'medium' in t: return 'med'
    return 'high'

def parse_sources(body):
    out = []
    for ln in body.split('\n'):
        if not ln.strip().startswith('|'): continue
        cs = cells(ln)
        if len(cs) < 3 or cs[0] in ('#',) or re.fullmatch(r'-+', cs[0]): continue
        n = cs[0]; rate = cs[-1]; text = '|'.join(cs[1:-1]).strip()
        for pat in DEAD_URL_PATTERNS: text = re.sub(pat, '', text)
        text = re.sub(r'\s+', ' ', text).strip(' ·;')
        urls = re.findall(r'https?://[^\s)·]+', text)
        out.append({'n': n, 'text': text, 'url': urls[0].rstrip('.,;') if urls else '', 'rating': rating_of(rate),
                    'ratingText': re.sub(r'\*', '', rate).strip()})
    return out

def parse_sector(path, num):
    text = open(path, encoding='utf8').read()
    head, secs = split_sections(text)
    title = re.search(r'^# (.+)$', head, re.M).group(1)
    title = re.sub(r'^\d+\s*·\s*', '', title)
    tl = [re.sub(r'^>\s*\d+\.\s*', '', l).strip() for l in head.split('\n') if re.match(r'^>\s*\d+\.', l)]
    rt = re.search(r'Reading time: about (\d+) min', head)
    slots = {}
    slots['overview'] = tl
    for key, sid in [('1', 'how'), ('2', 'clients'), ('3', 'money'), ('4', 'problems'), ('5', 'terms'), ('6', 'trends')]:
        slots[sid] = body_blocks(secs.get(key, '').split('\n')) if key in secs else []
    # section 7 -> say + links
    s7 = secs.get('7', '').split('\n')
    say, links, i = [], [], 0
    tbl = []
    rest = []
    for ln in s7:
        (tbl if ln.strip().startswith('|') else rest).append(ln)
    say = body_blocks(rest)
    rows = [cells(l) for l in tbl if not all(re.fullmatch(r':?-{2,}:?', c) for c in cells(l))]
    for r in rows[1:]:
        r = r + [''] * (3 - len(r))
        ids = [TYPES[n] for n in re.findall(r'\b(0[1-9]|10)\b', r[0]) if n in TYPES and TYPES[n] != TYPES[num]]
        label = re.sub(r'^(\*\*)?\d\d\s+', r'\1', r[0].strip())
        links.append({'x': label, 'to': ids})
        if r[1]: links.append({'d': 1, 'x': f"Problem it solves: {r[1]}"})
        if r[2]: links.append({'d': 1, 'x': f"Why it is credible: {r[2]}"})
    slots['say'] = say
    slots['links'] = links
    srcs = parse_sources(secs.get('sources', ''))
    return {
        'id': TYPES[num], 'file': os.path.basename(path), 'title': title, 'num': num,
        'fileReadMin': int(rt.group(1)) if rt else None,
        'weak': '; '.join(WEAKMAP.get(num, [])), 'slots': slots, 'sources': srcs,
    }

def blocks_text(bl):
    out = []
    for b in bl:
        if isinstance(b, str): out.append(b)
        else: out.append(b.get('x') or b.get('p') or b.get('h') or '')
    return ' '.join(out)

def parse_hub(path):
    text = open(path, encoding='utf8').read()
    head, secs = split_sections(text)
    tl = [re.sub(r'^>\s*\d+\.\s*', '', l).strip() for l in head.split('\n') if re.match(r'^>\s*\d+\.', l)]
    hub = {'tldr': tl}
    # 2. matrix
    cols = None; matrix = {}
    for ln in secs.get('2', '').split('\n'):
        if not ln.strip().startswith('|'): continue
        cs = cells(ln)
        if cs[0].startswith('Needs'):
            cols = [re.match(r'(\d\d)', c).group(1) for c in cs[1:] if re.match(r'\d\d', c)]; continue
        m = re.match(r'\*\*(\d\d) ', cs[0])
        if m and cols:
            matrix[TYPES[m.group(1)]] = {TYPES[c]: re.sub(r'\*', '', v) for c, v in zip(cols, cs[1:]) if re.sub(r'\*', '', v) in ('H', 'M', 'L')}
    hub['matrix'] = matrix
    # 3. ten best introductions
    intros = []
    for ln in secs.get('3', '').split('\n'):
        cs = cells(ln) if ln.strip().startswith('|') else None
        if not cs or not re.fullmatch(r'\d+', cs[0]): continue
        ids = []
        for n in re.findall(r'\b(0[1-9]|10)\b', cs[1]):
            if TYPES[n] not in ids: ids.append(TYPES[n])
        intros.append({'n': int(cs[0]), 'intro': re.sub(r'\*\*|^\d\d ', '', re.sub(r'\b0?(\d\d) ', '', cs[1])).strip(),
                       'types': ids, 'trigger': cs[2], 'problem': cs[3], 'evidence': cs[4] if len(cs) > 4 else ''})
    hub['intros'] = intros
    # 4. pair lines
    pairs = {}; cur = None
    for ln in secs.get('4', '').split('\n'):
        m = re.match(r'^\*\*(\d\d) .*? needs…\*\*', ln.strip())
        if m: cur = TYPES[m.group(1)]; pairs[cur] = []; continue
        if not cur or not re.match(r'^\s*[-*]\s', ln): continue
        txt = re.sub(r'^\s*[-*]\s+', '', ln)
        # split into partner tokens: bold spans that contain "NN Name (H|M)"
        toks = []
        for m in re.finditer(r'\*\*([^*]+?)\*\*', txt):
            inner = m.group(1)
            if not re.search(r'\((H|M)\)', inner): continue
            toks.append((m.start(), m.end(), inner))
        # sequences: "A and B:" -> group
        for k, (a, b, inner) in enumerate(toks):
            nxt = toks[k + 1][0] if k + 1 < len(toks) else len(txt)
            seg = txt[b:nxt].strip()
            toks[k] = (a, b, inner, seg)
        carry = []
        for k, (a, b, inner, seg) in enumerate(toks):
            parts = [p for p in inner.split('/')]
            rating = None; items = []
            for p in reversed(parts):
                r = re.search(r'\((H|M)\)', p)
                if r: rating = r.group(1)
                for n in re.findall(r'\b(0[1-9]|10)\b', p):
                    items.append((TYPES[n], rating))
            carry += items
            if re.fullmatch(r'(and|,)?\s*', seg): continue
            seg = re.sub(r'^[:\s]+', '', seg)
            for tid, rr in carry:
                pairs[cur].append({'to': tid, 'v': rr, 'x': seg})
            carry = []
    hub['pairs'] = pairs
    # 5. patterns, 6. etiquette, 7. template
    hub['patterns'] = body_blocks(secs.get('5', '').split('\n'))
    hub['etiquette'] = body_blocks(secs.get('6', '').split('\n'))
    tpl = [l.lstrip('> ').strip() for l in secs.get('7', '').split('\n') if l.strip().startswith('>')]
    hub['template'] = ' '.join(tpl)
    hub['note'] = 'Ratings are our judgement from the research in files 01–10. They are not survey data.'
    return hub

def parse_path(path):
    text = open(path, encoding='utf8').read()
    head, secs = split_sections(text)
    out = []
    for ln in secs.get('7', '').split('\n'):
        if not ln.strip().startswith('|'): continue
        cs = cells(ln)
        if not re.fullmatch(r'\d+', cs[0]): continue
        what = re.sub(r'\*\*', '', cs[2])
        ids = []
        for n in re.findall(r'\b(0[1-9]|10) (?=[A-Z])', what):
            if n in TYPES and TYPES[n] not in ids: ids.append(TYPES[n])
        if cs[0] == '1': ids = []     # session 1 is "the map" + all TL;DRs
        out.append({'n': int(cs[0]), 'when': re.sub(r'\*\*', '', cs[1]), 'what': what, 'time': re.sub(r'\*\*', '', cs[3]),
                    'types': ids})
    return out

def main():
    global WEAKMAP
    WEAKMAP, wwarn = parse_weak(RDIR)
    for w in wwarn: print('WARNING unmatched weak-source bullet:', w)
    doc = {'version': 2, 'built': datetime.date.today().isoformat(),
           'note': 'Built by scripts/build-learning.py from research/*.md. Do not edit by hand: re-run the script.',
           'placeholder': 'Research coming from Friday',
           'wib': 'https://app.notion.com/p/3ff9ffdbce5481ea9cc5c7679000f0fa',
           'slots': [{'id': i, 'title': t} for i, t in SLOTS], 'types': {}}
    report = []
    for num, tid in TYPES.items():
        fs = glob.glob(os.path.join(RDIR, num + '-*.md'))
        if not fs:
            doc['types'][tid] = {}; report.append(f'{num} {tid}: MISSING'); continue
        t = parse_sector(fs[0], num)
        wc = sum(words(blocks_text(b)) for b in t['slots'].values())
        t['readMin'] = max(1, round(wc / 238 + 1))   # words ÷ 238 wpm (Brysbaert 2019, as in file 11) + about 1 min for tables
        mix = {'high': 0, 'med': 0, 'low': 0}
        for s in t['sources']: mix[s['rating']] += 1
        t['mix'] = mix
        doc['types'][tid] = t
        report.append(f"{num} {tid}: {wc} words, ~{t['readMin']} min; slots " + ', '.join(f"{k}={len(v)}" for k, v in t['slots'].items()) + f"; sources H{mix['high']}/M{mix['med']}/L{mix['low']}")
    hubf = glob.glob(os.path.join(RDIR, '00-*.md'))
    if hubf: doc['hub'] = parse_hub(hubf[0])
    pf = glob.glob(os.path.join(RDIR, '11-*.md'))
    if pf: doc['path'] = parse_path(pf[0])
    print('\n'.join(report))
    if 'hub' in doc: print('hub: matrix rows', len(doc['hub']['matrix']), 'intros', len(doc['hub']['intros']), 'pairs', {k: len(v) for k, v in doc['hub']['pairs'].items()})
    if 'path' in doc: print('path sessions', len(doc['path']))
    if not CHECK:
        with open(os.path.join(ROOT, 'learning.json'), 'w', encoding='utf8') as f:
            json.dump(doc, f, ensure_ascii=False, indent=1)
        print('wrote learning.json', os.path.getsize(os.path.join(ROOT, 'learning.json')), 'bytes')

if __name__ == '__main__':
    main()
