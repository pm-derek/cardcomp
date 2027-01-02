# Desktop layout and small UI notes

Read before touching: the desktop page or side panel layout. Dated notes, moved word for word from CLAUDE.md on 2026-12-28; later entries win over
earlier ones. The rules that always apply are in CLAUDE.md. Add new notes here, not there.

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
  nothing in `HOV_LEVELS`; no clearly larger spot = no picture. A new priced button goes in `HOV_KEEP`. Shown only on a real mouse move (130 ms rest), so results landing under a
  resting mouse show nothing; hidden on a key, scroll, click or redraw; takes no clicks; never in the phone app. `bigImg`
  = the large copy (pokemontcg.io `_hires`, TCGplayer `_in_1000x1000`), also used by the click-to-zoom.
- 2027-01-02, Derek: "sometimes this hover > zoom is way too small" (a card open in a narrow window: 284 px high, squeezed between
  the card reader's line and the bids). `HOV_LEVELS`: first try clear of everything in `HOV_KEEP` and the printing chips; if that is
  under 480 px, try over the chips, then over the card reader's line and the lot strip's small print, each only when it makes the
  picture 15%+ taller. Every price button, the price on stream with its clock, the status beside it and any warning (weak
  room, "Claude reads X") are never covered; the red "JAPANESE CARD" tag only when there is no other spot.
- List pictures, 2027-01-02, Derek: "these preview images are way too small now" (he compares the art with the card on stream when a
  scan is unsure). The Dec 22 redesign had cut them from 60x84 to 48x67 and the pre-bid label then covered the bottom. Now the top
  of the card at 116x104, cropped as in Tiles: about 5 results in a 900 px window instead of 7. Do not shrink them to fit more rows.
Display only, no bid changed; the phone looks as before. `node scripts/desk-check.js` (660 and 1280).

Phone pass (same request, 2026-12-22, bridge 0.16.35, no APK): with the panel dragged shorter than the card, a last-sold line or an
alert that landed late raised the shrink level and moved or shrank the bids (measured: 26 of 104 cases). `fitLevel` now picks the
level from the card alone (`.core` hides the late lines), then `.x1`..`.x7` fit those lines into the room left, never touching the
bids; a hidden "market over its sales" leaves a ⚠ before the name, and
an alert becomes one line beside the name (its button first and whole; red warnings too, so they do not move the bids either).
`fitBids` also fits the market line, chips and badges (nothing ends in "…"); b/e from $100 is whole dollars rounded down. The 48 px
panel shows whole printing chips (`KNOWN_CHIP_GAPS` is false). Full view: bids first, the small card's copy hidden. phone-check 20a.

## Other UI notes

- **Stale-price banner**: if `data.json`'s `updated` is > 2 days old, a warning shows (the daily ingest may have stalled).
- **Cart**: tap-to-add per condition; tapping a cart row reopens that card expanded. Uses margin-driven bids.
- The app uses `localStorage` for game, settings, and cart — that's fine on GitHub Pages (it is only forbidden inside claude.ai artifact sandboxes).

- Lot strip and card reader line, 2027-01-01 (Derek, with two screenshots: "this information up here feels dense, i rarely read
  it. improve readability and remove things that dont matter to me"). `paintLot` now has `deskHTML` (body.desk, not the phone)
  and `phoneHTML` (the old line, which the overlay reads by pattern: do not change it from here). Desktop shows the price now,
  the clock and one status against his max; a tagged buyer leading, a waiting pre-bid and the weak room warning only when they
  apply; the haul as "won N · $spent · $/hr". Moved to the hover text of the line (`.lsA` title): next bid, bid count, shipping,
  leader / buyer, "% mkt · net" at his max and at the next bid, buyers in the room, lots seen, the lot's title. The scout's
  "few $25+ cards" tag is not shown on the desktop strip (the coordinator's list to Derek; stream-scout notes say the log does
  not back it). Nothing is logged differently. Same box and height (2 lines + 1 row). Card reader line: "card reader is off"
  (the how-to on hover), and the model and seconds of a read moved into the read's hover text. desk-check has the states.
- 2027-01-01, same pull request: a quiet "⋯" at the end of the strip's second line (desktop) runs the "copy debug" that used
  to show only when the lot title was not read. The copy now also holds any coupon text on the page ("% off next purchase",
  "N Available", Redeem / Remove) with 3 levels of its surroundings and where it sits (`coupons` in the snapshot,
  extension/whatnot.js), because Whatnot's coupon tag and rewards list are known from a screenshot only and the coupon reader
  (built, not shipped) must be anchored to the real page. Extension 0.9.130. The paste can hold other people's usernames:
  it goes to Claude in the private thread, never into this repo or project files.
- Look pass on the whole desktop page, 2027-01-01 (Derek: "The strip feels like it needs a UI and UIX polish ... so does the
  whole page ... a lot more readable and practical. Strong aesthetic and beauty"). Display only, desktop only; the phone is
  untouched and no bid, price or log changed. What holds from now on:
  - **One rule for color**: gold = a max bid (and the one thing that is on), blue = break-even, green / red = good / bad.
    Everything else is grey with no outline. A new button is grey unless a tap on it bids.
  - **Strip** (`deskHTML`, still 72 px in every state): `.lsP` is the price (`.lsN`) over the clock (`.lsC`, red in the last 5
    seconds, or "sold" / "you won"); `.lsA` the one status; `.lsW` warnings when they apply (weak room, tagged buyer, waiting
    pre-bid, late tap, "won $X"), else the bar of his max used up (`.lsbar`; weak room sits beside it); `.lsR` holds two `.lsL`:
    the haul (and shipping before the first win) left, the card it logs, clear and "⋯" right. `data-st` (live / over / lead /
    won / sold) sets the tint and edge. The haul
    gives way first; the status, the one-tap bid and warnings never do (desk-check tries the longest states at 600 and 1,120 px).
  - Tiles: picture to the edge, the bids of a row on one line. Header buttons use drawn icons (`.ic`, CSS masks); the phone keeps
    the characters (`.gy`). Dashboard, Live now and the cart use the page's type instead of the code font.
  - Fixed on the way: the "Tap a card" box lay over the open settings; the stats panel's ✕ wrapped to its own line.
