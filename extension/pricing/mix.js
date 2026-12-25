/**
 * The strip under the top bar on Intake and Price update: "Live now" by kind of card, and under it what you are about to
 * send, or what you sent last. Display only: it changes no price and no button, and its one request is the same Live export
 * the page reads anyway. Every function swallows its own errors, so a problem here can never stop or alter a send.
 */
(() => {
  const URL_LIVE = "https://store.tcgplayer.com/Admin/Pricing/DownloadMyExportCSV?type=Pricing";
  const FEW = 3;   // under this many cards a number is shown faint: one card isn't a pattern
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const pctOf = (v) => Math.round(v * 100);
  const safe = (f) => (...a) => { try { return f(...a); } catch (_) { return undefined; } };
  const when = (t) => { const d = new Date(t), h = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); return d.toDateString() === new Date().toDateString() ? h : d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + ", " + h; };
  const okMix = (m) => m && m.cats && typeof m.cats === "object";
  const M = { live: null, last: null, next: {}, show: "", busy: false, note: "", open: true };
  try { M.open = localStorage.getItem("mixOpen") !== "0"; } catch (_) { /* stays open */ }

  const box = el("section", "mix"); box.id = "mix"; box.setAttribute("aria-label", "Your prices against market");
  const nav = document.querySelector(".ccnav"); if (nav) nav.after(box); else document.body.prepend(box);

  function delta(a, b) {   // points against Live now
    const d = pctOf(a) - pctOf(b);
    return el("span", "d " + (d <= -3 ? "dn" : d >= 3 ? "up" : ""), d === 0 ? "same" : (d > 0 ? "▲" : "▼") + Math.abs(d));
  }
  function rowEl(cls, name, sub, mix, live, warn) {
    if (mix && mix.of > mix.n) sub += " · " + mix.n.toLocaleString("en-US") + " counted";
    const r = el("div", "mr " + cls), h = el("div", "mh"); h.append(el("b", "", name), el("span", warn ? "warn" : "", sub)); h.title = sub + (mix && mix.of > mix.n ? ". Sold out cards, photo listings, other games and cards with no market price aren't counted." : ""); r.append(h);
    MIX_CATS.forEach(([k, label, what]) => {
      const c = mix && mix.cats[k], d = el("div", "mc" + (k === "all" ? " top" : "") + (c && c.n < FEW ? " few" : ""));
      if (!c) { d.append(el("span", "v none", "–")); d.title = label + ": no cards"; r.append(d); return; }
      const v = el("div", "vl"); v.append(el("span", "v", pctOf(c.pct) + "%"));
      const L = live && live.cats[k]; if (L) v.append(delta(c.pct, L.pct));
      d.append(v, el("span", "s", c.was != null ? (cls === "last" ? "was " : "now ") + pctOf(c.was) + "%" : c.n.toLocaleString("en-US") + (c.n === 1 ? " card" : " cards")));
      d.title = what + ". " + c.n.toLocaleString("en-US") + " cards, " + c.q.toLocaleString("en-US") + " copies; the middle copy is priced at " + pctOf(c.pct) + "% of market" + (c.n < FEW ? " (too few cards to read much into)" : "") + ".";
      r.append(d);
    });
    return r;
  }
  const paint = safe(() => {
    const had = box.contains(document.activeElement) ? document.activeElement.dataset.b : "";
    const two = M.next[M.show] || M.last, isNext = !!M.next[M.show], L = okMix(M.live) ? M.live : null, old = !!(L && M.last && L.at < M.last.at);
    const name = two ? (isNext ? "About to send" : "Last sent") : "", sub = two ? two.label + (isNext ? "" : " · " + when(two.at)) : "";
    const bar = el("div", "mt"); bar.append(el("span", "mk", "Your price as % of market"));
    if (!M.open) {
      const s = el("span", "ms"); s.append("Live now ", el("b", "", L && L.cats.all ? pctOf(L.cats.all.pct) + "%" : "–"));
      if (two && two.cats.all) { s.append(" · " + name.toLowerCase() + " ", el("b", "", pctOf(two.cats.all.pct) + "%"), " "); if (L && L.cats.all) s.append(delta(two.cats.all.pct, L.cats.all.pct)); }
      s.title = "Pokemon cards with a market price of $5 or more"; bar.append(s);
    }
    const nt = el("span", "mn", M.busy ? "Reading your Live prices…" : M.note); nt.title = M.note; nt.setAttribute("role", "status"); bar.append(nt);
    const rf = el("button", "mb", "Refresh"); rf.type = "button"; rf.dataset.b = "r"; rf.disabled = M.busy; rf.title = "Read your Live prices again. Changes nothing."; rf.onclick = () => refresh();
    const tg = el("button", "mb", M.open ? "Hide" : "Show"); tg.type = "button"; tg.dataset.b = "t"; tg.setAttribute("aria-expanded", String(M.open));
    tg.onclick = () => { M.open = !M.open; try { localStorage.setItem("mixOpen", M.open ? "1" : "0"); } catch (_) { /* this visit only */ } paint(); };
    bar.append(rf, tg);
    const out = [bar];
    if (M.open) {
      const g = el("div", "mg"), hd = el("div", "mr mhd"); hd.append(el("div", "mh"));
      MIX_CATS.forEach(([k, label]) => hd.append(el("div", "mc" + (k === "all" ? " top" : ""), label)));
      g.append(hd, rowEl("now", "Live now", L ? (old ? "before your last send" : "read " + when(L.at)) : "not read yet", L, null, old));
      if (two) g.append(rowEl(isNext ? "next" : "last", name, sub, two, L));
      out.push(g);
    }
    box.replaceChildren(...out);
    if (had) { const b = box.querySelector("[data-b=" + had + "]"); if (b && !b.disabled) b.focus({ preventScroll: true }); }
    // what the page scrolls to must land under the strip, whatever its height
    document.documentElement.style.scrollPaddingTop = (getComputedStyle(box).position === "sticky" ? box.offsetHeight : 0) + 64 + "px";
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
  const setLive = safe((rows) => { M.live = Object.assign({ at: Date.now() }, mixOf(mixRows(rows))); M.note = ""; keep({ pcMix: M.live }); paint(); });

  self.MIX = {
    /** Live rows the page has just read. */
    live: setLive,
    /** What is on screen to be sent under this key (null = nothing). items as mixOf takes them. */
    next: safe((key, label, items) => { if (items && items.length) M.next[key] = Object.assign({ label, of: items.length }, mixOf(items)); else delete M.next[key]; if (!M.show) M.show = key; paint(); }),
    /** Which key's row shows (Price update has one per tab). */
    show: safe((key) => { M.show = key; paint(); }),
    /** These went Live: the row stays as "Last sent", also after a reload. A Put back (no items) clears the row it undid. */
    sent: safe((kind, label, items) => {
      if (!items.length) { if (!M.last || M.last.kind !== kind) return; M.last = null; } else M.last = Object.assign({ at: Date.now(), kind, label, of: items.length }, mixOf(items));
      keep({ pcMixSent: M.last }); paint();
      // TCGplayer's export lags a move by minutes: read it once more later, so "Live now" takes the send in
      setTimeout(() => { if (M.last && M.live && M.live.at < M.last.at + 60e3) refresh(); }, 180e3); }),
  };
  const take = safe((x) => { if (okMix(x.pcMix) && (!M.live || x.pcMix.at > M.live.at)) M.live = x.pcMix; if (okMix(x.pcMixSent) && (!M.last || x.pcMixSent.at > M.last.at)) M.last = x.pcMixSent; paint(); });
  paint();
  try {
    chrome.storage.local.get(["pcMix", "pcMixSent"], (x) => { take(x || {}); if (location.hash !== "#auto" && (!M.live || Date.now() - M.live.at > 3 * 3600e3 || (M.last && M.live.at < M.last.at))) refresh(); });
    chrome.storage.onChanged.addListener((c, area) => { if (area !== "local" || !(c.pcMix || c.pcMixSent)) return; if (c.pcMixSent && !c.pcMixSent.newValue) M.last = null; take({ pcMix: c.pcMix && c.pcMix.newValue, pcMixSent: c.pcMixSent && c.pcMixSent.newValue }); });
  } catch (_) { /* no storage: this page's own reads only */ }
})();
