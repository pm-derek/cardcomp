# Confirm wins queue

Read before touching: the CONFIRM block, phonereads.js, scanpics.js, locopen.js, purchases.js. Dated notes, moved word for word from CLAUDE.md on 2026-12-28; later entries win over
earlier ones. The rules that always apply are in CLAUDE.md. Add new notes here, not there.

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
