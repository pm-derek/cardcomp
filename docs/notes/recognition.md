# Card reader (scan), picture match, fingerprints

Read before touching: recog/, extension/recog/, a scan that read or picked wrong. Dated notes, moved word for word from CLAUDE.md on 2026-12-28; later entries win over
earlier ones. The rules that always apply are in CLAUDE.md. Add new notes here, not there.

## Auto-recognition (experiment, removable)

Plan, results, decisions: docs/auto-recognition-handoff.md. App side: `recog/automatch.js` (`autoMatch(read)`, never
called by manual search) and `recog/auto-ui.js` (the "auto on/off" line under the lot strip, model picker, fills the
search with candidates and marks the best guess, leaves the search alone if Derek typed or tapped a result since the
lot started, reports the tapped/opened card at lot end via `recogLotDone`). Extension side: `extension/recog/`
(`recog-whatnot.js` copies the `<video>` frame; between lots a 32x40 thumbnail of the middle of the frame every 0.7 s
spots a new card held still (judged on the 15% most-changed pixels, so a small card swap counts; a card in a moving
hand is read after 3.5 s if roughly steady) and reads it before the timer ("live" = the timer is counting; a timer
shown before the auction starts does not pause the watcher) (max 4 per gap, never the sold card still held); at timer start that reading is reused only if under 10 s old
and the picture is unchanged (`recog-adopt`), else a frame ~1 s after the timer starts. Thinking off (Haiku disabled,
Sonnet between_tools). Read now (Derek presses it every lot, faster than the trigger): a 66x52 "read" button left of the search box,
right-click anywhere in CardComp (not in a text field; Shift+right-click keeps the browser menu), the mouse thumb
back button, the ` key (even while typing), or Ctrl+Shift+Y; a ring under the pointer confirms. It reads
immediately and fills even over typing, counts as that lot's reading (no automatic read after it, reused at the
timer start within 60 s unless the card changed). Once Derek engages with a lot (read now, typing, tapping or opening
a result) automatic readings never replace the results until the lot ends; they offer "show". Results page: lots
to review first, lots with a tapped / opened card scored from it, printing recorded; the line shows what the watcher is doing (`cardcomp-auto-watch`). Chinese / Korean readings never match as the English card (kind `foreign`, red note); `recog-bg.js` calls the API with the
key from Options, Haiku / Sonnet / Opus, 240 reads an hour cap, records every lot in IndexedDB; `debug.html` results
page). Hooks in existing files are lines tagged `RECOG` or blocks between RECOG-BEGIN / RECOG-END.
Modes (Derek, 2026-10-20: auto hit the 240/hour cap and blocked his read-nows): off / manual (read now only) / auto
(`recogMode`; older installs map `recogOn`). Automatic reads and read-nows have separate 240/hour allowances; when auto
runs out it pauses on the watcher line, no error over the results. Two pre-start reads per gap (was 4).
Zoom: the reply carries the card `box` (thousandths of the frame); with no number or confidence under 0.7 the box plus a
12% margin is cropped from the same frame, enlarged to ~1400 px (max 3x) and read again; CardComp uses it only if it
ranks higher or picks where the first could not (`recogBetter`, `zoomWorse`). Recorded as frame trigger "zoom".
Streaming (2026-10-20): the API call streams with short JSON keys in answer order (visible, name, lang, num, total,
rarity, stamp, finish, set, conf; `recogLong` maps them back); once name / lang / num / total are written, `recogPartial`
sends a `partial` reading and CardComp fills the search at once ("reading X, rest coming"), then the full reply marks
the best guess. Partials never log a match and never fill over a lot Derek is working. `rarityOK` needs the exact
rarity or a longer same-tier name inside the read: "illustration rare" contains "rare", which picked plain Rares over
Art Rares (Ninjask, Sunflora, pullsafaritcg 2026-10-20).
Scoring without exports (Derek, 2026-10: the export reached 109 MB and hand review got tiring): `recogLotDone` puts the
lot's reading on the auction log row (`rec.recog`: model, read, kind, strength, printing, suggested card with rarity,
listed ids), `store.js` keeps it whichever CardComp copy logged it, and `node scripts/recog-score-log.js <cardcomp-data>`
scores it against the tapped / opened card. The results page shows rarity on the suggestion, listed cards and your card;
lots with no card picked are optional and listed last; "Export (small)" drops full frames (one 320 px picture per lot).
`node scripts/strip-recog.js` removes all of it. `node scripts/recog-check.js` runs fixtures (20 confirmed frames), a
258-search regression, the strip test, capture tests and the auto flow on a mock Whatnot page with a mocked API.
Picture match (Derek, 2026-10-20: too many results to scan by eye; text pick right on 10 of 31 logged lots, another 10
had the card listed but not picked): after each full reading that is not an exact strong number match, `auto-ui.js`
`askPic` sends every printing of the name read (`m.pool`, up to 80) as `cardcomp-auto-img` (ack relay in panel.js /
cardcomp.js); `recog-bg.js` `picRank` ranks the frame that was read (`PIC_FRAMES`, kept 5 min) against each one's
TCGplayer photo (`product/<pid>_200w.jpg`, templates cached in IndexedDB `cardcomp-pics`) with `extension/recog/imgmatch.js`:
24 x 33 opponent-color cells, normalized correlation over small shifts and 4 scales inside the model's card box (whole
frame when no box, slower and less sure). Same-art printings (sim >= 0.9: holo / reverse, 1st Ed / Unlimited, identical
reprints) form one group ordered by the text clues; ids sharing one photo ("image coming soon") are dropped. `onPic`
reorders the results (top group first, then by likeness), marks a clear winner "picture" (or "auto + picture" when it
agrees with the text pick); a number match stays the pick and a disagreeing picture is only named; never reorders after
the pointer touched or hovered the results (offers "show"). Thresholds in `IM.verdict` (top >= 0.45, 0.06 over the next
different picture) are first guesses: the results page button "Test picture match on saved lots" replays saved frames
against the card Derek bid on or opened, and "Copy picture results" gives the rows to tune from; `rec.recog.pic` rides on
the log row and `recog-score-log.js` scores it. Host permissions for tcgplayer-cdn.tcgplayer.com / images.pokemontcg.io
(the cloud sandbox cannot reach them, so tuning happens from Derek's replay). Never silent (Derek, first live try: "where's
the picture tag"): the line shows "picture: matching..." while it runs, "no reply from the extension" after 12 s, and
"needs extension 0.7" when the state carries no `ver` (extension state reports its version since 0.7.1). First live
bug: the relays merged the reply over `{key, n}` and the reply carried `n` = candidate count, so every ranking was
dropped as another reading's; now the reading's key / n are applied last, the reply carries `cands` instead, and the
app matches on key (n only for replies with `cands`). recog-check 4b runs the real relays. Mark colors (Derek): gold border = the auto
read's pick, blue = the picture alone ("picture"), green = both agree ("auto + picture"). The line's "best guess X"
used to read "no match" whenever no printing was read (branch order in `describe`); fixed.
Read-now limit (Derek, 2026-12-29, live on desktop: "readnow liimt of 240 reached, lift it"): read now has its own allowance,
`RECOG_MANUAL_CAP` 1,000 model calls an hour (a press can use two: the read and its zoom), there only to stop a stuck key.
Automatic reads stay at `RECOG_HOURLY_CAP` 240 and can never use up the read-nows.
"M" or "Mega", never both (Derek, 2026-12-29: "The scan often sees an M card and assumes it's a Mega card, and then the result
doesn't include the M results. For example, M Steelix EX number 68"; asked whether to list both: "no if we detect 'm' then only
show 'm', if its 'mega' then only show 'mega'"). The matcher always kept the two apart; the reader wrote "Mega" for 10 of 47
confirmed M cards in December (all 70 Mega cards were read "Mega"). Two parts: the prompt asks for the prefix as printed (M + EX
on 2014-2016 cards, Mega / メガ + ex from 2025; not tested offline, no API key here, so score it from the journal), and
`megaOnly` in automatch.js: when the spelling read names no card at all in that language and the other spelling does (24 English
Pokemon exist only as M, 28 only as Mega, 15 as both), that group alone is matched, the note says "read as Mega, only M Steelix-EX
exists", and a card is picked only on number + set size, never sure. For the 15 with both, the read decides and nothing is joined.

Language misread (awholes 2026-10-20, Mega Eelektross ex 266/217 read as Japanese): when number AND total exist only in
the other language's catalog, `autoMatch` uses that language (`m.swapped`, never strong). Unattached read nows: a read
now before the timer is keyed by press time and was only tied to the lot by `recog-adopt` (picture unchanged at timer
start), so most never reached the log (5 of 39 lots); `recogLotDone` now falls back to the latest reading taken since
the previous real lot end (`PREV_END`) and before this lot sold.
Japanese names, numbers first (Derek, 2026-10-23: Mega Golurk ex 109/076 M6 read 3-4 times as "Mega Metagross ex 109/076
(M6)", suggested a Metagross promo #102): the name on a Japanese card is in Japanese script and the model names the Pokemon
partly from the art, while the number, total and set code are plain characters and come out right. `autoMatch` now looks
up the number in a set that fits (printed size from `sz`, or a set code read like "M6" matched to the card's code) when no
printing of the name has that number, Japanese cards only: if the name fits no set of that size, the hit is suggested
(weak, kind "number", "by the number: the name read differs") and the name's printings follow; a name that fits keeps its
printings first with the hits after. Never for English: English names read well, and an English card under the floor
shares number and set size with other cards (fixture Cetitan ex 210/182 would have picked Sinistcha; Kyurem ex 157/086 a
White Flare card).
The low-res "number ignored" rule now checks for a hit first. Name inside a longer name: "Calyrex VMAX" lists Ice Rider /
Shadow Rider Calyrex VMAX. Replay of 108 logged reads: right 47 -> 48, not listed 7 -> 4 (Calyrex, Dragapult V, Crustle
now listed for the picture); one totally wrong read (Budew for a Braviary) now gets a weak wrong guess instead of none.
CardSight side by side (Derek, 2026-10-23: "I don't want to switch; show me CardSight or ours at random and compare in the
background"): with a CardSight key on the Options page (cardsight.ai; plan calls a month, default 750), read-nows and
lot-start reads also send the same frame to CardSight (`csIdentify`: POST api.cardsight.ai/v1/identify/card/pokemon,
multipart "image", X-API-Key; reply mapped by `csToRead`: name, number "109/076" split, CARD_LANGUAGE ja -> jp, Rarity
field, setName, High/Medium/Low -> 0.95/0.82/0.62). First live replies (2026-10-23): Pokemon cards come back with
setName "Checklist" and the real set in releaseName ("Phantasmal Flames", "Wizards Black Star Promos"), numbers without
the total ("13"); `csToRead` uses releaseName then. `csBudget` spreads the month over the days left (Free ~25 a day).
A coin per read decides which answer fills CardComp; the other arrives as `shadow:true`, which `onShadow` only records
(`AUTO[lot].alt`, never painted). Claude's early fill is held back while CardSight is the shown one; if the shown answer
is empty or fails, the other fills (`fallback`). The log row carries `recog.src`, `recog.cs` (CardSight's raw top 3) and
`recog.alt` (the other reading's kind / suggestion / ids); `recog-score-log.js` "side by side" scores both on the same
lots (before the picture match, which only runs on the shown one). Undocumented for us until a live call: the exact
Pokemon `setName` / `number` format; `recog.cs` keeps the raw reply so the mapping can be checked from the log.
Extension 0.9.0 (host api.cardsight.ai). The key stays in chrome.storage.local, never in the repo or chat.
CardSight first (Derek, 2026-12-12: "show CardSight's answer first. When Claude disagrees, flag it on screen. Never
silently swap answers"; decision card: "sure only if Claude agrees"). After the set fix (PR 80: Pokemon replies say setName
"Checklist", the set is in releaseName), `node scripts/recog-rematch.js <cardcomp-data>` re-ran 834 logged lots through
today's matcher: CardSight right 453 vs Claude 461, 0.7 s vs 2.3 s, but CardSight's sure picks were wrong 32 of 428 vs 7 of
178 (another printing under the same number: Base Set 2 vs Legendary Collection, a set card vs its promo); when both pick a
card and agree, right 318 of 328; when Claude picks another, Claude right 21 of 51. So recog-bg.js shows CardSight by default
(`csForce` "claude" / "coin" for tests), and auto-ui.js caps a CardSight sure pick to a best guess (`csSure`, line "sure once
Claude agrees") until Claude's shadow agrees (`judge`: the mark and the tile turn sure, "Claude agrees"); Claude picking
another card (or a different name with no pick, CardSight's card not in its list) shows "⚠ Claude reads X" and "show
Claude's", which fills Claude's match only on that tap (`VS_FILL`), plus a red "Claude" badge on that tile. Claude with no
answer: "Claude: no answer". Results never change by themselves. The log row carries `recog.vs` (agree / disagree / unsure /
none). CardSight still only on read-nows and lot-start reads, within its daily share; otherwise Claude alone, as before.
Extension 0.9.32; recog-check section 6 (CardSight first, flag, show Claude's, agree).
Language (Derek, 2026-12-28, a Japanese Mewtwo VSTAR SAR shown as the English Crown Zenith GG44, bid $179 off English prices, won at
$92 on a $96 card: "at the very least make it super loud if the language is jp"). CardSight gave no language ("Low" confidence), the
picture agreed (same art), and Claude's shadow read Japanese 223/172 at 0.95, but with the same name and no pick `judge` said "unsure",
so nothing showed. Now `judge` also flags a different language when CardSight's card is not in Claude's list ("⚠ Claude reads Mewtwo
VSTAR in Japanese", show Claude's). And whenever either reader says Japanese while the first card on screen is not Japanese, the
results get a red ring with a red pulsing label on their top edge, "⚠ JAPANESE CARD · these are ENGLISH prices" (`body.langmis`,
`#results::before`, out of flow so no bid button moves when Claude's read lands late; the open card's pane gets the ring in the wide
layout); it ends on show Claude's, the JP button, typing a search or the next reading. With Japanese cards up the line leads with a
purple "JAPANESE" tag (`langTag`); "JAPANESE?" when the number and total exist only in English (`m.swapped`). Nothing swaps by
itself. December: 3 such lots of 247 CardSight reads. QA (PR 262): the first cut put the red tag in the line and moved the bids 17 px.
Desktop only; no extension change. recog-check section 6.
Slow spells (Derek, 2026-12-12: "scans this morning are really slow"): the phone's read journal showed the API itself
slow (most reads 1.6-2.5 s, then 7.1 / 3.7 / 3.7 / 3.7 / 2.8 / 12.1 s in a row from 13:58 PST; median over the day 2.0 s,
no slower than the week). `recogRead` (recog-read.js, phone and desktop) is now a hedge around `recogReadOnce`: a read
with nothing streamed after `RECOG_HEDGE_MS` (3.5 s) sends the same request again, the first good answer wins, the other
is aborted, partial fills come from one request only; `res.hedged` ("first" / "second") rides on the phone journal. About
1 read in 12 passes 3.5 s, so the extra cost is small. Bridge 0.16.14; recog-check section 0 (mocked fetch).
Chinese card read (Derek, 2026-10-28; 2026-10-29: "not every card's Chinese price, once I pick the card"): a reading of
kind `foreign` / Chinese looks nothing up. It publishes the candidates (`window.ZH_LAST` + a `cardcomp-zh` event: the
Japanese card with the number read first, since Traditional Chinese follows the Japanese numbering, then the English
one, their twins, the other printings) and the line says "open the right card for its Chinese price". The phone shows
their pictures to pick from; the card picked (phone) or opened (desktop, `zhB.click()` on open) is looked up alone with
its other-language twin of the same tier (`zhCandsOne`), then its sales, listings and bid. The name read decides who can be a candidate, the number only orders them (Derek, 2026-11-04, Flareon VMAX 003/009 Simplified Chinese Eevee Heroes: the Japanese numbers-first lookup offered #3 of other 9-card sets, Klink / Magmar / Pikachu, and the small card showed 5 non-Flareon while the search said Flareon VMAX): `askZh` keeps only cards whose `zhBase` name is or contains the name read, unless none does (misread name).
Levels on the card (Derek, 2026-11-18: "Crobat G LV.64 30th Classic Collection searches the name and numbers and never
returns a result"): the model reads the printed level as part of the name ("Crobat G LV.44", "Exeggutor LV.46", "Arceus
LV.100", "Mewtwo LV.51", "Shinx LV.7") and no catalog name carries it, so all 9 such scans since 2026-11-01 matched nothing.
`autoMatch` drops a level number from the read name first (`dropLevel`, also `window.recogDropLevel` for the search box
text in `queryText`); LV.X stays. Replay: Arceus LV.100 AR7 exact strong, Giratina LV.70 28/127 exact, Crobat G LV.44 the
30th Classic Collection copy, Exeggutor / Mewtwo / Shinx their printings listed. Typed searches already dropped it.
The recog-check Fomantis fixture (me5-85) fell under the $1.50 floor on 2026-11-18 and was swapped for Pikachu ex 238/191.
Levels pick the card (Derek, 2026-11-30, Mew Secret Wonders LV.40: "scan struggles with these lvl cards"; 4 scans, the tiny
number missed or misread as 19/132, 42 Mew printings, the picture match chose Southern Islands): the level is printed large,
the number tiny, and name + level is one card in 94% of 2007-2010 cards (1,234 combinations over 1,327 cards). ingest.js keeps
pokemon-tcg-data's `level` on joined cards as `lv`; the prompt keeps a printed level in the name ("Mew LV.40");
`autoMatch` keeps the level it drops from the name (`read.level`, `levelOf`) and, when no number matched exactly, picks by it
(`byLevel`, kind "level": strong when one card has that name and level and the name is sure, else narrowed by the other
clues); an exact number whose card lacks the level read loses to a card that has it (Expedition Mew #19 vs Mew LV.40). A
sure level pick is treated like a sure number (✓ on the line, no picture match, a sure picture never overrides it). A level
no card of that name has is ignored and named. Sweep with the levels set: every leveled card read as name + level and no
number, right 160 -> 1,105 of 1,182, 1,011 strong, 0 strong and wrong. Check script: "the level picks the card". Needs the
next ingest run for `lv` in data.json.
Sealed products (Derek, 2026-12-07: a Chilling Reign Phanpy blister, a Shining Fates Pikachu V box, a Mabosstiff ex Showcase): the prompt answered "no card" for sealed products and the matcher only looked at singles. The reading now carries `item` (card | sealed; a blister is sealed even with a card showing through, a single card in front wins) and `ptype` (product type); a sealed name is set + product type + featured Pokemon. `autoMatch` sends sealed reads to `sealedMatch`: word overlap with the product name (12 a shared word, -4 a product word not read), +25 same product type (`sealedType`: ETB, Pokemon Center ETB, UPC, booster box, display, bundle, checklane, 1 / 2 / 3 pack blister, sleeved, build & battle, premium, showcase, mini tin, tin, pack, collection), +8 same family, -15 another type, +20 the set, +15 the product's exact name, -40 cases / displays / lots unless read. A clear winner (30+, 10 ahead) is the weak suggestion, else the fitting products are listed ("N sealed products fit X: pick one"); never strong. No zoom, second read or picture match for sealed. The phone's small card shows one SEALED tile (bid from the bid table, market). Sweep: every English sealed product read by its own name, 2,527 of 2,531 suggested right, 0 wrong.
One Piece (Derek, 2026-12-04: "work out one piece"; layout checked on official card list images, en.onepiece-cardgame.com,
reachable from the "CardComp" cloud environment along with tcgplayer-cdn). The game selected in CardComp picks the reader's
prompt: `recogRead(img, model, key, onPartial, game)`, `RECOG_GAMES` in recog-read.js (Pokemon, One Piece; Lorcana still
reads as Pokemon). The app tells the extension on hello and on every switch (`setGame` fires `cardcomp-game`, auto-ui posts
`cardcomp-auto-config {game}`, stored as `recogGame`); the phone reads `GAME` from the page (`gameNow`). CardSight is asked
for Pokemon only. The One Piece reply has the same keys (num = the code, total "") plus `art` (standard / alternate art /
manga / sp / gold); an "SP" box before the code is the SP reprint's tell, manga is black and white comic panels with gold
name and power, alternate art is only a different illustration (code, rarity box and text identical: OP05-119 and its
alternate art match to the pixel). `opMatch` (automatch.js; `autoMatch` routes reads with `game: "onepiece"`): `opCode`
mends misreads (op5-119, 0P05-119, OP05119, ST10-2, P-41), the code finds the card, names compare squashed (the catalog
writes "MonkeyDLuffy 022 Alternate Art"), `opClass` reads the printing from the catalog name (Manga, SP, Gold, Alternate
Art / Parallel / Full Art / TR, promo by name or set, else standard). One card under the code: sure only when it is the
regular printing or a P- promo. Several (644 codes; OP18-031 Nico Robin $4 regular, $42 alternate art, $1,208 manga):
never sure from text, the art read orders them, kind "code" so a sure picture may override (unlike "exact"). A regular
printing under the floor is missing from the catalog for 304 codes that keep only their alternate art and 404 with no
regular at all: a regular art read on such a code marks nothing ("the regular OP18-021 is not in the catalog (likely
under $1.50)"), any other pick says "check the art". Japanese One Piece: kind "foreign" (English prices only). Checked:
every catalog code (1,047 single, 1,859 shared reads) in a scratch harness; recog-check 6b (the flow in the app).
Picture match tuned on real scans (2026-12-04): 983 phone reads in cardcomp-data `phone-reads` carry the picture's top 5
and the card Derek then tapped. The first-guess verdict (top 0.45, gap 0.06, same art 0.90) was sure on 645, 13 wrong
(23 of the 36 apparent misses were same-art printings, which the text orders); `IM.verdict` defaults are now 0.40 / 0.08
/ 0.80: sure on 715, 5 wrong, the marked card right 794 vs 779 (text alone 498). Pictures 0.80-0.90 alike are mostly
vintage reprints of one art (Base / Base Set 2, Jungle / Fossil / Legendary Collection) that neither the picture nor the
set read separates (the set read was right on 9 of 41). One Piece, 306 frames made from 102 official images (tilted,
blurred, glare, a thumb, JPEG 45-80, the official SAMPLE watermark) against TCGplayer photos of every printing of the code,
real imgmatch.js in Chromium: top right 99% (hard frames 101 / 102), sure 95%, none wrong, no group mixing a regular with
its alternate art. Synthetic frames, not a stream: the first live One Piece lots are the real test (is the code readable
at stream size). Extension 0.9.26, bridge 0.16.6.
Variant products (2026-12-16): a read with the plain name ("Charizard 4/102") drops a `tc:` product with extra words under that number (Charizard Black Dot Error) unless a stamp was read (`extraW`).
Prism Star / Gold Star reads (2026-12-11): "Volcanion Prism Star", "Charizard Gold Star" matched nothing (the catalog
prints ◇ / ★, which `norm` drops); `byName` now matches them to the marked card only. recog-check section 2.
Rules: a strong suggestion is never the wrong card; no closest-by-name fallback; never open a card or bid.
Any new hook line in an existing file gets the `RECOG` tag.

Picture fingerprints on the phone, a trial (Derek, 2026-12-22: "Go for 95% accuracy below 2 seconds", then "Merge"). `recog/pic/`:
`picmodel.js` (`PM`), `card.onnx` (a small picture model, 7 MB, trained on 30,019 TCGplayer photos made to look like stream
frames plus ~600 of Derek's saved scan pictures), `fp.bin` / `fp.json` (one 256-number fingerprint per product photo, 7.7 MB,
and the products with no photo), and onnxruntime-web 1.31.1 (wasm, 15 MB, MIT). About 30 MB, fetched once by the phone 2.5 s
after the page loads and cached; a pick takes 0.02-0.14 s. What changes in a scan: still one Claude read for the name and
number; when the read has no number or is unsure, the old enlarged second read is skipped (`pmCovers`: the name's printings
have fingerprints) and `picRank` in bridge.js ranks the printings with `PM.rank` (the card box of the first read, one view)
in place of the cells matcher. An exact number match still wins, a sure picture still picks, a disagreement is still only
named ("picture looks like X"), nothing swaps by itself: `onPic` is unchanged. Sure = `PM.opt` (top 0.45, 0.15 over the next
different picture, same art 0.86): held-out scans 72 sure of 90, none wrong. Measured on 299 labeled scans (a bid tap or a
picked card, name agreeing with the read): right picture 91% -> 94%, on the newest 90 96% -> 98% (exact card 94% -> 97%),
first answer median 1.8 s, 74% under 2 s, since the second read (42% of scans, +2 s) is gone. Falls back to the old path
(second read, cells matcher) when the model is not loaded, the read has no box, the name is not in the catalog, a sealed or
Chinese / Korean read, or more than 12 of the name's printings are newer than the fingerprint file; up to 12 new ones are
fingerprinted on the phone from their photo (`PM.learn`, localStorage `cardcomp_fp_extra`). Off switch: a line under the results in the full
view, "scan fast pick: on" (`#phonepm`; tap = off, localStorage `cardcomp_picmodel`; "did not load" = tap to try again). When
the fingerprints give no answer after the second read was skipped, that read runs after all (`zoomLater`). The scan journal keeps `fast`, `pic.by:"fp"` and the old
matcher's verdict on the same frame (`pic.old`, worked out after the answer) so the two can be scored from real streams.
Phone only; desktop scans are unchanged. Rebuild `fp.bin` / `card.onnx` together (scripts and weights: project files
scan-speed/). Bridge 0.16.37, no APK; phone-check 23.
Scan speed, full frames for two weeks (Derek, 2026-12-21: other tools scan cards on screen "10x faster"; they
match the card's picture against a stored fingerprint per card, no language model; he wants about 1 second at 95% and chose
"prove it first", with the phone saving full frames for 2 weeks). Phone reads this month: tap to first answer 2.5 s median,
all of it the API call. bridge.js `frameSave`: each read's frame (longest side 1280, JPEG 0.8) goes to cardcomp-data
`phone-frames/YYYY-MM-DD/HHMMSS-name.jpg`, the same name as its `phone-reads` journal file, on the branch `frames` (started from main by the phone on the first save; main and
the logs do not grow; delete the branch when done). Stops at `FRAME_UNTIL` (end of 2027-01-04 Pacific, a fixed date). Scans
unchanged. Remove `frameSave` / `JFRAME` after that date. Bridge 0.16.33; phone-check 3e.

Every scan counts, and every desktop scan is saved (Derek, 2026-12-29, on an accuracy figure that counted only the scans he
tapped a card on: "I immediately rescan within a second ... if we dont consider those in the 'denominator' of a %, then
we're oversetating our accuracy"; then "full court press on this ... if we need more data, then lets save more scans").
**Score accuracy on every scan**: right = the right card on top and he tapped or picked it; a rescan, a scan with nothing
usable and a scan he left alone all stay in the count (report the floor and an estimate, never the tapped-only figure). The
auction log keeps one reading per lot, so desktop rescans were invisible: `extension/recog/scan-up.js` copies each lot record
this computer already keeps for 30 days (every frame and reading, what CardComp matched, what he tapped) to cardcomp-data
`desk-scans/YYYY-MM-DD/<lot key>-<seller>.json` on the branch `frames`, each frame cut down to the card (448 px tall, about
30 KB). One write per lot, six lots a minute from a one-minute alarm, oldest first, so the 30 days already on the computer
go up too; a mark in chrome.storage (`recogScanUpAt`) says how far it got and only moves when GitHub has the file. Nothing
in CardComp reads these files. Stops at `SU_UNTIL` (end of 2027-01-31 Pacific, a fixed date); the phone's `FRAME_UNTIL` moved
to the same date. Remove both, and the branch, when the scoring is done. Extension 0.9.100, bridge 0.16.44; recog-check 5s.

A weak first read takes a fresh picture by itself (Derek, 2026-12-29: "There are some scans that have garbage results, or I
know that they scanned at a bad time, so I don't even care to look at the results. I immediately rescan within a second").
1,056 phone scans, Dec 22 to 29: 178 came back with no card or the reader under 60% sure, and only 16 of those had the right
card on top; he rescanned 85 of them within 15 seconds and that rescan was right 41 times. `runRead` in bridge.js: such a read
(`weakRead`, his own scan, no error, answered within 6 s) is not the final answer; `retake` takes a new picture the way his
own second tap would, once. A card he chose stays kept through it (`KEEP.gen` moves with the scan; a fresh reviewer caught the
first cut dropping it). When the second look finds nothing, fails, or no picture comes, the first read's answer shows after
all, on its own picture. The first read's name can still flash while it streams in. Never on an automatic read. The journal keeps both (`retook` on the
first, `src: "retake"` and `first` on the second), so the next score can tell what the second look changed.
`localStorage cardcomp_retake = "off"` turns it off. Not on desktop yet. Rule ideas for "right name, wrong version" that were
measured the same night and NOT built, because they lose: prefer the special twin (Blister / Deck Exclusives) on a holo read
(the main set card is right about 95% of the time); let a sure picture beat a weak number pick (9 right, 5 wrong, 2 neither);
the old pixel matcher as a tiebreak for the fingerprints (12 right, 16 wrong). Bridge 0.16.45; phone-check 24 (11 checks).

**2026-12-29, his own rescan always wins.** Derek on the second look: "I don't want to limit my ability to manually rescan". A tap on READ
during the second look takes a new picture at once and drops the second look's answer. The 700 ms double-tap guard does not apply while
the second look runs (`READING.second`): it used to swallow a tap made right as the second look started. He also asked about combining
two scans of one card. Measured on his saved rescans (37 pairs within 20 s where both reads name the same card and he tapped): the second
scan alone had the right card on top 26 times, the first never where they differed, and filling the second read's missing number, total,
set or stamp from the first changed 0 of 37. Not built. A sharper picture is what helps, not adding the two reads together.

**2026-12-31, TAG TEAM pairs.** Derek: "Tag team scans struggle when it searches for cards with the ampersand in it. Sometimes it
returns some of the tag team cards but not all of them". Two causes in `byName` (automatch.js): the reader copies the printed
"TAG TEAM" into the name ("Reshiram & Charizard Tag Team GX": nothing found, three scans in a row), and sometimes names the pair
the other way round ("Giratina & Garchomp GX"). The words are dropped and a pair read with "&" finds the same two names in
either order; a pair that does not exist still shows nothing. One cause in `parse` (index.html): "gx" took the filter and "tag
team" stayed as name words, so a typed or handed-over "Pikachu & Zekrom Tag Team GX" lost cards; beside a pair or "gx" the words
are dropped, "and" reads as "&", and "Mega" in a pair is part of the name. Replay of 1,069 saved phone scans: 1 changed (nothing
shown -> the pair listed). Checks in recog-check.

2027-01-01 (Derek, two screenshots: the SM240 Espeon & Deoxys and SM241 Umbreon & Darkrai promos on stream, one pick only, the
Unified Minds card at about half the price): third cause. TCGplayer spells its own products "and" ("Espeon and Deoxys GX SM240",
Jumbo, World Championship deck copies; 55 English cards) and set cards "&". `byName` stopped at the set card. In a pair, "and" is
no longer a word on either side (`pairN`). With the number read the promo is first and the set card stays listed; with none, all
show and nothing is picked unless one is left. Found by the replay: a "full art" read picked the deck copy (filed "Ultra Rare"),
so a World Championship Decks or Jumbo Cards card is never picked on rarity alone (22 old scans picked one; of 8 with a tap, 7
were wrong). Replay of 7,599 phone scans: 103 changed, 81 list more versions, none lost a card; 5 gain a pick (promo number read), 23 lose the deck-copy pick.

**2026-12-31, two reports that were not a wrong match.** (1) "Sylveon ex shown as Sylveon-GX": the saved frames show the 11:34 PM
scan was a real Sylveon-GX (200 HP); the screenshot was the next lot with the old list still up. (2) Jirachi ex (30th Celebration)
failed three times: the card was about a sixth of the frame, dark, with a chat drawing over it; the reader wrote GX, then plain,
then VSTAR, at 0.3 to 0.7 confidence, and got "EX" on the fifth. Measured idea, NOT built: let the picture model also score the
same Pokemon under its other suffixes (ex / GX / V / VMAX / VSTAR). On 310 saved scans with such a name, another suffix beat the
shown list by 0.05+ on 20 of 102 scans he never tapped and on 2 of 182 he confirmed (/tmp/acc/sib.js). Worth building as a flag.

**2027-01-01, second look for read now on desktop (extension 0.9.121).** The phone's rule (2026-12-29) on desktop. Evidence from
the saved desktop scans (`desk-scans/`, 3,503 lots since Nov 30): 382 lots ended on a shaky read (no card, no name, or the reader
under 60% sure), 59 of them with the right card on top and tapped; he rescans inside a lot only 164 times in 3,667 scans.
`recogOnFrame` (recog-bg.js): after a `manual` read that is weak, not failed, with no CardSight answer showing, inside 6 s, it asks
the Whatnot tab for one fresh frame (`recog-grab-again` with `second`; trigger "second", n + 1). The weak read is not zoomed (a fresh
frame beats an enlarged bad one). `recogSeq` counts his read-now presses per tab: a second look is not started, and its answer not
sent, once he pressed again. It counts toward the read-now limit. The app (`onAuto`, auto-ui.js) treats `second` like the zoom: it
fills unless he touched the results since the read he asked for, and never over a better first answer. Off: chrome.storage
`recogSecond` = false (no button). Lot records: the first read gets `again: true`, the second frame has trigger "second". Score it
from `desk-scans/` on the every-scan basis.
Review of the first cut (a fresh reviewer and the QA pass), all fixed with checks in recog-check: the line's "looking again" stayed
for good when the second look was empty, worse, failed or never came (now it ends then, and after 10 s at the latest); at 1280 px
the longer line wrapped and moved the bids 16 px (the words now take the place of the "picture: matching..." tail, so the line is
never longer than before); the first frame's late picture ranking, or its 12 s "no reply", landed on the second look's card
(`askPic` drops the old ask, `onPic` checks the frame); a failed second look made the first answer "old" and threw its picture
ranking away (`LATEST` moves only when the second look is the one shown); a pointer resting on the results, the box cleared with
its X, and the second look's own zoom and early answer now count as his hand on the results; a second look of the same rank that
is no surer keeps the first; CardSight's late fill cancels it. Log rows: `recog.second` is true for a second look (new field).

**2027-01-01, the reader adds "ex" to a plain card.** Derek: "Scan is randomly adding EX to the end of certain cards, for example,
the Persian search I just did" (a Japanese Persian illustration card, 100 HP, read as "Persian" then 5 s later as "Persian ex").
It is the reader, not the matcher or the search: since Dec 22, 16 of 965 phone lots were read both with and without ex on two
scans of the same card (Persian, Krookodile, Hydreigon, Stoutland, Jirachi, Eevee). A read of "X ex" with no number lists only the
ex cards, so the plain card is not among the choices. The prompt now says to write ex / EX / GX / V / VMAX / VSTAR only when that
mark is seen beside the name, and to leave it off when unsure. Not tested (no reader here): score it from the journal by counting
lots read both ways, and watch for real ex cards now read plain. A picture check across suffixes was tried Dec 31 and dropped
(2 real catches in 25 flags).


2027-01-02, English M / Mega cards read as Japanese (Derek: "I just took the biggest L ever because you scanned a card as
Japanese when it was actually English ... it wasn't obvious it was a Japanese result"; M Venusaur-EX Evolutions 100/108, phone,
bid off the Japanese CP6 089/087 at $463, the English card is $32). The read said `jp` at 0.85 with no number: the full art has
big Japanese lettering in the ART on the English card too, and the prompt's "say jp only when you can see Japanese characters"
was satisfied by it. Only the three Japanese printings were listed. Phone journal to that day, Japanese reads with no number and
a confirmed card: M / Mega names 22 English of 55; every other name 8 of 192. Three changes:
- `autoMatch`: language `jp`, no number, a name starting "M " or "Mega ", and English cards of that name exist: both languages
  are listed in turn (so both are in the first three), `kind: "ambiguous"`, no suggestion, `langUnsure: true`, note "JAPANESE or
  ENGLISH? no number read: check the card, both are listed". The M / Mega split holds (each language is matched by itself). A
  number read keeps the old path. Other names are left alone: 4% is not worth doubling every Japanese list.
- The prompt: lettering inside the artwork never makes a card `jp`; English name, attack text or rule box means `en`. Not
  tested here (no API key in the build environment): score `jp` reads of M / Mega names from the journal after it ships.
- The phone says JAPANESE on the picture of every Japanese card (docs/notes/phone.md, same date).
Skeptic round, same day (replay of 7,669 phone scans: 96 change, all jp-read M / Mega names; confirmed card listed 12 -> 25 of 26,
none lost). Three holes closed: (1) `onPic` in auto-ui.js: a `langUnsure` list never takes a suggestion from the picture (the
English and Japanese card share one picture: fingerprints 0.91 alike) and the languages keep taking turns after the picture's
sort; (2) the phone's autoMatch wrapper no longer sets `READ_JP` for a `langUnsure` list, so its English cards are not told
"JAPANESE CARD / EN prices"; they ask "ENGLISH? / check card" (`eq` in paintBar), the Japanese ones "JAPANESE?"; (3) a number
with no total: the language whose card of that name has the number wins; both or neither = the mixed list. A name only English
cards carry returns the English answer with its own note. Known, left: a later search from the box is one language again.
