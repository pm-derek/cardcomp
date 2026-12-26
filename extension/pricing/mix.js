/**
 * The strip under the top bar on Intake and Price update: your Live prices as % of market, a grid of who has the cheapest
 * Direct price by market price. Gold beside a number: where it would be after the price changes on screen, or, on Intake,
 * where the batch you are about to list (or listed last) sits. The line with the totals stays in sight. Display only: it changes no price and no button, and its one request is the same Live export
 * the page reads anyway. Every function swallows its own errors, so a problem here can never stop or alter a send.
 */
(() => {
  const URL_LIVE = "https://store.tcgplayer.com/Admin/Pricing/DownloadMyExportCSV?type=Pricing";
  const FEW = 3;   // under this many cards a number is shown faint: one card isn't a pattern
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const pctOf = (v) => Math.round(v * 100);
  const safe = (f) => (...a) => { try { return f(...a); } catch (_) { return undefined; } };
  const when = (t) => { const d = new Date(t), h = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); return d.toDateString() === new Date().toDateString() ? h : d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + ", " + h; };
  const okMix = (m) => m && m.v === 2 && m.cats && typeof m.cats === "object";   // v 2: the grid; an older copy is read again
  const TOP = "all|a5";
  const M = { live: null, last: null, next: {}, show: "", busy: false, note: "", open: true, items: null, foot: null };
  try { M.open = localStorage.getItem("mixOpen") !== "0"; } catch (_) { /* stays open */ }

  const box = el("section", "mix"); box.id = "mix"; box.setAttribute("aria-label", "Your prices against market");
  const nav = document.querySelector(".ccnav"); if (nav) nav.after(box); else document.body.prepend(box);

  function delta(a, b) {   // points against Live now
    const d = pctOf(a) - pctOf(b);
    return el("span", "d " + (d <= -3 ? "dn" : d >= 3 ? "up" : ""), d === 0 ? "same" : (d > 0 ? "▲" : "▼") + Math.abs(d));
  }
  /** What the gold numbers say now: { name, sub, mix, after }, or null. after = your Live listings with these changes in. */
  function second() {
    const nx = M.next[M.show];
    if (nx) return { name: "About to send", sub: nx.label, mix: nx, after: nx.items && M.items ? mixAfter(M.items, nx.items) : null, next: true };
    return M.last ? { name: "Last sent", sub: M.last.label + ", " + when(M.last.at), mix: M.last, after: null, quiet: M.last.kind !== "batch" } : null;
  }
  function cellEl(row, col, L, two) {
    const k = row[0] + "|" + col[0], c = L && L.cats[k], d = el("div", "mc" + (col[0] === "a5" ? " top" : "") + (c && c.n < FEW ? " few" : ""));
    const what = row[2] + ", " + col[2] + ". ";
    d.append(el("span", "v" + (c ? "" : " none"), c ? pctOf(c.pct) + "%" : "–"));
    d.title = what + (c ? c.n.toLocaleString("en-US") + " cards, " + c.q.toLocaleString("en-US") + " copies; the middle copy is priced at " + pctOf(c.pct) + "% of market" + (c.n < FEW ? " (too few cards to read much into)" : "") + "." : "No cards.");
    const g = two && !two.quiet && (two.after ? two.after : two.mix).cats[k];
    if (g && two.after) {
      if (!c || pctOf(g.pct) !== pctOf(c.pct)) { d.append(el("span", "g", "→ " + pctOf(g.pct) + "%")); d.title += " After this send: " + pctOf(g.pct) + "%."; }
    } else if (g && !two.mix.items) {   // changes with no Live read yet have nothing to be set against
      const x = el("span", "g" + (g.n < FEW ? " few" : ""), pctOf(g.pct) + "%"); if (c) x.append(" ", delta(g.pct, c.pct)); d.append(x);
      d.title += " " + two.sub + ": " + pctOf(g.pct) + "%, " + g.n + (g.n === 1 ? " card." : " cards.");
    }
    if (c) d.append(el("span", "s", c.n.toLocaleString("en-US")));
    return d;
  }
  const paint = safe(() => {
    const was = document.activeElement, had = box.contains(was) ? was.dataset.b : "", caret = had && was.tagName === "INPUT" ? was.selectionStart : -1;
    const L = okMix(M.live) ? M.live : null, two = second(), old = !!(L && M.last && L.at < M.last.at);
    const bar = el("div", "mt"); bar.append(el("span", "mk", "Your price as % of market"));
    const s = el("span", "ms"), t = L && L.cats[TOP]; s.append("Live now ", el("b", "", t ? pctOf(t.pct) + "%" : "–")); s.title = "Your Pokemon cards with a market price of $5 or more" + (L ? ", read " + when(L.at) : ""); bar.append(s);
    if (old) bar.append(el("span", "warn", "before your last send"));
    if (two) {
      const w = el("span", "mw " + (two.next ? "next" : "last")), m = two.mix.cats[TOP], af = two.after && two.after.cats[TOP]; w.append(two.name + " ", el("i", "", two.sub));
      if (af && t) w.append(" → ", el("b", "", pctOf(af.pct) + "%"));
      else if (m) { w.append(" ", el("b", "", pctOf(m.pct) + "%")); if (m.was != null) w.append(el("i", "", " " + (two.next ? "now " : "was ") + pctOf(m.was) + "%")); else if (t) w.append(" ", delta(m.pct, t.pct)); }
      w.title = af ? "Your $5+ cards after this send" : "The $5+ cards in it" + (two.mix.of > two.mix.n ? ". " + two.mix.n + " of " + two.mix.of + " counted: sold out cards, photo listings, other games and cards with no market price aren't." : "");
      bar.append(w);
    }
    const nt = el("span", "mn", M.busy ? "Reading your Live prices…" : M.note); nt.title = M.note; nt.setAttribute("role", "status"); bar.append(nt);
    const rf = el("button", "mb", "Refresh"); rf.type = "button"; rf.dataset.b = "r"; rf.disabled = M.busy; rf.title = "Read your Live prices again. Changes nothing."; rf.onclick = () => refresh();
    const tg = el("button", "mb", M.open ? "Hide" : "Show"); tg.type = "button"; tg.dataset.b = "t"; tg.setAttribute("aria-expanded", String(M.open));
    tg.onclick = () => { M.open = !M.open; try { localStorage.setItem("mixOpen", M.open ? "1" : "0"); } catch (_) { /* this visit only */ } paint(); };
    bar.append(rf, tg);
    const out = [bar];
    if (M.open) {
      const g = el("div", "mg"), hd = el("div", "mr mhd"); hd.append(el("div", "mh", "Typical card, with how many"));
      MIX_COLS.forEach(([k, label]) => hd.append(el("div", "mc" + (k === "a5" ? " top" : ""), label))); g.append(hd);
      MIX_ROWS.forEach((row) => { const e = el("div", "mr " + row[0]), h = el("div", "mh", row[1]); h.title = row[2]; e.append(h); MIX_COLS.forEach((c) => e.append(cellEl(row, c, L, two))); g.append(e); });
      if (M.foot && M.show === M.foot.key) { const f = M.foot.make(); if (f) g.append(f); }
      out.push(g);
    }
    box.replaceChildren(...out);
    if (had) { const b = box.querySelector("[data-b=" + had + "]"); if (b && !b.disabled) { b.focus({ preventScroll: true }); if (caret >= 0) b.setSelectionRange(caret, caret); } }
    // what the page scrolls to must land under the strip, whatever its height
    document.documentElement.style.scrollPaddingTop = (getComputedStyle(bar).position === "sticky" ? bar.offsetHeight : 0) + 64 + "px";
  });
  const keep = (o) => { try { chrome.storage.local.set(o); } catch (_) { /* this page only */ } };

  async function refresh() {
    if (M.busy) return;
    M.busy = true; M.note = ""; paint();
    try {
      const r = await fetch(URL_LIVE, { credentials: "include", cache: "no-store" });
      if (!r.ok) throw new Error("TCGplayer answered " + r.status);
      const ex = puExport(await r.text()); if (ex.why) throw new Error(ex.why);
      setLive(ex.rows);
    } catch (e) { M.note = "Couldn't read your Live prices: " + e.message; }
    M.busy = false; paint();
  }
  const setLive = safe((rows) => { M.items = mixRows(rows); M.live = Object.assign({ at: Date.now() }, mixOf(M.items)); M.note = ""; keep({ pcMix: M.live }); paint(); });

  self.MIX = {
    /** Live rows the page has just read. */
    live: setLive,
    /** What is on screen to be sent under this key (null = nothing). items as mixOf takes them. change: new prices for cards already
     *  Live, so the grid shows where your listings would be after them; without it they are new copies, shown beside Live. */
    next: safe((key, label, items, change) => { if (items && items.length) M.next[key] = Object.assign({ label, of: items.length, items: change ? items : null }, mixOf(items)); else delete M.next[key]; if (!M.show) M.show = key; paint(); }),
    /** Which key's row shows (Price update has one per tab). */
    show: safe((key) => { M.show = key; paint(); }),
    /** A row of the page's own under the grid, while this key shows. make() -> element. Call paint() when it changed. */
    foot: safe((key, make) => { M.foot = { key, make }; paint(); }),
    paint,
    /** These went Live: the row stays as "Last sent", also after a reload. A Put back (no items) clears the row it undid. */
    sent: safe((kind, label, items) => {
      if (!items.length) { if (!M.last || M.last.kind !== kind) return; M.last = null; } else M.last = Object.assign({ at: Date.now(), kind, label, of: items.length }, mixOf(items));
      M.items = null; keep({ pcMixSent: M.last }); paint();   // the rows in memory are from before it
      // TCGplayer's export lags a move by minutes: read it once more later, so "Live now" takes the send in
      setTimeout(() => { if (M.last && M.live && M.live.at < M.last.at + 60e3) refresh(); }, 180e3); }),
  };
  const take = safe((x) => { if (okMix(x.pcMix) && (!M.live || x.pcMix.at > M.live.at)) { M.live = x.pcMix; M.items = null; } if (okMix(x.pcMixSent) && (!M.last || x.pcMixSent.at > M.last.at)) M.last = x.pcMixSent; paint(); });
  paint();
  try {
    chrome.storage.local.get(["pcMix", "pcMixSent"], (x) => { take(x || {}); if (location.hash !== "#auto" && (!M.live || Date.now() - M.live.at > 3 * 3600e3 || (M.last && M.live.at < M.last.at))) refresh(); });
    chrome.storage.onChanged.addListener((c, area) => { if (area !== "local" || !(c.pcMix || c.pcMixSent)) return; if (c.pcMixSent && !c.pcMixSent.newValue) M.last = null; take({ pcMix: c.pcMix && c.pcMix.newValue, pcMixSent: c.pcMixSent && c.pcMixSent.newValue }); });
  } catch (_) { /* no storage: this page's own reads only */ }
})();
