# Catalog, prices, card object

Read before touching: ingest.js, data.json, set maps, a missing or wrong card. Dated notes, moved word for word from CLAUDE.md on 2026-12-28; later entries win over
earlier ones. The rules that always apply are in CLAUDE.md. Add new notes here, not there.

## What this is

CardComp is a scan-to-comp tool the owner (Derek) uses **live, split-screen on a phone during Whatnot auctions**. A card appears on stream → he searches it → gets a TCGplayer price comp → reads a max bid → copies it into Whatnot. Speed and correctness matter because real money is bid in real time.

Two files do everything:

- **`index.html`** — the entire app. A self-contained single-page app with MiniSearch bundled inline. No framework, no build step.
- **`ingest.js`** — a Node script (no dependencies) run by a GitHub Action. It builds **`data.json`**, the catalog the app loads.

`data.json` = `{ updated, floor, cards: [...] }`. The app fetches it on load.

## How it ships

- Hosted on **GitHub Pages** (`pm-derek/cardcomp`, `main` branch). Merging to `main` triggers `pages-build-deployment`, which goes live in ~1 minute. That is the deploy — no other publish step.
- **Code changes** (`index.html`, `ingest.js`): open a PR, Derek reviews the diff and merges (one-tap), Pages redeploys.
- **Data refresh**: the **"Refresh prices"** Action (`prices.yml`) runs `ingest.js` on a schedule and on manual dispatch, then commits `data.json`. Prices and code deploy independently.
- `index.html` and `data.json` must sit beside each other (the app loads `data.json` relative to itself).

## Data flow (ingest.js)

- **Identity**: English card identity (name/set/number/rarity/types/attacks/image) from **pokemon-tcg-data** on GitHub.
- **Prices**: from **TCGCSV** (a TCGplayer price mirror). English = category 3. Japanese = "Pokemon Japan". Lorcana / One Piece = their own categories.
- Output is pruned to cards whose best printing ≥ `FLOOR` ($1.50).

### Coverage model (do not regress this)
Every English TCGCSV *card product* becomes an entry: if it joins to a pokemon-tcg-data card (set mapped + number matches) it gets rich identity; if not, it's emitted **standalone** straight from TCGCSV. Coverage does **not** depend on the fuzzy set-name matcher — that only decides whether a card gets enriched, not whether it appears. Promos, old WOTC subsets, and anything with mismatched numbering still show up. `gameCards()` is the generic path for single-category games (Lorcana, One Piece); JP and EN have their own functions.

**Join key** (`joinCard` in englishCards): set + de-padded number. Reprint subsets keep their original numbers, so one pokemon-tcg-data set can repeat a number (30th Celebration Classic Collection: Shining Celebi, Palkia LV.X, M Gardevoir-EX all #106; ids get letter suffixes like `me55c-106p`). When several cards share the number, the product joins to the one whose name tokens it contains; no name match -> standalone. Joining on number alone once poured Palkia's price into Shining Celebi and dropped three cards for a month. Variant products (Derek, 2026-12-15, Magneton 159 Pokemon Center Exclusive would not scan: it was not in the catalog): when 2+ products share a number and one is named like the card ("Magneton 159"), a product with other words ("... Pokemon Center Exclusive", "... Prerelease Staff", "Geodude Stamped") is emitted standalone (`extraWords`, numbers aside; Master / Poke Ball patterns still fold). Joined, its "Holofoil" collided with the regular one's and it vanished, or its price landed on the card (EX Trainer Kit 1: Latios #2's $34.97 holo sat on Combusken #2). Branch run of 2026-12-16: 49 products back as their own cards (SV Pokemon Center / Staff promos $17-225), 7 wrongly priced joined cards gone, no joined card's product changed. Standalone variants take the joined set's name when their group is claimed ("Base", not TCGplayer's "Base Set", which broke "charizard base set").

**Debugging a missing card**: run "Refresh prices" by hand with the `find` input (a name regex, e.g. `gardevoir.?ex`). The log lists every matching pokemon-tcg-data card (set id, number, id) and every TCGplayer product (group, number, product id, price or "NO PRICE ROW (dropped)").

Vintage JP (Expansion Pack through Neo, Gym, VS) prints no collector number, so TCGplayer has no `Number` field. A product with no Number is only treated as sealed if it also lacks card fields (Rarity/HP/Card Type); otherwise it is a single with `num:""`. Regressing this silently drops ~1,700 vintage JP cards. In JP mode, an EN set name maps to its JP set(s): `EN_TO_JP_NAMES` (by JP set name; 91 sets from Base through Cosmic Eclipse, including WOTC/EX whose JP sets have no codes; where the split is not one-to-one, neighbouring JP sets are included) wins over `EN_TO_JP` (by JP code, SV/SWSH/ME). Covered: every main SV / SWSH / ME set (code map), plus Trainer Gallery / Galarian Gallery / Shiny Vault subsets, 30th Celebration, Pitch Black (-> M5 Abyss Eye, by release order), TCG Classic, and the SV / SWSH / ME promo lines (SV-P, S-P, M-P). Nicknames "sv promo", "swsh promo", "me promo", "tcg classic" resolve in both modes. An EN set with neither falls back to JP cards <= that EN set's year (promo grab-bags like Prize Pack / Misc have no JP twin). Every name in the map is verified against data.json; re-verify when TCGplayer renames a JP group.

### Loud fail, carry forward, trend (end of ingest.js)
- **Guard** (`coverageProblems`): compares against the data.json already in the repo and exits 1 (run fails, GitHub emails, nothing published) if >3% of $3+ cards vanish by id, a 200+ card segment (Pokemon EN/JP, sealed, Lorcana, One Piece) loses 20%, or 4+ sets fail to download after 3 retries. Single-set losses only log. Cards already carried forward (`ps`) are left out of the count, since they are carried again (2026-12-22: the ~1,000 carried cards alone tripped the 3% line and froze prices 2 days). Thresholds come from replaying 30 days of real runs (normal churn peaks ~0.9%). Manual run with `force` publishes anyway.
- **Carry forward**: TCGplayer has no price row some days for pricey illiquid cards (Gold Stars, $1k+ vintage), so they used to vanish from search for a day. A card whose product got no price today keeps yesterday's entry up to 30 days with `ps` set; the app shows "⚠ no TCGplayer price since <date>". Cards present but under the floor, or whose product reappeared under a new id, are not carried.
- **Trend** (`d7`/`d30`): read from git history (the workflow fetches 40 days; every daily commit is a snapshot, so full history already exists for free). Compares the same printing on both days (top printing with a real market price both days; m == l is a lone listing and skipped), drops moves > 200% as artifacts. Collapsed card shows the 30d move at 15%+ (about 1 card in 6); the detail line shows both.

Shadowless: a TCGCSV `"... (Shadowless)"` group folds onto its base card as `"Shadowless …"` printing keys, so Base Set Charizard is one entry with Unlimited / 1st Edition / Shadowless / Shadowless 1st Edition printings. Folded printings (Shadowless, Master Ball / Poké Ball patterns) are separate TCGplayer products, so each keeps its own product id in `px[k].p`; every TCGplayer link uses the selected printing's `p` (falling back to `pid`) and strips the prefix for the Printing filter. Without it the link opens the base card (shipped once: 1st Ed Shadowless Machop opened regular Machop). Two products with one number in a Shadowless group (Base Set Shadowless #58: "Pikachu" $48 and "Pikachu Red Cheeks" $102, 2026-10-29): only the product named like the card folds onto it; the other becomes its own card ("Pikachu Red Cheeks", set "Base Set (Shadowless)", printings still prefixed "Shadowless"). Before, the last one overwrote the fold, so Shadowless Pikachu priced and linked as Red Cheeks (DMG $21 vs $11.66 real).

Sealed kinds (Derek, 2026-12-07, sealed scans: a Mabosstiff ex Showcase and a Pikachu V Box were not in the catalog): a product with no number is sealed only when `classifySealed` names a kind. After the exact kinds come looser ones (Showcase, Collector Chest, plural Tins, Booster Display, Case, Special Collection / binder, Box, Kit, Deck, Bundle, Booster Pack), which never take a name with "code card", "DON card" or "energy" (`NOT_SEALED`: Prize Pack energies, code cards and DON cards are singles); "gift box / set" is a Box Set. Sealed 2,577 -> 3,241. Still skipped: singles printed with no number (My First Battle, some SM energies).

## The card object

```
{ id, n:name, s:set, c:setCode, y:year, o:groupRecency, num, r:rarity,
  hp?, t?:[types], st?:[subtypes], atk?, img?, lang?:"jp" (missing = "en"), game:"pkmn"|"lorcana"|"onepiece", lv?:"40" (printed level, 2007-2010),
  px:{ "<printing>": {m:marketOrMid, l:low} }, pid:tcgplayerProductId,
  sealed:true?, kind:"<sealed type>"?,
  d7?, d30?:<% change>, ps?:"<YYYY-MM-DD last real price>" }
```

`data.json` also carries `sz: { "<set name>": [printed set sizes] }` for "4/102" search. And `grp: { "<set name>": [TCGplayer group names] }` where they differ (listed copies matcher).

`game` defaults to `"pkmn"` when absent. `px` printing keys become the printing chips in the UI.

Slim output (ingest.js `slim`, 2026-10-20: 11.65 MB -> 8.37 MB raw, 1.41 -> 1.23 MB gzipped): `img` is left out when it follows the pattern (`imgOf` in index.html rebuilds it: TCGplayer `product/<pid>_200w.jpg` for standalone ids with a prefix like `tc:`/`jp:`, pokemontcg.io `<set>/<num>.png` from joined ids like `sv8pt5-40`; ~230 odd links stay), and so are `lang:"en"` and empty `t` / `st` / `atk` / `hp`. Read them with defaults (`c.lang||"en"`, `r.t||[]`). data.json is fetched with `cache:"no-cache"` (a 304 when unchanged).

## Search results come from CARDS (storeFields is gone)

MiniSearch used to return only the fields listed in `storeFields`, so a new card field that was not added there worked when browsing and silently vanished when searching (bit us with `game`, `sealed`, `kind`, `o`). Since 2026-10-20 the index stores nothing (`storeFields: []`) and every search goes through `msq()`, which looks each hit up in `BY_ID` (id -> card from CARDS) and adds its `score`. Every field is present on both paths; the index also takes about half the memory. Call `msq()`, never `ms.search()` directly.
