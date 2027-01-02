# Bid math, margins, condition prices

Read before touching: any bid, fee, margin, condition price or break-even (also price-curve/RULEBOOK.md in cardcomp-data). Dated notes, moved word for word from CLAUDE.md on 2026-12-28; later entries win over
earlier ones. The rules that always apply are in CLAUDE.md. Add new notes here, not there.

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
- Proven Direct sellers (Derek, 2027-01-02: "I would want to bid based on direct pricing for those cards instead of market price ... somewhere
  between direct and market, just to hedge our risk a tad"; he picked halfway and agreed the formula may be public): `directOf` (which cards, from `SOLD_BY`'s
  `over` and `at`) and `directUp` (how much, `DIRECT_PART` 0.5, ratio at most `DIRECT_MAX` 1.3) lift the sale a near mint bid counts on. Which
  cards, and the ratio, come from cardcomp-data `sold/direct.py` once a day; no number, or one older than 3 days = market. Also market: a listed NM / LP copy,
  a win since the list was made, a new set, a crowded / rising / thin price (`CUT_NM`), logged wins, every other condition, language and game.
  The stop and the `MINS` row stay on market (`saleOf().base`), and `speedOf` clamps a lifted bid at the larger of the plain bid and 75% / 80% of
  max(market, $150): without it a $149 card bid 87% of market, and a slow card more than a fast one. `snapCtx` / `rowCtx` pass the printing
  (`pk`), so a tapped bid keeps its lift when the market moves. phone-check 18 and 21b, desk-check, goals-check 0.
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
shipping a card + 0.8% insurance (`DIR_INS`: 1% on about 80% of the value, Derek 2026-12-29; the $4 signature from $250 was already in)
(under $2.50 it pays 50%: those stay regular). Settings "sale channel" (`cfg-chan`, saved with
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

## The printing a card opens on

Unlimited, never 1st Edition (Derek, 2026-12-29: "for 1st edition vs unlimted cards, default to unlimited on page open, im
accidentally overbiding based on 1st edition on accident"). A card used to open, and its result tile used to bid, on the
priciest printing, which is 1st Edition or Shadowless whenever the card has one (3,501 cards have a 1st Edition printing
beside another). `openPrint` / `openKey` now take the priciest printing that is NOT 1st Edition or Shadowless (Shadowless is
Claude's reading of the same trap, not Derek's words); holo / reverse cards are unchanged. A card with nothing else (2,635
Japanese 1st Edition cards, 3 English) opens on what it has. A search that says "1st" or "shadowless", a chip he tapped and a
log row's own printing still win. `topPrint` / `bestMarket` stay the priciest printing for old log rows without a printing.

## Condition multipliers (TIERS / tierFor in index.html)

LP/MP/HP/DMG prices = NM x multiplier by era (and price band for 2020+). Measured 2026-10 from a TCGplayer Seller Portal pricing export of 13 full sets with every condition (Base Set, Shadowless, Neo Discovery, EX R&S, EX Magma/Aqua, XY, BREAKpoint, Crimson Invasion, Lost Thunder, Crown Zenith, Temporal Forces, Prismatic, Phantasmal Flames; ~13.5k prices). Era drives the discount; price band barely matters.

```
                LP    MP    HP    DMG
1999-2016      60%   40%   29%   21%    (measured: WOTC, EX and XY all ~59-61% LP)
2017-2019      74%   58-60 44-45 33-38  (SM measured LP 74%)
2020+          80-90 55-78 35-58 22-42  (kept cautious; measured LP ~100% but thin markets)
```

Before this, the era line was 2010, so XY / BW cards used modern 90% LP and played older cards were overbid. To re-tune: export a few full sets (all conditions) from the Seller Portal pricing page and rerun the per-card played/NM medians by era.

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

Cards that count under $5 leave $0.50, not $0.25 (Derek, 2026-12-30, picked over $1). `leastProfit(price, ctx)` is the one place: `CHEAP_LEAST`
under `CHEAP_UNDER`, the settings box (`cfg-minprofit`, still $0.25) at any price. It covers slow cards, cards with no sales read,
played copies, sealed, other games, and Chinese / Korean copies. In the cart every card leaves its own
minimum, so the cart's max bid is the sum of its rows (2027-01-01, after Derek said three $3 cards at "bid $6" "feels high"; until then the
lot left $0.50 once). A cheap sealed item that costs more to ship than it sells for shows $0 and its loss comes off the total. A logged win (`hist`) keeps the settings box, so past wins are not judged again. `wholeBid` takes the
minimum as its third argument, so rounding up never goes under it. The open card says "leaves $0.50+" when that set the bid (`leastSets`).
From $5 the $0.50 row is unchanged; a pricier card never bids less. phone-check 19.

Profit minimum at every price (Derek, 2026-12-25: "$2 on $150 doesn't feel like a good gamble", "why not have it for every single
card range", "go up to the $1,500 range", then his OK to build): a bid leaves the larger of a dollar amount and a share of the bid
(`MINS`, `minsBid` in the BIDMODEL block), by the price the card counts at (after a new set's share and a dial under 100%):

```
              6+ sales/mo     2-5 sales/mo
under $5      $0.50           $0.50
$5-50         $0.50 / 10%     $0.50 / 15%
$50-100       $4 / 10%        $5 / 15%
$100-150      $7 / 8%         $10 / 15%
$150-300      $9 / 6%         $16 / 10%
$300-500      $18 / 7%        $30 / 11%
$500-1,000    $30 / 8%        $45 / 12%
$1,000+       $75 / 10%       $110 / 15%
from $150     stops at 80%    stops at 75% of what it should sell for (no sales read: 75% too)
```

10% and 15% are the settings and `MID_VOL_M`. Under 2 sales a month stays 25%. Just over a step the bid holds level (`by:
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

## More notes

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

## More notes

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
needs a read of the last 7 days. The desktop cart priced off the catalog market and used neither until 2026-12-31; now `cartBid` prices each card from `condPrices`, so a cart card bids what its own row bids (found in a review: an LP row at $26 was $37 in the cart). It redraws when a live price lands, but not while he presses on it, and a tap logs the numbers that were on screen. Check: desk-check, "cart". Checks: pricing-check 7c / 7d,
phone-check 22b. Extension 0.9.62 (desktop needs it for the crowd check; the phone takes tcgfast.js from the site).
