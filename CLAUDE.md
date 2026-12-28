# CLAUDE.md — CardComp

Briefing for Claude Code. Read this before touching the repo.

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

## Testing (no build step)

Every pull request runs `.github/workflows/checks.yml`: the syntax checks below, `scripts/rules-check.js` and every `scripts/*-check.js` (browser ones in headless Chromium). When Derek corrects something a machine can check, add it to `scripts/rules-check.js` with an error that says what to do instead, rather than a new "never" line here.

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
Checks added 2026-12-17: rules-check 6 (whole-log reads only on a click; the load-time read and an export window tested on a
112 MB made-up log through a relay that refuses 64 MB+, like Chrome), rules-check 7 (no tokens, keys, Pull Sheet `.gs`,
cardcomp-data files, business exports or personal emails in this public repo), pricing-check 8 (following another seller's
Direct Low lists exactly 1 cent under it; engine.js still snaps, so `KNOWN_DL_SNAP` prints a FLAG until Derek merges the fix),
phone-check 20b (every printing chip whole and in sight at 250 / 205 px down to the 48 px panel; `KNOWN_CHIP_GAPS` flags the
two gaps it found). A `KNOWN_...` switch turns a found gap into a FLAG line; once fixed, the check fails until the switch is
set to false, so the gap cannot quietly come back.

For logic changes (classifiers, bid math, phonetic keys), write a tiny standalone Node harness and check real cases before shipping. The app itself can't run headless (needs the DOM + data.json).

## Bid math

One bid model for the phone and the desktop (Derek, 2026-12-25: "for mobile bidding and desktop bidding, it should be exactly the
same, same logic"; "the starting point should always be 100% of market, but we also need to account for fees, shipping, and refunds ...
1% that we lose"). A bid assumes the card sells at market x the dial (`sellPct()`, `cfg-sellpct`, default 100%, held to 80-110%, "Bids
assume the card sells at" at the top of settings), less TCGplayer fees, postage and `lossPct()` (`cfg-losspct`, default 1%) of the sale for
refunds and cancellations, on regular, Direct, sealed and Chinese alike. It replaces market +4% on the desktop (2026-11-21) and the
list-price basis on the phone (2026-12-12): `LIST_UP`, `listBasis()` and `cfg-listbasis` are gone, and `sheetList` no longer moves any bid. The
fee steps ($2.49 / $4.99 / $49.98 / $249.99), the channel setting, volume margins and the crowd / rising checks are unchanged. Everything
between `//BIDMODEL-BEGIN` and `//BIDMODEL-END` must not look at the device: rules-check 8 fails on it, phone-check 18 compares the bids of
~1 card in 9 with and without the phone layout. What can still differ is the read: the phone gets TCGplayer's 5 newest sales, the desktop up to 100, so
the volume margin of one card can differ.
- Medians over the catalog at a 10% margin (NM, market $5-25 / $25-75 / $75+): phone 90 / 91 / 88% of market before, desktop 72 / 78 / 78%, now 68 / 74 / 74%.
- Settings are shared (`//BIDSET-BEGIN`, `extension/bidset.js`): `bid-settings.json` in the PRIVATE cardcomp-data repo, {v:1, at, s}. The desktop
  writes it 0.7 s after a change (newest `at` wins, never an older one over a newer), every device reads it on start, on coming back and once a
  minute; the phone only reads (`ro`). Every field is checked on both sides, one odd value refuses the whole file. No file yet: the desktop's own
  settings become it. The line under the dial says "Saved" or why the phone may not match. The proxy address stays per device.
  Another screen's change is used from the next search or scan (`BIDSET.next`, `bidsetApply` in `run`), never by a search of its own:
  that once put another card's bids on the phone. Not readable: red ⚠ on the settings button, a red line on the phone after 15 min.
- New sets (Derek, 2026-12-25: "they rapidly lose value over time as supply enters the market ... I need to buy with additional cushion"): the
  sale counts on a share of market by days since release (`newShare`, `NEWSET` / `NEWSET_JP` in the BIDMODEL block, 1 from day 181). `REL` = `rel` in
  data.json, `{en|jp: {set name: day}}`, written by ingest.js `noteRel` for dated main sets only ("ME06: Delta Reign"): TCGplayer gives promo and
  catch-all groups today's or a running date. No date = 1; so do sealed, Chinese / Korean copies and logged wins (`hist`). Shown as "new set: bids at
  85% of market" on the open card and "new 85%" on the phone's small card. pricing-check 9, phone-check 18.
- Every pricing rule (listing, bids, collections) is written down in one place: `price-curve/RULEBOOK.md` in cardcomp-data (Derek, 2026-12-25).
  Change a bid number there and here together; `rulebook_check.py` there reads this page once a day and fails when they differ.
- Logged wins net with `npLog` (the dial left out, so moving it never rewrites past profit); stored rows were worked out again once (`netRowsOnce`).
`node scripts/bidset-check.js`. Extension 0.9.87, bridge 0.16.38. The dated notes below keep the older bases for history.

```
bidForMargin(market, mf, ctx) = npOf(market, ctx) / (1 + mf)      // ctx = saleCtx(card, cond): condition, year, set, language, game, sealed
npOf(m, ctx)  = saleOf(m, ctx).net
saleOf(m,ctx) = list = market x sellPct() (the dial, 100%), or the fee step just under it when that nets more
                net  less lossPct() (1%) of list; then:
                net  = regular, or Direct for NM/LP English Pokemon singles listed $2.50+ (settings "sale channel")
mf            = getNum("tgtmargin",10)/100   // "target margin %" setting; Derek runs 10%
```

List price and channel (Derek, 2026-11-21: "now that we're on Direct, our bid amounts need a different fee and shipping cost
model, which also varies by card market value"; spec, engine and snapshot in `docs/pricing/`). `sheetList` is a port of the
Pull Sheet's `engine.js` `listPrice` (Pricing tab): markup by "market up to $" band, x era premium for NM / LP from $2.50
market (`eraOf`: year cut points <2003 WOTC, <2007 EX, <2010 DP, 2010 HGSS, <2014 BW, <2017 XY, <2020 SM, <2023 SWSH, <2025 SV,
else ME; set names decide 2003 / 2007 / 2011 / 2025; Japanese, Chinese copies and other games "other"), the MP-and-below
table (`nd_markup`, no era) for MP / HP / DMG and sealed, the $0.40 floor route, then rounding (.99 charm, $5.00-5.20 ->
$4.99, $50-52 -> $49.99). Copies held 1, no cheapest listing, no Direct Low, no markdowns: each only raises the sheet's price,
so bids stay on the safe side. Nets: `netRegular` = the Shipped Log model (10.75% commission to $75, 2.5% processing on price
+ the buyer's $1.49 shipping under $5, x1.07 tax, + $0.30, envelope $0.97 / tracked $6.18 from $49.99 / +$4 signature from
$250; sealed keeps its weight-tier postage `buildSealedFeeTiers`), `netDirect` = $1.12 + 8.95% (to $75) + 2.5% + ~$0.15 RI
shipping and insurance a card (under $2.50 it pays 50%: those stay regular). Settings "sale channel" (`cfg-chan`, saved with
the other settings, now including selects): lower of the two (default, cautious), 2/3 Direct + 1/3 regular, or regular only.
Under ~$8 Direct nets less; above it regular's tracked postage makes Direct the higher one. Settings feed: the sheet's
published "CardComp Settings" tab (`PRICING_CSV`, CSV `group,key,value,what`; `pricingFromCSV`, `pricingOK` rejects a wrong
format, empty markup, markups outside 0.5-3, `dl_cap_x` outside 1-3): ingest.js embeds it in data.json as `pricing` (keeps
the previous copy on a failed read), the browser also reads it live (`pricingLive`, `cache:"no-cache"`; Google's CORS for
it is unverified, a failure is silent) and keeps the last good copy in localStorage `cardcomp_pricing`; the newest valid copy
by `built` wins over data.json's and the built-in `PRICING_BUILTIN` (the 2026-11-20 snapshot). Settings shows where it came
from (`#pricingsrc`). The open card's bid table says what the bids assume ("NM lists $27.50 · nets $22.10 Direct (regular
$23.94)", `saleLine`). The old `listmarkup` setting is gone. Every caller passes a context: `snapCtx` for logged snapshots
(stats `np`), `rowCtx` for stats rows, `{zh:true}` for Chinese copies (regular, no era), `saleCtx(it, "sealed", {tiers})` for
sealed; phone pills pass `saleCtx(card, cond)`. Bids rose on most cards (the markup is 1.10-1.40 vs the old 1.04, plus the era
premium: Lugia Neo Genesis $1,300 NM $1,016 -> $1,255, Pikachu Crown Zenith $32.91 $25 -> $30); cheap NM / LP cards that would
go Direct can drop (Nidorina Jungle LP $1 -> $0). Default list is market +4% since 2026-11-21 (Derek, live: "fossil holo Raichu mkt is 31 and it told me to bid 31"): the sheet price is an ask (x1.20 markup x1.10 WOTC = $40.92 on a $31 card), not what a card reliably sells for, so bids reached ~100% of market. `listBasis()` reads `cfg-listbasis` ("mkt" default, "sheet" = `sheetList`); the channel fees, cliffs and Direct rules apply either way. The Lugia / Pikachu numbers above are the sheet basis. The phone app always uses the sheet basis (Derek, 2026-12-12: "Mobile: price bids from what I actually list at (my formula price), minus fees"; `listBasis()` returns "sheet" under `body.phone`, since the phone hides Settings; desktop keeps the setting). Fossil holo Raichu NM $31: phone lists $40.92, nets $34.16, bids ~$31 (desktop ~$24). phone-check section 18. `node scripts/pricing-check.js`: 1,500 cases against engine.js, the spec's
cases and channel table, era boundaries, the CSV reader on the spec's shape, feed validation.

Never net less by asking more (Derek, 2026-11-25, Bulbasaur 064/063 JP: "this looks non sensible", NM mkt $5.13 b/e $3.35
under LP mkt $4.62 b/e $4.34): a $5+ sale loses the buyer's $1.49 shipping and pays the $0.97 envelope, so the NM's $5.34
sale netted less than the LP's $4.80. `regSale(list)` takes the better of the assumed price and a price just under each
regular cliff below it ($4.99, $49.98 tracking, $249.99 signature), and `saleOf` reports that list ("lists $4.99"). $4.99
wins up to a $6.66 sale (market ~$6.40). Then the Direct line (2026-11-26, Grant Crown Zenith GG: NM mkt $2.45 b/e $0.99
under LP mkt $2.38 b/e $2.33): a $2.50+ English NM / LP sale is Direct-eligible and the cautious "lower of the two" took
Direct's $1.12 flat fee, so $2.55 netted $0.99 where $2.49 nets $2.34. Now `saleOf` = the best of `saleAt(list)` and
`saleAt(c)` for each line c below the list (`SALE_CLIFFS`: $2.49, $4.99, $49.98, $249.99), each under the channel setting
(`regSale` is gone); sealed keeps its weight-tier postage. English NM lists $2.49 from market ~$2.40 to ~$3.90. Net never
drops as the market rises, for NM / LP / MP / JP under all 3 channel settings (pricing-check). Still by design: under "lower
of the two" an English NM card at $4-8 can net less than a cheaper MP copy, since MP never goes Direct.

So the bid is the highest price that still nets the target margin, and never leaves less than the **min profit per card**
(settings, `cfg-minprofit`, default $0.25 (Derek's pick; first shipped at $0.50), `minProfit()`; Derek, 2026-10-30: "bid $2 for a net profit of 9 cents, not
worth my time"): `bidForMargin` returns min(np / (1 + mf), np - minProfit). On cheap cards the margin alone nets cents
(10% of a $2 card is $0.18), and the round-up rule below then left $0.01-0.29 on 130 of 1,051 prices from $1.50 to $12
(LP $2.29: exact $1.87 rounded to $2 nets $0.06; $1 nets $1.06). Now every whole bid nets $0.25+ (LP $2.29 sends $1); above ~$3 market the
margin is the larger cut and nothing changes. Do **not** reintroduce flat %-of-market bidding — it was replaced deliberately.

Bids go out as **whole dollars** (Whatnot rejects cents), rounded by `wholeBid(exact, np)` (Derek, 2026-10-23: "a max of $8.99 went in as $8, should be 9; but rounding up sometimes eats too much margin"): round UP when the profit at the rounded-up bid stays at or above the min profit per card and is still >= 75% (`ROUND_KEEP`) of the profit at the exact max, or rounding up costs $0.25 of profit or less (`ROUND_CENTS`; Holon Fossil RH 2026-10-23: NM $3.89 and LP $3.83 both sent $3, though $4 cost only $0.11 / $0.17), else down. At the $0.25 default the Holon Fossil case still rounds up: NM $3.89 sends $4 (nets $0.28). $8.99 -> 9, $7.85 -> 8 (keeps 81%), $8.05 -> 8, $6.58 -> 6 (up keeps 45%), $2.46 -> 2, $54.54 -> 55, $214.49 -> 215. Applied where whole bids are made: condition grid (button shows "$215" with the exact "214.49" small beside it; net and % mkt at the sent bid), bid table "margin" tap, tile chips / collapsed rows (`put`), the your-bid box start, the cart total, the flat bid. `copyAmt` still floors whatever it is handed (sub-$1 -> "under $1"); profit buttons already send floor(np - $N). The copy flash restores the button's markup (`_t0` = innerHTML).

**Break-even** (b/e) = the bid that nets exactly $0 after fees and shipping at that condition's price: `bidForProfit(price, 0, ctx)` = `npOf(price, ctx)`, never `bidForMargin(price, 0)` (that also keeps the min profit). One price per condition everywhere (Derek, 2026-11-02: "break-even should be the price where I'd make $0, consistent by condition"): `condPrices(base, key, year, pid)` is the only place a condition's price is decided (verified read / cascade / caps / tier), used by the condition grid, and `nmPrice(card, printing)` is its NM row, used by the open card's top bid table, the result tiles and NM tap snapshots. Before, the top table and tiles bid off the catalog's all-condition market ($7.53 Gardevoir TG05 SIT) while the NM row and the phone used TCGplayer's NM read ($7.31), and the phone's b/e also subtracted the min profit: three b/e numbers for one card. phone-check: "NM break-even is one number".

**% of market and net %** (Derek, 2026-12-15: "cards break even at $2.34 and I'm bidding $2 to make 34 cents; as I make decisions around bid values, always show % of market and expected net %"): `bidRead(bid, mkt, np)` -> pm = bid / condition market, nm = (np - bid) / bid (the same margin "target margin %" means; np = `npOf`), `bidReadHTML` "72% mkt · +17% net". Shown: bid table (net row gets the %), condition grid net column (net % under the $; under 440 px and on the phone's full view, where the % column hides, "% mkt" under that), the your-bid row (live as it changes), the lot strip ("your max $2 72% mkt · +17% net", "max set $N" with the same read, priced out), the phone's small card tiles ("NM +17%" on the condition line, "72% of $2.79" in place of "mkt $2.79"; $1,000+ markets shortened to "$1.6k" so the % is never cut), the Chinese / Korean pills, and Whatnot's Custom box: `sendToWhatnot` adds `mkt` / `np` (`tapEcon`, cart lots summed) to `cardcomp-bid`, and whatnot.js shows a read inside the box's right edge (above it when narrow) that follows what is typed there (`readShow` / `readPaint`, pointer-events none, gone when the box closes or the lot changes) plus the read in the toast. Display only, bids unchanged. phone-check "each pill shows its bid as % of market and its net %". Extension 0.9.35, bridge 0.16.15.

Each condition row and the collapsed card also show the **net $ profit** at that bid. `thinFlag()` marks bids built on shaky price data (no market, low-listing-only, or wide spread).

## Condition multipliers (TIERS / tierFor in index.html)

LP/MP/HP/DMG prices = NM x multiplier by era (and price band for 2020+). Measured 2026-10 from a TCGplayer Seller Portal pricing export of 13 full sets with every condition (Base Set, Shadowless, Neo Discovery, EX R&S, EX Magma/Aqua, XY, BREAKpoint, Crimson Invasion, Lost Thunder, Crown Zenith, Temporal Forces, Prismatic, Phantasmal Flames; ~13.5k prices). Era drives the discount; price band barely matters.

```
                LP    MP    HP    DMG
1999-2016      60%   40%   29%   21%    (measured: WOTC, EX and XY all ~59-61% LP)
2017-2019      74%   58-60 44-45 33-38  (SM measured LP 74%)
2020+          80-90 55-78 35-58 22-42  (kept cautious; measured LP ~100% but thin markets)
```

Before this, the era line was 2010, so XY / BW cards used modern 90% LP and played older cards were overbid. To re-tune: export a few full sets (all conditions) from the Seller Portal pricing page and rerun the per-card played/NM medians by era.

## Full-art / chase toggle: isChase()

Per-game classification:
- **EN Pokémon**: an explicit allowlist `CHASE_EN`. Derek's definition of "full art" is *art extends past the frame*, plus modern "Ultra Rare and above, not Double Rare." Base parallels (Rare Holo V/VMAX/VSTAR/GX), plain Rare Holo, and framed premiums are excluded on purpose. **New Pokémon rarities silently miss until added here** — when a new set introduces a rarity string, add it to `CHASE_EN`.
- **JP**: `JP_CHASE` matches either short codes (AR, SAR, SR…) or full words ("Art Rare"), since TCGCSV storage varies.
- **Lorcana** (`LORCANA_CHASE`): Enchanted / Legendary / Super Rare. **One Piece** (`ONEPIECE_CHASE`): SR / SEC / Manga / etc.

The toggle relabels per game (Full Art / Enchanted+ / Chase).

## game + lang model

- `GAME` (`pkmn`/`lorcana`/`onepiece`) is the top, non-sticky toggle; persisted in localStorage.
- `LANG` (`en`/`jp`) only applies within Pokémon; the EN/JP toggle hides in other games.
- `passFilters` gates on `game` first, then `lang` (only when `pkmn`).
- Search vocab is **game-scoped** (`buildVocab` filters to the current game) and rebuilt on game switch, so Pokémon and Lorcana/One Piece don't cross-match on names or set codes.

## Search layers (in parse/run)

- **ABBR** — unique 3–4 char prefix → full name (`zek` → zekrom). Built per game from real catalog names; only prefixes that resolve to one name. A word that makes a real card name with its neighbour (`nameBigrams`) is never expanded (2026-12-10: "ball" -> "balloon" made "level ball" rank Air Balloon first once the catalog shifted); same for the rarity words "ultra" / "rare" ("ultra ball", "ultra necrozma", "rare candy" were Ultra Rare / Rare filters).
- **PHON** — phonetic sounds-like fallback for misspellings beyond fuzzy's reach (`goldengo` → gholdengo). Only fires when the name itself barely matched (fewer than 4 name hits before any filter), never to pad results a filter like $25+ or Promos narrowed on purpose ("iono belli" + Promos had filled with "...on the Ball" Futsal promos; PR 11, rebuilt 2026-12-28).
- MiniSearch: prefix matching at length ≥ 3, fuzzy at length > 4.
- Rarity shorthands `dr ir sir ur hr` (and JP `sr ar sar`) are **reserved** so a set code can't hijack them. `DR` = Double Rare (community shorthand; `rr` also works).
- Mechanic tags are exact filters: `v`, `ex` (f.mech), `vmax`, `vstar` (stage), `gx`, `break` (subtype). Matched by subtype OR name via `stampOK`/`NAME_STAMPED`, so "melmetal v" never returns VMAX, ex or GX. Applied in the fallback (passId) too.
- Exact name: when the name part of the query is a complete base name (`isBaseName`, from the suggestion index), results keep only cards whose name contains that whole name. "mew" never returns Mewtwo; "meowth" keeps Alolan / Team Rocket's Meowth. Partial input ("meo") still prefix-matches. Same rule whether typed or picked from a chip.
- `SET_TWINS`: a promo line split across two set names (pokemon-tcg-data's joined cards vs TCGplayer standalones, e.g. "SV: Scarlet & Violet Promo Cards"/SVP and "Scarlet & Violet Black Star Promos"/PR-SV) searches as one set. Add a pair when a new promo line splits.
- 30th: "30th", "30th anniversary", "30th celebration" mean the 30th Celebration set (plus its Classic Collection via SET_GROUP; JP mode M6a). "30th celebration classic collection" stays exact.
- 25th anniversary: "25th", "25th celebration(s)", "25th anniversary", "cel25", plural "celebrations" and code "cel" all mean `CEL25_SETS` (Celebrations + its Classic Collection + McDonald's 25th promos); JP mode maps to S8a / s8a-G / s8a-P. `SET_GROUP`: naming a main set also covers its Classic Collection (Celebrations, 30th Celebration), because the vintage reprints like Charizard live only in the Classic Collection. Naming the Classic Collection itself stays exact. Same for Shining Fates / Hidden Fates: the set name (or code) also covers its Shiny Vault, where the shinies live. Singular "celebration" is left to the 30th.
- Set codes (EN) resolve to the set's name before filtering: one set can carry several codes (Base Set 2 is "B2" and "BS2", Celebrations CEL/CLB), so filtering on the code alone dropped most of the set. "base 2" / "base2" / "bs2" mean Base Set 2 (not Base Set #2); "base 2/102" still means #2 of 102.
- `ereader` / `e-reader` / `e card` filters to the e-Reader sets (`EREADER_SETS`: EN Expedition, Aquapolis, Skyridge; JP Card e sets). Works alone or with a name.
- `4/102`: the number must match exactly and the set's printed size (`sz`) must include 102; sets with no recorded size are kept, and a zero result relaxes to closest by name.
- Chips above the box on phones (Derek, 2026-10-23: Chrome's autofill bar, key / card / pin over the keyboard, hid the chips): under 600 px wide `#sug` takes CSS `order:1` and the input row `#qrow` `order:2` inside the sticky search column, so the chips show between the lot strip and the box. Side panel (660) and desktop keep them below. Phone-side fixes told to Derek: turn off Chrome's save-and-fill for passwords / payment / addresses, Gboard number row off and shorter height.
- Steady layout (Derek, 2026-11-09: "as results show, buttons move for a split second and I misclick"): nothing above the results changes height while they are up. Measured in headless Chromium (layout-shift entries, a bid chip held 160 ms): the chips row (`#sug`) appeared / vanished as you typed (43 px), and hid 120 ms after the search box lost focus, i.e. on the press on a result, so a held bid chip moved 42-50 px and the click landed on nothing; the match count (`#status`) grew from 0 to 15 px; the lot strip's first line wrapped as names / notes changed, and the won flash, priced-out button, late tap and debug notes each added a line; the read line grew from "reading X" to the full reading and the picture match. Now: `.sug` keeps its row (`visibility`, `min-height:35px`); `#status` is one fixed line; the strip is four fixed lines (`.lsA` live + haul, 2 lines, 3 on phones, clipped past that, the flash and the priced-out button (small, inline, after "over your $X") inside it; `.lsL` title or debug; `.lsL` logging, the late note first), here-tags last; the read line (`#autoline`) keeps two lines of room and never shrinks while the same results are up (`holdLine`, a MutationObserver before paint; released on typing or a fill), on phones fixed at 3 lines with a tap on the line for the rest. Desktop still lets a long reading (the wrong-printing warning) grow it once, on purpose. Checked: typing 5 searches x list / grid x 660 / 380, layout shift 0 (was 0.04-0.08 each); the held bid tap lands in all 4 cases (lost at 660 before); the strip through live / long name / tap / priced out / lead / won / late / no title keeps 92 px (660) and 112 px (380).
- The open card is steady too (Derek, 2026-12-22: "something else loads ... it causes the buttons to shift"): the sales chip
  (`.volrow`) went from empty to a row when the TCGplayer read landed and pushed every bid button down 32 px. On desktop
  everything that read fills in has its room from the first paint, and the grid's columns keep their width. Anything new that
  loads late goes below the bid buttons or gets its room up front. phone-check 13 ("no bid button moves").
- Suggestion chips, keyboard (Derek's choice): Tab moves a gold highlight right, Shift+Tab left (Down/Up also work), Enter or Space takes the highlighted chip. With nothing highlighted, Enter searches what was typed (phone "Go" unchanged) and Space types a space. Esc hides until the next keystroke. Tap works as before.
- Set chips (Derek, 2026-10-21: "tap a pill to fill the set, like names"): `sugSets` offers sets whose words start with what is being typed, joined with up to two words before it ("pris", "prismatic ev", "sv9 ba"); after a known Pokemon name only sets holding it, counted by its cards there ("umbreon pris" -> Prismatic Evolutions 3); a multi-word set match drops the unrelated name chips. Blue text, dashed border. "ere" / "e-r" offer "e-Reader sets" (inserts `ereader`). Picking one replaces those words with the full set name and pins it (`SET_PINS`, words -> set, per game + language): `parse` applies the pin before anything else, because typed set names misread for 12 of 209 EN and 258 of 441 JP sets ("electric", "ex", "Mega", "delta" and codes inside the name). Editing the words drops the pin. Checked: every EN set and 440/441 JP sets read exactly as the picked set (JP "Gym Challenge" maps to the JP Gym group as before); the 260-search regression is unchanged.
- Type words (fire, lightning/electric, colorless...) filter by Pokémon type, except when the word plus the next word is part of a real card name (`nameBigrams`): "double colorless energy", "lightning energy", "metal saucer" stay name searches. Energy aliases in `NICK`: electric/yellow -> lightning, dark/black -> darkness, steel/silver -> metal, red/blue/green/purple -> fire/water/grass/psychic ("electric energy" is Lightning Energy on TCGplayer).
- LV.X (Derek, 2026-11-06: "lvl x, lvl 30, lvl whatever cards are not searching well"): the catalog spells it "LV.X" (60), "LVX" (95) or "LV X" (2), so "lv x" / "lv.x" / "lvx" / "lvl x" / "level x" is a filter (`f.subtype = "LV.X"`; `stampOK` "lv.x": subtype Level-Up, rarity "Rare Holo LV.X", or the name), not words to match. A level number ("lv 43", "lvl.48", "level 40") is dropped from the query: names do not carry it, and the number read as a card number. "level ball" is untouched (no digits).
- `shining` filters rarity "Shining" or a name starting "Shining" (promo reprints like Shining Lugia SM82 carry rarity "Promo"). EN has no Shining Legends Shining Lugia; only JP does.
- Prism Star / Gold Star (Derek, 2026-12-11: a scan filled "volcanion prism star" and found nothing, "prism" alone worked):
  "star" was the Gold Star filter and was checked before "prism star". Now "prism star" (and a bare "prism") is Prism Star,
  "gold star" / "star" Gold Star, ◇ / ★ typed or scanned read the same; a word of another card name stays a word ("prism
  energy", "star piece", "team star grunt", "black star promos": `STAR_NOT`, `nameBigrams`); Pokemon only. `stampOK` also takes
  the name ("Diancie Prism Star 2018 ...", JP "Volcanion Prism Star", "Latias Star 2006 ...") and the rarity (Prism Rare,
  Rare Prism Star, Rare Holo Star), since only the joined cards carry the subtype.
- Printing selector: `first`/`1st`/`shadowless`/`unlimited` filter to that printing and auto-select it in the detail (`PRINT_HINT`). `1st` + `shadowless` together (any order) mean the Shadowless 1st Edition printing. A printing chip Derek taps wins over that hint and over the default (priciest) printing on every redraw of that card until the next search (`PRINT_PICK`; Derek, 2026-12-27, Erika's Clefable Gym Heroes on the phone: a redraw snapped back to 1st Edition, so Unlimited would not stay). phone-check section 9.
- Tiles (Derek, 2026-10: he bids straight from results on streams where he knows the card): in collapsed tiles the margin bid (`.bm b.rounded`) is a gold chip ~40-46 x 33-36 px and b/e (`.bp b`) a smaller outlined chip; tapping copies / sends without opening the card. The chip flashes short text ("✓ $3", "need $4", "sold") so it never outgrows a 4-column tile. List view's bid column is untouched (widening it once squeezed card names to nothing). Rendered at 660px (3 and 4 columns) and 380px.
- Condition grid: the `NM ↗` label and the market price both open TCGplayer listings for that printing and condition; the bid copies. Layout (Derek, 2026-10: "things are so small"): the max bid is a wide bordered button in a `minmax(92px,1fr)` middle column, 17px, ~41px tall; links get 10px vertical padding; cart `+ add` is a fixed 48x40 button. Under 440px wide the `% mkt` column is hidden so nothing overflows. Checked by rendering the real app in headless Chromium at 660px (side panel) and 380px (phone). Price column is "est." (what bids use); under each row a full-width line (`condDetail`, Derek 2026-10-23: "show market, lowest listed, and our estimate in case of wild fluctuations or spreads"): TCG market (age), cheapest listed (count), last sale or "no LP sale in last 25", and how the est. was reached ("est. = TCG", "est. NM×60%", "×0.57 (MP)", "capped at LP", "under listing", "= cheapest listed"). Before any read: NM shows the catalog market and lowest listing (any condition), other rows their tier. Amber with ⚠ when the est. is 25%+ from TCG's market or listings are 2x+ away from it. Rendered at 660 / 380.

## Desktop layout (body.desk / body.wide in index.html)

Derek, 2026-12-22: "let's get 5x better in how readable and useful the entire UI is ... start with browser" (the buttons had
jumped when the sales chip loaded). Desktop only, from 600 px and never `body.phone`; `layoutMode()` sets the classes and moves
`#filterbar`, `#status`, `#read`, `#sug` into `#toolrow` (and back under 600 px). Rules the layout follows:
- The five max bids are the page: straight under the picture, all in sight in a 900 px window at 660 px wide. The live lot's
  condition (seller's line) is the filled button (`markLotCond`, class `lot`).
- Nothing that loads late moves them: fixed columns and row heights; what grows sits below the grid.
- One number per question: price, max bid, break-even (`.be.cpy`, `npOf` at the row's price, sends on a tap), what you keep.
  The rest is one grey line a row (`condDetail`: `.cs` short on desktop, `.cl` long on the phone and in the hover). No jargon
  tags: "estimated at 60% of NM", "estimated from the MP price".
- Wide window (1,120 px+, stats closed): results stay on the left, the open card is a pane on the right (`.card.open.w`, one
  at a time); stats open = back in place under its result.
- `.detail` holds `.ohd` (picture, name `.onm`, set line `.otg`, ✕) and `.dh` (the detail itself); `.ohd` never uses `.nm` /
  `.tags`, which the phone bridge and the checks read as result rows.
- Warnings are never cut: the margin line always has two lines of room, a row's reason comes first on its grey line, a tile's set
  name gives way before a ⚠ or the 30d move, and tile names get two lines ("GameStop Exclusive" vs "EBGames Exclusive").
- Pick mode ("change" on a win): its row of conditions sits above the bid buttons, which still send bids.
- QA caught (PR 221): that row had slid under the bids, and the desktop picture size leaked into the phone's full view.
- Larger picture on mouseover (Derek, 2026-12-22: "mouseover on images in browser should bring up a larger image, without
  covering up price buttons"): `#hov`, `hovSpot` measures the page and takes the largest spot (up to 560 px high) that touches
  nothing in `HOV_KEEP` (bids, break-even, condition grid, live lot strip, card reader line, stats, live now, cart), nor a
  printing chip (`HOV_CHIPS`, covered only when no other spot exists); no clearly larger spot = no picture. A new priced button goes in `HOV_KEEP`. Shown only on a real mouse move (130 ms rest), so results landing under a
  resting mouse show nothing; hidden on a key, scroll, click or redraw; takes no clicks; never in the phone app. `bigImg`
  = the large copy (pokemontcg.io `_hires`, TCGplayer `_in_1000x1000`), also used by the click-to-zoom.
Display only, no bid changed; the phone looks as before. `node scripts/desk-check.js` (660 and 1280).

Phone pass (same request, 2026-12-22, bridge 0.16.35, no APK): with the panel dragged shorter than the card, a last-sold line or an
alert that landed late raised the shrink level and moved or shrank the bids (measured: 26 of 104 cases). `fitLevel` now picks the
level from the card alone (`.core` hides the late lines), then `.x1`..`.x7` fit those lines into the room left, never touching the
bids; a hidden "market over its sales" leaves a ⚠ before the name, and
an alert becomes one line beside the name (its button first and whole; red warnings too, so they do not move the bids either).
`fitBids` also fits the market line, chips and badges (nothing ends in "…"); b/e from $100 is whole dollars rounded down. The 48 px
panel shows whole printing chips (`KNOWN_CHIP_GAPS` is false). Full view: bids first, the small card's copy hidden. phone-check 20a.

## Bid into Whatnot (extension/)

Desktop path: a Chrome extension (MV3, `extension/`, load unpacked, see its README) that puts the tapped bid into Whatnot's Custom bid box. It never presses Place bid.

- `copyAmt` in index.html still copies to the clipboard, then `sendToWhatnot` posts `{type:"cardcomp-bid", amount, name}` to its own window and to its parent frame. With no extension nothing listens; the chip says `copied $X`. With it, the ack flips the chip to `Whatnot $X`.
- `cardcomp.js` (content script on pm-derek.github.io) and `panel.js` (side panel iframing CardComp) forward the message to `bg.js`, which sends it to the Whatnot tab in the same window (see Windows below). `whatnot.js` fills the box: a bid-looking input if visible, else clicks the "Custom bid" button and waits for it, else arms the next input Derek taps (2 min) and says so in a toast. Whatnot's markup is undocumented, so the selectors are heuristic; the armed fallback is what keeps it working after a redesign.
- Live price: `tcgplayer.js` runs on TCGplayer product pages opened from a condition link (the URL carries Printing and Condition), reads that condition's market price (else lowest listing) and posts `{type:"cardcomp-tcg-price", pid, printing, cond, market, low}` back through `bg.js` to the side panel page and any CardComp tab. `applyLive` stores it in `LIVE[pid|cond]` (pid is the printing's own product id, same as the URL) and `condGridHTML` uses it instead of the tier multiplier, marked `live`. Session-only.
- Verified store: `applyLive` turns a read into `{r: live/NM ratio, m, nm, src, at}` (NM from `pidIndex()`, product id -> card + printing) and posts `cardcomp-live-save`; the extension's `store.js` batches 20 s and PUTs `live.json` on the orphan `live` branch via the GitHub contents API (fine-grained token in `chrome.storage.local`, set on the options page; retry once on sha conflict). The `live` branch never builds Pages and never triggers the ingest (schedule / dispatch only), so writes are free. The app fetches it raw (`LIVE_URL`) on boot and every 5 min; `liveFor(pid, cond, nmToday)` prefers the session read, applies the ratio to today's NM, drops reads older than 60 days. Row shows `✓ 3d` (gold ≤ 7d, faint after) with the raw read in the hover text. Over time this is a per-card multiplier sample; re-tune `TIERS` from it once there are a few hundred entries.
- Phone freshness (Derek, 2026-10-20: "LP MP HP prices need to carry over into mobile"): verified prices did reach the phone, but only at load and every 5 min, and phones stop timers while Safari sits behind the Whatnot app. Now `LIVE_STORE` starts from the last copy in localStorage `cardcomp_live`, and `liveFresh` re-reads on visibilitychange / pageshow (15 s), on opening a card (30 s) and every minute while visible; the `?t=` query skips raw.githubusercontent's 5 min cache (x-cache MISS), so a desktop read shows on the phone in ~30 s (store.js batches 20 s). Open card redraws only when the file changed. Tested at 380 px with the real live.json (scratch).
- Listings are not market (Pikachu EX XY174 Jumbo, 2026-10-22: LP showed "$29" verified, the bid priced off it, then flipped to $18.53): `tcgplayer.js` reported the first thing it found, and the LP listings rendered before the market price. Now it reports only after the same read holds 2 ticks (1 s), and a listing without a market only after 6 s; condition rows that look like listings (Add to Cart / shipping) are never read as the market. App: a listing-only read (`src:"low"`) caps the row at min(estimate, listing), tagged "listed $29", never raises it, never anchors the cascade, never counts as "✓ verified" (`liveTag`), and never replaces a market read of the last 10 min (`applyLive`). Extension 0.7.3. Tested on a mock page (listings first, market 1.5 s later: one send with both at 2.5 s; no market: listing alone at 6 s).
- Fast read, every condition (Derek, 2026-10-23: "loading on TCGplayer is slow" / "1 tap to grab it all?"): a tap on any condition link also sends `cardcomp-tcg-fast {pid, printing, cond, req}` (ack relay in panel.js / cardcomp.js); `extension/tcgfast.js` `tcgFast` asks TCGplayer's own data services in parallel: product details (SKUs per condition x printing x language) -> market price per SKU (`mpgateway .../pricepoints/marketprice/skus/search`, all conditions in one request), listings of the printing (`mp-search-api .../listings`, 50 cheapest, grouped by condition: cheapest + count), latest sales (`mpapi .../latestsales`, last 25, per condition). ~0.5 s, no page. The app applies every condition (`applyLive` with `fast`; the record keeps last sale `ls`, sales `n`, listed `lc`, cheapest `lo`, shown in the row's hover) and writes one note ("TCGplayer 0.5s: NM $39.05 · LP $18.53 · MP no market · LP last sold $19.50 Oct 12 (2 of the last 25 sales), 2 listed from $29"). The background page still loads (to look at, and as the fallback); its read of a key is ignored for 2 min after a fast read (`FAST_AT`). Undocumented endpoints: on failure the note says so with "copy debug" (`FAST_DEBUG`: errors + the data-service addresses the page itself called, collected by `tcgplayer.js` `apis()` into `chrome.storage.local.tcgApis`). Not verified against the real services from the cloud sandbox (blocked): first live tap tells. A listing-only condition caps at min(cascaded estimate, listing). CardComp's TCGplayer tab only: images except the product photo, fonts, media and ad / analytics domains are blocked (`lightTab`, declarativeNetRequest session rules by tab id, removed when the tab closes). `tcgplayer.js` runs at document_end, reads on DOM changes (MutationObserver, 120 ms debounce) and reports after 0.6 s steady (was 2 ticks of 0.5 s). Extension 0.8.0 (new permission declarativeNetRequest + 3 TCGplayer API hosts). Tested: tcgFast against mocked responses (check script section 4c), the extension loading in real Chromium (rules added / removed), the app flow with mocked replies (all conditions, failure + copy debug, late page read ignored). Japanese products (Derek, 2026-12-10, copy debug on Dragonite Mystery of the Fossils jp:575682: "market: no SKUs for Holofoil (5 SKUs)"): every SKU is Japanese and the read kept English only, so Japanese cards never got a fast read. `tcgPickSkus`: English SKUs of the printing first; none, and all of one language, takes that language (`out.lang`; "Japanese" or id 7), then listings and sales are asked again in it (English products: unchanged, still 4 requests). The purchases export (`tcgSkus`) picks the same way per printing, so Japanese wins get SKUs. Extension 0.9.30; check script 4c. Read on open (Derek, 2026-12-10: "I often click NM / LP / MP just to get updated market prices; pull them as soon as I expand a card, like mobile"): `autoFast(cgEl)` at the end of the open card's grid draw sends the same `cardcomp-tcg-fast` (cond "", `auto:true`) for the grid's product + printing, 0.4 s after it settles, once per printing per 10 min (`FAST_AUTO`; the redraw after the reply and a reopen do not ask again); no background tab. Desktop with the extension only (`WN_EXT`, not `body.phone`: the phone bridge has its own `autoFast`). A failed auto read says "tap a condition to read the page". A tap on a condition still reads everything and opens the page. phone-check section 13.
- Stale condition market (Derek, 2026-10-23, Slugma Deoxys RH: "NM sold 100-200, LP market very low, lowest LP listed very high; LP should relate to NM"): `staleMarket(lv, est)`. A fast read stores the sales it saw (`sv`); when it saw no sale of that condition among the printing's last 25 (or the last is 90+ days old) and the condition's market is 35%+ away from the NM-based estimate (tier, or the cascade from a verified condition above), the row is priced from NM, capped at the cheapest listing of that condition: "≈$79.36 NM" / "≈$60.00 listed", hover names the ignored market. It does not anchor the cascade. A condition with a recent sale keeps its market as read. Page reads and older stored reads carry no `sv` and are trusted as before.
- Cascade (Derek, 2026-10-20: "if I update LP, MP and below should change"): in `condGridHTML` a verified condition sets a factor vs its usual share of NM (verified / tier price), and unverified conditions below it move by the same factor, shown "≈$X" with a small tag naming the source condition (hover explains: "LP sells at 75% of NM vs the usual 60%, x1.25"). No condition is ever priced above the one above it (an unverified one silently). A verified market at or above the condition above it is a thin market and is not used (Charizard 30th CC, 2026-10-23: MP $153.92 over LP $145.60; Gholdengo ex PAR 252, 2026-11-29: LP $28.55 over NM $27.30, so LP and MP were capped at NM and bid the same as NM; Derek: "why are NM and LP the same? happens to multiple cards"; 258 of 1,009 cards with an LP read): the row is priced "≈$X sold" from that condition's last sale when it is under the condition above and at most 30 days old (`INV_SALE_DAYS`; Gholdengo LP $24), else NM x its usual share (with the cascade from above), capped at the condition above; it never anchors the cascade. Detail line "TCG over NM: est. = last sale". pricing-check section 7. Bids, net and the tap snapshot (`data-mkt`) use the cascaded price. The cart still prices from NM x tier.
- Shared products (2026-10, Dark Gyarados 84606): one TCGplayer product can carry several printings (1st Edition Holofoil / Unlimited Holofoil, chosen by `?Printing=`). `pidIndex()` maps a product id to every card + printing; `applyLive` picks the printing named in the URL and stores the ratio against that printing's NM under `pid|printing|cond` (`liveKey`); single-printing products keep `pid|cond`. Old `pid|cond` entries for shared products are ignored (could be either printing). Before: MP $33.82 Unlimited was divided by the 1st Ed NM and showed $11.15, and showed on the 1st Ed MP row too.
- Chinese copy price (Derek, 2026-10-28: "lowest listed with Chinese in the title" -> "check English and JP listings,
  average of the 3 lowest unless there's a big difference, work on mobile" -> "last sold averages too"): TCGplayer has no
  Chinese Pokemon catalog; sellers list Chinese copies on the English or Japanese product, mostly as photo listings
  titled "... Chinese ...". Open card: "中 Chinese copy price" under the TCGplayer link (`zhForCard`, cached 10 min).
  `zhCands`: the card, its other-language twin (same name in the set `EN_TO_JP_NAMES` / `EN_TO_JP` maps to, same rarity
  tier first: SIR = SAR), then same name and tier anywhere, max 8 products. `zhLookup` per product: the 50 cheapest
  listings in any language, again for Chinese languages / photo listings when the first page's counts show any, and the
  latest sales (pages of 25 until 3 Chinese sales or 100 seen); a listing or sale counts when title / description /
  language matches `ZH_RX` (Chinese, 中文, 简体, 繁體, CHN, CN, S-Chinese). `zhSummary`: 3 prices averaged (the 3
  newest sales, the 3 cheapest listings), any more than 1.5x (`ZH_FAR`) from their middle one left out and named. The
  bid ("bid $9", `wholeBid` at the target margin) uses the sales when the newest is under 90 days old, else the
  listings; it copies / sends with `data-zh` (card id) / `data-mkt` (the Chinese estimate) / `data-zhsrc`, so the lot is logged as "中 <name>" at the Chinese price with `card.zh` (Derek, 2026-10-30: phone Chinese wins showed "no card" on the desktop because the bid went out unlabeled); `dashNow` skips `zh` rows (catalog price is the English / Japanese card's). Chinese sellers (Derek, 2026-10-30: "these margins are broken, the market here is English; everything for Dom"): `zhSellers()` (localStorage `cardcomp_zh_sellers`, default `["domvault_card"]`), toggled by "中 Chinese seller" beside the seller filter in the dashboard. Stats, dashboard and buyer tags read rows through `viewLots()`: a card from a Chinese seller without `zh` counts as unpriced (`zhWait`, "N waiting for a Chinese price"). `zhReprice(seller)` (desktop, needs the extension for TCGplayer) looks up each such lot's Chinese price (`zhCandsOne` + `zhLookup` + `zhPick`, played conditions by the tier ratio), updates the local row and patches the log row one at a time (`cardcomp-log-edit` patch `{n:"中 …", market, condMarket, zh:"sold"|"listed"|"none", zhAt}`, waiting for each ack). It runs when the dashboard opens with lots waiting, when the toggle goes on, and 3 s after a lot from a Chinese seller is recorded; after a failed lookup it waits 10 min. `zh:"none"` = no Chinese sale or listing found, left unpriced.
  Rows under it: the 3 newest sales and 3 cheapest listings with titles and products. Break-even beside the bid (Derek, 2026-10-29: "same UI, so I can see breakeven and work out my profit"): desktop "bid $9 b/e $10.03"; the phone's picked card shows the Chinese bids as the condition pills (`zhPills` in bridge.js: 中 SOLD / 中 LISTED, each bid / mkt / b/e, the one the price uses first and solid, the other dashed and tappable too), above one line each of the prices they come from. Transport (`tcgPost`): the
  extension on desktop (`cardcomp-tcg-post`, relay `tcgPostRelay` in tcgfast.js, only those two TCGplayer addresses;
  extension 0.9.3); in the phone app the bridge relays it through the app (`cardcomp-tcg-post` -> `Android.http`, same two addresses; no proxy needed) and the small card shows the price line with its bid (`.pzh` in `#phonealert`, mirrored from `#automsg .zhauto`); in a plain phone browser the proxy address in settings ("Chinese copy prices on the phone", a Cloudflare Worker,
  `tools/tcg-proxy-worker.js`, setup steps at its top), else a direct request, which works only if TCGplayer allows
  this site (unknown; the cloud sandbox cannot reach TCGplayer). Field names of listings / sales are unverified: "copy
  debug" gives what each product returned (row counts, language / listing type counts, field names). Tested with mocked
  replies in section 6 of the check script, the worker with a mocked fetch, rendered at 660 / 380.
  Card number (Derek, 2026-11-02, Mimikyu VMAX 078/063: the comps were "#CHINESE# Mimikyu VMAX cs4.5C 025/063", $4.75
  regular holos of the same Chinese set, and they outvoted the real $59.99 sale and listing; then "card numbers in Chinese
  vary from JP and EN pretty commonly"): with a reading's number and total (`ZH_LAST.num` / `total`), a title is left out
  only when it carries the read card's set total but another number that is not the opened card's or its twin's own
  number (`zhNum`, `zhOtherCard`: 025/063 vs read 078/063 goes; 069/172, 077/184, TG17/TG30 stay), named on one line
  ("3 left out: another card of the same Chinese set (025/063)"); the sales scan keeps going until 3 kept sales. No
  reading, nothing is filtered. `zhSummary(hits, lead)`: two prices more than 1.5x apart keep the opened card's own
  product's (its $59.99 over a $9.99 on the Japanese twin); three keep the median rule.
  Falling prices (Derek, 2026-11-13: "Chinese prices are not reacting fast enough to recent sales; 30th is going down
  fast, I need to bid lower"): the sales price was a plain average of the 3 newest Chinese sales, however old (up to 90
  days), and listings never pulled it down. `zhPick` now keeps only sales within 14 days of the newest (`ZH_RECENT_DAYS`;
  "N older sales left out"), `zhSummary(hits, lead, true)` weights them 3 / 2 / 1 newest first, and when the listings
  estimate is under the sales one the sales price is capped at it (`sold.capped`, `sold.raw`; desktop "(sales $40.17,
  capped at the listings: asks are lower, price falling)", phone "capped at listed $X"). Sales $30 (1 d) / $34 (4 d) / $45
  (21 d) now price $31.33, was $36.33. Every reader of `pk.sold.est` (desktop, phone pills, the Chinese seller reprice)
  gets the new price. Check script: "Chinese falling prices".
  Twins across naming (Derek, 2026-11-13: "no recent sales for Chinese Gengar Prime 30th, but I sold some myself"): the
  English 30th Classic Collection card is "Gengar", its Japanese twin "Gengar Prime" (M6a #150, rarity "Classic
  Collection"), and the 30th Classic Collection / Celebrations sets had no Japanese set in the maps, so the lookup asked
  only one product. Now: `ZH_TWIN_SETS` (Chinese lookup only, search maps untouched): 30th Classic Collection -> M6a,
  Celebrations -> S8a / s8a-G, Celebrations Classic Collection -> s8a-P (the 25th promo pack); `zhBase` folds
  punctuation (& -> and, δ -> delta species, ★ -> star, ' . - dropped: "Genesect-EX" = "Genesect EX", "Palkia LV.X" =
  "Palkia LVX"); `zhNameRel` lets one name be the other plus label words only (prime / supporter / top / bottom / legend /
  star: "N" / "N Supporter", "Darkrai & Cresselia LEGEND" / "... Legend Top"), so "Pikachu & Zekrom-GX" never pairs with
  a plain Pikachu; `zhTierOK`: Classic Collection reprints (`zhCC`: Japanese rarity "Classic Collection" or s8a-P, English
  set "... Classic Collection") pair only with each other, at any tier. 30th Classic Collection: 25 of 30 now have their
  Japanese twin (5 have no Japanese Classic Collection copy in the catalog), Celebrations Classic Collection 20 of 20;
  only 4 English cards anywhere pair by label words, all right. Check script: "Chinese twins".
  Rarity across languages (Derek, 2026-12-11: "english to japanese matching isn't working that well"): the pairing
  compared rarity words, and the two languages use them differently (English full art "Ultra Rare" / "Rare Ultra" =
  Japanese "Super Rare"; Japanese gold "Ultra Rare" = English "Hyper Rare" / "Rare Secret"; English "Rare Holo V" / GX =
  Japanese "Double Rare"; VMAX / VSTAR = "Triple Rare"; rainbow "Rare Rainbow" = "Hyper Rare"), so Mega Lucario ex #160
  (full art) opened the Japanese gold #92 and Lugia V #138 the Japanese full arts. `twinClass` puts both on one scale
  (sar / ar / csr / chr / ssr / shiny / prism / gold / rainbow / sr / rrr / rr / x; the Trainer Gallery, Galarian Gallery
  and Shiny Vault subsets take theirs from the set name), `zhTierOK` uses it across languages, and `twinOrder` pairs
  several twins of one name and class in printed order (the Nth of the English set with the Nth of the Japanese). Checked
  on card pictures (TCGplayer photos, imgmatch.js, a pair counts when one Japanese picture is clearly the closest): English
  -> Japanese right on 368 of 637 cards (2016+, $5+) before, 614 after (none 143 -> 21); Japanese -> English 616 of 653.
  The misses left are off by one in printed order (an alternate art the other set numbers first). Feeds the EN / JP
  buttons, the phone's language button and the Chinese / Korean lookups (all go through `zhCandsOne`).
  English / Japanese market beside it (Derek, 2026-11-02: "show mkt for JP and EN when showing CN, so I can catch CN priced
  higher than JP, a signal the CN price is wrong"): `zhRefHTML(res, est)` on desktop and in the phone's picked-card view
  ("EN $12.90 · JP $6.71"), the looked-up card and its twin (`res.ids`) at their top printing's market (`bestMarket`);
  the Chinese estimate above JP (or above EN with no JP) turns it red: "⚠ CN $59.99 above JP: check the comps".
  Korean copies (Derek, 2026-12-01: "let's also add korean"): the same lookup with another word list, `zhLookup(cands, fl)`
  with `fl` "zh" | "ko" (`FL`: `ZH_RX` / `KO_RX` korean, 한국어, 한국판, 한글, KOR; labels, tag 中 / 한, KR in the EN / JP line);
  `ZH_CACHE` keys `zhKey(id, fl)` (Chinese keeps the bare id). The card-number filter is Chinese only (it needs a Chinese
  read). A Korean bid logs "한 <name>" with `card.fl:"ko"` and is priced like a Chinese copy (regular channel, no era).
  Open card (desktop, Derek: "on mobile we can cycle EN, JP, Chinese; bring that onto the browser"): a row of buttons EN / JP /
  中 Chinese / 한 Korean (`langRowHTML`, `langWire`) in place of the old "中 Chinese copy price" button: EN / JP open the
  card's twin (`langTwins` = the `zhCandsOne` pairing), first in the results (`langShow`), greyed when there is none; 中 / 한
  show that copy price under it, a second tap goes back. One button per stop since the browser has the room.
- Your bid: the open card has a `your bid $ −1 [ ] +1 send` row between the bid table and the grid. Starts at the NM margin bid, then `copyAmt` writes every tapped bid into it (so +1 steps from the last tap); Enter or send runs `copyAmt` on the value, so overrides (14 said, going 15) reach Whatnot the same way.
- Bid by target profit (Derek, 2026-10-22: "$10-20 profit on a high-value card is worth it, but I have to type it" -> "bid by target profit, not margin; one tap into Whatnot"): under the your-bid row, profit buttons that step UP from the recommended max (bid = floor(netProceeds(listSale(mkt)) - $N), never below the recommended bid). Which profits (`profitSteps`, Derek 2026-10-23: "a $15 card won't give $5 profit; relative to the max bid from settings, this is for bidding up"): round dollars (`PROFIT_NICE` 1/2/3/5/10/15/20/30/50/...) at or under what the recommended bid nets, down to ~3% of the condition's market, biggest first, up to 4; a cheap card whose recommended bid nets ~$1 gets "+$1" only, or nothing when $1 would bid lower. Gardevoir ex Sandstorm $285 (rec $214, nets $33): +$30 -> $217 / +$20 -> $227 / +$15 -> $232 / +$10 -> $237; Dragonair Base Set 2 $15 (rec $11): +$1 -> $11. One tap sends like a grid tap (`copyAmt`, `data-cond` / `data-mkt` so the lot logs that card and condition) and fills the box. They price the condition last tapped on this card, else NM, from the grid row's `data-mkt` (verified / cascaded prices count). Green = the current bid, gold edge = above the recommended max. Each button's bid = floor(np - $N + 1e-6) (the epsilon: 17.00 - 1 must give $16, not $15) and its label is the profit it really nets ("+$1.00 -> $16", "+$30.11 -> $217"); only bids strictly above what the grid sends, deduped (Okidogi ex 2026-10-23: "+$1 -> $15" sat on the $15 recommended bid that nets $2). Rebuilt only when the prices change (`dataset.sig`) so the "Whatnot $X ✓" flash survives. Beside send: the net at the box's bid ("NM +$33.11 15%"). Steps grow with the bid: 1 under $40, 5 under $200, 10 above. The box follows a printing switch until Derek taps, types or steps (`dataset.auto`); before, it kept the first printing's bid. Checked: "+$10" sends $237 logged NM; LP row -> LP buttons, "+$5" sends $143 logged as LP.
- Background click-outs (Derek, 2026-10: focus must stay on the stream): with the extension present, a capture-phase click handler in index.html turns any plain left click on a `https://www.tcgplayer.com/product/` link into `cardcomp-open-bg`; `bg.js` opens it with `active:false` and reuses one CardComp-owned tab (id in `chrome.storage.session`), so tabs do not pile up. Modifier keys / middle click and the no-extension phone open links normally. The open card says "reading LP on TCGplayer in a background tab…" until the read lands.
- Feedback: no tab switching (removed 2026-10: the auto-return fired when Derek tabbed over to TCGplayer himself, since a background page often first renders and reads when it becomes visible, so he could not look at it). `tcgplayer.js` still sends `first:true` but nothing acts on it; `none:true` after 8 s with nothing read shows a line under the grid (`liveNote`) so Derek knows the reader missed. The app polls `cardcomp-status` every 4 s once the extension says hello and paints `#wnstat` (`Whatnot ✓ · store ✓`). Verified rows: market price gold ≤ 7d; collapsed row tag line gets `✓ verified 3d` (`liveTag`, tag line only, never the bid column). The side panel keeps the cart column: Derek uses the cart for multi-card lots.
- Real layout (screenshots 2026-10, quagstradingco): lot row = title "$1 START SINGLES 🔥 #76" / seller line "Near Mint · Card" / "1 Bid" / "Shipping is $0.78 + Taxes" with a price column "$1" + "00:07" or "Sold"; above it "darks_tcg" + "is Winning!" or "daybreakfm" + "won!" (separate leaves); a "darks_tcg won the auction!" popup; below "Bid: $2" / "Custom" or "Awaiting next item". Titles start with "$", so only a bare "$1" outside a button is the price, and the lot row is the smallest ancestor of "N Bid" holding one. Text leaves have no size floor (short names like "kal", the viewer count "32"); usernames must have no spaces. The second line gives `sellerCond` (NM/LP/...). Win = "Sold" in the row or "X won!"; mine when X equals the username saved in extension Options (`wnUser`). A win shows "You won" mid-video plus "rewired won!" bottom left (Derek is `rewired`); seeing both at once learns `wnUser` automatically if it is empty. Custom bid is a modal: lot title, "1 Available • Near Mint · Card", quick buttons $2-$5, "Enter Max Bid" input, "Enter an amount of $2 or more", "Set Max Bid $N". If the sent max is under the live lot's next bid ("Bid: $N"), Custom is not opened at all (Derek, 2026-10); if Whatnot's modal then says "Enter an amount of $N or more", the toast says "Pass". Either way the chip reads "under next $N" in red, "your bid" is set to $N, and the strip shows "priced out: next bid $N [bid $N] +$0.73 at $N" (net at that price); the nudge button (`data-keep`) keeps the card label. "Max bid added $13" (Whatnot's button after a max is set) is read as `placedMax`, so a max edited by hand in Whatnot is still logged right; the strip shows "max set $13". Cart: the bar at the bottom carries a "bid $N" button (`#cartsend`) so a multi-card bid is one tap without opening the list.
- Stream stats (`#lotstats`, "stats" in the strip): every finished lot is also a slim row in localStorage `cardcomp_lots` (120 days, 4000 rows; `recordLotStat`): seller, final, winner, me, card, cond, condition market `m`, `np` (net proceeds if listed at m), my max `mx`, `placedMax`. `lotStats(seller, scope)`: scope "this stream" = back from the latest lot while gaps < 45 min, or "all time". Shows a verdict (soft / even / hot = median sale % of market vs median of my max %, ±5 pts, needs 5 labeled lots; icon + label), four tiles (selling at %, you win at % + lose at %, your margin on wins vs target, left on table = profitable lots you lost: under your max vs past it), a dot strip (each labeled lot at sale % of market; wins filled #33a876, bid-and-lost filled #6b7685, others hollow; gold line at your usual max; validated with the dataviz palette script on #14181d: lightness, CVD and normal-vision pass, the gray is de-emphasis by design), and a table of the last 12 labeled lots. Desktop browser only (the phone sees no lots). Rendered at 660px and 380px in headless Chromium. `iLed` from the same username. Tested in headless Chromium against a mock of that layout (scratch test, not in repo). Wide window layout adds a left Shop panel with its own "$1 START SINGLES" / "$1" / "0 bids" / "Qty. 115" / "Pre-bid" tile before the video in the DOM, so every "N bids" candidate is scored (shipping line +3, timer or Sold +3, Qty./Pre-bid -6) and the live row wins; shop-only means no lot. Chat (`readChat`) is rooted at the "Say something" input; rows are username + "joined 👋" (join) or username + message (chat). Joins count once per user per 5 min (the list re-renders), leads once per lead change; room snapshot carries leads / joins / chats / min since first seen / ago since last seen. The chat panel's "Watching" tab likely lists the whole audience; not read yet (needs a screenshot of it open). Sub-$1 max bids floor to 0: nothing is copied or sent ("under $1"), the tap still labels the lot. Lots with no tap are labeled with the last card opened since the previous lot ended (`LAST_VIEW`, `label:"view"`, condition from the seller line); taps carry `label:"tap"`. The strip says what the lot will be logged as ("logging: Jynx NM (viewed)" / "not labeled").
- Stale-label guard (zenzoogie, 2026-10: a Numel tap labeled 4-5 later lots): the row is read with `ownTexts` (every element with its own text, not only childless leaves) because "Card on Screen (NO REFUNDS) #87" sits beside an icon element and was invisible, so no title meant no lot object, no lot-end, and `LOT_START` never moved. Now a lot exists without a title (key keeps the current lot's title, else "(untitled lot)" when a price or bid count shows; rollover rules and "Sold" end it). Icon-only text ("💀" timer) is never a title or condition line. App side: taps and opened cards expire after `LABEL_MAX_MS` (5 min), and a "Sold" seen in `cardcomp-lot` with no `cardcomp-lot-end` within 1.5 s moves `LOT_START` itself. Tested on mocks with and without a readable title.
- Clear logged data: stats panel footer "Clear logged lots: last hour / today / everything" (`clearLots`). Confirms, removes rows with `at >= cutoff` from localStorage `cardcomp_lots`, drops `LAST_TAP` / `LAST_VIEW` / taps and moves `LOT_START`, then posts `cardcomp-log-prune {since}`; `store.js` `pruneLog` drops queued rows, rewrites day files in the private log repo that keep older rows, deletes files left empty, and replies with rows / files removed. `live.json` (verified prices) is never touched. Tested against a fake GitHub contents API and in the real app.
- One-off removal (Derek, 2026-10): tap a stats table row to reveal "✕ remove" (no clutter otherwise, `LOT_PICK`); tapping it drops that lot from localStorage and posts `cardcomp-log-prune {since: at, before: at+1}` so the matching log row goes too. Tap the row again to hide it.
- Windows (Derek, 2026-10-20: two Chrome windows, each a stream + side panel; a read now in one filled the other): every CardComp copy pairs with the Whatnot tab in its own window. `bg.js` `toApps(msg, srcTab)` tags messages from a tab with `win` + `primary` (that window holds the stream used last); side panels drop other windows' messages (`panel.js` `mine`: own window, or primary when its window has no Whatnot tab), CardComp tabs are filtered in `bg.js`. Panels send `win` with every message (content scripts have `sender.tab`); bids, read now, copy debug and click-outs go to that window's Whatnot / TCGplayer tab (`wnFor`, one reused TCGplayer tab per window), else the main stream. State / config / hello stay broadcast. One window: unchanged. Tested with a vm harness of three windows (scratch). Leak fixed 2026-10-23 (Derek: the other window's $15 lot and bid showed in this panel): a content script's `chrome.runtime.sendMessage` reaches every extension page, side panels included, untagged, and `mine` let untagged messages through; panels now drop any message with `sender.tab` (only the background relay counts), which also ends every lot message arriving twice. Extension 0.8.2; check script 4d.
- One path to the extension: every app message goes through `extPost` (parent when framed in the side panel, else this window), never both, so a bid or log row cannot be sent twice.
- Log audit (2026-10-16, read from `cardcomp-data`): rows were written 2-4 times (two CardComp copies open: side panel + a CardComp tab, each logging, plus the old two-route posting), seller was "rewired" (the first `/user/` link is Derek's header avatar), winner was "Entries" (giveaway widget text before a name that sits in a mixed element with its avatar), finals were null (price inside a `role=button` lot row was excluded), and "Near Mint ∙ Card" uses U+2219 so the condition never parsed. Fixes: the page-wide pass uses `ownTexts`; a name only pairs with "is Winning!" / "won!" when `near()` (shared ancestor within 4 levels) and `userLike` (has a letter, not a widget word in `NOT_NAME`); seller = name beside the "Follow" button, never Derek; only real `<button>`s are excluded for prices and titles; title fallback looks 1-2 levels above the row for multi-word lines; condition splits on `·∙•|`; `store.js` `mergeRows` keeps one row per lot (`seller|startedAt|at`, prefers the copy with a card), also when rewriting the day file; app stats rows dedupe on the same key. "copy debug" appears in the strip when no title is read: the Whatnot tab returns the lot row's stripped HTML plus the text the reader saw, copied to the clipboard for Derek to paste.
- Late taps (Derek, 2026-10: a tap a second after "Sold" was him reacting to the card that sold): the app's lot-end handler waits `LATE_TAP_MS` (2.5 s) before `finishLot`, and the next lot's tap window (`LOT_START`) opens after it. The label comes from the last tap in `TAPS_THIS_LOT` inside [from, sold + 2.5 s] (each tap stores a full card snapshot), marked `card.late`; the card opened for that late tap is not offered for the next lot. Opened cards have their own window (`LOT_VIEW_START`, no grace): opening a card right after "Sold" is looking up the next card. The strip says "late tap: counted for the card that just sold". `whatnot.js` reads the page fresh when a bid arrives and, if the lot is sold or "Awaiting next item", enters nothing and arms nothing (the armed fallback would have put the old card's bid in the next lot's box); the chip says "lot sold, not sent". "✕ clear" on the strip's logging line drops the queued card for the current slot.
- Stream stats is a bottom sheet (`#lotstats` fixed, max 75vh, ✕ / Esc / "hide stats" to close) so it never pushes the results down; at 1120px+ wide (Derek drags the side panel wide) it is a 430px right column instead and `body.lsopen` moves the app and cart left of it, so stats stay open beside search; the strip's "stats" link carries the room read for this stream ("stats · hot 77%", `refreshVerdict`, cached per seller, refreshed when a lot is recorded).
- Haul (Derek, 2026-10: "how much am I winning this stream / today"): `haul(rows)` = wins, spent, market of labeled wins, net if listed at market (`np - f`), margin on priced spend; wins without a card count toward spent only and the UI says so. Strip shows this stream ("won 3 · $23 · +$1.60", cached in `VERDICT.haul`, refreshed at the top of `paintLot` when the seller changes and after each recorded lot). The sheet does not repeat it (Derek: too much space). The table lists labeled lots plus every win (even without a card); your wins are a green-tinted row with a left bar and a "✓ you" badge.
- Shipping per win (Derek, 2026-10-23: "capture shipping on wins in a stream; more wins spread it around"): Whatnot's "Shipping is $X" line is personal, what this lot adds for you in this show. From the log: $4.47 on the first win then FREE (gametower); $0.78 envelope then $3.69 when it outgrows it (0.78 + 3.69 = 4.47, zenzoogie / domvault); weight steps after that (pullsafaritcg 40 wins: $7.75). So `shipAlloc()`: per stream (seller, gaps < 45 min) shipping = sum of `sh` on your wins (blank on a win = $0: before extension 0.9.1 "FREE" did not parse), split evenly over that stream's wins; `shipOf(r)` = the share. Used by `haul` (strip "won 6 · $41 + $4.47 ship · +$13.45", net and margin after shipping), the stats table (sold "+0.74 ship", net after it), dashboard "After shipping" tile (sum of shares over 18 streams = $60.80 on the first 1,001 lots) and "Your wins" ("$11 + $1.49 ship", hover: stream total / wins). `whatnot.js` now reads "Shipping is FREE" as 0; the live strip says "ship free". Taxes are not shown by Whatnot, not captured. The per-lot `ship` stays on each log row for the sourcing tracker.
- Leaderboard (Derek, 2026-10-23: "how much everyone has spent and their net"): `leaderHTML(S.rows)` under the stats sheet's lot table, over its scope (this stream / all time): per buyer (winner `w`, "you" for your wins) lots won, spent, net = sum of (np - f) over wins with a known card (what those wins net if resold at market, same fees as yours; yours also minus your shipping share), "3/5" when only some wins are priced; sharp / whale / rival tag beside the name; top 10 by spent, you always shown. `.lslead` rows are not tappable (the lot table's row actions use `.lstab:not(.lslead)`), and the phone rule that hides the lot table's 4th column skips it. Real log, pullsafaritcg: you 40 won / $110 / +$155.07 (30/40), mysterycabinet (sharp) 14 / $21 / +$2.11. Coupons (Derek, 2026-10-31: "sometimes I use coupons, it should register in the log"): a win's cost is `costOf(r)` = price minus its coupon (`cp`, from the log row's `coupon`); used everywhere money is summed (haul, stream stats net / margin, dashboard spent / net / best-worst / streamers / by day / charts, leaderboard, lot table), while room stats (sale % of market, buy %) stay on the price. Typed per win: "+ coupon" in the stats table row actions and on dashboard "Your wins" (`askCoupon` / `setLotCoupon`; up to that win's price; an order-wide coupon goes on one win of that stream with a card, since on a win without a card it lowers spent but not net; `storeLotRows` keeps `cp` from either copy), saved with `cardcomp-log-edit {key, rowPatch:{coupon}}` (`store.js` `editLog` 5th arg patches the row, not the card; `mergeRows` / `mergeAcross` keep a coupon from either copy). Extension 0.9.4. Not auto-read yet: no saved Whatnot screen has shown the coupon switch (11 Custom sheet dumps show only Max Bid; "$5 Off Next Purchase" is a seller's lot label); the phone reader now saves a screen dump whenever "coupon" / "promo code" / "discount" shows, to build the auto-read from. Others' shipping (Derek, 2026-10-31: "apply our shipping assumptions to others so the leaderboard feels fair"): `shipModel()` takes, per stream, the shipping each of your wins added in order (undercovercardzz: $0.78, 0, 0, 0, +$0.31, +$6.66, then free) and charges every other buyer that schedule over their own wins in that stream, split evenly (`shipOfBuyer`; 6 wins there = $7.75 = $1.29 a win, 31 wins = $0.25 a win); a stream you won nothing in charges its first-win shipping (the `sh` the lots showed you) once, one with none seen the median first-win charge ($0.78). Taken off their net on known-card wins, like yours; the net's hover names the amount.
- Wide window cart: `#cart` has an inline `right:0`, so `body.lsopen #cart{right:430px}` needs `!important` (without it the cart bar and its bid button slid under the stats column).
- Dashboard (Derek, 2026-10: daily buys, biggest wins / losses, margin, net, which streamers perform best): a full page over the app (`#dash`, `dashOpen` / `paintDash`), opened from "dashboard" in the stats sheet header, the "▤ dashboard" button beside settings in the header (`#dashbtn`; Derek, 2026-11-04: "a way to the dashboard without loading up whatnot.com", since the stats sheet only shows with a live lot) (hidden on phones: `body.phone` and under 600 px; Derek, 2026-11-04: "it's getting in the way"), or in its own tab at `cardcomp/#dash` (Esc / ✕ close). Same rows as the stats sheet (`lotRow` now also keeps `id`, `pr` printing, `sh` shipping), so it fills in after the log sync. Period today / 7 / 30 days / all; tap a streamer to filter. Tiles: won + spent (wins without a card called out), net if listed (`np - f`) and margin vs target, after shipping (one charge per seller per stream, estimated), bought at % of market vs rooms sold at, worth today (catalog price at the bought printing and condition, no extra data.json fetch). Best / worst ("thinnest" when none lost money) buys, a streamer table (net first; sellers with no wins and under 5 lots fold into one line), by day, habits (paid over the CardComp max, lost under your max, profitable lots passed on: lots that sold under 40% of market are left out as likely another printing, wins without a card, softest hours). Rendered with the real 2026-10-16 log at 1280 / 660 / 380 px.
- Sourcing time (Derek, 2026-11-06: "track time spent bidding, phone and desktop, for my hourly rate of profit"): worked out from the lots both readers already log, no timer to start. `sourcing(rows)`: each lot on screen from its start to its end (at most 15 min), gaps under 10 min joined (a seller's break, hopping to the next stream), counted only within 2 min of your own action (`lotAct`: a scan you pressed, read now or the phone scan, at the time of the reading (its `at` on the log row), else the lot start; a bid tap, a card opened, a lead incl. the phone's "me" in `hist`, a win). Derek, 2026-11-06: "active if I'm scanning or bidding, just watching is inactive": scans added, window 10 -> 5 min; then "no action within 2 min, I'm inactive": 2 min. The reading is attached before the stats row is stored, so live rows see the scan. `lotRow` keeps `st` (lot start) and `ac` (last action); rows without `ac` (stored before) count as an action at their end; the phone / desktop fold keeps the earliest start and latest action. Real log 2026-10-16 to 11-06: 40.6 h with lots on screen, 34.2 h counted, +$31.24/hr net (39.2 h at 10 min, 38.2 h at 5 min). Dashboard: "Time sourcing" tile (net per hour, sittings, idle left out), Time and $/hr columns in Streamers (time hidden under 900 px) and By day; strip haul "· 1h 12m $18/hr" for this stream. No rate under 15 min (`perHr`). Two streams at once count once in the totals and in full for each streamer. Time outside a stream (listing, packing, searching with no lot on screen) is not counted. Header timer (Derek, 2026-11-06: "an active timer for time spent today and this week, main page, browser only"): `#srctimer` left of the dashboard button, "● today 36m · week 10h 54m", week from Monday, repainted every 10 s and when a lot is recorded (`paintSrcTimer`); the lot on screen counts before it ends (`liveSrcRow`: from its start to now while lot messages arrived in the last 10 min, active at the last bid tap / card opened / scan `window.LAST_SCAN_AT`, or now while you lead); dot green = active now. Tap opens the dashboard on today. Hidden on phones (`body.phone`, under 600 px). Two lines with net per hour (Derek, 2026-11-06: "hourly profit rate next to daily and week, based on forecasted net"): "● today 36m +$70/hr" / "week 10h 55m +$45/hr", net = `haul(viewLots())` over the period (wins at market after fees, coupons, shipping; likely another printing left out, same as the dashboard), none under 15 min. Header right is one flex row `#hdrR` (timer, stats, dashboard, settings); `fitHdr` turns the button labels off (`.tight`, icons only) when the row would reach the title (measured, not a breakpoint); desktop h1 gets 8 px below it, since the sticky search row clipped the buttons' bottoms. Stats moved to the header (same day): `#statsbtn` ("▥ stats hot", gold edge while open, the room read in its color, % in the hover; `paintStatsBtn`); the strip's stats link is only rendered on phones (`body.phone` or 600 px and under), where the header buttons hide. Rendered at 1280 / 660 / 641 / 640 / 601 / 380 and in the phone app frame with a forced worst-case timer text, no overlap.
- Dashboard charts (Derek, 2026-10-20: "daily charts for $ spent, $ net, whatever gives the most insight"): `dashDaily` draws three small multiples on one day axis under the tiles (first day with lots in the period to today, empty days kept, last 60): spent (gray columns), net if listed (diverging from $0: blue gain #3987e5, red loss #e66767, the dataviz diverging pair validated on #14181d, CVD dE 19.2; green/red failed at 4.7), running net (2px line, 10% wash, end value). Hover / focus a day: one tooltip with lots, won, spent, net, margin, running net; the By day table is the table view. Under it the stats sheet's dot strip (`lotDotStrip`) over the period ("Where lots sell", your usual max line). Rendered with the real log at 1280 / 660 / 380.
- Audit 2026-10-31 (stats, check script): likely another printing (`likelyOther`: sold under 40% of the labeled market, or an opened-only win with a Whatnot max under half the margin bid) counts in spent only, never net / margin / best buys / worth today, and is named on one line (`offLine`: "17 wins left out of net: under 40% of market, likely another printing ($161 paid): Vaporeon ex $26, ..."), tagged in Your wins, "?" in the lot table; same in the stats sheet, strip haul and leaderboard (all buyers); left on table and lost under your max use the same 40% rule. 7-day net was $876 at 88% ($677 from 17 such wins), now $156 at 18%. Tapped wins are trusted (Derek, 2026-11-08, savage4cards: "a lot of cards win for way under market, a lot of $1 wins for real"): your win whose card came from a tap or was picked later (`fixed`) is never likely another printing, since you bid on that card and won it; 94 of the log's 122 wins under 40% were taps (savage4cards: net +$79 on 42 wins -> +$302 on 89). Opened-only wins (`view`, the $26 Vaporeon) and lots others won keep the rule. One net everywhere: `winNetOf(r)` = np - costOf - shipOf, margin = net / (cost + ship); "Net if listed" absorbed the "After shipping" tile. "This stream" is empty when the seller's newest lot is 45+ min old. 7 / 30 days start at local midnight 6 / 29 days back. Worth today: `lotRow` keeps `nm` (card.market at buy) and `dashNow` = m x NM today / nm (it used to compare a verified condition price with NM x tier). Rival = sold above your max (pm, else mx). Buyer names under 3 characters are ignored; removeLot / clearLots reset BUYERS. `loadLots` is memoized on the raw localStorage string and returns a shared array (copy before sorting in place, setItem after changing a row); streams, shipping and the shipping model are cached on it: dashboard paint 2.8-5.8 s -> 30-75 ms.
- Taps carry their lot (pullsafaritcg 2026-10-20: fast back-to-back lots, bids tapped from the tiles before the timer; wins logged with a max set but no tap, the safety net still wiped them on a stray "Sold"): `whatnot.js` sends `lotStart` (the lot's startedAt) in every `cardcomp-lot`; `tapLot()` tags each tap at tap time with the live lot, the lot that sold if within `LATE_TAP_MS` of its end, else `"next"`. `finishLot` takes taps tagged for that lot plus `"next"` taps since the previous logged lot (`LAST_REAL_TO`); the safety net and empty lot-ends never drop tagged taps. Untagged taps (older extension) keep the time-window rules.
- Card after the fact (Derek, 2026-10-20: wins where no card was registered): "+ card" on a win without a card (dashboard section "Wins without a card", or the stats table row reveal) starts pick mode (`pickFor`): a sticky `#pickbar` says which win, Derek searches as usual, an opened card shows a "use for your $N win" row of conditions (`addPickRow`, uses the selected printing chip, else `topPrint`), and a tap (`assignPick`) labels the lot `fixed` at today's price in localStorage and posts `cardcomp-log-edit {key:{seller,startedAt,at}, card}`; `store.js` `editLog` rewrites that row in the lot's day file (or the next day's: files are named by flush date) and acks "saved to your log ✓". Scan suggestion (Derek, 2026-12-01: a phone session where 45 of 157 no-card wins since
  Nov 1 had a scan; "yeah let's add that"): a win with no card but a scan Derek pressed keeps the scan's suggested card on its
  stats row (`lotRow` `sg`: id, name, printing, the lot's seller condition); "Your wins" and the stats table row offer "use
  Umbreon ex?" (`scanCard`, `useScan`: `pickOf` + `assignPick` at that condition, else NM, and the printing seen, else the top
  one). Offered, never applied by itself: scans are often unsure (Eevee read as Stormfront, matched to Majestic Dawn).
- Buyers (Derek, 2026-10-20: "who's sharp, alert me when sharp buyers are in a stream"): `buyerProfiles()` from the stats rows (winner `w`, final, condition market, your max): wins, known-card wins, median price as a share of market, lots they took from a max you set. Tags need `BUYER_MIN` (3) known-card wins: sharp = median <= 85% of market, whale = >= 105%, rival = beat your max 3+ times. Presence (`roomSee`, `ROOM`): the room list each lot end carries (`rec.room`, seen in the last 30 min) plus the live leader; reset when the seller changes. Strip: "⚠ sharp buyer leads: X" when a tagged buyer leads, "here: sharp 2 · rival 1" (names and numbers in the hover text). Stats sheet: "In this stream: ..." line. Dashboard: Buyers table (tagged first). First real run (552 lots): 11 tagged, all from single sellers; thresholds will want a re-look once a few buyers show up across sellers. The full record (winner, every lead change, room) stays in the private log for later analysis.
- Change card / condition (Derek, 2026-10-23: "change a card in the log, also change condition"): tapping any stats table row (wins and lost lots) opens an action line under it: condition chips NM-DMG (`setLotCond`), "change card" / "+ card" (pick mode, now for any lot: "the $15 lot"), "✕ remove". Dashboard "Your wins" shows the condition as a dropdown. A condition change moves the condition market by the tier ratio from the price it had when the lot sold (today's catalog when the old condition is unknown), and posts `cardcomp-log-edit {key, patch:{cond, condMarket, condFixedAt}}`; `store.js` `editLog` merges a patch into the card already on the row, so max bid and tap time stay. Extension 0.8.1+ (0.8.0 answers "bad request"; the bar then says to reload the extension). Only single cards found in the catalog, not sealed or cart lots.
- Purchases export (Derek, 2026-11-03: costs into the Pull Sheet's Locations tab, "rather no cost than a wrong one"): dashboard "export purchases" downloads every win (`loadLots` rows with `me`) as `CardComp purchases YYYY-MM-DD.csv`: Key (`seller|startedAt|at`), Won (local date), Won At (ISO), Seller, Card, Number, Set, Language, Printing, Condition, Label, Price, Coupon, Cost (`costOf`), Ship Share (`shipOf`), Product ID, SKU (the logged condition's), SKUs (printing) ("NM:123 LP:124 ..."), Flag (no card / cart lot / likely another printing / opened only), Card ID. Then Market at buy (the condition price the bid was worked out from, `m`; blank for cart lots) and NM market at buy (`nm`), added last (2026-11-13, Derek: "record what the market was at the time of purchase") so the Pull Sheet's column reads stay put. TCGCSV has no SKUs, so the export asks the extension (`cardcomp-tcg-skus {req, pids}` -> `tcgSkus` in tcgfast.js: product details per product id, 4 at a time, English SKUs `{s, c, p}`; ack relay in panel.js / cardcomp.js; extension 0.9.6) and caches them per product in localStorage `cardcomp_skus`. `skusFor(list, printing)` keeps the printing's SKUs (folded prefixes Shadowless / Master Ball / Poke Ball stripped, since `pid` is that printing's own product); a blank printing only when the product has one printing. Product id: the snapshot's `pid` (logged since 2026-11-03, `cardSnap`) else the catalog's `px[pr].p` / `pid`. `lotRow` keeps `nu` / `se` / `pid` / `la` / `mu` for it. No extension: the export works, SKU columns empty. Harness-tested on the real log (408 wins, mocked SKUs); the real details reply's SKU fields are the ones `tcgFast` already reads.
- Cart lots in tracking (Derek, 2026-11-16: "can multi card wins include the cards in the cart in tracking?"): the log already kept every card of a cart lot (`card.multi`, `card.cards`), but the stats row kept only the count, so the stats sheet, dashboard and export said "3 cards". `lotRow` now keeps `cs` (per card: name, condition, condition market, NM then, id, printing, number, set, product id, language) and names the lot by its cards (`cartName`: "Frigibax + Baxcalibur + Arctibax", the same card twice "Muk x2"; the cart tap's `card.n` too, so the strip's logging line and new log rows carry it). Worth today sums the cards (`dashNow`, null if any card has no price). The purchases export writes one row per card (Key `<lot key>#1`..), price / coupon / cost / shipping split by each card's share of the lot's market (equal when none is known), Flag "cart lot 1 of 3: cost split by market"; SKUs per card, and Market at buy / NM market at buy per card (the cart card's own `m` / `nm`). Real log: 6 cart lots, porygonpullz $49 -> Frigibax $15.41 + Baxcalibur $21.55 + Arctibax $12.04. The stats table's name cell lists the cards on hover. Change card / condition still only for single cards.
- Your wins (dashboard, 2026-10-20: a card put on the wrong win showed twice): every win in the period, newest first; no card -> "+ card", with a card -> "change" (pick mode names the card it replaces, `PICK.was`) or "✕ card" (`clearLotCard`: back to no card here, `cardcomp-log-edit {clear:true, card:null}` -> `editLog(key, null, true)` in the log).
- Removed 2026-10-20 (unused): the search feedback buttons (good / ok / bad strip, row rails, open-card buttons, undo bar, search log in settings), the old prices.json path and file, the pokemontcg.io API key setting, `tierLabel` / `marginAt` / `rowBid` / `TYPE_COLOR` / `LOT_WON`, dead CSS, MiniSearch's doc comments (86 -> 51 KB), tcgplayer.js's unused `first` flag.
- Tap printing: a tap on a collapsed result records the top printing (`topPrint`, what the collapsed bid is priced from); the open card's selected chip wins when present. Before, collapsed taps logged printing "".
- Sold safety net vs flicker (gametower, 2026-10-16): the "Sold seen, no lot-end within 1.5 s" net fired on a sold row flickering between lots and wiped a bid tapped before the timer (the $21 Master Ball Sylveon win was logged as only opened; views survived since they have their own window). It now skips a Sold whose lot end was already sent (`endSent` in `cardcomp-lot`, else the title of the lot that just ended, `LOT_END_TITLE`).
- Stats sync: localStorage is a cache, the private log is the record. Once per load, after the extension says hello, the app sends `cardcomp-log-read` (since 2026-12-16 only 3 days back from the newest lot this browser keeps, 21 days when it has none, 2 days when another CardComp copy read in the last 10 min, `cardcomp_lots_syncat`; the 120-day read pulled ~100 MB through the extension on every load and froze scans: Derek, "the extension is still freezing"); `store.js` `readLog` returns every logged row (merged with unflushed ones) and the app replaces its rows with them (`lotRow` per row, keyed `seller|startedAt|at`), keeping only local lots newer than the newest log row. So side panel, tabs and a second computer agree, and a hand edit of the log shows up on next load. Phone + desktop (2026-10-23, rudeboi75404: phone wins showed "no card" on desktop): both devices log the same lot with their own `at`, so the key never matched. `store.js` `mergeRows` folds rows from different devices (`src:"phone"` vs none) with the same seller, title, final and winner within 2 min into one (richer row kept, card, auto reading and max filled from the other, `seenBy`); the app does the same in `storeLotRows` (`across`, rows carry `t` title and `src`) and re-reads the last 2 days of the log 90 s after each recorded lot (`resyncSoon`), so a phone win shows up on the desktop within ~3 min. The phone reader also drops a repeat of the lot that just sold (same title and price, no bid seen, within 60 s: a flickering sold screen).
- Day files over 1 MB: the contents API returns no content, so `logFile` falls back to the raw media type and throws on a parse error. Before this, a ~500-lot day would read as empty and the next write replaced the whole day with one batch. Failed log writes are re-queued.
- Stream with no seller name (Derek, 2026-12-18: a desktop stream 3:53-4:29 PM logged 40 lots and 8 wins, $44, with no seller, so no stream's buy % or win count saw them; "if that improves data and analysis then sure"): `streamSeller(seller, url)` names it by its Whatnot address, "stream eda22b" (first 6 of the /live/ id), on the live lot, on the lot end written to the log, and on older rows as they are read (`lotRow`). Left out of the scout's seller list (`scoutList`). goals-check.
- Seller after a follow: once Derek follows a seller the "Follow" button is gone, and the old `/user/` link fallback picked chat users ("stayvng", "lex30_"), splitting stats across fake sellers. `sellerName` now uses the Follow / Following button, else the star rating ("★" "5.0") beside the name in the top 200 px, and sticks per stream URL (`SELLER_AT`). No `/user/` fallback.
- A title change before the lot has seen any bid renames the lot instead of ending it: zenzoogie's live row title was unread, then became readable when the Custom bid box opened (modal shows the title + "1 Available"), which ended a phantom $1 lot and took the Kirlia tap with it.
- Lot card as a button (zenzoogie copy-debug, 2026-10-16): title, description, "5 Bids" and the shipping line sit inside one real `<button>`; price and timer outside. Text inside a button is now skipped only when that button does not also hold the "N Bids" element (`inBtn`). Whatnot labels parts with `data-testid`: `show-product-title` (used first for the title, next sibling = description), `show-timer`, `show-winning-status` ("X is <strong>Winning!</strong>"), `show-bid-button`, `show-custom-bid-button`, `show-shipping-info`, `chat-message`, `chat-input`. Prefer these over text heuristics when fixing the reader. Mock from that markup: `realzen.js` (scratch).
- 2026-10-16 incident (do not repeat): a one-time "reset" swept the GitHub log for rows older than each browser's first load of the new build. It ran on Derek's old extension, whose prune ignored the bound, and deleted the good zenzoogie stream too. Restored from git history of `cardcomp-data` (every write is a commit, so history is the backup). Never ship a data delete that depends on load time or on the extension version; use a fixed cutoff, and prefer rewriting the file from history by hand.
- zenzoogie leader line renders as "samiam1271 is" + "Winning!" above the title inside the lot row, and the end screen says "X won the auction!". The reader once took those as the title, so every lead change split the lot (Ralts $31 win logged as "no card", the tap on a $2 fragment). Now: that pair reads as the leader, and `LOT_RX.skip` excludes "X is" / "won the auction" / "you won" / "Qty." from titles. The bad rows were folded back by hand (fragments dropped, labels moved to the lot that sold).
- Lot reader (`whatnot.js`): finds the "N Bids" leaf, its smallest ancestor carrying a bare $ amount is the lot card; from it title / current bid / timer / shipping; page-wide "X is Winning!" (or "you're winning"), the quick "Bid: $N" button, "Sold to X" / "You won". Posts `cardcomp-lot` on change and `cardcomp-lot-end` (final, bids, winner, leaders seen, ship, seller, url, times) when the title changes or a sold line appears. App: `LOT` paints `#lotstrip` in the sticky search row (`paintLot`); `LAST_TAP` (set in `sendToWhatnot`, grid chips carry `data-cond`) gives "over your $X" and joins the record to a card, but only when the tap happened since the previous lot ended (`LOT_START`, moved only at lot end so taps made while the seller is still showing the card count; capped at 3 min before `rec.startedAt`). Several taps on one lot (NM, LP, NM) are one record labeled with the last; all are in `bidsSent`, each with `filled:true` when it landed in the Custom bid box. The cart total is tappable (`.carttot`, `data-cart`) and labels the lot `multi:true` with `cards:[...]`, one snapshot and bid per cart item (`cardSnap`). The "your bid" send keeps the condition last tapped on that card. Lot boundaries in `whatnot.js`: title change, or for sellers who reuse one title, the bid count dropping below the lot's max or the timer jumping up 5 s+ after a sale (a late-bid extension inside a lot does not split it; tested in a vm harness). A lot that never showed a price sends `rec.empty` so the app resets without logging. `iLed` = Derek led at some point, proof he actually bid. Most sellers run generic "$2 start #43" lots and never name the card, so Derek's tap is the only record of what a lot was; a stale tap would mislabel it. Lots with no tap are logged unlabeled; `cardcomp-log-save` -> `store.js` `queueLog` -> `log-YYYY-MM-DD.json` arrays in the PRIVATE repo `pm-derek/cardcomp-data` (branch main; the token needs Contents read/write there too). The log carries usernames and Derek's purchase ledger, so it never goes on the public cardcomp repo; `live.json` (prices only) stays on the public `live` branch so the phone can read it without a token. New lot selects the search box text. `lotQuery` pulls a base name out of the title for the chip. Readouts (room closes at X% of market, bidder tendencies, purchase ledger views) are not built yet: wait for a few hundred rows, then add them from the log files.
- Audit 2026-10-31 (desktop, extension 0.9.5, check script section 7): the lot reader reads chat (`data-testid="chat-message"`, the list around "Say something") only for joins, never for wins / sold / "you won" / "winning" (winners "I" x5, "It", "Finally" had ended lots within a second); winners need `winnerLike` (3+ characters, not a chat word); giveaway screens ("Selecting Winner", "won the giveaway!", "Randomizing spot for X") are no lot and no lot end (12 phantom rows); `wnUser` is learned from "You won" + "X won!" only when X led that lot. An orphaned whatnot.js after an extension reload shows a toast that stays up ("CardComp extension updated: reload this tab to keep logging"). store.js mirrors its queue (pending + in flight, cap 1,500) to chrome.storage.local `cardcomp_pendingLog`, restores and sends it when the worker starts, keeps rows when there is no token (the phone's storage stand-in keeps them in memory). pruneLog / editLog rewrite through `rewriteDay` (re-read and retry on 409 / 422, status checked); prune replies `failed`, readLog replies `failed: ["YYYY-MM-DD"]` and the app keeps local rows within a UTC day of those. editLog and single-lot prune also reach the other device's copy (`sameLotAcross`); a hand-set card (`label:"fixed"`, `fixedAt`, a patch's `condFixedAt`) or `row.cardCleared` wins in `richness` / `mergeAcross`, newest edit first, so a removed lot or cleared card no longer comes back.
- Log record v2 (`log-YYYY-MM-DD.json`, one file per day since each write re-uploads the file): `{v:2, title, start, final, bids, winner, me, leaders, hist:[{t:s since start, u, a}], ship, seller, url, viewers, viewers0, giveaway, room:{user:{leads, joins, min}}, startedAt, at, hour, dow, card:{id,n,s,c,num,r,y,lang,game,sealed,cond,printing,market,condMarket,low,tier,margin,thin,d30,live,myMax,tapAt}, bidsSent:[{t,bid,cond,id}]}`. `hist` is the hand history (every lead change with amount and seconds into the lot); `room` is who was seen in the last 30 min (chat "X joined" lines, lot leaders). Viewer count is a bare number in the top 220 px of the page outside the lot card: best effort. The reader runs off a MutationObserver (plus a 2 s timer in front) so background tabs keep reporting; Chrome throttles background timers to 1/min after 5 min. Next quality step when Derek can share DevTools output: read Whatnot's own websocket / GraphQL frames from a page-world script instead of scraping text (structured bids, joins, viewer counts; invisible to the server).
- Not building: auto-pressing Place bid. Whatnot's terms bar automated bidding and synthetic clicks are detectable (`isTrusted`); the human tap is also the last check against a wrong fill. Derek agreed to hold off.
- Header: no subtitle. Search row (Derek, 2026-10-21: "search bar too narrow"): the box, its ✕ / ⟳, and one EN/JP button (`#langbtn`, flips, gold on JP, as tall as the box). The game `<select id="gamesel">` moved to the Filters row (gold text and border when off Pokémon), since nearly all bids are Pokémon. Box width went 431 -> 580 px at 660 wide and 151 -> 300 px at 380 (6 -> 24 characters of "umbreon prismatic evolutions sir"). A query wider than the box drops to 14.5 px (`#q.long`, `fitQ`, also run from `run()` so chip / auto fills refit).
- Headroom (checked 2026-10, Derek asked to be reminded when it matters): Pages 100 GB/mo soft (12 MB a load, ~300 loads/mo used), Pages 10 builds/hr soft (live branch never builds), API 5k/hr per token (~40 per stream), Actions unlimited on a public repo, live.json grows a few KB/mo. Tell Derek before any change that writes to `main` per click, loads the catalog far more often, or moves the app off GitHub, since those are the only ways to reach a limit.
- Mobile stays clipboard: the Whatnot app cannot be typed into from a browser (iOS no path, Android would need an accessibility service). Don't build that unless Derek moves to desktop bidding and it proves worth it. Phone app over the Whatnot app (2026-10-23, competitor PalletTrade does this on Android): plan, constraints and what to reuse in `docs/mobile-overlay-handoff.md`. Card picture (Derek, 2026-11-04: "tapping the card to confirm which card it was expands it"): on the phone's small card a tap on the picture or name does nothing, 🔍 opens the full view, and a double-tap on a card picture shows it large, a tap anywhere hides it (`#phonepeek` in bridge.js `wrap()`; in the "Which card?" pickers a tap picks and a tap on the picked card's picture within 0.4 s shows it large). Hold-to-peek shipped first and was dropped the same day (Derek: "it closes the panel"; a hold read as the pinch that folds the panel). Capture lost (Derek, 2026-10-29: "I have to restart the overlay when I switch screens"): consent stays Android's usual choice (Derek picks "A single app": the entire screen would put the other app in a split-screen frame and shrink the card); when Android ends the capture (or two grabs in a row return no frame while Whatnot is on screen) the bubble turns red "start" and one tap re-asks through the invisible `ConsentActivity`, then reads. Other apps read as lots (Derek, 2026-10-30, dashboard "spent $11,257 today"): the lot reader sent every window's text while Whatnot was live, so in split screen Chrome's half (eBay, TCGplayer product pages, CardComp itself) became lots and "wins" ($1,500 "Ungraded", $702 "Base Set Theme Deck", "3 Month Snapshot" x8); `pushScreen` now sends Whatnot's window only (the Custom fill already did). Needs the new APK. Audit 2026-10-31 (phone): the Custom fill clears the box, types, reads back and only reports ok on an exact match, else clears it and says to type the amount ($19 sent had become a $1,919 max, $16 a $116 max: the box kept its old amount and the fill never looked); the phone never learns Derek's name from the screen (goldenboyztcg was stored as him on 10-29 and 4 of their wins logged as his; "You won" / "You're winning" already mean Derek, a name only from the app's settings `wnUser`); `pushScreen` sends only nodes visible to the user (hidden stale "Sold" / "X won!" under the keyboard read as sales); a new title on a live lot counts only after it holds 1 s (`titleHeld`, `HOLD_MS`; the Custom sheet sliding in split 8 lots in two, Derek's tap on the unsold half), sheet lines ("What is Max Bid?", "+0s", "When on, we'll...") are never title or condition (`SHEET_TXT`); a lot that ends with no Sold / won seen logs winner "", me:false, `at` = last seen (`lot.seenAt`); condition by first word (`condOf`: Light / Lightly -> LP, Moderate(ly) -> MP, Heavy / Heavily -> HP, Damaged -> DMG; "Light Played" was blank on 114 lots and priced NM; same `condOf` in extension/whatnot.js); sudden-death timers "💀 00:14" read (`timerOf`); iLed only from "You're winning!" or a lead under the configured name, never "You won!", and Derek's phone leads go in `hist` / `leaders` as "me". Checks: phone-check section 6. Bid at the minimum (Derek, 2026-11-08: "when the suggested bid matches the stream's minimum, it doesn't enter the amount into Custom"): an empty Android box reports its grey hint as its text, and Whatnot's hint is the minimum bid, so the read-back took the hint "$3" for a typed $3 and said ok with the box empty (no dump, since it "worked"); at other amounts the same empty box failed as "would not hold $3 / $5" (dumps 11-02, 11-04, the box showing the hint "$2"). Now `isShowingHintText` never counts; the 1st try types without focusing the box (Derek, 2026-11-08: "I don't like how the keyboard comes up, it moves the Submit button"), the 2nd focuses and taps it, the 3rd pastes (clipboard + ACTION_PASTE), with the keyboard held hidden (`softKeyboardController` SHOW_MODE_HIDDEN) and focus cleared after, so Submit never moves; the amount box is the editable nearest above Submit and never the chat box ("Say something…"), and the failure says "it stayed empty". Needs the new APK.

<!-- RECOG-BEGIN: auto-recognition experiment, removed by scripts/strip-recog.js -->
- Phone small card B2 (Derek, 2026-11-30, sketches in the "CardComp phone card sketches" canvas: "option 2, the image stays
  large, the module smaller, all prices by scrolling"; bridge 0.16.x). After the first live look ("the dialog is now taller;
  move Growlithe, Sandstorm, 1/16 somewhere else; highlight whether the printing is normal, holo or reverse; the Which card
  section can go, I know what to do"): picture 82 x 115 with the printing on it, every part at once (Derek, 2026-12-01: "holo
  vs non-holo and unlimited vs 1st edition vs reverse are not all shown at once, so I'm not sure I have the right card";
  `printParts`): the edition line when the card has editions (1ST ED orange, SHADOWLESS purple, both for Shadowless 1st,
  UNLIMITED grey), then the finish (HOLO gold, REVERSE HOLO blue, NON-HOLO light, POKÉ / MASTER BALL green, FOIL for other
  games), or the holo kind the product name gives, which TCGplayer keeps in the name, not the printing (Derek: "Cosmos or
  Cracked Ice, I want to see that"; `HOLO_KINDS`: COSMOS HOLO 284 printings, CRACKED ICE 89, MIRROR HOLO 710, REVERSE COSMOS,
  WATER WEB, SHEEN / LINE / TINSEL / SPARKLE HOLO, LOVE / FRIEND BALL, ENERGY / ROCKET PATTERN); ✓ = the printing the scan saw; when the scan saw another a red line on top says which ("scan saw reverse") and the
  badge gets a red edge; 中 CHINESE in the Chinese view; none on sealed. The printing chip for Shadowless 1st Edition read
  "1st Ed" (the "1st" test came first) and now reads "Shdl 1st"; NM / LP / MP / HP beside it in two rows (56 px tiles: bid / mkt / b/e, big bids in a
  smaller font), DMG in a third column by swiping; under them one row: language button, name with "set · #num · 1/16 ·
  guess · ✓ TCG 2m" (the TCGplayer read of this printing and its age), ≡, 🔍; the printing buttons last. 213 px tall at a
  250 px panel. ‹ › are gone: ≡ always shows the likely cards as pictures (`SHOW_PICK`) and a tap prices one. The pickers have
  no "Which card?" header; 🔍 is the last tile of their row. The condition the live Whatnot lot says (its seller line,
  `lotCond()`, followed while the lot runs) is the solid tile, marked "lot", and scrolled into sight.
- Language button (Derek: "one tap to Japanese, another to Chinese, another back to English, starting on the detected
  language"): EN -> JP -> 中 -> 한 -> EN (한 Korean added 2026-12-01, blue; `zfl()` reads `ZH_LAST.fl`, `ZH_ONE` keyed `zhKey`), the dots are the stops this card has. JP = the twin `zhCandsOne` already pairs for the
  Chinese price (the Japanese set the English one maps to, same rarity tier; `twins()`, cached per card); 中 = the Chinese
  copy price view of the card on screen (`paintZh`, `ZH_FROM = "lang"`, no ≡). Switching redraws the results with that card
  first (`showCard`: render(), the others after it, `FORCE_ID`, `OWN_RENDER` so the observer keeps it). A Chinese read starts
  on 中. No twin: that stop is skipped; no stop at all (sealed, other games): no button.
- Scan state on the card's edge and the bubble, no status bar (Derek: "border animation or color styling; also use the scan
  button"): read = fast gold pulse (tiles dimmed; a tap on them shakes the card), check = slow gold breathing (an answer is
  up and the bids work, but the closer read, the picture match or the TCGplayer prices may still change it: `SCAN.checks`
  zoom / pic / tcg / grace, each with a time limit), done = one green flash, again = red until a tap or 8 s (no card, an
  error, nothing read). A tap on READ during a scan drops it and takes a new picture (`P.stillReading`, which the app has
  called for a tap during a read since 0.14, so this works on the installed APK); within 0.7 s it is a double tap and
  counts once; a dropped scan's replies are ignored (`GEN`). The bubble shows CHECK / DONE / AGAIN through `Android.scan`
  (needs the new APK; older ones keep READ / READING through `Android.reading`). The gold "reading" bar is gone.
- Screen reader off (Derek, 2026-11-30, right after the CHECK / DONE app update: "tapping prices no longer puts the price in
  Custom"; the read journal showed no lot and no seller from 00:43 on, so Android had turned the Accessibility service off with
  the update): bids were only copied and nothing said so. Now a red line on the small card while `cfg().reader` is false
  ("Custom fill is OFF ... Settings › Accessibility › CardComp"), checked on every paint and every 10 s.
- Full view, lean on the phone: one line a condition (condition, price with its ✓ age, max bid, net), no "+ add" (no cart on
  the phone) and no % column; the reading line under each row, the NM bid table, speed and sale lines show under "details ▾"
  (`body.ph-det`); a row whose estimate is far from TCGplayer's market keeps its amber line. phone-check section 10.
- Search in the small card and a panel you size (Derek, 2026-12-09: "if I click the magnifying glass it expands, it feels very
  disruptive; sometimes I just want to search" / "sometimes bigger, sometimes lots bigger, sometimes half the screen: stream
  on top, CardComp below"). 🔍 opens the search box inside the small card (`startFind`, body `ph-find`, MODE stays "card",
  `Android.layout("find")`): same width and place, the panel moves up only as far as the keyboard needs (native `keyTop`,
  learned from the keyboard's overlap with the panel, else 56% of the screen; it shrinks first if there is room where it
  sits). The card shows the top match as you type (not opened under the box: opening blurs it), ≡ the others, "full" the
  full view; Enter / Go / a tap elsewhere closes the keyboard and prices that card (`endFind`). A bid tile tapped while
  typing opens the card (tap again to bid). The grip's ⤢ (was ◢) drags the top-right corner: width as before, up = taller
  with the bottom fixed, saved as `panelH`; let go within ~28 dp of the card's own height = back to fitting the card. The
  extra room (`Android.room()`, pushed as `__phone.room(px)`) lists the other matches under the card (`#phonemore`:
  picture, name, set, number, market; a tap prices that one, nothing is sent from the list); the page reports its height
  without that list, so it never asks for more. Pinch (content size) now goes to 200%. Needs app Bridge 8
  (`NATIVE_API` 8, `Android.api()`); the page checks it, so an older APK keeps 🔍 = the full view, and `PHONE_API`
  stays 6. phone-check section 11.
- READ on the panel, minimize / hide, a docked floor, two layouts (Derek, 2026-12-10: "a larger scan button"; "I dismiss the
  overlay when multitasking ... a minimize option, an easy way back, a way to dismiss"; "it shapeshifts at the bottom, keeping
  Whatnot's key information interactable"; "I can still tap Submit if I cover some of it, not all"; "think of the card area as a
  safe space"; never share the entire screen, no snapping). Mockup: the "READ on the top bar" artifact. The bubble is gone. The
  top bar is `– | READ | ⠿ | ⤢` (40 dp, 44 in the full view): READ is a `ReadButton` drawn as a bar when wider than tall (gold
  READ, gold sweep READING, breathing edge CHECK, green DONE ✓, red AGAIN, red-edged START, "$24 COPIED"), a tap that slides
  up to 20 dp still reads and buzzes, a real move drags the panel. – minimizes to the READ pill (`makePill`, place kept in the
  old bubble prefs): READ reads and opens the panel at its size and place, ⤢ opens it, ✕ hides everything (`hideAll`): the
  capture keeps running and the notification offers Show / Read / Stop (`ACTION_SHOW`); only Stop ends the capture. Double
  tap on ⠿ swaps two saved layouts (`swapLayout`, prefs `lay` / `lay0` / `lay1` "x,y,w,h"; B starts as the bottom half, full
  width). Floor (`computeFloor`): `WhatnotReader.controls` sends the bounds of Custom / Bid / Max bid added / Submit (press 1)
  and the Custom sheet's amount box (press 0) plus Whatnot's window with every screen push; when one of them is more than half
  under the small card, the card first folds its matches list (height = what it shows; removed 2026-12-11, see "First stream on it" below), then (dropped the same day: it no longer moves) moved the least it can (4 dp
  steps, up or down) so each is at least half visible, never deeper into the card area than at home; none fits = only the
  buttons (Submit, Bid) must be; still none = stays home. Never while a finger is on the panel or 0.5 s after; back home when
  the controls go. Card area (`cardZone`): the union of the last 3 reads' boxes (`Android.cardBox`, mapped from the cropped
  frame through Whatnot's window), padded 4%, 15 min; none yet = 15-62% of Whatnot's window height. Simulated on the 2026-10
  dumps (1080 x 2340): docked lower third + Custom sheet folds the list and clears Submit, the amount box stays under (lifting
  would enter the card area); bottom half clears both by folding. Docked (`dockedNow`: width >= 85% of the screen, top in the
  lower 55%; `__phone.dock`, `Android.docked()`): the page's `body.ph-dock` shows the four prices in one row, a 56 px picture,
  and `#phonemir` mirrors the lot (current bid, timer, leader / you lead, next bid, your max) from `lotLastState`. Untested on
  a phone: the Whatnot button bounds come from the screen reader only. `NATIVE_API` 9, bridge 0.16.9 (calls gated on
  `napi() >= 9`). phone-check section 12. Multi-card lots (several cards shown at once, ~1 stream in 20) not built: the phone
  has no cart; a later read could list the other cards in the frame with their boxes.
- First stream on it (Derek, 2026-12-10). Jumping ("while scanning or after, the overlay jumps around"; then "once I place
  it somewhere I don't want to chase it down when it moves"): in a lot the Bid / Custom row is always there, and each change
  of the card's height during a scan searched for a new spot. The floor now never moves the panel: its only change is
  folding the matches list (top fixed) when that leaves Whatnot's controls at least half visible (all of them, else the
  buttons); otherwise it stays exactly as placed. The card-area rule and `cardZone` are gone (`addCardBox` still keeps the
  boxes). Next day, still jumping (2026-12-11: "the overlay is jumping again, just remove that logic"): the floor is gone
  (no fold, `controls` keeps only Whatnot's window for `addCardBox`), and a card taller than the room under where Derek put
  it is cut to that room and scrolls (`applyHeight`) instead of pushing the panel up (`place`, the older behavior: a
  panel placed low went up and down with every height change of a scan). The panel moves by itself only for the keyboard
  (search in the card, typing). Needs the new APK. Shorter (same day: "I want to be able to make the overlay shorter, drag
  to shrink"): ⤢ dragged down now makes the panel shorter than the card, down to the top bar plus 48 dp (`userH` is any
  dragged height, taller or shorter; within ~28 dp of the card's height = fit again), and the card scrolls inside it:
  `body.ph-card` was `overflow:hidden`, so a cut card could not scroll at all (bridge 0.16.11, `overflow-y:auto`; reaches
  the installed APK through the site; phone-check section 15). Sealed ("scanning a pack detected it, but I could not tap it to bid"): the sealed detail's postage chips are
  `.pchip` too, `card.querySelector(".pchip.on")` took a weight chip, `prettyPrinting(undefined)` threw and the pictures
  stayed up after the pick; now `.pchips .pchip.on` (bridge 0.16.10, reaches the installed APK through the site;
  phone-check section 14).

- Shrink by rank (Derek, 2026-12-16: "as I drag to make it really small, the images and text don't resize with me ... a
  stacked rank list of what matters most"; picked "Build this order"). A panel dragged shorter than the small card used to
  cut its bottom and scroll. Now `fitLevel` (bridge.js) drops parts in rank order until it fits the room (`P.room`), classes
  s1..s6 on `#phonecard`, cumulative: s1 scan status line, printing chips, lot mirror; s2 set / number / state line and the
  language / ≡ / 🔍 buttons; s3 market and b/e under each bid (tiles 36 px, picture 54 x 75); s4 the picture (four bids in
  one row, the printing as a word before the name, `printShort`); s5 the red warnings; s6 one line: name + the lot's
  condition bid with its net % (else NM; `.pb.pri`). Kept always: the lot's bid, the name, the printing, the scan state on
  the card's edge. The native panel is always told the full card's height, since a let-go within 28 dp of what the page
  reports means "fit the card": a shrunk height would spring back. Small card only (not the search, pickers lose only s1).
  Under 236 px wide (`.nw`) the picture and bid text get smaller, and a bid still wider than its tile is fitted (`fitBids`, its own style element). Bridge 0.16.20, no APK; phone-check section 20. Printing chips never drop (Derek, 2026-12-17, Ditto 63: shrunk, normal vs reverse holo was hidden and he nearly bid the wrong printing's price: "prioritize showing that selector every single time"): from s1 they flatten to one line (22 px, label only when 3+ chips), 20 px from s3, their own row under the one-line s6 card (smallest card 60 px); the goal line is 11 px. Bridge 0.16.25.
- Bigger panel, bigger picture (Derek, 2026-12-16, docked full width: "bigger overlay has smaller image. That's silly, the image needs to get bigger"): docked no longer puts the four prices in one row with a 56 px picture. `sizeArt` (bridge.js, from `fitLevel` and on resize) sets the picture to 27% of the card's width, 82 to 130 px (100 x 140 at a phone's full width), and the two rows of price tiles grow to its height (`--pw` / `--ph` / `--pr`); narrow (`.nw`) and the shrink levels still win. Docked keeps the lot line. Bridge 0.16.22; phone-check section 12.
- One-tap start (Derek, 2026-12-22: "home screen shortcut, start overlay, then select whatnot, and 10-20% of the time the
  overlay doesn't fire"): a second app-list icon "CardComp ▶" (`activity-alias` `.StartOverlay` -> `ConsentActivity`) goes
  straight to the capture dialog; with the overlay already running and a capture alive it only shows the panel
  (`hasCapture`, ACTION_SHOW). The app's Start overlay takes the same path. Likely cause of the misses (no device log yet):
  after "A single app" Android brings Whatnot to the front, and the requester only gets the dialog's answer when it is in
  front again, so the overlay waited for the app to be reopened. `ConsentActivity.pendingSince` marks an answer still out;
  when the screen reader sees Whatnot as the active window 1.2 s+ later, `nudge` moves the invisible screen's task to the
  front once (REORDER_TASKS) so the answer lands. `LaunchLog` (files/launch.log, 80 lines) records each step: asked, answer
  and wait, nudge, capture started / lost, overlay stopped; the app shows the last 6 lines and "Copy start log". Needs the
  new APK.
- A scan keeps the card Derek chose (Derek, 2026-12-11: "if I scan when I have a card selected, don't deselect it: I might
  have scanned by accident and already found the right card; sometimes the scan is better"). `keepAtScan` at scan start: the
  card on the small card is kept (`KEEP`) when Derek acted on it after the last scan's answer landed (`OWN`: a real tap on
  the small card, results or matches list, or typing; `FILL_AT`) and in the same live lot, or between lots after the last one
  ended (the next card shown before its timer; up to 90 s), or within 20 s with no lot. A lot that ended since, or a new
  lot, never keeps it. While the scan's answers land (`keepAgain` from the results observer) the kept card is put back in
  front and its bids are not dimmed; the line under it says "scan: <card> · use it" (gold edge when the scan is sure) or
  "scan agrees ✓"; "use it" shows the scan's card. Bridge 0.16.12; phone-check section 16. Only a card chosen over the scan
  keeps (2026-12-15, Derek: "everything feels less good at detecting than before today"; 6 of 44 scans that day, 14%, left
  the previous card up, 4 with a sure picture of the new one, from 0% before Dec 11): a tap on the scan's own answer (a bid,
  the name, scrolling it) made it "chosen", so the next card's scan in the same lot kept it. `ANS` = the card the last scan
  put first (its answer, or the one "use it" took); the card on screen equal to `ANS` is never kept. Bridge 0.16.18.
- Why the scan felt worse on 2026-12-11 (journal, 48 scans, mostly appalachian_tcg): picture match median 0.34 vs ~0.50 on
  other days (sure 16 of 39), a stream that is hard to match; first answer right 82% vs 82-89% by week. Dragonite Fossil
  (read set Fossil, no number): the text put Fossil #4 first, the picture (0.338 vs 0.332, unsure) sorted a Cosmos promo
  first and pushed it out of the pictures. Unsure pictures are still right more often than the text's first card (198 vs
  141 of 325 tapped scans, even below 0.30), so the picture still leads; the text's first card is now kept second
  (`onPic` in auto-ui.js; right card in the first three 273 -> 277).

## Auto-recognition (experiment, removable)

Plan, results, decisions: docs/auto-recognition-handoff.md. App side: `recog/automatch.js` (`autoMatch(read)`, never
called by manual search) and `recog/auto-ui.js` (the "auto on/off" line under the lot strip, model picker, fills the
search with candidates and marks the best guess, leaves the search alone if Derek typed or tapped a result since the
lot started, reports the tapped/opened card at lot end via `recogLotDone`). Extension side: `extension/recog/`
(`recog-whatnot.js` copies the `<video>` frame; between lots a 32x40 thumbnail of the middle of the frame every 0.7 s
spots a new card held still (judged on the 15% most-changed pixels, so a small card swap counts; a card in a moving
hand is read after 3.5 s if roughly steady) and reads it before the timer ("live" = the timer is counting; a timer
shown before the auction starts does not pause the watcher) (max 4 per gap, never the sold card still held); at timer start that reading is reused only if under 10 s old
and the picture is unchanged (`recog-adopt`), else a frame ~1 s after the timer starts. Thinking off (Haiku disabled,
Sonnet between_tools). Read now (Derek presses it every lot, faster than the trigger): a 66x52 "read" button left of the search box,
right-click anywhere in CardComp (not in a text field; Shift+right-click keeps the browser menu), the mouse thumb
back button, the ` key (even while typing), or Ctrl+Shift+Y; a ring under the pointer confirms. It reads
immediately and fills even over typing, counts as that lot's reading (no automatic read after it, reused at the
timer start within 60 s unless the card changed). Once Derek engages with a lot (read now, typing, tapping or opening
a result) automatic readings never replace the results until the lot ends; they offer "show". Results page: lots
to review first, lots with a tapped / opened card scored from it, printing recorded; the line shows what the watcher is doing (`cardcomp-auto-watch`). Chinese / Korean readings never match as the English card (kind `foreign`, red note); `recog-bg.js` calls the API with the
key from Options, Haiku / Sonnet / Opus, 240 reads an hour cap, records every lot in IndexedDB; `debug.html` results
page). Hooks in existing files are lines tagged `RECOG` or blocks between RECOG-BEGIN / RECOG-END.
Modes (Derek, 2026-10-20: auto hit the 240/hour cap and blocked his read-nows): off / manual (read now only) / auto
(`recogMode`; older installs map `recogOn`). Automatic reads and read-nows have separate 240/hour allowances; when auto
runs out it pauses on the watcher line, no error over the results. Two pre-start reads per gap (was 4).
Zoom: the reply carries the card `box` (thousandths of the frame); with no number or confidence under 0.7 the box plus a
12% margin is cropped from the same frame, enlarged to ~1400 px (max 3x) and read again; CardComp uses it only if it
ranks higher or picks where the first could not (`recogBetter`, `zoomWorse`). Recorded as frame trigger "zoom".
Streaming (2026-10-20): the API call streams with short JSON keys in answer order (visible, name, lang, num, total,
rarity, stamp, finish, set, conf; `recogLong` maps them back); once name / lang / num / total are written, `recogPartial`
sends a `partial` reading and CardComp fills the search at once ("reading X, rest coming"), then the full reply marks
the best guess. Partials never log a match and never fill over a lot Derek is working. `rarityOK` needs the exact
rarity or a longer same-tier name inside the read: "illustration rare" contains "rare", which picked plain Rares over
Art Rares (Ninjask, Sunflora, pullsafaritcg 2026-10-20).
Scoring without exports (Derek, 2026-10: the export reached 109 MB and hand review got tiring): `recogLotDone` puts the
lot's reading on the auction log row (`rec.recog`: model, read, kind, strength, printing, suggested card with rarity,
listed ids), `store.js` keeps it whichever CardComp copy logged it, and `node scripts/recog-score-log.js <cardcomp-data>`
scores it against the tapped / opened card. The results page shows rarity on the suggestion, listed cards and your card;
lots with no card picked are optional and listed last; "Export (small)" drops full frames (one 320 px picture per lot).
`node scripts/strip-recog.js` removes all of it. `node scripts/recog-check.js` runs fixtures (20 confirmed frames), a
258-search regression, the strip test, capture tests and the auto flow on a mock Whatnot page with a mocked API.
Picture match (Derek, 2026-10-20: too many results to scan by eye; text pick right on 10 of 31 logged lots, another 10
had the card listed but not picked): after each full reading that is not an exact strong number match, `auto-ui.js`
`askPic` sends every printing of the name read (`m.pool`, up to 80) as `cardcomp-auto-img` (ack relay in panel.js /
cardcomp.js); `recog-bg.js` `picRank` ranks the frame that was read (`PIC_FRAMES`, kept 5 min) against each one's
TCGplayer photo (`product/<pid>_200w.jpg`, templates cached in IndexedDB `cardcomp-pics`) with `extension/recog/imgmatch.js`:
24 x 33 opponent-color cells, normalized correlation over small shifts and 4 scales inside the model's card box (whole
frame when no box, slower and less sure). Same-art printings (sim >= 0.9: holo / reverse, 1st Ed / Unlimited, identical
reprints) form one group ordered by the text clues; ids sharing one photo ("image coming soon") are dropped. `onPic`
reorders the results (top group first, then by likeness), marks a clear winner "picture" (or "auto + picture" when it
agrees with the text pick); a number match stays the pick and a disagreeing picture is only named; never reorders after
the pointer touched or hovered the results (offers "show"). Thresholds in `IM.verdict` (top >= 0.45, 0.06 over the next
different picture) are first guesses: the results page button "Test picture match on saved lots" replays saved frames
against the card Derek bid on or opened, and "Copy picture results" gives the rows to tune from; `rec.recog.pic` rides on
the log row and `recog-score-log.js` scores it. Host permissions for tcgplayer-cdn.tcgplayer.com / images.pokemontcg.io
(the cloud sandbox cannot reach them, so tuning happens from Derek's replay). Never silent (Derek, first live try: "where's
the picture tag"): the line shows "picture: matching..." while it runs, "no reply from the extension" after 12 s, and
"needs extension 0.7" when the state carries no `ver` (extension state reports its version since 0.7.1). First live
bug: the relays merged the reply over `{key, n}` and the reply carried `n` = candidate count, so every ranking was
dropped as another reading's; now the reading's key / n are applied last, the reply carries `cands` instead, and the
app matches on key (n only for replies with `cands`). recog-check 4b runs the real relays. Mark colors (Derek): gold border = the auto
read's pick, blue = the picture alone ("picture"), green = both agree ("auto + picture"). The line's "best guess X"
used to read "no match" whenever no printing was read (branch order in `describe`); fixed.
Language misread (awholes 2026-10-20, Mega Eelektross ex 266/217 read as Japanese): when number AND total exist only in
the other language's catalog, `autoMatch` uses that language (`m.swapped`, never strong). Unattached read nows: a read
now before the timer is keyed by press time and was only tied to the lot by `recog-adopt` (picture unchanged at timer
start), so most never reached the log (5 of 39 lots); `recogLotDone` now falls back to the latest reading taken since
the previous real lot end (`PREV_END`) and before this lot sold.
Japanese names, numbers first (Derek, 2026-10-23: Mega Golurk ex 109/076 M6 read 3-4 times as "Mega Metagross ex 109/076
(M6)", suggested a Metagross promo #102): the name on a Japanese card is in Japanese script and the model names the Pokemon
partly from the art, while the number, total and set code are plain characters and come out right. `autoMatch` now looks
up the number in a set that fits (printed size from `sz`, or a set code read like "M6" matched to the card's code) when no
printing of the name has that number, Japanese cards only: if the name fits no set of that size, the hit is suggested
(weak, kind "number", "by the number: the name read differs") and the name's printings follow; a name that fits keeps its
printings first with the hits after. Never for English: English names read well, and an English card under the floor
shares number and set size with other cards (fixture Cetitan ex 210/182 would have picked Sinistcha; Kyurem ex 157/086 a
White Flare card).
The low-res "number ignored" rule now checks for a hit first. Name inside a longer name: "Calyrex VMAX" lists Ice Rider /
Shadow Rider Calyrex VMAX. Replay of 108 logged reads: right 47 -> 48, not listed 7 -> 4 (Calyrex, Dragapult V, Crustle
now listed for the picture); one totally wrong read (Budew for a Braviary) now gets a weak wrong guess instead of none.
CardSight side by side (Derek, 2026-10-23: "I don't want to switch; show me CardSight or ours at random and compare in the
background"): with a CardSight key on the Options page (cardsight.ai; plan calls a month, default 750), read-nows and
lot-start reads also send the same frame to CardSight (`csIdentify`: POST api.cardsight.ai/v1/identify/card/pokemon,
multipart "image", X-API-Key; reply mapped by `csToRead`: name, number "109/076" split, CARD_LANGUAGE ja -> jp, Rarity
field, setName, High/Medium/Low -> 0.95/0.82/0.62). First live replies (2026-10-23): Pokemon cards come back with
setName "Checklist" and the real set in releaseName ("Phantasmal Flames", "Wizards Black Star Promos"), numbers without
the total ("13"); `csToRead` uses releaseName then. `csBudget` spreads the month over the days left (Free ~25 a day).
A coin per read decides which answer fills CardComp; the other arrives as `shadow:true`, which `onShadow` only records
(`AUTO[lot].alt`, never painted). Claude's early fill is held back while CardSight is the shown one; if the shown answer
is empty or fails, the other fills (`fallback`). The log row carries `recog.src`, `recog.cs` (CardSight's raw top 3) and
`recog.alt` (the other reading's kind / suggestion / ids); `recog-score-log.js` "side by side" scores both on the same
lots (before the picture match, which only runs on the shown one). Undocumented for us until a live call: the exact
Pokemon `setName` / `number` format; `recog.cs` keeps the raw reply so the mapping can be checked from the log.
Extension 0.9.0 (host api.cardsight.ai). The key stays in chrome.storage.local, never in the repo or chat.
CardSight first (Derek, 2026-12-12: "show CardSight's answer first. When Claude disagrees, flag it on screen. Never
silently swap answers"; decision card: "sure only if Claude agrees"). After the set fix (PR 80: Pokemon replies say setName
"Checklist", the set is in releaseName), `node scripts/recog-rematch.js <cardcomp-data>` re-ran 834 logged lots through
today's matcher: CardSight right 453 vs Claude 461, 0.7 s vs 2.3 s, but CardSight's sure picks were wrong 32 of 428 vs 7 of
178 (another printing under the same number: Base Set 2 vs Legendary Collection, a set card vs its promo); when both pick a
card and agree, right 318 of 328; when Claude picks another, Claude right 21 of 51. So recog-bg.js shows CardSight by default
(`csForce` "claude" / "coin" for tests), and auto-ui.js caps a CardSight sure pick to a best guess (`csSure`, line "sure once
Claude agrees") until Claude's shadow agrees (`judge`: the mark and the tile turn sure, "Claude agrees"); Claude picking
another card (or a different name with no pick, CardSight's card not in its list) shows "⚠ Claude reads X" and "show
Claude's", which fills Claude's match only on that tap (`VS_FILL`), plus a red "Claude" badge on that tile. Claude with no
answer: "Claude: no answer". Results never change by themselves. The log row carries `recog.vs` (agree / disagree / unsure /
none). CardSight still only on read-nows and lot-start reads, within its daily share; otherwise Claude alone, as before.
Extension 0.9.32; recog-check section 6 (CardSight first, flag, show Claude's, agree).
Language (Derek, 2026-12-28, a Japanese Mewtwo VSTAR SAR shown as the English Crown Zenith GG44, bid $179 off English prices, won at
$92 on a $96 card: "at the very least make it super loud if the language is jp"). CardSight gave no language ("Low" confidence), the
picture agreed (same art), and Claude's shadow read Japanese 223/172 at 0.95, but with the same name and no pick `judge` said "unsure",
so nothing showed. Now `judge` also flags a different language when CardSight's card is not in Claude's list ("⚠ Claude reads Mewtwo
VSTAR in Japanese", show Claude's). And whenever either reader says Japanese while the first card on screen is not Japanese, the
results get a red ring with a red pulsing label on their top edge, "⚠ JAPANESE CARD · these are ENGLISH prices" (`body.langmis`,
`#results::before`, out of flow so no bid button moves when Claude's read lands late; the open card's pane gets the ring in the wide
layout); it ends on show Claude's, the JP button, typing a search or the next reading. With Japanese cards up the line leads with a
purple "JAPANESE" tag (`langTag`); "JAPANESE?" when the number and total exist only in English (`m.swapped`). Nothing swaps by
itself. December: 3 such lots of 247 CardSight reads. QA (PR 262): the first cut put the red tag in the line and moved the bids 17 px.
Desktop only; no extension change. recog-check section 6.
Slow spells (Derek, 2026-12-12: "scans this morning are really slow"): the phone's read journal showed the API itself
slow (most reads 1.6-2.5 s, then 7.1 / 3.7 / 3.7 / 3.7 / 2.8 / 12.1 s in a row from 13:58 PST; median over the day 2.0 s,
no slower than the week). `recogRead` (recog-read.js, phone and desktop) is now a hedge around `recogReadOnce`: a read
with nothing streamed after `RECOG_HEDGE_MS` (3.5 s) sends the same request again, the first good answer wins, the other
is aborted, partial fills come from one request only; `res.hedged` ("first" / "second") rides on the phone journal. About
1 read in 12 passes 3.5 s, so the extra cost is small. Bridge 0.16.14; recog-check section 0 (mocked fetch).
Chinese card read (Derek, 2026-10-28; 2026-10-29: "not every card's Chinese price, once I pick the card"): a reading of
kind `foreign` / Chinese looks nothing up. It publishes the candidates (`window.ZH_LAST` + a `cardcomp-zh` event: the
Japanese card with the number read first, since Traditional Chinese follows the Japanese numbering, then the English
one, their twins, the other printings) and the line says "open the right card for its Chinese price". The phone shows
their pictures to pick from; the card picked (phone) or opened (desktop, `zhB.click()` on open) is looked up alone with
its other-language twin of the same tier (`zhCandsOne`), then its sales, listings and bid. The name read decides who can be a candidate, the number only orders them (Derek, 2026-11-04, Flareon VMAX 003/009 Simplified Chinese Eevee Heroes: the Japanese numbers-first lookup offered #3 of other 9-card sets, Klink / Magmar / Pikachu, and the small card showed 5 non-Flareon while the search said Flareon VMAX): `askZh` keeps only cards whose `zhBase` name is or contains the name read, unless none does (misread name).
Levels on the card (Derek, 2026-11-18: "Crobat G LV.64 30th Classic Collection searches the name and numbers and never
returns a result"): the model reads the printed level as part of the name ("Crobat G LV.44", "Exeggutor LV.46", "Arceus
LV.100", "Mewtwo LV.51", "Shinx LV.7") and no catalog name carries it, so all 9 such scans since 2026-11-01 matched nothing.
`autoMatch` drops a level number from the read name first (`dropLevel`, also `window.recogDropLevel` for the search box
text in `queryText`); LV.X stays. Replay: Arceus LV.100 AR7 exact strong, Giratina LV.70 28/127 exact, Crobat G LV.44 the
30th Classic Collection copy, Exeggutor / Mewtwo / Shinx their printings listed. Typed searches already dropped it.
The recog-check Fomantis fixture (me5-85) fell under the $1.50 floor on 2026-11-18 and was swapped for Pikachu ex 238/191.
Levels pick the card (Derek, 2026-11-30, Mew Secret Wonders LV.40: "scan struggles with these lvl cards"; 4 scans, the tiny
number missed or misread as 19/132, 42 Mew printings, the picture match chose Southern Islands): the level is printed large,
the number tiny, and name + level is one card in 94% of 2007-2010 cards (1,234 combinations over 1,327 cards). ingest.js keeps
pokemon-tcg-data's `level` on joined cards as `lv`; the prompt keeps a printed level in the name ("Mew LV.40");
`autoMatch` keeps the level it drops from the name (`read.level`, `levelOf`) and, when no number matched exactly, picks by it
(`byLevel`, kind "level": strong when one card has that name and level and the name is sure, else narrowed by the other
clues); an exact number whose card lacks the level read loses to a card that has it (Expedition Mew #19 vs Mew LV.40). A
sure level pick is treated like a sure number (✓ on the line, no picture match, a sure picture never overrides it). A level
no card of that name has is ignored and named. Sweep with the levels set: every leveled card read as name + level and no
number, right 160 -> 1,105 of 1,182, 1,011 strong, 0 strong and wrong. Check script: "the level picks the card". Needs the
next ingest run for `lv` in data.json.
Sealed products (Derek, 2026-12-07: a Chilling Reign Phanpy blister, a Shining Fates Pikachu V box, a Mabosstiff ex Showcase): the prompt answered "no card" for sealed products and the matcher only looked at singles. The reading now carries `item` (card | sealed; a blister is sealed even with a card showing through, a single card in front wins) and `ptype` (product type); a sealed name is set + product type + featured Pokemon. `autoMatch` sends sealed reads to `sealedMatch`: word overlap with the product name (12 a shared word, -4 a product word not read), +25 same product type (`sealedType`: ETB, Pokemon Center ETB, UPC, booster box, display, bundle, checklane, 1 / 2 / 3 pack blister, sleeved, build & battle, premium, showcase, mini tin, tin, pack, collection), +8 same family, -15 another type, +20 the set, +15 the product's exact name, -40 cases / displays / lots unless read. A clear winner (30+, 10 ahead) is the weak suggestion, else the fitting products are listed ("N sealed products fit X: pick one"); never strong. No zoom, second read or picture match for sealed. The phone's small card shows one SEALED tile (bid from the bid table, market). Sweep: every English sealed product read by its own name, 2,527 of 2,531 suggested right, 0 wrong.
One Piece (Derek, 2026-12-04: "work out one piece"; layout checked on official card list images, en.onepiece-cardgame.com,
reachable from the "CardComp" cloud environment along with tcgplayer-cdn). The game selected in CardComp picks the reader's
prompt: `recogRead(img, model, key, onPartial, game)`, `RECOG_GAMES` in recog-read.js (Pokemon, One Piece; Lorcana still
reads as Pokemon). The app tells the extension on hello and on every switch (`setGame` fires `cardcomp-game`, auto-ui posts
`cardcomp-auto-config {game}`, stored as `recogGame`); the phone reads `GAME` from the page (`gameNow`). CardSight is asked
for Pokemon only. The One Piece reply has the same keys (num = the code, total "") plus `art` (standard / alternate art /
manga / sp / gold); an "SP" box before the code is the SP reprint's tell, manga is black and white comic panels with gold
name and power, alternate art is only a different illustration (code, rarity box and text identical: OP05-119 and its
alternate art match to the pixel). `opMatch` (automatch.js; `autoMatch` routes reads with `game: "onepiece"`): `opCode`
mends misreads (op5-119, 0P05-119, OP05119, ST10-2, P-41), the code finds the card, names compare squashed (the catalog
writes "MonkeyDLuffy 022 Alternate Art"), `opClass` reads the printing from the catalog name (Manga, SP, Gold, Alternate
Art / Parallel / Full Art / TR, promo by name or set, else standard). One card under the code: sure only when it is the
regular printing or a P- promo. Several (644 codes; OP18-031 Nico Robin $4 regular, $42 alternate art, $1,208 manga):
never sure from text, the art read orders them, kind "code" so a sure picture may override (unlike "exact"). A regular
printing under the floor is missing from the catalog for 304 codes that keep only their alternate art and 404 with no
regular at all: a regular art read on such a code marks nothing ("the regular OP18-021 is not in the catalog (likely
under $1.50)"), any other pick says "check the art". Japanese One Piece: kind "foreign" (English prices only). Checked:
every catalog code (1,047 single, 1,859 shared reads) in a scratch harness; recog-check 6b (the flow in the app).
Picture match tuned on real scans (2026-12-04): 983 phone reads in cardcomp-data `phone-reads` carry the picture's top 5
and the card Derek then tapped. The first-guess verdict (top 0.45, gap 0.06, same art 0.90) was sure on 645, 13 wrong
(23 of the 36 apparent misses were same-art printings, which the text orders); `IM.verdict` defaults are now 0.40 / 0.08
/ 0.80: sure on 715, 5 wrong, the marked card right 794 vs 779 (text alone 498). Pictures 0.80-0.90 alike are mostly
vintage reprints of one art (Base / Base Set 2, Jungle / Fossil / Legendary Collection) that neither the picture nor the
set read separates (the set read was right on 9 of 41). One Piece, 306 frames made from 102 official images (tilted,
blurred, glare, a thumb, JPEG 45-80, the official SAMPLE watermark) against TCGplayer photos of every printing of the code,
real imgmatch.js in Chromium: top right 99% (hard frames 101 / 102), sure 95%, none wrong, no group mixing a regular with
its alternate art. Synthetic frames, not a stream: the first live One Piece lots are the real test (is the code readable
at stream size). Extension 0.9.26, bridge 0.16.6.
Variant products (2026-12-16): a read with the plain name ("Charizard 4/102") drops a `tc:` product with extra words under that number (Charizard Black Dot Error) unless a stamp was read (`extraW`).
Prism Star / Gold Star reads (2026-12-11): "Volcanion Prism Star", "Charizard Gold Star" matched nothing (the catalog
prints ◇ / ★, which `norm` drops); `byName` now matches them to the marked card only. recog-check section 2.
Rules: a strong suggestion is never the wrong card; no closest-by-name fallback; never open a card or bid.
Any new hook line in an existing file gets the `RECOG` tag.

Picture fingerprints on the phone, a trial (Derek, 2026-12-22: "Go for 95% accuracy below 2 seconds", then "Merge"). `recog/pic/`:
`picmodel.js` (`PM`), `card.onnx` (a small picture model, 7 MB, trained on 30,019 TCGplayer photos made to look like stream
frames plus ~600 of Derek's saved scan pictures), `fp.bin` / `fp.json` (one 256-number fingerprint per product photo, 7.7 MB,
and the products with no photo), and onnxruntime-web 1.31.1 (wasm, 15 MB, MIT). About 30 MB, fetched once by the phone 2.5 s
after the page loads and cached; a pick takes 0.02-0.14 s. What changes in a scan: still one Claude read for the name and
number; when the read has no number or is unsure, the old enlarged second read is skipped (`pmCovers`: the name's printings
have fingerprints) and `picRank` in bridge.js ranks the printings with `PM.rank` (the card box of the first read, one view)
in place of the cells matcher. An exact number match still wins, a sure picture still picks, a disagreement is still only
named ("picture looks like X"), nothing swaps by itself: `onPic` is unchanged. Sure = `PM.opt` (top 0.45, 0.15 over the next
different picture, same art 0.86): held-out scans 72 sure of 90, none wrong. Measured on 299 labeled scans (a bid tap or a
picked card, name agreeing with the read): right picture 91% -> 94%, on the newest 90 96% -> 98% (exact card 94% -> 97%),
first answer median 1.8 s, 74% under 2 s, since the second read (42% of scans, +2 s) is gone. Falls back to the old path
(second read, cells matcher) when the model is not loaded, the read has no box, the name is not in the catalog, a sealed or
Chinese / Korean read, or more than 12 of the name's printings are newer than the fingerprint file; up to 12 new ones are
fingerprinted on the phone from their photo (`PM.learn`, localStorage `cardcomp_fp_extra`). Off switch: a line under the results in the full
view, "scan fast pick: on" (`#phonepm`; tap = off, localStorage `cardcomp_picmodel`; "did not load" = tap to try again). When
the fingerprints give no answer after the second read was skipped, that read runs after all (`zoomLater`). The scan journal keeps `fast`, `pic.by:"fp"` and the old
matcher's verdict on the same frame (`pic.old`, worked out after the answer) so the two can be scored from real streams.
Phone only; desktop scans are unchanged. Rebuild `fp.bin` / `card.onnx` together (scripts and weights: project files
scan-speed/). Bridge 0.16.37, no APK; phone-check 23.
<!-- RECOG-END -->
Scan speed, full frames for two weeks (Derek, 2026-12-21: other tools scan cards on screen "10x faster"; they
match the card's picture against a stored fingerprint per card, no language model; he wants about 1 second at 95% and chose
"prove it first", with the phone saving full frames for 2 weeks). Phone reads this month: tap to first answer 2.5 s median,
all of it the API call. bridge.js `frameSave`: each read's frame (longest side 1280, JPEG 0.8) goes to cardcomp-data
`phone-frames/YYYY-MM-DD/HHMMSS-name.jpg`, the same name as its `phone-reads` journal file, on the branch `frames` (started from main by the phone on the first save; main and
the logs do not grow; delete the branch when done). Stops at `FRAME_UNTIL` (end of 2027-01-04 Pacific, a fixed date). Scans
unchanged. Remove `frameSave` / `JFRAME` after that date. Bridge 0.16.33; phone-check 3e.

## Live now + weak room (extension/scout/)

Derek, 2026-12-15: a scout that watches streams and ranks them, then "a quick way to find the best streams for me ... on a
single tap, it takes me directly to their stream". Read of the log first (181 sittings, net estimated as market x0.8 - price
- $0.50): a seller's past $/hr does not predict the next sitting (corr -0.13), the room's sale % in the first 15 min barely
does (0.10); Derek's own $/hr in the first 30 min does (0.40: under $5/hr -> ~$10/hr after, $25+/hr -> ~$40/hr), so does the
share of $25+ cards among the lots he reads (0.48: under 10% ~$11/hr, 30%+ ~$36/hr); $1-start rooms $27/hr vs $2-start
$17/hr; 50+ viewers ~$41/hr vs ~$21 under 30. Whatnot's data feed is behind bot protection (Kasada on POST
/services/graphql, Cloudflare; live data over Phoenix websockets), so nothing is fetched in the background: only pages Derek
already has open are read. Scout tabs (several streams open and logged) were not built: the early room signal they would
measure did not hold up.
- `scout/scout.js` (content script on whatnot.com): reads every `/live/<id>` tile on the page (the stream you are in left
  out). Tile layout, from Derek's saved Pokémon Cards browse page and Followed Hosts page (2026-12-15): seller, "Live · 444"
  (viewers), title, category ("Pokémon Cards", "Makeup", "Retro Games"), "•", the seller's tags ("$1 Starts, Sudden Death,
  Vintage"). Seller from a `/user/` link, else a text line that is exactly a seller CardComp knows (an unknown name stays
  blank). Sends `cardcomp-scout-live` when the list changes, else once a minute; changes nothing on the page. Saved pages:
  Pokémon page 42 shows, all read; Followed Hosts 21, of which 10 were jewelry, makeup, tools, seafood, games (Derek: his
  follows are mixed and the page can't be sorted), so the app lists only the current game's category. Keep the Pokémon Cards
  page open (Browse, Trading Card Games, Pokémon Cards).
- `scout/scout-bg.js`: `scoutSellers` (from the app, `scoutClean`, up to 400) and `scoutLive` (per tab + page; a tab's newest
  page replaces its older one, 20 min without a read or a closed tab drops it). Shows only from a whatnot.com tab, each field
  checked (`scoutShows`), the link always rebuilt from the id. `cardcomp-scout-live-get` -> `{checkedAt, shows}` (relays with
  `-ack` in cardcomp.js / panel.js).
- App (`//SCOUT-BEGIN` / `//SCOUT-END`): `scoutList` = every seller with 5+ lots and Derek's numbers there (`hr` only with 30+
  min and 5+ priced wins, `hi` / `lab` = $25+ cards / cards read), pushed after the full log read and at most every 10 min.
  Header "◉ live N" (`#livebtn`, extension only, not on phones) opens `#livebox`: shows ranked by `scoreShow` ($1 starts +2,
  $2 starts -1, singles +1, 50+ viewers +2, 30+ +1, under 10 -1, your rate there at or above your overall +1, 30%+ $25 cards
  +1, under 10% -1; the title's $1 / $2 first, the tags when the title is silent), each with its reasons and a "watch ↗"
  link into the stream; shows of another category are left out and counted; breaks / spins / mystery / repacks (title or
  tags) and packs / boxes / slabs / PSA / sealed in the title without "singles" there are listed last as skipped ("free
  packs" is a giveaway promo, stripped first; tags like "Graded Cards" are a seller's standing list, never a skip). On the
  saved Pokémon page 4 of 42 were skipped (two $50M slab-and-sealed sellouts, a PSA show, a packs show) plus the slab-only
  title. Asks every 20 s while visible. Stale read (10 min+):
  the box says to open Whatnot's Following page in a tab.
- Weak room (`scoutWeak`, set in `refreshVerdict`): after 30 min sourcing in this stream, red "⚠ weak room" under $5/hr (no
  priced win counts as $0), else amber "⚠ few $25+ cards" when under 10% of 8+ cards read are $25+. On the strip's live line
  (no new line), hover gives the numbers, a tap opens Live now.
- Sort and scan (Derek, 2026-12-15: "sorting logic to prioritize, a KPI or two, maybe three; make it really easy to identify
  what I want"): the box is a table, one row a show: a fit badge (top 6+ / good 4-5 / ok 2-3 / weak; "top" needs your history
  or $25+ cards on top of $1 singles with 50+ watching), seller, title, small tags ($1 / $2 starts, singles, new to you), then
  three numbers: viewers (👀, green 50+, gold under 10), $25+ cards (your read cards with that seller, green 30%+, gold under
  10%, – under 10 read), your $/hr there (green at or above your overall, gold under a third, which also costs a fit point).
  Sort chips Best fit / Viewers / $25+ cards / Your $/hr (also the column heads; unknowns after, skipped last; localStorage
  `cardcomp_livesort`). Top rows get a green edge. Across repeat sittings in the log (40, small): seller's past $25+ share 30%+
  went on to ~$38/hr vs ~$23; past $/hr and viewers barely predicted (0.04): shown, ranked least.
- Load every show (same day: "I have to scroll down manually a lot for all of them to render"): `scout.js` `autoScroll` scrolls a
  Whatnot feed page (`whatnot.com/?feedId=...`: the Pokémon Cards filter page and Following), only while the tab is on screen
  (a hidden tab loads no more tiles), one screen every 0.8 s by bringing the last tile into view, until 3 steps add no show, 40
  steps, or Derek scrolls / clicks / types (trusted events), then puts the page back where it was (left alone if he took over).
  On load and when he comes back to the tab after 5+ min. No stream page, nothing else. The requests are Whatnot's own
  scroll paging.
- Smaller rooms and fixes (Derek, same night, after the first live look: "labeling shows with 200+ users as good fit, that's
  not true, I need smaller shows"; "the formatting is broken, alignment"; "don't think the scroll is working"). Room size is
  his rule, over the log's lean to 50+ rooms: 5-40 viewers +2, 41-60 0, 61-100 -1, over 100 -2 ("big room"), under 5 -1; the
  sort chip is "Small rooms" (smallest first, under 5 after the rest), green 5-40, gold under 5 or over 60. Chinese-copy
  sellers (`zhSellers`, domvault_card) show 中 for $25+ and $/hr and get no points from them (their numbers are at English
  market). The column heads now sit inside the scrolling list (sticky), so the list's scrollbar no longer shifts the rows
  under them; number cells and heads share padding; watch is a fixed column. Auto-scroll did nothing live: Whatnot is one
  app (Browse > Pokémon Cards changes the address in place, and the old check ran once when the script started), the tiles
  draw seconds after load (a pass that found none gave up), and more tiles load only when the grey `cursor-wait`
  placeholders under the last tile come into view (a jump that put the last tile at the bottom edge left them off screen).
  Now: the address is checked every 1.5 s (one pass per feed address, again after 5+ min away from the tab), and it scrolls
  like a person, 90% of a screen every 0.7 s, stopping after 4 steps at the bottom with no new show (80 steps max), on your
  own scroll / click / key, then goes back. The mock feed in scout-check is built that way (fails on the old code).
- Revisit vs Try (Derek, same night: "be more thoughtful about which rooms new to me are worth trying and which existing
  streams are best to revisit; it's margin that matters, so does dollar per hour"). Log re-read (181 sittings, net = market
  x0.8 - price - $0.50): a return visit ~$31/hr at 17% margin, a first visit ~$19/hr at 13%; which known seller is best is noise
  (past $/hr or margin vs the next sitting: corr -0.2 to 0.1, also with 5+ wins or 1h+ only); $25+ share held a little ($34/hr
  at 30%+ vs $22 under 10%); first visits by tile signal barely separate, small rooms (5-40) 15% margin vs 10% in bigger ones
  (more $/hr there). So the box has two groups, Revisit (sellers in the log) then Try (new to you), each sort inside both.
  Revisit scores margin (+2 at 4 pts over your average, +1 at it, -1 4 pts under), $/hr (+1 at your average, -1 under half),
  $25+ share, room size, $1 / singles; margin and $/hr are first pulled toward your average by the sample (`SCOUT_K_COST` $150
  of buys, `SCOUT_K_MS` 1 h: `mgS` / `hrS` in `scoutList`), shown raw with "14 won" / "1h" under them, faded and tagged "thin
  data" under 5 priced wins or 1 h. Try: room size, $1 starts +1 (was +2; $2 now 0), singles; badge "try" at 4. Columns 👀 /
  margin / $/hr / $25+; sorts Best fit / Small rooms / Margin / $/hr / $25+ cards. Stream titles were never logged, so each
  logged lot now carries the seller's last tile (`rec.show` {t, g tags, v viewers, c category, at}; `scoutTilesKeep`,
  localStorage `cardcomp_scout_tiles`, 6 h, 300 sellers): re-read which kinds of new room pay once a few weeks are in.
- Only what is on air (Derek, 2026-12-15: "the list is showing streams that are ended or not online; it needs to be exactly
  what is online right now"). Two holes: Followed Hosts also lists scheduled shows ("Today 5:45 PM" and a follower count, no
  "Live · N"), read as live; and a feed tab left open keeps the tiles it drew at load, ended shows included, while the resend
  once a minute kept them fresh for as long as the tab stayed open. Now a tile counts only with "Live · N" (or "N watching");
  each show carries `at`, when this page first drew its tile or its title / viewers last changed; scout-bg.js shows only
  those within 7 min (`SCOUT_FRESH_MS`); and a feed tab (`?feedId=`) in the background reloads itself once its tiles are
  5+ min old (`refreshDue`: hidden, not auto-scrolling, no input of Derek's there for 2 min; never a stream page). A
  hidden tab draws only the first screen of tiles: the rest come when Derek looks at the tab (auto-scroll). Unverified
  live: whether Whatnot updates a tile's viewer count in place (if so, those stay fresh without a reload).
- `node scripts/scout-check.js`. Extension 0.9.91 (rebuilt 2026-12-28 from PR 171, first written as 0.9.37).

## Confirm wins (CONFIRM in index.html, extension/phonereads.js)

Derek, 2026-12-15: "showing me what the card comp tool picked up on scan and then its likeliest matches. Then I'm in a position
to confirm what that is, and that allows us to backfill and update our purchase logs"; then "make sure the ui is well built and
easy/intuitive to use, no unnecessary fluff". Spec: the Claude Doc "Spec: confirm purchases from scans". Replaces the Pull
Sheet's Fill In tab (never used). Desktop review only; phone wins and phone scans are included.
- Queue (`cqList`, `cqWhy`): your single-card wins with no card, opened only (`lab:"view"`) or likely another printing; never
  tapped, set by hand (`fixed`), cart lots or "none of these" (`nc`). Wins with a scan first, then price paid. On the real
  log 2026-12-15: 511 wins, $9,882; 240 with a scan, 20 more with a card named in the lot title.
- `lotRow` keeps, for those wins only: `rc` (the scan on the log row: read, scan pick, ids, picture top / sure / group; one
  RECOG line), `sc` (seller's condition line), `nc` (log `noCard`).
- The log read the app gets is slimmed (`readSlim` in store.js, PR 173: no `room`, reading cut to its pick, since the whole
  log passed Chrome's 64 MB message limit); an unconfirmed win keeps its reading's read, first 8 ids and picture top / score /
  sure / group, so the queue still has desktop scans.
- Phone scans not on the log row: `cardcomp-reads-get {req, wins:[{k, seller, from, to}]}` -> `phoneReads` (phonereads.js,
  read-only): lists `phone-reads/<local day>` once per day, fetches only files whose HHMMSS is inside a window (lot start
  - 2 min to sold), keeps reads of that seller in it, returns a compact copy. The app asks 25 wins at a time on open and
  caches per win in localStorage `cardcomp_confirm_reads` (wins before 2026-10-28 skip: no journal then).
- Candidates (`cqCands`, max 6): points per clue: tapped on the phone during the lot 6, sure picture 5, scan pick 4, the card
  opened 3, unsure picture 2, then picture ranking and the scan's list. No scan: a card named in the lot title (`lotQuery` +
  a "4/102" number). Search (`cqFind`): name words through `msq`, a number token filters by number and printed set size.
- Nothing is preselected and nothing saves without a tap (blank beats wrong). Tap or 1-9 picks, a second tap or Enter
  confirms; printing chips (default: the finish the scan read, else the printing opened, else the cheapest, never 1st Ed
  by default), condition chips (default the seller's line, else NM). Price check under the pick: paid as % of that
  printing's market, amber under 40% (`OFF_PCT`) or over 2x; graded lots (`cqSlab`, title words slab / PSA / CGC / BGS /
  graded) say the market is a raw copy's instead.
- Save: held `CQ_HOLD_MS` (4 s) with Undo (Z), then `fixLotCard` (the shared core of `assignPick`, label "fixed",
  `confirmedFrom:"queue"`) + `cardcomp-log-edit` with a `req`; None of these = `rowPatch {noCard}`. A refused save (ack
  ok:false, matched by `req`; the relays echo `req` since 0.9.38) restores the row and says why; no reply in 60 s says so
  and keeps it. Pending saves flush on close, tab hide and pagehide. Saving needs the extension (`WN_EXT`).
- Keys: 1-9 pick, Enter confirm, N none, S skip (to the end, this session), Z undo, / search, Esc (clear pick, leave
  search, close). The read-now triggers (right-click, `) are off inside it.
- Downstream unchanged: the Sales Tracker reads the log hourly; the purchases export now carries the card's SKUs for the
  Pull Sheet's "Match CardComp costs". The market saved is today's catalog price (no per-day price history in the app).
- Second pass, same day (Derek: "I don't see anything that costs $570 on this date" / "a lot of these have no scan, so I
  can't make a confirmation"). The queue read this browser's lots only (newest 4,000, back to Dec 1: 131 of the log's wins);
  `cqLoadLog` now reads every win from the log on open (14-day `cardcomp-log-export` windows, every 30 min at most; the
  export and the queue share one reply slot, so `exportRead` runs one request at a time) and keeps the unconfirmed older
  ones in localStorage `cardcomp_confirm_wins` (`cqRows` = this browser's lots + the log's wins older than them). Groups
  (`cqGroup`): 0 something to compare (a scan, the card opened, a card in the title), 1 "Did you win this?", 2 nothing to
  go on, folded behind "show N with no scan" in the header. The $570 livetaxi lot (Dec 3) was a phantom: the phone first
  saw it already sold (2 ms long, start price = final, no lead); 69 log wins ($2,432) have no sign Derek bid. `lotRow`
  `nb` (never led, bid, set a max or tapped) / `fs` (first seen sold, under 5 s); `cqAsk` rows ask first: Not my win (X)
  = log `rowPatch {me:false, notMine}` (the Sales Tracker counts only `me && sold` rows, the export and stats only `me`;
  store.js keeps notMine across device copies and forces me false), Yes (Y) = `mineOK`, the win stays to confirm.
  Real log 2026-12-15 (Pacific time, phone scans read): to confirm 319 ($4,530), did you win? 70 ($2,433), no scan 122 ($2,919).
- Phantom wins stopped at the source (Derek, 2026-12-15: "Merge and fix"): bridge.js marks a lot never seen running before
  its end screen (`lot.live`) with `seenSold` on the lot end; `finishLot` keeps `me` for such a lot only with a sign Derek
  bid (a lead, `placedMax`, "me" in `hist`, a bid tapped here), else logs it sold, `me:false`, `wonUnseen:true`. In the log
  64 of 92 phone wins first seen sold had no such sign. Since 2026-12-22 (a fake $670 Giratina, pokedexboyz_tcg: on screen 2 s, one running frame, then "You won") the rule covers any lot, not only one first seen sold; and a lot under 2 s with no bid history that repeats the last logged lot's seller, title and price within 3 min is not logged (`lotRepeat`; Kyogre-EX $120 was logged twice). phone-check section 6. A lot renamed onto its sold screen (title unreadable while it ran)
  still counts as seen running. Bridge 0.16.16 (reaches the phone through the site); phone-check section 6.
- Scan pictures (Derek, 2026-12-15: "i want to see the image of what was scanned, the text doesnt help because im not sure
  the text is correct"): `extension/scanpics.js` `scanPics(wins)` (`cardcomp-scan-pics`, relays echo `-ack`) returns, per win,
  this computer's frames from the card reader's own IndexedDB store (30 days, local; that seller, lot start - 2 min to sold;
  cut to the model's box + 6%, 420 px tall) and the pictures saved with wins in cardcomp-data
  `scan-pics/YYYY-MM-DD/<lot start ms>-<seller slug>.jpg`. Saved: a desktop win on `cardcomp-log-save` (`scanPicSave`, once per
  lot, never a phone row) and a phone win at lot end (bridge.js `cropKeep` keeps a ~25 KB crop of each read for 20 min,
  `cropSave` puts the newest one of the lot; only a lot seen running, led or with a max). Phone scans before 2026-12-16 kept
  text only: no picture exists for them (`CQ_PIC_FROM`, said on screen). Confirm screen: "What was scanned" above what it read,
  thumbnails per scan, click to enlarge (Esc closes it first); pictures held in memory only (`CQ_PICS`, 40 wins), fetched for
  the current win and the next 3. Bridge 0.16.17, extension 0.9.40; confirm-check sections 2-3, phone-check 3e.
- Stack cards (Derek, 2026-12-15: "of the cards that were uploaded to TCGplayer, these cards didn't have a cost. Thus,
  those cards are likely candidates to match with the missing, unmatched purchases on CardComp"; "sometimes I'll offset days
  of when I upload light play versus near mint, so it might take a week"). The Pull Sheet (cardcomp-data `pull-sheet/`,
  `sendOpenRows_`, run by every Match CardComp costs) writes `locations-open.json` to cardcomp-data: Locations rows with no
  cost intaken in the last 120 days {b, pos, n, num, c, pr, sku, q, d} and `landed` (each matched purchase key -> batch).
  `extension/locopen.js` (`cardcomp-locs-get`, read-only, 10 min cache) adds set / number / market by SKU from
  pricecheck.json (Locations has no set column; a SKU no longer listed gets none). App `//CQLOC-BEGIN`: rows tied to a
  catalog card by `invIndex` (rows it cannot tie are left out, never guessed); a row is offered for a win only when intaken
  0-30 days after it AND in a batch where that seller's wins landed (same stream within 8 h ranks first) or the card is one
  the scan suggests (then the scan tile gets "in your stack: batch 41 #7"). Others show as "In your stack, no cost yet";
  picking one takes the row's printing and condition, the log edit carries `card.loc {b, pos, sku}`, and the row is not
  offered again on this computer (localStorage `cardcomp_confirm_locused`, 21 days). Extension 0.9.41; confirm-check 4.
- Skipped / Done / sort / copies (Derek, 2026-12-15: "need a way to revisit previous selection or to review skipped"; "sort
  'to confirms' by date, by dollar value"; a Korean Umbreon V: "need to be able to edit that"). Tabs To confirm / Skipped /
  Done. Skip is kept (localStorage `cardcomp_confirm_skip`) and the win leaves To confirm. Done (`cardcomp_confirm_done`,
  `cqHist`, 800 newest) keeps each decision with the win as it was queued; `cqLoadLog` adds decisions read from the log
  (`cqHistOf`: card `confirmedFrom:"queue"`, `noCard`, `notMine`, `mineOK`; store.js `readSlim` keeps their scan). Open
  (`cqReopen`, `CQ.rev`) shows the win with the old choice selected: Save change, card -> None of these (`clear` + rowPatch
  in one `editLog`), Not my win -> "It was my win after all" (rowPatch `{notMine:0, me:true, mineOK}`, back in the queue).
  Sort chips Best first / Newest / Oldest / $ high / $ low (`cardcomp_confirm_sort`; lists: Latest decided). Copy chips EN
  or JP (this card) / 中 / 한, starting on the language the scan read: a copy saves "한 <card>" with `fl`, priced like a
  Chinese bid (`zhLookup` + `zhPick`, played by the tier ratio, `zh` sold / listed / none), unpriced when nothing is found,
  never at the English market; Confirm waits for the lookup.
- Pictures newest first, each with what it was read as (scanpics.js `n`); `cqPicWarn` when a later scan read another card
  (Derek, 2026-12-15: three desktop pictures of a Mega Starmie, the win was the Mewtwo VSTAR the phone read at 3:17, no
  picture kept) or the picture is from before the lot started. Extension 0.9.42.
- First pass fixes (Derek, 2026-12-15). "Didn't advance me onto the next": the phone and desktop logged one lot with titles
  differing in spacing ("pokemon singles  #8"), so the copies never folded; titles now compare with spacing and case folded
  (`lotTwin` / `lotTitle` in index.html, `lotTitleKey` in store.js `sameLotAcross`, so the log edit reaches both rows), and
  `cqUntwin` drops a copy of a decided win and one of each pair still in the queue. "Typing into the search is jittery":
  every repaint rebuilt the box from the last search (trimmed, so a space vanished); the live text and selection now win
  (`CQ.qv`). "Same search logic as cardcomp": `searchCards(parsed, o)` is the main box's engine split out of `run()`
  (`cqFind` calls it with every mode / era, `o.all`, same order as `render`; the other language when nothing is found).
  "Only able to confirm easily with a picture": Best first puts wins with a scan picture on top (`cqLoadHas`: the
  scan-pics message with `count:true` -> `scanHas`, counts only, local frames 35 days + saved pictures, 150 wins a call;
  header "with a picture N"). The header's count pills (to confirm / did you win? / with a picture) are filters (Derek, 2026-12-15: "some of these tabs are not tappable"): a tap shows only those wins (`CQ.only`), a second tap shows all; counts stay whole. "Can't select option 8": on "Did you win this?" picking a card is allowed and its Confirm
  also saves mineOK. Extension 0.9.44.
- Purchases to the Pull Sheet by itself (Derek, 2026-12-16: "instead of manually loading purchases into pull sheets ... we
  can automatically push it in now"). `purchasesBuild` is the "export purchases" CSV (same columns, `me` wins only, so "Not
  my win" is out and confirmed picks are in); `purchasesSync` sends it to the extension (`cardcomp-purchases-save`, relays
  echo `-ack` with `req`), `extension/purchases.js` `purchasesSave` writes `purchases.csv` to the PRIVATE repo cardcomp-data
  (main; ghToken; refuses anything not starting with the export's header, empty or over 8 MB; skips an unchanged file under
  a day old; sha conflict re-read once). Runs only with an "export purchases" click: the automatic runs (90 s after load, on
  opening the dashboard, 3 min after a confirm) each read the whole log (100+ MB in 14-day windows) and froze the page and the
  extension's scans live (Derek, 2026-12-15, hours after: "freezing up around the time of first scan"), so they are off
  until a light way exists (e.g. only new days read, older wins cached); state in localStorage
  `cardcomp_purch_sync` (the export button's hover). The Pull Sheet pulls it at the start of Match / Fill everything / intake
  (cardcomp-data pull-sheet/README.md). Extension 0.9.45; purchases-check, confirm-check.
- Confirm wins, evening fixes (Derek, 2026-12-15 evening, extension 0.9.46): "only confirm cards that we KNOW we won, not confirm if a card
  was a win or not": wins with no sign of a bid (`cqAsk`) are left out of the queue entirely (`cqWhy` ""), no "did you win?"
  pill. Twins with different titles (dragonsdenshop 2026-11-27: phone "ALL SALES FINAL.", desktop "Bid #22"; 27 phone taps
  stayed "no card" on the desktop copy) fold when they ended within 20 s, same seller / price / winner (`lotTwin`, store.js
  `sameLotAcross`; same title keeps 2 min). Pictures: `cqPicKeep` leaves out pictures read as another card than the scans /
  the card opened (when one matches) and from before the lot (when one is inside it), and says how many; scanpics.js pairs
  the k-th frame of a read number with the k-th read of it (a lot's record holds the pre-start reads too, numbers repeat:
  a Starmie V picture said "read as Charizard VMAX"); `scanPicSave` saves the frame read as the card logged, else the newest
  inside the lot.
- Entry: dashboard header "confirm wins N" (hidden at 0), or cardcomp/#confirm. Extension 0.9.39 (phone scans, `req` echo,
  `noCard` / `notMine` / `mineOK` kept when log rows merge). `node scripts/confirm-check.js` (36 checks). Next (spec PR 2): save a small crop of
  the card on each win so the queue shows the actual scan.

## Feedback thank-yous (extension/feedback/)

Derek, 2026-11-06: "see all the feedback and generate a thank-you to send to each one; show what they said, a suggested
response, approve or disapprove". Kept in this repo and extension on purpose (same key, hosts, relay and Options page;
its own folder, hook lines in bg.js tagged `FEEDBACK`). Scope (Derek): only feedback with words and a buyer name, last
14 days (`FB_DAYS`). Replies to feedback are not public on TCGplayer; Derek messages the buyer directly. Derek: "I can't
unsend a message", so no batch send and the safeguards below; a wrong send is the one failure that matters here.
- `feedback.js` (content script, manifest match `store.tcgplayer.com/admin/*`, own case-insensitive path check: the nav
  link is `/admin/seller/feedback`, the page also answers at `/admin/Seller/Feedback`, and match patterns are
  case-sensitive; 2026-11-06 it never attached from the link): the old server-rendered admin page, a
  plain `table.dTable` (seller, order link, order date, rating, comment or `<i>No Comment Left</i>`, user), 25 rows a
  page, `?page=N`; pages 2.. are fetched with the same login until a page is all older than the window (max 6); a reply
  with no feedback table means signed out (shown, nothing offered). Inbox above the list, portal look (white, blue):
  per row thumbnail (`tcgplayer-cdn .../product/<pid>_200w.jpg`, pid from the order's product link), buyer, stars,
  cards, "N orders in 14 days" (unique orders per user in the window, worded or not), what they said, the draft in a
  textarea, Send / Skip / redo / shorter. 1-3 stars first, red bar, "reply within 48h: Nh left" from the order page's
  feedback date. Amber "check" line (`flagsOf`): refund / discount / $ / link / credit the feedback never mentioned, an
  apology on a 4-5 star, over 420 chars, mentions automation; never blocking. Send: 3 s countdown, tap again cancels
  (`window.__ccfbCountdown` for tests); then storage is re-read (another tab may have sent it), the day cap
  (`FB_DAY_CAP` 10, sends + unsure since local midnight) checked, the order locked as `sending` in
  `chrome.storage.local.fbDone` BEFORE the extension is asked, and the row's comment + user go along as `expect`.
  Outcomes: `sent`; `clicked:true` without confirmation -> `unsure` (row links to the order, never offered again); a
  refusal before the click unlocks and can be retried. Done list keeps `{at, how, user, text}` 90 days; the footer's
  "replied from here" expands to the last 15. All caught up collapses to one line. Posts `cardcomp-fb-pending {n}`
  for the icon badge.
- `feedback-bg.js` (imported by bg.js, `fbHandle` for `cardcomp-fb-*`): `fbDraft(row, style)` calls api.anthropic.com
  with the Options page key (storage name kept from the experiment that first added it), `claude-opus-5-5`, effort
  low, `fallbacks:"default"` (beta `server-side-fallback-2026-07-01`); system prompt with two of Derek's real replies
  for the voice, plus `FB_NEG` on 1-3 stars (acknowledge, make it right, ask what would fix it, never a rating ask),
  "one short sentence" for `shorter`, a repeat-buyer line; user turn = buyer, rating, dates, feedback, the order's
  cards; a `refusal` stop says "write it by hand". One background tab for order pages (`fbTab`, id in
  `chrome.storage.session`), reused for reading and sending. Badge: `fbBadge(n)` from the panel, and `fbCheck` on an
  hourly alarm (`alarms` permission) fetches page 1 with the login cookie and parses it with a regex
  (`fbParseHTML`, no DOMParser in a worker); no table = signed out = badge cleared.
- `order.js` (content script, `sellerportal.tcgplayer.com/orders/*`, a Vue app): on load posts `cardcomp-fb-order-info`
  (cards + product ids from `OrderDetails_ProductList_ProductLink`, feedback text + date, buyer) once the product list
  rendered; on `cardcomp-fb-fill` first `matches(info, expect)`: the page's feedback text must equal the row's
  (case / punctuation ignored) and, for two-word usernames ("robert s78A1F72"), the buyer's first name must fit (a
  one-word handle like xMissAlyssax says nothing); any mismatch refuses before the drawer opens. Then clicks
  `OrderDetails_CustomerDetails_btnContactBuyer`, picks General Inquiry (`li[role=option][aria-label]`), sets the
  textarea through the native setter + `input` event (v-model), clicks `OrderDetails_ContactBuyer_ButtonSendMessage`,
  and replies `{ok, clicked:true}`: ok only when the drawer closed or the box emptied within 10 s; otherwise the
  failure is named, bg.js brings the tab forward with the text still in the box. Uses the page's `data-testid` labels,
  never text heuristics. The Messages tab's thread drawer is not used (renders on demand; the order page has everything).
- Issue replies (Derek, 2026-11-06: "structure responses to issues from buyers: condition issues first, lost orders,
  wrong item; input the card, the condition and what I sold it for, pull the lower-condition price"): `thread.js`
  (content script on `/messages*` with messages.js; mounts when the address carries a thread id, also on in-app
  navigation (600 ms poll + popstate; the Messages area is one app), and drops the panel when the id goes). Reads the
  thread (order link `linkMessages_Home_OrderDetailsSellerOrder`, subject `h3.typography-heading-lg`,
  `li.sp-messages-thread-message` header "Message From <X>" + `.typography-detail` date + `__body`, newest first on
  the page, reversed), the order through `cardcomp-fb-order` (order.js also returns `items` {name, pid, price = TCG
  MP Price column, qty, ext}, `edd`, `shippedAt`, `tracking` ("" = No Tracking Number), `orderDate`, `status`,
  `method`; `items` folded by product id, since the product table is on the page twice and every card showed twice
  live 2026-11-06). Types: condition / missing package / wrong card / missing card (a card left out) / other, guessed from
  subject + buyer words (`typeOf`), changeable. Condition: per card tick, arrived condition (DMG default), "one grade
  lower" ticked under `SMALL` $20 charged (Derek: a cheap card graded lower is paying $1-2 for a better review; a
  high-value card is priced as described), value = `cardcomp-fb-price` (bg -> `tcgFast`, every condition of the
  printing parsed from the line's last segment) market, else the cheapest listing of that condition, else NM x
  mid-era tier (`TIER`), refund = ceil(charged - value) per copy (qty shown), extra typed by Derek (no default),
  total. Missing package (`missingFacts`, current policy from the Refund and Return Policy Derek pasted): wait-until
  = estimated delivery + 2 business days; reported within that window Derek may ask them to wait, past it or
  reported later = refund now; tracked-delivered = TCGplayer. (The 2020 article's 8 business days is superseded.)
  Draft: `cardcomp-fb-issue` -> `fbIssueDraft` (opus 5.5, effort medium): `FB_ISSUE_SYSTEM` = Derek's voice from
  two real threads + the rules (photos may be asked for, never required; return shipping always on Derek; returns
  agreed in the thread first; 30-day window; the playbook by type and stage) + "other" cases (cancel after shipping
  = refuse the package, damaged in transit, counterfeit = TCGplayer, remorse / price moves / wrong address = no
  refund). The user turn carries the numbers verbatim, the wait-until facts, the address or "not on file, do not
  invent one", the last 12 messages. Safeguards (Derek: "same scrutiny; I can't unsend"): `issueFlags` amber line
  (an amount not among the panel's numbers, a ticked card the draft never names (live 2026-11-06: Slowking ticked, the
  draft apologised for a Ponyta from the thread), a photo made a condition, ratings talk, return-to-sender wording, long),
  live as he edits; `S.draftFor` {tid, order, n} at draft and at send the address, the order on the page and the
  message count are checked again (another thread, or the buyer wrote since = refused); lock in
  `chrome.storage.local.fbThreadSent[tid:nMsgs]` (a second send at the same point is refused; 60 days; `DAY_CAP`
  10); countdown; `fillAndSend`: press the top `btnMessages_ThreadMessage_Reply`, the box appears above the list
  (`[class*="thread-reply"] textarea`, no test id on the live page: seen only in Derek's screenshot, the save had it
  closed), native setter + input, the button whose text is "Send" inside it; sent when the message count grows, the
  box goes or empties within 10 s, else "unsure" with the text left in the box. After a send `nextStep` says what
  the message did not do: the refund on the order page (Partial Refund, reason Product - Condition Issue / Full
  Refund / ship or refund the missing card). Return address: Options page `fbAddress` (never in the repo). Checks:
  section 5 on `scripts/feedback-mock-thread.html`. Rendered at 1280 (scratch). Not yet verified live: the reply
  box's markup.
  Wrong order on a thread switch (Derek, 2026-12-09: clicking from Ernest Esplana's thread to John Williams's, the panel
  listed Ernest's 5-card order under John's one-card condition issue): the page draws the new thread's subject and
  messages before its order link, and the panel read the first order link in the document. Now `readThread` reads only
  what is on screen around the one order link showing (two links showing = mid-swap, no read), `readSettled` waits for
  the same read twice 0.7 s apart, the page is read again after the order page loads (another order showing = start
  over once), the order page's buyer must share a name word with the thread's sender (`sameBuyer`; else a red note, no
  cards, "use this order anyway"), and Draft refuses when the page shows another order. feedback-check section 5
  (148 checks; the first new test fails on the old code). Extension 0.9.27.
  The real cause (same day, after 0.9.27 showed no panel at all): the Messages list stays on screen behind an open
  thread in TCGplayer's new layout, and every list row carries an order link with the thread's test id
  (`linkMessages_Home_OrderDetailsSellerOrder`). Before 0.9.27 the first one in the document, the list's top row
  (Ernest), was read as the thread's order; 0.9.27 saw several order links showing, took it as mid-swap and never
  mounted. `inListRow` now skips a link whose row also holds a `linkMessages_Home_Thread` link. The mock thread page has
  the list in front of the thread; feedback-check 149 checks (fails on both older versions). Extension 0.9.28.
  Late order link (CI, 2026-12-18): when the order page answered fast, the buyer check's second read settled before the new
  thread's order link was drawn and the panel stuck on the old order's "is X's" note. It now watches the page up to 5 s for
  the link to change before showing that note. feedback-check draws the link 2.6 s late (fails on the old code). Extension 0.9.48.
- Repeat buyers (Derek, 2026-11-09: "keep track of repeat customers, how often they've purchased; just a count, most
  buyers are new"): `fbBuyers` in chrome.storage.local (key = name lowercased, spaces collapsed -> {name, orders:
  {orderId: {at, total}}}), fed by the Options page CSV import (TCGplayer's Order List export: Order #, Buyer Name,
  Order Date "Monday, 09 November 2026", Total Amt; `fbParseCSV` handles quoted commas; Derek's 2026-11-09 export:
  2,932 orders, 2,644 buyers, 121 repeat, back to 2025-10-30) and by every Orders list row (`orders.js`, the
  `OrderIndex_Table` rows: order link, buyer, date, total; MutationObserver re-badges on re-render) and order page
  (order.js, buyer + Order Amount) seen; idempotent on order id (`fbBuyersMerge`). `badge.js` (listed before each
  portal script) draws one chip for repeat buyers only: "3 orders · $37.29" (count and lifetime spend; Derek, 2026-11-10:
  "total $ spent, like LTV; last order date and $; 1st order date and $") blue, gold from 5, nothing on a first order; on a
  list row the count and spend are as of that order (`before` / `spentBefore`: exact Orders-list times order strictly, so two orders on one day read 2 and 3; a date-only import time on the same day counts; a list row's exact time replaces the import's midnight). Hover / focus / tap opens one shared card (`#ccbuypop`, fixed, flips above near the bottom): name, lifetime $, orders, avg, First / Last rows with date and amount (`firstTotal` / `lastTotal`), "this order was their 2nd · $27.29 by then" on list rows. `detail(stats)` is the same as a plain line ("first ... · last ... · avg ..."), under the name on the order page and the thread panel header. Shown on the
  Orders list, the order page's Buyer block, the thread panel header (with the buyer's name) and the thank-you inbox
  (replaces the 14-day "N orders" tag when the history knows the buyer). Both drafts get `history` ("3 orders since
  Oct 2026, $37.29 total, last Nov 9, 2026": warmth, no discounts). Messages: `cardcomp-fb-buyers-merge`,
  `-import` (CSV text), `-buyer` {name, at} -> stats, `-summary` (Options page line). Checks: section 1 (parser,
  merge, ordinal, LTV) and section 6 (mock Orders list, re-render, hover card). Extension 0.9.13; 0.9.14 adds the feedback history and Customers page below.
- Orders list is a grid now (TCGplayer, 2026-11-10; Derek: "looks like an update to the orders page"): the table labels
  are gone (`OrderIndex_Table` / `OrderIndex_Table_OrderLink`), the grid uses `OrderIndex_Grid` /
  `OrderIndex_Grid_OrderLink`, `tr.tcg-grid-row`, and every `td` carries `data-grid-header-value` (orderNumber, buyerName,
  orderDate, orderStatus, shippingType, productAmount, shippingAmount, totalAmount, rowActions). Dates read "Nov-09-2026",
  no time (parsed as local midnight, so the list no longer gives exact times: same-day orders of one buyer both count,
  like a CSV import; the order page still gives the time). `.tcg-grid-row-cell-content` is nowrap + overflow hidden at
  a fixed column width, so orders.js appends the chip inside it and sets that one cell to wrap. orders.js reads both
  layouts (labeled cells first, positions as the fallback). Extension 0.9.15; feedback-check section 6 has a grid mock.
  The address now carries the query (`?searchRange=LastThreeMonths&page=1&size=25&sortBy=...&qfid=All`). Only the list
  was re-saved: the order page, Messages and thread pages were not checked for the same change.
- A row counts itself (Derek, 2026-11-10, danny lu's two Ready to Ship rows read "5 orders" and "7 orders": "where does
  6 go?"): the grid row asks with a date-only time (Nov 9, midnight) while the history held that same order at 7:39 PM
  from the old table, so `o.at <= at` left the row's own order out. `fbBuyerStats(m, name, at, order)`: the order asked
  about always counts; when the history has its exact time (`fbExact`) that time replaces the row's date; a date-only
  question counts every order of that day (by `dayStart`), an exact one counts earlier times plus that day's date-only
  orders. orders.js passes the row's order id (`ccBuyer.stats(name, at, order)`, the same field the feedback join
  uses). Extension 0.9.17; checks in feedback-check section 1.
- Background tab hijack (Derek, 2026-11-12: "the feedback page is redirecting me to an order automatically"): `fbTab` reused
  the tab id saved in session storage whatever had happened to it. That tab is brought forward after a send that needs a
  look; Derek kept using it, opened Feedback in it, and the inbox's order reads navigated it to an order page under him.
  `fbWorkTab(url, win, avoid)` now reuses the saved tab only when it still shows the address the extension last put
  there (`fbTabUrl`, compared without query / hash), is not the active tab and is not the tab that asked (`sender.tab.id`,
  passed as `avoid` by the order read, the send and the thread lookup); otherwise it opens a new background tab and saves
  that one. The Messages-list lookup (`fbThread`) goes through the same helper. Extension 0.9.19; feedback-check section 1.
- Failed sends stay in the background unless there is something to see (Derek, 2026-11-13: the "redirect" was a failed
  thank-you send bringing its order tab forward). bg.js now brings the order tab forward only when order.js reports
  `typed:true` (the message is in the box: no Send button / Send disabled) or `clicked:true` (pressed, unconfirmed). A
  refusal before typing (match check, Contact Buyer button, drawer, subject, message box) stays in the background and
  the reason shows beside Send ("not sent: ..."). Extension 0.9.20.
- Order page moved things (TCGplayer, found 2026-11-13 from Derek's save after a hand send, order 13C4A8): every
  thank-you send since Nov 6 had failed at "no Contact Buyer button". Contact Buyer moved into the page header
  (`OrderDetails_Header_btnContactBuyer`; was `OrderDetails_CustomerDetails_btnContactBuyer`), the buyer into General Info
  (`OrderDetails_GeneralInfo_Buyer`: "Buyer Info" + `<p>name</p>`; was `OrderDetails_CustomerDetails_BuyerDetails`), the
  feedback block too (`OrderDetails_GeneralInfo_Feedback`; Text / Date / Rating / FullHeart labels unchanged), and Order
  Date reads "Oct-31-2026" with no time (kept as "10/31/2026"). The drawer, subject list, textarea and Send are
  unchanged; after Send the button spins, the drawer closes and a "Message sent" toast shows, which the existing
  "drawer closed" check sees. order.js reads both layouts (new label first; `buyerName()`); the chip host follows the
  buyer. Checked on the real save (buyer Patrick Eubanks, feedback, rating, date, Contact Buyer found) and on the mock
  with `window.__mockLayout = "header"` (feedback-check section 3: read, chip, a full send, the name check). The live
  send itself is still to be confirmed by Derek. Extension 0.9.21.
- Open-order totals (Derek, 2026-11-10: "a sum of the orders whose status is Ready to Ship: product, shipping, total; as
  I generate a new pull sheet this is the sales I've made"): orders.js `openBar(rows)` draws `#ccopen` after
  `OrderIndex_QuickFilters_Container` (else before the grid / table): count, product, shipping and total of the rows on
  the page with status Ready to Ship (cells orderStatus / productAmount / shippingAmount / totalAmount; table fallback
  positions +3 / +5 / +6 / +7 from the order link). The Orders menu badge (`[data-testid=linkOrders] .tcg-badge`) is
  the open-order count: larger than the rows summed -> amber "N of your M open orders are on this page" (25 rows a
  page), none on the page -> says so, no badge and no rows -> no line. Repainted only when its HTML changes (the body
  observer would loop). Saved page 2026-11-10: 14 orders, $413.29 / $4.47 / $417.76, matched by hand. Extension 0.9.16.
  TCGplayer Direct (Derek, 2026-11-17: "I just got into the direct program; break down normal versus direct"): a Direct
  order carries the lightning icon beside the order number (`[class*="direct-order-icon"]`, tooltip "Direct Order") and
  the status "TCGDirect - Processing" while open. The bar has one line per kind: Ready to Ship (not Direct), Direct (icon
  or TCGDirect status, not shipped / delivered / cancelled / refunded), and Both. The Orders badge counts only the normal
  Ready to Ship orders (saved page: badge 6 = the 6 Ready to Ship; 14 Direct beside them), so the "N of your M" note
  compares Ready to Ship only; Direct has no count to compare with, so when the page's last row is an open Direct order
  the bar says more may be on the next page. Grid layout (5 aligned columns); its style has an id and wins over an older
  copy of the bar's style. Saved page: Ready to Ship 6 / $62.13 / $4.47 / $66.60, Direct 14 / $157.15 / $0 / $157.15,
  both $223.75, matched by hand. Extension 0.9.22; feedback-check section 6.
- Feedback history + Customers page (Derek, 2026-11-10: "a dashboard with a leaderboard of my top customers and relevant
  stats; on the order sheet what the customer has said about me"): `fbFeedback` in chrome.storage.local (order -> {u, r,
  c, at}), fed by every row the inbox reads (`cardcomp-fb-feedback-merge`), the hourly badge check (page 1) and
  `fbFeedbackLoad(full)` (`cardcomp-fb-feedback-load`: Feedback tab pages with Derek's login, full = every page until an
  empty one, cap 400; else stop at the first page with nothing new; no table = signed out). `cardcomp-fb-buyer {name, at, order}` replies
  carry `fb` (that buyer's feedback, newest first) even for buyers with no order history. Join by ORDER ID first (the
  buyer's orders in fbBuyers plus the order on the page), username second: feedback rows carry the TCGplayer username
  ("robert s78A1F72"), orders the buyer's name, so a username match alone found almost nothing (Derek, 2026-11-10:
  "single-time customers leave a review off one purchase, we've been missing them"). order.js also merges the page's
  own feedback (rating = count of `OrderDetails_Feedback_FullHeart`, text, date "11/5/2026, 4:17:12 PM (PST)", `fbDateMs`
  takes the leading date) into the history, so the panel shows on the first visit. The hover card lists "Feedback for
  you: N ratings · avg X★" plus up to 2 worded ones; `ccBuyer.said(stats, order)` is a VISIBLE panel (blue edge, red
  when a rating is 3 or under, "· this order" on the page's own, up to 3 worded) under the name on the order page and
  thread panel, shown for any buyer with feedback, one order or many, the inbox row shows "earlier: 5★ “...” (date)" for
  feedback before the current one, and `line(stats, skipOrder)` gives the drafts the earlier ratings and newest words.
  `feedback/customers.html` + `customers.js` (extension page; Options page link, inbox footer "customers ↗";
  `cardcomp-fb-customers` returns both stores): tiles (repeat buyers, revenue from 2nd+ orders, avg order, median gap,
  came back within 90 days of a first order 90+ days old, feedback avg / worded %, revenue share of the top 10% of
  buyers (needs 10+), % of orders with feedback + median days order -> feedback), monthly columns new vs returning
  buyers (empty months kept; hover tooltip; table view), cohorts "Do first-time buyers come back?" (first-order month x
  2nd order within 30 / 60 / 90 / 180 d, sequential shade --heat0 -> --heat1, blank until the month is that old),
  regulars gone quiet (3+ orders, silent 2x their median gap and 60+ days), ratings bars + latest 1-3★ with words,
  sortable leaderboard (lifetime with an inline bar scaled to the top buyer, orders, avg, first, last, since (amber
  "quiet" tint + ⚠ for an overdue regular), feedback (red at <= 3★); top 50, search, row opens the orders with their
  feedback). Dark mode (Derek, 2026-11-10): CSS tokens on :root, `[data-theme=dark]` and prefers-color-scheme; ☾ / ☀
  button, choice in localStorage `ccCustomersTheme`; the chart reads `--c-ret` / `--c-new` so each mode uses a
  validated pair (light #1849a9 / #d97706, dark #3987e5 / #bf8418 on #14181d, dataviz validator all pass).
  Checks: feedback-check section 1 (store, loader with mocked fetch) and 7 (page on mock data, theme toggle).
- Scan & Identify check: removed 2026-11-11 (Derek: "clicking review does nothing, did not detect obvious issues, this ui
  also blocks buttons on that left drawer. fix or remove"). Shipped in 0.9.14 as a likeness score per identified scan
  (scan photo vs catalog photo through the picture matcher, imgmatch.js), a fixed bar bottom-left and a "fix the next copy" helper.
  Live it never scored a row (40 scans: 0 scored, 8 "no score", the rest stuck "scoring..."), so "review" stayed
  disabled, and the bar sat over the page's Filters drawer. Never confirmed why the scores failed (the S3 scan photos or
  the matcher in the service worker; the cloud sandbox cannot load them). Removed in 0.9.18: extension/scan/, its
  manifest entry and the two S3 host permissions, the bg.js lines, feedback-check section 8; the strip script again removes
  imgmatch.js and the tcgplayer-cdn host with the rest of the experiment. If it comes back: start from a few real scan +
  catalog photo pairs (right and wrong matches) to prove the scores separate, and keep any UI out of the bottom-left
  corner and off the drawers.
- Options page: the Anthropic key field is wired in options.js (test via `cardcomp-fb-key-test`); return address `fbAddress`.
  RECOG: the field was moved out of the experiment's block on 2026-11-06, since the feedback replies use it too; strip-recog keeps it and the api.anthropic.com host.
- `node scripts/feedback-check.js`: fbDraft against a mocked API (prompt branches, parser, badge count), feedback.js on
  a mock Feedback tab (ordering, tags, flags, lock / unsure / refused paths, countdown + cancel, day cap, signed out,
  caught up, no key) and order.js on `scripts/feedback-mock-order.html` (match refusals, fill, unknown outcome) in
  headless Chromium plus messages.js on a mock Messages list and thread.js on a mock thread, orders.js on a mock Orders list and customers.html on mock data (142 checks). Rendered at 1280 (scratch). Live 2026-11-06: the first real Send went through
  ("✓ sent", Machamp VMAX), so the Vue drawer takes the programmatic subject pick and textarea input. Order ids link
  to the order page; "view message" links to the thread itself (`sellerportal .../messages/<id>`; Derek: the order
  page was the wrong place): `messages.js` (content script on the Messages list only, `/messages`) reads each row's
  `linkMessages_Home_Thread` + order link and posts `cardcomp-fb-threads`; bg keeps `fbThreads` (order -> rows, 300
  orders) and answers `cardcomp-fb-thread {order, since}` from it, else opens the list in the background tab and waits
  for the read; `fbPickThread` = newest General Inquiry seen since the send (an order can also carry the buyer's own
  thread), else the newest General Inquiry, else the newest row. The panel stores it on `fbDone[order].thread`, looks
  up recent sends that lack one on load, and falls back to the Messages list. The inbox is a work queue, not an archive (Derek asked): only pending rows render, the footer's "replied
  from here" lists the last 15 with links, TCGplayer's Messages tab is the record.

## TCGplayer payments -> cash forecast (extension/payments/)

Derek, 2026-12-01: the Sales Tracker's Cash tab forecasts the business checking account against the Amex, and TCGplayer's
payout schedule was the one input he had to copy by hand ("I'd rather not copy and paste it manually"). `payments-bg.js`
(imported by bg.js, hook tagged `PAYMENTS`) runs `payCheck` on an hourly alarm (`pay-check`, first run 2 min after the
worker starts): with Derek's Seller Portal login (`credentials:"include"`, no tab) it reads
`store.tcgplayer.com/admin/payment/loadpendingpayments` (the fragment the Payments page loads with `$.get`: Estimated
Future Payments, one row per scheduled payment plus "Not Scheduled", then a `totals-row`) and
`/admin/payment/sellerpayment` (Past Payment History, first 25 rows, server-rendered; the date sits in a `<span>`).
`payTable(html, title)` parses with regexes (no DOMParser in a worker): columns Estimated Transfer Arrival, Payment
Initiated On, Orders, Total Sales, Total Fees, Refunded Orders, Refunded Fees, Adjustments ("-" = 0), Payment.
It writes `payments.json` ({fetchedAt, source, future, past}) to the PRIVATE repo `pm-derek/cardcomp-data` (branch main,
same token as the log; payout amounts never go in this public repo) only when the numbers changed or the last write is
6 h old (`payState` in chrome.storage.local keeps the signature, the time and the last error). No table = signed out:
nothing written. The tracker reads the file hourly (Apps Script, `contents/payments.json`). Observed on Derek's bank:
payments land 2 business days after "Payment Initiated On", not TCGplayer's 4. `node scripts/payments-check.js` (mock
page with made-up numbers, mocked GitHub). Checked once against Derek's saved page locally (not committed).
Extension 0.9.23.

Late Direct RIs (Derek, 2026-12-22: an RI came back to San Francisco, "it's only by luck that I found this"). `ri-bg.js` (same
folder, alarm `ri-check`, hourly) reads `store.tcgplayer.com/admin/ro` (RI list: number, created, status; server-rendered) and, for
an RI not received yet, `/admin/ro/details/<ri>` (tracking, value, count; again while it has no tracking, or once it left the
14-day list), and writes `ri.json` {v:1, readAt, rows:[{ri, created, status, trk, value, cards, url}]} to the PRIVATE repo
cardcomp-data when it changes or every 6 h. GET only, never with filter parameters and never `rolistclearfilters` (TCGplayer
remembers filters, Derek would see them). Signed out, a filtered list or rows it cannot read: nothing written, the reason in
`riState.lastError`. The Sales Tracker (east-bay-scripts `v_ri.gs`) decides and emails: 6 and 8 business days after creation (it must
ARRIVE within 10), a newer one received first, or no read for 4 days. No USPS scans are read. payments-check section 3.
Extension 0.9.67.

## Price check and reprice alarm (extension/pricing/)

Derek, 2026-12-01: "can pulling the Live export be automated, so I can be alerted to big % differences?", then "tell me loudly
HEY UPDATE PRICES because something is spiking, or my Direct price is close to Direct Low and I should update to beat them by
1c". The Pricing page's Export From Live button is a plain download (main-built.31401.js `exportFromLive`):
`/Admin/Pricing/DownloadMyExportCSV?type=Pricing` (Staged: `DownloadStagedInventoryExportCSV`), the Pull Sheet's
`EXPORT_HEADERS`. `pricing-bg.js` (hook lines in bg.js tagged `PRICECHECK`) `pcCheck` reads it with Derek's Seller Portal
login on an alarm every 3 h (at most every 2.5 h; "Check now" on `pricing/drift.html` forces one), only while Chrome runs.
It works out no prices and makes no write call to TCGplayer; the Pull Sheet stays the only thing that sets prices.
- Market moves (`pcCompare`): per listed SKU `pcBase` keeps [price, market when that price was first seen, day]; flags a move
  of `thr` (15%, page setting 5-50%) worth $0.50+ across the copies, and listings 2%+ under market; "check first" on a
  30%+ move or a market 40%+ from the cheapest listing (the market price follows a few sales and can be pushed).
- Direct, mirroring the Pull Sheet's rules (pull-sheet/README.md 2026-11-17 / 11-27; `PC_DIRECT`, drift page only): NM / LP
  rows with a Direct Low and market $2.50+. Undercut = another seller's Direct Low under your price and 1 cent under it is
  still >= market x1.02 (Follow Direct Low down, Pricing AE70 = 1.02; Derek, 2026-12-01: "I'd rather sell the card and have
  more cash and throughput than save that 3%"; era premium left out, so vintage may stop higher). Room to raise = Direct Low
  above you, target 1 cent under it capped at market x1.5 + $2, $0.25+ a copy. Direct Low equal to your price = yours.
- Out: `pricecheck.json` v2 in the PRIVATE repo cardcomp-data (same token and helper shape as payments.json): every listed SKU
  as a compact row (`pcTrackerRows`: sku, qty, price, market, Direct Low, low, market when the price was set, day first seen
  at that price, name, set, number, condition, product line, rarity; text capped, at most `PC_MAX_ROWS`). The extension decides no alarm (the first
  cut did, with guessed thresholds that would have fired nearly every read; Derek: "high signal, not something I'll ignore").
  The Sales Tracker (`i_prices.gs`, Reprice tab) applies the rules with editable settings: loud (red Today banner + one email)
  only for copies listed under market, $ below market (check-first markets and Clear-season markdowns left out); yellow
  "price round worth it" when raises + under-market $ reach about an hour of time ($60); Hold season (to Dec 12, Cyber
  Weekend credit still spending: undercuts only on $15+ cards) and Clear season (every undercut, "sitting unsold" first,
  joined to the Pull Sheet's Locations by SKU / Old SKU and Intake Date). Email: sheet owner only, once a day, 8 am-9 pm,
  a read under 6 h old, none before Dec 8 (quiet first week). Reprice Log tab: one line per read and whether a price round
  followed within a day. Derek chose email + banner, no Chrome pop-up (0.9.25 dropped the notifications permission).
- Hardening (Derek: "be extra critical; no doorway for an outsider to influence my prices; slow and safe over fast"):
  `pcHandle` answers only the extension's own `pricing/drift.html` (`pcFromPage`: sender id + page URL); the relays never
  forward `cardcomp-pc-*`; threshold only 5-50%; rendered with textContent. Push-to-Staged recommended against (any write
  path makes every hop of the CSV a way to set prices); if a safety net is wanted, a read-only "Staged audit" before Move
  to Live fits instead.
`node scripts/pricecheck-check.js` (made-up export, mocked fetch and GitHub, 29 checks). Extension 0.9.25.

Listed copies on the open card (Derek, 2026-12-09, from the next-gen ideas list: "inventory-aware bids"). `pcCheck` also keeps
`pcInv` {at, rows: [name, set, number, condition, qty, price, line]} (Pokemon / Pokemon Japan / One Piece / Lorcana only,
`pcInvRows`); `invHandle` answers `cardcomp-inv-get` read-only (relayed by cardcomp.js / panel.js as `-ack`; the
`cardcomp-pc-*` hardening is untouched); with no list yet the first ask runs one forced check (at most every 10 min). The phone
bridge answers the same message from `pricecheck.json` in cardcomp-data with the app's GitHub key (`invGet`, 10 min cache).
The app asks on hello and every 30 min, keeps the list in localStorage `cardcomp_inv`, and matches rows to cards with
`invIndex` (between `//INV-BEGIN` / `//INV-END` in index.html): set + de-padded number + the same name words (numbers aside),
several cards under one number -> the one named, else none. TCGplayer set names that differ ("EX Crystal Guardians",
"SM - Burning Shadows", "Base Set" vs "Base") come from `grp` in data.json (ingest.js: catalog set -> TCGplayer group names;
present after the first ingest run with it) and from aliases learned per run (3+ rows of a group agreeing on one set by name,
number and printed size, 80%+). Pokemon "(Secret)" / "(Full Art)" / "(Alternate Art Secret)" qualifiers are dropped on a
second try; an English "(Master Ball Pattern)" / "(Poke Ball Pattern)" product goes onto the card only when it carries that
printing (`pat`). One Piece keeps "(Alternate Art)" (another printing under the code). On 2026-12-09's export: 1,683 of 4,641
rows onto 1,358 cards, $22.9k of $28.6k listed value; no wrong matches found by hand or by price (the misses are false
negatives: vintage JP without numbers, promos, a few set names). Built when idle (~0.15 s desktop), nothing shown until then.
Open card: "📦 listed 3: NM Holo 2 at $28.31 · LP 1 at $21.00 · won 2 on Whatnot, last Nov 12 $14" (`invLine`; wins from
`loadLots`, 120 days, Chinese copies left out; "(as of Dec 8)" when the list is 36 h+ old); tiles and the phone's small card
"📦 3" (`invTag`, bridge `invQ`). Information only: bids unchanged. pricecheck-check section 5. Extension 0.9.29, bridge 0.16.7.

## Price update, propose only (extension/pricing/update.*)

Derek, 2026-12-19: "I'd like my TCGplayer repricing automated through the CardComp extension" (5 manual steps: export Live,
import to the Pull Sheet, run the price script, export the upload, import it back); picked plan A, phase 1: the Pull Sheet
stays the only pricing engine, nothing is written to TCGplayer. `pricing/update.html` (Options page and Price check link):
"Read Live and price it" fetches the Live export (same URL as the price check, Seller Portal login) from the page itself
(a Pull Sheet run takes minutes; a worker can be stopped), POSTs it with the key to the Pull Sheet's web app (cardcomp-data
pull-sheet, `doPost` / `puPropose_`: deployed Execute as me / Only myself; Calculate! filled as the import does, Listing
History recorded, Pricing!S read, Build upload's own checks via `planUpload_`; refuses an intake in progress, "Price as of",
a busy sheet). The page joins the answer (`update-core.js`: `puJoin`, `puSummary`, `puFilter`, `puBlock`, `puUploadCSV`):
tiles up / down ($ across copies) / unchanged / listed value / changes with a Direct Low (the sheet's Why never names Direct, so it is the export's Direct Low column) / big moves (25%+ and $1+, or $5+), filter chips,
the 400 biggest rows, and "Download upload file" (the export's rows and order, price column replaced, like the Upload tab;
refused when the sheet stopped, a card has no price, or the sheet's current price differs from the export). Web app URL + key
in chrome.storage.local (`puUrl` / `puKey`, set on the page, `PU_URL_RX` only script.google.com), the last result in the
page's localStorage `puLast`. Hosts script.google.com / script.googleusercontent.com. pricecheck-check section 6. Extension
0.9.50. First live run 2026-12-19 matched Build upload (counts and every price checked by hand).

Phase 2, apply (Derek, 2026-12-19, decision card: "Do both after my approval": stage AND Move to Live). "Apply to TCGplayer" on the
same page (extension 0.9.51, new permission `scripting`), only from its buttons (no message listener), after a 5 s countdown (a
second tap cancels). Order, each step stopping the run: Live re-read (`puRecheck`: a card whose Live price is no longer the reviewed
one is skipped) -> Staged export must be empty (Move to Live takes all of Staged) -> a background Pricing tab, where
`update-tcg.js` runs inside the page (world MAIN) with TCGplayer's own Papa Parse and converter (`/admin/scripts/pricing/
pricing-web-worker.js`) -> `puCheckConverted`: same cards, same cents, valid, no quantity -> ("Check only" ends here) -> old prices
saved (`puUndo`, "Put back" / "Download undo file") -> initializeexportcsv, uploadexportcsv 750 a batch one at a time,
finalizeexportcsv; a shortfall is only accepted for cards TCGplayer names ("<id> does not match product details"), any other
rolls back (rollbackexportcsv) -> Staged must hold exactly the update (`puStagedMatch`) -> movetolive scope 3 (this upload, through
the page's SignalR hub like its own dialog) -> Live re-read (`puVerifyLive`). What goes (`puPlan`): changed cards only, big moves only
when ticked, custom listings ("C-" ids) left out and named (Derek's full upload, 2026-12-19: TCGplayer's import counted none of
its 48), nothing over 2 h old or $0. Calls come from TCGplayer's main-built.31401.js and Derek's two captures (2 cards; 10,341
rows, 14 batches, 10,292 moved). `node scripts/priceupdate-check.js`: the page against a mock Seller Portal (check only, Staged
not empty, converter misread, cancel, skip / refuse / hold / custom, undo, unexplained shortfall rolls back, Move to Live fails);
the rules (no listener, only the three injected functions, only those 5 addresses, never Clear Staged / Live) also in
pricecheck-check section 6. Sanity pass (Derek, 2026-12-19: "think of ways I could make a terrible pricing update"): photo listings (Photo URL set: Chinese / Korean copies, special conditions, priced by hand) are never sent, even ticked; held until ticked ("apply anyway", Held back chip): big moves, the sheet's "check:" rows, and a raise that only follows the cheapest listing while that listing is Derek's own copy (TCG Low = his price: each round ratcheted it, Gengar Skyridge LP $663.99 -> $1,065.99 on a flat $569 market); circuit breaker (`PU_BREAK`, first guesses): no run that takes 8%+ off listed value or moves 40%+ of cards down (his real round: 15% of cards down). After the Live re-read the page posts op "applied" {done: [[sku, old, new]], undo} to the Pull Sheet (`puApplied_`), which writes the Price Log, Price History (only those cards) and Direct Ceilings, as Build upload does for a hand upload; before, an applied round left no record there. Tracking (Derek, 2026-12-20: "improve tracking ... think about version 2, version 3"): the "applied" call also carries `holds` ([sku, old, proposed, reason, "held" | "applied anyway"]) and `run` counts (skipped, refused, not taken, held, forced, photo, custom); the Pull Sheet writes a "Price Holds" tab (card, condition and market from Calculate!, reasons from a fixed list) and a numbers-only Price Log note, and Price History gains Route / Why / Qty / Source after column L (every build: Build upload, intake, CardComp extension). The data a scheduled run's hold thresholds are tuned from. Extension 0.9.52. First live apply (2026-12-20): 3,504 moved ("3,504 updated"), but the Live export 8 s later still showed every old price, so nothing was logged. Live is now read for up to 5 minutes (`LIVE_WAIT`); what hasn't shown waits in localStorage `puPend` and "Check Live again" (`#recheck`, `logTaken`) logs cards to the Pull Sheet as they appear (holds and run counts with the first log); a 0.9.52 round's undo record (no `v`) seeds it once. Extension 0.9.53. Readability and your own prices (Derek, 2026-12-20: "is held back the big changes? ... maybe I want to apply a custom change ... does Apply send only what I ticked?"; extension 0.9.54): the page is three numbered steps (price, look it over, send), each with a "?" that opens a plain explanation; it opens on Held back with a callout of how many wait; each held card picks Keep (default) / Sheet / My price, and any other change can get "my price" (`puMineCheck`: a typed price, over 2x or under half of market (else today's price) counts only after a "yes" tick; equal to today's = kept). Picks are kept per proposal in localStorage `puPick`. Step 3 says exactly what Apply sends (as the sheet priced, held you approved, at your price) and what it leaves (kept, photo, custom). Only cards in stock are held (Derek: "only focus on cards with qty >= 1"): a sold-out card goes as the sheet priced it. A typed price goes to the sheet as `[sku, old, new, "y"]`: Price History Route "your price", Price Holds decision "your price", Price Log note counts them. The download file stays the sheet's prices for every card. priceupdate-check 5b / 5c. Unknowns for the first live run: the extension reaching an "Only myself" web app with his Google login
(several signed-in Google accounts can break it), and a full inventory inside Google's 6-minute limit.

Reviewed prices (Derek, 2026-12-21: "AI, an agent, in the loop" for low-volume cards; 2026-12-22, first review approved). Prices he approved in a
review with Claude sit in `price-review/approved.json` in the PRIVATE cardcomp-data repo ({v:1, rows:[[sku, price, price it was approved from,
day]]}, max 100, 30 days; clear it with `rows:[]`, never by deleting the file). The page reads it (`readApproved`, read only, the log's
GitHub key) on load, on each new price and again when Apply is pressed (a changed list stops Apply and is shown first), and fills each one in
as "my price", so the far-from-market tick and the circuit breaker apply (`puReviewed`: fill = Live still shows the price it was approved from;
live; moved = not filled in; old = over 30 days, the sheet's again but still listed). The "AI reviewed" chip lists every reviewed card with
how long ago (Derek: "i might not be able to remember all the cards that have been ai managed"). A reviewed card never goes at the sheet's price unless "Sheet" is picked. Keep, Sheet, a typed price or Put back
turns that approval down for good (localStorage `puApprNo`; Sheet only once it went Live). List unreadable and no copy: Apply waits ("Go on without them" waives it). "My
price" now also works on cards the sheet leaves alone. How the prices are worked out is not in this repo. Apply is locked while a new price
update runs. priceupdate-check 5d. Extension 0.9.63.
Look (Derek, 2026-12-22: "feeling a bit heavy and busy, hard to follow"): one summary line instead of six tiles; tabs only for Held back / AI reviewed / All
changes, every other filter in "More filters" (`#flt`); five columns, New is always what Apply would leave on TCGplayer (a held card shows today's price
until you decide); per card one choice bar (Keep / Sheet / My price) and one small line; "not sent" folds. Amber only for what needs you.

Failed log (Derek, 2026-12-22: 4,003 prices Live, then "The Pull Sheet didn't log these ... press the button again"; "Does this mean I should click Apply
again?"). `logTaken` dropped the pending rows even when the sheet refused, so nothing could be resent and Price History / Price Holds got nothing. Now a
record the sheet didn't take stays in `puPend.tolog` (with its holds and run counts), the line says "Your prices are Live and correct: do NOT press Apply
again", and `#recheck` reads "Log this round in the Pull Sheet (N prices)" and sends only the record. `sheet()` times the call: a page from Google after
240 s+ is its run limit, a sign-in page is named as one. priceupdate-check 12.

A round by itself (Derek, 2026-12-22: "autonomously make that update without my intervention but if there's any risk tag me in"). Off until he turns on
"Run by itself once a day" on the Price update page (`puAuto {on, hour}`). `pricing/auto-bg.js`: a 30-minute alarm, once a day after the hour, writes a
3-minute ticket (`puAutoGo`) and opens `update.html#auto` in a background tab; it has no message listener and calls nothing on TCGplayer. The page
(`autoRound`) needs the switch and a fresh ticket, prices Live through the Pull Sheet as a click does, and sends only what `puAutoPlan` (update-core.js)
lets through: never a held card, a reviewed card, a typed price, an in-stock cut of 15%+ and $1+, or a cut of $0.50+ to under 90% of market; it stops
whole on any Apply block, on 4% off listed value or 20% of cards down (`PU_AUTO`, half the manual breaker), when the last round is not logged, or when
the approved list cannot be read. Every Apply check (Staged empty, converter, Staged equals the update, Live re-read) runs as on a click. Each round, by
hand or not, is saved as `price-rounds/<time>[-auto].json` + `latest.json` in the PRIVATE cardcomp-data repo (`paClean`: digits-only ids, prices, capped
text; one odd row refuses the record): what went, what waits and why. Extension 0.9.64; priceupdate-check 12.
Review round (separate reviewer, same day): a 7-day limit across rounds (`puAutoSum`, 8% of listed value with this round, `PU_AUTO.week`), never two
rounds within 20 hours, under-market test across copies, a sold-out card cut in half waits, the ticket is taken under a lock, the outcome and the record
to log are kept the moment the move goes through, Apply and Put back wait while a record is unlogged (`unlogged()`), and every "applied" call names its
round (`round` = the record's time) so the Pull Sheet can skip one it already has (sheet side not built yet).

Price curve (Derek, 2026-12-23: "automatic price curve. I would try it out on the next cohort of cards and see how it behaves"). A
trial: cards that came into stock since it started, and from 2026-12-24 older cards with a known intake date, get price steps worked out in the PRIVATE cardcomp-data repo
(`price-curve/`, after each pricecheck read; the schedule is not in this repo). The page only reads `curve.json` ({v:1, at, why,
on:[sku], rows:[[sku, new, was, days listed, lowest share of market]]}, `puCurve`, one bad row refuses it) and checks every step
against Live as read now (`puCurvePlan`: Live still at `was`, floor against today's market, 15% cut limit, a raise of 15% at most
(more only as the lowest Direct price), never over 1.3x market or $150, never a reviewed, photo or put-back card, list under 24 h old). "Show today's steps" / "Send" by hand, or once a day
with its own switch (`puAuto.curve`, off until Derek turns it on; same ticket and alarm as a round by itself, 4% a day and 8% in 7 days
off listed value). Same run as Apply, own Put back (`puUndoCurve`; those cards then stay off: `puCurveBack`), filed as
`price-rounds/<time>-curve[-auto].json`, not logged in the Pull Sheet. Cards on the curve (`onCurve`) keep their price in every other
round; when the list can't be read Apply waits ("Go on without checking") and a round by itself stops. priceupdate-check 13. Extension 0.9.80.
Raises (Derek, 2026-12-24: one lever for margin or volume that everything follows): the list may carry small raises on any card, so
the page takes them up to 15% (before 0.9.82 only as the lowest Direct price).
One stream (Derek, 2026-12-24: "We should have a single stream ... I'm confused by why I went to price check"): the Price update page opens
on "Get today's prices": one press reads Live (`cardcomp-pc-run`, the price check's own read, allowed from update.html for a run only),
waits for `curve.json` made from that very read (`freshList`: its `at` at or after the read; up to 3 minutes, an older list is never shown as
today's), checks each price against Live, then one Send. A second press goes on waiting for the same read. A run's lines show
beside the button pressed (`place`). Price check stays for alerts only. Extension 0.9.83.
Layout (Derek, same day: "sub-navigation ... to show different workflows", "steps should be minimizable", "tables be sortable ... a column for
dollar difference and a column for percent difference"): three tabs, one shown at a time (`showTab`): Daily prices (`#curve`, opens first), Full price
round (`#full`, the Pull Sheet's), Automatic (`#autos`, both switches; "!" when a run by itself stopped). Steps of the full round fold (`fold`), step 1 by
itself once priced, with a one-line summary; "Go to Send" in step 2. Both tables sort by a click on a head (`sortHead`, `sorted`); a sort never
changes what is sent, and typing a price never moves a row (`ORDER`). An undecided held card shows the change "if Sheet", dimmed. Display only.
Extension 0.9.84.

## % of market strip (extension/pricing/mix.js, mix-core.js)

Derek, 2026-12-24: "a global top-of-the-screen callout for what the current live percentages are ... as I'm pushing something else
out, I can compare that"; 2026-12-25: Direct position as rows, "dimensionalized against different columns of price ranges". Under
the top bar on Price update and Intake (`#mix`): a line that stays in sight ("Live now", "About to send ... →") over a grid that scrolls away: rows All cards / Lowest Direct / Beaten on Direct / No Direct price (`MIX_ROWS`), columns
All $5+ / $1 to $5 / $5 to $25 / $25 to $75 / $75+ (`MIX_COLS`), each the price of the middle copy as % of TCGplayer market with
how many cards (Pokemon and Pokemon Japan, in stock; photo listings and cards with no market price left out). Gold in a cell: on
Price update, where Live would be after the changes on screen (`mixAfter`); on Intake, the batch's own % with the points against
Live. Under 3 cards a number is faint. `pcMix` / `pcMixSent` carry `v:2`; an older copy is read again. Read from any Live read a
page or the 3-hourly price check makes, "Refresh", or 3 minutes after a send, and on load when 3 hours old. Every call swallows
its own errors, so the strip can never stop or change a send.

List at table (Derek, 2026-12-25: "I can go in there and manually update a field. Once that field is updated, it updates the listing
logic"; it replaces the + / - of 0.9.86): `listTable` in update.js under the strip, Daily prices tab only (`MIX.foot`): a starting % of
market per Direct position x price range. A typed number moves the whole box by typed / usual, 10% at most (`PU_LIST`, `puListIn`).
"Save" or "Get today's prices" writes `price-curve/list-at.json` in the PRIVATE cardcomp-data repo (sha checked, so a change made
in another tab is never overwritten); the pricing there and the Pull Sheet at Get Staged read it. The list says which table it was made
with; any other in the daily columns ($5 to $75), or a table that can't be read = no list, no Send, for the run by itself too. $1 to $5
and $75+ act on new uploads only. Never the full round or bids. How a price is worked out from it is not in this repo. Extension 0.9.88;
priceupdate-check 14 / 15.

## Intake, Part 1 (extension/pricing/intake.*)

Derek, 2026-12-20: batch intake is 14 hand steps ("it's starting to get on my nerves how manual it is"); plan approved: Part 1
checks the batch and fills Batch Import, Part 2 does push check, Staged export, Intake batch and the apply. His
capture of batch 81 (2026-12-21) showed Scan & Identify runs on ql-api.tcgplayer.com JSON (CORS from sellerportal, his login).
`pricing/intake.html` (Options page link): "Show my batches" (search/batch/summaries) -> tap one -> GET batch/{id} (not
identified count) + POST search/batch/{id}/matched-items/export (the batch CSV) -> the Pull Sheet web app op `batchcheck` (its
Check batch rules, `checkRows_`, bin 3 included, writes nothing) -> flags priciest first with # from front (`inPositions`, same
rule as the sheet), bin 3 cards each Bin 1 / Bin 2 / Leave out (no default; "All to" buttons; kept per batch in localStorage
`inBins`) -> "Save to Batch Import" (op `batchsave`: Batch Import replaced as text, what it held copied to the hidden "Batch
Import backup" tab). Save is refused while a scan is not identified (the export leaves those out), a bin 3 card is undecided,
or the read is 15+ min old. The requests run in a background Seller Portal tab (world MAIN, as the page's own); `inAllowed`
(intake-core.js) allows only those four reads: no push, fix, delete. Bins never change on TCGplayer (sheet only). 23 pushed
cards became 22 upload rows in his capture (two identical cards = one row, qty 2): Part 2 counts copies, not rows.
priceupdate-check section 8. Extension 0.9.55. Unknown for the first live run: whether ql-api takes his login cookie alone
(the sanitized capture strips any Authorization header); a refusal says so. First live run 2026-12-21: it read batch and saved
Batch Import (cookie login works).

Common mix-ups (Derek, 2026-12-26: "flag these common mistakes a little bit differently than our current checks, just so I get
to look at those more quickly"; 12-27: "I have to scroll left and right to see everything"). The sheet's `batchcheck` answer marks
a look-alike flag with `mix` (what to check) and `rest` (its other flags); `why` still holds both for an older page. The page lists
those under "Common mix-ups" above "To look at" (`#mxt`, `#mxwrap`; `#mix` is the % of market strip), one check a line. Both lists
are four columns (from front + bin + scan, card with set / printing / condition under it, price, why) and wrap, so nothing scrolls
sideways. Which cards are mix-ups is decided in the Pull Sheet (its README, "COMMON MIX-UPS"); the page only shows them and
changes no card. An older script sends no `mix`: everything stays under "To look at". Extension 0.9.90; priceupdate-check section 8.

Skim, not read (Derek, 2026-12-27: the lists were "way too text-heavy and information-dense", "the overflagging for base and unlimited
seems like it will be a problem"; the Send step "feels like a console log"; "some information from the previous intake still persists";
and he filed a batch, forgot Send and started the next). Same PR, display only, no check or request changed:
- Mix-ups: the sheet sends each check's kind (`mk`), and a card shows ONCE, in a group with the cards that share its checks (`MIXQ`, a
  Base Set Unlimited holo asks three things in one group). One tick a group ("All look right", folds to a line), a tap on a card marks
  it wrong (red, stays in sight). Notes only (localStorage `inMixOk`), nothing blocks a step. No `mk`: one group with the sentences.
  On his last 10 real batches: 18 flagged rows with 31 sentences became 5 groups on a 26-card vintage add.
- Both lists are card rows (`cardRow`: place, card, short tags, price), no tables.
- Filed, not sent: localStorage `inUnsent` from "filed" until the Send's "moving" mark; red box on Intake and Home (`#unsentbox`), the
  browser's "Leave site?" question, and another batch needs a second tap within 15 s.
- Step 6 says one plain thing (`#sres`, `resPaint`): working, "Check passed", "Batch X is sent", or Stopped with the reason (stays until
  the next run). Every line still goes to `#ulog`, folded under it; `#took` and `#costs` fold at the bottom.
- "Start the next batch" clears the page (the Live check runs on); sent batches are one line each at the top (`#livebg`).

Scan beside the match (Derek, 2026-12-27: "pull in the scanned photos next to the assumed photos, side by side"): when the check flags cards, Read
also reads Scan & Identify's scan list once (the allowed `matched-items` read, 8 s at most, a failure leaves text rows) and each review row
shows the scan photo beside TCGplayer's picture of the card it was matched to (`inPics`, `.crpic`, click or Enter enlarges, `#picov`). Both
addresses are built from numbers (ql-api `images/<batch>/<item>/thumb.jpg`, product-images `<product>.jpg`); a picture that fails is taken out.
Looking only: nothing in push, file or Send reads `S.pics`. Not confirmed live: whether the scan photos load on the extension page with his login.

Part 2 (2026-12-21, Derek: "time for part 2?"; clearing Staged was put to him on a decision card, built on the recommended
"Yes, with the guards"). Derek still pushes the batch to Staged in Scan & Identify (his click). Step 4 "Get Staged": reads the
Staged export, `inStagedCheck` against the batch read in step 1 (copies per TCGplayer Id of bins 1 / 2 and kept bin 3; a copy
short, an extra card, a duplicate or a row adding no copies stops it and lists the cards), refused while a price round waits to
be logged (`puPend`, it reads Calculate!), then the sheet op `stagedsave` (counts again against Batch Import, clears Calculate!
A2:P, writes the export as text). Derek runs New batch ② in the sheet as before (batch number, boxes, Fix Intake). Step 5: "Read
the upload" (op `intakeupload`: the "Upload batch N" tab, checked against Calculate!) -> `inUploadPlan` against Staged as read
(same cards, same copies, a price over $0 and up to $50k each, never a photo listing); a price over 2x or under half of market
needs "I've looked at these". "Check only" / "Send" (5 s countdown, tap cancels; shares the `pu-apply` lock with Price update):
Staged re-read must equal the reviewed one (`inStagedSame`), Live read for the copies before, TCGplayer's converter must read
every price and Add to Quantity exactly (`inCheckConverted`; Check only stops here) -> the Staged CSV saved (localStorage
`inStagedBak`, "Download what Staged held") -> `inTcgClear` (intake-tcg.js, the only file allowed to clear Staged) -> Staged
must read empty -> `puTcgUpload` (any refused card stops before the move and `inTcgRollback` takes the partial upload back
out of Staged) -> Staged must equal the upload (`inStagedExact`) ->
`puTcgMove` -> Live polled for the price and copies added (`inLiveCheck`). A stop after the clear says where the batch is (in
Staged as upload N, or not: import the saved file). After a send Staged is empty, so the same upload can't go twice.
The sheet also refuses Get Staged while a price update read in the last 2 h isn't applied (`puOpenAt`) or when more than a few
Staged Ids aren't in Batch Import, and hands over only an upload tab built after Get Staged (`upBuiltAt` / `stSavedAt`).
priceupdate-check section 9. Extension 0.9.56. Same version: the Price update page says where a round's time went (Derek,
Phase 3, no sheet step (Derek, 2026-12-21: "i was hoping that i wouldnt have to do ANY of this spreadsheet work"). Step 5 "File
this batch" (`fileRun`, sheet op `intakerun`) runs the Pull Sheet's New batch ② from the page; Send is step 6. The sheet answers
`ask` (a question, nothing written yet: kind text = the batch number, only digits or blank sent; kind pick = Yes / No / Stop),
`stopped` (its messages, and Fix Intake rows to pair: Use staged row / Remove from batch / Leave, a Staged row only from the
sheet's own list) or `filed` (where to file the cards; the page then reads the upload by itself). Answers are kept only for one
run (`ANS`); everything rendered with textContent. A script without the op says to paste the newest one. Nothing goes to
TCGplayer in this step. priceupdate-check section 10. Extension 0.9.57.
Batch switch (Derek, 2026-12-21: "I clicked a new batch, but everything below didn't change"): a batch tapped while a step runs (Checking Live after a Send) was ignored without a word; the page now says "Still working on batch X ... tap the batch again", a switch also clears step 3's saved line, and steps 4-5 name the batch (`.bname`). Extension 0.9.59 (0.9.58 is PR 218's).
One button (Derek, 2026-12-21: "some of these steps don't require me ... couldn't 3, 4, and 5 be merged together?"; decision card "Yes, one button": the page may push the reviewed scan batch to Staged itself, only when Staged is empty; Send stays his click). Step 3 "Push to Staged and file" (`goRun`, inside the `pu-apply` lock): batch re-read (export must equal the one reviewed, none unidentified), `inPushPlan` (Scan & Identify's own scan list: every scan the card reviewed, kept bins only, none pushed before, qty 1), Staged read (empty, or exactly this batch = no push), sheet op `batchsave` with `push:true` (must answer `pushOk`: the sheet refuses a scan batch already Live or mid-Send, and an old script cannot answer it), no presale, Staged empty again, then the one write `qlPush` (`inPushAllowed`: POST ql-api batch/{id}/push/staged only; body built here, `overwritePrices:false`, `pricingOption:"listingPrice"`, as his own click sends), its report read until `inPushDone` (all in Staged, none Live, none refused). Then Get Staged (waits for Staged's export to show the batch) and File this batch run by themselves; the sheet's questions still come to him. After the push is asked for, any stop says not to push again, and the next press finds the batch in Staged and carries on. "Only save to Batch Import" and "read the upload again" are small fallback buttons. Review round (separate reviewer, same day): a push this page asked for is remembered 30 minutes per scan batch (localStorage `inPushAt`, written before the request), so a second press, a reload or another tab never pushes while Staged is still empty, whatever fields TCGplayer sets; the export is read once more right before the push; bins and step 3 are locked for the whole chain (`S.chain`, `locked()`), which uses the bins as they were at the press; after its own push Get Staged needs Staged to be exactly the batch (waits up to 30 s), and no stop message says to push or clear while a push may be landing; a failed read leaves nothing of the batch before it on screen (`S.cardsFor`). The sheet also refuses the page's push for a scan batch filed but never sent from the page, and for the same cards under a new scan batch id. priceupdate-check section 11. Extension 0.9.60.
Listed once (Derek, 2026-12-21: "the worst-case scenario is we list cards more than once ... we get kicked out of the [Direct] program"; Cycle 3 (2026-12-22): Save to Batch Import sends the scan batch id (`sid`); the sheet knows a scan batch pushed again by that id whatever cards it shows, never files one twice (File this batch only rebuilds the upload) and its shared-card check no longer blocks normal batches. Check Live also sends Staged (`staged`): cleared only when Live shows none of the copies and the upload still sits in Staged, or an hour on. `moved` is set and the saved Staged file removed BEFORE `puTcgMove` is awaited (a closed tab once left "nothing went Live, Send again"); a move stopped by the page's own checks (`pre`) tells the sheet `notsent`. Cycle 4: the moving mark and Check Live's Staged read carry prices in cents (a batch pushed again while a Send waits holds scan prices, so it is not "the upload still in Staged"); first check from 10 minutes; the sheet stamps the scan batch id at Get Staged (`stSid`, survives Fix Intake) and refuses Get Staged with none.
states he named: Staged not cleared, another batch picked midway, a price update during an intake and the reverse). The Pull Sheet keeps
a fingerprint (TCGplayer Ids + copies) of each batch filed and each batch sent in the last 60 days. Send tells the sheet "moving"
(op `intakesent`) before `puTcgMove` and "live" after; a mark that fails stops before the move. The sheet never hands a marked
upload to the page again (`intakeupload` answers `sent`), refuses it at Get Staged and files nothing for it, so the same batch pushed
to Staged a second time cannot be sent twice from the page. Any Move to Live failure (an error or no answer) stays "moving": an error page can come back while the move still
runs, so only Live decides. The mark carries what Live held before and what the Send adds; from 15 minutes later (Live lags)
"Check Live" (`#mvw`, a tick that nothing was done by hand) sends Live's copies now, and the sheet either marks the batch Live
(any card gained copies: never sent again) or clears the mark (none did). Second review (same day): a batch pushed again with a
card added or left out has a new fingerprint, so the sheet also keeps each batch's cards and refuses one that shares most of
them with a batch filed, being sent or sent in the last 60 days (`inOverlap_`: 3+ shared cards making up half of either
batch; 1-2 card batches only when identical); after a stopped Send and a second Get Staged, File this batch only rebuilds the
upload (it never files again, and no message names New batch ②); the saved Staged file is removed as soon as the move is asked
for; a refused Clear Staged that left Staged untouched no longer tells you to put anything back. Picking another batch drops steps 4-6
(`resetLater`), never during a run or countdown; Get Staged sends the batch name, which must be the one saved to Batch Import. The
saved Staged file (`inStagedBak`) is removed once the batch is Live, and every stop message gives one way back, never two. A page
talking to a script without the marks will not send. Not covered: an upload or Move to Live done by hand on TCGplayer; a new batch
that shares most of its cards with one from the last 60 days reads as that batch again (use the sheet's menu, which asks first). priceupdate-check section 9 (81 checks).
2026-12-21: "other tools can run pricing changes 10x faster"): "Took 142 s: 3 s reading Live, 139 s in the Pull Sheet (128 s
Intake timing (Derek, 2026-12-22: "the intake process is way too slow, make this less than a minute"): `#took` under the steps, "Waiting so far on this batch: 1 m 52 s. Pull Sheet 1 m 20 s in 5 calls (save 6 s, Get Staged 12 s, file 55 s, read upload 7 s) · TCGplayer 18 s." (`TM`, `sheet` / `tcgTimed` in intake.js; reset on a batch switch). Display only, the first step: the cuts follow what it shows. Extension 0.9.65. 0.9.68 adds the sheet's own steps ("Inside file: ..."); 0.9.72 adds them up over every filing call (one per question the sheet asks, each starting over), shows each call's length and "outside the steps" (call time the sheet did not tick): Derek's second line named 1 m 47 s of a 4 m 1 s file. Costs after Send (0.9.78): the filing call carries `costs:"later"`, so the sheet leaves its cost matching and Shipped Log fill (about 80 s; they change no price) and answers `costsDue`; the page keeps localStorage `inCostsDue` and calls the web op `intakecosts` right after the sheet's "live" mark, not awaited (`costsRun`, `#costs` line, text only), or on a page load 20 minutes later when no Send followed. A failure keeps it due; the sheet does it itself with the next filing after 12 hours. An older script ignores the flag and matches costs inside the filing as before.
Send ends at the move (same ask, 2026-12-23): once Move to Live answered and the sheet has its "live" mark, the page is free ("Done here"); the Live readout (`liveWatch`, `#livebg`, one line a batch, kept across a batch switch) runs on by itself and keeps the `pu-apply` lock until it ends, and the next Send, Check only or "Push to Staged and file" waits for it (`liveBg`, `liveDone`), so no check was dropped or reordered. Extension 0.9.66; priceupdate-check section 9. A readout is never only on screen (Derek, 2026-12-22: "what if the safety check returns an error but I had already navigated away"): each one is saved before it starts and when it ends (localStorage `inLiveLog`: checking / ok / look, with the batch's before-copies and expected prices); one that gave up, found more copies than expected, failed, or never finished (tab closed) shows a red box on the Intake page and Home (`#livebox`) with "Check Live again" and "I've looked at it on TCGplayer", and Send (not Check only) is refused until it is cleared. Send also reads Staged and Live and opens the Pricing tab together (same checks, same order).
of it pricing)" under the tiles (`S.last.took`), and each line of an apply run ends "+N s" since its first line. Display only.

## Chinese / Korean prices, approve then apply (extension/pricing/photo.*)

Derek, 2026-12-23: "I feel like we can automate that. I don't need to do that by hand. You know what the cards are when we export; it's
all labeled." `pricing/photo.html` ("CN / KR" tab): his photo listings ("C-" ids) whose own title says Chinese or Korean (`ptLang`; graded,
boxes, errors or both = left out), in stock, from the Live export, with the suggested price from `price-review/photo-prices.json` in the PRIVATE
cardcomp-data repo (made there after each photo-bg.js read; the rule is not in this repo). Per card Keep / List / My price; a review row, a
raise, a cut over 30%, a price that changed since the list was made or one he typed in the last 14 days starts on Keep; a list over 2 days old fills nothing in; one bad row
refuses the list.
- TCGplayer's CSV import skips "C-" listings, so `photo-tcg.js` (injected in a background Pricing tab, world MAIN) saves the way that
  page's own Save does: `productsearch` (ListingType 1) to read, `updateinventory` one listing a call. TRAP: that save also carries the
  listing's QUANTITY. So the listing is read again right before each save and its own number goes back; more copies than reviewed, a
  changed title or price, or something in Staged = skipped. What stays: a copy that sells in the moment between that read and the save.
- Apply: 5 s countdown (second tap cancels), the `pu-apply` lock shared with Price update and Intake, smallest listing alone, then read on
  TCGplayer until it shows the new price with the same copies (gone, fewer, more, or not showing = stop), then the rest, then all of them.
  `ptUndo` / `ptRun` (localStorage) are written BEFORE each save: a
  dead tab says "may or may not have changed", never "nothing was sent", and the next open files the record. Each run goes to `photo-applied.json` (private).
- Look (Derek, 2026-12-23: "beautify it, make it simple and elegant to use"; `photo.css`): three tabs (Ready / Need you / No change; a picked card
  stays in its tab), a row = his own photo of the copy (the export's Photo URL, only `static.tcgplayer.com`), the clean name, cheapest other copy,
  recent sales, and one bar whose options are the prices themselves (today / suggested / type). The reason that matters most shows, the rest open
  on "more". One bar at the bottom says what goes, sends, and shows the run. Typing never redraws a row.
- Only from its own buttons: no message listener, never Staged, Clear or Move to Live. `node scripts/photoprice-check.js`. Not yet tried
  on a real listing. Extension 0.9.73.
- Both pages (Derek, 2026-12-23: a row showed $69.45 from the Japanese page while his listing's page said $70.00; then "useful to see it
  on both the Japanese and the English page"): `pages` on a list row = each page's cheapest other copy and recent sales, his own page first
  and large; the suggested price follows his page, the other only when nobody else lists one there (`away`). Checked, shown only.
- Same day: the card's name and picture open its photo listings on TCGplayer (`ptLink`; `ListingType=custom` is a guess, not confirmed on
  the site, and tcgplayer.js reports no price from such a page: they are Chinese and Korean copies). Pictures: the export's Photo URL is
  only a name, the file is `static.tcgplayer.com/55x75/<name>.jpg` as TCGplayer's Pricing page builds it, else the catalog picture. The
  bottom bar folds to a small button; a warning or a stop opens it again. Extension 0.9.79.

## Extension pages, one look (extension/ui/)

Derek, 2026-12-21: "put on our UI/UX hat ... improve with our options menu and these new features we just built. Right now, it
looks like a 1990s website". The extension's own pages share `ui/ui.css` (the app's dark palette and fonts, bundled as woff2 with
their OFL texts: no page loads anything from the network), `ui/nav.css` + `ui/ui.js` (a top bar on every page: Home, Intake, Price
update, Price check, Customers; Customers keeps its own look and takes only the bar). Options is the Home page: tool cards first
(each says whether it is read only or acts on a click), then Connections and About you with a Connected / Saved / Not set chip per
row (`chipPaint` in options.js, storage reads only). Intake and Price update are a numbered rail; a step's number turns into a
green tick, a spinner, amber or red from its own status line (`data-status`, `data-ok`, `data-done`; ui.js sets `data-state` from
a MutationObserver and calls nothing). Gold marks the next click only: a finished step's button and a disabled one are grey. A
stop message is a full-width red box. While a step is working, a click on the bar opens the other page in a new tab. Looks only:
every id, step number and message of 0.9.60 is unchanged. Extension 0.9.61; priceupdate-check serves `/ui/`.

## Price review facts (extension/pricing/review-bg.js)

Derek, 2026-12-21: hard, low-volume cards get a review by Claude (he approves, edits or skips each price), beside the one-click
update for the rest. This file only gathers facts: the card list is `price-review/watch.json` in the PRIVATE cardcomp-data repo
({v:1, built, rows:[{sku, pid, printing}]}, max 60), and per card every condition's market, up to 100 listings and the recent
sales of that printing go to `price-review/evidence.json` there. Which cards are hard and how they are priced never goes in this
public repo. The SKU must belong to the product and printing, else that row is an error with no facts. No listing titles,
descriptions or seller names are kept (other people's text, read by an AI); sellers are numbers per card. Once a day, or when the
list's `built` changes; hourly alarm, no page message can start it; TCGplayer's public data services only, no Seller Portal.
`salesCut` = TCGplayer gave only the 5 newest sales. pricecheck-check section 7. Extension 0.9.58.
Photo listings (Derek, 2026-12-23: "we should look at lowest listed for that condition with no photo"): `tcgPhoto` in tcgfast.js
leaves them out of the cheapest listing, the counts and `low3`, here and in the fast read the bids use (they are often Chinese or
Korean copies far under the real cheapest); `photos` counts them, a sale's 5th field marks a photo sale (still kept). The
Seller Portal export's low price already leaves them out (6 of 6 cards with a cheaper photo listing). Extension 0.9.75. Photo
sales are left out of the fast read too (last sales, counts, sales a month), so bids can move either way on cards with them. Extension 0.9.76.

Chinese / Korean photo listings (`pricing/photo-bg.js`, Derek, 2026-12-23: "look through the pages and find the lowest listed
listings and price aggressively against them"). Same shape: `price-review/photo-watch.json` ({v:1, built, pids, mine}) in,
`price-review/photo-evidence.json` out, both private. Per product: every photo listing as [language, card number, condition,
price, shipping, qty, seller number, mine, flags] and its Chinese / Korean sales. The language is read off the title (else the
description, flag d); both named = unknown. No title, description or seller name is kept. Own alarm, once a day or on a new
list; reads only. The price rule stays private. TCGplayer's import skips "C-" listings, so Derek changes those prices by hand.
pricecheck-check section 8. Extension 0.9.70.

## Pull sheet page (extension/ship/)

Derek, 2026-12-22: "automate the pull sheet process, grabbing all my ready-to-ship normal orders from my order page and then
providing me with the pull sheet to print." `ship/pull.html` (Home card, "Pull sheet" tab). One click: a background Seller
Portal tab makes three reads on `order-management-api.tcgplayer.com` (what the Orders page itself asks): the order search
(Ready to Ship + Normal, last 3 months), the pull sheet export and the packing slips export for exactly those orders. The
slips' text is read in the page with pdf.js (`vendor/pdfjs`, legacy build, Apache-2.0); the Pull Sheet web app (op `pullsheet`,
same address + key as Price update) fills Sheet1 + Slip Text, runs Ship 1 Sort, and sends the sorted rows back to print (black
and white, Sheet2's columns and shading). The packing slips open as TCGplayer's own PDF.
- TRAP: TCGplayer's `packing-slips/export` with the formats `LeftWindowedEnvelopeIMb` / `FourBySixLabelIMb`, and
  `documents/export`, mark every order shipped. `plReq` (pull-core.js) is the only place a request is built: three paths,
  `format: "LeftWindowedEnvelope"` hard-coded (the untracked "#10 Left Window" slip he prints by hand; 0.9.69 to 0.9.80 sent "Default", whose
  address missed his envelope window, Derek 2026-12-24). Never add status-updates, ship-no-tracking, tracking or buyer calls. Ship 2 Mark shipped and
  marking orders on TCGplayer stay Derek's clicks.
- It stops, and writes nothing, when a listed order is Direct or not Ready to Ship, the count is not TCGplayer's own total, or
  the order list, the pull sheet file and the slip PDF are not the same orders (every PDF page read, pages complete).
- Slip 1 = the last order in the PDF. The PDF does not always come in the pull sheet file's order (one of four real pulls in
  December), so the page sends the PDF's order and the sheet numbers by it.
- The sheet's questions (replace a pull not marked shipped, ...) come back to the page before anything is written; a run cut off halfway
  says the sheet is not sorted yet, and pressing the button again finishes it.
- Buyer names stay in the tab and the sheet: nothing saved or logged. Tests use made-up orders.
`node scripts/pullsheet-check.js` loads the real extension against a local made-up Seller Portal. Extension 0.9.69.
- Print (Derek, 2026-12-23: he deleted Profit and Also from every print and resized columns "so that I can have fewer pages printed while
  maintaining a good font size"): both columns are gone (`PL_DROP` also drops them from an older script's answer). `plFit` (pull-core.js)
  measures the text: short columns get their longest value, Product Name and Set share the rest in the split with the fewest lines, then
  the largest of 9.5 to 11.5 pt that adds no page. Page count shown = what prints. On four real December pulls: 10 pages before, 7 after.
- Ink (Derek, 2026-12-26: "the gray background is burning a lot of ink"): printed bands are grey behind Batch and Seq only (whole-row grey was 44% of the
  sheet's ink on four real pulls; this saves about 36%), and print uses a light color scheme: with Chrome's "Background graphics" ticked the dark one
  printed a near-black frame round every page. The screen keeps whole-row bands. Extension 0.9.89.
- Pirate Ship (same ask, "merge the pirate ship generation"): the sheet's answer carries `ship`, the rows its own Ship 1b menu makes
  ($50+, one label an address, slip number on the label); `plShip` turns them into files to download, made in the tab, nothing saved. A
  label with no full address or weight makes no file. He uploads and buys on Pirate Ship. An older script sends none: the page says to use
  the menu.
- TCGplayer's tracked slips and 4x6 labels (Dec 2026) are free USPS tracking for US orders under $50, without postage, and making them marks
  the orders shipped. Not used here. Extension 0.9.71.

## Other UI notes

- **Stale-price banner**: if `data.json`'s `updated` is > 2 days old, a warning shows (the daily ingest may have stalled).
- **Cart**: tap-to-add per condition; tapping a cart row reopens that card expanded. Uses margin-driven bids.
- The app uses `localStorage` for game, settings, and cart — that's fine on GitHub Pages (it is only forbidden inside claude.ai artifact sandboxes).

## Working style / conventions

- Terse, numbers-first. **No em dashes** in any copy written for Derek. Minimal formatting.
- Lean systems — push back on over-engineering relative to the dollars at stake. Prefer sale-side-only data entry.
- Ship several small features per deploy; bugs surface from live-stream use and come back with specifics.
- When adding a rarity or a game: update the relevant `*_CHASE` set, `passFilters`, and `buildVocab` together. A new card field needs nothing extra for search (results come from CARDS); give it a default if ingest's `slim` may drop it.

## Monthly goals (GOALS in index.html, extension/budget.js, phone/bridge.js)

Derek, 2026-12-16: "progress towards my goals for the month ... how much of the budget am I eating up, how much profit am I
creating"; picked "Month, warn on the Amex cycle" and a second Sales Tracker token. Mockup: the "Monthly goals: budget and
profit" canvas. The Sales Tracker (east-bay-scripts `u_budget.gs`) writes `budget.json` to the PRIVATE cardcomp-data repo
from its Cash forecast, hourly when it changes: {v:1, month, asOf (cash read), close (Amex), safe (safe extra Whatnot
spend), planToClose / planMonth (weekly Whatnot budget over those days), goal (Settings monthly profit goal), buffer}. No
balances; nothing about money goes in this repo. Read by `budgetGet` (extension, log token; `cardcomp-budget-get`, relays
`-ack`) or the bridge (app GitHub key), cached in localStorage `cardcomp_budget`. `goalCalc(rows, B, now)`: spent = cost of
my wins this calendar month, profit = `haul` net (wins at market after fees, coupons, shipping; no-card and likely-another-
printing wins in spent only), budget = planMonth + safe, room = safe + planToClose - spent after the cash read day, red under
$250 or a quarter of that. Desktop: `#goalchip` left of the timer ("Dec made $3.2k/$4.0k", "room $1.2k", bars with a tick at
the share of the month gone, hover says what each is); hidden on phones. Phone: `#phonegoal`, two 1 px lines on the small
card's top edge (green profit, gold budget, red when the room is low or over), absolute, no height, not tappable. Display
only, bids unchanged. `node scripts/goals-check.js`. Extension 0.9.47, bridge 0.16.21.

Wins and a labeled line (Derek, 2026-12-16, after the first look: "each win should have the read button give me feedback on
results of my win. Larger celebrations for bigger % wins or number cash wins. Green line is too subtle, it should tell me
more about if it's budget based or profit based"). The two hairlines are one 14 px line, "Dec profit $3.2k of $4.0k" and
"budget room $1.2k" (red when low or over), each over its own 2 px bar with a tick at the share of the month gone; it is
the first thing a shrunk card drops (s1). A win (`recordLotStat` -> `winCheer`, index.html) fires `cardcomp-won` with net
(`winNetOf` parts) and cost as a share of market; `winTier`: plain (no card or likely another printing), loss (nets under
$0), big ($25+ net, or $5+ at half of market or less), good ($8+ or 65% of market or less), else win. bridge.js sends it
to READ (`Android.win`, app 10): the win first ("BIG WIN +$31 48% MKT" gold with confetti 3.2 s; good green with sparks;
win green edge; loss amber "WON $12 -$3 AT MKT"; plain "WON $12 NO CARD"), then the month ("PROFIT $3.2k / $4.0k BUDGET
ROOM $1.2k"), with a buzz (three on big). Older app: the same words as a toast. A READ tap ends it. Display only.
`NATIVE_API` 10, bridge 0.16.23; phone-check section 21. Stream buy % (Derek, 2026-12-17: "each time I buy a card, show my new blended buy percentage for the stream. It's a way for me to know how hot a stream is"): `streamBuy(seller)` (index.html) = paid / market summed over your priced wins in this sitting (`lotStats` "stream", `priced`: a card, not likely another printing; coupons off), net = `winMargin`. The goal line adds "buy 66% · 9 won" (green to 65%, gold to 75%, red over; short labels beside it, numbers only under 236 px, so nothing is cut at 250 or 205 px), and a win's second READ phase is "STREAM 66% MKT" / "9 WINS · +18% NET" (the month stays there when there is no priced win or the budget is low). Display only. Bridge 0.16.26; phone-check section 21. Spend target (Derek, 2026-12-18: "the spend line should render target and progress"; his target runs per Amex statement, not per month): the budget part is "to 12/20 $640/4.7k", spent from the start of the cash read day (`cycSpent`; Dec 17 it read $0 all evening when counted from the next day) of what the Sales Tracker allows to the close (`roomCap` = safe extra + planned to it), bar = progress, tick = share of those days gone (`cycPace`), red when low or over; when the line is tight small words drop first ("Dec", "won"), then the labels ("profit", "to 12/20"), then the "/4.7k" (`goalFit` .t1 / .t2 / .tight, QA on PR 198: a profit part with no droppable words pushed the spend part down to a bare number at 205 px); desktop says "spent · no target" with no budget file; the desktop chip "to Dec 20 $640/$4.7k"; a win's month phase "SPENT $640 / $4.7K TO 12/20". With no budget.json the phone says "spent $11k · no target". Bridge 0.16.27; goals-check, phone-check 21. Month total (Derek, 2026-12-18: "total spend this month, live, vs goal"; picked "Add month total"): December has no spend goal of its own, so the spend part leads with the month's live total as a plain number, "Dec $15k · to 12/20 $1.8k/3.0k" (`.gm`); tight order is small words (.t1), the month total (.t2), labels (.t3), then the "/3.0k" (.tight), so the total never shows without its "to 12/20"; the parts size to their text (`flex:1 1 auto`), so 250 px fits "profit $3.2k/4.0k  Dec $15k · to 12/20 $1.8k/3.0k" and 205 px drops the total; left out when it equals the cycle spend (early in a cycle). Desktop chip "Dec $15k · to Dec 20", the month part dropped (`#hdrR.tight2`, fitHdr) when the header still touches the title with icons only (QA on PR 200: 21 px over the title at 660 with a busy timer). CardComp's total misses shipping and unlogged wins (Dec 17: ~$11k vs $15.6k charged by Whatnot), so it is a floor. Bridge 0.16.28. Days left (Derek, 2026-12-18: "to 12/20 takes up so much space ... just 7d"): the phone label is the whole days from today to the close, "Dec $15k · 3d $1.8k/3.0k" ("today" on the close day; `goalDaysLeft`), and a win's READ phase "SPENT $1.8k / $3.0k, 3D LEFT"; the desktop chip keeps "to Dec 20". At 205 px the month total still drops ("profit $3.2k/4.0k  3d $1.8k/3.0k"). `goalFit` measures the text with a Range: scrollWidth rounds to whole px and missed a part cut by under a pixel (an ellipsis at 205 px). Bridge 0.16.29.
Wins in cents and READ at rest (Derek, 2026-12-18: "when I win cents, it shows +$0"; a $4 win under a $5.xx b/e showed +$0: the stream's first-win shipping share comes off the net): win money shows cents under $10 (`winMoney`: "WON +$0.40", a whole "$4" stays), and a win's line names the shipping that came off it ("70% MKT · $0.78 SHIP"; `winCheer` sends `ship` / `np`). READ at rest shows performance ("it can just be the known place for clicking on for scanning, but otherwise, by default, it's giving me key information about my performance"): the stream's net and buy % once you have a priced win there ("+$42  STREAM 66% · 9 WON", `streamBuy` `netD`), else spend vs the Amex-cycle target ("$1.8k  OF $3.0K · 3D LEFT"; Derek, 2026-12-20: "let's not do profit here, change to actual vs goal spend"; no budget.json: "$11k  DEC SPENT"), nothing = READ; gold as before, bars 140 dp+ only (`idleInfo` / `paintIdle` -> `Android.idle`, `ReadButton.setIdle`). A 🔍 on the app's top bar opens the search in the small card at any panel size ("I have to get the screen large enough to find the magnifying glass"; `__phone.search`). `NATIVE_API` 11, bridge 0.16.30; phone-check 21.
English read as Japanese (Derek, 2026-12-18: "a few of my recent scans have been incorrectly registering English cards on screen as Japanese"; journal: Magmortar and Kyogre full arts read "jp" with no number, the English twin has the same picture): a Japanese read with no number and no total asks "read as Japanese, no number seen. English? Delta Reign #107 [EN]" on the small card (`READ_LANG`, `langLine`, one tap = `langTo(id, "en")`); the prompt says jp only when Japanese characters show, never from art or layout; Delta Reign maps to M6: Storm Emeralda in `EN_TO_JP_NAMES` (13 shared names). phone-check 9.
Grid out of step with the printing chip (Derek, 2026-12-18, Vileplume δ Holon Phantoms: Holo chip on, the tiles showed Reverse Holo's $87.08 and its "NM listed $698"; the stored reads were right, desktop and the test flow did not reproduce it): `paintBar` compares the grid's TCGplayer link Printing with the chip's (`tcgPrint`), and on a mismatch clicks the chip to redraw (once a second, `GRID_FIX_AT`, logged) and shows no bids until they agree. phone-check 9.

Thin cards comped the usual way (Derek, 2026-12-16, Vending Series 3 Cubone: the $71 NM market had not moved in seven weeks,
the room paid $51; "I need to know lowest listed, last 3 sold, dates ... conventional wisdom in low volume cards in how to
comp"). `compInfo` / `compLine` (index.html): from the last fast read of that printing and condition, the cheapest listing
(count) and the 3 newest sales with dates, "NM listed $69.99 (3) · sold $45.00 Dec 3 · $52.50 Nov 20 · $48.00 Nov 2", shown
only for a thin card (under 6 sales a month in that condition, or none in 30 days). Phone: under the set line for the lot's
condition (else NM), gold, dropped at s2 (`.pcomp`, bridge 0.16.24). Display only: a stale-market bid rule is proposed, not
built (waits on Derek). phone-check section 22.

Market over its sales (Derek, 2026-12-18, Mew ex 205/165 SV2a SAR: "market price and lowest listed don't agree well, last sold
don't either"; TCG NM market $192.33, the last 5 NM sales $120-$170, median $158.97, 42 listed from $157.99; picked "Build it,
flag on screen"). Tightened the same evening (Derek: "lower-priced cards people undercut and sell low but I'm still able to sell
at market or beyond"; "it can't just be that the last sale was lower ... multiple recent sales are lower and lowest listed is
also lower", new sets like the 30th): the first version hit 45 of 683 stored reads, 30 under $10, mostly priced at an undercut
listing. `overSales(lv, read)` (index.html, after `staleMarket`): only a market of $10+ (`OVER_MIN`) with 3+ sales in the last
30 days (`OVER_RECENT`) whose newest 3 sales AND cheapest listing are all 15%+ (`OVER_X`) under it; `condPrices` then prices
it at the median of its newest 5 sales (within `OVER_DAYS` 90), never at a listing (anchors the cascade). Stored reads
2026-12-18: 3 of 689 (Mew $192.33 -> $158.97, two $11-16 cards). Bid math: bids, b/e, tiles, phone pills follow. Shown: the
grid price "≈$158.97 sold", its line amber "⚠ TCG $192.33 over sales · sold median $158.97 (5) · newest $120.00 · listed
$157.99 (42) · est. = sales median"; phone small card (compLine, the thin-card line; two lines, `.pcomp.over`, one line at s2,
gone at s3) leads with the price bids use: "⚠ 5 sold ~$159 · listed $158 (42) · TCG $192 · sold $120 Dec 15 ...". pricing-check 7b,
phone-check 22b.

Statement rollover (Derek, 2026-12-22: "it says I've spent 13 of 11K for this month ... I thought this bar would reset"): the
target is per Amex statement (closes the 20th), never per calendar month. The day after budget.json's close the chip used to
fall back to December's spend over planMonth + safe, which was no target at all. `goalCycle` now rolls to the next statement by
itself: target = the plan's daily Whatnot budget after the close (worked out from planMonth / planToClose) x the statement's
days, spent from its first day; an old cash read shows an amber "⚠ to <close>" and, with room, "cash tab <date>" in place of the month total. With a cash read
inside the statement the bar still runs over the whole statement (spent before the read on both sides), so typing a new
balance does not send it to $0; the room left is unchanged. Red (`G.low`, desktop and phone): under $250, or under half of
what an even pace leaves for the days to go. goals-check. Bridge 0.16.34.

Crowded and rising markets (Derek, 2026-12-21: "can we apply this methodology to how we comp cards from scanning", card
"Build it, lower bids only"; then "some cards the market hasnt caught up to prices, where higher bidding is requried, do we mop
up those instances?"). `crowdCut`: a $25+ condition where 3 different sellers (`l3`, the 3rd cheapest seller's price with
shipping, tcgfast.js `low3`) AND the newest 2 sales (60 days) are all 15%+ under TCG's market is priced at the lower of that 3rd
price and the average of those sales; the sale it assumes lists at the crowd at most (`CROWD_AT`, `crowdOf`; the phone's usual
markup would have assumed $66.99 beside five copies at $60). Pikachu EX XY174 NM $89.88: price $59.98, phone bid $73 -> $42.
`riseSales`, the mirror of `overSales`: $10+, 3+ sales in 30 days, newest 3 sales (24+ hours apart) AND cheapest listing all
15%+ over the market, both at the read and today, in a read of the last 2 days: priced at the median of the newest 5 sales,
never over the cheapest listing or 25% over the market (Mew XY192 MP $47.45 -> $55); the assumed list price stays at the
cheapest listing unless the plain market's was already over it. A listing alone never raises a price. `condPrices` runs
`condWalk` with and without the crowd check and takes the lower price per condition, then raises a rising condition alone:
the first version let either one bring a rejected LP market back ($20 -> $34, $28 -> $52; review, 2026-12-22). The crowd check
needs a read of the last 7 days. The desktop cart still prices off the catalog market and uses neither (nor `overSales`). Checks: pricing-check 7c / 7d,
phone-check 22b. Extension 0.9.62 (desktop needs it for the crowd check; the phone takes tcgfast.js from the site).

## Velocity-tiered margin (speedOf in index.html)

Margin by sales volume (Derek, 2026-12-16, after "the target % on mobile seems to be +20% plus, we should target 10%+ for most
cards, but for very large cards that move fast we can target 8%.. but varies based on volume"; picked "Volume bands"). Volume =
this printing's TCGplayer sales a month from the fast read (`volFor` / `VOL`, read this session). Pokemon singles only; Lorcana,
One Piece and sealed stay flat at the settings margin (`tgtmargin`, 10%). Settings toggle "margin by sales volume" (`cfg-speed`).

```
                    under $100      $100+
6+ sales / month    10% (setting)   see MINS below
2-5                 15%             15%, see MINS from $150
under 2             25%             25%  (SPEED_CAP, "slow")
no read yet         10% (setting)   15%
```

The price-band months model below (2026-10 to 2026-12-15) put most $50+ English cards at 20-25% and JP at 25%; it is gone
(`bandMonths`, fast traits, JP x1.8). Its notes are kept for the history. Pill: "fast" at 6+, "slow" under 2. Hover of "NM 11%"
says why (`speedExplain`). phone-check 19.

Profit minimum at every price (Derek, 2026-12-25: "$2 on $150 doesn't feel like a good gamble", "why not have it for every single
card range", "go up to the $1,500 range", then his OK to build): a bid leaves the larger of a dollar amount and a share of the bid
(`MINS`, `minsBid` in the BIDMODEL block), by the price the card counts at (after a new set's share and a dial under 100%):

```
              6+ sales/mo     2-5 sales/mo
under $5      $0.25 / 10%     $0.25 / 15%
$5-50         $0.50 / 10%     $0.50 / 15%
$50-100       $4 / 10%        $5 / 15%
$100-150      $7 / 8%         $10 / 15%
$150-300      $9 / 6%         $16 / 10%
$300-500      $18 / 7%        $30 / 11%
$500-1,000    $30 / 8%        $45 / 12%
$1,000+       $75 / 10%       $110 / 15%
from $150     stops at 80%    stops at 75% of what it should sell for (no sales read: 75% too)
```

10%, 15% and $0.25 are the settings and `MID_VOL_M`. Under 2 sales a month stays 25%. Just over a step the bid holds level (`by:
"hold"`), so a pricier card never bids less than a cheaper one; there the profit can sit a little under the row's minimum. The result
comes back as `speedOf(...).margin`, so every caller of `bidForMargin` follows. `BIG_FAST` is gone. Checked against English cards' 45-day
price moves, Dec 2024 to Dec 2026: the expected profit is positive in every row even with price gains not counted.

By condition (Derek, 2026-12-15: "show 'volume' by condition if possible, this will help influence bids"): the fast read
already counts each condition's sales of the printing (tcgfast.js `salesN` per condition, over the same window as the
printing count); the app keeps them as `VOL[...].cn` and `volRate(v, cond)` / `volFor(card, key, cond)` use them, so
`speedOf` puts each condition in its own band (NM 30/mo bids at 10% while LP 3/mo bids at 15% and MP with no sale at 25%). A
read stored before has no `cn`: the printing's count stands in. Shown: the open card's chip "33 sold/mo" then "NM 30 LP 3"
(conditions with sales, NM always; `volHTML`), each condition row's detail line "3 sold/mo" (`condDetail` `vi`, red under
2), the phone small card's state line "LP 3/mo" for the lot's condition, else NM (`volTag(url, cond)`; no added height),
and the hover sentence "... of this printing in LP". Bridge 0.16.19; phone-check 19.

Signed-out reads (Derek, 2026-12-16: "target % is still 20%+ on mobile, I thought it would be closer to 10"): TCGplayer gives a
reader that is not signed in (the phone app) only the 5 newest sales; 823 of 1,652 reads in live.json saw exactly 5. Short of
the 25 asked, `volRate` took that as every sale the card ever had over 90+ days, so 5 NM sales this week read 1.7 a month and
every phone-read card bid at the 25% slow margin (188 of 188 such NM reads). A reply of exactly `VOL_CAP` (5) is now a sample:
rate over its own span, and a condition with none of the 5 is unknown (no read: 10%, 15% at $100+), not unsold. Those 188:
170 at 10%, 4 at 15%, 14 unknown. phone-check 19.

Old model (removed 2026-12-16):
- fast = vintage (pre-2014), played (LP or worse), promos. normal = everything else. Price band uses the condition row's own price (spec §12). Rare/Holo Rare was dropped as a fast trait: split by era, modern NM rares sell only x0.85 vs their price band (the fast reading was vintage holos); modern NM promos hold up at x0.58.
- Snapshot caveat: the inventory export has no listing dates, so months-to-sell (stock / sales rate) can only be biased toward slow. "Fast" readings are trustworthy; "slow" ones may be recent buy-ins. That is why SIR/SWSH/XY-SM/ME (1.1-1.3x) are treated as normal and JP is damped from 2.7x to 1.8x. Re-run quarterly with fresh exports before trusting the $50+ steps.
- UI: a one-word pill next to the bid, only for fast or slow cards (normal shows nothing). Green "fast", amber "slow". The pill is a passive label, not tappable (Derek found tap-to-explain annoying in the list); tapping it opens the card like the rest of the row. The open card explains it in one sentence under the bid table (`speedExplain`), shown whenever the card is fast/slow or its margin differs from the floor: what made it fast/slow (vintage / played / promo / JP / price band), months to sell vs typical, and the resulting margin. Opening the card is the mobile "hover": no long-press or tap-to-reveal (both fought live use). Never swap text into the pill or bid column: any width change there squeezes the card name to nothing (shipped once, broke live). No icons or ratings. Keep it lean.

- Sales volume (Derek, 2026-12-11: "the margin sentence and the sale line I rarely read; give me a visual or a single
  statistic for volume, and highlight a very low-volume card"). The fast read (tcgfast.js `out.vol`, extension 0.9.31) counts
  this printing's sales among the product's latest 25 TCGplayer sales and how far back they reach; the app keeps it in
  `VOL["pid|Printing"]` (`volKey` from the TCGplayer link) and shows sales a month as one chip under the bid table
  (`volHTML`: 4 bars, "18 sold/mo"; 1 bar or none red with "low volume", "0 sold since Nov 2"), and on the phone's small card
  beside the TCG read ("18/mo", red when low; bridge 0.16.13). On the safe side (`volRate`): when fewer than 25 sales come
  back the window is at least 90 days. Bars: 20+/mo 4, 6-19 3, 2-5 2, under 2 1 (red). The speed sentence and the sale line
  (`speedExplain`, `saleLine`) moved into the hover of "NM 11%". Information only: bids unchanged (the speed margin still uses
  the price-band model; since 2026-12-15 under 2 sales a month bids at 25%, see below). phone-check 13 / 17.
- Thin cards, conservative (Derek, 2026-12-15, Jirachi Hidden Legends Reverse Holo: NM only listed from $450, the catalog's
  $118.21 "market" was the LP market, LP sold $100-127; "I want a conservative estimate so that I don't overbid ... low volume
  is going to move slow anyways"; picked "Cautious NM + slow margin"). Three parts. (1) tcgfast.js pages the latest sales back
  to 100 while this printing has fewer than 10 among them (the Holo printing filled the first 25, so no Reverse Holo sale
  reached the app); `vol.lim` is what was asked. (2) `thinNM` (index.html, before `condPrices`): when NM has no TCGplayer
  market (no read, or listing-only), NM = median of the recent LP sales (`rec.ss`, up to 5, last 180 days) / 0.75
  (`THIN_LP`: NM only a third over LP, where the usual share says two thirds), never under the highest recent sale of a lower
  condition, never over the cheapest NM listing; it anchors the cascade. No lower sales read: unchanged. The NM row's line is
  amber ("no TCG NM market · LP sold $100-$127 · NM listed from $450 · est. = LP sales ÷ 0.75", `thinWhy`). (3) `speedOf(card,
  price, cond, key)`: under 2 sales a month of the printing (`LOW_VOL`, `volFor` from `VOL`, needs a fast read this session)
  the margin is the 25% cap, tier "slow", why "low volume". phone-check 19 (the sales paging test sits with the other fast-read tests). Extension 0.9.43.

## Deliberately not doing (don't rebuild these)

- Voice input for comping — fights live stream audio; fast typed search + abbreviations won.
- Slab/graded pricing pipeline — deferred until slab volume justifies it (would need a non-TCGplayer source like PriceCharting or PokemonPriceTracker).
- Fully-automatic push-to-live — Derek keeps a one-tap PR review in the loop on purpose (it's a live tool).
