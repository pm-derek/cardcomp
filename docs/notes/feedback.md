# Feedback thank-yous, issue replies, customers, Orders page

Read before touching: extension/feedback/. Dated notes, moved word for word from CLAUDE.md on 2026-12-28; later entries win over
earlier ones. The rules that always apply are in CLAUDE.md. Add new notes here, not there.

## Feedback thank-yous (extension/feedback/)

Derek, 2026-11-06: "see all the feedback and generate a thank-you to send to each one; show what they said, a suggested
response, approve or disapprove". Kept in this repo and extension on purpose (same key, hosts, relay and Options page;
its own folder, hook lines in bg.js tagged `FEEDBACK`). Scope (Derek): only feedback with words and a buyer name, last
14 days (`FB_DAYS`). Replies to feedback are not public on TCGplayer; Derek messages the buyer directly. Derek: "I can't
unsend a message", so no batch send and the safeguards below; a wrong send is the one failure that matters here.
- `feedback.js` (content script, manifest match `store.tcgplayer.com/admin/*`, own case-insensitive path check: the nav
  link is `/admin/seller/feedback`, the page also answers at `/admin/Seller/Feedback`, and match patterns are
  case-sensitive; 2026-11-06 it never attached from the link): the old server-rendered admin page, a
  plain `table.dTable` (seller, order link, order date, rating, comment or `<i>No Comment Left</i>`, user), 25 rows a
  page, `?page=N`; pages 2.. are fetched with the same login until a page is all older than the window (max 6); a reply
  with no feedback table means signed out (shown, nothing offered). Inbox above the list, portal look (white, blue):
  per row thumbnail (`tcgplayer-cdn .../product/<pid>_200w.jpg`, pid from the order's product link), buyer, stars,
  cards, "N orders in 14 days" (unique orders per user in the window, worded or not), what they said, the draft in a
  textarea, Send / Skip / redo / shorter. 1-3 stars first, red bar, "reply within 48h: Nh left" from the order page's
  feedback date. Amber "check" line (`flagsOf`): refund / discount / $ / link / credit the feedback never mentioned, an
  apology on a 4-5 star, over 420 chars, mentions automation; never blocking. Send: 3 s countdown, tap again cancels
  (`window.__ccfbCountdown` for tests); then storage is re-read (another tab may have sent it), the day cap
  (`FB_DAY_CAP` 10, sends + unsure since local midnight) checked, the order locked as `sending` in
  `chrome.storage.local.fbDone` BEFORE the extension is asked, and the row's comment + user go along as `expect`.
  Outcomes: `sent`; `clicked:true` without confirmation -> `unsure` (row links to the order, never offered again); a
  refusal before the click unlocks and can be retried. Done list keeps `{at, how, user, text}` 90 days; the footer's
  "replied from here" expands to the last 15. All caught up collapses to one line. Posts `cardcomp-fb-pending {n}`
  for the icon badge.
- `feedback-bg.js` (imported by bg.js, `fbHandle` for `cardcomp-fb-*`): `fbDraft(row, style)` calls api.anthropic.com
  with the Options page key (storage name kept from the experiment that first added it), `claude-opus-5-5`, effort
  low, `fallbacks:"default"` (beta `server-side-fallback-2026-07-01`); system prompt with two of Derek's real replies
  for the voice, plus `FB_NEG` on 1-3 stars (acknowledge, make it right, ask what would fix it, never a rating ask),
  "one short sentence" for `shorter`, a repeat-buyer line; user turn = buyer, rating, dates, feedback, the order's
  cards; a `refusal` stop says "write it by hand". One background tab for order pages (`fbTab`, id in
  `chrome.storage.session`), reused for reading and sending. Badge: `fbBadge(n)` from the panel, and `fbCheck` on an
  hourly alarm (`alarms` permission) fetches page 1 with the login cookie and parses it with a regex
  (`fbParseHTML`, no DOMParser in a worker); no table = signed out = badge cleared.
- `order.js` (content script, `sellerportal.tcgplayer.com/orders/*`, a Vue app): on load posts `cardcomp-fb-order-info`
  (cards + product ids from `OrderDetails_ProductList_ProductLink`, feedback text + date, buyer) once the product list
  rendered; on `cardcomp-fb-fill` first `matches(info, expect)`: the page's feedback text must equal the row's
  (case / punctuation ignored) and, for two-word usernames ("robert s78A1F72"), the buyer's first name must fit (a
  one-word handle like xMissAlyssax says nothing); any mismatch refuses before the drawer opens. Then clicks
  `OrderDetails_CustomerDetails_btnContactBuyer`, picks General Inquiry (`li[role=option][aria-label]`), sets the
  textarea through the native setter + `input` event (v-model), clicks `OrderDetails_ContactBuyer_ButtonSendMessage`,
  and replies `{ok, clicked:true}`: ok only when the drawer closed or the box emptied within 10 s; otherwise the
  failure is named, bg.js brings the tab forward with the text still in the box. Uses the page's `data-testid` labels,
  never text heuristics. The Messages tab's thread drawer is not used (renders on demand; the order page has everything).
- Issue replies (Derek, 2026-11-06: "structure responses to issues from buyers: condition issues first, lost orders,
  wrong item; input the card, the condition and what I sold it for, pull the lower-condition price"): `thread.js`
  (content script on `/messages*` with messages.js; mounts when the address carries a thread id, also on in-app
  navigation (600 ms poll + popstate; the Messages area is one app), and drops the panel when the id goes). Reads the
  thread (order link `linkMessages_Home_OrderDetailsSellerOrder`, subject `h3.typography-heading-lg`,
  `li.sp-messages-thread-message` header "Message From <X>" + `.typography-detail` date + `__body`, newest first on
  the page, reversed), the order through `cardcomp-fb-order` (order.js also returns `items` {name, pid, price = TCG
  MP Price column, qty, ext}, `edd`, `shippedAt`, `tracking` ("" = No Tracking Number), `orderDate`, `status`,
  `method`; `items` folded by product id, since the product table is on the page twice and every card showed twice
  live 2026-11-06). Types: condition / missing package / wrong card / missing card (a card left out) / other, guessed from
  subject + buyer words (`typeOf`), changeable. Condition: per card tick, arrived condition (DMG default), "one grade
  lower" ticked under `SMALL` $20 charged (Derek: a cheap card graded lower is paying $1-2 for a better review; a
  high-value card is priced as described), value = `cardcomp-fb-price` (bg -> `tcgFast`, every condition of the
  printing parsed from the line's last segment) market, else the cheapest listing of that condition, else NM x
  mid-era tier (`TIER`), refund = ceil(charged - value) per copy (qty shown), extra typed by Derek (no default),
  total. Missing package (`missingFacts`, current policy from the Refund and Return Policy Derek pasted): wait-until
  = estimated delivery + 2 business days; reported within that window Derek may ask them to wait, past it or
  reported later = refund now; tracked-delivered = TCGplayer. (The 2020 article's 8 business days is superseded.)
  Draft: `cardcomp-fb-issue` -> `fbIssueDraft` (opus 5.5, effort medium): `FB_ISSUE_SYSTEM` = Derek's voice from
  two real threads + the rules (photos may be asked for, never required; return shipping always on Derek; returns
  agreed in the thread first; 30-day window; the playbook by type and stage) + "other" cases (cancel after shipping
  = refuse the package, damaged in transit, counterfeit = TCGplayer, remorse / price moves / wrong address = no
  refund). The user turn carries the numbers verbatim, the wait-until facts, the address or "not on file, do not
  invent one", the last 12 messages. Safeguards (Derek: "same scrutiny; I can't unsend"): `issueFlags` amber line
  (an amount not among the panel's numbers, a ticked card the draft never names (live 2026-11-06: Slowking ticked, the
  draft apologised for a Ponyta from the thread), a photo made a condition, ratings talk, return-to-sender wording, long),
  live as he edits; `S.draftFor` {tid, order, n} at draft and at send the address, the order on the page and the
  message count are checked again (another thread, or the buyer wrote since = refused); lock in
  `chrome.storage.local.fbThreadSent[tid:nMsgs]` (a second send at the same point is refused; 60 days; `DAY_CAP`
  10); countdown; `fillAndSend`: press the top `btnMessages_ThreadMessage_Reply`, the box appears above the list
  (`[class*="thread-reply"] textarea`, no test id on the live page: seen only in Derek's screenshot, the save had it
  closed), native setter + input, the button whose text is "Send" inside it; sent when the message count grows, the
  box goes or empties within 10 s, else "unsure" with the text left in the box. After a send `nextStep` says what
  the message did not do: the refund on the order page (Partial Refund, reason Product - Condition Issue / Full
  Refund / ship or refund the missing card). Return address: Options page `fbAddress` (never in the repo). Checks:
  section 5 on `scripts/feedback-mock-thread.html`. Rendered at 1280 (scratch). Not yet verified live: the reply
  box's markup.
  Wrong order on a thread switch (Derek, 2026-12-09: clicking from Ernest Esplana's thread to John Williams's, the panel
  listed Ernest's 5-card order under John's one-card condition issue): the page draws the new thread's subject and
  messages before its order link, and the panel read the first order link in the document. Now `readThread` reads only
  what is on screen around the one order link showing (two links showing = mid-swap, no read), `readSettled` waits for
  the same read twice 0.7 s apart, the page is read again after the order page loads (another order showing = start
  over once), the order page's buyer must share a name word with the thread's sender (`sameBuyer`; else a red note, no
  cards, "use this order anyway"), and Draft refuses when the page shows another order. feedback-check section 5
  (148 checks; the first new test fails on the old code). Extension 0.9.27.
  The real cause (same day, after 0.9.27 showed no panel at all): the Messages list stays on screen behind an open
  thread in TCGplayer's new layout, and every list row carries an order link with the thread's test id
  (`linkMessages_Home_OrderDetailsSellerOrder`). Before 0.9.27 the first one in the document, the list's top row
  (Ernest), was read as the thread's order; 0.9.27 saw several order links showing, took it as mid-swap and never
  mounted. `inListRow` now skips a link whose row also holds a `linkMessages_Home_Thread` link. The mock thread page has
  the list in front of the thread; feedback-check 149 checks (fails on both older versions). Extension 0.9.28.
  Late order link (CI, 2026-12-18): when the order page answered fast, the buyer check's second read settled before the new
  thread's order link was drawn and the panel stuck on the old order's "is X's" note. It now watches the page up to 5 s for
  the link to change before showing that note. feedback-check draws the link 2.6 s late (fails on the old code). Extension 0.9.48.
- Repeat buyers (Derek, 2026-11-09: "keep track of repeat customers, how often they've purchased; just a count, most
  buyers are new"): `fbBuyers` in chrome.storage.local (key = name lowercased, spaces collapsed -> {name, orders:
  {orderId: {at, total}}}), fed by the Options page CSV import (TCGplayer's Order List export: Order #, Buyer Name,
  Order Date "Monday, 09 November 2026", Total Amt; `fbParseCSV` handles quoted commas; Derek's 2026-11-09 export:
  2,932 orders, 2,644 buyers, 121 repeat, back to 2025-10-30) and by every Orders list row (`orders.js`, the
  `OrderIndex_Table` rows: order link, buyer, date, total; MutationObserver re-badges on re-render) and order page
  (order.js, buyer + Order Amount) seen; idempotent on order id (`fbBuyersMerge`). `badge.js` (listed before each
  portal script) draws one chip for repeat buyers only: "3 orders · $37.29" (count and lifetime spend; Derek, 2026-11-10:
  "total $ spent, like LTV; last order date and $; 1st order date and $") blue, gold from 5, nothing on a first order; on a
  list row the count and spend are as of that order (`before` / `spentBefore`: exact Orders-list times order strictly, so two orders on one day read 2 and 3; a date-only import time on the same day counts; a list row's exact time replaces the import's midnight). Hover / focus / tap opens one shared card (`#ccbuypop`, fixed, flips above near the bottom): name, lifetime $, orders, avg, First / Last rows with date and amount (`firstTotal` / `lastTotal`), "this order was their 2nd · $27.29 by then" on list rows. `detail(stats)` is the same as a plain line ("first ... · last ... · avg ..."), under the name on the order page and the thread panel header. Shown on the
  Orders list, the order page's Buyer block, the thread panel header (with the buyer's name) and the thank-you inbox
  (replaces the 14-day "N orders" tag when the history knows the buyer). Both drafts get `history` ("3 orders since
  Oct 2026, $37.29 total, last Nov 9, 2026": warmth, no discounts). Messages: `cardcomp-fb-buyers-merge`,
  `-import` (CSV text), `-buyer` {name, at} -> stats, `-summary` (Options page line). Checks: section 1 (parser,
  merge, ordinal, LTV) and section 6 (mock Orders list, re-render, hover card). Extension 0.9.13; 0.9.14 adds the feedback history and Customers page below.
- Orders list is a grid now (TCGplayer, 2026-11-10; Derek: "looks like an update to the orders page"): the table labels
  are gone (`OrderIndex_Table` / `OrderIndex_Table_OrderLink`), the grid uses `OrderIndex_Grid` /
  `OrderIndex_Grid_OrderLink`, `tr.tcg-grid-row`, and every `td` carries `data-grid-header-value` (orderNumber, buyerName,
  orderDate, orderStatus, shippingType, productAmount, shippingAmount, totalAmount, rowActions). Dates read "Nov-09-2026",
  no time (parsed as local midnight, so the list no longer gives exact times: same-day orders of one buyer both count,
  like a CSV import; the order page still gives the time). `.tcg-grid-row-cell-content` is nowrap + overflow hidden at
  a fixed column width, so orders.js appends the chip inside it and sets that one cell to wrap. orders.js reads both
  layouts (labeled cells first, positions as the fallback). Extension 0.9.15; feedback-check section 6 has a grid mock.
  The address now carries the query (`?searchRange=LastThreeMonths&page=1&size=25&sortBy=...&qfid=All`). Only the list
  was re-saved: the order page, Messages and thread pages were not checked for the same change.
- A row counts itself (Derek, 2026-11-10, danny lu's two Ready to Ship rows read "5 orders" and "7 orders": "where does
  6 go?"): the grid row asks with a date-only time (Nov 9, midnight) while the history held that same order at 7:39 PM
  from the old table, so `o.at <= at` left the row's own order out. `fbBuyerStats(m, name, at, order)`: the order asked
  about always counts; when the history has its exact time (`fbExact`) that time replaces the row's date; a date-only
  question counts every order of that day (by `dayStart`), an exact one counts earlier times plus that day's date-only
  orders. orders.js passes the row's order id (`ccBuyer.stats(name, at, order)`, the same field the feedback join
  uses). Extension 0.9.17; checks in feedback-check section 1.
- Background tab hijack (Derek, 2026-11-12: "the feedback page is redirecting me to an order automatically"): `fbTab` reused
  the tab id saved in session storage whatever had happened to it. That tab is brought forward after a send that needs a
  look; Derek kept using it, opened Feedback in it, and the inbox's order reads navigated it to an order page under him.
  `fbWorkTab(url, win, avoid)` now reuses the saved tab only when it still shows the address the extension last put
  there (`fbTabUrl`, compared without query / hash), is not the active tab and is not the tab that asked (`sender.tab.id`,
  passed as `avoid` by the order read, the send and the thread lookup); otherwise it opens a new background tab and saves
  that one. The Messages-list lookup (`fbThread`) goes through the same helper. Extension 0.9.19; feedback-check section 1.
- Failed sends stay in the background unless there is something to see (Derek, 2026-11-13: the "redirect" was a failed
  thank-you send bringing its order tab forward). bg.js now brings the order tab forward only when order.js reports
  `typed:true` (the message is in the box: no Send button / Send disabled) or `clicked:true` (pressed, unconfirmed). A
  refusal before typing (match check, Contact Buyer button, drawer, subject, message box) stays in the background and
  the reason shows beside Send ("not sent: ..."). Extension 0.9.20.
- Order page moved things (TCGplayer, found 2026-11-13 from Derek's save after a hand send, order 13C4A8): every
  thank-you send since Nov 6 had failed at "no Contact Buyer button". Contact Buyer moved into the page header
  (`OrderDetails_Header_btnContactBuyer`; was `OrderDetails_CustomerDetails_btnContactBuyer`), the buyer into General Info
  (`OrderDetails_GeneralInfo_Buyer`: "Buyer Info" + `<p>name</p>`; was `OrderDetails_CustomerDetails_BuyerDetails`), the
  feedback block too (`OrderDetails_GeneralInfo_Feedback`; Text / Date / Rating / FullHeart labels unchanged), and Order
  Date reads "Oct-31-2026" with no time (kept as "10/31/2026"). The drawer, subject list, textarea and Send are
  unchanged; after Send the button spins, the drawer closes and a "Message sent" toast shows, which the existing
  "drawer closed" check sees. order.js reads both layouts (new label first; `buyerName()`); the chip host follows the
  buyer. Checked on the real save (buyer Patrick Eubanks, feedback, rating, date, Contact Buyer found) and on the mock
  with `window.__mockLayout = "header"` (feedback-check section 3: read, chip, a full send, the name check). The live
  send itself is still to be confirmed by Derek. Extension 0.9.21.
- Open-order totals (Derek, 2026-11-10: "a sum of the orders whose status is Ready to Ship: product, shipping, total; as
  I generate a new pull sheet this is the sales I've made"): orders.js `openBar(rows)` draws `#ccopen` after
  `OrderIndex_QuickFilters_Container` (else before the grid / table): count, product, shipping and total of the rows on
  the page with status Ready to Ship (cells orderStatus / productAmount / shippingAmount / totalAmount; table fallback
  positions +3 / +5 / +6 / +7 from the order link). The Orders menu badge (`[data-testid=linkOrders] .tcg-badge`) is
  the open-order count: larger than the rows summed -> amber "N of your M open orders are on this page" (25 rows a
  page), none on the page -> says so, no badge and no rows -> no line. Repainted only when its HTML changes (the body
  observer would loop). Saved page 2026-11-10: 14 orders, $413.29 / $4.47 / $417.76, matched by hand. Extension 0.9.16.
  TCGplayer Direct (Derek, 2026-11-17: "I just got into the direct program; break down normal versus direct"): a Direct
  order carries the lightning icon beside the order number (`[class*="direct-order-icon"]`, tooltip "Direct Order") and
  the status "TCGDirect - Processing" while open. The bar has one line per kind: Ready to Ship (not Direct), Direct (icon
  or TCGDirect status, not shipped / delivered / cancelled / refunded), and Both. The Orders badge counts only the normal
  Ready to Ship orders (saved page: badge 6 = the 6 Ready to Ship; 14 Direct beside them), so the "N of your M" note
  compares Ready to Ship only; Direct has no count to compare with, so when the page's last row is an open Direct order
  the bar says more may be on the next page. Grid layout (5 aligned columns); its style has an id and wins over an older
  copy of the bar's style. Saved page: Ready to Ship 6 / $62.13 / $4.47 / $66.60, Direct 14 / $157.15 / $0 / $157.15,
  both $223.75, matched by hand. Extension 0.9.22; feedback-check section 6.
- Feedback history + Customers page (Derek, 2026-11-10: "a dashboard with a leaderboard of my top customers and relevant
  stats; on the order sheet what the customer has said about me"): `fbFeedback` in chrome.storage.local (order -> {u, r,
  c, at}), fed by every row the inbox reads (`cardcomp-fb-feedback-merge`), the hourly badge check (page 1) and
  `fbFeedbackLoad(full)` (`cardcomp-fb-feedback-load`: Feedback tab pages with Derek's login, full = every page until an
  empty one, cap 400; else stop at the first page with nothing new; no table = signed out). `cardcomp-fb-buyer {name, at, order}` replies
  carry `fb` (that buyer's feedback, newest first) even for buyers with no order history. Join by ORDER ID first (the
  buyer's orders in fbBuyers plus the order on the page), username second: feedback rows carry the TCGplayer username
  ("robert s78A1F72"), orders the buyer's name, so a username match alone found almost nothing (Derek, 2026-11-10:
  "single-time customers leave a review off one purchase, we've been missing them"). order.js also merges the page's
  own feedback (rating = count of `OrderDetails_Feedback_FullHeart`, text, date "11/5/2026, 4:17:12 PM (PST)", `fbDateMs`
  takes the leading date) into the history, so the panel shows on the first visit. The hover card lists "Feedback for
  you: N ratings · avg X★" plus up to 2 worded ones; `ccBuyer.said(stats, order)` is a VISIBLE panel (blue edge, red
  when a rating is 3 or under, "· this order" on the page's own, up to 3 worded) under the name on the order page and
  thread panel, shown for any buyer with feedback, one order or many, the inbox row shows "earlier: 5★ “...” (date)" for
  feedback before the current one, and `line(stats, skipOrder)` gives the drafts the earlier ratings and newest words.
  `feedback/customers.html` + `customers.js` (extension page; Options page link, inbox footer "customers ↗";
  `cardcomp-fb-customers` returns both stores): tiles (repeat buyers, revenue from 2nd+ orders, avg order, median gap,
  came back within 90 days of a first order 90+ days old, feedback avg / worded %, revenue share of the top 10% of
  buyers (needs 10+), % of orders with feedback + median days order -> feedback), monthly columns new vs returning
  buyers (empty months kept; hover tooltip; table view), cohorts "Do first-time buyers come back?" (first-order month x
  2nd order within 30 / 60 / 90 / 180 d, sequential shade --heat0 -> --heat1, blank until the month is that old),
  regulars gone quiet (3+ orders, silent 2x their median gap and 60+ days), ratings bars + latest 1-3★ with words,
  sortable leaderboard (lifetime with an inline bar scaled to the top buyer, orders, avg, first, last, since (amber
  "quiet" tint + ⚠ for an overdue regular), feedback (red at <= 3★); top 50, search, row opens the orders with their
  feedback). Dark mode (Derek, 2026-11-10): CSS tokens on :root, `[data-theme=dark]` and prefers-color-scheme; ☾ / ☀
  button, choice in localStorage `ccCustomersTheme`; the chart reads `--c-ret` / `--c-new` so each mode uses a
  validated pair (light #1849a9 / #d97706, dark #3987e5 / #bf8418 on #14181d, dataviz validator all pass).
  Checks: feedback-check section 1 (store, loader with mocked fetch) and 7 (page on mock data, theme toggle).
- Scan & Identify check: removed 2026-11-11 (Derek: "clicking review does nothing, did not detect obvious issues, this ui
  also blocks buttons on that left drawer. fix or remove"). Shipped in 0.9.14 as a likeness score per identified scan
  (scan photo vs catalog photo through the picture matcher, imgmatch.js), a fixed bar bottom-left and a "fix the next copy" helper.
  Live it never scored a row (40 scans: 0 scored, 8 "no score", the rest stuck "scoring..."), so "review" stayed
  disabled, and the bar sat over the page's Filters drawer. Never confirmed why the scores failed (the S3 scan photos or
  the matcher in the service worker; the cloud sandbox cannot load them). Removed in 0.9.18: extension/scan/, its
  manifest entry and the two S3 host permissions, the bg.js lines, feedback-check section 8; the strip script again removes
  imgmatch.js and the tcgplayer-cdn host with the rest of the experiment. If it comes back: start from a few real scan +
  catalog photo pairs (right and wrong matches) to prove the scores separate, and keep any UI out of the bottom-left
  corner and off the drawers.
- Options page: the Anthropic key field is wired in options.js (test via `cardcomp-fb-key-test`); return address `fbAddress`.
  RECOG: the field was moved out of the experiment's block on 2026-11-06, since the feedback replies use it too; strip-recog keeps it and the api.anthropic.com host.
- `node scripts/feedback-check.js`: fbDraft against a mocked API (prompt branches, parser, badge count), feedback.js on
  a mock Feedback tab (ordering, tags, flags, lock / unsure / refused paths, countdown + cancel, day cap, signed out,
  caught up, no key) and order.js on `scripts/feedback-mock-order.html` (match refusals, fill, unknown outcome) in
  headless Chromium plus messages.js on a mock Messages list and thread.js on a mock thread, orders.js on a mock Orders list and customers.html on mock data (142 checks). Rendered at 1280 (scratch). Live 2026-11-06: the first real Send went through
  ("✓ sent", Machamp VMAX), so the Vue drawer takes the programmatic subject pick and textarea input. Order ids link
  to the order page; "view message" links to the thread itself (`sellerportal .../messages/<id>`; Derek: the order
  page was the wrong place): `messages.js` (content script on the Messages list only, `/messages`) reads each row's
  `linkMessages_Home_Thread` + order link and posts `cardcomp-fb-threads`; bg keeps `fbThreads` (order -> rows, 300
  orders) and answers `cardcomp-fb-thread {order, since}` from it, else opens the list in the background tab and waits
  for the read; `fbPickThread` = newest General Inquiry seen since the send (an order can also carry the buyer's own
  thread), else the newest General Inquiry, else the newest row. The panel stores it on `fbDone[order].thread`, looks
  up recent sends that lack one on load, and falls back to the Messages list. The inbox is a work queue, not an archive (Derek asked): only pending rows render, the footer's "replied
  from here" lists the last 15 with links, TCGplayer's Messages tab is the record.
