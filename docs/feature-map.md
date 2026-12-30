# CardComp feature map

One page, in Derek's words: each feature, how he gets to it, and what it must show. The QA review
(docs/qa-review.md) screenshots a change against this list, and a thread that adds, renames or moves a feature
updates its row in the same pull request. IDs (P3, D4...) are how pull requests and screenshots refer to a row.
Status of this page: OK'd by Derek on 2026-12-17 ("looks close enough"). Keep it current: a feature added or moved updates its row in the same pull request.

## Phone overlay (Android app over Whatnot)

Shrink order, from the 2026-12-16 rank list: when the panel is dragged smaller, parts drop in this order
(first to go at the top). Never dropped: the lot's bid, the card name, the printing, the scan state on the card's edge.

| Drops at | Parts |
|---|---|
| s1 | scan status line, goal line, lot mirror (printing chips flatten to one line, never dropped) |
| s2 | set / number / TCG line, the EN / ≡ / 🔍 buttons |
| s3 | market and b/e under each bid |
| s4 | the card picture (printing becomes a word before the name) |
| s5 | red warnings |
| s6 | one line: name + the lot's condition bid (printing chips on their own row under it) |

| ID | Feature | How Derek gets there | Must show |
|---|---|---|---|
| P0 | Start the overlay | "CardComp ▶" icon in the app list (drag it to the home screen), or Start overlay in the app | One tap: the capture dialog (pick "A single app", Whatnot), then the panel over Whatnot. Already running with a capture: the panel shows, no dialog. Start overlay works without Stop first. "Copy start log" in the app gives the last starts step by step |
| P1 | READ button | Top bar of the panel, or the READ pill when minimized | At rest: how you are doing, "+$42  STREAM 66% · 9 WON" (this stream, after a priced win there) else "$1.8k  OF $3.0K · 3D LEFT" (spend vs the Amex-cycle target, not profit), plain READ when neither (app API 11); READING (gold sweep), CHECK, DONE ✓ (green), AGAIN (red), "$24 COPIED" after a bid tap. In a weak room the second line says "⚠ WEAK ROOM · 18 MIN" in place of the buy % ("WEAK ROOM / 18 MIN · NO PRICED WINS" with no win yet); silent while over a quarter of the wins have no price |
| P1b | Search on the top bar | 🔍 left of READ (app API 11) | Opens the search box inside the small card at any panel size; a second tap closes it |
| P2 | Bid tiles | Small card, right of the picture | NM / LP / MP / HP (DMG by swiping): whole-dollar bid, % of market, b/e. The lot's condition is solid and marked "lot" . Never cut off: a narrow tile drops "of" ("72% $75.29"); b/e from $100 in whole dollars, rounded down |
| P3 | Printing chips | Row under the name | Every printing of the card (Normal / Reverse, 1st Ed / Unlimited / Shadowless, Poké Ball / Master Ball), one selected, labels readable. At every panel size Derek can drag to ("Shadowless" gets smaller text, never "Shado…"; whole at 48 px too) |
| P4 | Printing on the picture | Badges on the card picture | Edition (1ST ED, SHADOWLESS, UNLIMITED) and finish (HOLO, REVERSE HOLO, COSMOS HOLO...). Red "scan saw reverse" when the scan disagrees |
| P4b | "English?" after a Japanese read | Small card, above the tiles | A Japanese scan with no number seen: "read as Japanese, no number seen. English? Delta Reign #107 [EN]", one tap shows the English twin |
| P4c | Japanese card under English prices | Small card, after a scan | The scan read Japanese and the card on screen is English: red pulsing edge, "JAPANESE CARD / EN prices" on the picture, the language button red ("JP" before the name once the picture has dropped). No height added, no bid moves, nothing swaps. Ends on a tap on the red band (it is English), the language button or the EN question, a typed search, or the next reading. Not when the number and total exist only in English |
| P4c | Fast pick (trial) | Full view (🔍 then "full"), under the results: "scan fast pick: on" | One read a scan; the printing is picked from picture fingerprints on the phone (no second read). A tap turns it off ("fast pick: off") and scans run as before |
| P5 | Language button | EN / JP / 中 / 한 button left of the name | Cycles the stops this card has; dots show which |
| P6 | Name line | Under the bids | Name, set · # · 1/N · TCG read age, volume ("LP 3/mo"), 📦 listed copies. Gold comp line under it on a thin card (listed, last 3 sold) or when the market is over what it sells for ("⚠ 5 sold ~$159 · listed $158 (42) · TCG $192", the price bids use first, two lines) . At a dragged size it gives way before anything else; "⚠" stays before the name when the market is over its sales. Crowded: "⚠ $59.98 crowd · TCG $89.88 · sold ...". Rising: "↑ $55 rising · TCG $47.45 · listed $95 · sold ..." |
| P7 | Likely cards | ≡ | Pictures of the other likely cards; a tap prices that one |
| P8 | Search in the card | 🔍 | Search box in place, top match as you type, keyboard never covers Submit |
| P9 | Goal line | Top edge of the small card | "Dec profit $3.2k of $4.0k" the month's live total spent and the spend target to the Amex close, "Dec $15k · 3d $640/4.7k" (3d = days left to the Amex close) (spent this Amex statement of what the Sales Tracker allows to its close; the day after the close it starts over at the next statement by itself, and an old cash read shows amber "cash tab 12/17" in place of the month total; bar = progress, tick = days gone, red when low or over; no budget file: "spent $11k · no target"); when the line is tight the small words drop first ("Dec", "won"), then the month total, then the labels ("profit", "to 12/20"), last the "/4.0k" targets; with a priced win in the stream on screen, short labels ("profit $3.2k/4.0k") plus "buy 66% · 9 won" (this stream's blended buy %, green to 65%, gold to 75%, red over); narrow (205 px) keeps only the numbers ("$3.2k  $1.2k  buy 66% · 9"); nothing cut at 250 or 205 px. Weak room (under $10/hr after 15 active min): the stream part turns red, "⚠ weak · buy 66%" |
| P10 | Shrink | Drag ⤢ down | Parts drop in the order above, the panel never scrolls or jumps . The size comes from the card alone: a line that lands late (last sold, alerts) never moves or resizes a bid |
| P11 | Docked | Panel at full width, low on screen | Bigger picture, two rows of tiles, the lot mirror (bid, timer, leader, your max) . The lot line keeps its row between lots |
| P12 | Minimize / hide | – on the top bar; ✕ on the pill | READ pill; Show / Read / Stop in the notification |
| P13 | Full view | Tap the card name or "full" | One line per condition (price, ✓ age, max bid, net), details ▾ for the rest . The five bids come first, then "your bid" and the profit steps; the small card's bids are not repeated on top |
| P14 | Win celebration | Winning a lot | READ shows the win (BIG WIN gold, good green, loss amber, "NO CARD"), cents under $10 ("WON +$0.40"), with that card's % of market and the stream shipping that came off it ("70% MKT · $0.78 SHIP"), then the stream's new blended buy % ("STREAM 66% MKT", "9 WINS · +18% NET"), or the month ("SPENT $640 / $4.7K, 3D LEFT") when there is none or the budget is low |
| P15 | Custom fill | A bid tap during a live lot | Bid typed into Whatnot's Custom box, never Place bid. Red line when the screen reader is off |

## Desktop (CardComp in Chrome + the extension)

| ID | Feature | How Derek gets there | Must show |
|---|---|---|---|
| D1 | Search | Box at the top (side panel or tab); one tool row under it | Results as you type; the set / name chips cover the tool row while typing. Tool row: Filters, match count, "read as", "● linked" (red text when not), game, columns, list / tiles. No result says so in the page. Nothing above the results moves while they are up |
| D2 | Result tiles / list | Under the search | Margin bid (gold chip), b/e, card number, 30d move at 15%+; the fast / slow tag sits on the picture in tiles. A tap on the bid sends it, also on $1,000+ cards (one line, never cut). Mouse over a picture: a larger one, never over a price button, the live lot line or the cart |
| D3 | Read now | Read button, right-click, mouse back button, ` key | The card read, best guess marked; CardSight first, "⚠ Claude reads X" when they disagree (another card, or the same card in another language). When a reader says Japanese while the first card is English: a red ring round the results with "⚠ JAPANESE CARD · these are ENGLISH prices" on its top edge, until show Claude's, the JP button or a typed search; a purple JAPANESE tag leads the line when Japanese cards are up |
| D4 | Open card: top | Tap a result. Side panel: in place of its tile. Wide window (1,120 px+, stats closed): a pane on the right, the results stay put | Large picture (mouse over: larger, clear of every bid and break-even; tap: full size), name, set, number, rarity, printing chips, margin, warnings, lowest listed, sales a month, ✕. Sealed keeps margin / round down / round up / b/e as buttons |
| D5 | Printing chips | Open card, beside the picture | Every printing with its price; the selected one drives every bid. Opens on Unlimited, never 1st Edition or Shadowless, unless the search said so or he tapped it (phone too) |
| D6 | Condition rows | Open card, straight under the picture | NM to DMG, all five in sight without scrolling in a 900 px window: price (✓ age when read), max bid button, break-even (tap sends it), what you keep ($, net %, % mkt), cart. The live lot's condition is the filled gold button. Buttons never move or change size when TCGplayer's prices arrive. One grey line a row: last sale, cheapest listed, sold a month, or where an estimate comes from (all of it on hover); amber when to double check. A $10+ market whose newest 3 sales and cheapest listing are all 15%+ under it (3+ sales in 30 days) is priced at its sales median ("≈$158.97 sold"), its line amber naming all three. A $25+ market with 3+ sellers and the newest 2 sales all 15%+ under it is priced at the 3rd cheapest seller or those sales ("≈$59.98 crowd"); a $10+ market whose newest 3 sales and cheapest listing are all 15%+ over it is priced at its sales median, 25% over at most ("≈$55.00 rising") |
| D7 | Your bid / profit buttons | Open card, under the condition rows | −/+ steps, send, "+$N → $bid" buttons |
| D8 | EN / JP / 中 / 한 | Open card, language row | The twin card, or the Chinese / Korean copy price with its sales and listings |
| D9 | Bid into Whatnot | Any bid tap with the extension | Chip says "Whatnot $X"; "under next $N" in red when priced out; never presses Place bid |
| D9b | Pre-bid | Open card, beside "send", desktop with the extension | "pre-bid $24 NM": your bid, never above the recommended max. Between lots it opens Whatnot's pre-bid box for the listing on stream and fills it; Confirm & bid is always Derek's click. "lot is live, use send" during an auction; the strip says "pre-bid $24 waiting" until a lot uses it |
| D10 | Lot strip | Sticky row above the results during a stream | Live lot, your max, leader, haul for this stream; under it the title on the left, "logging: <card>" and clear on the right. "⚠ weak room" in red after 15 active min under $10/hr there |
| D11 | Header chips | Top right | Goal chip (profit this month; spent of the target for this Amex statement, rolling over by itself after the close), sourcing timer (today / week, $/hr), stats, dashboard, ◉ live N |
| D12 | Stats sheet | "stats" | Verdict (soft / even / hot), tiles, dot strip, lot table, leaderboard |
| D13 | Dashboard | "dashboard" or cardcomp/#dash | Spent, net, charts, best / worst buys, streamers, export purchases, confirm wins N |
| D14 | Confirm wins | Dashboard "confirm wins N" or cardcomp/#confirm | The scan pictures from that lot, likely cards, pick then confirm, Undo, Skipped / Done tabs |
| D15 | Live now | ◉ live N | Revisit and Try groups, fit badge, viewers, margin, $/hr, $25+ share, watch ↗ |
| D16 | Feedback thank-yous | TCGplayer Seller Portal Feedback page | Pending feedback with a draft each, Send with a 3 s countdown, day cap |
| D17 | Buyer issue replies | A TCGplayer message thread | Order cards, issue type, refund math, draft; amber check line |
| D18 | Price check | Extension page pricing/drift.html | Moves and Direct undercuts from the last export read. Read only: never changes a price |
| D18c | Pricing | Extension page pricing/console.html, tab Pricing | "Make sure that whatever comes up next is intuitive for me to use": opens on how many cards should change, too low / too high / leave alone, each card with its reason. A tab each for English, Japanese, and Chinese and Korean. One price plan per language, % of market by days unsold: click a number, listed cards move to match, saved by itself. The columns are ranges of days he can change, split or remove. "Having to do all languages all at once": one review for all of them, Tick all for each group, his own price typed on any card. "It helps to know exactly which cards have direct and which cards do not": a label on every card, counts and a filter. Review list with ticks, over $75 one by one, sent from Price update (Chinese and Korean from CN / KR). What you changed, with undo and Put back. Never under his floor; $4.99 and $49.99 hold |
| D18d | Pricing, Cohorts view | Extension page pricing/cohorts.html, "Cohorts" beside "Prices" | "What happened to the cohorted user acquisition sort of view with all the pivot tables?": weeks listed down, day 3 to 60 across, % sold or cash back. Rows and a second split by week, price, language, Direct, rarity, set or Whatnot seller; filters, ready-made and saved views, pace against earlier weeks, two charts, and the cards behind any row. Looking only: no price can be changed, saved or sent here |
| D18b | Today's prices | Extension page pricing/update.html, first thing on it | "We should have a single stream": one button reads Live, waits for the list made from that read, shows one list, one Send. Cards over $75 sit in their own list under it, each sent only when ticked. Tabs: Daily prices (opens first), Full price round, Automatic. Steps fold; tables sort by any head, $ change and % change included; the log sits beside the Send pressed |
| D20 | Chinese and Korean prices | Extension page pricing/photo.html, tab CN / KR | Tabs Ready / Need you / No change; each copy with its photo, the cheapest other copy and recent sales (on both TCGplayer pages, his own first), and one bar: today's price, the suggested one, or type; the bottom bar totals what goes and sends only on Apply, one card checked first; the bar folds; name and picture open the TCGplayer page |
| D19 | Pull sheet | Extension page ship/pull.html (Home card, "Pull sheet" tab) | One click: regular Ready to Ship orders only, sorted in the Pull Sheet; prints black and white with Sheet2's columns and shading; columns sized to the cards so it takes the fewest pages; opens the packing slips PDF; downloads the Pirate Ship file(s). Marks nothing shipped |
| D21b | New set cushion | A card of a set out under 180 days | Open card, beside "margin": "new set: bids at 85% of market" (hover: which day). Phone small card: "NEW 85%" across the top of the picture. Older sets show nothing |
| D21 | % of market dial | Settings, first line | "Bids assume the card sells at − 100% + of market", what a $20 and a $50 card would bid, and whether the phone has the same settings (red with the reason when not). The settings button shows the % when it is not 100. The phone uses the same settings and has no control of its own |

## What a QA screenshot set covers

Phone: P1-P9 at the small card's own height, P10 at 70%, 95, 60 and the smallest panel (48 px), narrow (205 px),
P11 docked, P13 full view, and P3 on a two-printing card (Ditto 63 Delta Species). Desktop: D1-D2 and D4-D8 at 1280
(wide) and 660 (side panel). `node scripts/qa-shots.js` makes all of these. Features it cannot render yet (a live
Whatnot lot, the extension's own pages, TCGplayer pages) are checked by their own scripts/*-check.js mocks.
