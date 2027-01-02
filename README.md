# The Curiosity Atlas

Formerly **The Wealth Trade Map**. Renamed and restyled on 29 Dec 2026 for discovery-led connecting: finding and visiting makers, hidden rooms, workshops, places on screen and antique markets. The URL is unchanged.

**Live:** https://mhccog.github.io/wealth-trade-map/

## Makeover, 29 Dec 2026

- New look: warm paper (`#f3ecdd`), deep bottle-green header with a brass double rule, Fraunces for headings and Karla for text (self-hosted in `fonts/`). Custom chips, underline tabs, switches, dialogs and a sepia-tinted map.
- 284 places: the original 249 plus 35 new discovery places (batch `2026-12-discovery`), including places in Scotland, Ireland, France, Italy, Switzerland, Czechia, Portugal and Japan. Each new place has a visiting note, a source link and the date checked (29 Dec 2026). Saved copies are offered the batch through the usual banner; nothing is added silently.
- New categories in the group Discoveries: Last makers & rare crafts, Hidden rooms & rare places, Hands-on workshops, Places on screen, Antique markets & dealers.
- **Field notes** tab (hidden since 2 Jan 2027; set `SHOW_FIELD_NOTES = true` in `app.js` to restore; data kept; `discover.js`): private log of discoveries (noted, want to visit, visited, led to an introduction), stored in the new private Worker key `cabinet`, shared with The Seekers' Cabinet. "Log a find here" on each place card.
- **Playbook** tab (hidden since 2 Jan 2027; set `SHOW_PLAYBOOK = true` in `app.js` to restore; data and picture puzzles kept): 19 lines of discovery-led work (13 mainly here, 6 mainly in The Seekers' Cabinet), from `playbook.json`. Each has a day in the life, how you get paid, how to start this week, what to say and rules to check. Listen buttons read the text with the device voice and voice choice. "I have tried this" is kept on the device (`ca:tried`).
- Returning devices: a saved copy on the Worker overrides `data.json`. `refreshWording()` in `app.js` shows the new title, subtitle, footer and labels only where the saved value is still exactly the old default, and adds any missing shipped categories. Hand edits are kept. The 35 new places arrive via the batch banner.
- Learning guides and industry primers, and their recordings, are unchanged.
- Connections tab stays hidden (`SHOW_CONNECTIONS = false`).
- The old Buyers tab is gone from view; `buyers.js` was replaced by `discover.js`. The `buyers` Worker document is untouched.
- Sibling site: The Seekers' Cabinet, https://mhccog.github.io/seekers-cabinet/ (quests, people, gatherings, pairings, commissions, enquiries).
- Backups of the previous version: git tag and branch `backup-before-makeover-20261229` (commit 9acbae9).

## Worker: cabinet and enquiries

- `GET /cabinet` and `PUT /cabinet { baseRev, data, device }`: passphrase only, stale writes get `409`. Holds `discoveries`, `quests`, `seekers`, `gatherings` (with `guests`), `pairings`, `commissions`, `questStages`, `commissionStages`, `enquiryKinds`. Occasional snapshots under `cabinetbak:`.
- `POST /intake` accepts an optional `kind` (`quest`, `maker`, `host`, `patron`, `gathering`, `other`). Approving a submission that has a `kind` creates a quest in `cabinet`. Older submissions without a `kind` still become buyers in `buyers`.

---

# Earlier notes (The Wealth Trade Map)

# The Wealth Trade Map

Real UK businesses that sell what wealthy people buy — on a map and a globe, with town and category filters, everything editable, and a way to connect businesses.

**Live:** https://mhccog.github.io/wealth-trade-map/

- `data.json` — the shipped list (249 businesses, 112 towns, 10 categories, 0 connections). `data.original.json` is the untouched copy used by *Reset to original*.
- Edits save automatically (debounced) to a small Cloudflare Worker (`worker/`, KV storage) so they appear on every device. The Worker only accepts the `mhccog.github.io` origin and a passphrase entered once per device. No tokens live in this repo or the page.
- `localStorage` keeps an offline copy; anything edited offline syncs when the connection returns.
- Redeploy the Worker: `scripts/deploy-sync.sh` (passphrase stays on the box in `/home/box/.secrets/wealth_trade_map_key`).

Business details were checked against each business's own website (or a directory listing where the site blocks bots) on 5 Nov 2026. Ring ahead before visiting.

## Learning build (live on main since 777619a)

- The Businesses list is grouped by business type (the 10 categories). Each type has a collapsed **Learn about this type** card with 9 short sections: Quick overview, How it works, Clients, How it makes money, Problems, Insider terms, Trends, What to say, Problems → who could solve them.
- Learning text lives in `learning.json`, separate from the synced data, so the sync Worker / KV is never written by it. Empty sections show "Research coming from Friday". A section can be a string or a list of bullet strings.
- **Listen:** `listen.js` reads the text on the page aloud. Small listen buttons sit on each learning section, business card and About section; each type has **Play all**. The mini-player (play/pause, previous/next section, speed 0.8×/1×/1.25×/1.5×, "1 of 9", close) only appears while listening.
- **Voices (recorded + device):** two recorded voices, **Emma** (British, female) and **George** (British, male), made with Kokoro-82M (open source) on the box and stored as 40 kbps mono MP3 in `audio/<voice>/<hash>.mp3`, one file per section. They play through an `<audio>` element, so they keep going with the iPhone screen locked, and the lock screen shows the title with play/pause/next/previous. Tap the voice name in the player to pick: recorded voices first, then the device's own English voices (Enhanced/Premium marked) as the fallback. The choice is remembered on the device (`localStorage` key `wtm:voice`). Anything with no recording (for example a business you edited) is read by the device voice instead, automatically.
- **How a recording is found:** the player hashes the exact text it is about to read (`h53`, in `listen.js` and `scripts/build-audio.py`, kept identical) and looks the hash up in `audio/manifest.json`. Change the text and the recording simply stops matching until the audio is rebuilt.
- **Rebuilding the audio:** `scripts/dump-listen-text.mjs` opens the real app in headless Chrome and writes `audio/texts.json` (what the player reads); `scripts/build-audio.py` turns new/changed text into MP3 for each voice (unchanged text is skipped by hash; `--prune` deletes orphans, `--check` lists what is out of date, `--voice bf_emma` limits to one voice). One-time setup on the box (not committed, ~350 MB): a Python venv with `kokoro-onnx`, plus `kokoro-v1.0.onnx` and `voices-v1.0.bin` from the kokoro-onnx releases, with `KOKORO_DIR` pointing at them; ffmpeg is needed for MP3. See the top of `scripts/build-audio.py`. A full rebuild of both voices takes about an hour. After new audio, just commit `audio/`. The recordings are named by a hash of their text, so the cache never serves a stale one; only bump `VERSION` in `sw.js` when the app files themselves change.
- **Audio and offline:** audio is *not* precached. The service worker caches a recording the first time it is played (and quietly fetches the next section), in its own `wtm-audio-v1` cache that survives app updates, and answers Safari's range requests from the cached file. So anything you have listened to works offline.
- **Offline:** `sw.js` caches the app files (network first) and OpenFreeMap tiles (cache first). It never caches the sync Worker. Bump `VERSION` in `sw.js` when app files change.
- **Learn tab:** a calm hub. The ten types with progress ticks, a short learning path (from file 11), **Who needs whom** (from file 00: pick a type, see its best partners and the problem each solves, tap through to the type), the ten best introductions, and a "what to say" playbook. Each type's **What to say** section has a small link to the Who I'm Becoming Notion page. Done ticks are stored on the device only (`localStorage` key `wtm:learn`), never in the synced data.
- **Sources:** each type card ends with a small Sources fold (High / Medium / Low ratings from the research). Superscript numbers in the text point at it. Figures resting on weak sources carry an "estimate" tag; money sections of weakly-sourced types say so at the top.
- **Re-importing the research:** Friday's files live in `research/`. After any of them change, copy the new `.md` files over and run `python3 scripts/build-learning.py` (add `--check` to preview without writing). It rebuilds `learning.json` from the files only: nothing is typed by hand. Then bump `VERSION` in `sw.js` and commit. The weak-source list comes from the "Still weak" bullets in `research/README.md`; dead links are listed in `DEAD_URL_PATTERNS` in the script.
- **New businesses without touching saved edits:** once the Worker has a saved copy, `data.json` is ignored, so new shipped businesses would never appear. Each batch therefore has an id in `data.json` `meta.batches`; a saved copy records the batches it has dealt with in `meta.appliedBatches`. If a batch is missing, the app shows a banner ("60 new verified businesses are ready to add") and only adds them when asked, through the normal save path, skipping anything already there and never undoing deletes. Merge a batch with `python3 scripts/merge-batch.py batches/<file>.json <id> "<label>"` (it only edits `data.json` and `data.original.json`).
- **Preview copies** (`*.pages.dev`, or any URL with `?preview=1`) never read or write the Worker: they show the shipped data, and changes stay on that device.

## Industries (the main learning section, on the Learn tab)

The Learn tab now opens with **Industries**: 37 industries, grouped under the 10 sectors, each with its own primer: Quick picture, Origins & history, How it works, How it makes money, Key players & famous names, Customers, Rules regulation & bodies, Insider language, Stories worth knowing, Trends now, The future, Problems & pain points, then Sources. The earlier types / who-needs-whom / what-to-say content sits below it, under "Sales & introductions".

- **List:** each row shows reading time, a done tick (device only, `localStorage` `wtm:learn` → `ind`) and the number of businesses on the map; a primer that is not in yet shows "Researching…" and still opens to a holding page with its businesses.
- **Primer:** collapsible sections with a contents list (Expand all / Collapse all), a Sources fold with High/Medium/Low, a listen button per section and **Listen to whole primer**, which feed the same player and voice picker as everything else. Previous/next industry at the foot. The browser back button works (`#industry=<id>` is also a shareable link).
- **On the map:** every business card has a quiet "About this industry ›" link to its primer (not read aloud with the card).
- **Which industry a business belongs to:** `research/industries/_map.json` maps every distinct `sub` in `data.json` to one industry (judgement calls are in its `notes`). A business whose `sub` is not in the map simply has no link.
- **Weak spots:** each primer ends with a *Weak spots* note. The importer keeps it and the Sources fold shows it first, ahead of the rated source list. A source row that only points to another research file is kept as "Not rated" with the file path removed. Citations like [24b] light up row 24.
- **Social chatter:** Friday's "On social:" notes are tagged by the importer (`soc`) and shown in a grey call-out labelled "Social chatter (low/medium reliability)", rated by the weakest source they cite. They are colour, not evidence. The unverified £218m Scottish knitwear export figure carries a red "unverified" chip wherever it appears.
- **Importing primers:** Friday writes `research/industries/NN-slug.md` (NN = the industry number). `python3 scripts/build-industries.py [folder]` rebuilds `industries.json` (add `--check` to preview). Missing files are fine; a file with fewer than 10 of the 12 sections stays "Researching…" and the report says what is missing. Nothing is typed by hand. Then bump `VERSION` in `sw.js` and commit.
- **Audio for primers:** 37 primers x 2 voices is too much for the git repo, so they are recorded at 32 kbps mono (about 3.6 MB per 15-minute primer per voice; all 37 primers total 83,289 words, about 351 minutes of reading, which comes to roughly 133 MB per voice at 32 kbps, so about 266 MB for both voices) and hosted on a free Cloudflare Pages project, https://wealth-trade-map-audio.pages.dev, not in git. Steps: `python3 scripts/build-audio.py --primers` (only primers that exist **and** are listed in `research/industries/_final.json`, so nothing is recorded while Friday is still deepening it; `--include-provisional` overrides; skips unchanged text by hash; output in git-ignored `audio-primers/`), then `scripts/deploy-primer-audio.sh`. `industries.json` carries the address (`audioBase`). The player and service worker treat it exactly like the local recordings (cache on play only, 206 ranges built by the service worker, device voice if a recording is missing). Cloudflare Pages does not answer Range requests itself, so the very first play on a brand new device, before the service worker has taken control, may fall back to the device voice on Safari; every later visit is fine.
- **Testing the UI before real primers exist:** `tools/make-ind-fixture.py` writes obviously-fake placeholder primers (never shipped) for `build-industries.py ../work/ind-fixture`, then `tools/p4-test.mjs` (set `FIXTURE=1`) exercises the list, primers, listening, picker, card links and back button. Run `build-industries.py` with no arguments afterwards to restore the real file.

## Buyers tab (private)

The **Buyers** tab is for brokering sales of legacy businesses. The businesses on the map are possible sellers. The tab keeps buyer profiles, matches, introductions and anonymous summaries.

- **Locked without the passphrase.** The tab shows a locked card and the public list **Where to find buyers** (`buyer-sources.json`: 25 real organisations, UK first, links checked 29 Dec 2026). No buyer is seeded.
- **Buyer profiles:** name, contact, trades wanted (the map's 10 types and 37 industries), budget range in £, locations, whether they would run it day to day, plans to keep the name, craft and staff, funds checked, source and notes. Edit with **Edit**. **Delete buyer** asks for confirmation first.
- **Matches, both ways:** a buyer lists its best-fitting businesses, and each business card has a quiet **Buyers** fold (only when unlocked) listing its best-fitting buyers. Each match gives a short reason. Matching uses only trade (same industry, same type, or a related trade in the same type) and location (same town, same area, or "anywhere in the UK"). The map has no sale status or valuations, so a match never means a business is for sale. In **Sale notes** you can privately mark a business as open to selling, with an asking price and a note.
- **Introductions:** shortlist a match, then move it through the stages Shortlisted, Fee agreed, Confidentiality agreement, Introduced, Closed. Stages can be renamed, reordered, added or removed (**Edit stages**). The Overview opens with one next step and a calm count per stage.
- **Anonymous summary:** a one-page summary of a business with the name, address, phone and website left out. Location starts as "United Kingdom". Every field can be edited. **Copy text** or **Print / save as PDF**. A reminder asks you to get the owner's permission, and there is a permission tick.
- **Listen:** buyer profiles, introductions, summaries, the overview and the sources list have the small listen button. They use the existing player. Private text is never recorded, so it is read by the device voice (or the chosen device voice).
- **Connections tab hidden:** `SHOW_CONNECTIONS` at the top of `app.js` is `false`. The Connections tab, the Connect buttons and the connection lists on cards are hidden. The connection data and code are untouched. Set it to `true` to bring them back.

### Buyer storage API (shared with a future standalone buyers site)

Base URL: `https://wealth-trade-map-sync.carplay.workers.dev`. Any page on `https://mhccog.github.io` (the allowed origin) can use it, including a future buyers site at `mhccog.github.io/<name>/`.

- **Auth:** send the passphrase in the `X-App-Key` header on **every** request, reads included. Missing or wrong passphrase: `401 {"error":"bad_passphrase"}`. A browser origin other than the allowed one: `403`.
- **Storage:** Cloudflare KV key `buyers`, separate from the map document (`doc`). Buyer data is never written to `data.json`, the map document, git or recorded audio.
- `GET /buyers` returns `{ "schema": 1, "data": BuyersDoc, "rev": n, "savedAt": iso|null }`. Before anything is saved, `rev` is 0 and `data` is empty.
- `PUT /buyers` with body `{ "baseRev": n, "data": BuyersDoc, "device": "optional" }` returns `{ "ok": true, "rev": n+1, "savedAt": iso }`.
  - `baseRev` must equal the current `rev`, otherwise the server answers `409 { "error": "stale", "rev", "data", "savedAt" }` with the newer copy, so an old copy never overwrites a newer one. The app then asks whether to use the newer version or keep this device's version.
  - Missing `baseRev`: `400 need_baseRev`. Bad shape: `400 bad_shape`. Over 1.5 MB: `413`.
  - The server keeps only known fields and trims lengths. Every 10th save, or a save after 6 hours, snapshots the previous version as `buyersbak:<savedAt>` for 90 days.
  - KV is eventually consistent, so two writes within about a minute could still race. The rev check covers normal use across devices.
- **BuyersDoc:**
  ```
  {
    "buyers": [ { "id", "name", "contact", "trades": [ { "kind": "cat"|"ind", "id" } ],
                 "budgetMin": number|null, "budgetMax": number|null, "locations": [string],
                 "runsDayToDay": ""|"yes"|"no"|"maybe", "keepName": ..., "keepCraft": ..., "keepStaff": ...,
                 "fundsChecked": boolean, "source", "notes", "createdAt", "updatedAt" } ],
    "deals":  [ { "id", "buyerId", "businessId", "stage": stageId, "note",
                 "history": [ { "stage", "at" } ], "createdAt", "updatedAt" } ],
    "stages": [ { "id", "name" } ],            // default: shortlisted, fee, nda, introduced, closed
    "sale":   { businessId: { "open": boolean, "askingPrice": number|null, "note", "updatedAt" } },
    "summaries": { businessId: { "fields": { "headline", "trade", "location", "about", "known", "asking", "looking" },
                                "permission": boolean, "updatedAt" } }
  }
  ```
  `trades[].id` is a category id from `data.json` (`cat`) or an industry id from `industries.json` (`ind`). `businessId` is a business id from the map. Ids are short strings of letters, digits, `-` or `_`.
- **Legacy Buyers extras (29 Dec 2026):** the standalone [Legacy Buyers](https://mhccog.github.io/seekers-cabinet/) workspace uses this same `/buyers` document. A buyer may also carry optional fields: `status` (prospect, contacted, talking, qualified, active), `followUp` (YYYY-MM-DD), `followNote`, `email`, `phone`, `background`, `role` (operator, investor, both), `funding` (self, investors, loan, mixed), `tradesText`, `budgetText`, `plans`, `prospectId`, `website`, `intakeId`, `log` ([{at, text}]). The Worker keeps each of these only when the saved buyer has it, and still drops unknown fields. The Buyers tab here keeps them because it edits a buyer in place (`Object.assign`). The Overview links to Legacy Buyers.
- **Buyer sign-up inbox (Legacy Buyers sign-up page):** each submission is stored separately under `intake:<id>`.
  - `POST /intake` is public and write-only. Body: `name`, `email`, `consent: true` (required), optional `phone`, `background`, `trades`, `budget`, `locations`, `funding`, `role`, `plans`, and the honeypot `website_confirm` (if filled, the server answers ok and stores nothing). Limits: 20 KB body, field length caps, 3 accepted per visitor per day (`intakeip:<day>:<hash>`, the IP is only stored as a daily salted hash), 40 accepted per day in total (`intakecount:<day>`), 60 waiting in the inbox. Errors: `400 invalid`, `413 too_big`, `429 too_many`/`daily_limit`, `503 inbox_full`.
  - `GET /intake` (passphrase) lists waiting submissions, newest first.
  - `POST /intake/approve {id}` (passphrase) adds the submission to `buyers` as a prospect (rev + 1) and deletes it from the inbox.
  - `POST /intake/decline {id}` (passphrase) deletes it.
- Offline copy on the device: `localStorage` key `wtm:buyers`, deleted when the passphrase is forgotten on that device.
