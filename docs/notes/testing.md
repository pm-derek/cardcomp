# Checks, QA review, conventions

Read before touching: a check script, or how changes are reviewed. Dated notes, moved word for word from CLAUDE.md on 2026-12-28; later entries win over
earlier ones. The rules that always apply are in CLAUDE.md. Add new notes here, not there.


Briefing for Claude Code. Read this before touching the repo.

## Testing (no build step)

Every pull request runs `.github/workflows/checks.yml`: the syntax checks below, `scripts/rules-check.js` and every `scripts/*-check.js` (browser ones in headless Chromium, each on its own machine at the same time: a new one is one more name in the `matrix` list). When Derek corrects something a machine can check, add it to `scripts/rules-check.js` with an error that says what to do instead, rather than a new "never" line here.

Syntax-check the app by extracting the last `<script>` block and running Node:

```bash
node -e 'const fs=require("fs");const h=fs.readFileSync("index.html","utf8");const i=h.lastIndexOf("<script>");const e=h.indexOf("</script>",i);fs.writeFileSync("/tmp/app.js",h.slice(i+8,e));' && node --check /tmp/app.js
node --check ingest.js
```

QA review (Derek, 2026-12-17: "agents responsible for queuing the experience so surprises are prevented"): every pull request
that changes what Derek sees gets a separate reviewer agent first, following `docs/qa-review.md`: `node scripts/qa-shots.js`
on main and on the branch (phone 250 / 205 / 48 px / docked, desktop 1280 / 660), compared against `docs/feature-map.md`
(each feature in Derek's words, how he reaches it, what it must show). Findings are fixed before Derek is asked; he gets a
phone-size screenshot, not a diff. A feature added or moved updates its feature-map row in the same pull request.
Round 1 is a full review; later rounds look only at what changed since the last one ("Repeat rounds" in `docs/qa-review.md`, 2027-01-02).
Checks added 2026-12-17: rules-check 6 (whole-log reads only on a click; the load-time read and an export window tested on a
112 MB made-up log through a relay that refuses 64 MB+, like Chrome), rules-check 7 (no tokens, keys, Pull Sheet `.gs`,
cardcomp-data files, business exports or personal emails in this public repo), pricing-check 8 (following another seller's
Direct Low lists exactly 1 cent under it; engine.js still snaps, so `KNOWN_DL_SNAP` prints a FLAG until Derek merges the fix),
phone-check 20b (every printing chip whole and in sight at 250 / 205 px down to the 48 px panel; `KNOWN_CHIP_GAPS` flags the
two gaps it found). A `KNOWN_...` switch turns a found gap into a FLAG line; once fixed, the check fails until the switch is
set to false, so the gap cannot quietly come back.

For logic changes (classifiers, bid math, phonetic keys), write a tiny standalone Node harness and check real cases before shipping. The app itself can't run headless (needs the DOM + data.json).

## Working style / conventions

- Terse, numbers-first. **No em dashes** in any copy written for Derek. Minimal formatting.
- Lean systems — push back on over-engineering relative to the dollars at stake. Prefer sale-side-only data entry.
- Ship several small features per deploy; bugs surface from live-stream use and come back with specifics.
- When adding a rarity or a game: update the relevant `*_CHASE` set, `passFilters`, and `buildVocab` together. A new card field needs nothing extra for search (results come from CARDS); give it a default if ingest's `slim` may drop it.

## Deliberately not doing (don't rebuild these)

- Voice input for comping — fights live stream audio; fast typed search + abbreviations won.
- Slab/graded pricing pipeline — deferred until slab volume justifies it (would need a non-TCGplayer source like PriceCharting or PokemonPriceTracker).
- Fully-automatic push-to-live — Derek keeps a one-tap PR review in the loop on purpose (it's a live tool).
