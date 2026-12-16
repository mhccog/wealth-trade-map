#!/usr/bin/env python3
"""Build industries.json (the Industries section of the Learn tab) from Friday's industry primers.

    python3 scripts/build-industries.py                    # reads research/industries/, writes industries.json
    python3 scripts/build-industries.py path/to/industries # read from another folder (e.g. Friday's working folder)
    python3 scripts/build-industries.py --check            # report only, write nothing
    python3 scripts/build-industries.py --audio-base URL   # where the recorded primer audio is hosted (default below)

Inputs
  research/industries/_map.json   the 37 industries (number, id, title, sector) and which industry each business "sub" belongs to.
                                  Judgement calls are listed under "notes". Edit it, re-run, done.
  research/industries/NN-slug.md  one primer per industry, NN = the industry number in _map.json (the slug part is ignored).
                                  Headings (any of ##/#/###, numbering optional): Quick picture, Origins & history, How it works,
                                  How it makes money, Key players & famous names, Customers, Rules regulation & bodies, Insider language,
                                  Stories worth knowing, Trends now, The future, Problems & pain points, Sources (table with a
                                  High/Medium/Low rating per source, or a numbered list ending in the rating).

Missing files are fine: that industry shows "researching…" in the app. A file that is only partly written (fewer than --min-sections
of the 12 sections filled) also stays "researching…" until it is complete, and the report says why.
Nothing is written by hand: every word of a primer comes from the file. The markdown parsing is shared with build-learning.py.
"""
import json, re, sys, os, glob, datetime, argparse, importlib.util

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location('build_learning', os.path.join(ROOT, 'scripts', 'build-learning.py'))
BL = importlib.util.module_from_spec(spec); spec.loader.exec_module(BL)

SECTIONS = [('quick', 'Quick picture'), ('origins', 'Origins & history'), ('how', 'How it works'), ('money', 'How it makes money'),
            ('players', 'Key players & famous names'), ('customers', 'Customers'), ('rules', 'Rules, regulation & bodies'),
            ('terms', 'Insider language'), ('stories', 'Stories worth knowing'), ('trends', 'Trends now'), ('future', 'The future'),
            ('problems', 'Problems & pain points')]
# heading text (lower case, numbering and punctuation removed) -> section id; matched by "starts with"
ALIASES = [('quick', 'quick'), ('tl dr', 'quick'), ('origins', 'origins'), ('history', 'origins'), ('how it works', 'how'),
           ('how it makes money', 'money'), ('money', 'money'), ('key players', 'players'), ('players', 'players'), ('famous names', 'players'),
           ('customers', 'customers'), ('clients', 'customers'), ('rules', 'rules'), ('regulation', 'rules'),
           ('insider', 'terms'), ('glossary', 'terms'), ('language', 'terms'), ('stories', 'stories'), ('trends', 'trends'),
           ('the future', 'future'), ('future', 'future'), ('problems', 'problems'), ('pain points', 'problems'), ('sources', 'sources')]
# table columns whose header adds nothing to the first value ("Figure: £6bn" reads better as just "£6bn" after the row name)
BL.GENERIC.update({'figure', 'figures', 'latest figures', 'notes', 'note', 'what they do', 'how it works', 'job', 'evidence', 'what it covers',
                   'what you get', 'why it matters', 'what it means', 'who', 'owner / notes', 'what the lawyer does', 'who does it'})
# The shared sentence splitter (build-learning.py) breaks after initials like "Henry E. Huntington" and after "St.", "No.", "Mr." etc.
# Primers have far more of those, so use a splitter that does not.
ABBR = {'mr', 'mrs', 'ms', 'dr', 'st', 'no', 'nos', 'vs', 'v', 'c', 'ca', 'co', 'ltd', 'inc', 'plc', 'cf', 'approx', 'jr', 'sr', 'prof', 'rev', 'hon', 'mt', 'ft', 'fig', 'vol', 'pp', 'p', 'eg', 'ie', 'etc', 'est', 'sept', 'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'oct', 'nov', 'dec', 'bros', 'messrs', 'esq', 'lt', 'col', 'gen', 'sgt', 'capt', 'maj', 'cdr', 'adm'}
def sentences(p):
    out, start = [], 0
    for m in re.finditer(r'[.!?]+["\'’)\]*]*\s+(?=[A-Z0-9*(“"])', p):
        before = p[start:m.start() + 1]
        w = re.findall(r"[A-Za-z]+(?=\.$)", before.rstrip('*\'"’)]'))
        tok = w[-1] if w else ''
        if m.group(0).startswith('.') and (re.fullmatch(r'[A-Z]', tok) or tok.lower() in ABBR): continue
        out.append(p[start:m.end()].strip()); start = m.end()
    out.append(p[start:].strip())
    return [x for x in out if x]
BL.sentences = sentences
DEFAULT_AUDIO_BASE = 'https://wealth-trade-map-audio.pages.dev/'   # free Cloudflare Pages project that hosts the recorded primers (see README)

def norm_title(t):
    t = re.sub(r'^\s*(?:\d+[.)]?\s*|[ivx]+[.)]\s+)', '', t.lower()).replace('&', ' and ')
    return re.sub(r'\s+', ' ', re.sub(r'[^a-z0-9 ]+', ' ', t)).strip()

def section_of(title):
    n = norm_title(title)
    for key, sid in ALIASES:
        if n == key or n.startswith(key + ' '):
            return sid
    return None

def split_primer(text):
    """-> (preamble_lines, [(section_id, [lines])], [warnings]).
    Section headings are ## (or #) lines; if a file has fewer than 3 of those it may use ### instead."""
    lines = text.split('\n')
    def heads(maxlvl):
        return [i for i, ln in enumerate(lines) if (m := re.match(r'^(#{1,%d})\s+(.*?)\s*#*\s*$' % maxlvl, ln)) and section_of(m.group(2))]
    maxlvl = 2 if len(heads(2)) >= 3 else 3
    pre, secs, warns, cur = [], [], [], None
    for ln in lines:
        m = re.match(r'^(#{1,6})\s+(.*?)\s*#*\s*$', ln)
        if m and len(m.group(1)) <= maxlvl and section_of(m.group(2)):
            cur = (section_of(m.group(2)), []); secs.append(cur); continue
        if m:                                                      # any other heading: kept as a sub-heading
            if len(m.group(1)) == 1 and cur is None: continue      # the file's own title line
            if cur is None: warns.append(f'heading before the first section kept as text: {m.group(2)}')
            ln = '### ' + m.group(2)
        (cur[1] if cur else pre).append(ln)
    return pre, secs, warns

def parse_sources_any(body):
    out = BL.parse_sources(body)
    if out: return out
    for ln in body.split('\n'):                                    # fallback: a numbered or bulleted list, rating at the end
        m = re.match(r'^\s*(?:[-*]\s*)?\[?(\d+[a-z]?)[\].)]?\s+(.*\S)\s*$', ln)
        if not m: continue
        txt = m.group(2); rs = re.findall(r'\b(High|Medium|Low)\b', txt, flags=re.I)
        for pat in BL.DEAD_URL_PATTERNS: txt = re.sub(pat, '', txt)
        urls = re.findall(r'https?://[^\s)·]+', txt)
        out.append({'n': m.group(1), 'text': re.sub(r'\s+', ' ', txt).strip(' ·;'), 'url': urls[0].rstrip('.,;') if urls else '',
                    'rating': BL.rating_of(rs[-1]) if rs else 'med', 'ratingText': rs[-1].title() if rs else ''})
    return out

def weak_spots(body):
    """The closing italic note, e.g.  *Weak spots: charter commission % (broker guides only); ...*  (may wrap over lines)"""
    lines = body.split('\n')
    for i, ln in enumerate(lines):
        m = re.match(r'^\s*[*_]*\s*weak[- ](?:spots?|source areas?|areas?)\b[^:.]{0,30}[:.\-–—]?\s*(.*)$', ln, flags=re.I)
        if not m: continue
        parts = [m.group(1)]
        for nx in lines[i + 1:]:
            if not nx.strip() or nx.strip().startswith('|'): break
            parts.append(nx.strip())
        txt = re.sub(r'\s+', ' ', ' '.join(parts)).strip().strip('*_ ').strip()
        return txt
    return ''

def blocks_words(bl):
    return sum(BL.words(b if isinstance(b, str) else (b.get('p') or b.get('x') or b.get('h') or '')) for b in bl)

SOC = re.compile(r'^\*{0,2}On social(?:\s*\([^)]*\))?:?\*{0,2}:?\s*', re.I)
def tag_social(bl):
    """Bullets that start 'On social:' (and any indented children) are social-media chatter: strip the prefix and flag them
    (soc=1 first line, soc=2 continuation) so the app can label them clearly and rate them from their citations."""
    out = []; i = 0
    while i < len(bl):
        b = bl[i]; t = b if isinstance(b, str) else (b.get('x') if isinstance(b, dict) and 'x' in b and not b.get('d') else None)
        if isinstance(t, str) and SOC.match(t):
            rest = SOC.sub('', t).strip(); first = True
            if rest: out.append({'x': rest, 'soc': 1}); first = False
            i += 1
            while i < len(bl) and isinstance(bl[i], dict) and bl[i].get('d'):
                out.append({'x': bl[i]['x'], 'soc': 1 if first else 2}); first = False; i += 1
            continue
        if isinstance(b, dict) and isinstance(b.get('h'), str) and SOC.match(b['h'].strip()) and not SOC.sub('', b['h']).strip():
            i += 1; first = True
            while i < len(bl) and not (isinstance(bl[i], dict) and ('h' in bl[i] or 'p' in bl[i])):
                x = bl[i] if isinstance(bl[i], str) else bl[i]['x']
                out.append({'x': x, 'soc': 1 if first else 2}); first = False; i += 1
            continue
        out.append(b); i += 1
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('dir', nargs='?', default=os.path.join(ROOT, 'research', 'industries'))
    ap.add_argument('--check', action='store_true'); ap.add_argument('--min-sections', type=int, default=10)
    ap.add_argument('--audio-base', default=None)
    a = ap.parse_args()
    mp = json.load(open(os.path.join(a.dir if os.path.exists(os.path.join(a.dir, '_map.json')) else os.path.join(ROOT, 'research', 'industries'), '_map.json'), encoding='utf8'))
    base = a.audio_base or DEFAULT_AUDIO_BASE
    report, inds, ready_n = [], [], 0
    files = {}
    for f in glob.glob(os.path.join(a.dir, '*.md')):
        m = re.match(r'^(\d+)[-_ ]', os.path.basename(f))
        if m: files[int(m.group(1))] = f
    for e in mp['industries']:
        o = {'n': e['n'], 'id': e['id'], 'title': e['title'], 'scope': e.get('scope', ''), 'sector': e['sector'], 'ready': False}
        f = files.get(e['n'])
        if not f:
            inds.append(o); report.append(f"{e['n']:>2} {e['title']}: no file yet (researching)"); continue
        text = open(f, encoding='utf8').read()
        pre, secs, warns = split_primer(text)
        by = {}
        for sid, lines in secs:
            if sid in by: by[sid] += [''] + lines
            else: by[sid] = list(lines)
        pre_txt = ' '.join(l for l in pre if l.strip() and not re.match(r'^\s*(\*[^*].*\*|_.*_|---|<!--.*)\s*$', l))
        if BL.words(pre_txt) > 40:
            by['quick'] = pre + [''] + by.get('quick', []); warns.append('text before the first heading was added to Quick picture')
        slots, total = {}, 0
        for sid, title in SECTIONS:
            bl = tag_social(BL.body_blocks(by.get(sid, [])))
            if bl: slots[sid] = bl; total += blocks_words(bl)
        src_body = '\n'.join(by.get('sources', []))
        sources = parse_sources_any(src_body)
        weak = weak_spots(src_body)
        if not weak: warns.append('no "Weak spots" note')
        rs = re.search(r'Researched\s+(\d{1,2}\s+\w+\s+\d{4})', text[:600])
        o['researched'] = rs.group(1) if rs else ''
        xref = [x for x in sources if re.match(r'^\s*See file\b', x['text'], flags=re.I) and not re.search(r'\b(High|Medium|Low)\b', x['ratingText'], flags=re.I)]
        for x in xref:        # a pointer to another research file: keep the row (the text cites it), drop the file path, mark it unrated
            x['text'] = re.sub(r'\s*:?\s*/workspace/\S+', '', x['text']).strip(' ·;:'); x['rating'] = 'na'; x['ratingText'] = 'Cross-reference'
        if xref: warns.append('cross-reference source row(s) kept as unrated: ' + ', '.join('[' + x['n'] + ']' for x in xref))
        for s in sources:
            if not s['text']: warns.append(f"source {s['n']} has no text")
        mix = {'high': 0, 'med': 0, 'low': 0}
        for s in sources:
            if s['rating'] in mix: mix[s['rating']] += 1
        miss = [t for sid, t in SECTIONS if sid not in slots]
        o.update({'file': os.path.basename(f), 'slots': slots, 'sources': sources, 'weak': weak, 'mix': mix, 'readMin': max(1, round(total / 238)), 'words': total})
        o['ready'] = len(slots) >= a.min_sections
        if o['ready']: ready_n += 1
        used = {int(x) for b in slots.values() for blk in b for x in re.findall(r'\[(\d+)[a-z]?\]', blk if isinstance(blk, str) else json.dumps(blk))}
        bad = sorted(used - {int(re.sub(r'\D', '', s['n']) or 0) for s in sources})
        msg = f"{e['n']:>2} {e['title']}: {'READY' if o['ready'] else 'PARTIAL (still researching)'}, {len(slots)}/12 sections, {total} words, about {o['readMin']} min, {len(sources)} sources ({mix['high']}H {mix['med']}M {mix['low']}L)"
        if miss: msg += '; missing: ' + ', '.join(miss)
        if not sources: msg += '; NO SOURCES TABLE'
        if bad and sources: msg += f'; cites [{",".join(map(str, bad))}] have no source row'
        for w in warns: msg += '; ' + w
        report.append(msg); inds.append(o)
    unk = sorted(set(files) - {e['n'] for e in mp['industries']})
    if unk: report.append('files with numbers outside 1-37, ignored: ' + ', '.join(f'{n:02d}' for n in unk))
    doc = {'version': 1, 'built': datetime.date.today().isoformat(), 'placeholder': 'Researching…', 'audioBase': base,
           'note': 'Built by scripts/build-industries.py from research/industries/. Do not edit by hand.',
           'sections': [{'id': i, 'title': t} for i, t in SECTIONS], 'industries': inds, 'subs': mp['subs']}
    print('\n'.join(report)); print(f"{ready_n} of {len(inds)} industries ready")
    if not a.check:
        with open(os.path.join(ROOT, 'industries.json'), 'w', encoding='utf8') as fh: json.dump(doc, fh, ensure_ascii=False, indent=1)
        print('wrote industries.json', os.path.getsize(os.path.join(ROOT, 'industries.json')), 'bytes')

if __name__ == '__main__':
    main()
