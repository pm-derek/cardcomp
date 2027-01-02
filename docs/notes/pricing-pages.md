# Payments, price check, price update, price curve, photo prices, review facts

Read before touching: extension/pricing/ (except intake) or extension/payments/, extension/ui/. Dated notes, moved word for word from CLAUDE.md on 2026-12-28; later entries win over
earlier ones. The rules that always apply are in CLAUDE.md. Add new notes here, not there.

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

## TCGplayer reports -> Books (extension/payments/reports-bg.js, 2027-01-01, 0.9.120)

Derek, closing the year: "getting tcgplayer seller reports page should be automated". `repCheck` (hook tagged `TCGREPORTS`, alarm `rep-check`) sends the same
requests the two Seller Portal report pages send, with his login and no tab: `POST /admin/report/getsellersalessummaryreport` (JSON totals for a date range) and
`POST /admin/report/createSellerSalesTaxReportxlsx` + `GET downloadreportxslx` (TCGplayer's own spelling; an Excel file, unzipped with DecompressionStream). Both
only make a report. Written to the PRIVATE cardcomp-data `tcg-reports.json` {v:1, readAt, why, months:{"2026-12":{from,to,readAt,v:[11 totals]}},
quarters:{"2026-Q4":{from,to,readAt,rows:[[state, channel, 10 numbers]]}}}: totals only. Read by east-bay-scripts `y_tcgreports.gs`, then Books.
- First run reads 12 full months and 4 full quarters; then only what is missing, and the newest two months and quarter again weekly. From the 2nd of a month.
- The monthly answer names no dates, so two months with the same totals are refused. A month is kept only when its totals add up; a quarter only when the
  Excel title carries the dates asked for and the columns are the known ones. What fails is named in `why` and tried again after 6 hours.
- The Sales Tax report's "Gross Sales" already includes shipping. "International" is a row of its own.
- payments-check section 4. Parser checked against Derek's real Q4 file locally (not committed). The live requests are first proven by his first run.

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

"sold 2×" (2026-12-28, from the roadmap; `soldTag`): near mint copies of this printing he has sold since Oct 18, green, on the tile's
tag line, beside the margin on the open card, and as a strip on the phone's picture (gone with the picture when the panel is shrunk). It counts and shows near mint only, on cards worth $5+
(why: sold/build_sold.py in cardcomp-data). Matched by TCGplayer product and printing, never by name; a
sale whose product is not known shows nothing. Since 2027-01-02 a row may carry how far over market the card sells on Direct, and only then a bid looks at it (bids.md, "Proven Direct sellers"). The list is private: `sold/sold.json` in cardcomp-data, built there
once a day, read by `extension/sold.js` / the bridge's `soldGet` and carried on the listed-copies message (`sold`). desk-check, phone-check
21b, goals-check 0. Not shown while the phone warns of a Japanese card. Extension 0.9.102, bridge 0.16.46.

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

2027-01-01 look pass (Derek: "a lot more readable and practical.. Strong aesthetic and beauty"; extension 0.9.134, looks only):
greys match the stream page (`--dim` #a6b2bf, `--faint` #7f8c9b), no capital-letter labels, number tiles are one panel cut by
hairlines (`.tiles`), gold still only marks the next click. Home: four cards (`.main4`), then `.rows` of one-liners, settings are
`details.set` with the chip in the summary; the order-history count sits in its summary, the import's result beside the button. Price check: the list first, the words
folded under it. Customers: same palette and fonts, dark unless he picked light (it no longer follows the computer's setting);
its text stays lower case in the script and is capitalised by `::first-letter`. lang.css: the number boxes read "309 / 190" whole.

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

## Pricing page (extension/pricing/console.*, rebuilt 2026-12-29, 0.9.98)

Derek: "Why is our tool so complicated?", "make sure that whatever comes up next is intuitive for me to use. Because right now, I'm still relying on
you", "for english, japanese, then other languages such as chinese/korean blended together", "It helps to
know exactly which cards have direct and which cards do not". One screen took the place of the cohort table, the rule editor and the waiting list.
- Top: how many cards should change, one tab per language, three tiles (too low, too high, leave alone with the reason for every card), and the cards by
  Direct price. Then one plan per language: % of market by days without a sale. A list sends only what it shows and has ticked; over $75 is ticked card by card.
- `console.js` never talks to TCGplayer. It reads private files with the saved `ghToken`: `cohorts/cohorts.json`, `pricecheck.json` (newest prices, laid over it),
  `price-curve/console.json` (floors, steps, `plan`: private, so none of those numbers may appear in this file; no file = no page),
  `price-curve/rules.json`, `price-review/photo-prices.json` and `photo-applied.json`. `rules.json` is the one file it writes: a changed number is saved after 2.5
  seconds, only its own row, never over a change made elsewhere (sha and content compared). Nothing can be sent while the plan is unsaved.
- **Two engines, one plan.** `calcE` is a copy of the daily engine's `target` in cardcomp-data `price-curve/curve_rule.py`, for listed cards today. Change both
  together. On 2026-12-29's cards 137 of its 150 drops were within 2% of the daily list's, 128 to the cent. What it leaves to Daily prices: new sets, a drop that needs two reads.
- A drop on a card under 30 days with no Direct price starts unticked ("I'm trying to raise my prices, slow things down a tad"): a skeptic run found the lists took off more than the raises added.
- Raises are the page's own (the daily list only raises in three cases, rulebook 11): under `plan.raise.before` days unsold, to the number of the NEXT step, one step at
  most, near the cheapest listing, never past $4.99 / $49.99, not when another seller is lower on Direct, not in a language that sells slowly.
  A card under the floor is offered back up to it. The cheapest Direct copy gets one raise in its first 3 days and is otherwise left alone for 30.
- Sending: `pcPlan` and `update.html#console`, which checks every card against Live (`puConsolePlan`) and sends on its own button. What went comes back in `pcSent`
  and goes into the history (`pcHist`), with Put back. 8% of listed value per update and per 7 days, Daily prices included.
- Chinese and Korean: % of the going rate (`rate` in photo-prices.json), drops only, one step of 30% at most, the ones marked for review left out. `ptPlan` hands the list to the CN / KR page, which
  fills them in as "My price" (30 minutes, one use, cut to what still matches) and sends on its own Apply.
- A round sent from here is filed as `price-rounds/<time>-console.json`: the daily engine reads it, so the card stays on the curve and isn't raised over.
- "Is the start right?" and the one suggestion come from `health` in cohorts.json: at least 30 cards, last 6 weeks.
- 2026-12-29, Derek: "cant see what the button is up here": a Close button lay under the top bar. The review list is a modal dialog now.
- The cheapest-on-Direct row never gets a "too low" or the yellow box (0.9.101): those cards sell fast at almost any price tried, so speed is no reason to raise.
- **Day ranges** (0.9.101). Derek, 2026-12-29: "I think it needs to be customizable ... It should be ranges, right? Day 0 to day 3, day 4 to day 7". `days` in rules.json holds
  each language's column starts (2 to 10; first 0, last `oldDay`, where the floor changes). The daily engine reads only `st`, so it needs nothing new; a step in `st` that no column shows gets a column.
  Other day limits do not move with the columns: raises stop at `plan.raise.before`, 30 days, `oldDay`.
- **One review** for all languages. English and Japanese go in one `pcPlan`; photo listings are left in `ptPlan` in the same press, and Price update offers them as "Next" (TCGplayer's price upload skips them).
- **Tick all** per group. Cards over $75 still start unticked, whatever group.
- Checked by a fresh agent, 2026-12-29. Fixed: a typed price is taken before any button acts (`settle`, `later`); a price inside a fee step is refused when the step is under the floor; the 8% limits count every
  language, sends from CN / KR included; Chinese and Korean numbers on his own days are saved as `[day, %]`, so an older page stops instead of shifting them. Known: a split can add a raise, because raises aim at the
  next column (the message says so); a row that holds two rules (`$50 and up`) shows the first, and an edit writes both.
- **His own price** (`MY`, this page only, gone on reload): between the floor and one step either way, moved to $4.99 / $49.99 inside a fee step, ticked by being typed. From the next price read the card is on the plan again, after `gap` days.
- **Cohorts view** (`cohorts.*`, 0.9.101). Derek, 2026-12-29: "what happened to the cohorted user acquisition sort of view with all the pivot tables?" The rebuild
  had dropped it. It is back as its own page beside Prices, for looking only, so prices are still set in one place. Reads `cohorts/cohorts.json` and `pricecheck.json`,
  writes nothing but his saved views (`pcViews`, on this computer). A cohort is the week LISTED; the Sales Tracker groups by week bought.
  Direct sales not settled yet are in at an estimate, and the page says so.
- `node scripts/console-check.js` (page, one made-up card per case), `priceupdate-check.js` section 16 and `photoprice-check.js` (the sends).

## Cards over $75 on the daily list (2026-12-29, 0.9.95)
Derek: "Why only 5-75 shouldn't all cards have a consistent and aligned pricing curve?" The private repo works these cards out with the same
rules and puts their changes in `over` of curve.json, beside `rows`.
- `puCurvePlan` checks them like the rest and returns them as `ask`. Any card whose market on Live is over `PU_CURVE.tick` goes there too, whatever
  the list says. `puCurvePick` = what Send takes: the everyday steps plus the ticked cards, both counted in the day's limit.
- Nothing is ticked at first and there is no "tick all". The run by itself never sends them. No raise over $150 (`maxPrice`).
- The $75+ box of List at now moves these cards in the daily list as well, so changing it makes a list on screen stale, like the other boxes.
- A list from before this has no `over`: the page works as before.

## Guards before daily prices may send themselves (2026-12-31, 0.9.111)
Derek: "make sure that we don't accidentally do something that causes something to sell for a stupid low price." The switch stays off; the rules
below were missing when the real code was attacked with wrong market prices.
- The tick over $75 counts his price as well as the market (`puCurvePlan`), so a market that reads too low can't take it away. The private repo also
  puts a cut in `over` when the card's market has fallen hard in a month.
- `puCurveAlone` = what may go with no one looking: no drops on cards under 30 days without a Direct price (the Pricing page leaves those
  unticked), tighter day and week limits, and nothing until he has pressed Send once on a list made with the same percentages (`plan` in curve.json
  against `puCurveSeen`, saved after his Send). A list with no `plan` never goes by itself.
- A raise is no longer refused for being "too far under market": it was a step back up to the floor.
- Still per computer: the switch, the day's mark and the 7-day sum. On in one computer only.

## The e-mail after an automatic run (2026-12-31, 0.9.116)
Derek: "an email alert each time the update happens", with "the most important high-level information, as well as flags for things that might be a
little bit of a risky change."
- The page makes the report (`puRunMail`, both automatic runs, also when they stop or find nothing) and keeps the last 6 in `puMailRuns`. `puMailDone` is set
  when the run ends, `puMailStart` by the worker when it begins.
- `auto-bg.js` `paMail` files `price-rounds/auto.json` in the private repo when it changed: switch, hour, began, ended, reports. Nothing is filed until a switch has
  been on. Reader: the Sales Tracker (`v_autoprice.gs` in east-bay-scripts), which sends the e-mail every hour something is new. cohorts/ skips the file (no `sent` list).
- Flags are about selling too low: a cut that ends within 5% of market or under it, 2.5%+ under market, a market 10 to 20% under its recent high (`soft` in
  curve.json), no market price, a price just over a fee step while his isn't the lowest Direct price. A big cut that stays well over market is listed, not flagged
  (on the real list of Dec 31 that was 3 flags instead of 15).
- "Began and never ended" and "no run today" are e-mails too, each said once.

## The evening e-mail, and big cuts wait too (2027-01-01, 0.9.129)
Derek wanted price check "as a way to alert ... before the auto price curve price updates so that i can override any changes", and said ok to: "normal
changes go out, but the flagged cards keep their current price until you decide".
- Which cards wait, and why, is decided in one place: the private repo's list (`over`, with the words in `look`). This page shows the words under each
  card (`puLook`, text only) and never sends one without a tick. The Sales Tracker e-mails the new ones from 8 PM. Cut-offs stay private.
- There is no second "hold" to set: doing nothing holds the card, and a price typed in the Seller Portal takes it off the daily prices. So a late or
  missed e-mail can't cost anything, and a read made overnight holds its own new flags.
- A card that once waited goes on waiting at that price (`hold` in the private rule), also when the next numbers are just inside the limits. A big step
  of his own plan is no flag. Cards that wait only for being over $75 never cause an e-mail.
- An older extension reads `over` as before and only lacks the words.

## The numbers beside each card (Derek, 2026-12-30)

"for this page, i need to see information like 'market, lowest listed, median of 3 lowest listed, last sale, median of last sale', just info at
a glance" and "visual emphasis ... on the statistic(s) that should carry the most bearing". Shown under every card of the Pricing page's lists.
- `facts-bg.js` reads one card at a time as it comes into view and keeps it 6 hours. The product ids it tries (private `cohorts/pids.json`) are
  guesses: only a product whose own SKU list holds the SKU counts, else nothing is shown. Same condition, printing and language; shipping
  added to listings; photo listings and photo sales out. His own listing can be among them ("maybe yours" when the price is the same).
- Chinese and Korean come from photo-prices.json (their own language only); no market, since the English one doesn't fit.
- Redone the same day into five boxes: sells for, lowest on Direct, market, others ask, you paid ("This view isn't showing me the lowest listed
  on Direct"; "make it easier to grok important information"). The Direct price is the one of the last price read, not a live one.
- "I'm also losing track of when we are pricing based off of direct and when we are pricing based off of overall market": every changed card
  says "Priced off Direct" or "Priced off market" with one sentence (`basis`), from `by`, which `calcE` sets where the price is really decided.
  `by` is never used in the math. Drops are listed apart for the two. The Direct status label shows only on cards whose price stays.
- Gold = the one to go by, always on the same side as the label: the Direct price when Direct set the price; else the sales median when it
  sells often, the 3 lowest when several sellers agree, or none. Cut-offs are private (`facts` in console.json).
- 2027-01-01, Derek: "Let's treat that as a persistent way of giving data on cards so that you can bring it over here as well." The numbers
  live in `card-facts.js` / `card-facts.css` (`CF.look` works them out, `CF.draw` draws the boxes, `CF.reader` reads the cards in view). Both
  pricing pages use it: a later page where he decides a price uses it too, never a copy. On Daily prices every card that waits for his tick
  shows them; the other cards open theirs with "Numbers". Display only: what is sent never depends on them, and the list works without them.
- Beat Direct or wait (Derek, 2026-12-30, "wouldn't we want to beat that price?"): a step that would stop just above the lowest Direct price goes
  1 cent under it when a slightly bigger cut does that, else the card waits. `reach` and `wait` are private (console.json); the same rule is in
  curve_rule.py, so change both together. The send page refuses a cut over 15%, so `reach` can't be more.
- Beaten on Direct by a seller who asks more than the `today.l` room (Derek, 2026-12-30, "let's fix that rule"): the drop stops at the top of the
  room, which is under them already, not at the plan's number for a card that isn't the cheapest on Direct (`uc` 3). A small change still goes.
- You paid = the copies still for sale with a recorded cost, never a guess; "Makes / Loses" is after fees and postage. `keeps` copies netRegular
  and netDirect of index.html, and console-check fails when they differ.
- "I want to be able to tap a link and go to the relevant page on tcgplayer in a new tab": the product page only once TCGplayer said that
  product holds the SKU, else a search by name.
- The boxes have their room from the start, so nothing moves when the numbers arrive.
- "The scroll is just way too long top to bottom" (Derek, 2026-12-30): the list is in sections that fold (`secs`, `OPEN`), the first one open, with a bar
  to jump between them and a one-line-a-card view (`SHORT`). A folded heading still says how many of its cards are ticked.
- Tap a number to price a card off it (Derek, 2026-12-30): `taps` / `aim` / `useTile`. Only the tiles of the strategy the card is on: his copy lowest on
  Direct = none, beaten on Direct = only that tile (1 cent under), else Sells for / Market / Others ask (match, past one odd low listing). A tap fills the
  box like typing does, with the same floor, step and fee steps, and the tile says which one decided. Not offered: a change too small to matter, or a
  step that stops just above a Direct seller. The toast says when the price loses money. Every row keeps its line above the tiles, so a tap moves nothing.
- Tracked postage starts at $50.00, not $49.99 (Derek's file 02), so `keeps` uses 50.
- One switch for every % (Derek, 2026-12-30: "Add X% to every single percentage"): `BASE` is his plan, `PLAN` = BASE + `DX` points inside each box's limits
  (`derive`). rules.json holds PLAN as ordinary rules, so the daily list and intake need no change, plus `dial: {x, w, base}` so 0 brings back exactly his
  numbers. Change BASE, never PLAN, then `redo()`. A file whose rules don't match its dial starts the switch at 0 and says so;
  `pcDial` on this computer covers a save by an older page that drops the dial. It is not the tool against too many normal orders: listed cards hardly go up.
- "A little bit jarring when I type in a custom price that it suddenly jumps to a different section": list, section and order follow the plan's own
  answer (`x.b`), never the typed price. `PIN` keeps a card in the list it was opened from. The toast is shown inside the open dialog: behind it
  he couldn't see why a price was refused.

## CN / KR: the Pricing tab goes away mid-run (2026-12-30)

His run stopped at "the Pricing tab gave no answer" and Chrome's reason was thrown away. Now the reason is in the log, the tab is marked so
Chrome doesn't put it to sleep, and a lost tab is opened again, twice a run at most. A save is NEVER sent again by itself: Live is read until the
card shows the new price (it went through) or the wait is over with the old price (left alone, the rest go on, looked at once more at the end,
not in the record if it never changed). Anything else stops the run.
He had also sent this page's own list when he meant his price plan, so a line under the title says whose prices are filled in.
