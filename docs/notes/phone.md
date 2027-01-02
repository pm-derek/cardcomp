# Phone overlay

Read before touching: phone/bridge.js or anything shown on the phone. Dated notes, moved word for word from CLAUDE.md on 2026-12-28; later entries win over
earlier ones. The rules that always apply are in CLAUDE.md. Add new notes here, not there.

## More notes

- Mobile stays clipboard: the Whatnot app cannot be typed into from a browser (iOS no path, Android would need an accessibility service). Don't build that unless Derek moves to desktop bidding and it proves worth it. Phone app over the Whatnot app (2026-10-23, competitor PalletTrade does this on Android): plan, constraints and what to reuse in `docs/mobile-overlay-handoff.md`. Card picture (Derek, 2026-11-04: "tapping the card to confirm which card it was expands it"): on the phone's small card a tap on the picture or name does nothing, 🔍 opens the full view, and a double-tap on a card picture shows it large, a tap anywhere hides it (`#phonepeek` in bridge.js `wrap()`; in the "Which card?" pickers a tap picks and a tap on the picked card's picture within 0.4 s shows it large). Hold-to-peek shipped first and was dropped the same day (Derek: "it closes the panel"; a hold read as the pinch that folds the panel). Capture lost (Derek, 2026-10-29: "I have to restart the overlay when I switch screens"): consent stays Android's usual choice (Derek picks "A single app": the entire screen would put the other app in a split-screen frame and shrink the card); when Android ends the capture (or two grabs in a row return no frame while Whatnot is on screen) the bubble turns red "start" and one tap re-asks through the invisible `ConsentActivity`, then reads. Other apps read as lots (Derek, 2026-10-30, dashboard "spent $11,257 today"): the lot reader sent every window's text while Whatnot was live, so in split screen Chrome's half (eBay, TCGplayer product pages, CardComp itself) became lots and "wins" ($1,500 "Ungraded", $702 "Base Set Theme Deck", "3 Month Snapshot" x8); `pushScreen` now sends Whatnot's window only (the Custom fill already did). Needs the new APK. Audit 2026-10-31 (phone): the Custom fill clears the box, types, reads back and only reports ok on an exact match, else clears it and says to type the amount ($19 sent had become a $1,919 max, $16 a $116 max: the box kept its old amount and the fill never looked); the phone never learns Derek's name from the screen (goldenboyztcg was stored as him on 10-29 and 4 of their wins logged as his; "You won" / "You're winning" already mean Derek, a name only from the app's settings `wnUser`); `pushScreen` sends only nodes visible to the user (hidden stale "Sold" / "X won!" under the keyboard read as sales); a new title on a live lot counts only after it holds 1 s (`titleHeld`, `HOLD_MS`; the Custom sheet sliding in split 8 lots in two, Derek's tap on the unsold half), sheet lines ("What is Max Bid?", "+0s", "When on, we'll...") are never title or condition (`SHEET_TXT`); a lot that ends with no Sold / won seen logs winner "", me:false, `at` = last seen (`lot.seenAt`); condition by first word (`condOf`: Light / Lightly -> LP, Moderate(ly) -> MP, Heavy / Heavily -> HP, Damaged -> DMG; "Light Played" was blank on 114 lots and priced NM; same `condOf` in extension/whatnot.js); sudden-death timers "💀 00:14" read (`timerOf`); iLed only from "You're winning!" or a lead under the configured name, never "You won!", and Derek's phone leads go in `hist` / `leaders` as "me". Checks: phone-check section 6. Bid at the minimum (Derek, 2026-11-08: "when the suggested bid matches the stream's minimum, it doesn't enter the amount into Custom"): an empty Android box reports its grey hint as its text, and Whatnot's hint is the minimum bid, so the read-back took the hint "$3" for a typed $3 and said ok with the box empty (no dump, since it "worked"); at other amounts the same empty box failed as "would not hold $3 / $5" (dumps 11-02, 11-04, the box showing the hint "$2"). Now `isShowingHintText` never counts; the 1st try types without focusing the box (Derek, 2026-11-08: "I don't like how the keyboard comes up, it moves the Submit button"), the 2nd focuses and taps it, the 3rd pastes (clipboard + ACTION_PASTE), with the keyboard held hidden (`softKeyboardController` SHOW_MODE_HIDDEN) and focus cleared after, so Submit never moves; the amount box is the editable nearest above Submit and never the chat box ("Say something…"), and the failure says "it stayed empty". Needs the new APK.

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

## More notes

Japanese card under English prices (Derek, 2026-12-28, after a Japanese Mewtwo VSTAR bid off English prices on the desktop: "at the very least make it super loud if the language is jp"; 12-29 "Build both" for the phone). `jpMis(r)` in bridge.js: the last reading said Japanese (`READ_JP`, set in the autoMatch wrapper) and the card on the small card is an English Pokemon single. Shown with no added height and no bid moved: a red pulsing edge (`#phonecard.jpmis::after`), "JAPANESE CARD / EN prices" on top of the picture (`.pjp`), "JP" before the name only once the picture is gone (`.pjn`, s4+ and the full view; beside the picture it cut the name at 205 px), the language button red (`.lg.mis`). Nothing swaps. Only on a card that reading offered (`READ_JP.ids`), never on one Derek searched or kept. Ends on a tap on the red band ("EN prices ✕" = it is English; handled in the picture's capture click listener in `wrap()`, a plain onclick there never fires), when Derek chooses English (language button, the EN question: `READ_JP.off`), types a search, or the next reading. Not shown when the number and total exist only in English (`m.swapped`: the language read is the doubtful part), in the pickers or the Chinese view. December journal: 40 of 4,238 scans read Japanese with an English card on screen; some are the reader mistaking an English Mega ex for Japanese, so expect a few false alarms. The red edge sits 3 px inside the card so the scan-state edge (gold / green) still shows round it; a new-set tag moves under the band. QA (PR for this): the first cut hid the NEW tag, cut the name and had no one-tap way to say "English". Bridge 0.16.41, no APK; phone-check section 9.
English read as Japanese (Derek, 2026-12-18: "a few of my recent scans have been incorrectly registering English cards on screen as Japanese"; journal: Magmortar and Kyogre full arts read "jp" with no number, the English twin has the same picture): a Japanese read with no number and no total asks "read as Japanese, no number seen. English? Delta Reign #107 [EN]" on the small card (`READ_LANG`, `langLine`, one tap = `langTo(id, "en")`); the prompt says jp only when Japanese characters show, never from art or layout; Delta Reign maps to M6: Storm Emeralda in `EN_TO_JP_NAMES` (13 shared names). phone-check 9.
Grid out of step with the printing chip (Derek, 2026-12-18, Vileplume δ Holon Phantoms: Holo chip on, the tiles showed Reverse Holo's $87.08 and its "NM listed $698"; the stored reads were right, desktop and the test flow did not reproduce it): `paintBar` compares the grid's TCGplayer link Printing with the chip's (`tcgPrint`), and on a mismatch clicks the chip to redraw (once a second, `GRID_FIX_AT`, logged) and shows no bids until they agree. phone-check 9.

- Printing on the tiles (Derek, 2027-01-01: "I need to see Holo type from this screen as well"): each picker tile and each row of the matches list names the printing its one price is for, under the price (`pricePrint` in bridge.js: the printing the card opens on, "Unl" kept when it has editions, the holo kind from the name, "+2" = other printings). phone-check section 1. Bridge 0.16.47.
- Which price a tile's % is of (Derek, 2027-01-01, Sylveon: "$24 but then 71% of $19, shouldn't it be the same number?"): when a condition is priced from recent sales or the crowd instead of TCG's market (`overSales` / `crowdCut` / rising), the grid's bid carries `data-by` and the phone tile reads "71% sold $19.80" ("listed" for the crowd), gold, where "of" was, so it grows no wider. Desktop: the price's tag says "sales" / "listed" (was the code word), the % under the net says "of sales". phone-check 22b. Bridge 0.16.48.

**2027-01-01, "wrong results" mark and scans that did nothing (bridge 0.16.49).** Derek: "I've had some scans not do anything, see
if we can fix that. Also I think we should have a subtle button for when the scan isn't showing correct results so that data can
be used. It likely certainly means it's not 1 of the first 3 cards but false negatives can happen on this button usage too".
- The mark: a small thumbs-down on the picture (left edge, inside the picture, so no height and no bid moves), or a "wrong" tile
  after "search" on the pick row. Only after his own scan, for 3 minutes. A tap sets `wrong: {at, shown, top: first 3 ids}` on that
  scan's phone-reads entry; a second tap takes it back. Once the entry is saved the mark goes to `phone-wrong/<same path>`
  (`{v, scan, read, at, shown, top}`), once, no take-back. It is not in the shrunk panel without a picture (s4 and smaller).
  QA (same day) on the first cut: the pick row tile was at the far end (676 px of scrolling away) and a tap repainted the row
  back to its start, so a second tap opened a card. Now the tile is first, pinned to the left, changed in place (no repaint) and
  kept for the life of that list (`WRONG.sig`). The mark also sat on the red Japanese band: with the band up it sits lower (`.lo`)
  and is hidden on the small picture.
  Treat it as a strong hint, not proof (his words). It never changes what is shown. `P.wrongTap`, `WRONG`; phone-check 3f.
- Scans that did nothing, from the journal (Dec 30 to Jan 1, 544 of his scans): no scan failed silently that the journal could
  see. 21 bare "none" entries were all scans his own next tap cut off about 1.5 s in (9 before the first answer, 12 during the
  second look). The second look fired on 121 scans (22%), which then take about 4 s; it ended sure 45 times, still shaky 54,
  empty 8. It earns its wait: of 33 second looks he then tapped, the card was the second's top 29 times, the first's 7.
  The blind spot: a tap that got no picture (capture not running, grab error) left no entry at all. Now `noPicture` journals
  `err: "no picture: <why>"`, and a cut-off scan says `err: "cut off by his next tap"`.
- Derek on the first pictures (same day): "The mobile thumbs-down button feels too intrusive. Takes up so much space." The
  picture mark is now 18 px (16 on the small picture), and the pick row has no tile: a 20 px glyph sits at the row's top right
  corner, over the row (`.pk` is the positioned box), so every candidate is where it was and three show again.
- Same message: "we need to add the ability to see search results after you're already on a specific card page on mobile. It
  forces me to expand my module at times to find that button again." The ≡ (likely cards) button was dropped at s2 with the
  other buttons. It now stays from s2 to s5 as a 24 x 15 px button on the name line (the line's own height: the card is
  121.9 px at s3 and 78.9 at s5, as before). Not at s6 (one line): QA found it under the NM tile at 205 px there, where a tap on it filled a bid. It is 3.5 px under
  the bid tiles at s2 to s5, so a thumb landing high fills a bid (a fill, never a placed bid). phone-check 3f.


2027-01-01, "copy screen": the notification's "Dump screen" runs while the shade still covers Whatnot, so Derek's dump held only
his notifications. The full view's last line (under "scan fast pick") now has "copy screen": `Android.dump()` from the panel, the
shade closed. Clipboard only, he pastes it into a thread; it also holds the status bar (clock, which apps have a notification).
Works on any Whatnot screen, no app update. Never put a pasted dump in this repo.

- ▸ next room (Derek, 2027-01-01, 11:25 PM: "a more curated list of streams"; "a way to make my way from one curated stream to
  another curated stream"; "with the ones that don't fit, I don't accidentally return to them"; "if I log in at bedtime for my
  phone, I want to be able to not waste time finding the right stream"). Works with the computer off. He scrolls Whatnot's
  Pokémon list once; `WhatnotReader.listShows` sends the tiles on screen (only what is on screen is in the tree, so nothing is
  known about rooms he did not scroll past), the page keeps them an hour (`nextAdd`, localStorage `cardcomp_next_rooms`) and ▸
  opens the best one left (`nextRooms`, same score as Live now; `P.next` in bridge.js; `Android.openShow`, id checked in the
  app). Read only: no scrolling, no tapping, nothing opens by itself.
  - Tile ids, from his screen copies of 2027-01-02: `show_item_<show id>`, `show_item_host_<seller>`, `show_item_thumbnail`
    (the viewers are the bare number in it, beside promos like "Reduced Shipping"), then title, category, "•", tags. A tile cut
    off at an edge lacks some of them: reads are merged by id, and a room with no title yet is not offered (it could be breaks).
  - `whatnot.com/live/<id>` opens the stream in the app; `whatnot.com/user/<name>` only the seller's page (Derek tried both).
  - Hidden for the night (12 h): a room he left without a bid, or that ▸ opened (an ended stream leaves no visit). Not 30
    min like the desktop list: on the log, returns to a quickly left room were nearly always another quick look.
  - How a not-yet-live tile looks in the app was never captured: a day or a clock time on the picture leaves it out.
  - ▸ shows up only from the list screen and then stays (a grey 0 when the list is over an hour old), so the bar does not change under
    his thumb. Under 240 dp wide ⠿ gives it its room; holding ▸ swaps the two layouts there.
  - Review (same day) found, all fixed with checks: a fast double tap answered its own "you have a bid here" question; a room he bid
    in was offered again and again; a show not live yet became "live" once its picture scrolled off.

2027-01-02, a Japanese card always says so (Derek, after bidding off a Japanese M Venusaur EX for an English card: "it wasn't
obvious it was a Japanese result"). Until now only an ENGLISH card under a Japanese read was loud (`jpMis`); a Japanese card
showed "· JP" in the grey line and the language button. Now, on the small card's picture, with no added height and no bid
moved: a steady purple "JAPANESE / JP prices" band on every Japanese Pokemon single (`jc` in `paintBar`), and a red pulsing
"JAPANESE? / check card" band with the red edge when the reading that offered it saw no number (`jq`, from `READ_LANG`). The
band is a label: a tap does nothing. With the picture dropped (s4) and in the list view the name starts with a "JP" / "JP?"
chip. Pick tiles of Japanese cards carry a purple "JP" corner tag on the picture (`.pkj`), so a mixed list (recognition.md,
same date) shows which is which. The "English?" line (`langLine`) stays. phone-check: the band at 360 / 250 / 205. Bridge 0.16.54.
2027-01-02, pre-bid on the phone (Derek, 2027-01-01: "I want to add prebids to mobile too"; his two "copy screen" captures of
2027-01-02). A bid tile tapped after the lot is over cannot go into Custom (the app answers "sold"), so the status line offers
"lot over · tap to pre-bid $N" for 12 s, once per bid tap. A tap calls `Android.prebid(title, seller, amount)`
(NATIVE_API 13, `WhatnotReader.prebid`). Never presses Submit; nothing in the file does. The rules, each from the skeptic
review of the first cut (a pre-bid cannot be lowered or cancelled, so every one is about the wrong listing or moment):
- It starts only from the live screen: the lot's own seller in the header, "Sold" or "Awaiting Next Item" showing, no
  "Bid $N" / "Max bid added". A Shop or a pre-bid box that is already open is refused (whose it is cannot be proven). The
  page refuses first when `SELLER` or the lot changed since the offer.
- Only on-screen nodes count (`isVisibleToUser`), and exactly one `#storeButton`.
- Every listing must be on screen: "Products (N)" must equal the "Qty …" rows drawn, else "the Shop has more listings than
  fit on screen: pre-bid from the computer". So a same-name listing cannot hide below the fold. This refuses big Shops on
  purpose; scrolling or "Search shop…" would be the next step, from a capture.
- The listing carries the lot's name without its "#119", exactly once, Qty 2+. Any text that is the name WITH a number
  means one listing per card: refused, that case stays on the computer (`pbNext` in extension/prebid.js).
- The box must name that listing; one editable between the heading and Submit; the amount is set and read back (hint text
  never counts; the box is found again when Whatnot re-makes it). A refusal after the box was touched says "CHECK THE BOX"
  unless the box reads back empty. A refusal after the Shop opened closes it with its own "Go Back".
- An amount still in the box after 90 s is taken out (`pbClear`, its own queue: a later bid tap does not cancel it).
Not known, so not covered: what the Shop row of a listing that already has a pre-bid looks like; whether an auction starting
closes the box (with the Shop or the box open the live texts are not in the tree, so a lot starting in those 1 to 3 seconds
is not seen: his own look before Submit is the guard, as the box's text says which listing). Not logged: the phone log has
no `prebid` field yet. The status line is hidden at the smallest sizes, so there is no offer there. The Kotlin has no test
here (no Android build in the checks beyond compiling); scripts/phone-check.js 25 covers the page side. First real try: $1.

2027-01-02, pre-bid on the phone, after the second skeptic and QA round:
- The 90 s clear-out is cancelled at the start of every `prebid()` and only ever empties the very box node it filled (`mine`),
  still showing this run's amount. A box he opened and typed in himself is never touched.
- `pbTouched`: an exception after the amount box was written to answers `left: true`, never "Nothing entered".
- The status line is one row and its end is cut on a narrow panel, so the result comes first: "$12 in the box · check, then
  Submit", "Nothing entered: <reason>", "CHECK THE BOX: $12 may be in it · <reason>", "lot over · tap to pre-bid $12".
  phone-check 25 measures these at 250 and 205 px. A tap on a finished pre-bid line does nothing (`act: "done"`).
- The lot keeps its seller from the moment it starts (`lot.seller`); the offer and the tap both need it to equal the seller on
  screen. The app checks the seller again in the top 15% of Whatnot's own screen (`r.top >= 0`).
- The listing is matched by its exact name, one listing only, Qty 2+, and the open box must name it. Whatnot shows nothing
  else to match on. Not tried on a real phone yet: first try on a cheap listing, with an amount that is not the start price.
- Third skeptic round (nothing that blocks; no path presses Submit or reaches another listing's or the Custom box): `left` and
  a box that opened for another listing (`open`) are the big red alert (`WARN.pb`, 20 s), which a later Custom answer does not
  clear; no offer when the lot ended over 90 s ago; a tap within 400 ms of the offer appearing is ignored; the "opening" line
  lasts 15 s; "Go Back" is tapped only on itself or its own parent; the success line ends with the listing's name.

2027-01-02, pre-bid buttons (Derek, 12:08 PM PT: "Right now it's just being an afterthought as some text at the bottom of the
screen. Feels like we're missing an opportunity to have some clever design"). The "lot over · tap to pre-bid" link is gone.
Between lots the bid buttons themselves are the pre-bid buttons: `preOK()` (app has `prebid`, the lot is over, it has a title,
`lot.seller` is the seller in front, 0.4 s to 90 s since `LOT_END_AT`) puts `pre` on #phonecard, and a `cardcomp-bid` in that
state goes to `prebidSend` instead of `A.bid`. One tap, as for a live bid; Submit is still his. The first 0.4 s stay a normal
bid tap, so a finger already on its way gets "sold", never a pre-bid.
- The ribbon is `em::after` painted OVER the condition label (`data-pb`), absolutely placed; the label's own text only turns
  transparent. No box inside or outside a button changes (phone-check 25 compares every box with the class on and off, at 360,
  250 and 205). Under `nw` the words are "NM PRE". The "+15%" tag and "lot" mark are covered while the ribbon shows.
- Result on the button itself: `FLASH` "…" while the box opens, green "in box ✓", red "not entered" / "check box!" (`.fl.bad`).
  The status line and the red alerts are as before.

2027-01-02, greyed-out list during the second look (Derek: "the first result is the correct one but it's still doing some
processing so it's grayed out and I can't tap into it"). A weak first read starts the automatic second look, which set the
state back to "read": dimmed, taps refused, although the first read's early name had already filled the list for this very
card. Now `READING.usable` (set in `retake` when the first read had a name and the list was filled since this scan began,
`FILL_AT >= p.at`) keeps it at "check": lit and tappable. A list that is still the last card's stays dimmed. A card he taps
is kept through the second look as before (`keepOn`).
