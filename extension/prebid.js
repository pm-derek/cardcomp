// Pre-bid (Derek, 2026-12-28: "a separate tap that takes my max bid and puts it into the pre-bid ... with safeguards").
// Runs on whatnot.com after whatnot.js and uses its helpers (readLot, toast, fill's setter, sendApp).
//
// What Whatnot does with a pre-bid: it is a max bid on a LISTING in the seller's Shop, used by the next lot sold from that
// listing. On a tie the amount placed first leads. It cannot be cancelled or lowered. So the danger is a different card
// than the one in the seller's hand, and every rule here is about that:
//   - only between lots; the listing is the one the last lot came from, matched by its whole name, exactly one match
//   - the box is opened and filled, never confirmed: "Confirm & bid" is always Derek's own click
//   - the box closes when the auction starts, after PB_OPEN_MS, or on another stream; until then a click on Confirm is
//     checked again, and an amount over break-even needs a second click
let PB = null;        // the open box: {phase:"open"|"sent", amt, name, cond, np, inp, base, tile, path, at, sentAt, overAt}
let PB_SETS = [];     // pre-bids Whatnot took and no lot has used yet, one per listing: {id, amt, name, cond, base, path, at}
try { PB_SETS = JSON.parse(sessionStorage.getItem("cardcomp_prebids") || "[]").filter((s) => s && s.amt > 0 && s.base && s.path && s.at).map((s) => Object.assign(s, { away: true })); } catch (_) {}   // survives a reload of this tab (lots may have gone by meanwhile: away)
const pbSave = () => { try { sessionStorage.setItem("cardcomp_prebids", JSON.stringify(PB_SETS)); } catch (_) {} };
let pbTold = null;
let pbBusy = false;
const PB_OPEN_MS = 90000, PB_OVER_MS = 5000, PB_SENT_MS = 12000, PB_RETRY_MS = 2500, PB_MISSES = 5;
const PB_CONFIRM = /^confirm\s*(?:&|and)\s*bid\b/i;

const pbNorm = (s) => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();
const pbBase = (title) => pbNorm(title).replace(/\s*#\s*\d+$/, "");   // "Singles L001 #119" -> "singles l001"
const pbNum = (title) => { const m = /#\s*(\d+)$/.exec(pbNorm(title)); return m ? +m[1] : null; };
// a lot belongs to a listing when its title, with or without the "#119", is that listing's whole name ("Slabs #1" is not "Slabs #2")
const pbSame = (title, listing) => pbNorm(title) === listing || pbBase(title) === listing;
const pbMoney = (s) => { const m = /\$\s*([\d,]+(?:\.\d+)?)/.exec(s || ""); return m ? +m[1].replace(/,/g, "") : null; };
const pbCards = (p) => "$" + p.amt + (p.name ? " for " + p.name + (p.cond ? " " + p.cond : "") : "");

// An auction is on: anything that looks live counts, so a doubtful screen means no pre-bid. A running clock or a next bid wins
// over "Sold" / "X won!": that popup can still be up when the next auction starts.
// Whatnot can show a clock standing still before the start: with "Awaiting next item" and no next bid, 2.5 s unchanged is idle.
let pbClock = { t: "", at: 0 };
function pbRunning(st) {
  if (!st) return false;
  if (st.timer !== pbClock.t) pbClock = { t: st.timer, at: Date.now() };
  if (st.waiting && st.next == null && Date.now() - pbClock.at > 2500) return false;
  if (st.next != null || (st.timer && !(st.ended && secs(st.timer) === 0))) return true;
  return !st.ended && !st.waiting && !!(st.timer || st.lead || st.me || st.bids > 0);
}

// Shop tiles whose whole name is the lot's name (with or without its "#119"), with their Pre-bid button.
function pbTiles(title) {
  const want = new Set([pbNorm(title), pbBase(title)]);
  return [...document.querySelectorAll('[data-testid="listing-card"]')].map((el) => {
    const s = el.querySelector("strong[title]") || el.querySelector("strong");
    const name = s ? (s.getAttribute("title") || s.textContent) : "";
    const btn = [...el.querySelectorAll("button")].find((b) => /^\s*pre-?bid\s*$/i.test(b.textContent || "") && !b.disabled);
    return { el, name, btn };
  }).filter((t) => t.name && want.has(pbNorm(t.name)));
}
// One listing per card ("Singles #39", "Singles #40", each Qty. 1; Derek, 2027-01-01: "Pre-bidding needs to be smart enough to
// identify which one to bid into without accidentally bidding into the wrong one"). The lot that just sold is #N and has no
// listing left. The only listing a pre-bid may go to is #N+1 of the very same name, and only when the Shop shows this seller
// going in order: every open listing of that name has a higher number, #N+1 is there once and has its Pre-bid button.
// Anything else is a refusal with the reason. It is chosen once, on the tap: nothing here ever moves on to the next number.
const pbSeries = (title) => {
  const base = pbBase(title);
  return [...document.querySelectorAll('[data-testid="listing-card"]')].map((el) => {
    const s = el.querySelector("strong[title]") || el.querySelector("strong");
    const name = s ? (s.getAttribute("title") || s.textContent) : "";
    const btn = [...el.querySelectorAll("button")].find((b) => /^\s*pre-?bid\s*$/i.test(b.textContent || "") && !b.disabled);
    return { el, name, btn, n: pbNum(name) };
  }).filter((t) => t.name && t.n != null && pbBase(t.name) === base);
};
function pbNext(title, st) {
  const n = pbNum(title), short = title.slice(0, 40);
  if (n == null) return { why: "open the Shop", txt: `"${short}" is not in the Shop list on this page. Open Shop, All.` };
  const all = pbSeries(title);
  if (!all.length) return { why: "open the Shop", txt: `"${short}" is not in the Shop list on this page. Open Shop, All.` };
  // proof that THIS lot sold: "Sold" in its own row, with bids. A "won!" still on the page from the lot before does not count:
  // with #39 already up (and its tile gone) that read as "#39 sold" and the box opened for #40 (skeptic, 2027-01-01).
  if (!(st && st.soldRow && st.bids > 0)) return { why: "lot not sold yet", txt: `lot #${n} does not show as sold and has no listing of its own, so the next one is not certain.` };
  // ...and that row must be the lot's, not a sold Shop tile read as the lot row (its "Sold" and bids would be the lot before), and
  // this very lot must have been seen running here: a title that already reads #39 over #38's "Sold" row looks the same as
  // "#39 sold" (skeptic, second pass). Not seen = refuse.
  if (lastRow && (lastRow.closest('[data-testid="listing-card"]') || all.some((t) => t.el.contains(lastRow) || lastRow.contains(t.el)))) return { why: "lot row not read", txt: "the lot on stream could not be told from the Shop list. Tap again in a second." };
  if (!(lot && pbNorm(lot.title) === pbNorm(title) && lot.lastSec != null)) return { why: "lot not seen running", txt: `lot #${n} was not seen running on this page, so the next one is not certain.` };
  const open = all.filter((t) => pbLive(t));
  const back = open.filter((t) => t.n <= n).map((t) => t.n).sort((a, b) => a - b);
  if (back.length) return { why: "not in order", txt: `#${back[0]} is still open in the Shop although #${n} just sold: this seller is not going in order, so the next lot is not certain.` };
  const next = all.filter((t) => t.n === n + 1);
  if (!next.length) return { why: "#" + (n + 1) + " not listed", txt: `the next number, #${n + 1}, is not in the Shop list (the lowest open is ${open.length ? "#" + Math.min(...open.map((t) => t.n)) : "none"}). Open Shop, All, or pre-bid in Whatnot yourself.` };
  if (next.length > 1) return { why: "2 listings match", txt: `two Shop listings are called #${n + 1}, so the right one is not certain.` };
  if (!pbLive(next[0])) return { why: "no pre-bid here", txt: `Whatnot shows no Pre-bid button on #${n + 1} right now. It may be starting.` };
  return { tile: next[0], n: n + 1 };
}
const pbExact = (name) => pbTiles(name).filter((t) => pbNorm(t.name) === pbNorm(name));
const pbQty = (t) => { const m = /qty\.?\s*([\d,]+)/i.exec(t.el.textContent || ""); return m ? +m[1].replace(/,/g, "") : null; };
const pbLive = (t) => !!t.btn && t.btn.isConnected && !t.btn.disabled && visible(t.btn) && /^\s*pre-?bid\s*$/i.test(t.btn.textContent || "");
// the box names the listing: one element's whole text, so "L001" is never taken for "L0012"
const pbNames = (box, listing) => [...box.el.querySelectorAll("*")].some((el) => pbNorm(el.textContent) === listing);
// Whatnot's pre-bid box: the smallest block holding "Confirm & bid", Cancel and an amount field.
function pbBox() {
  for (const ok of document.querySelectorAll("button")) {
    if (!PB_CONFIRM.test((ok.textContent || "").trim()) || !visible(ok)) continue;
    for (let el = ok.parentElement; el && el !== document.body; el = el.parentElement) {
      const inp = [...el.querySelectorAll("input")].find((i) => visible(i) && !isChat(i));
      const cancel = [...el.querySelectorAll("button")].find((b) => /^\s*cancel\s*$/i.test(b.textContent || ""));
      if (!inp || !cancel) continue;
      if (el.querySelector('video,[data-testid="listing-card"]') || /set max bid/i.test(el.textContent || "")) break;
      let top = el;   // the title can sit in a header above the fields
      for (let up = el.parentElement; up && up !== document.body && !up.querySelector('video,[data-testid="listing-card"]'); up = up.parentElement) top = up;
      return { el: top, inp, cancel, ok };
    }
  }
  return null;
}
// whatnot.js asks before typing a normal bid anywhere: never into the pre-bid box.
function pbOwns(input) { const b = pbBox(); return !!b && b.el.contains(input); }

function pbType(el, v) {
  const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  el.focus();
  for (const x of ["", String(v)]) { d.set.call(el, x); el.dispatchEvent(new Event("input", { bubbles: true })); }
  el.dispatchEvent(new Event("change", { bubbles: true }));
}
function pbCancel() { const b = pbBox(); if (b) b.cancel.click(); }
function pbTell(state, p, extra) { sendApp(Object.assign({ type: "cardcomp-prebid-state", state, id: p.id, amount: p.amt, name: p.name, cond: p.cond }, extra)); }
function pbClose(why) {   // shut the box and say why
  const p = PB; if (!p) return;
  PB = null; clearInterval(pbTimer); readHide();
  pbCancel();
  if (p.sentAt) { toast(`Pre-bid box closed: ${why || "tapped again"}. You had pressed Confirm, so check the listing in the Shop.`, "bad", true); pbTell("unsure", p); return; }
  if (why) toast(`Pre-bid closed, nothing placed: ${why}.`, "bad");
  pbTell("closed", p, { keep: /auction started/.test(why || "") });   // the auction of that card started: the tap still labels it
}
// Why the open box must not be confirmed any more, else "".
function pbStop(p) {
  if (location.pathname !== p.path) return "you left that stream";
  if (Date.now() - p.at > PB_OPEN_MS) return "it was open too long, the card may have changed";
  let st = null; try { st = readLot(); } catch (_) {}
  if (!st) return "the lot could not be read";
  if (pbRunning(st)) return "the auction started, use the normal bid";
  if (p.series) {   // one listing per card: the screen may still show the lot that sold, or this listing waiting to start; nothing else
    const t = pbNorm(st.title);
    if (st.title && t !== p.series.prev && t !== p.base) return "another listing is on stream now";
    if (pbSeries(p.title).some((x) => pbLive(x) && x.n < p.series.n)) return "a lower number opened in the Shop, so the order is not certain";
  } else if (st.title && !pbSame(st.title, p.base)) return "another listing is on stream now";
  if (st.title && st.ended && st.bids > 0 && pbNorm(st.title) !== pbNorm(p.title)) return "another lot has sold since, so the card may have changed";
  if (!pbLive(p.tile)) {   // Whatnot takes the button away while that listing is running
    const t = p.series ? pbExact(p.listing) : pbTiles(p.title); if (t.length === 1 && pbLive(t[0])) p.tile = t[0]; else return "Whatnot took the pre-bid button away, the auction may have started";
  }
  return "";
}

async function pbOpen(msg) {
  const amt = Math.floor(Number(msg.amount) || 0), np = Number(msg.np);
  const no = (why, txt) => { toast("Pre-bid not entered: " + txt, "bad"); return { ok: false, why }; };
  if (!(amt >= 1)) return no("under $1", "the max is under $1.");
  if (!(isFinite(np) && np > 0) || amt > np) return no("no price", "no break-even price for this card.");
  if (PB) pbClose("");
  if (pbBox()) { pbCancel(); await waitFor(() => !pbBox(), 1000); }
  let st = null; try { st = readLot(); } catch (_) {}
  const title = (st && st.title) || (st && lot && lot.title !== "(untitled lot)" && lot.title) || "";   // between lots the row can be empty: the last lot read
  if (!title) return no("no lot read", "the last lot's title could not be read.");
  // pressed on a result tile: the price was read first, which takes a second or two. Another lot on screen by now = not the moment he pressed.
  if (msg.expect && pbNorm(msg.expect) !== pbNorm(st.title || "")) return no("lot changed", "another lot came up while the live price was read. Tap pre-bid again.");
  if (st.giveawayScreen) return no("giveaway on", "a giveaway is on screen.");
  if (pbRunning(st)) return no("already running", "this auction is already running. Use the normal bid.");
  let tiles = pbTiles(title), series = null;
  // a one-card listing under the very name of the lot that shows as sold: with a Pre-bid button the Shop list is behind (refuse);
  // without one it is only the sold tile left in the list, and the next number is looked for
  if (tiles.length === 1 && pbNum(title) != null && pbNorm(tiles[0].name) === pbNorm(title) && st.soldRow && (pbQty(tiles[0]) || 0) <= 1) {
    if (pbLive(tiles[0])) return no("that lot just sold", `the Shop still offers a pre-bid on "${title.slice(0, 40)}", the lot that just sold. Wait a second and tap again.`);
    tiles = [];
  }
  // a quantity listing with the bare name AND numbered one-card listings of that name: the lot could be from either
  if (tiles.some((t) => pbNorm(t.name) === pbBase(title) && pbNorm(t.name) !== pbNorm(title)) && pbSeries(title).some((t) => pbNorm(t.name) !== pbNorm(title))) return no("2 kinds of listing", "a quantity listing and numbered listings share this name, so the right one is not certain.");
  if (!tiles.length) {   // no listing of this name: maybe one listing per card, numbered
    const nx = pbNext(title, st); if (!nx.tile) return no(nx.why, nx.txt);
    series = { n: nx.n, prev: pbNorm(title) }; tiles = [nx.tile];
  }
  if (tiles.length > 1) return no("2 listings match", "two Shop listings have this name, so the right one is not certain.");
  if (!tiles[0].btn) return no("no pre-bid here", "Whatnot shows no Pre-bid button on this listing right now.");
  if (pbBox()) return no("box already open", "a pre-bid box is already open. Close it and tap again.");
  pending = null;   // an armed normal bid must never land in this box
  const p = { phase: "open", id: String(msg.id || "").slice(0, 40), misses: 0, sentAt: 0, amt, np, name: String(msg.name || "").slice(0, 60), cond: String(msg.cond || "").slice(0, 8), title, series, base: pbNorm(tiles[0].name), listing: tiles[0].name, tile: tiles[0], path: location.pathname, at: Date.now(), overAt: 0, overV: 0 };
  p.tile.btn.click();
  const box = await waitFor(pbBox, 2500);
  if (!box) {   // one that opens late would sit there empty and unguarded: shut it
    waitFor(() => PB || pbBox(), 6000).then((b) => { if (b && !PB && b.cancel) { b.cancel.click(); toast("Whatnot's pre-bid box opened late, closed it. Tap pre-bid again.", "bad"); } });
    return no("no box", "Whatnot did not open its pre-bid box.");
  }
  p.inp = box.inp; PB = p; box.inp.dataset.cardcompPrebid = p.id || "1";
  const bad = (why, txt) => { PB = null; pbCancel(); toast("Pre-bid not entered: " + txt, "bad"); return { ok: false, why }; };
  const txt = box.el.textContent.replace(/\s+/g, " ");
  if (!pbNames(box, p.base)) return bad("other listing", "Whatnot's box is for another listing.");
  const mine = pbMoney((/current max bid of\s*(\$\s*[\d,]+(?:\.\d+)?)/i.exec(txt) || [])[1]);
  if (mine != null && amt <= mine) return bad("already $" + mine, `your $${mine} pre-bid on this listing still stands. Whatnot does not let you lower it.`);
  const min = pbMoney((/enter an amount of\s*(\$\s*[\d,]+(?:\.\d+)?)\s*or more/i.exec(txt) || [])[1]);
  if (min != null && amt < min) return bad("needs $" + min, `Whatnot wants $${min} or more. Your max is $${amt}, so pass.`);
  pbType(box.inp, amt);
  // the button must say the same amount before this counts as entered
  const right = await waitFor(() => { const b = pbBox(); return b && +b.inp.value.replace(/[^0-9.]/g, "") === amt && pbMoney(b.ok.textContent) === amt && !b.ok.disabled ? b : null; }, 1500);
  if (PB !== p) return { ok: false, why: "box closed" };
  if (!right) return bad("amount not taken", `Whatnot's button does not read $${amt}.`);
  const stop = pbStop(p); if (stop) return bad("closed", stop + ".");
  p.inp = right.inp; p.inp.dataset.cardcompPrebid = p.id || "1";
  const e = econ(msg); if (e) readShow(p.inp, e, true);
  toast(series
    ? `Pre-bid $${amt}${mine != null ? ` (raises your $${mine})` : ""} filled in, not placed. It is for "${p.listing.slice(0, 40)}" ONLY, the number after the lot that just sold. It buys whatever card the seller runs as #${series.n}, and can't be cancelled. Press Confirm & bid.`
    : `Pre-bid $${amt}${mine != null ? ` (raises your $${mine})` : ""} filled in, not placed. It buys the NEXT lot from "${p.listing.slice(0, 40)}", whatever card that is, and can't be cancelled. Press Confirm & bid.`, "wait", true);
  clearInterval(pbTimer); pbTimer = setInterval(pbTick, 250);
  pbTell("open", p);
  return { ok: true, how: "prebid", listing: p.listing.slice(0, 60), n: series ? series.n : null };
}

let pbTimer = null;
function pbTick() {
  const p = PB; if (!p) { clearInterval(pbTimer); return; }
  const m = p.sentAt && /max bid of\s*(\$\s*[\d,]+(?:\.\d+)?)\s*submitted/i.exec(document.body.textContent || "");
  if (m) { pbPlaced(p, pbMoney(m[1])); return; }
  const box = pbBox(), ago = Date.now() - p.sentAt;
  if (p.phase === "sent") {
    if (box && ago > PB_RETRY_MS) p.phase = "open";   // Whatnot did not take that click: the box is still up, so guard it again
    else if (!box && ago > PB_SENT_MS) {
      PB = null; clearInterval(pbTimer);
      toast("Whatnot did not say if the pre-bid went in. Check the listing in the Shop.", "bad", true); pbTell("unsure", p);
    }
    return;
  }
  p.misses = box ? 0 : p.misses + 1;
  if (box) { const stop = pbStop(p); if (stop) pbClose(stop); return; }
  if (p.misses < PB_MISSES) return;   // a redraw can hide the box for a moment
  if (p.sentAt) { p.phase = "sent"; return; }
  PB = null; clearInterval(pbTimer); readHide(); toast("Pre-bid box closed, nothing placed.", "wait"); pbTell("closed", p);   // his own Cancel
}
function pbPlaced(p, got) {
  PB = null; clearInterval(pbTimer); readHide();
  let st = null; try { st = readLot(); } catch (_) {}
  if (pbRunning(st)) { toast(`$${got} went in just as an auction started. It may be on this card or on the next one: check before you bid again.`, "bad", true); pbTell("unsure", p); return; }
  PB_SETS = PB_SETS.filter((s) => !(s.base === p.base && s.path === p.path));   // a raise replaces the one before it
  PB_SETS.push({ id: p.id, amt: got, name: p.name, cond: p.cond, base: p.base, path: p.path, last: st && st.ended && st.bids > 0 ? pbNorm(st.title) : "", n: pbNum(p.title), at: Date.now() }); pbSave();
  toast(`Pre-bid $${got} placed${p.name ? " for " + p.name : ""}. It works on the next lot from this listing.`, "ok");
  pbTell("set", p, { amount: got, base: p.base });
}
// Derek's own click on Confirm & bid: read the page once more before Whatnot sees it.
function pbGuard(e) {
  const t = e.target instanceof Element ? e.target : null; if (!t) return;
  const box = pbBox(); if (!box || !box.el.contains(t)) return;
  const p = PB, eat = () => { e.preventDefault(); e.stopImmediatePropagation(); };
  if (!p && !box.inp.dataset.cardcompPrebid) return;   // a box he opened himself on Whatnot
  if (e.type === "keydown") { if (e.key === "Enter" && t === box.inp) { eat(); toast("Press Confirm & bid with the mouse to place the pre-bid.", "wait", true); } return; }
  if (!box.ok.contains(t)) return;
  if (!p) { eat(); box.cancel.click(); toast("That pre-bid box was out of date. Closed it, nothing placed. Tap pre-bid again.", "bad", true); return; }
  if (p.phase === "sent") { eat(); return; }   // one click at a time
  const stop = pbStop(p); if (stop) { eat(); pbClose(stop); return; }
  if (!pbNames(box, p.base)) { eat(); pbClose("Whatnot's box is for another listing"); return; }
  const v = pbMoney(box.ok.textContent);
  if (v == null || v !== +box.inp.value.replace(/[^0-9.]/g, "")) { eat(); toast("The button and the box show different amounts. Nothing placed.", "bad", true); return; }
  if (v > p.amt && !(p.overV === v && Date.now() - p.overAt < PB_OVER_MS && Date.now() - p.overAt > 700)) {   // edited above the max: a second click on that same amount, not a double-click
    p.overAt = Date.now(); p.overV = v; eat();
    toast(`$${v} is over ${v > p.np ? "break-even ($" + p.np.toFixed(2) + ")" : "your max ($" + p.amt + ")"}. Press Confirm & bid again to place it anyway.`, "bad", true); return;
  }
  p.phase = "sent"; p.sentAt = Date.now();
}
window.addEventListener("click", pbGuard, true);
window.addEventListener("keydown", pbGuard, true);

// Every lot read (whatnot.js lotTick): a placed pre-bid goes to the first live lot of its listing. st.prebids = the ones
// still waiting on this stream, for CardComp's strip.
function pbLot(st, lot) {
  const here = PB_SETS.filter((s) => s.path === location.pathname && Date.now() - s.at < 24 * 3600e3);
  const on = pbRunning(st);
  if (PB_SETS.some((s) => !s.away && s.path !== location.pathname)) { PB_SETS.forEach((s) => { if (s.path !== location.pathname) s.away = true; }); pbSave(); }
  if (here.length && lot && on && st.title) {
    // lot.ended: a leftover "X won!" can end a lot as it starts; the lot sold before the pre-bid is never its lot
    const s = here.find((x) => pbSame(lot.title, x.base) && (!lot.ended || pbNorm(lot.title) !== x.last)), n = s && pbNum(lot.title);
    if (s) pbTold = lot;   // one message a lot
    if (s && s.away && (n == null || s.n == null || n < s.n || n > s.n + 1)) {   // lots went by unseen: it was probably used then
      PB_SETS = PB_SETS.filter((x) => x !== s); here.splice(here.indexOf(s), 1); pbSave();
      toast(`Your $${s.amt} pre-bid was probably used while you were away. Check your orders.`, "bad", true); pbTell("unsure", s);
    } else if (s) {
      PB_SETS = PB_SETS.filter((x) => x !== s); here.splice(here.indexOf(s), 1); pbSave();
      lot.prebid = s.amt; if (lot.placedMax == null) lot.placedMax = s.amt;
      const over = lot.start != null && lot.start > s.amt;
      toast(over ? `This lot is at $${lot.start} already, over your $${s.amt} pre-bid.` : `Your $${s.amt} pre-bid${s.name ? " for " + s.name : ""} is on this lot.`, over ? "bad" : "ok");
      pbTell("used", s, { lotStart: lot.startedAt });
    } else if (pbTold !== lot) { pbTold = lot; toast(`This lot is from another listing. Your $${here[0].amt} pre-bid still waits for "${here[0].base.slice(0, 40)}".`, "bad"); }
  }
  if (here.length) st.prebids = here.map((s) => ({ amount: s.amt, name: s.name, cond: s.cond }));
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== "cardcomp-prebid") return;
  if (pbBusy) { reply({ ok: false, why: "still opening" }); return; }
  pbBusy = true;
  pbOpen(msg).then(reply, (e) => reply({ ok: false, why: (e && e.message) || "failed" })).finally(() => { pbBusy = false; });
  return true;
});
