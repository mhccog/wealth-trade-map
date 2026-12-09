# The Wealth Trade Map

Real UK businesses that sell what wealthy people buy — on a map and a globe, with town and category filters, everything editable, and a way to connect businesses.

**Live:** https://mhccog.github.io/wealth-trade-map/

- `data.json` — the shipped list (189 businesses, 98 towns, 10 categories, 0 connections). `data.original.json` is the untouched copy used by *Reset to original*.
- Edits save automatically (debounced) to a small Cloudflare Worker (`worker/`, KV storage) so they appear on every device. The Worker only accepts the `mhccog.github.io` origin and a passphrase entered once per device. No tokens live in this repo or the page.
- `localStorage` keeps an offline copy; anything edited offline syncs when the connection returns.
- Redeploy the Worker: `scripts/deploy-sync.sh` (passphrase stays on the box in `/home/box/.secrets/wealth_trade_map_key`).

Business details were checked against each business's own website (or a directory listing where the site blocks bots) on 5 Nov 2026. Ring ahead before visiting.

## Learning build (branch `learning-build`, not live yet)

- The Businesses list is grouped by business type (the 10 categories). Each type has a collapsed **Learn about this type** card with 9 short sections: Quick overview, How it works, Clients, How it makes money, Problems, Insider terms, Trends, What to say, Problems → who could solve them.
- Learning text lives in `learning.json`, separate from the synced data, so the sync Worker / KV is never written by it. Empty sections show "Research coming from Friday". A section can be a string or a list of bullet strings.
- **Listen:** `listen.js` reads the text on the page aloud with the browser's speechSynthesis. Small listen buttons sit on each learning section, business card and About section; each type has **Play all**. The mini-player (play/pause, previous/next section, speed 0.8×/1×/1.25×/1.5×, close) only appears while listening.
- **Offline:** `sw.js` caches the app files (network first) and OpenFreeMap tiles (cache first). It never caches the sync Worker. Bump `VERSION` in `sw.js` when app files change.
