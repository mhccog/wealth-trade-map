#!/usr/bin/env python3
"""Merge a verified batch of businesses into data.json and data.original.json (the SHIPPED copies only).
It never touches the saved (KV) copy. People who already have saved edits are offered the batch by the app
(see checkAdditions in app.js): the batch id in meta.batches is what the app compares with the saved copy's
meta.appliedBatches.

    python3 scripts/merge-batch.py batches/2026-12-more.source.json 2026-12-more "60 more verified businesses (9 Dec 2026)"

Safe to run twice: businesses already present (same id, or same name and town) are skipped.
"""
import json, re, sys, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src, bid, label = sys.argv[1], sys.argv[2], sys.argv[3]
batch = json.load(open(src, encoding='utf8'))['businesses']

def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower().replace('&', ' ').replace("'", '').replace('’', '')).strip('-')

for fn in ('data.json', 'data.original.json'):
    path = os.path.join(ROOT, fn)
    d = json.load(open(path, encoding='utf8'))
    have_ids = {b['id'] for b in d['businesses']}
    have_nt = {(b['name'].lower(), b['town']) for b in d['businesses']}
    cats = {c['id'] for c in d['categories']}
    added = 0
    for n in batch:
        if (n['name'].lower(), n['town']) in have_nt: continue
        assert n['category'] in cats, n
        i = slug(n['name']); 
        if i in have_ids: i = i + '-' + slug(n['town'])
        assert i not in have_ids, i
        d['businesses'].append({'id': i, 'name': n['name'], 'cat': n['category'], 'sub': n['subtype'], 'town': n['town'],
                                'address': n['address'], 'phone': '', 'url': n['website'], 'note': n['note'],
                                'lat': n['lat'], 'lng': n['lng'], 'batch': bid})
        have_ids.add(i); have_nt.add((n['name'].lower(), n['town'])); added += 1
        if not any(t['name'] == n['town'] for t in d['towns']):
            d['towns'].append({'name': n['town'], 'lat': n['lat'], 'lng': n['lng']})
    m = d.setdefault('meta', {})
    bl = m.setdefault('batches', [])
    if not any(b['id'] == bid for b in bl): bl.append({'id': bid, 'label': label, 'count': len(batch)})
    ap = m.setdefault('appliedBatches', [])
    if bid not in ap: ap.append(bid)
    json.dump(d, open(path, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    print(fn, 'added', added, 'total', len(d['businesses']), 'towns', len(d['towns']))
