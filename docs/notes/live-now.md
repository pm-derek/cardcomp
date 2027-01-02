# Live now list and weak room

Read before touching: extension/scout/, scoutWeak. Dated notes, moved word for word from CLAUDE.md on 2026-12-28; later entries win over
earlier ones. The rules that always apply are in CLAUDE.md. Add new notes here, not there.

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
- Weak room, since 2026-12-28 (roadmap, on Derek's log replayed through this page's own net and time, 120 rooms): red under $10/hr after 15 active
  min (`SCOUT_WEAK_MS` / `SCOUT_WEAK_HR`), and on the phone too (`weakNow` -> goal line "⚠ weak · buy 66%", READ at rest "⚠ WEAK ROOM · 18 MIN"), silent while over a quarter of the wins have no price. Bridge 0.16.40.
  Before: (`scoutWeak`, set in `refreshVerdict`): after 30 min sourcing in this stream, red "⚠ weak room" under $5/hr (no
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
- Cards filter (Derek, 2027-01-01: "filter for expected cards within a stream ... I like to look for modern shows"): chips
- Titles as a filter (Derek, 2027-01-01: "stream titles WOULD be helpful at least as a filter"): with a cards filter on, a show whose
  title mentions the kind (`scoutTitleSays`, "MODERN & VINTAGE" mentions both) gets its own "Title says ..." group after "your log
  says so". Kept apart because in the log titles barely matched what sold.
- Quick looks step aside (Derek, 2027-01-01: "I'll watch the stream for maybe 2 or 3 cards ... then I'll leave. That's a signal to not
  show me that stream again for 20, 30 minutes"): `scoutVisit` groups the lot reader's messages per seller. A visit ends after 3 min
  with no message from that stream (a tab in the background keeps reporting, a reload is back in seconds). 4 lots or fewer, or under
  6 min, with no bid, lead or win = quick look: that show folds into "Looked at, back soon" for 30 min after you left, one tap away,
  then returns. Longer visits only tag "seen N min ago" and sort after unseen shows; the header counts "N not seen yet". Kept in
  localStorage `cardcomp_live_seen` (12 h), nothing goes to the log. Why he left is not guessed yet (he said "for now").
- Table rework (Derek, 2027-01-01: "improve the filters/sorts/table features ... apply best in class uiux"): one toolbar (cards kind
  as a segmented control, "5-40 viewers" toggle saved in `cardcomp_livesmall`, "Not seen", a search over titles and seller names,
  "/" focuses it, Esc clears it first). Sorting moved from a chip row to the column heads (viewers sorts smallest first, ▴).
  Rows are two lines and the whole row opens the stream (not when text is selected). "showing N of M / clear" and an empty state
  when filters hide everything. Quiet by default: "cards ?" and "title says" tags only show with a cards filter on; "singles" and
  "last N days ago" left the rows ("singles" still counts in the fit score, see its tooltip). Search skips the Whatnot tags
  because "Vintage" is a standing tag. The 20 s refresh does not repaint while the search box has focus.
  All / Modern / Vintage / Japanese above the sort (localStorage `cardcomp_livekind`). The kind comes from Derek's own log:
  `scoutMix(rows)` counts the cards he tapped or opened in a seller's lots (cart lots, Chinese copies and rows with no card
  left out) as modern (English 2020+), vintage (English before 2010) or Japanese; `lotRow` now keeps the card's year `y`
  (else `BY_ID`). `scoutKind`: modern at 60%+, vintage 25%+, Japanese 30%+ (several can hold; none = "mixed"); under 10
  cards read = can't tell, never a guess. Checked on the log (1,411 sittings, 97 later sittings of a seller with 10+ cards
  before): the past mix carries over (corr 0.45 modern, 0.48 vintage, 0.75 Japanese; 60%+ modern -> half or more modern next
  time 45 of 56, vintage 10 of 16, Japanese 8 of 12). Tiles say little: the "Vintage" tag is a standing tag (17 of 29 logged
  tiles, 2 mostly vintage), titles say "modern & vintage"; `scoutTitleKind` counts a title only when it names one kind
  alone, as a hint ("title says modern"). With a filter on: sellers the log says fit, then "Can't tell yet" (new or under 10
  cards, title hint first), and a count of the hidden ones with "show all". Each row tags its seller's mix ("modern 80%").
  App only (no extension change).
- Refresh on his tap, a whole list, one ranking (Derek, 2027-01-01: "it was hard to find good channels to stream and good streamers"; he
  picked "Live now mixes new and known sellers, says when it is incomplete, and refreshes only on your tap"). What was wrong: the
  background reload (Dec 15) drew only the first screen in a hidden tab, and that short read replaced the whole list; the header said
  "read 1 min ago" because the page resends each minute; new sellers sat under every known one, though long stays with new sellers pay
  about the same. Now nothing scrolls or reloads by itself (Whatnot's US terms, read that day, bar "any automated use of the App").
  "⟳ Refresh" -> `cardcomp-scout-refresh` -> `scoutRefresh`: his Pokémon list tab (the one with most Pokémon shows, else the last
  list address, `scoutFeed`) comes forward and loads, scout.js asks `cardcomp-scout-mine`, scrolls to the end, sends the list with
  `fullAt`, says `cardcomp-scout-done`, and the tab he was on comes back. He scrolls or clicks there = it stops and he stays. While it
  runs (~15 s, a minute at most) the stream tab is out of sight. A bid tapped then is refused ("no stream in front, not sent"): QA found it
  was armed instead, and would have filled the next stream's box. An armed amount now also dies when the tab changes page
  (`offStream` / `samePage` in whatnot.js). A page that never loads is given up after 25 s (`scoutState`) and the stream comes back.
  Only a list that is mostly Pokémon counts as the Pokémon list or as whole (`scoutPoke`). `scoutMerge`: a part read adds to a
  whole one, only a new whole read replaces it. Shows carry their own age: dimmed with "9m old" after 7 min, gone after 20. A gold
  line says "only part of the list" or "N minutes old". `liveRank` compares badges first (top, good / try, ok, weak). Not confirmed
  live yet: Whatnot's page was only mocked.
- Weak last hour (same day, same pick): `scoutWeakHour`, red "⚠ weak last hour" when the last 60 clock minutes here (a gap between lots
  counts 15 min at most) made under $10. The whole-stay rule stays. Replay with this page's own net: in ACTIVE time the rule almost
  never fires, because watching a dead room is not active; in clock time it fired in 16 stays since Oct 16, in 11 of them before the
  old rule, and the rest of those stays paid well under half of what the others did (small sample, near one a week).
- `node scripts/scout-check.js`. Extension 0.9.139; first 0.9.91 (rebuilt 2026-12-28 from PR 171, first written as 0.9.37).

- 2027-01-02: the phone has its own way from room to room, ▸ next room (docs/notes/phone.md). It uses `scoreShow` / `liveRank` from here, so a
  change to the ranking moves both.
