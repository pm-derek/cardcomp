# Pull sheet page

Read before touching: extension/ship/ (TCGplayer endpoints that mark orders shipped). Dated notes, moved word for word from CLAUDE.md on 2026-12-28; later entries win over
earlier ones. The rules that always apply are in CLAUDE.md. Add new notes here, not there.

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
- Number beside the name (Derek, 2027-01-01: "it's too much of a jump for my eye to go from the name column ... to get to the ID ...
  I can see it's Pikachu 3 or Charizard 5", then "we can move the ID number column altogether ... both the direct pull sheet and the
  regular pull sheet"): the card number prints bold right behind the name and the Number column is gone. The Pull Sheet now sends the
  name that way plus `nums` (the number behind each row's name); `plCols` trusts a number only when the name cell ends with it, and
  still folds in an older script's Number column. `plFit` measures the number bold, so the page count shown is what prints. Set still
  wraps on this page (nothing is cut on paper); in the Google Sheet every column wraps except Set. Extension 0.9.125.


### 2027-01-01: left edge and the Seq / Slip columns on paper (0.9.131)
Derek, printing on his laser mid ship day: "Margins on the print sheet are way too narrow. Some of the numbers in the batch column
are cut off. The sequence column is a little bit too wide, and so is the slip column ... Top margin, bottom margin, and right
margin are totally fine". The sheet now keeps .3in clear on the left inside the page (`#paper` padding in print), on top of the
.35in page margin, so it also clears the edge when Chrome's print dialog is set to "Margins: None". `PAPER.w` is 7.5in to match.
Seq is capped at .6in and Slip at .8in (`cap` in `plFit`): a long value wraps instead of widening the column. Not seen on his
printer: if Batch is still cut, ask for a photo of the page and the Margins setting in the print dialog.


## Direct sale prices (2027-01-01)

Derek, on the Direct RI sale prices being guessed from Near Mint: "cant we use the extension to grab all the prices". Checked
first: his sale e-mails give an order's total and its cards but no price per card, and the RI page lists cards with no orders
and no prices. TCGplayer's own order page does show each card's price (`GET orders/<number>`: `products[]` with `skuId`,
`quantity`, `unitPrice`, `extendedPrice`; seen in his recording of Jan 1).
- After every "Make my pull sheet" the page quietly reads the Direct orders of the last 14 days (`plReq("direct")`: the Orders
  page's All filter narrowed to Direct, last three months, newest first, paged by TCGplayer's own total) and opens each one not sent before
  (`plReq("order")`, 400 at most a run, 120 ms apart), in its own background Seller Portal tab (`directRead`, `DTAB`).
- Only order number, time, SKU, quantity, unit price and card name leave that tab: the buyer's name and address are dropped
  inside it. `plDirectRows` leaves an order out unless every card is readable and the cards add up to the order's own product
  amount. An order with a refund keeps its cards as kind "refunded"; one that can't be read is sent as "unreadable"
  (`plDirectBad`). Neither is skipped in silence: the sheet gives those cards (or that RI) no real price.
- A separate review (same day) showed why: one missing sale can make another sale look like the only answer. So every call
  also carries `read: { from, to, complete, list }`, the full list of Direct orders seen in the 14 days. The sheet counts a
  read only when the page opened them all and it holds every one, and answers `missing` (orders it lacks, say after the tab
  was cleared), which are taken off `plDirectSeen` and sent again.
- The rows go to the Pull Sheet (`op: "directsales"`), which keeps them in its hidden "Direct Sales" tab for Direct ③. Orders
  the sheet took are remembered in `plDirectSeen` (number and time only, 45 days) so they are not opened twice.
- One grey line at the foot of the page (`#dst`), below everything, so nothing above the buttons moves. A failed read says so
  there and changes nothing: Direct ③ estimates what is missing, as before.
- `portalTab` now also asks the tab's state once its listener is on (a page that loaded first never said "complete" again).
- NOT seen live yet: the list request without a status filter (his recording had Processing + Ready to Ship; the page's own
  "All" filter sends none). If TCGplayer refuses it the grey line says so.
