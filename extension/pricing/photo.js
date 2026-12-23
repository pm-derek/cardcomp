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
  const S = { items: [], picks: {}, stale: true, at: 0, busy: false };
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
    S.items = []; S.picks = {}; $("tbl").hidden = true; $("apply").hidden = true; $("again").disabled = true; status("Reading your listings…");
    try {
      const tok = (await get(["ghToken"])).ghToken;
      if (!tok) throw new Error("no GitHub key saved on the Home page");
      const [live, pf, sf] = await Promise.all([readLive(), repoGet("photo-prices.json", tok), repoGet("photo-applied.json", tok)]);
      if (pf.why) throw new Error("the price list: " + pf.why);
      const prices = pf.none ? null : ptPrices(pf.j);
      if (!pf.none && !prices) throw new Error("the price list has a row that can't be right, so nothing is filled in");
      if (sf.why) throw new Error("your earlier prices: " + sf.why);
      S.items = ptItems(live, prices, ptSent(sf.j), Date.now()); S.at = Date.now();
      S.stale = !prices || Date.now() - Date.parse(prices.readAt) > PT.oldMs;
      const n = (s) => S.items.filter((i) => i.state === s).length;
      if (!S.items.length) status("No photo listing titled Chinese or Korean is in stock.", "warn");
      else if (!prices) status(S.items.length + " listings found. There's no price list yet: leave Chrome open about 10 minutes, then press Read again. You can still type prices.", "warn");
      else if (S.stale) status("The listings were last read " + when(prices.readAt) + ", too old to price from. Leave Chrome open about 10 minutes, then press Read again. You can still type prices.", "warn");
      else status("✓ " + S.items.length + " listings, prices read " + when(prices.readAt) + ": " + n("go") + " ready, " + n("look") + " need you, " + n("same") + " already right" + (n("none") ? ", " + n("none") + " not priced yet" : "") + ".", "ok");
      paint();
    } catch (e) { status("Stopped: " + e.message + ".", "err"); }
    $("again").disabled = false;
  }

  function paint() {
    const body = $("rows"); body.replaceChildren();
    for (const it of S.items) {
      const tr = el("tr"), k = S.picks[it.id] || {}, how = k.how || (it.state === "go" && !S.stale ? "list" : "keep");
      const c = el("td"); c.append(el("div", "nm", it.title.replace(/\*+/g, "").trim()), el("div", "dim", it.name + " · " + it.set));
      const canList = it.to != null && !S.stale && it.state !== "same", nw = how === "list" ? it.to : how === "mine" ? ptTyped(it, k.t).p : null;
      const nt = el("td", "n nw"); if (nw != null) nt.append(el("span", nw < it.cur ? "down" : "up", usd(nw))); else nt.append(el("span", "dim", "–"));
      const call = el("td", "call"), seg = el("div", "seg");
      const opt = (v, label, on) => { const l = el("label", on ? "on" : "", ""), i = el("input"); i.type = "radio"; i.name = "p" + it.id; i.checked = on; i.disabled = S.busy;
        i.onchange = () => { S.picks[it.id] = Object.assign({}, S.picks[it.id], { how: v }); paint(); }; l.append(i, document.createTextNode(label)); seg.append(l); };
      opt("keep", "Keep", how === "keep"); if (canList) opt("list", "List " + usd(it.to), how === "list"); opt("mine", "My price", how === "mine");
      if (how === "mine") {
        const inp = el("input", "mine"); inp.type = "text"; inp.inputMode = "decimal"; inp.value = k.t || ""; inp.placeholder = "0.00"; inp.disabled = S.busy; inp.setAttribute("aria-label", "Your price for " + it.name);
        inp.onchange = () => { S.picks[it.id] = { how: "mine", t: inp.value, sure: false }; paint(); }; seg.append(inp);
      }
      call.append(seg);
      if (how === "mine" && k.t) {
        const c1 = ptTyped(it, k.t);
        if (c1.why) call.append(el("span", "msg err", c1.why));
        else if (c1.far) { const l = el("label", "", ""), i = el("input"); i.type = "checkbox"; i.checked = !!k.sure; i.disabled = S.busy; i.onchange = () => { S.picks[it.id].sure = i.checked; paint(); }; l.append(i, document.createTextNode("yes, " + usd(c1.p) + " (today " + usd(it.cur) + ")")); call.append(l); }
      }
      const note = it.state === "none" ? "new here: not matched to TCGplayer's pages yet" : it.state === "same" ? "already at the list's price" : [it.base].concat(it.why).filter(Boolean).join(" · ");
      if (note) call.append(el("span", "msg " + (it.state === "look" ? "warn" : "dim"), note));
      tr.append(c, el("td", "n", String(it.qty)), el("td", "n", usd(it.cur)), nt, call); body.append(tr);
    }
    $("tbl").hidden = !S.items.length; $("apply").hidden = !S.items.length;
    const P = ptPlan(S.items, S.picks, S.stale), sum = (f) => P.send.reduce((t, s) => t + f(s) * s.qty, 0);
    $("plan").textContent = P.bad.length ? "Finish the price you're typing for " + P.bad.map((b) => b.name).slice(0, 3).join(", ") + "." : P.send.length
      ? "Sends " + P.send.length + " price" + (P.send.length === 1 ? "" : "s") + ": those copies go from " + usd(sum((s) => s.old)) + " to " + usd(sum((s) => s.nw)) + "." : "Nothing to send.";
    if (!S.busy) { $("go").disabled = !!P.bad.length || !P.send.length; paintUndo(); }
  }

  const undoGet = () => { try { return JSON.parse(localStorage.getItem("ptUndo") || "null"); } catch (_) { return null; } };
  function paintUndo() { const u = undoGet(); $("undo").hidden = !u || S.busy; if (u) $("undo").textContent = "Fill in the " + u.rows.length + " old prices from " + when(u.at); }
  $("undo").onclick = () => {   // fills them in as "My price": they go only with Apply, like any other
    const u = undoGet(); if (!u || S.busy) return;
    S.items.forEach((it) => { S.picks[it.id] = { how: "keep" }; });
    u.rows.forEach((r) => { S.picks[r[0]] = { how: "mine", t: Number(r[1]).toFixed(2), sure: true }; }); paint();
  };

  const log = (t, cls) => $("alog").append(el("li", cls || "", t));
  function lock(on) { S.busy = on; ["go", "again"].forEach((id) => { $(id).disabled = on; }); paint(); }
  window.addEventListener("beforeunload", (e) => { if (S.busy) { e.preventDefault(); e.returnValue = ""; } });

  $("go").onclick = () => {
    if (CD) { clearInterval(CD); CD = null; $("go").textContent = "Apply to TCGplayer"; lock(false); log("Cancelled. Nothing was sent."); return; }
    if (S.busy) return;
    const P = ptPlan(S.items, S.picks, S.stale); if (!P.send.length || P.bad.length) return;
    $("alog").replaceChildren();
    if (Date.now() - S.at > 30 * 60e3) { log("This page read your listings over 30 minutes ago. Press Read again first.", "warn"); return; }
    lock(true); $("go").disabled = false;
    let n = COUNTDOWN; const say = () => { $("go").textContent = "Sending in " + n + " s: tap to cancel"; }; say();
    CD = setInterval(() => { if (--n > 0) return say(); clearInterval(CD); CD = null; $("go").textContent = "Apply to TCGplayer"; $("go").disabled = true; run(P.send); }, 1000);
  };

  function pricingTab() {
    return new Promise((res, rej) => {
      chrome.tabs.create({ url: PRICING_URL, active: false }, (tab) => {
        if (!tab) return rej(new Error("couldn't open the Pricing page"));
        const stop = setTimeout(() => { chrome.tabs.onUpdated.removeListener(on); rej(new Error("the Pricing page didn't load in 60 s")); }, 60000);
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
  async function inPage(tabId, func, arg) {
    const out = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func, args: [arg] }), r = out && out[0] && out[0].result;
    if (!r) throw new Error("the Pricing page gave no answer");
    return r;
  }
  /** Reads Live until every one shows its new price, or the time is up. More copies than before stops everything. */
  async function settle(tabId, sent) {
    let c = { done: [], wait: sent, more: [], odd: [] };
    for (let i = 0; i < WAIT.tries; i++) {
      await sleep(i ? WAIT.every : Math.min(WAIT.every, 1500));
      const r = await inPage(tabId, ptTcgRead, {}); if (!r.ok) throw new Error(r.why);
      c = ptCheck(sent, r.items); if (c.more.length || !c.wait.length) break;
    }
    if (c.more.length) throw new Error("TCGplayer now shows MORE copies than before on " + c.more.map((s) => s.name + " (" + s.id + ")").join(", ") + ". Check the quantity there now");
    return c;
  }

  const run = (send) => navigator.locks.request("pu-apply", { ifAvailable: true }, async (lk) => {
    if (!lk) { log("Stopped: a Price update or Intake tab is sending right now. Nothing was sent.", "err"); lock(false); return; }
    let tabId = null; const sent = [];
    const at = new Date().toISOString();
    const keep = () => localStorage.setItem("ptUndo", JSON.stringify({ at, rows: sent.map((s) => [s.id, s.old, s.nw]) }));
    try {
      log("Opening the Pricing page in a background tab…"); tabId = await pricingTab();
      const r0 = await inPage(tabId, ptTcgRead, {}); if (!r0.ok) throw new Error(r0.why);
      const by = {}; r0.items.forEach((x) => { by[x.id] = x; });
      if (!send.some((s) => by[s.id])) throw new Error("TCGplayer's search shows none of these listings, so this page can't be sure what it would change");
      const one = async (s) => {
        s.qty = by[s.id] ? Math.min(s.qty, by[s.id].qty) : s.qty;
        const r = await inPage(tabId, ptTcgSave, { id: s.id, title: s.title, qty: s.qty, old: s.old, nw: s.nw });
        if (r.ok) { s.qty = r.qty; sent.push(s); keep(); return true; }
        if (r.skip) { log("Skipped " + s.name + ": " + r.why + ".", "warn"); return false; }
        if (r.sent) { sent.push(s); keep(); throw new Error(s.name + ": " + r.why + ". It may or may not have changed"); }
        throw new Error(s.name + ": " + r.why);
      };
      let i = 0; while (i < send.length && !(await one(send[i++])));
      if (!sent.length) throw new Error("every listing was skipped");
      log("Sent the first one: " + sent[0].name + " " + usd(sent[0].old) + " to " + usd(sent[0].nw) + ". Checking it on TCGplayer…");
      const c1 = await settle(tabId, sent);
      if (c1.odd.length) throw new Error(sent[0].name + " is gone or shows fewer copies right after the save. It may have just sold, or the save did something else: check it on TCGplayer before sending the rest");
      if (c1.wait.length) throw new Error("TCGplayer doesn't show the first price yet, so the rest wait. Press Read again in a few minutes: if " + sent[0].name + " shows " + usd(sent[0].nw) + ", Apply again for the rest");
      log("The first one is right: new price, same copies.", "ok");
      for (; i < send.length; i++) { await sleep(WAIT.gap); await one(send[i]); }
      if (sent.length > 1) {
        log("Sent " + sent.length + ". Checking them all on TCGplayer…");
        const c = await settle(tabId, sent);
        if (c.wait.length) log(c.wait.length + " not showing yet: " + c.wait.map((s) => s.name).join(", ") + ". Press Read again in a few minutes.", "warn");
        if (c.odd.length) log("Check on TCGplayer: " + c.odd.map((s) => s.name).join(", ") + " is gone or shows fewer copies (a sale, or a problem).", "warn");
        log((c.done.length ? "✓ " : "") + c.done.length + " of " + sent.length + " prices are live, no copies added.", c.done.length === sent.length ? "ok" : "");
      } else log("✓ Done: 1 price is live.", "ok");
    } catch (e) { log("Stopped: " + e.message + "." + (sent.length ? " Sent before that: " + sent.map((s) => s.name).join(", ") + "." : " Nothing was sent."), "err"); }
    if (tabId) { try { await inPage(tabId, ptTcgRead, { restore: true }); } catch (_) { /* only the remembered filter */ } chrome.tabs.remove(tabId, () => void chrome.runtime.lastError); }
    if (sent.length) { const why = await record(at, sent); if (why) log("The record of this run wasn't saved (" + why + "). Your prices are not affected.", "warn"); }
    S.at = 0; lock(false); $("go").disabled = true;   // the next Apply needs a fresh read
  });

  /** photo-applied.json in the private repo: what was sent, for the next price list. Returns why it failed, or "". */
  async function record(at, sent) {
    try {
      const tok = (await get(["ghToken"])).ghToken;
      for (let i = 0; i < 2; i++) {
        const g = await repoGet("photo-applied.json", tok); if (g.why) return g.why;
        const runs = (g.j && Array.isArray(g.j.runs) ? g.j.runs : []).concat([{ at, rows: sent.map((s) => [s.id, s.old, s.nw, s.how]) }]).slice(-200);
        const body = { message: "Photo listing prices sent", branch: "main", content: btoa(JSON.stringify({ v: 1, runs })) }; if (g.sha) body.sha = g.sha;
        const p = await fetch(REPO + "photo-applied.json", { method: "PUT", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" }, body: JSON.stringify(body) });
        if (p.ok) return ""; if (p.status !== 409 && p.status !== 422) return "GitHub " + p.status;
      }
      return "GitHub conflict";
    } catch (e) { return e.message; }
  }
  $("again").onclick = load;
  load();
})();
