# 11 · Learning page design: learn the 10 sectors in 5–6 hours, not 12

*Reading time: about 8 minutes · Researched 9 Dec 2026 · Written for the Wealth Trade Map learning page*

> **TL;DR**
> 1. **Layer every sector the same way:** a 5-line TL;DR, then 6–8 cards, then a deep dive. Most visits stop at the cards (progressive disclosure) [5].
> 2. **Test instead of rereading:** flashcards and 5-question self-quizzes at the end of each sector. Practice testing and spaced practice are the two techniques rated "high utility" in the main review [1][2][3].
> 3. **Space the reviews** (day 1, 3, 7, 14, 30). The best gap grows with how long you need to remember [4].
> 4. **Make the intro matrix (file 00) the home screen.** Every cell opens the pair's problem-to-solution card, and the glossary terms show on hover or tap.
> 5. **Build it as a static page** that stores progress in `localStorage` and works offline on a phone (a PWA) [8][9]. Follow the **six-session, about 5.5-hour learning path** in §7.

---

## 1. Why this design (the evidence, kept concrete)

**The point:** This design is built on evidence about how people actually learn.

| Finding | What it means for the page | Source |
|---|---|---|
| **Practice testing** and **distributed practice** are rated **high utility**. Rereading and highlighting are rated **low utility** | Every sector ends with retrieval, not a summary to reread | Dunlosky et al. 2013 [1] |
| Testing beats restudying for retention **after days**, even though restudying looks better after 5 minutes | Expect quizzes to *feel* harder. That is the point | Roediger & Karpicke 2006 [2] |
| The testing effect holds across a **meta-analysis** of many studies | Use short, frequent quizzes, including free recall | Rowland 2014 [3] |
| Spaced study beats massed study. The **best gap grows** with the retention interval | Schedule reviews days to weeks apart, not in one sitting | Cepeda et al. 2006 [4a]; 2008 [4b] |
| **Progressive disclosure** cuts overload: show the essentials first, details on request | TL;DR, then cards, then a deep dive | Nielsen Norman Group [5] |
| **Segmenting** (learner-paced chunks) and **signalling** (cues to key points) improve learning | Short cards with bold key figures and consistent headings | Mayer, *Multimedia Learning* [6] |
| Adults read non-fiction silently at **about 238 words a minute** | Reading-time labels = words ÷ 238, plus extra time for tables | Brysbaert 2019 [7] |

## 2. The information architecture

**The point:** The structure keeps each sector in the same order, so it's easy to find things.

```
Home = Intro matrix (10×10)  ← the navigation hub
 ├─ Sector pages (01–10), same template
 │    ├─ Layer 1: TL;DR (5 lines) + reading time
 │    ├─ Layer 2: cards (How it works · Clients · Money · Pain points · Terms · Trends · Intros)
 │    ├─ Layer 3: deep dive (the full markdown file) + sources
 │    └─ Retrieval: 8 flashcards + 5-question quiz + "conversation starter" cards
 ├─ Glossary (all terms, searchable; also shown as hovers)
 ├─ Review queue (today's due flashcards)
 └─ Progress (sectors done, quiz scores, streak)
```

**Per-sector template (keep it identical across all 10):**

| Block | Content | Limit |
|---|---|---|
| Header | Name, icon, reading time, source-quality badge (H/M/L mix) | 1 line |
| TL;DR | 5 bullets | 5 lines |
| "Money" card | 3–5 key numbers (fees, margins) with labels | 1 small table |
| "Pain points" card | Top 5 problems | 5 bullets |
| "Who they need" card | The top 3 partners from file 00 | 3 rows |
| "Conversation starters" | 3 questions to open a conversation | 3 cards |
| "A question to ask before any intro" | 1 compliance or etiquette check | 1 card |
| Deep dive | The full file and its sources | Collapsed by default |

## 3. Retrieval practice and spaced repetition

**The point:** Testing yourself beats rereading, so short flashcards do the heavy lifting.

**Flashcards (about 8 per sector, 80 in total).** Mix three types:
1. **Number cards:** "Average ongoing adviser fee?" → "0.85% (clusters at 1% and 0.75%)" [07].
2. **Term cards:** "What is a debenture (golf)?" → the definition [06].
3. **Match cards:** "A buyer just bought a £10m country house. Which 3 sectors do you introduce?" → 02, 05, 09 (plus 07) [00].

**Self-quiz (5 questions at the end of each sector):** 3 multiple choice, 1 free recall ("Name 3 pain points"), and 1 scenario ("Who would you introduce, and why?"). Show the answer with the source link.

**The spacing scheduler (simple Leitner boxes):**

| Box | Review after | Move rule |
|---|---|---|
| 1 | 1 day | Correct → box 2. Wrong → stays in box 1 |
| 2 | 3 days | Correct → box 3. Wrong → box 1 |
| 3 | 7 days | Correct → box 4. Wrong → box 1 |
| 4 | 14 days | Correct → box 5. Wrong → box 2 |
| 5 | 30 days | Correct → retired. Wrong → box 3 |

*The intervals are a design choice consistent with [4b]: for retention over weeks to months, gaps of days to weeks beat same-day review. They are not a prescription from the paper.*

## 4. Interface details that save time

**The point:** Small interface details save real time over weeks.

- **Glossary hovers (desktop) and taps (mobile):** underline each term on first use. Show a 1–2 line definition. Follow tooltip guidelines: brief, no essential info hidden, keyboard-accessible [10].
- **The matrix as navigation:** colour the cells H, M or L. Tapping a cell opens the **pair card** (trigger, problem, solution, evidence). Rows answer "who does this sector need?" and columns answer "who needs this sector?".
- **Reading-time labels** on every card and file (words ÷ 238, rounded up; add 1–2 minutes for dense tables) [7].
- **Source-quality badges:** show the H/M/L mix per sector, so weak areas (e.g. concierge pricing) are visible.
- **"Mark as known" and "Show me again"** buttons on cards feed the scheduler.
- **A sticky mini-TOC** on long pages (signalling) [6].
- **Print / PDF** export of TL;DRs for one-page revision.

## 5. Progress tracking and offline use (technical outline)

**The point:** Progress saves on the phone and works offline.

- **Static site** (the existing GitHub Pages site can host it). There is **no account or server**, so it costs nothing and keeps data private.
- **`localStorage`** stores the following under one key [8]:
  - `{sectorId: {read:true, quizBest:4, lastVisit:"2026-12-09"}}`
  - `{cardId: {box:3, due:"2026-12-16"}}`
- Provide **Export / Import progress (JSON)** buttons, because localStorage is per-browser and can be cleared [8].
- **PWA:** a web app manifest plus a **service worker** that caches HTML, CSS, JS and the markdown, so it works offline on a phone and can be added to the home screen [9].
- **Accessibility:** semantic headings, focusable tooltips and reduced-motion support.
- *This is only an outline. The research folder does not touch the site. Hierloom owns the build.*

## 6. Content production: how not to spend 12 hours

**The point:** Content is built from the research, not rewritten from scratch.

| Step | Time | Shortcut |
|---|---|---|
| Convert files 01–10 to cards | About 60 min | The headings already match the card template. Split on `##` |
| Write 80 flashcards | About 60 min | Take them from each TL;DR, "Money" table and glossary (bold items) |
| Write 50 quiz questions | About 45 min | 5 per sector, using the pain points and the intro tables |
| Build the matrix page | About 30 min | The table in file 00 is ready to paste |
| Glossary JSON | About 30 min | Combine the section 5 tables from each file |

*Time estimates are ours.*

## 7. Suggested learning path (about 5.5 hours over about 3 weeks)

**The point:** Short sessions spread over a few weeks cover everything.

| Session | When | What | Time |
|---|---|---|---|
| 1 | Day 1 | **The map first:** read 00 (8 min). Skim all 10 TL;DRs (10 min). Self-quiz: "Which sector is the hub? Name 3 triggers" | **45 min** |
| 2 | Day 2 | **The gatekeepers:** 07 Wealth, 03 Property, 05 Time back (cards, then deep dive, then quizzes) | **60 min** |
| 3 | Day 4 | **The assets:** 01 Rare, 02 Bespoke, 04 Big toys, plus the flashcard review queue | **60 min** |
| 4 | Day 7 | **The stages and services:** 06 Clubs, 10 Travel, 08 Health, 09 Kids, plus the review queue | **70 min** |
| 5 | Day 10 | **Mixed practice:** 10 scenario questions from the matrix ("A client just sold a company: who do you call?"), plus the review queue | **40 min** |
| 6 | Day 21 | **Consolidation:** full 50-question quiz, then reread only the cards you missed. Practise 5 intro emails using the template in 00 §7 | **45 min** |
| Daily | Days 2–30 | 5-minute flashcard review (about 10 cards) | **Included above for days 2–21; optional after** |

**Total:** about 5 h 20 min of sessions, plus short daily reviews. Pure reading time is about 1 h 25 min (about 20,400 words ÷ 238 wpm, our calculation [7]). The rest is retrieval and practice, which is where the learning comes from [1][2].

## 8. What *not* to do

**The point:** Avoid long pages you just reread; they don't stick.

- Don't build long scroll pages of text with no retrieval. Rereading is low utility [1].
- Don't cram all 10 sectors in one day. Spacing beats massing [4a].
- Don't hide key numbers behind hovers. Hovers are for definitions only [10].
- Don't mix templates. Consistency lets you skim and compare [6].

### Say it better

- **Quick version:** make it easier to learn
- **Clearer version:** Please turn each sector into short sessions with a quick quiz at the end, so I remember it, not just read it.
- **Why:** Finish the 'so'. The reason tells the builder what good looks like.

---

## Sources

| # | Source | Reliability |
|---|---|---|
| 1 | Dunlosky, J. et al. (2013). "Improving students' learning with effective learning techniques." *Psychological Science in the Public Interest* 14(1). https://doi.org/10.1177/1529100612453266 · PubMed: https://pubmed.ncbi.nlm.nih.gov/26173288/ | **High** |
| 2 | Roediger, H. L. & Karpicke, J. D. (2006). "Test-enhanced learning." *Psychological Science* 17(3). https://doi.org/10.1111/j.1467-9280.2006.01693.x | **High** |
| 3 | Rowland, C. A. (2014). "The effect of testing versus restudy on retention: a meta-analytic review of the testing effect." *Psychological Bulletin* 140(6), 1432–1463. https://doi.org/10.1037/a0037559 | **High** |
| 4a | Cepeda, N. J. et al. (2006). "Distributed practice in verbal recall tasks: a review and quantitative synthesis." *Psychological Bulletin* 132(3). https://pubmed.ncbi.nlm.nih.gov/16719566/ | **High** |
| 4b | Cepeda, N. J. et al. (2008). "Spacing effects in learning: a temporal ridgeline of optimal retention." *Psychological Science* 19(11). https://doi.org/10.1111/j.1467-9280.2008.02209.x | **High** |
| 5 | Nielsen Norman Group, "Progressive disclosure": https://www.nngroup.com/articles/progressive-disclosure/ | **Medium/High** (UX research firm) |
| 6 | Mayer, R. E., *Multimedia Learning* (Cambridge University Press), chapters on segmenting and signalling: https://www.cambridge.org/core/books/multimedia-learning/segmenting-principle/37240877DDA0362355ADB39936027982 | **High** |
| 7 | Brysbaert, M. (2019). "How many words do we read per minute? A review and meta-analysis of reading rate." *Journal of Memory and Language* 109. https://doi.org/10.1016/j.jml.2019.104047 | **High** |
| 8 | MDN Web Docs, "Window: localStorage": https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage | **High** |
| 9 | MDN Web Docs, "Progressive web apps": https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps | **High** |
| 10 | Nielsen Norman Group, "Tooltip guidelines": https://www.nngroup.com/articles/tooltip-guidelines/ | **Medium/High** |

*Estimates: the session times, production times and Leitner intervals are our design choices, not findings from the studies.*
