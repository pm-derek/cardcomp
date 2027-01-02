# Batch intake page

Read before touching: extension/pricing/intake.*. Dated notes, moved word for word from CLAUDE.md on 2026-12-28; later entries win over
earlier ones. The rules that always apply are in CLAUDE.md. Add new notes here, not there.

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

## Japanese, Chinese and Korean scans (`extension/pricing/lang*.js`, 2026-12-30)

Derek: "I'm thinking about using the Roka Sifter to scan Japanese cards. It won't match it correctly to English, so we can use
our CardComp to look at every card and do some matching on our end ... I'll need to see the scanned image compared to the
CardComp image." And for Chinese / Korean: "grab a scan image ... and automatically list it in the English listing ... use the
paradigm or format that I generally use for my Chinese and Korean listings".

- Scan & Identify knows English Pokemon only. A Japanese / Chinese / Korean scan comes back as an English card (often the same
  art) or as "not identified", which still carries a guess. His test batch: 4 of 5 such guesses were other cards. **Never push such
  a batch to Staged**: it would list the cards as English. This page has no push.
- The page **only reads**: the batch list and a batch's items (through the Seller Portal tab, `inAllowed`), each scan photo
  (`ql-api.tcgplayer.com/images/<batch>/<item>/thumb.jpg`, 446 x 600; fetched signed in by `ccScanPic` in ui.js since 0.9.108, because his recordings were saved without cookies
  and a plain picture tag showed nothing on his Chrome; the address check in `ccScanPic` is the fence, the manifest path is not),
  the catalog, and the card reader with a flat-scan prompt (`LG_ASK`). `scripts/lang-check.js` fails if a write address appears.
- Japanese: a pick needs the printed number plus the printed set code or total, naming exactly one catalog card. A name alone is
  never a pick; a name that disagrees is flagged; two cards = both offered, none chosen. The sifter's English guess is shown in grey.
- Chinese / Korean: shown on the sifter's English card with the title in his format, `**CHINESE** NM Excadrill Secret 152/150`
  (language, condition, English name, the number printed on that card). No title without a number read off the scan.
- A separate review (2026-12-30) found two wrong-card paths, now closed and tested: the catalog has no cards under $1.50, so the
  only card on a number is often its Master Ball / Mirror version (759 such keys): a pick needs the SAME name, a longer catalog
  name is only offered. And a set code that fits no card must never fall back to the total (totals repeat across sets). A code two
  sets share (bw8, sv ...) never picks. For Chinese / Korean, a guess the sifter did not identify, or whose name the scan
  disagrees with, is a choice with the reason, never the pick, and gets no title.
- Tapping a batch reads nothing paid: "Read N scans" is a second tap. It stops on a refused key and after 5 failures in a row,
  saves every 10 readings, and no card can be confirmed while it runs (rows fill in place; a tapped row stays put until he
  changes tabs). No nav tab (nine would not fit): the page opens from Home, and that card is inside RECOG-BEGIN / END because
  the page needs `extension/recog/recog-read.js`.
- Nothing is confirmed until he taps, one card at a time. Only a card the page just offered for that scan can be chosen. Taps and
  readings are kept in this browser (`lgB<batch>`), so a scan is never read (paid for) twice.
- Not built: creating the photo listing. TCGplayer's page sends `admin/pricing/AddUpdateCustomProduct` and publishes straight to
  Live; it refuses photos under 750 px wide and the sifter's photo is 446. That is a new write and waits for Derek.

## Bin 3 pile on top of the stack (2026-12-30)

Derek: "when cards end up in bin 3. I match to the correct card through scan identify, then I have to go through my entire
stack and, one by one, figure out where the actual scan position is and put it back in ... when bin 3 is verified, just let me
put it at the top of the stack. Then have the scan position be accommodating to the idea that I can just take bin 3 and put it
to the top of the stack face up."

- Switch "Bin 3 pile goes on top of the stack" in step 2, on by default, kept in this browser (`inB3Top`).
- On: `batchsave` carries `b3top: true`; the Pull Sheet files each kept bin 3 card under the batch's highest Import Sequence
  numbers, in scan order (`biSave_`). `inTopSeq` / `inPositions(cards, bins, true)` do the same sum for the spots on screen.
- The sheet answers `moved`. When it is not the number of kept cards (an older script, which has already saved at scan spots),
  the page says so, turns the switch off and shows scan spots; the one button stops once before any push.
- The spots on screen follow how THIS batch was saved (`inB3Mode` per batch), never a switch flipped afterwards.
- The sheet counts a batch as ONE stack (WORKFLOW step 12); the page's spots count per bin. Same thing when a batch is one bin.
  Found by the review, older than this change, not settled with Derek.
- Not confirmed by Derek yet: "top" = front of the bin's stack = last scanned, and the pile keeps the order it came out in.

### 2026-12-31: first look at the scans page
Derek opened the mixedlang batch and asked "what am i supposed to do here?": 27 empty rows, the Read button easy to miss. He had
also looked for the page inside Intake. Now: before anything is read the page shows three numbered steps and no rows, and the
Intake page's step 1 links to it. His real Chrome showed the scan photos on this page (0.9.108).

### 2026-12-31: old Japanese cards (first real batch)
Derek's mixedlang run: Poliwrath (Expansion Pack), Dark Magneton (Rocket Gang) and a Typhlosion missed. Old Japanese cards
print the Pokedex number ("No. 062"), not a card number, and data.json lists them with `num: ""`, so the page's index (by
number) never held them: Poliwrath was offered only the SV2a card numbered 62. Now:
- `lgIndex` keeps `noNum`; with no set code and no total, `lgMatchJp` offers the unnumbered Japanese cards of the same name,
  oldest first, as CHOICES. Never a pick: a name alone is never sure.
- Derek: "you might be able to deduce it from the roca's identification of card name to help triangulate in addition to the
  photo match". The sifter's English match votes: its product -> English set (`enSet`) -> the Japanese sets that set was made
  from (`EN_TO_JP_NAMES`, read from index.html by `lgParseTwins`, one copy). A choice in such a set is marked "Sifter agrees"
  and goes first, only when the sifter's name agrees with the scan's. Still his tap.
- A catalog picture that fails at the large address falls back once to the other size (`catPic`).
- Open: the Shaymin (11th Movie Commemoration Set) was "wrong"; what the reader read is not known yet.

### 2026-12-31, later: Shaymin and Typhlosion from Derek's mixedlang run (0.9.112)
- Shaymin: the reader read it right ("Shaymin (Sky Forme) 001/009"); the catalog card is "Icy Skys Shaymin", number 1, and its
  name carries no total, so nothing was offered. Now: when no card on that number has the scan's name, cards on the number
  that share the Pokemon's name word (4+ letters, not a generic word like "forme") are CHOICES with the reason. Never a pick.
- Typhlosion: Derek confirmed Neo Premium File 1; "Sifter agrees" sat on "Gold, Silver, to a New World...", which has the
  other art. Neo Genesis has two Typhlosions (17, 18). Rule now: the sifter's set votes only when the English set has exactly
  ONE card of that name (`enSame`); otherwise the page says the set has N cards with this name and to compare the art.
  The mark's text also says the same art can be reprinted in another set (Premium File reprints are not in `EN_TO_JP_NAMES`).
  Cost: holo + non-holo pairs (Team Rocket's Dark cards) lose the mark too.
- Review of that change: suffix / owner / region words (VMAX, Alolan, Team Rocket's ...) are not a shared name (`GEN`); more than 6
  cards sharing the word = offer none; no mark and no flag when the sifter's set has no card of that name.

### 2026-12-31, evening: check and fix a reading on the row (0.9.113)
Derek, after his first list had four rows with no title and "11/07" for a Gem Pack Swinub: "i need an easy way to check the
numbers with what you come up with. perhaps you do a zoom in on the scanned card number and place it next to the numbers you
recognize", "i should have a language verification feature as well", "clicking to see zoomed in pictures is a bit annoying,
how about mouseover?", and on Spanish / German cards: "yes would title it the same way".
- Close-ups are CSS crops of the same scan photo (top 5-19% = name band, bottom 84-97% = number band, measured on his scans:
  the sifter's photo has a white margin). No second request, no new reading.
- His corrections live in `fix` beside `reads` and `picks` (chrome.storage `lgB<batch>`): language, number, total only
  (`lgFixed`, letters and digits). The reader's own answer is never overwritten; typing the read value back clears the fix.
  A changed number re-runs the Japanese match. A confirmed card on the English page keeps its card and gets the new title
  when he fixes its number or picks another listing language; any other fix on a confirmed row (a Japanese card's number, a
  language moving to or from Japanese / English) puts the row back under To do. Copy builds every title fresh from the row.
- The large pictures let the mouse through, so while they are up a click anywhere but the pair only puts them away.
- Titles: for a card on the English page the title is built from the SIFTER's card name + the printed number, at the time
  he confirms and again when he fixes a number or language. A name the reader got wrong no longer blanks it (Excadrill read
  as Gurdurr, Geeta as Jacq: both numbers were right). The row still says the names disagree and it is never the pick.
- Spanish (es) and German (de): same path as Chinese / Korean, tags `LG_TAGS`. The scan reader gets its own copy of the
  answer shape with those two languages; the stream reader's is untouched.
- Gem Pack numbers ("11 07/07" = 1107/07) are in the reader's prompt. Not proven on a real scan yet.
- Not done: looking a number up online (Derek asked; a web lookup is not dependable enough for a buyer-facing title, and
  the number is on the scan), editing the condition (it is the sifter batch's, not read from the card).
- 0.9.114 (Derek: "can zoom more into the number, although sometimes its on left side, sometimes on right side"): the number
  close-up is two halves, the bottom left and bottom right corners (40% of the card's width each), in the same box size.

### 2026-12-31: Japanese upload file on the scans page (0.9.115)
Derek: "listing japanese cards is easy its an upload csv file since tcgp has a sku for pokemon japan." The page MAKES a file, nothing more: he imports it and moves it to Live himself. No write to TCGplayer was added.
- `lgJpFile` (lang-core.js): confirmed Japanese cards only, one line per TCGplayer id, copies added up in "Add to Quantity". A card goes in only with exactly one id for its condition and a price shown on its line. No condition, no id, no price, or copies of one id at different prices: left out with the reason. Two printings on TCGplayer (1st Edition and Unlimited): left out until he picks the printing on the line, never taken from the catalog (the skeptic review found 1,723 Japanese cards the catalog knows only as 1st Edition).
- Condition is the sifter batch's, not read from the card, so each row has a condition picker (`fix.cond`). It also feeds the Chinese / Korean titles. A typed price is dropped when the condition changes.
- Ids and market per condition: the `cardcomp-tcg-skus` message with `market: true` (tcgfast.js). Asked only on his button.
- Price: `lgPlanPrice` reads where a Japanese card starts on his plan from the private repo (price-curve/start.json, console.json), the way the Pricing page reads them. No plan number is in this repo. Under the plan's lowest price: TCGplayer market, said so on the line. A card he already lists (pricecheck.json) keeps today's price, because the import sets one price for every copy. Files missing, odd or over 4 days old: price blank, card left out until he types one.
- Listing twice is the risk ("Add to Quantity" adds on every import). The page cannot see Staged, so this is a warning, not a lock: it remembers the file was made (`made` in `lgB<batch>`), shows a red box, and a second file takes a second press. The page says to import once, with Staged empty.
- Not built: the Chinese / Korean photo listing (a new write, waits for his hand test and OK).

### 2027-01-01: pick which bins go into an intake (0.9.117)
Derek, after sifting 65 cards into bin 1 (48) and bin 2 (17) and wanting only bin 1: "i only want to do the 48 but it says its about to do 60 ... in the future i want the ability to pick which bin".
- Step 2 shows a tick per bin ("Bin 1 · 48 cards") when the batch has cards in both; both ticked to start. Kept with the bin 3 choices, under `bin1` / `bin2` in the same stored object.
- One rule decides it everywhere: `inBin` answers "out" for a card of an unticked bin, so the totals, the spots, the push plan, the Staged check and the flags all agree without their own copy of the choice.
- The Pull Sheet needed no change: `inSheetCsv` marks those cards Bin3 with no choice in the export the sheet gets, which the sheet has always read as set aside (what he used to type in Batch Import). Checked against the real script: Staged holding the left-out bin too is refused, Staged holding exactly the kept cards is accepted. Batch Import therefore shows a left-out bin's cards as Bin3.
- A bin 3 card cannot be kept into a left-out bin (its choice counts as not made). No card kept at all blocks the save.
- The left-out cards cannot be listed from this batch later: once any scan of a batch was pushed, the page refuses to push the batch again. He rescans them as their own batch.
- Review (separate agent, real script in a mock sheet): no path skips `inBin`, nothing pushes a left-out card. It found that ticking the OTHER bin after the first was filed, with a hand push, let the sheet rebuild an upload for cards it never filed. Page side: the ticks lock when the one button starts its push (`bins.pin`), and plain Save refuses then. Script side (`stSave_` should refuse a Staged that is not the filed print) is NOT done: needs Derek's go, it is a live sheet change.
- Still open: the sheet counts a batch as one stack and the page counts spots per bin, so with both bins kept and the piles stacked the spots can differ. One bin kept has no such gap.

## 2027-01-01: review rows enlarge on mouseover (0.9.118)

Derek: "Instead of clicking to expand the view, I want to mouse over to see it." The scan beside the matched card on a review row
now shows large while the mouse is on the small pair, as on the scans page, and goes when the mouse leaves. The large view never
takes the mouse (`.picov.hov`). Enter or Space on the pair still opens and closes it for the keyboard. While it is up, a click
anywhere else only puts it away: it covers the page, so a click must never reach a tick or a button he cannot see. Scrolling and
Esc put it away too. Nothing is marked by looking.
Review (separate agent): the hover is for a real mouse only (`pointerType`), because a finger's made-up "mouse left" closed the view
just before the tap landed on what was under it; `paint()` puts the view away; after a scroll it stays away until the mouse itself
moves (`picQuiet`), so the next row sliding under a still mouse does not black out the page; a tap or Enter opens and closes it.

## 2027-01-01: the page says where the batch goes (0.9.119)

Derek, after asking in chat where 42 LP cards go: "at what point can cardcomp start doing this without me messaging you each time
for it?" and "lets put into an existing column if possible".

- Step 3 has a "Where it goes" box. After a read the page asks the Pull Sheet `intakewhere` with the kept copies and their
  conditions (`inWhereAsk`). The sheet only reads (Locations + the Box tab) and answers up to 6 older batches plus the new batch.
  The sheet's first spot is ticked and marked Suggested; the second spot and the new batch sit under it; one tap changes it.
- The rule lives in the sheet (`boxWhere_`), not here: one condition only, a batch whose cards left are all that condition, a
  closed column with room for the block, batches that still have cards before sold-out ones, then the fewest cards to shift back.
- Filing: when the sheet asks its "Intake batch" question, the page answers it once with the pick (a batch number, or blank for
  new). Every other question still comes to him. The sheet works the block's numbers out again itself; when they are not what the
  box showed, the filing log says so in plain words (`inWhereFiled`). Never swapped silently.
- `inWhereRead` takes whole numbers and short column names only; anything else shows no spot and the sheet asks as before.
  An older script answers "unknown request": the box says the sheet will ask.
- The box has its height from the start (180 px, one line per choice), so the gold button never moves when the spot arrives.
- Not asked while a step runs; asked again on Read again and when the kept count or conditions change (bins, bin 3).
- It trusts the Box tab's "Full at". Derek, same night: "all columns are about the same ... column 8 ... ive cleared them all out".
- Review (separate agent, real script in a mock sheet): block numbers, conditions and the one-time answer held. Fixed from it: the
  gold button waits while the spot is being found (a pick he never saw is never sent; after 25 s the sheet's own question comes
  back instead); only a spot found for the batch and cards on screen is used (`whereNow`), and "Start the next batch" clears it;
  in the sheet, a batch that already took a block today is not offered, the call never writes, and the column is the one that
  holds the block's first number.

### 2027-01-01: conditions set by pile on the Intake page (0.9.132)
Derek: "I have to individually scan mod play, heavy play, and damage cards because, with scan identify, you have to pre-select
what condition the cards are in ... a lot of taps of checkboxes ... I'd like you to explore the ability for me to easily mix piles
of cards together. Also make it very clear when there are 2 of the exact same card in 2 different conditions in the same batch so
that I avoid doing that" (he pulls by sifting to the first copy he reaches). Then: "Yes near mint and light play should be
separate. There are exceptions where I will sometimes find a card along the way ... one light play that doesn't adulterate the
entire batch. Yes mod play, heavy play, and damage can be mixed together. I think it's okay for the intake page to change
conditions on my behalf in a way that's really easy".
- Step 2, "Conditions": one quiet line (copies per condition) until opened. Open: every scan in scan order with a condition
  picker. Picking changes that card only; a button in the bar at the bottom of the window then offers "Also the N scanned after
  scan X", which stops at the next card he already chose (his next pile) and passes over left-out cards (`inCondReach`,
  `inCondFill`). Choices live on the page (`S.cw`) and survive Read again; step 3 is blocked while any is unsent.
- A scan with two copies or a condition outside the five is shown but never picked or sent (`inCondCan`).
- The write (second request that changes Scan & Identify, after the push): `POST batch/<id>/update-items-with-version`, the call
  TCGplayer's own page makes (his capture of batch 497105). Gate `inCondAllowed`, body only from `inCondBody` (six fields a scan,
  five condition names, the card id never changes), built only in `qlCond`, called only from `condRun`. On his button, after a
  5 s countdown he can cancel, under the `pu-apply` lock, only when the export still equals what he reviewed, every scan still has
  the reviewed condition and id, none is pushed, and this page has no push on record for the batch (`inCondPlan`).
- Sent as a list (50 a call). Whatever TCGplayer does not confirm is read again and sent one scan a call, the only form seen in
  his capture. NOT PROVEN on the real site: the list form, and `waitForIndexing: true` (his capture had false).
- The answers are not trusted: the batch is read again (up to 6 looks) and the page shows what Scan & Identify holds. A choice
  the batch does not show stays on the row, with a plain line. Ids and prices are never worked out here: they come from the new read.
- Same card (name, number, set, printing, language) in two conditions among the kept cards, his choices counted: red box at the
  top of Conditions with each copy's spot and "Leave this copy out" (`inCondTwins`). A warning, not a block.
- One card left out by itself: `bins["x" + seq] = "out"`; `inBin` answers "out", so totals, spots, the push, the Staged check and
  the sheet (marked Bin3, set aside, via `inSheetCsv`) all agree. Locked with the bins once pushed (`pin`).
- `inCondMix`: amber line when Near Mint, Lightly Played and played cards mix beyond one stray card. Never blocks.
- Nothing moves under the mouse: rows are built once per read and only the condition cell is redrawn (`CDR`); every row has its
  height from the start; the red box, the left-out line, the status and the buttons sit BELOW the list, the button bar stuck to
  the bottom of the window. (A full redraw reloaded the pictures, the list jumped and a click missed its button: found by the check.)
- Two reviews (security, and code + layout), 2027-01-01. Fixed from them: pickers lock during the countdown and while changes are
  sent and checked (`condOff`, `CDRUN`); a pile no longer replaces choices further down; Undo after a send that was not fully
  shown reads the batch again (`S.cwUnsure`); one at a time only after "won't take a list" (HTTP 400 / 404 / 405 / 413 / 422) or
  an answer that leaves scans out, never after 429 or 5xx, and at most 200; the saved-to-Batch-Import line is cleared after a
  change; another batch can't be picked during the countdown.
- Known, not fixed: a second tab can rewrite the bins without the pushed mark (`binsSave` writes the whole entry; the push mark
  and `isPushed` still stop a change); a hand push in Scan & Identify in the second between the last read and the call is
  only caught by TCGplayer's version number, if it counts a push.
- 2027-01-02 (0.9.133, needs the Pull Sheet script of the same day): `inWhereAsk` also returns `cards` ([name, number, condition, copies] of the kept cards) and `sig`; the page sends the cards with `intakewhere` and the sig is part of the box's key, so a changed condition asks the sheet again. The sheet owns the rule (which conditions may share a batch, and never a batch that holds one of these cards in another condition, Derek: "make sure that there are no cards of the same name but different condition"); the page only shows what comes back. An older script ignores the cards and answers as before.
- 2027-01-01 evening (0.9.136), two changes Derek asked for mid batch:
  - Mix-up checks stick. Derek: "once i validate cards, they sdhoulnt show up again if i 're-read' the batch (which ahppens
    after i fix those cards on tcgp)". A tick used to belong to the whole group and held only while the group's list of scans
    was the same, so one fix un-ticked every card in it. Now `inMixOk` keeps `seen[scan]` = that scan's name, set, number,
    printing and group (not its condition: review, the page's own condition change would un-check a whole pile). After Read again a checked scan shows again only when one of those changed; a
    "wrong" mark is dropped the same way once the scan changed. Old group ticks become per-card checks once. A group folds when
    every card in it is checked; a group whose every card is marked wrong has nothing to tick.
  - Several cards at once in Conditions. Derek: "i need to be able to quickly select multiple cards at once. could be a shift
    click like on spreadsheets or a lcick and drag". A tick box per row; a click on the row ticks it, Shift+click ticks every
    card from the last ticked one to this one (left-out cards and rows the page can't change are never ticked); the bar at the
    bottom then shows "N selected: set to NM / LP / MP / HP / DMG" and Clear. A pick in the dropdown of a ticked row also goes
    to all ticked rows. It REPLACES "Also the N scanned after scan X": marking three piles in a row with that button, without
    sending between, gave wrong piles (every later card already counted as chosen, so the next pile reached nothing).
    `inCondReach` and the `after` argument of `inCondFill` are no longer used by the page. Ticking sends nothing; the gold
    button, its countdown and `inCondPlan` are unchanged.
- 2027-01-01 late (0.9.137), scans page (`pricing/lang.js`). Derek: "non-eng scans can also do conditon updates right?" Yes, per row
  since 0.9.115; now also several at once like the Intake page: a tick beside the scan number (rows that show a condition
  picker), Shift+click ticks every row on screen from the last ticked one, the bar stuck to the bottom gives them one
  condition (`setConds`, the same steps as the row's picker through `fixOne`), and a pick on a ticked row's picker goes to all
  ticked rows. Ticks clear on a tab change, a batch change and while reading. As before the choice stays on this page (upload
  file and titles); Scan & Identify is not changed.
- 2027-01-01 late (0.9.138), scans page. Derek: "I've added non-Asian cards as well ... possibly German or Spanish, Portuguese,
  Italian. I'm not sure exactly what's in there." Italian, Portuguese and French added beside Spanish and German (`LG_LANGS`,
  `LG_TAGS`, the reader's language list and its cue words, the tiles row is now eleven). Titles **ITALIAN** / **PORTUGUESE** /
  **FRENCH** are Claude's reading of "title it the same way" (his Dec 31 answer was about Spanish and German); told him. Any
  other language still reads as "Language not clear" and gets no title.
- 2027-01-02 (0.9.142), scans page. Derek: "When there are multiple cards that are the possibility for the scan, if I mouse over
  the possibilities, they should show up in the large format side by side with the scan." Each possible match (`.alt`) now
  opens the same large view as the pair: his scan beside that card, while the mouse (or keyboard focus) is on it. While the
  large view is up a click still reaches only the pair, and now also the one possible match being shown (`HOVALT`), which
  chooses it as before; every other button stays out of reach. He also asked for Portuguese: it has been a language option
  since 0.9.138, so he was on an older extension.
- 2027-01-02 (0.9.143), scans page: "Find it myself". Derek: "Maybe you let me have the ability to search for the card manually
  using CardComp's search engine, and then we can set it that way ... I want to be able to redeem this batch and not set
  anything aside" (his example: the Japanese Rockets Sneak Attack, which the catalog names without "Team" and without a
  number, so nothing was offered). A button on every To do row opens a panel: his scan on the left, a search of CardComp's
  card list on the right (`lgFind` in lang-core.js: every word must be in the name, set or number; plain word match, not the
  main app's MiniSearch, which the extension does not carry). The row's language decides what is searched: Japanese cards
  for a Japanese scan, English cards for the languages listed on the English page; no language or English = no search.
  The box starts with the name read on the scan as a search only; a card is set only by his click (`chooseFound`, pick
  marked `hand: true`, the row says "You found this card yourself"). It widens the old rule "only a card this page proposed
  can be chosen" to "or a card of the catalog he searched for and clicked", at his ask. A card missing from data.json cannot
  be found this way. Review fixes the same day: when no card has every word (three or more typed) the cards with all but
  one are shown and the panel says so (his example reads "Team Rocket's Sneak Attack", the catalog says "Rockets Sneak
  Attack"); "4/102" searches the number 4 only; Pokemon cards only; a folded printing with its own product keeps its
  printing name on the row; the panel closes on any repaint and the click re-reads the row. Not solved: a scan the reader
  could not read has no language, so it cannot be searched and can only be set aside.
- Progress on the scans page is saved after every tap in the extension's storage (`lgB<batch id>`: readings, picks, set
  asides, fixes, prices, printings), so a reload of the extension keeps it; removing the extension does not.

### 2027-01-02, later (0.9.144): a scan the reader could not read is finished by hand
Derek: "I want to be able to redeem this batch and not set anything aside." A row whose scan could not be read had no
language, so "Find it myself" had nothing to search. Now the panel asks "Which language is this card?" (his tap, English is
not offered: that card belongs in a normal intake batch), then opens the search. `lgFixed` marks `langByHand` / `numByHand`;
`lgPropose` gives an unread row a language only from his own choice, never from the reader's guess on a failed reading, and
only the number he typed counts. Nothing is proposed for such a row. A card on the English page has no listing title until
he types the printed number in the row's number box.


### 2027-01-02, afternoon (0.9.145): the Find it myself panel sat at the bottom of the window
Derek: "The Find Myself module is stuck to the bottom of my screen. Can't functionally use this." The overlay was a grid
with `place-items: center` and the box had `height: min(820px, 100%)`: with 40 results the grid row grew to the height of
all the results and the box sat in the middle of that row, far below the window. The tests only ever had two results.
Now the overlay is a flex box and the box's height comes from the window (`calc(100vh - 48px)`), so results scroll inside
it. `lang-check` fills the panel with 40 results at 700x600, 1240x400 and 1500x1000 and fails on the old CSS.
A result whose picture TCGplayer does not have says "No picture on TCGplayer" instead of a broken-picture mark. The
reader's language cues now include the evolution line of older cards (his Italian Wigglytuff, "Evolve da Jigglypuff",
read as "Language not clear").

### 2027-01-02, afternoon (0.9.146): scans page progress, said on screen and harder to lose
Derek: "since we're doing so many fixes, i keep reconfirming cards that i had already confirmed in the past, can we save
states better? a save button perhaps? account for edge cases (such as if i go and edit a card myself in scan and identify)".
The cause was NOT found from here: ids stay the same when he edits a card in Scan & Identify (his own recording shows it),
and every tap already saved. What could lose picks without a word, now closed:
- a save that failed was silent (`put` ignored `chrome.runtime.lastError`; the extension had the 10 MB storage limit). Now the
  line under the list (`#sst`) says "✓ Saved on this computer 12:41 PM: 23 confirmed" after every tap, and says in red when a
  save failed. The manifest asks for `unlimitedStorage`.
- two open scans tabs: the older tab's next save wrote over the newer one's. Each save carries the page's id (`by`); a save
  from another tab is taken over on screen (`storage.onChanged`).
No save button: every tap saves, the line is the proof. Each confirmed card remembers what the sifter called it
(`pick.src` = product id | name | number). On opening a batch, a card whose `src` changed (he edited it in Scan & Identify)
goes back to To do with "You changed this card in Scan & Identify after confirming it here"; the others stay. A card
confirmed by an older version has no `src`: it is kept and noted now. Still by design: correcting the language or the
number of a confirmed Japanese card on its row takes the confirmation back (review, 2026-12-31).

### 2027-01-02, afternoon (0.9.147): the printing is his to pick on the row
Derek: "For a lot of these cards where they have different types of printed conditions (like reverse holofoil, holofoil,
unlimited ... shadowless), don't we need the ability to check those?" Until now the printing was asked in one place only,
the Japanese upload file, when TCGplayer listed more than one. Now a confirmed card whose product has more than one printing
in CardComp's card list (`lgIndex().prints`, from `px`; a folded printing with its own product belongs to that product)
shows "Printing: Which printing?" with each printing's market price. Nothing is preselected; the reader's finish guess is
only words in the hint. The pick is `S.print[id]` (the same place the upload file's own picker writes), saved, and copied
as the last column of the list.
Upload file (`lgJpFile`): printings are compared under any spelling (`lgPrintKey`: TCGplayer's "" is "Normal"). His printing
is never swapped: when TCGplayer has no listing id for it, or lists only another printing in that condition, the card is
left out with the reason. With no pick the file behaves as before.
Chinese / Korean / European rows: the pick is kept for the listing step (not built yet); titles are unchanged.
