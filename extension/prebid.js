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
let PB_SET = null;    // a pre-bid Whatnot took and no lot has used yet: {amt, name, cond, base, path, at, told}
let pbBusy = false;
const PB_OPEN_MS = 90000, PB_OVER_MS = 5000, PB_SENT_MS = 12000;
const PB_CONFIRM = /^confirm\s*(?:&|and)\s*bid\b/i;

const pbNorm = (s) => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();
const pbBase = (title) => pbNorm(title).replace(/\s*#\s*\d+$/, "");   // "Singles L001 #119" -> "singles l001"
const pbMoney = (s) => { const m = /\$\s*([\d,]+(?:\.\d+)?)/.exec(s || ""); return m ? +m[1].replace(/,/g, "") : null; };
const pbCards = (p) => "$" + p.amt + (p.name ? " for " + p.name + (p.cond ? " " + p.cond : "") : "");

// An auction is on: anything that looks live counts, so a doubtful screen means no pre-bid.
function pbRunning(st) { return !!st && !st.ended && !st.waiting && !!(st.timer || st.next != null || st.lead || st.me); }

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
function pbTell(state, p, extra) { sendApp(Object.assign({ type: "cardcomp-prebid-state", state, amount: p.amt, name: p.name, cond: p.cond }, extra)); }
function pbClose(why, kind) {   // nothing was confirmed: shut the box and say why
  const p = PB; if (!p) return;
  PB = null; clearInterval(pbTimer); readHide();
  pbCancel();
  if (why) toast(why, kind || "wait");
  pbTell("closed", p);
}
// Why the open box must not be confirmed any more, else "".
function pbStop(p) {
  if (location.pathname !== p.path) return "you left that stream";
  if (Date.now() - p.at > PB_OPEN_MS) return "it was open too long, the card may have changed";
  let st = null; try { st = readLot(); } catch (_) {}
  if (!st) return "the lot could not be read";
  if (pbRunning(st)) return "the auction started, use the normal bid";
  if (!p.tile.el.isConnected || !p.tile.btn.isConnected) {   // Whatnot takes the button away while that listing is running
    const t = pbTiles(p.title); if (t.length === 1 && t[0].btn) p.tile = t[0]; else return "Whatnot took the pre-bid button away, the auction may have started";
  }
  return "";
}

async function pbOpen(msg) {
  const amt = Math.floor(Number(msg.amount) || 0), np = Number(msg.np);
  const no = (why, txt) => { toast("Pre-bid not entered: " + txt, "bad"); return { ok: false, why }; };
  if (!(amt >= 1)) return no("under $1", "the max is under $1.");
  if (!(isFinite(np) && np > 0) || amt > np) return no("no price", "no break-even price for this card.");
  if (PB) { pbClose(""); await waitFor(() => !pbBox(), 1000); }
  let st = null; try { st = readLot(); } catch (_) {}
  if (!st || !st.title) return no("no lot read", "the last lot's title could not be read.");
  if (st.giveawayScreen) return no("giveaway on", "a giveaway is on screen.");
  if (pbRunning(st)) return no("already running", "this auction is already running. Use the normal bid.");
  const tiles = pbTiles(st.title);
  if (!tiles.length) return no("open the Shop", `"${st.title.slice(0, 40)}" is not in the Shop list on this page. Open Shop, All.`);
  if (tiles.length > 1) return no("2 listings match", "two Shop listings have this name, so the right one is not certain.");
  if (!tiles[0].btn) return no("no pre-bid here", "Whatnot shows no Pre-bid button on this listing right now.");
  if (pbBox()) return no("box already open", "a pre-bid box is already open. Close it and tap again.");
  pending = null;   // an armed normal bid must never land in this box
  const p = { phase: "open", amt, np, name: String(msg.name || "").slice(0, 60), cond: String(msg.cond || "").slice(0, 8), title: st.title, base: pbBase(st.title), listing: tiles[0].name, tile: tiles[0], path: location.pathname, at: Date.now(), overAt: 0 };
  p.tile.btn.click();
  const box = await waitFor(pbBox, 2500);
  if (!box) return no("no box", "Whatnot did not open its pre-bid box.");
  p.inp = box.inp; PB = p;
  const bad = (why, txt) => { pbClose("Pre-bid not entered: " + txt, "bad"); return { ok: false, why }; };
  const txt = box.el.textContent.replace(/\s+/g, " ");
  if (!pbNorm(txt).includes(pbNorm(p.listing))) return bad("other listing", "Whatnot's box is for another listing.");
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
  p.inp = right.inp;
  const e = econ(msg); if (e) readShow(p.inp, e);
  toast(`Pre-bid $${amt}${mine != null ? ` (raises your $${mine})` : ""} filled in, not placed. It buys the NEXT lot from "${p.listing.slice(0, 40)}", whatever card that is, and can't be cancelled. Press Confirm & bid.`, "wait", true);
  clearInterval(pbTimer); pbTimer = setInterval(pbTick, 250);
  pbTell("open", p);
  return { ok: true, how: "prebid" };
}

let pbTimer = null;
function pbTick() {
  const p = PB; if (!p) { clearInterval(pbTimer); return; }
  if (p.phase === "open") {
    const box = pbBox();
    if (!box) { PB = null; clearInterval(pbTimer); readHide(); toast("Pre-bid box closed, nothing placed.", "wait"); pbTell("closed", p); return; }   // his own Cancel
    const stop = pbStop(p); if (stop) pbClose(`Pre-bid closed, nothing placed: ${stop}.`, "bad");
    return;
  }
  const m = /max bid of\s*(\$\s*[\d,]+(?:\.\d+)?)\s*submitted/i.exec(document.body.textContent || "");
  if (m) {
    PB = null; clearInterval(pbTimer);
    const got = pbMoney(m[1]);
    let st = null; try { st = readLot(); } catch (_) {}
    if (pbRunning(st)) { toast(`$${got} went in just as an auction started. It may be on this card or on the next one: check before you bid again.`, "bad", true); pbTell("unsure", p); return; }
    PB_SET = { amt: got, name: p.name, cond: p.cond, base: p.base, path: location.pathname, at: Date.now(), told: null };
    toast(`Pre-bid $${got} placed${p.name ? " for " + p.name : ""}. It works on the next lot from this listing.`, "ok");
    pbTell("set", p, { amount: got });
  } else if (Date.now() - p.sentAt > PB_SENT_MS) {
    PB = null; clearInterval(pbTimer);
    toast("Whatnot did not say if the pre-bid went in. Check the listing in the Shop.", "bad", true);
    pbTell("unsure", p);
  }
}
// Derek's own click on Confirm & bid: read the page once more before Whatnot sees it.
function pbGuard(e) {
  const p = PB; if (!p || p.phase !== "open") return;
  const t = e.target instanceof Element ? e.target : null; if (!t) return;
  const box = pbBox(); if (!box || !box.el.contains(t)) return;
  const eat = () => { e.preventDefault(); e.stopImmediatePropagation(); };
  if (e.type === "keydown") { if (e.key === "Enter" && t === box.inp) { eat(); toast("Press Confirm & bid with the mouse to place the pre-bid.", "wait", true); } return; }
  if (!box.ok.contains(t)) return;
  const stop = pbStop(p); if (stop) { eat(); pbClose(`Pre-bid closed, nothing placed: ${stop}.`, "bad"); return; }
  const v = pbMoney(box.ok.textContent);
  if (v == null || v !== +box.inp.value.replace(/[^0-9.]/g, "")) { eat(); toast("The button and the box show different amounts. Nothing placed.", "bad", true); return; }
  if (v > p.np && Date.now() - p.overAt > PB_OVER_MS) { p.overAt = Date.now(); eat(); toast(`$${v} is over break-even ($${p.np.toFixed(2)}). Press Confirm & bid again to place it anyway.`, "bad", true); return; }
  p.phase = "sent"; p.sentAt = Date.now(); readHide();
}
window.addEventListener("click", pbGuard, true);
window.addEventListener("keydown", pbGuard, true);

// Every lot read (whatnot.js lotTick): a placed pre-bid goes to the first lot of its listing.
function pbLot(st, lot) {
  const s = PB_SET; if (!s || !lot || lot.ended || !pbRunning(st)) return;
  if (location.pathname !== s.path || Date.now() - s.at > 24 * 3600e3) { PB_SET = null; return; }
  if (pbBase(lot.title) !== s.base) {
    if (s.told !== lot) { s.told = lot; toast(`This lot is from another listing. Your $${s.amt} pre-bid still waits for "${s.base.slice(0, 40)}".`, "bad"); }
    return;
  }
  PB_SET = null;
  if (lot.start != null && lot.start > s.amt) { toast(`This lot starts at $${lot.start}, over your $${s.amt} pre-bid, so Whatnot drops it.`, "bad"); pbTell("used", s, { dropped: true }); return; }
  lot.prebid = s.amt; if (lot.placedMax == null) lot.placedMax = s.amt;
  toast(`Your $${s.amt} pre-bid${s.name ? " for " + s.name : ""} is on this lot.`, "ok");
  pbTell("used", s, { lotStart: lot.startedAt });
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== "cardcomp-prebid") return;
  if (pbBusy) { reply({ ok: false, why: "still opening" }); return; }
  pbBusy = true;
  pbOpen(msg).then(reply, (e) => reply({ ok: false, why: (e && e.message) || "failed" })).finally(() => { pbBusy = false; });
  return true;
});
