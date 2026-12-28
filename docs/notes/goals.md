# Monthly goals, spend target, win celebrations, READ at rest

Read before touching: the goal chip or line, budget.js, winCheer. Dated notes, moved word for word from CLAUDE.md on 2026-12-28; later entries win over
earlier ones. The rules that always apply are in CLAUDE.md. Add new notes here, not there.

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

## More notes

Statement rollover (Derek, 2026-12-22: "it says I've spent 13 of 11K for this month ... I thought this bar would reset"): the
target is per Amex statement (closes the 20th), never per calendar month. The day after budget.json's close the chip used to
fall back to December's spend over planMonth + safe, which was no target at all. `goalCycle` now rolls to the next statement by
itself: target = the plan's daily Whatnot budget after the close (worked out from planMonth / planToClose) x the statement's
days, spent from its first day; an old cash read shows an amber "⚠ to <close>" and, with room, "cash tab <date>" in place of the month total. With a cash read
inside the statement the bar still runs over the whole statement (spent before the read on both sides), so typing a new
balance does not send it to $0; the room left is unchanged. Red (`G.low`, desktop and phone): under $250, or under half of
what an even pace leaves for the days to go. goals-check. Bridge 0.16.34.
