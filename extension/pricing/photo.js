// CN / KR prices page (Derek, 2026-12-23: "I feel like we can automate that. I don't need to do that by hand"). Reads the Live export
// (his Seller Portal login) and the price list from the private repo, shows them, and on his Apply sends each price through
// photo-tcg.js in a background Pricing tab: one card, checked on Live, then the rest. Writes only from its own buttons, after a
// countdown, sharing the "pu-apply" lock with Price update and Intake. No message listener. Shown with textContent only.
(() => {
  const EXPORT_URL = "https://store.tcgplayer.com/Admin/Pricing/DownloadMyExportCSV?type=Pricing", PRICING_URL = "https://store.tcgplayer.com/admin/pricing";
  const REPO = "https://api.github.com/repos/pm-derek/cardcomp-data/contents/price-review/";
  const WAIT = window.__ptWait || { every: 6000, tries: 30, gap: 400 };   // Live can lag a save: up to 3 minutes
  const COUNTDOWN = window.__ptCount || 5;
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const usd = (v) => "$" + Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const get = (k) => new Promise((res) => chrome.storage.local.get(k, (x) => res(x || {})));
  const when = (iso) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const S = { items: [], picks: {}, stale: true, at: 0, busy: false, needRead: false, sending: false, tab: "", seen: [] };
  let CD = null;

  $("q1").onclick = () => { const on = $("h1").hidden; $("h1").hidden = !on; $("q1").setAttribute("aria-expanded", String(on)); };
  const status = (t, cls) => { $("status").className = cls || "dim"; $("status").textContent = t; };

  /** A file of the private repo: {j, sha} | {none:true} | {why}. */
  async function repoGet(file, tok) {
    const r = await fetch(REPO + file + "?ref=main", { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" }, cache: "no-store" });
    if (r.status === 404) return { none: true };
    if (!r.ok) return { why: "GitHub answered " + r.status };
    const o = await r.json();
    try { return { j: JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(String(o.content).replace(/\s/g, "")), (c) => c.charCodeAt(0)))), sha: o.sha }; } catch (_) { return { why: "the file can't be read" }; }
  }
  async function readLive() {
    const r = await fetch(EXPORT_URL, { credentials: "include", cache: "no-store" });
    if (!r.ok) throw new Error("couldn't read your Live listings (HTTP " + r.status + ")");
    const ex = puExport(await r.text()); if (ex.why) throw new Error("your Live listings: " + ex.why);
    return ex.rows;
  }

  async function load() {
    if (S.busy) return;
    S.needRead = false; S.items = []; S.picks = {}; S.tab = ""; S.seen = []; $("rows").replaceChildren(); $("tabs").hidden = $("cols").hidden = true; $("dock").hidden = !$("alog").childElementCount; $("again").classList.remove("next"); paintDock(); $("again").disabled = true; status("Reading your listings…");
    try {
      const tok = (await get(["ghToken"])).ghToken;
      if (!tok) throw new Error("no GitHub key saved on the Home page");
      // a run cut off by a closed tab: file its record first, so typed prices keep their protection
      const cut = await navigator.locks.request("pu-apply", { ifAvailable: true }, async (lk) => { let R = null; try { R = JSON.parse(localStorage.getItem("ptRun") || "null"); } catch (_) { /* unreadable */ }
        if (!lk || !R || !R.rows || !R.rows.length) return null; if (!(await record(R))) localStorage.removeItem("ptRun"); return R; });
      if (cut && !$("alog").childElementCount) log("The run from " + when(cut.at) + " didn't finish here. It had got to " + cut.rows[cut.rows.length - 1][4] + ", which may or may not have changed. The prices below are today's.", "warn");
      const [live, pf, sf] = await Promise.all([readLive(), repoGet("photo-prices.json", tok), repoGet("photo-applied.json", tok)]);
      if (pf.why) throw new Error("the price list: " + pf.why);
      if (pf.none && (await repoGet("photo-watch.json", tok)).none) throw new Error("your GitHub key can't read the private data. Check it on the Home page");
      const prices = pf.none ? null : ptPrices(pf.j);
      if (!pf.none && !prices) throw new Error("the price list has a row that can't be right, so nothing is filled in");
      if (sf.why) throw new Error("your earlier prices: " + sf.why);
      S.items = ptItems(live, prices, ptSent(sf.j), Date.now()); S.at = Date.now();
      S.stale = !prices || Date.now() - Date.parse(prices.readAt) > PT.oldMs;
      if (!S.items.length) status("No photo listing titled Chinese or Korean is in stock.", "warn");
      else if (!prices) status(S.items.length + " listings found. There's no price list yet: leave Chrome open about 10 minutes, then press Read again. You can still type prices.", "warn");
      else if (S.stale) status("The listings were last read " + when(prices.readAt) + ", too old to price from. Leave Chrome open about 10 minutes, then press Read again. You can still type prices.", "warn");
      else status(S.items.length + " listings. Prices from " + when(prices.readAt) + ".");
      // fresh prices: the last run's plain lines are done with, a warning or a stop stays until the next run
      [...$("alog").children].forEach((l) => { if (!/warn|err/.test(l.className)) l.remove(); });
      source(handOff()); paint();
    } catch (e) { status("Stopped: " + e.message + ".", "err"); }
    $("again").disabled = false;
  }

  /** Whose prices are filled in: his run of Dec 30 sent this page's own list when he meant his price plan. */
  function source(plan) {
    const a = el("a", "", plan ? "Open Pricing" : "Use your price plan instead"); a.href = "console.html";
    $("src").replaceChildren(plan ? "These prices come from your price plan. " : "These are this page's own suggestions, not your price plan. ", a); $("src").hidden = !S.items.length;
  }

  /** Which tab a card sits in. It stays there whatever he picks, so nothing jumps under the pointer. */
  const tabOf = (it) => (it.state === "go" && !S.stale ? "go" : it.state === "same" ? "same" : "look");
  const howOf = (it) => (S.picks[it.id] || {}).how || (it.state === "go" && !S.stale ? "list" : "keep");
  const label = (it) => ptTitle(it.title, it.name).name;
  const plural = (n, w) => n + " " + w + (n === 1 ? "" : "s");

  function paint() {
    const T = [["go", "Ready"], ["look", "Need you"], ["same", "No change"]], n = (t) => (t === "send" ? S.seen.length : S.items.filter((i) => tabOf(i) === t).length);
    if (S.tab === "send") T.push(["send", "Sending"]);
    if (!S.tab) S.tab = n("go") ? "go" : n("look") ? "look" : "same";
    $("tabs").replaceChildren(...T.map(([t, name]) => {
      const b = el("button", S.tab === t ? "on" : "", name); b.append(el("span", "ct" + (t === "look" && n(t) ? " todo" : ""), String(n(t))));
      b.setAttribute("aria-pressed", String(S.tab === t)); b.onclick = () => { S.tab = t; paint(); const f = $("tabs").querySelector(".on"); if (f) f.focus(); }; return b;
    }));
    const show = S.items.filter((i) => (S.tab === "send" ? S.seen.includes(i.id) : tabOf(i) === S.tab));
    $("rows").replaceChildren(...(show.length ? show.map(rowOf) : [el("p", "empty", S.tab === "go" ? "No price is ready to go." : S.tab === "look" ? "Nothing needs you." : "Nothing here.")]));
    $("tabs").hidden = $("dock").hidden = !S.items.length; $("cols").hidden = !show.length; $("rows").classList.toggle("old", S.needRead); paintDock();
  }

  /** One market number: what the cheapest other copy costs, what it has been selling for. */
  function figure(key, v, small) { const d = el("div", "fig" + (v == null ? " none" : ""), v == null ? "–" : usd(v)); d.dataset.k = key; d.append(el("small", "", small || "\u00a0")); return d; }
  /** The same number on both TCGplayer pages: large for the page his listing is on, small for the other. Each name opens that page. */
  function figures(key, pages, what, cond) {
    const [home, off] = pages, v = home[what], n = (g) => (what === "low" && g.low != null ? " · " + plural(g.sellers, "seller") : what === "rate" && g.rate != null && g.n === 1 ? " · 1 sale" : "");
    const at = (g) => { const a = el(g.pid ? "a" : "span", "", g.page); if (g.pid) { a.href = ptLink(g.pid, cond); a.target = "_blank"; a.rel = "noreferrer"; a.title = "Open its " + g.page + " page on TCGplayer"; } return a; };
    const d = el("div", "fig two" + (v == null ? " none" : "") + (what === "low" && v != null && home.sellers < 3 ? " thin" : ""), v == null ? "–" : usd(v)), s = el("small"); d.dataset.k = key;
    s.append(at(home), n(home)); d.append(s);
    if (off) { const o = el("small", "off"); o.append(at(off), " ", el("b", "", off[what] == null ? "–" : usd(off[what]))); if (n(off)) o.title = n(off).slice(3); d.append(o); }
    return d;
  }

  function rowOf(it) {
    const row = el("div", "row"), who = el("div", "who"), txt = el("div"), t = ptTitle(it.title, it.name), f = it.facts || {}, how = howOf(it), k = S.picks[it.id] || {};
    row.dataset.id = it.id;
    // the picture and the name open the card's TCGplayer page. Picture: his own photo, else TCGplayer's picture of the card, else the language
    const lang = it.lang === "ko" ? "KR" : "CN", url = ptLink(f.pid, it.cond), go = (e) => { if (url) { e.href = url; e.target = "_blank"; e.rel = "noreferrer"; e.title = "Open its photo listings on TCGplayer"; } return e; }, pic = go(el(url ? "a" : "span", "pic"));
    const pics = [it.photo, f.pid ? "https://tcgplayer-cdn.tcgplayer.com/product/" + f.pid + "_200w.jpg" : ""].filter(Boolean), im = el("img");
    const next = () => { const u = pics.shift(); if (u) im.src = u; else { im.remove(); pic.textContent = lang; } };
    if (url) pic.tabIndex = -1;   // the name is the same link
    im.loading = "lazy"; im.decoding = "async"; im.referrerPolicy = "no-referrer"; im.alt = ""; im.onerror = next; pic.append(im); next();
    const nm = el("div", "nm"); nm.append(go(el(url ? "a" : "span", "", t.name))); if (it.qty > 1) nm.append(el("span", "qty", "×" + it.qty));
    txt.append(nm, el("div", "on2", [lang + (t.cond ? " " + t.cond : ""), it.name, it.set].join(" · ")));
    const why = it.state === "none" ? ["New here: not matched to TCGplayer's pages yet"] : it.state === "same" ? [] : ptWhy(it.why), more = why.slice(1).concat(why.length && it.base ? [it.base] : []);
    if (why.length) {
      const d = el(more.length ? "details" : "div", "why" + (it.state === "look" ? "" : " calm")), cap = why[0][0].toUpperCase() + why[0].slice(1);
      if (more.length) { const s = el("summary", "", cap); s.append(el("i", "", "more")); const u = el("ul"); more.forEach((x) => u.append(el("li", "", x))); d.append(s, u); } else d.textContent = cap;
      txt.append(d);
    } else if (f.away && it.state === "go") txt.append(el("div", "why calm", "Nobody else lists one on your page, so this follows the other one"));
    else if (f.low == null && it.base) txt.append(el("div", "why calm", it.base));
    who.append(pic, txt);

    const call = el("div", "call"), seg = el("div", "seg"), say = el("div", "say");
    seg.setAttribute("role", "radiogroup"); seg.setAttribute("aria-label", "Price for " + t.name);
    const choose = (v) => { S.picks[it.id] = Object.assign({}, S.picks[it.id], { how: v, sure: false }); const nr = rowOf(it), was = row.querySelector("details"), now = nr.querySelector("details"); if (was && now) now.open = was.open; row.replaceWith(nr); paintDock(); const e = nr.querySelector(v === "mine" ? "input.mine" : "input[value=" + v + "]"); if (e) e.focus(); };
    const opt = (v, top, small) => { const on = how === v, l = el("label", v + (on ? " on" : "")), i = el("input"); i.type = "radio"; i.name = "p" + it.id; i.value = v; i.checked = on; i.disabled = S.busy || S.needRead;
      i.onchange = () => choose(v); l.append(i, document.createTextNode(top), el("small", "", small)); seg.append(l); };
    opt("keep", usd(it.cur), S.needRead ? "before" : "today");
    if (it.to != null && !S.stale && it.state !== "same") { const pc = Math.round((it.to / it.cur - 1) * 100); opt("list", usd(it.to), pc ? (pc > 0 ? "+" : "−") + Math.abs(pc) + "%" : "new"); }
    if (how !== "mine") opt("mine", "My price", "type it");
    else {
      const l = el("label", "on"), inp = el("input", "mine"); inp.type = "text"; inp.inputMode = "decimal"; inp.value = k.t || ""; inp.placeholder = "0.00"; inp.disabled = S.busy || S.needRead; inp.setAttribute("aria-label", "Your price for " + t.name);
      // typing never redraws the row, so the box keeps its place and a tap elsewhere is never lost
      inp.oninput = () => { S.picks[it.id] = { how: "mine", t: inp.value, sure: false }; check(false); paintDock(); }; inp.onchange = () => check(true);
      l.append(inp); seg.append(l);
    }
    // the yes a price over double or under half of today's needs, typed or suggested. Kept while the price is the same: leaving the
    // box must not swap the tick out from under the press that is on its way to it
    function check(done) {
      const p = S.picks[it.id] || {}, c = how === "list" ? { p: it.to, far: ptFar(it, it.to) } : p.how === "mine" && p.t ? ptTyped(it, p.t) : null, key = c && c.far ? String(c.p) : "";
      if (key && say.dataset.far === key) return;
      say.replaceChildren(); say.dataset.far = key; if (!c) return;
      if (c.why) { if (done) say.append(el("span", "err", c.why[0].toUpperCase() + c.why.slice(1))); }
      else if (c.far) { const l = el("label"), i = el("input"); i.type = "checkbox"; i.checked = !!p.sure; i.disabled = S.busy || S.needRead; i.onchange = () => { S.picks[it.id].sure = i.checked; paintDock(); }; l.append(i, document.createTextNode("Yes, " + usd(c.p) + ". That's " + (c.p > it.cur ? "over double" : "under half of") + " today's " + usd(it.cur))); say.append(l); }
    }
    if (how !== "keep") check(true); call.append(seg, say);
    const two = f.pages && f.pages.length ? f.pages : null;
    const lowest = two ? figures("Cheapest other", two, "low", it.cond) : figure("Cheapest other", f.low, f.sellers ? plural(f.sellers, "seller") : f.sellers === 0 ? "nobody else" : "");
    lowest.title = it.base; if (!two && f.sellers && f.sellers < 3) lowest.classList.add("thin");   // one or two sellers: a price that can move on you
    // no sale on either page: what the Japanese copy goes for, the only guide left
    const sold = two && two.some((g) => g.rate != null) ? figures("Recent sales", two, "rate", it.cond) : figure("Recent sales", f.rate, f.rate == null || f.rateFrom === "sales" ? "" : f.rateFrom);
    row.append(who, lowest, sold, call);
    return row;
  }

  function paintDock() {
    const P = ptPlan(S.items, S.picks, S.stale), sum = (f) => P.send.reduce((t, s) => t + f(s) * s.qty, 0), p = $("plan"); p.replaceChildren();
    $("again").classList.toggle("next", S.needRead && !S.busy);
    if (S.needRead) p.textContent = "The prices above are from before this run. Press Read again for today's.";
    else if (S.sending) p.textContent = "Sending. Keep this tab open.";
    else if (P.bad.length) p.textContent = "Finish or confirm the price for " + P.bad.slice(0, 3).map(label).join(", ") + (P.bad.length > 3 ? " and " + (P.bad.length - 3) + " more" : "") + ".";
    else if (!P.send.length) p.textContent = "Nothing to send.";
    else {
      p.append(el("b", "", usd(sum((s) => s.old)) + " → " + usd(sum((s) => s.nw))), " for " + plural(P.send.reduce((t, s) => t + s.qty, 0), "copy").replace("copys", "copies"));
      const b = el("button", "see", "See " + (P.send.length === 1 ? "it" : "all " + P.send.length)); b.onclick = () => { S.seen = P.send.map((s) => s.id); S.tab = "send"; paint(); scrollTo(0, 0); }; p.append(b);
    }
    if (!CD) $("go").textContent = S.sending ? "Sending…" : P.send.length && !S.needRead ? "Apply " + plural(P.send.length, "price") : "Apply";
    if (!S.busy) $("go").disabled = !!P.bad.length || !P.send.length || S.needRead; paintUndo(); paintFold();
  }

  const undoGet = () => { try { return JSON.parse(localStorage.getItem("ptUndo") || "null"); } catch (_) { return null; } };
  const undoRows = (u) => (u && Array.isArray(u.rows) ? u.rows.filter((r) => S.items.some((i) => i.id === r[0])) : []);
  const dayOf = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  function paintUndo() {
    const u = undoGet(), n = undoRows(u).length; $("undo").hidden = !n || S.busy || S.needRead;
    if (n) { $("undo").textContent = "Fill in old prices (" + dayOf(u.at) + ")"; $("undo").title = plural(n, "price") + " from before the run on " + when(u.at) + ". They go only when you press Apply."; }
  }
  /** The Chinese / Korean list from the Pricing page: filled in as "My price" and shown, sent only by Apply. One use, 30 minutes. */
  function handOff() {
    let p = null; try { p = JSON.parse(localStorage.getItem("ptPlan") || "null"); } catch (_) { /* unreadable */ }
    localStorage.removeItem("ptPlan"); if (!p || p.v !== 1 || !Array.isArray(p.rows) || !p.rows.length) return;
    if (!(Date.now() - p.at < 30 * 60e3) || p.at > Date.now() + 60e3) { log("The list from your Pricing page is over 30 minutes old, so it wasn't used. Make it again there.", "warn"); return; }
    const by = new Map(S.items.map((i) => [i.id, i])), ok = [], left = [];
    p.rows.forEach((r) => { const it = Array.isArray(r) ? by.get(r[0]) : null, t = it ? ptTyped(it, Number(r[2]).toFixed(2)) : {};
      if (it && Math.round(it.cur * 100) === Math.round(r[1] * 100) && t.p && !t.far && t.p < it.cur && t.p >= it.cur * (1 - PT.cut) - 0.011) ok.push([r[0], t.p]); else left.push(it ? label(it) : String(r && r[0])); });
    S.items.forEach((it) => { S.picks[it.id] = { how: "keep" }; });   // only what he ticked there goes
    ok.forEach(([id, t]) => { S.picks[id] = { how: "mine", t: t.toFixed(2) }; });
    if (ok.length) { S.seen = ok.map((r) => r[0]); S.tab = "send"; }
    log(plural(ok.length, "price") + " filled in from your Pricing page. " + (ok.length ? "Look them over, then press Apply." : "Nothing will be sent.") + (left.length ? " Left out, sold or repriced since: " + left.join(", ") + "." : ""), left.length ? "warn" : "");
    return ok.length > 0;
  }
  $("undo").onclick = () => {   // fills them in as "My price": they go only with Apply, like any other
    const u = undoGet(), rows = undoRows(u); if (!rows.length || S.busy || S.needRead) return;
    const fresh = Date.now() - Date.parse(u.at) < 864e5;   // an older set needs its far prices confirmed like any typed one
    S.items.forEach((it) => { S.picks[it.id] = { how: "keep" }; });
    rows.forEach((r) => { S.picks[r[0]] = { how: "mine", t: Number(r[1]).toFixed(2), sure: fresh }; });
    S.seen = rows.map((r) => r[0]); S.tab = "send"; paint();
  };

  // the bar folds to a small button and stays that way; it can't fold away a countdown's Cancel, and a run's end, a warning or a stop opens it
  function fold(on) { $("dock").classList.toggle("min", on); document.body.classList.toggle("ptmin", on); $("fold").setAttribute("aria-expanded", String(!on)); $("fold").title = on ? "Show the bar" : "Hide the bar"; $("fold").firstChild.textContent = on ? "Prices to send" : "Hide"; paintFold(); }
  function paintFold() { const n = ptPlan(S.items, S.picks, S.stale).send.length; $("foldn").textContent = $("dock").classList.contains("min") && n && !S.needRead ? String(n) : ""; }
  $("fold").onclick = () => { if (CD) return; const on = !$("dock").classList.contains("min"); fold(on); $("fold").focus(); };
  const log = (t, cls) => { if (/warn|err/.test(cls || "")) fold(false); $("dock").hidden = false; $("alog").append(el("li", cls || "", t)); $("alog").scrollTop = 1e6; };
  const OLD = 30 * 60e3, tooOld = () => Date.now() - S.at > OLD;
  function lock(on) { S.busy = on; fold(false); if (!on) S.sending = false; ["go", "again"].forEach((id) => { $(id).disabled = on; }); paint(); }
  window.addEventListener("beforeunload", (e) => { if (S.busy) { e.preventDefault(); e.returnValue = ""; } });

  $("go").onclick = () => {
    if (CD) { clearInterval(CD); CD = null; $("go").classList.remove("wait"); lock(false); log("Cancelled. Nothing was sent."); return; }
    if (S.busy || S.needRead) return;
    const P = ptPlan(S.items, S.picks, S.stale); if (!P.send.length || P.bad.length) return;
    $("alog").replaceChildren();
    if (tooOld()) { log("This page read your listings over 30 minutes ago. Press Read again first. Nothing was sent.", "warn"); return; }
    P.send.sort((a, b) => a.old * a.qty - b.old * b.qty);   // the one checked first is the smallest one
    lock(true); $("go").disabled = false;
    let n = COUNTDOWN; const say = () => { $("go").textContent = "Sending in " + n + ". Cancel"; }; $("go").classList.add("wait"); say();
    CD = setInterval(() => { if (--n > 0) return say(); clearInterval(CD); CD = null; $("go").classList.remove("wait"); $("go").textContent = "Sending…"; $("go").disabled = true; S.sending = true; run(P.send); }, 1000);
  };

  function pricingTab() {
    return new Promise((res, rej) => {
      chrome.tabs.create({ url: PRICING_URL, active: false }, (tab) => {
        if (!tab) return rej(new Error("couldn't open the Pricing page"));
        if (chrome.tabs.update) chrome.tabs.update(tab.id, { autoDiscardable: false }, () => void chrome.runtime.lastError);   // Chrome puts quiet tabs to sleep to save memory: not this one
        const stop = setTimeout(() => { chrome.tabs.onUpdated.removeListener(on); chrome.tabs.remove(tab.id, () => void chrome.runtime.lastError); rej(new Error("the Pricing page didn't load in 60 s")); }, 60000);
        function on(id, info, t) {
          if (id !== tab.id || info.status !== "complete") return;
          chrome.tabs.onUpdated.removeListener(on); clearTimeout(stop);
          if (!/^https:\/\/store\.tcgplayer\.com\/admin\/pricing\/?(\?|#|$)/i.test(t.url || "")) { chrome.tabs.remove(tab.id); return rej(new Error("the Pricing page asked for a sign-in")); }
          setTimeout(() => res(tab.id), 1500);
        }
        chrome.tabs.onUpdated.addListener(on);
      });
    });
  }
  /** Throws .lost when the tab itself is gone, asleep or was reloaded, with Chrome's own reason (Derek's stopped run, 2026-12-30, hid it). */
  async function inPage(tabId, func, arg) {
    let r = null, why = "the page was reloaded or left";
    let stop = 0; const late = new Promise((_, rej) => { stop = setTimeout(() => rej(new Error("no answer in 5 minutes")), 300000); });
    try { const out = await Promise.race([chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func, args: [arg] }), late]); r = out && out[0] && out[0].result; } catch (e) { why = String((e && e.message) || e).slice(0, 120).replace(/\.$/, ""); } finally { clearTimeout(stop); }
    if (!r) throw Object.assign(new Error("the Pricing tab gave no answer (" + why + ")"), { lost: true });
    return r;
  }
  /** Reads Live until every one shows its new price, or the time is up. More copies than before stops everything. */
  async function settle(read, sent) {
    let c = { done: [], wait: sent, more: [], odd: [] };
    for (let i = 0; i < WAIT.tries; i++) {
      await sleep(i ? WAIT.every : Math.min(WAIT.every, 1500));
      const r = await read(); if (!r.ok) throw new Error(r.why);
      c = ptCheck(sent, r.items); if (c.more.length || !c.wait.length) break;
    }
    if (c.more.length) throw new Error("TCGplayer now shows MORE copies than before on " + c.more.map((s) => s.name + " (" + s.id + ")").join(", ") + ". Check the quantity there now");
    return c;
  }

  const run = (send) => navigator.locks.request("pu-apply", { ifAvailable: true }, async (lk) => {
    if (!lk) { log("Stopped: a Price update or Intake tab is sending right now. Nothing was sent.", "err"); lock(false); return; }
    let tabId = null, maybe = null, firstOk = false, checked = false, lost = 0; const sent = [], skipped = [], unsure = [], at = new Date().toISOString();
    // written BEFORE each save, so a closed tab or a lost answer still leaves the old price and the record behind (ptRun, ptUndo)
    const keep = (extra) => { const l = sent.concat(unsure, extra || []);
      localStorage.setItem("ptRun", JSON.stringify({ at, rows: l.map((s) => [s.id, s.old, s.nw, s.how, s.name]) }));
      if (l.length) localStorage.setItem("ptUndo", JSON.stringify({ at, rows: l.map((s) => [s.id, s.old, s.nw]) })); };
    const before = localStorage.getItem("ptUndo");
    const unkeep = () => { keep(); if (!sent.length && !unsure.length) { if (before) localStorage.setItem("ptUndo", before); else localStorage.removeItem("ptUndo"); } };
    /** The tab went away: a new one, twice a run at most. Only a read ever runs again by itself, never a save. */
    const reopen = async (e) => {
      if (!e.lost || ++lost > 2) throw e;
      log("The background Pricing tab went away: " + e.message + ". Opening a new one…", "warn");
      const old = tabId; tabId = null; if (old) try { chrome.tabs.remove(old, () => void chrome.runtime.lastError); } catch (_) { /* already closed */ }
      tabId = await pricingTab();
    };
    const read = async () => { for (;;) { try { return await inPage(tabId, ptTcgRead, {}); } catch (e) { await reopen(e); } } };
    const finalCheck = async () => {
      const c = await settle(read, sent); checked = true;
      if (c.wait.length) log("Not showing yet: " + c.wait.map((s) => s.name).join(", ") + ". Press Read again in a few minutes.", "warn");
      if (c.odd.length) log("Check on TCGplayer: " + c.odd.map((s) => s.name).join(", ") + " is gone or shows fewer copies (a sale, or a problem).", "warn");
      log((c.done.length ? "✓ " : "") + c.done.length + " of " + sent.length + (sent.length === 1 ? " price is" : " prices are") + " live, with the same copies as just before each save.", c.done.length === sent.length ? "ok" : "");
    };
    try {
      if (tooOld()) throw new Error("this page read your listings over 30 minutes ago");
      log("Opening the Pricing page in a background tab…"); tabId = await pricingTab();
      const r0 = await read(); if (!r0.ok) throw new Error(r0.why);
      const by = {}; r0.items.forEach((x) => { by[x.id] = x; });
      if (!send.some((s) => by[s.id])) throw new Error("TCGplayer's search shows none of these listings, so this page can't be sure what it would change");
      const one = async (s) => {
        if (tooOld()) throw new Error("this took over 30 minutes (did the computer sleep?)");
        if (by[s.id]) s.qty = Math.min(s.qty, by[s.id].qty);
        keep(s); let r;
        try { r = await inPage(tabId, ptTcgSave, { id: s.id, title: s.title, qty: s.qty, old: s.old, nw: s.nw }); } catch (e) {
          // the save may or may not have reached TCGplayer: only what Live shows now decides, and it is not sent a second time
          maybe = s; await reopen(e); const c = await settle(read, [s]);
          if (c.odd.length) throw new Error(s.name + " is gone or shows fewer copies after the tab went away");
          if (c.done.length) { maybe = null; sent.push(s); log(s.name + " did go through: " + usd(s.nw) + ".", "ok"); return true; }
          const now = await read(); if (!now.ok) throw new Error(now.why);
          const x = now.items.find((y) => y.id === s.id), is = (p) => !!x && Math.round(x.price * 100) === Math.round(p * 100);
          if (is(s.nw)) { maybe = null; sent.push(s); log(s.name + " did go through: " + usd(s.nw) + ".", "ok"); return true; }
          if (!is(s.old)) throw new Error(s.name + " shows a price this page didn't expect");
          maybe = null; unsure.push(s); keep(); log(s.name + " still shows " + usd(s.old) + ", so it was left alone. Going on with the rest.", "warn"); return false;
        }
        if (r.ok) { s.qty = r.qty; sent.push(s); return true; }
        if (r.sent) { maybe = s; throw new Error(r.why + " on " + s.name); }
        unkeep();
        if (r.skip) { skipped.push(s); log("Skipped " + s.name + ": " + r.why + ".", "warn"); return false; }
        throw new Error(s.name + ": " + r.why);
      };
      let i = 0; while (i < send.length && !(await one(send[i++])));
      if (!sent.length) throw new Error(unsure.length ? "no price went through" : "every listing was skipped");
      const f = sent[0];
      log("Sent the first one: " + f.name + " " + usd(f.old) + " to " + usd(f.nw) + ". Checking it on TCGplayer…");
      const c1 = await settle(read, sent); checked = true;
      if (c1.odd.length) throw new Error(f.name + " is gone or shows fewer copies right after the save. It may have just sold, or the save did something else: check it on TCGplayer before sending the rest");
      if (c1.wait.length) throw new Error("TCGplayer doesn't show the first price yet, so the rest wait. Press Read again in a few minutes: if " + f.name + " shows " + usd(f.nw) + ", Apply again for the rest");
      firstOk = true; log("The first one is right: new price, same copies.", "ok");
      for (; i < send.length; i++) { await sleep(WAIT.gap); checked = false; await one(send[i]); }
      if (sent.length > 1) { log("Sent " + sent.length + ". Checking them all on TCGplayer…"); await finalCheck(); } else log("✓ Done: 1 price is live.", "ok");
      log("If one of these cards sold in the last few minutes, check that TCGplayer took that copy off.", "dim");
    } catch (e) {
      const left = send.filter((s) => sent.indexOf(s) < 0 && skipped.indexOf(s) < 0 && unsure.indexOf(s) < 0 && s !== maybe);
      log("Stopped: " + e.message + "." + (maybe ? " " + maybe.name + " may or may not have changed (" + usd(maybe.old) + " to " + usd(maybe.nw) + "): look at it on TCGplayer." : "") +
        (sent.length ? " Sent: " + sent.map((s) => s.name).join(", ") + "." : maybe || unsure.length ? "" : " Nothing was sent.") + (left.length && (sent.length || maybe) ? " Not sent: " + left.map((s) => s.name).join(", ") + "." : ""), "err");
      if (firstOk && !checked && (tabId || lost < 2)) { try { await finalCheck(); } catch (_) { log("The ones sent couldn't be checked: press Read again to see their prices.", "warn"); } }
    }
    if (unsure.length && tabId) {   // one last look: a late save counts as sent, one that never came leaves no record
      try { const r = await inPage(tabId, ptTcgRead, {}); if (r.ok) for (const s of unsure.splice(0, unsure.length)) {
        const x = r.items.find((y) => y.id === s.id), p = x ? Math.round(x.price * 100) : 0;
        if (p === Math.round(s.nw * 100)) { sent.push(s); log(s.name + " went through after all: " + usd(s.nw) + ".", "warn"); }
        else if (p === Math.round(s.old * 100)) log("Not changed: " + s.name + ", still " + usd(s.old) + ". Apply it again if you want it.", "warn");
        else { unsure.push(s); log("Check " + s.name + " on TCGplayer: it shows neither price.", "warn"); }
      } } catch (_) { log("Check " + unsure.map((s) => s.name).join(", ") + " on TCGplayer.", "warn"); }
    }
    if (tabId) { try { await inPage(tabId, ptTcgRead, { restore: true }); } catch (_) { /* only the remembered filter */ } try { chrome.tabs.remove(tabId, () => void chrome.runtime.lastError); } catch (_) { /* already closed */ } }
    S.needRead = S.needRead || lost > 0; if (!sent.length && !maybe && !unsure.length) unkeep();
    if (sent.length || maybe || unsure.length) {
      keep(maybe); const why = await record(JSON.parse(localStorage.getItem("ptRun")));
      if (why) log("The record of this run wasn't saved (" + why + "). It is tried again next time you open this page. Your prices are not affected.", "warn"); else localStorage.removeItem("ptRun");
      S.needRead = true;
    } else localStorage.removeItem("ptRun");
    lock(false);
  });

  /** photo-applied.json in the private repo: what was sent, for the next price list. Returns why it failed, or "". */
  async function record(R) {
    try {
      const tok = (await get(["ghToken"])).ghToken;
      for (let i = 0; i < 2; i++) {
        const g = await repoGet("photo-applied.json", tok); if (g.why) return g.why;
        const runs = (g.j && Array.isArray(g.j.runs) ? g.j.runs : []).filter((x) => x.at !== R.at).concat([{ at: R.at, rows: R.rows.map((r) => r.slice(0, 4)) }]).slice(-200);
        const body = { message: "Photo listing prices sent", branch: "main", content: btoa(JSON.stringify({ v: 1, runs })) }; if (g.sha) body.sha = g.sha;
        const p = await fetch(REPO + "photo-applied.json", { method: "PUT", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" }, body: JSON.stringify(body) });
        if (p.ok) return ""; if (p.status !== 409 && p.status !== 422) return "GitHub " + p.status;
      }
      return "GitHub conflict";
    } catch (e) { return e.message; }
  }
  if (window.ResizeObserver) new ResizeObserver(() => { document.getElementById("pt").style.paddingBottom = $("dock").offsetHeight + 40 + "px"; }).observe($("dock"));
  $("again").onclick = load;
  load();
})();
