# The Wealth Trade Map

Real UK businesses that sell what wealthy people buy — on a map and a globe, with town and category filters, everything editable, and a way to connect businesses.

**Live:** https://mhccog.github.io/wealth-trade-map/

- `data.json` — the shipped list (249 businesses, 112 towns, 10 categories, 0 connections). `data.original.json` is the untouched copy used by *Reset to original*.
- Edits save automatically (debounced) to a small Cloudflare Worker (`worker/`, KV storage) so they appear on every device. The Worker only accepts the `mhccog.github.io` origin and a passphrase entered once per device. No tokens live in this repo or the page.
- `localStorage` keeps an offline copy; anything edited offline syncs when the connection returns.
- Redeploy the Worker: `scripts/deploy-sync.sh` (passphrase stays on the box in `/home/box/.secrets/wealth_trade_map_key`).

Business details were checked against each business's own website (or a directory listing where the site blocks bots) on 5 Nov 2026. Ring ahead before visiting.

## Learning build (branch `learning-build`, not live yet)

- The Businesses list is grouped by business type (the 10 categories). Each type has a collapsed **Learn about this type** card with 9 short sections: Quick overview, How it works, Clients, How it makes money, Problems, Insider terms, Trends, What to say, Problems → who could solve them.
- Learning text lives in `learning.json`, separate from the synced data, so the sync Worker / KV is never written by it. Empty sections show "Research coming from Friday". A section can be a string or a list of bullet strings.
- **Listen:** `listen.js` reads the text on the page aloud with the browser's speechSynthesis. Small listen buttons sit on each learning section, business card and About section; each type has **Play all**. The mini-player (play/pause, previous/next section, speed 0.8×/1×/1.25×/1.5×, close) only appears while listening.
- **Offline:** `sw.js` caches the app files (network first) and OpenFreeMap tiles (cache first). It never caches the sync Worker. Bump `VERSION` in `sw.js` when app files change.
- **Learn tab:** a calm hub. The ten types with progress ticks, a short learning path (from file 11), **Who needs whom** (from file 00: pick a type, see its best partners and the problem each solves, tap through to the type), the ten best introductions, and a "what to say" playbook. Each type's **What to say** section has a small link to the Who I'm Becoming Notion page. Done ticks are stored on the device only (`localStorage` key `wtm:learn`), never in the synced data.
- **Sources:** each type card ends with a small Sources fold (High / Medium / Low ratings from the research). Superscript numbers in the text point at it. Figures resting on weak sources carry an "estimate" tag; money sections of weakly-sourced types say so at the top.
- **Re-importing the research:** Friday's files live in `research/`. After any of them change, copy the new `.md` files over and run `python3 scripts/build-learning.py` (add `--check` to preview without writing). It rebuilds `learning.json` from the files only: nothing is typed by hand. Then bump `VERSION` in `sw.js` and commit. The weak-source list comes from the "Still weak" bullets in `research/README.md`; dead links are listed in `DEAD_URL_PATTERNS` in the script.
- **New businesses without touching saved edits:** once the Worker has a saved copy, `data.json` is ignored, so new shipped businesses would never appear. Each batch therefore has an id in `data.json` `meta.batches`; a saved copy records the batches it has dealt with in `meta.appliedBatches`. If a batch is missing, the app shows a banner ("60 new verified businesses are ready to add") and only adds them when asked, through the normal save path, skipping anything already there and never undoing deletes. Merge a batch with `python3 scripts/merge-batch.py batches/<file>.json <id> "<label>"` (it only edits `data.json` and `data.original.json`).
- **Preview copies** (`*.pages.dev`, or any URL with `?preview=1`) never read or write the Worker: they show the shipped data, and changes stay on that device.
