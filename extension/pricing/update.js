// Price update page (phase 1: propose only). Runs in the extension page itself, not the background worker: a Pull Sheet run
// can take minutes and a page keeps waiting where a worker may be stopped. Two reads, no writes to TCGplayer:
//  1. the Live pricing export, with your Seller Portal login (the same download as the 3-hourly price check)
//  2. your Pull Sheet's web app (deployed "Only myself", plus the key), which prices it and answers per card.
// Shown with textContent only. The upload file is built here from the export and the sheet's prices.
// Phase 2 (below, "Apply to TCGplayer") writes: only from its buttons here, after a countdown, through update-tcg.js.
(() => {
  const EXPORT_URL = "https://store.tcgplayer.com/Admin/Pricing/DownloadMyExportCSV?type=Pricing";
  const STALE_MS = 2 * 3600e3;
  const ROWS_SHOWN = 400;
  const $ = (id) => document.getElementById(id);
  const get = (k) => new Promise((res) => chrome.storage.local.get(k, (x) => res(x || {})));
  const set = (o) => new Promise((res) => chrome.storage.local.set(o, res));
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const usd = (v) => v == null ? "–" : (v < 0 ? "-$" : "$") + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sgn = (v) => v == null ? "–" : (v > 0 ? "+" : v < 0 ? "-" : "") + "$" + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const usd0 = (v) => (v < 0 ? "-$" : "$") + Math.round(Math.abs(v)).toLocaleString("en-US");
  const when = (iso) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  let S = { curve: null, cv: null, filter: "changes", last: null, tick: {}, mine: {}, open: {}, appr: null, noRev: false, noCv: false, busy: false };
  // your calls on held cards and your prices, kept with the price update they belong to (lost on the next Read Live)
  const pickSave = () => { try { if (S.last) localStorage.setItem("puPick", JSON.stringify({ at: S.last.at, tick: S.tick, mine: S.mine })); } catch (_) { /* shown until the tab closes */ } };
  const pickLoad = () => {
    S.tick = {}; S.mine = {}; S.open = {};
    try { const k = JSON.parse(localStorage.getItem("puPick") || "null"); if (k && S.last && k.at === S.last.at) { S.tick = k.tick || {}; S.mine = k.mine || {}; } } catch (_) { /* none */ }
  };
  /** {sku: price} of your prices that count: valid, and confirmed when far from market. */
  function mineMap(items) {
    const by = {}, out = {}; items.forEach((i) => { by[i.sku] = i; });
    for (const sku of Object.keys(S.mine)) {
      const it = by[sku], m = S.mine[sku]; if (!it || !m) continue;
      const c = puMineCheck(it, m.t); if (c.p != null && (!c.far || m.sure)) out[sku] = c.p;
    }
    return out;
  }

  // Prices you approved in a review with Claude: read from your private repo (read only, the log's GitHub key) and filled in as
  // "my price", so they pass the same checks and go only with your Apply. No answer: the last copy read here, and it says so.
  const APPROVED_URL = "https://api.github.com/repos/pm-derek/cardcomp-data/contents/price-review/approved.json?ref=main";
  const apprKey = (a) => a.day + " " + a.p + " " + a.was;
  // cards you decided otherwise (Keep, the sheet's price, a price you typed, or put back): that approval is not filled in again
  const noGet = () => { try { return JSON.parse(localStorage.getItem("puApprNo") || "null") || {}; } catch (_) { return {}; } };
  function noSet(sku, how) {
    const a = S.appr && S.appr.list && S.appr.list[sku]; if (!a) return;
    const no = noGet(); if (how) no[sku] = { k: apprKey(a), how }; else delete no[sku];
    try { localStorage.setItem("puApprNo", JSON.stringify(no)); } catch (_) { /* kept for this round only, in puPick */ }
  }
  /** -> {list: {sku: {p, was, day}} | null, why, sig}. Changes nothing on the page: the caller sets S.appr and paints in one go. */
  async function readApproved() {
    const out = (list, why) => ({ list, why: why || "", sig: JSON.stringify(list) });
    let copy = null; try { copy = puApproved(JSON.parse(localStorage.getItem("puAppr") || "null"), Date.now()); } catch (_) { /* no copy */ }
    const tok = (await get(["ghToken"])).ghToken;
    // no key, or GitHub can't find the list (its answer for a key without access too): never taken for "no reviews"
    if (!tok) return out(copy || {}, "no GitHub key saved on the Home page");
    const ac = new AbortController(), stop = setTimeout(() => ac.abort(), 10000);
    try {
      const r = await fetch(APPROVED_URL, { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github.raw" }, cache: "no-store", signal: ac.signal });
      if (r.status === 404) return out(copy || {}, "GitHub can't find the list: check the key on the Home page");
      if (!r.ok) return out(copy, "GitHub answered " + r.status);
      const j = await r.json(), a = puApproved(j, Date.now());
      if (!a) return out(null, "the list has a row that can't be right");   // the copy may hold prices this list replaced
      try { localStorage.setItem("puAppr", JSON.stringify(j)); } catch (_) { /* no copy kept */ }
      return out(a);
    } catch (e) { return out(copy, e.name === "AbortError" ? "no answer in 10 s" : e.message); }
    finally { clearTimeout(stop); }
  }
  // The new-card price curve's list, same repo and key, read only. No list yet (404) = no curve.
  const CURVE_URL = "https://api.github.com/repos/pm-derek/cardcomp-data/contents/price-curve/curve.json?ref=main";
  /** -> {list | null, why}. why is set when the newest list couldn't be read; list is then the last copy, or null. */
  async function readCurve() {
    let copy = null; try { copy = puCurve(JSON.parse(localStorage.getItem("puCurveCopy") || "null"), Date.now()); } catch (_) { /* no copy */ }
    const tok = (await get(["ghToken"])).ghToken;
    if (!tok) return { list: copy, why: copy ? "no GitHub key saved on the Home page" : "" };
    const ac = new AbortController(), stop = setTimeout(() => ac.abort(), 10000);
    try {
      const r = await fetch(CURVE_URL, { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github.raw" }, cache: "no-store", signal: ac.signal });
      if (r.status === 404) return { list: copy, why: copy ? "GitHub can't find the list" : "" };
      if (!r.ok) return { list: copy, why: "GitHub answered " + r.status };
      const j = await r.json(), c = puCurve(j, Date.now());
      if (!c) return { list: copy, why: "the list has a row that can't be right" };
      try { localStorage.setItem("puCurveCopy", JSON.stringify(j)); } catch (_) { /* no copy kept */ }
      return { list: c, why: "" };
    } catch (e) { return { list: copy, why: e.name === "AbortError" ? "no answer in 10 s" : e.message }; }
    finally { clearTimeout(stop); }
  }
  /** Cards of the curve whose price he put back: they stay off it on this computer. */
  const backGet = async () => { const b = (await get(["puCurveBack"])).puCurveBack; return b && typeof b === "object" ? b : {}; };
  /** Why the curve's cards can't be told apart from the rest, or "". A list never made yet (no curve) is fine. */
  const curveWhy = () => (S.curve && S.curve.why ? "which cards are on the price curve couldn't be checked (" + S.curve.why + ")" : "");
  const onCurve = (sku) => !!(S.curve && S.curve.list && Object.prototype.hasOwnProperty.call(S.curve.list.on, sku));
  /** Cards the sheet's price must not replace: the approvals in force, and the cards on the curve. */
  function spared(items) {
    const rv = reviewed(items);
    items.forEach((i) => { if (!rv[i.sku] && onCurve(i.sku)) rv[i.sku] = { curve: true }; });
    // a price sent from the Pricing page in the last 30 days, still as it was sent: the sheet doesn't undo it
    const last = {}; conSent().forEach((x) => { if (Date.now() - x.at < PU_CON.spare) x.rows.forEach((r) => { last[r[0]] = r[2]; }); });
    items.forEach((i) => { if (!rv[i.sku] && last[i.sku] > 0 && Math.abs(last[i.sku] - i.cur) < 0.005) rv[i.sku] = { curve: true }; });
    return rv;
  }
  /** Every reviewed card and where it stands; "sheet" = you sent it at the sheet's price since, so it is the sheet's again. */
  function reviewedAll(items) {
    if (!S.appr || !S.appr.list) return {};
    const no = noGet(), rv = puReviewed(items, S.appr.list);
    for (const sku of Object.keys(rv)) if (no[sku] && no[sku].how === "sheet" && no[sku].k === apprKey(rv[sku]) && !S.tick[sku]) rv[sku].state = "sheet";
    return rv;
  }
  /** The approvals in force: the sheet's price can't replace these. */
  function reviewed(items) {
    const rv = reviewedAll(items);
    for (const sku of Object.keys(rv)) if (rv[sku].state === "old" || rv[sku].state === "sheet") delete rv[sku];
    return rv;
  }
  const dayText = (d) => { const n = Math.max(0, Math.round((Date.parse(new Date().toLocaleDateString("en-CA") + "T12:00:00Z") - Date.parse(d + "T12:00:00Z")) / 864e5));
    return new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) + ", " + (n === 0 ? "today" : n === 1 ? "yesterday" : n + " days ago"); };
  /**
   * Fills each approved price in as "my price", unless you decided otherwise on that approval. A price filled in here and not
   * touched since goes away when its approval changed or was withdrawn.
   */
  function fillApproved() {
    if (!S.last) return;
    const ex = puExport(S.last.text); if (ex.why) return;
    const rv = reviewed(puJoin(ex.rows, S.last.resp)), no = noGet();
    for (const sku of Object.keys(S.mine)) {
      const m = S.mine[sku]; if (m && m.rv && !(rv[sku] && rv[sku].state === "fill" && apprKey(rv[sku]) === m.rv)) delete S.mine[sku];
    }
    for (const sku of Object.keys(rv)) {
      const k = apprKey(rv[sku]);
      if (rv[sku].state === "fill" && !(no[sku] && no[sku].k === k) && !S.mine[sku] && !S.tick[sku]) S.mine[sku] = { t: rv[sku].p.toFixed(2), sure: false, rv: k };
    }
    pickSave();
  }

  // "?" buttons: a tap (or Enter) opens the explanation under the step's title; the hover title says what it is
  document.querySelectorAll("button.q").forEach((b) => {
    b.setAttribute("aria-expanded", "false");
    b.onclick = () => { const h = $(b.dataset.help), on = h.hidden; h.hidden = !on; b.setAttribute("aria-expanded", String(on)); };
  });

  // ---------------- Layout: one tab a workflow, steps that fold, tables that sort (Derek, 2026-12-24) ----------------
  // Shows and hides only. What is sent never depends on the tab, a folded step or the order of a table.
  const TABS = { daily: "curve", round: "full", auto: "autos" };
  function showTab(t) {
    if (self.MIX) MIX.show(t);
    Object.keys(TABS).forEach((k) => { const b = $("tab-" + k), on = k === t; $(TABS[k]).hidden = !on; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
  }
  document.querySelectorAll(".subnav button").forEach((b, i, all) => {
    // "Check Live again" goes along to the tab you open; the tabs hold still while anything runs (lockUI)
    const go = (t) => { showTab(t); if (t !== "auto") $(t === "daily" ? "cvlog" : "rlog").prepend($("recheck").parentElement); };
    b.onclick = () => go(b.dataset.tab);
    b.onkeydown = (e) => { const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (d) { const n = all[(i + d + all.length) % all.length]; go(n.dataset.tab); n.focus(); } };
  });
  const STEP = [...document.querySelectorAll("#full .step")];
  function fold(n, on) { const st = STEP[n - 1], b = st.querySelector(".fold"); st.classList.toggle("folded", on); b.setAttribute("aria-expanded", String(!on)); b.textContent = on ? "Show" : "Hide"; }
  STEP.forEach((st, i) => { const flip = () => i === 2 && S.busy ? undefined : fold(i + 1, !st.classList.contains("folded")); st.querySelector(".fold").onclick = flip; st.querySelector(".sh > b").onclick = flip; });
  /** The line a folded step shows, so nothing that needs you is hidden by folding. */
  function foldNote(n, text, warn) { const e = STEP[n - 1].querySelector(".fsum"); e.textContent = text; e.title = text; e.className = "fsum" + (warn ? " warn" : ""); }
  /** Step 3 folded: a stop or a warning from its last run comes before what Apply would send. */
  function note3(plan, bad) { if (plan != null) S.plan3 = [plan, bad]; const l = [...document.querySelectorAll("#rlog #alog li.err, #rlog #alog li.warn")].pop(), p = S.plan3 || ["", false]; foldNote(3, l ? l.firstChild.textContent : p[0], !!l || p[1]); }
  $("tosend").onclick = () => { fold(3, false); $("apply").scrollIntoView({ block: "start" }); };

  // a click on a column head sorts by it, the next click turns it around. Changes start with the biggest cut, names with A,
  // the rest with the highest. No click: the page's own order.
  const SORT = { cv: null, all: null }, ASC1 = { name: 1, d: 1, pct: 1 };
  function sortHead(which, bodyId, again) {
    $(bodyId).closest("table").querySelectorAll("th[data-s]").forEach((th) => {
      const b = el("button", null, th.textContent); b.type = "button"; th.replaceChildren(b);
      b.onclick = () => {
        const k = th.dataset.s, was = SORT[which]; SORT[which] = { k, up: was && was.k === k ? !was.up : !!ASC1[k] };
        th.parentElement.querySelectorAll("th").forEach((x) => x.removeAttribute("aria-sort")); th.setAttribute("aria-sort", SORT[which].up ? "ascending" : "descending");
        again();
      };
    });
  }
  /** list in the picked order; val(item) -> {name, cur, nw, d, pct, market, age}. A missing value goes last either way. */
  function sorted(which, list, val) {
    const o = SORT[which]; if (!o) return list;
    return list.map((i) => [i, val(i)[o.k]]).sort(([, a], [, b]) => a == null || b == null ? Number(a == null) - Number(b == null)
      : (typeof a === "string" ? a.localeCompare(b, "en", { numeric: true }) : a - b) * (o.up ? 1 : -1)).map((x) => x[0]);
  }
  const pctOf = (d, cur) => (d == null || !(cur > 0) ? null : d / cur * 100);
  const chgCells = (d, pct, ask) => { const none = d == null || Math.abs(d) < 0.005, cls = "n " + (none || ask ? "dim" : d > 0 ? "up" : "down");
    const a = el("td", cls, d == null ? "–" : none ? "no change" : sgn(d)); if (ask && !none) a.append(el("div", "dim", "if Sheet"));
    return [a, el("td", cls, none || pct == null ? "–" : (pct > 0 ? "+" : "") + pct.toFixed(1) + "%")]; };

  async function sheet(cfg, body) {
    let r; const t0 = Date.now();
    try {
      r = await fetch(cfg.puUrl, { method: "POST", credentials: "include", redirect: "follow", cache: "no-store",
        headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(Object.assign({ key: cfg.puKey }, body)) });
    } catch (e) { return { ok: false, why: "couldn't reach the Pull Sheet (" + e.message + ")" }; }
    const t = await r.text();
    try { return JSON.parse(t); } catch (_) {
      const secs = Math.round((Date.now() - t0) / 1000), signin = /accounts\.google\.com|ServiceLogin|Sign in/i.test(t.slice(0, 4000));
      // a page after minutes is Google's time limit on the sheet's run, not a sign-in problem (2026-12-22: the two looked the same)
      if (secs >= 240 && !signin) return { ok: false, why: "Google stopped the Pull Sheet after " + secs + " s (its limit is about 6 minutes). Nothing is wrong on your side: wait 2 minutes and try once more" };
      return { ok: false, why: "Google answered with a " + (signin ? "sign-in " : "") + "page after " + secs + " s, not the Pull Sheet (HTTP " + r.status + "). Usually: signed out of Google in this Chrome, " +
        "signed in with several Google accounts (sign out of the others, or use a Chrome profile with only this one), or the web app isn't deployed as \"Only myself\" yet." };
    }
  }

  async function showSetup(msg) {
    const c = await get(["puUrl"]);
    $("setup").hidden = false; $("review").hidden = true;
    $("url").value = c.puUrl || ""; $("key").value = "";
    $("setst").textContent = msg || "";
  }

  $("save").onclick = async () => {
    const url = $("url").value.trim(), key = $("key").value.trim();
    if (!PU_URL_RX.test(url)) { $("setst").textContent = "That isn't a web app address (https://script.google.com/macros/s/.../exec)."; return; }
    if (!PU_KEY_RX.test(key)) { $("setst").textContent = "Paste the key exactly as the Pull Sheet shows it."; return; }
    $("save").disabled = true; $("setst").textContent = "Testing…";
    const r = await sheet({ puUrl: url, puKey: key }, { op: "ping" });
    $("save").disabled = false;
    if (!r.ok) { $("setst").textContent = "Didn't work: " + r.why; return; }
    await set({ puUrl: url, puKey: key });
    $("setst").textContent = "Connected to " + r.sheet + ".";
    load();
  };
  $("reconnect").onclick = (e) => { e.preventDefault(); showSetup(); };

  /** Reads Live and has the Pull Sheet price it. -> "" when the new prices are on screen, else what went wrong (also shown). */
  async function priceNow() {
    if (S.busy) return "the page is busy";
    lockUI(true);   // Apply too: what is on screen is about to be replaced
    fold(1, false);
    const cfg = await get(["puUrl", "puKey"]);
    let said = "";
    const say = (t) => { said = t; $("status").textContent = t; };
    try {
      say("Reading your Live export…");
      const tRead = Date.now();
      let text;
      try {
        const r = await fetch(EXPORT_URL, { credentials: "include", cache: "no-store" });
        if (!r.ok) throw new Error("HTTP " + r.status);
        text = await r.text();
      } catch (e) { say("Couldn't read the Live export: " + e.message + "."); return said; }
      const ex = puExport(text);
      if (ex.why) { say("Couldn't use the export: " + ex.why + "."); return said; }
      say("Pricing " + ex.rows.length.toLocaleString("en-US") + " cards in your Pull Sheet (a minute or two; keep this tab open)…");
      const t0 = Date.now();
      const resp = await sheet(cfg, { op: "propose", csv: text });
      if (!resp.ok) { say("The Pull Sheet didn't price it: " + resp.why); return said; }
      // the age check runs on this computer's clock, never on a time the sheet's answer carries
      // where the time went (shown under the tiles): reading Live, the whole Pull Sheet call, and the sheet's own count of it
      const took = { read: Math.round((t0 - tRead) / 1000), sheet: Math.round((Date.now() - t0) / 1000), own: Number(resp.secs) || 0 };
      S.curve = await readCurve();
      const appr = await readApproved();   // before the new prices replace the ones on screen: from here to paint() nothing waits
      S.appr = appr; S.noRev = false; S.noCv = false;
      S.last = { at: new Date().toISOString(), text, resp, took }; S.tick = {}; S.mine = {}; S.open = {}; S.filter = "";
      fillApproved();
      try { localStorage.setItem("puLast", JSON.stringify(S.last)); } catch (_) { /* too big to keep: shown until the tab closes */ }
      pickSave();
      say("Done in " + Math.round((Date.now() - t0) / 1000) + " s.");
      paint(); fold(1, true); fold(2, false); ORDER = null;
      return "";
    } catch (e) { say("Stopped: " + e.message + "."); return said; }
    finally { lockUI(false); if (S.last) paint(); }
  }
  $("run").onclick = () => { priceNow(); };

  $("csv").onclick = () => {
    const L = S.last; if (!L) return;
    const ex = puExport(L.text), items = puJoin(ex.rows, L.resp);
    if (puBlock(L.resp, items)) return;
    const csv = puUploadCSV(ex.rows, items); if (!csv) return;
    const d = new Date(L.at), p = (x) => ("0" + x).slice(-2);
    const a = el("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "Price update " + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + p(d.getMinutes()) + ".csv";
    document.body.append(a); a.click(); a.remove();
  };

  /**
   * The choice under a card: held cards get Keep / Sheet $x / My price; any other change only My price (with "sheet's price"
   * to undo it). Your price is checked as you type: far from market (over 2x or under half) needs a tick before it counts.
   */
  function pickRow(it, held) {
    const box = el("div", "call"), seg = el("div", "seg"), name = "pk" + it.sku, m = S.mine[it.sku]; box.append(seg);
    const cur = m ? "mine" : S.tick[it.sku] ? "sheet" : held ? "keep" : "sheet";
    const opt = (v, text) => {
      const lab = el("label", v === cur ? "on" : ""), r = el("input"); r.type = "radio"; r.name = name; r.value = v; r.checked = v === cur;
      r.onchange = () => {
        delete S.tick[it.sku];
        noSet(it.sku, v === "mine" ? null : "keep");   // "sheet" is marked only once it really went Live (applyLocked)
        if (v === "sheet") { if (held) S.tick[it.sku] = 1; delete S.mine[it.sku]; delete S.open[it.sku]; }
        else if (v === "keep") delete S.mine[it.sku];
        else if (!S.mine[it.sku]) { fillApproved(); if (!S.mine[it.sku]) S.mine[it.sku] = { t: "" }; }
        pickSave(); paint();
        if (v === "mine") { const inp = document.querySelector('input.mine[data-sku="' + CSS.escape(it.sku) + '"]'); if (inp) inp.focus(); }
      };
      lab.append(r, el("span", null, text)); seg.append(lab);
    };
    if (held) opt("keep", "Keep " + usd(it.cur));
    if (it.dir !== "same") opt("sheet", "Sheet " + usd(it.nw));
    opt("mine", "My price");
    if (m) {
      const inp = el("input", "mine"); inp.type = "text"; inp.inputMode = "decimal"; inp.placeholder = "$"; inp.value = m.t || ""; inp.dataset.sku = it.sku;
      inp.setAttribute("aria-label", "Your price for " + it.name);
      const msg = el("span", "msg");
      const show = () => {
        msg.replaceChildren(); inp.title = "";
        const ck = puMineCheck(it, inp.value);
        if (!String(inp.value).trim()) { msg.append(el("span", "dim", held || it.dir === "same" ? "not set: keeps " + usd(it.cur) : "not set: sheet's price")); return; }
        if (ck.why) { msg.append(el("span", "err", ck.why)); return; }
        if (Math.abs(ck.p - it.cur) < 0.005) { msg.append(el("span", "dim", "same as now: kept")); return; }
        if (ck.far) {
          const lab = el("label", "warn"), cb = el("input"); cb.type = "checkbox"; cb.checked = !!S.mine[it.sku].sure;
          cb.onchange = () => { S.mine[it.sku].sure = cb.checked; pickSave(); paint(); };
          lab.append(cb, document.createTextNode(" " + Math.round(ck.p / ck.ref * 100) + "% of " + (ck.refIs === "market" ? "market " : "today's price ") + usd(ck.ref) + ": yes, " + usd(ck.p)));
          msg.append(lab);
        } else inp.title = Math.round(ck.p / (ck.ref || ck.p) * 100) + "% of " + (ck.refIs === "market" ? "market" : "today's price");
      };
      const tr0 = () => { const tr = box.closest("tr"); if (tr) tr.className = Object.prototype.hasOwnProperty.call(mineMap([it]), it.sku) ? "decided" : ""; };
      inp.oninput = () => { noSet(it.sku, "mine"); S.mine[it.sku] = { t: inp.value, sure: false }; pickSave(); show(); paintApply(); tr0(); };
      inp.onchange = () => paint();   // on leaving the box: New / Change columns follow
      show(); seg.append(inp); box.append(msg);
    }
    return box;
  }

  let ORDER = null;   // the sorted order on screen: kept while you type prices, so a row doesn't jump away under your hands
  function paint() {
    const L = S.last, tiles = $("tiles"), tb = $("rows");
    tiles.replaceChildren(); tb.replaceChildren(); $("chips").replaceChildren(); $("stop").hidden = true; $("more").textContent = "";
    foldNote(1, ""); foldNote(2, "");
    if (!L) { $("note").textContent = "No price update yet. Sign in to the Seller Portal in this Chrome, then press Read Live and price it."; $("csv").disabled = true; return; }
    const ex = puExport(L.text);
    if (ex.why) { $("note").textContent = "The saved export can't be read: " + ex.why + ". Run it again."; return; }
    const items = puJoin(ex.rows, L.resp), s = puSummary(items), block = puBlock(L.resp, items);
    // one line instead of tiles: what moves, and what the shelf is worth before and after
    const fact = (v, k, cls) => { const f = el("span", "fact"); f.append(el("b", cls || "", v), document.createTextNode(" " + k)); tiles.append(f); };
    tiles.append(el("span", null, "Your sheet:"));
    fact(s.up.toLocaleString("en-US"), "up" + (s.up ? " (" + sgn(s.upUsd) + ")" : ""), "up");
    fact(s.down.toLocaleString("en-US"), "down" + (s.down ? " (" + sgn(s.downUsd) + ")" : ""), "down");
    fact(usd0(s.before) + " → " + usd0(s.after), "listed value");
    if (L.resp.stop) {
      const b = $("stop"); b.hidden = false; b.replaceChildren(el("b", null, "The Pull Sheet would not build this upload. "), el("span", null, (L.resp.stop.lines || []).join(" ")));
      const ul = el("ul"); (L.resp.stop.list || []).slice(0, 12).forEach((x) => ul.append(el("li", "dim", x)));
      if ((L.resp.stop.count || 0) > 12) ul.append(el("li", "dim", "… and " + (L.resp.stop.count - 12) + " more"));
      b.append(ul);
    } else if (block) { const b = $("stop"); b.hidden = false; b.replaceChildren(el("b", null, "No upload file: "), el("span", null, block + ".")); }
    $("csv").disabled = !!block;
    const age = Date.now() - new Date(L.at).getTime();
    const bits = ["Priced " + when(L.at) + ", " + s.cards.toLocaleString("en-US") + " cards (" + s.listed.toLocaleString("en-US") + " in stock)."];
    if (L.took) bits.push("Took " + (L.took.read + L.took.sheet) + " s: " + L.took.read + " s reading Live, " + L.took.sheet + " s in the Pull Sheet" + (L.took.own ? " (" + L.took.own + " s of it pricing)" : "") + ".");
    if (age > STALE_MS) bits.push("This is " + Math.round(age / 3600e3) + " h old: prices move, so run it again before sending.");
    $("run").textContent = "Price again";
    $("note").textContent = bits.join(" ");
    $("note").className = "note" + (age > STALE_MS ? " warn" : "");
    const heldAll = puFilter(items, "held"), mm = mineMap(items), rv = reviewed(items), rvAll = reviewedAll(items);
    const decided = (it) => !!S.tick[it.sku] || onCurve(it.sku) || Object.prototype.hasOwnProperty.call(mm, it.sku) || !!(rv[it.sku] && rv[it.sku].state === "live");
    const open = heldAll.filter((i) => !decided(i)).length;
    foldNote(1, bits[0] + (age > STALE_MS ? " " + Math.round(age / 3600e3) + " h old: price again before sending." : ""), age > STALE_MS);
    foldNote(2, block ? "Stopped: " + block : open ? open + " held back for you to decide" : (s.up + s.down).toLocaleString("en-US") + " price changes", !!block || !!open);
    const needs = $("needs"); needs.replaceChildren(); needs.hidden = !heldAll.length || !!block;
    if (heldAll.length) needs.append(el("div", open ? "ask" : "", open ? (open < heldAll.length ? open + " of " + heldAll.length : String(heldAll.length)) + " held back for you to decide. " + (open > 1 ? "They keep" : "It keeps") + " today's price until you do."
      : "All " + heldAll.length + " held back cards decided."));
    // reviewed cards worth a look: filled in, moved since, or Live at your price while the sheet wants another
    const rvList = puFilter(items, "all").filter((i) => rv[i.sku] && (rv[i.sku].state !== "live" || i.dir !== "same"));
    const rvWhy = S.appr ? S.appr.why : "", rvNone = !!(S.appr && !S.appr.list);
    const rvShow = puFilter(items, "all").filter((i) => rvAll[i.sku]), nOld = rvShow.filter((i) => rvAll[i.sku].state === "old").length;
    const nMoved = rvList.filter((i) => rv[i.sku].state === "moved" && !decided(i)).length;
    const nYes = rvList.filter((i) => { const m = S.mine[i.sku], c = m && m.rv && puMineCheck(i, m.t); return c && c.far && !m.sure; }).length;
    if (!S.filter) S.filter = heldAll.length ? "held" : nYes || nMoved ? "review" : "changes";
    if (!block && curveWhy() && !S.noCv) {
      needs.hidden = false; const d = el("div", "warn", "Couldn't check " + curveWhy().replace(" couldn't be checked", "") + ". Apply waits, so the sheet's price can't replace theirs."); d.id = "cvneeds"; needs.append(d);
      const b = el("button", null, "Check the price curve again"); b.id = "cvagain"; b.onclick = async () => { if (S.busy) return; lockUI(true); try { S.curve = await readCurve(); } finally { lockUI(false); paint(); paintCurve(); } };
      const g = el("button", null, "Go on without checking"); g.id = "cvskip"; g.onclick = () => { S.noCv = true; paint(); };
      needs.append(b, g);
    }
    if (!block && (rvList.length || nOld || rvWhy)) {
      const nFill = rvList.filter((i) => S.mine[i.sku] && S.mine[i.sku].rv).length;
      const t = [];
      if (nFill) t.push(nFill + " reviewed price" + (nFill > 1 ? "s" : "") + " filled in" + (nYes ? ", " + nYes + " far from market: tick yes to send " + (nYes > 1 ? "them" : "it") : "") + ".");
      if (nMoved) t.push(nMoved + " changed price since the review and stay" + (nMoved > 1 ? "" : "s") + " as " + (nMoved > 1 ? "they are" : "it is") + " unless you choose.");
      if (nOld) t.push(nOld + " reviewed over 30 days ago: your sheet prices " + (nOld > 1 ? "them" : "it") + " again until the next review.");
      if (rvWhy) t.push("Couldn't read your reviewed prices (" + rvWhy + ")" + (rvNone ? ": Apply waits until they are read, so a reviewed card can't go at the sheet's price." : rvShow.length ? ": using the last copy read on this computer." : ": none are filled in."));
      if (t.length) { needs.hidden = false; const d = el("div", rvWhy ? "warn" : nYes || nMoved ? "ask" : "", t.join(" ")); d.id = "reviewed"; needs.append(d); }
      if (rvWhy) { const b = el("button", null, "Try again"); b.id = "rvagain"; b.onclick = async () => { if (S.busy) return; lockUI(true); b.disabled = true; try { S.appr = await readApproved(); S.noRev = false; fillApproved(); } finally { lockUI(false); paint(); } }; needs.append(b); }
      if (rvNone && !S.noRev) { const b = el("button", null, "Go on without them"); b.id = "rvskip"; b.onclick = () => { S.noRev = true; paint(); }; needs.append(b); }
    }
    if (!block && (L.resp.bigDrops || []).length) { needs.hidden = false; needs.append(el("div", "ask", L.resp.bigDrops.length + " price(s) drop by more than half: look at them first (filter: Big moves).")); }
    const asks = [...needs.querySelectorAll("div.warn, div.ask")].map((d) => d.textContent).join(" "); if (asks) foldNote(2, asks, true);
    const nMine = Object.keys(mm).length;
    // the three views you work in are tabs; the rest sit in one quiet menu
    const tabs = [["held", "Held back", heldAll.length, "Changes the page won't send unless you say so", open], ["review", "AI reviewed", rvShow.length, "Every card whose price you approved in a review, and when", nYes || nMoved],
      ["changes", "All changes", s.up + s.down + s.missing, "Every card whose price changes", 0]];
    const menu = [["up", "Going up", s.up], ["down", "Going down", s.down], ["big", "Big moves", s.big], ["direct", "Has a Direct Low", s.direct], ["mine", "Your prices", nMine], ["all", "Every card", s.cards]];
    tabs.forEach(([f, label, n, tip, todo]) => {
      if (f !== "changes" && !n) return;
      const b = el("button", f === S.filter ? "on" : "", label); b.append(el("span", "ct" + (todo ? " todo" : ""), n.toLocaleString("en-US"))); b.dataset.f = f; b.title = tip;
      b.onclick = () => { S.filter = f; paint(); }; $("chips").append(b);
    });
    const sel = el("select", menu.some((m) => m[0] === S.filter) ? "on" : ""); sel.id = "flt"; sel.setAttribute("aria-label", "Other filters");
    const o0 = el("option", null, "More filters"); o0.value = ""; sel.append(o0);
    menu.forEach(([f, label, n]) => { const o = el("option", null, label + " (" + n.toLocaleString("en-US") + ")"); o.value = f; o.disabled = !n; sel.append(o); });
    sel.value = menu.some((m) => m[0] === S.filter) ? S.filter : ""; sel.onchange = () => { S.filter = sel.value || "changes"; paint(); $("flt").focus(); };
    $("chips").append(sel);
    const handOf = (it) => (it.photo ? "photo listing: never sent" : /^C-/i.test(it.sku) ? "custom listing: change by hand" : "");
    const view = (it) => {   // New is what Apply would leave on TCGplayer
      const mp = mm[it.sku], stay = mp == null && !S.tick[it.sku] && (rv[it.sku] || it.hold || handOf(it) || onCurve(it.sku));
      const nw = mp != null ? mp : stay ? it.cur : it.nw, d = nw == null || it.cur == null ? null : Math.round((nw - it.cur) * 100) / 100;
      // a held card you haven't decided keeps today's price; its change columns show (and sort by) what the sheet wants
      const ask = stay && it.hold && !rv[it.sku] && !handOf(it) && !onCurve(it.sku) && it.nw != null && it.cur != null;
      const dd = ask ? Math.round((it.nw - it.cur) * 100) / 100 : d;
      return { name: it.name, cur: it.cur, nw, d: dd, pct: pctOf(dd, it.cur), market: it.market, ask };
    };
    let list = S.filter === "mine" ? puFilter(items, "all").filter((i) => S.mine[i.sku]) : S.filter === "review" ? rvShow : puFilter(items, S.filter);
    if (SORT.all) {
      const sig = [L.at, S.filter, SORT.all.k, SORT.all.up].join("|");
      if (!ORDER || ORDER.sig !== sig) { list = sorted("all", list, view); ORDER = { sig, at: {} }; list.forEach((i, n) => { ORDER.at[i.sku] = n; }); }
      else { const at = (i) => { const n = ORDER.at[i.sku]; return n == null ? 1e9 : n; }; list = list.slice().sort((a, b) => at(a) - at(b)); }
    }
    if (!list.length) { const tr = el("tr"); const td = el("td", "dim", "Nothing here."); td.colSpan = 7; tr.append(td); tb.append(tr); }
    list.slice(0, ROWS_SHOWN).forEach((it) => {
      const tr = el("tr", decided(it) ? "decided" : ""), c = el("td");
      c.append(el("div", "nm", it.name)); c.append(el("div", "dim", [it.cond, it.qty > 1 ? it.qty + " copies" : it.qty ? "" : "none in stock"].filter(Boolean).join(" · ")));
      c.append(el("div", "dim", [it.set, it.num ? "#" + it.num : ""].filter(Boolean).join(" ")));
      const hand = handOf(it), V = view(it);
      const mk = el("td", "n", usd(it.market)); if (it.dl != null) mk.append(el("div", "dim", "Direct " + usd(it.dl)));
      tr.append(c, el("td", "n", usd(it.cur)), el("td", "n nw", usd(V.nw)), ...chgCells(V.d, V.pct, V.ask), mk);
      // your call: the choice first, then one small line that says why
      const w = el("td"), line = el("div", "whyl"), R = rvAll[it.sku], say = (t, warn) => { if (t) line.append(el("span", warn ? "warn" : "", t)); };
      const movable = (it.dir === "up" || it.dir === "down" || it.dir === "same") && !/^C-/i.test(it.sku) && !it.photo && !it.missing && !it.mismatch;
      if (!(hand && it.dir !== "same") && movable) {
        if (rv[it.sku] || it.hold || onCurve(it.sku)) w.append(pickRow(it, true));
        else if (S.open[it.sku] || S.mine[it.sku]) w.append(pickRow(it, false));
      }
      if (R) say("AI reviewed " + dayText(R.day) + (R.state === "fill" && S.mine[it.sku] && Number(S.mine[it.sku].t) === R.p || R.state === "live" ? "" : ": " + usd(R.p)) +
        ({ moved: ", but it was " + usd(R.was) + " then", live: ", Live now", old: ", over 30 days: the sheet prices it again", sheet: ", you chose the sheet's price since" }[R.state] || ""), R.state === "moved" || R.state === "old");
      if (!R || R.state === "old" || R.state === "sheet" || /^check/i.test(it.why || "")) say(it.why || it.route || "", !!R && /^check/i.test(it.why || ""));
      if (hand && it.dir !== "same") say(hand + " (sheet " + usd(it.nw) + ")", true);
      else if (onCurve(it.sku) && movable && !rv[it.sku]) say("on the price curve: the sheet's price doesn't go", false);
      else if (it.hold && movable && !rv[it.sku]) say("held: " + it.hold + (it.cur > 0 && it.nw != null ? " (" + (it.nw > it.cur ? "+" : "") + Math.round((it.nw - it.cur) / it.cur * 100) + "%)" : ""), true);
      else if (movable && !rv[it.sku] && !S.open[it.sku] && !S.mine[it.sku]) { const a = el("a", "mylink", "my price"); a.href = "#"; a.onclick = (e) => { e.preventDefault(); S.open[it.sku] = 1; S.mine[it.sku] = { t: "" }; paint(); }; line.append(a); }
      if (it.missing) say("no price", true);
      if (it.mismatch) say("sheet saw another price", true);
      if (R && (it.why || it.route)) line.title = "Sheet: " + (it.why || it.route);
      w.append(line);
      tr.append(w); tb.append(tr);
    });
    if (list.length > ROWS_SHOWN) $("more").textContent = "Showing " + (SORT.all ? "the first " + ROWS_SHOWN + " in this order" : "the " + ROWS_SHOWN + " biggest") + " of " + list.length.toLocaleString("en-US") + ". Apply and the upload file include every card.";
    paintApply();
  }

  // ---------------- Phase 2: apply on TCGplayer (Derek, 2026-12-19: stage AND Move to Live, after his review and a countdown) ----
  // Only these buttons start it: no message, alarm or other page can. Order, each step stopping the run on any surprise:
  //  Live re-read (a card whose price changed since the review is skipped) -> Staged must be empty -> TCGplayer's own converter
  //  reads the file in a background Pricing tab and must read exactly the reviewed prices -> [dry run ends here] -> old prices
  //  saved for undo -> Import to Staged (rolled back on any failure) -> Staged must hold exactly the update -> Move to Live
  //  (this upload only) -> Live re-read: which prices took.
  const STAGED_URL = "https://store.tcgplayer.com/Admin/Pricing/DownloadStagedInventoryExportCSV?type=Pricing";
  const PRICING_URL = "https://store.tcgplayer.com/admin/pricing";
  const COUNTDOWN = 5;
  let CD = null;   // countdown timer; a second tap cancels

  async function readText(url, what) {
    const r = await fetch(url, { credentials: "include", cache: "no-store" });
    if (!r.ok) throw new Error("couldn't read " + what + " (HTTP " + r.status + ")");
    return r.text();
  }
  async function readLive() { const ex = puExport(await readText(EXPORT_URL, "the Live export")); if (ex.why) throw new Error("the Live export: " + ex.why); if (self.MIX) MIX.live(ex.rows); return ex.rows; }
  // the strip under the top bar: what would go, beside what is Live now (display only)
  const mixItems = (a) => a.map((i) => ({ sku: i.sku, line: i.line, market: i.market, dl: i.dl, price: i.nw, was: i.cur, qty: i.qty }));
  const mixNext = (key, a) => { if (self.MIX) MIX.next(key, a.length.toLocaleString("en-US") + (key === "daily" ? " daily price" : " round price") + (a.length === 1 ? "" : "s"), mixItems(a), true); };
  // a round that went Live is no longer "about to send" (its list stays on the page): remembered by the time it was priced
  const mixWent = () => { try { return !!S.last && localStorage.getItem("mixRoundSent") === S.last.at; } catch (_) { return false; } };
  const mixSent = (undo, curve, a) => {
    if (!self.MIX) return;
    try {
      if (!curve) { if (undo) localStorage.removeItem("mixRoundSent"); else if (S.last) localStorage.setItem("mixRoundSent", S.last.at); mixNext("round", []); }
      MIX.sent(curve ? "daily" : "round", a.length.toLocaleString("en-US") + (curve ? " daily price" : " round price") + (a.length === 1 ? "" : "s"), undo ? [] : mixItems(a));
    } catch (_) { /* display only */ }
  };
  if (self.MIX) MIX.show("daily");
  async function readStaged() { return puStagedRows(await readText(STAGED_URL, "the Staged export")); }

  function pricingTab() {
    return new Promise((res, rej) => {
      chrome.tabs.create({ url: PRICING_URL, active: false }, (tab) => {
        if (!tab) return rej(new Error("couldn't open the Pricing page"));
        const stop = setTimeout(() => { chrome.tabs.onUpdated.removeListener(on); rej(new Error("the Pricing page didn't load in 60 s")); }, 60000);
        function on(id, info, t) {
          if (id !== tab.id || info.status !== "complete") return;
          chrome.tabs.onUpdated.removeListener(on); clearTimeout(stop);
          if (!/^https:\/\/store\.tcgplayer\.com\/admin\/pricing\/?(\?|#|$)/i.test(t.url || "")) { chrome.tabs.remove(tab.id); return rej(new Error("the Pricing page went to " + (t.url || "another page") + " (signed out?)")); }
          setTimeout(() => res(tab.id), 1500);   // its scripts finish setting up after load
        }
        chrome.tabs.onUpdated.addListener(on);
      });
    });
  }
  async function inPage(tabId, func, arg) {
    const out = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func, args: [arg] });
    const r = out && out[0] && out[0].result;
    if (!r) throw new Error("the Pricing page gave no answer");
    return r;
  }

  // a round whose record the Pull Sheet hasn't taken is logged before anything else is sent, or its record would be overwritten
  const unlogged = () => { const p = pendGet(); return p && (p.tolog || []).length ? "the last round isn't in the Pull Sheet's record yet (press \"Log this round in the Pull Sheet\" first)" : ""; };
  function job() {
    const L = S.last; if (!L) return null;
    const ex = puExport(L.text); if (ex.why) return null;
    const items = puJoin(ex.rows, L.resp), plan = puPlan(items, S.tick, mineMap(items), spared(items));
    return { L, rows: ex.rows, items, plan, block: puApplyBlock(L, items, plan, Date.now()) || unlogged() || (S.appr && !S.appr.list && !S.noRev ? "your reviewed prices couldn't be read (" + S.appr.why + ")" : "") || (S.noCv ? "" : curveWhy()) };
  }

  function paintApply() {
    const box = $("apply"), J = job();
    mixNext("round", J && !J.block && !mixWent() ? J.plan.send : []);
    if (!J) { box.hidden = true; return; }
    box.hidden = false;
    const up = J.plan.send.filter((i) => i.dir === "up"), dn = J.plan.send.filter((i) => i.dir === "down");
    const sum = (a) => a.reduce((t, i) => t + i.usd, 0);
    const sheetN = J.plan.send.filter((i) => !i.mine && !i.hold).length, yesN = J.plan.send.filter((i) => !i.mine && i.hold).length, mineN = J.plan.send.filter((i) => i.mine).length;
    const keepN = J.plan.held.length + J.plan.kept.length, nf = (n) => n.toLocaleString("en-US");
    $("aplan").replaceChildren();
    if (J.block) $("aplan").append(el("b", "err", "Can't apply: "), el("span", "err", J.block + "."));
    else $("aplan").append(document.createTextNode("Apply sends "), el("b", null, nf(J.plan.send.length) + " price changes"),
      document.createTextNode(": " + nf(up.length) + " up (" + sgn(Math.round(sum(up) * 100) / 100) + "), " + nf(dn.length) + " down (" + sgn(Math.round(sum(dn) * 100) / 100) + ")."));
    note3($("aplan").textContent, !!J.block);
    const ul = $("asend"); ul.replaceChildren();
    const no = el("details"), noUl = el("ul"), noN = keepN + J.plan.photo.length;
    const li = (t, cls) => (cls === "dim" ? noUl : ul).append(el("li", cls || "", t));
    if (!J.block || J.plan.send.length) {
      if (sheetN) li(nf(sheetN) + " as your sheet priced them");
      const rvN = J.plan.send.filter((i) => i.mine && S.mine[i.sku] && S.mine[i.sku].rv).length;
      if (yesN) li(nf(yesN) + " held back that you chose to send at the sheet's price");
      if (mineN) li(nf(mineN) + " at your price" + (rvN ? " (" + nf(rvN) + " from your review)" : ""));
    }
    const rvK = J.plan.kept.filter((i) => i.reviewed).length, cvK = J.plan.kept.filter((i) => i.curve).length, eqN = J.plan.kept.length - rvK - cvK;
    if (keepN) li("Not sent: " + nf(keepN) + " keep today's price (" + (J.plan.held.length ? nf(J.plan.held.length) + " held back you haven't decided or kept" : "") + (J.plan.held.length && eqN ? ", " : "") + (eqN ? nf(eqN) + " where your price equals today's" : "") + (rvK && (J.plan.held.length || eqN) ? ", " : "") + (rvK ? nf(rvK) + " from a review" : "") + (cvK ? (J.plan.held.length || eqN || rvK ? ", " : "") + nf(cvK) + " on the price curve or sent from your Pricing page" : "") + ")", "dim");
    if (J.plan.photo.length) li("Not sent: " + nf(J.plan.photo.length) + " photo listing(s), never sent", "dim");
    if (J.plan.custom.length) li("Not sent: " + nf(J.plan.custom.length) + " custom listing(s), TCGplayer's import skips them, so change those by hand (" +
      J.plan.custom.slice(0, 3).map((i) => i.name + " " + usd(i.nw)).join(", ") + (J.plan.custom.length > 3 ? ", …" : "") + ")", "warn");
    if (noN) { no.open = !!S.noOpen; no.ontoggle = () => { S.noOpen = no.open; }; no.append(el("summary", null, nf(noN) + " not sent"), noUl); const x = el("li", "more"); x.append(no); ul.append(x); }
    if (!S.busy) { $("dry").disabled = !!J.block; $("go").disabled = !!J.block; $("run").disabled = false; }
    paintUndo(); paintRecheck();
  }

  // old prices live in this page's own storage (content scripts can reach chrome.storage.local, not this)
  // (the curve keeps its own, so a daily step never replaces the way back from a round of yours)
  const undoKey = (cv) => (cv ? "puUndoCurve" : "puUndo");
  const undoGet = (cv) => { try { return JSON.parse(localStorage.getItem(undoKey(cv)) || "null"); } catch (_) { return null; } };
  const undoSet = (u, cv) => { if (u) localStorage.setItem(undoKey(cv), JSON.stringify(u)); else localStorage.removeItem(undoKey(cv)); };
  async function paintUndo() {
    if (CD) return;   // its button may be the one counting down
    const u = undoGet();
    $("undo").hidden = !u || S.busy; $("undocsv").hidden = !u;
    if (u) $("undo").textContent = "Put back the " + u.rows.length.toLocaleString("en-US") + " old prices from " + when(u.at);
  }

  // each line of a run carries the seconds since the run's first line, so a slow step shows
  let LOG0 = 0;
  /** The run's lines and "Check Live again" show beside the button that was pressed, on its own tab: today's prices, or the full round. */
  function place(curve, con) {
    if (con) { $("colog").append($("recheck").parentElement, $("alog")); return; }
    const to = $(curve ? "cvlog" : "rlog"), r = $("recheck").parentElement;
    if (r.parentElement !== to || $("alog").parentElement !== to) to.append(r, $("alog"));
    showTab(curve ? "daily" : "round"); if (!curve) fold(3, false);
  }
  function log(t, cls) {
    if (!$("alog").children.length) LOG0 = Date.now();
    const li = el("li", cls || "", t), s = Math.round((Date.now() - LOG0) / 1000);
    if (s > 0) li.append(el("span", "dim", "  +" + s + " s"));
    $("alog").append(li); note3();
  }
  // one run at a time: S.busy from the countdown's first second to the run's end (every button and repaint respects it), and
  // across tabs of this page a Web Lock ("pu-apply")
  // the tabs and step 3's Hide lock too, so a countdown or a running send can't be put out of sight
  function lockUI(on) { S.busy = on; document.querySelectorAll(".subnav button, #apply .fold").forEach((b) => { b.disabled = on; }); ["run", "dry", "go", "undo", "csv", "recheck", "cvsee", "cvgo", "cvundo", "cogo", "coagain", "conot"].forEach((id) => { $(id).disabled = on; }); paintRecheck(); if (self.MIX) MIX.paint(); }
  window.addEventListener("beforeunload", (e) => { if (S.busy) { e.preventDefault(); e.returnValue = ""; } });

  // countdown on the button that started it; a second tap within it cancels
  function countdown(btn, label, then, secs) {
    if (CD) { if (CD.btn !== btn) return; clearInterval(CD.t); CD.btn.textContent = CD.label; CD = null; lockUI(false); log("Cancelled. Nothing was sent."); paintApply(); paintCurve(); return; }
    if (S.busy) return;
    lockUI(true); btn.disabled = false;
    let n = secs || COUNTDOWN; btn.textContent = "Starting in " + n + " s: tap to cancel";
    CD = { btn, label, t: setInterval(() => {
      n--; if (n > 0) { btn.textContent = "Starting in " + n + " s: tap to cancel"; return; }
      clearInterval(CD.t); btn.textContent = label; CD = null; then();
    }, 1000) };
  }

  // after Move to Live: cards waiting to show on Live, logged to the Pull Sheet as they do
  const LIVE_WAIT = window.__puLiveWait || [8000, 10, 30000];   // first read after 8 s, then up to 10 more, 30 s apart
  const pendGet = () => { try { return JSON.parse(localStorage.getItem("puPend") || "null"); } catch (_) { return null; } };
  const pendSet = (p) => { if (p && (p.rows.length || (p.tolog || []).length)) localStorage.setItem("puPend", JSON.stringify(p)); else localStorage.removeItem("puPend"); paintRecheck(); };
  function paintRecheck() {
    const p = pendGet();
    $("recheck").hidden = !p || S.busy;
    // tolog: prices that are Live but that the Pull Sheet hasn't recorded yet (it was busy); the same button sends the record again
    if (p) $("recheck").textContent = p.rows.length ? "Check Live again (" + p.rows.length.toLocaleString("en-US") + " not shown yet)" : "Log this round in the Pull Sheet (" + (p.tolog || []).length.toLocaleString("en-US") + " prices)";
  }
  /** Reads which waiting cards Live now shows, logs those to the Pull Sheet (holds and run counts with the first log), keeps the rest. */
  async function logTaken(liveRows) {
    const p = pendGet(); if (!p) return { took: 0, all: 0, left: 0 };
    const exp = {}; p.rows.forEach(([sku, , nw]) => { exp[sku] = nw; });
    const v = puVerifyLive(liveRows, exp), off = {}; v.off.forEach((o) => { off[o.sku] = 1; });
    const done = (p.tolog || []).concat(p.rows.filter((r) => !off[r[0]])), left = p.rows.filter((r) => off[r[0]]);
    const all = (p.all || p.rows.length);
    if (!left.length) { log("Done: all " + all.toLocaleString("en-US") + " new prices are Live.", "ok"); if (p.undo) undoSet(null, p.curve); }
    if (done.length) {
      const first = !p.logged, run = first ? Object.assign({}, p.run, { notTaken: left.length }) : {};
      // a record the sheet didn't take is kept and sent again by the same button (2026-12-22: the sheet was busy, the list was
      // dropped, and "press the button again" read as "press Apply again")
      // the curve's prices come from its own list, not from the sheet's Calculate!: its record is the round file in the private repo
      let r; if (p.curve) r = { ok: true, logged: "" }; else try { r = await sheet(await get(["puUrl", "puKey"]), { op: "applied", round: String(p.at || ""), done, undo: !!p.undo, holds: first ? p.holds : [], run }); } catch (e) { r = { ok: false, why: e.message }; }
      if (r.ok) { if (r.logged) log("Pull Sheet: " + r.logged); }
      else log("Your prices are Live and correct: do NOT press Apply again. Only the Pull Sheet's record is missing (" + String(r.why || "no answer").replace(/\s*Nothing was changed:.*$/, "") +
        "). In a minute, press \"Log this round in the Pull Sheet\".", "warn");
      pendSet(Object.assign({}, p, { rows: left, tolog: r.ok ? [] : done, logged: r.ok ? true : !!p.logged, all }));
    }
    if (left.length && !done.length && p.all == null) pendSet(Object.assign({}, p, { all }));
    return { took: all - left.length, all, left: left.length, off: v.off };
  }

  /**
   * One run. send: [{ sku, name, cur (price it was worked out from), nw (price to set) }]. dry: stop before any write.
   * undo: true for putting old prices back (then nothing new is saved for undo).
   */
  let RAN = null;   // how the last run ended: { stop } or { moved, sent: [[sku, old, new]] } (read by a round that runs by itself)
  function applyRun(send, rows, dry, undo, plan) {
    lockUI(true); RAN = null;
    return navigator.locks.request("pu-apply", { ifAvailable: true }, async (lock) => {
      if (!lock) { RAN = { stop: "another Price update or Intake tab is sending right now" }; log("Stopped: another Price update tab or the Intake page is working right now (an intake's Live check can take a few minutes). Nothing was sent.", "err"); lockUI(false); paintApply(); return; }
      await applyLocked(send, dry, undo, plan);
    });
  }
  /** The round's record for the worker to file in the private repo (auto-bg.js): what was sent, what waits and why. */
  function roundSave(o) {
    const up = o.sent.filter((r) => r[2] > r[1]), q = (o.qty || {}), usdOf = (a) => Math.round(a.reduce((t, r) => t + (r[2] - r[1]) * (q[r[0]] || 0), 0) * 100) / 100;
    const dn = o.sent.filter((r) => r[2] < r[1]);
    return set({ puRound: { v: 1, at: new Date().toISOString(), auto: !!o.auto, kind: o.kind || "", stop: o.stop || "", quiet: !!o.quiet, moved: o.moved || 0,
      up: up.length, down: dn.length, upUsd: usdOf(up), downUsd: usdOf(dn), sent: o.sent, held: o.held || [] } });
  }
  async function applyLocked(send, dry, undo, plan) {
    $("alog").replaceChildren();
    let tabId = null, stagedId = 0, moved = false; const curve = !!(plan && plan.curve), con = plan && plan.con; place(curve, con);
    // once an upload is finished in Staged, every stop says so: Move to Live there would still take it live
    const fail = (why) => { RAN = { stop: why + (stagedId && !moved ? " The update is in Staged (upload " + stagedId + ")." : "") }; log("Stopped: " + why + (stagedId && !moved ? " Your update is in Staged (upload " + stagedId + "): on the Pricing page look at Staged, then Move to Live or Clear Staged yourself." : ""), "err"); };
    try {
      log("Reading Live again…");
      const live = await readLive();
      const rc = puRecheck(live, send);
      if (rc.changed.length) {
        log(rc.changed.length + " card(s) skipped: their Live price changed since the review (" + rc.changed.slice(0, 5).map((c) => c.it.name + " now " + usd(c.live)).join(", ") + (rc.changed.length > 5 ? ", …" : "") + ").", "warn");
      }
      if (!rc.keep.length) return fail("nothing left to change.");
      const expect = {}; rc.keep.forEach((i) => { expect[i.sku] = i.nw; });
      log("Checking Staged is empty…");
      const st = await readStaged();
      if (st.why) return fail(st.why + ".");
      if (st.rows.length) return fail("Staged already holds " + st.rows.length + " card(s). Move to Live would take those live too, so this stops. Move or clear them on the Pricing page, then try again.");
      log("Opening the Pricing page in a background tab…");
      tabId = await pricingTab();
      const csv = puSubsetCSV(live, expect), d = new Date(), p2 = (x) => ("0" + x).slice(-2);
      const filename = (undo ? "CardComp undo " : con ? "CardComp pricing page " : curve ? "CardComp price curve " : "CardComp price update ") + p2(d.getMonth() + 1) + "-" + p2(d.getDate()) + " " + p2(d.getHours()) + p2(d.getMinutes()) + ".csv";
      log("TCGplayer reads the " + rc.keep.length.toLocaleString("en-US") + " prices…");
      const cv = await inPage(tabId, puTcgConvert, { csv });
      if (!cv.ok) return fail(cv.why + ".");
      const probs = puCheckConverted(cv.list, expect);
      if (probs.length) return fail("TCGplayer read the file differently from the review, so nothing was sent: " + probs.join("; ") + ".");
      log("TCGplayer reads all " + cv.list.length.toLocaleString("en-US") + " exactly as reviewed.", "ok");
      if (dry) { RAN = { stop: "check only" }; log("Check only: nothing was sent to TCGplayer.", "ok"); return; }
      // old prices for undo: kept aside now, they become "Put back" only once this run reaches Live
      const pending = undo ? null : { v: 2, at: new Date().toISOString(), rows: rc.keep.map((i) => [i.sku, i.cur, i.nw, i.name]) };
      log("Importing to Staged…");
      const up = await inPage(tabId, puTcgUpload, { list: cv.list, filename });
      if (up.staged) stagedId = up.id;
      if (!up.ok) return fail(up.why + ".");
      stagedId = up.id;
      log("Staged " + up.count.toLocaleString("en-US") + " prices" + (up.messages.length ? " (TCGplayer said: " + up.messages.slice(0, 3).join("; ") + ")" : "") + ".");
      if (up.refused.length) {
        const nm = {}; rc.keep.forEach((i) => { nm[i.sku] = i.name; });
        log(up.refused.length + " card(s) TCGplayer refused (\"does not match product details\"), left at their old price: " + up.refused.slice(0, 5).map((id) => (nm[id] || id)).join(", ") + (up.refused.length > 5 ? ", …" : "") + ".", "warn");
        up.refused.forEach((id) => { delete expect[id]; });
      }
      log("Checking Staged holds exactly this update…");
      let mm = ["not read"];
      for (let i = 0; i < 4 && mm.length; i++) { if (i) await new Promise((r) => setTimeout(r, 3000)); mm = puStagedMatch(await readText(STAGED_URL, "the Staged export"), expect); }
      if (mm.length) return fail("Staged doesn't match the update, so it was NOT moved to Live: " + mm.join("; ") + ".");
      log("Moving to Live…");
      const mv = await inPage(tabId, puTcgMove, { id: up.id });
      if (!mv.ok) return fail(mv.why + ".");
      moved = true;
      // the outcome and the record to log are kept the moment the move went through, before anything below can throw
      const sent0 = rc.keep.filter((i) => expect[i.sku] != null);
      RAN = { moved: (mv.res && mv.res.update) || sent0.length, sent: sent0.map((i) => [i.sku, i.cur, expect[i.sku]]) };
      const pend0 = { at: new Date().toISOString(), undo: !!undo, curve, rows: sent0.map((i) => i.mine ? [i.sku, i.cur, expect[i.sku], "y"] : [i.sku, i.cur, expect[i.sku]]), holds: [], run: {} };
      pendSet(pend0);
      if (con) conWent(con, sent0, plan.left);
      mixSent(undo, curve, sent0);
      if (undo) rc.keep.forEach((i) => { if (S.appr && S.appr.list && S.appr.list[i.sku] && Math.abs(S.appr.list[i.sku].p - i.cur) < 0.005) { noSet(i.sku, "keep"); } });   // put back: not filled in again
      else rc.keep.forEach((i) => { if (!i.mine && expect[i.sku] != null) noSet(i.sku, "sheet"); });   // reviewed, but you sent the sheet's price
      if (pending && con) log("The old prices are on the Pricing page, under History.");
      else if (pending) { undoSet(pending, curve); log("Old prices saved (Put back / Download undo file)."); }
      log("Moved to Live: " + mv.res.update.toLocaleString("en-US") + " updated" + (mv.res.error.length ? ", " + mv.res.error.length + " error(s): " + mv.res.error.slice(0, 3).join("; ") : "") + (mv.res.warning.length ? ", warnings: " + mv.res.warning.slice(0, 3).join("; ") : "") + ".", mv.res.error.length ? "warn" : "ok");
      // what to log once it shows on Live: kept in this page's storage, so "Check Live again" can finish it later
      const went0 = {}; rc.keep.forEach((i) => { if (expect[i.sku] != null) went0[i.sku] = 1; });
      const holds = undo || !plan ? [] : plan.held.map((i) => [i.sku, i.cur, i.nw, i.hold, "held"])
        .concat(plan.kept.filter((i) => i.hold).map((i) => [i.sku, i.cur, i.nw, i.hold, "held"]))
        .concat(rc.keep.filter((i) => i.hold && went0[i.sku]).map((i) => [i.sku, i.cur, i.mine ? i.sheetNw : i.nw, i.hold, i.mine ? "your price" : "applied anyway"]));
      const run = { skipped: rc.changed.length, refused: up.refused.length, notTaken: 0,
        held: plan ? plan.held.length + plan.kept.filter((i) => i.hold).length : 0, forced: holds.filter((h) => h[4] === "applied anyway").length,
        mine: rc.keep.filter((i) => i.mine && went0[i.sku]).length,
        photo: plan ? plan.photo.length : 0, custom: plan ? plan.custom.length : 0 };
      const sentRows = rc.keep.filter((i) => went0[i.sku]).map((i) => [i.sku, i.cur, expect[i.sku]]);
      RAN = { moved: mv.res.update, sent: sentRows };
      if (!undo) { const qty = {}; rc.keep.forEach((i) => { qty[i.sku] = i.qty || 0; });
        roundSave({ auto: !!(plan && plan.auto), kind: con ? "console" : curve ? "curve" : "", moved: mv.res.update, sent: sentRows, qty, held: holds.filter((h) => h[4] === "held").map((h) => [h[0], h[1], h[2], h[3]]) }); }
      pendSet(Object.assign({}, pend0, { holds, run }));
      // TCGplayer's Live export can lag the move (Dec 20: 0 of 3,504 showed 8 s after "3,504 updated"): read it for up to 5 minutes
      log("Checking Live… (TCGplayer can take a few minutes to show moved prices)");
      await new Promise((r) => setTimeout(r, LIVE_WAIT[0]));
      for (let i = 0; ; i++) {
        const r = await logTaken(await readLive());
        if (!r.left || i >= LIVE_WAIT[1]) break;
        log("Live shows " + r.took.toLocaleString("en-US") + " of " + r.all.toLocaleString("en-US") + " so far…");
        await new Promise((res) => setTimeout(res, LIVE_WAIT[2]));
      }
    } catch (e) { if (moved) log("After the move: " + e.message + ". The prices were moved to Live; press Check Live again later.", "warn"); else fail(e.message + "."); }
    finally {
      if (tabId) chrome.tabs.remove(tabId, () => void chrome.runtime.lastError);
      lockUI(false); paintApply();
    }
  }

  // ---------------- A round with no one looking (Derek, 2026-12-22: "autonomously make that update without my intervention but
  // if there's any risk tag me in") ----------------
  // Starts only when all three hold: the switch below is on (his click), the worker's alarm opened this page as #auto, and
  // left a ticket under 3 minutes old (used once). It presses nothing a person could not: the same pricing step, then the same
  // run as Apply with nothing ticked and nothing typed, minus what puAutoPlan makes wait. Any stop leaves prices as they were.
  const AUTO_TICKET_MS = 3 * 60e3;
  const autoGet = async () => { const a = (await get(["puAuto"])).puAuto; return a && typeof a === "object" ? a : {}; };
  /** A round by itself that stopped marks the Automatic tab, whichever tab is open. */
  function markAuto() { const w = ["cvlast", "autolast"].some((id) => $(id).dataset.state === "warn"), b = $("tab-auto"); if (w) b.dataset.mark = "!"; else delete b.dataset.mark; b.title = w ? "The last run by itself stopped: open to see why" : ""; }
  async function paintAuto() {
    autoGet().then((a) => { const n = $("subauto"); if (n) n.hidden = a.on !== true && a.curve !== true; });
    const x = await get(["puAuto", "puAutoLast", "puRoundErr"]), a = x.puAuto || {}, l = x.puAutoLast;
    $("autoon").checked = a.on === true;
    $("autohr").value = String(Number.isInteger(a.hour) ? a.hour : 6);
    $("autohr").disabled = a.on !== true && a.curve !== true;
    const when = l && l.at ? new Date(l.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
    $("autolast").textContent = (a.on === true ? "On: one round a day, while Chrome is open on this computer." : "Off: prices change only when you press Apply.") +
      (when && (a.on === true || /^stopped/.test(l.res || "")) ? " Last one " + when + ": " + (l.res || "started") + "." : "") + (x.puRoundErr && x.puRoundErr.why ? " The last record wasn't saved to GitHub (" + x.puRoundErr.why + ")." : "");
    $("autolast").dataset.state = l && /^stopped/.test(l.res || "") ? "warn" : ""; markAuto();
  }
  $("autoon").onchange = async () => { const a = await autoGet(); await set({ puAuto: { on: $("autoon").checked === true, curve: a.curve === true, hour: Number.isInteger(a.hour) ? a.hour : 6 } }); paintAuto(); };
  $("autohr").onchange = async () => { const a = await autoGet(), h = parseInt($("autohr").value, 10); await set({ puAuto: { on: a.on === true, curve: a.curve === true, hour: h >= 0 && h <= 23 ? h : 6 } }); paintAuto(); };

  async function autoRound() {
    // one ticket, one round: taken under a lock, so two pages opened together can't both hold it
    const x = await navigator.locks.request("pu-auto-ticket", async () => {
      const y = await get(["puAuto", "puAutoGo", "puUrl", "puKey"]);
      await new Promise((res) => chrome.storage.local.remove("puAutoGo", res));
      return y;
    }), go = x.puAutoGo;
    const age = go && typeof go.at === "number" ? Date.now() - go.at : -1;
    if (!x.puAuto || (x.puAuto.on !== true && x.puAuto.curve !== true) || !(age >= 0 && age < AUTO_TICKET_MS)) return false;   // opened by hand: the page as usual
    document.body.dataset.auto = "1";
    const cvOK = x.puAuto.curve === true ? await curveAuto(x.puAuto.on !== true) : true;
    if (x.puAuto.on !== true) return true;
    if (!cvOK) { await set({ puAutoLast: { at: new Date().toISOString(), res: "stopped: the price curve stopped first" } }); return true; }   // the curve's own report says why
    const M = { kind: "full", items: [], sent: [], wait: 0, before: 0 };
    const end = async (res, o) => {
      await set({ puAutoLast: { at: new Date().toISOString(), res } });
      await mailRun(Object.assign(M, { res, why: o && o.stop && !o.quiet ? o.stop : "" }));
      if (o) await roundSave(Object.assign({ auto: true, sent: [] }, o));
      paintAuto();
      // a stop that needs him keeps the tab, so the reason is on screen when he looks
      if (!o || !o.stop || o.quiet) setTimeout(() => chrome.tabs.getCurrent((t) => { if (t && !S.busy) chrome.tabs.remove(t.id, () => void chrome.runtime.lastError); }), 4000);
    };
    const stop = (why, held) => { log("By itself: stopped, nothing was sent. " + why, "err"); return end("stopped: " + why, { stop: why, held: held || [] }); };
    place(false);
    if (!x.puUrl || !x.puKey) return stop("The Pull Sheet isn't connected on this page."), true;
    if (S.busy) return stop("The page was busy."), true;
    // a round still waiting to show on Live is finished first; if it still isn't there, no new round on top of it
    if (pendGet()) {
      const got = await navigator.locks.request("pu-apply", { ifAvailable: true }, async (lk) => {
        if (!lk) return false;
        try { lockUI(true); await logTaken(await readLive()); } catch (e) { /* stops below */ } finally { lockUI(false); }
        return true;
      });
      if (!got) return stop("Another Price update or Intake page was working."), true;
      const pp = pendGet();
      if (pp) return stop(pp.rows.length ? "The last round's prices haven't all shown on Live yet (press Check Live again)." : "The last round isn't in the Pull Sheet's record yet (press Log this round in the Pull Sheet)."), true;
    }
    const bad = await priceNow();
    if (bad) return stop(bad), true;
    if (S.curve && S.curve.list && (S.curve.list.why || Date.now() - Date.parse(S.curve.list.at) > 24 * 3600e3)) return stop("The price curve's list is old or incomplete" + (S.curve.list.why ? " (" + S.curve.list.why + ")" : "") + ", so cards on it can't all be told apart."), true;
    if (!S.curve || S.curve.why) return stop("The price curve's list couldn't be checked (" + ((S.curve && S.curve.why) || "no list") + ")."), true;
    if (!S.appr || !S.appr.list || S.appr.why) return stop("Your reviewed prices couldn't be checked (" + ((S.appr && S.appr.why) || "no list") + ")."), true;
    const L = S.last, ex = puExport(L.text), items = puJoin(ex.rows, L.resp);
    const A = puAutoPlan(L, items, spared(items), Date.now());
    const held = A.wait.map(([i, why]) => [i.sku, i.cur, i.nw, String(why)]);
    const rvN = A.plan.kept.filter((i) => i.reviewed).length;
    // across days: what rounds by themselves took off in the last 7 days, plus this one, has its own limit
    const before = items.reduce((t, i) => t + (i.cur > 0 && i.qty > 0 ? i.cur * i.qty : 0), 0);
    const downNow = A.send.reduce((t, i) => t + (i.dir === "down" && i.qty > 0 ? (i.cur - i.nw) * i.qty : 0), 0);
    const sum = ((await get(["puAutoSum"])).puAutoSum || []).filter((r) => Array.isArray(r) && Date.now() - r[0] < 7 * 864e5 && r[1] >= 0);
    const week = sum.reduce((t, r) => t + r[1], 0) + downNow;
    M.before = before; M.wait = held.length; M.items = A.send;
    if (!A.stop && before > 0 && week > before * PU_AUTO.week) A.stop = "rounds by themselves have taken $" + Math.round(week).toLocaleString("en-US") + " off your listed value in 7 days with this one, more than they may (" + Math.round(PU_AUTO.week * 100) + "%): look the prices over and press Apply yourself";
    if (A.stop) {
      if (A.quiet) { log("By itself: nothing to change today.", "ok"); return end("nothing to change", { stop: A.stop, quiet: true, held }), true; }
      return stop(A.stop.charAt(0).toUpperCase() + A.stop.slice(1) + ".", held), true;
    }
    S.filter = "hold"; paint();
    // what waits is logged as held: the sheet's own holds as they are, this round's extra waits with their reason
    const waits = A.wait.filter(([i]) => !i.hold).map(([i, why]) => Object.assign({}, i, { hold: String(why) }));
    const plan = Object.assign({}, A.plan, { auto: true, send: A.send, held: A.plan.held.concat(waits) });
    await applyRun(A.send, ex.rows, false, false, plan);
    const r = RAN || { stop: "the run ended without a result" }; M.sent = r.sent || []; M.mid = !!r.stop;
    if (!r.stop) await set({ puAutoSum: sum.concat([[Date.now(), Math.round(downNow * 100) / 100]]).slice(-30) });
    if (r.stop) return end("stopped: " + r.stop, { stop: r.stop, held }), true;   // applyLocked has said why on screen
    return end("sent " + r.sent.length.toLocaleString("en-US") + " price changes, " + held.length.toLocaleString("en-US") + " wait for you" + (rvN ? ", " + rvN + " reviewed left alone" : "")), true;
  }

  // ---------------- The List at table (Derek, 2026-12-25: "I can go in there and manually update a field. Once that field is updated, it updates the listing
  // logic ... for that specific category"). Boxes under the grid: what a typical card of each kind starts at. Saved to the private repo (price-curve/list-at.json) by its own button or
  // by "Get today's prices"; the daily prices and the Pull Sheet's new uploads both read it there. A list made with other numbers is refused.
  const LIST_URL = "https://api.github.com/repos/pm-derek/cardcomp-data/contents/price-curve/list-at.json";
  const LA = { saved: null, want: null, sha: "", why: "", busy: false };   // saved = { base, typed }; want = what the boxes say, by "low5": a number, or null when it can't be used
  const laEach = (f) => PU_LIST.rows.forEach((r) => PU_LIST.cols.forEach((c) => f(r, c, r + c)));
  const laWant = (t) => { const o = {}; laEach((r, c, k) => { o[k] = t.typed[r][c]; }); return o; };
  const laChanged = () => { let n = 0; if (LA.saved && LA.want) laEach((r, c, k) => { if (LA.want[k] !== LA.saved.typed[r][c]) n++; }); return n; };
  const laBad = () => { let b = ""; if (LA.saved && LA.want) laEach((r, c, k) => { if (!b && !puListIn(LA.saved.base[r][c], LA.want[k])) b = k; }); return b; };
  const laName = (r, c) => MIX_ROWS.find((x) => x[0] === r)[1] + ", " + MIX_COLS.find((x) => x[0] === "p" + c)[1];
  const laRange = (b) => [Math.ceil(b * (1 - PU_LIST.max) - 1e-9), Math.floor(b * (1 + PU_LIST.max) + 1e-9)];
  async function listCall(opt, q) {
    const tok = (await get(["ghToken"])).ghToken; if (!tok) throw new Error("no GitHub key saved on the Home page");
    const ac = new AbortController(), stop = setTimeout(() => ac.abort(), 15000);
    try { return await fetch(LIST_URL + (q || ""), Object.assign({ cache: "no-store", signal: ac.signal }, opt, { headers: Object.assign({ Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" }, opt && opt.body ? { "Content-Type": "application/json" } : {}) })); }
    catch (e) { throw new Error(e.name === "AbortError" ? "no answer in 15 s" : e.message); } finally { clearTimeout(stop); }
  }
  /** Reads the saved table. Numbers you have typed and not saved yet stay. */
  async function listRead() {
    const old = LA.saved, mine = laChanged() > 0; let clash = false;
    try {
      const r = await listCall(null, "?ref=main"); if (!r.ok) throw new Error("GitHub answered " + r.status);
      const j = await r.json(), t = puListAt(JSON.parse(atob(String(j.content || "").replace(/\s/g, "")))); if (!t) throw new Error("the saved table can't be right");
      const w = laWant(t); clash = false;
      if (mine) laEach((r, c, k) => {   // only the boxes typed here: another tab's stay. The same box in both: the saved one shows
        if (LA.want[k] === old.typed[r][c]) return;
        if (t.typed[r][c] !== old.typed[r][c]) clash = true; else { w[k] = LA.want[k]; w[k + "t"] = LA.want[k + "t"]; }
      });
      Object.assign(LA, { saved: t, want: w, sha: String(j.sha || ""), why: "" });
    } catch (e) { LA.saved = null; LA.why = e.message; if (!mine) LA.want = null; }
    if (self.MIX) MIX.paint();
    return !clash;
  }
  /** Saves what the boxes say, if it changed. Throws when it can't: then nothing is read and no list is made. */
  async function listSave() {
    if (!laChanged()) return false;
    const bad = laBad(); if (bad) throw new Error("one of your List at numbers can't be used: fix the red box at the top of the page");
    const to = { base: LA.saved.base, typed: {} }, said = []; laEach((r, c, k) => { (to.typed[r] = to.typed[r] || {})[c] = LA.want[k]; if (LA.want[k] !== LA.saved.typed[r][c]) said.push(laName(r, c) + " " + LA.want[k] + "%"); });
    const t = puListAt(to); if (!t) throw new Error("the List at numbers can't be right");
    const r = await listCall({ method: "PUT", body: JSON.stringify({ message: "List at: " + said.join("; ").slice(0, 300), branch: "main", sha: LA.sha, content: btoa(JSON.stringify({ v: 1, base: t.base, typed: t.typed, at: new Date().toISOString() })) }) });
    if (r.status === 409 || r.status === 422) { LA.want = null; LA.saved = null; await listRead(); throw new Error("the List at numbers were changed somewhere else: look at them at the top of the page, then try again"); }
    if (!r.ok) throw new Error("your List at numbers couldn't be saved (GitHub answered " + r.status + ")");
    LA.sha = String(((await r.json()).content || {}).sha || ""); LA.saved = t; WANT = null;   // a list still being worked out is from before them
    if (self.MIX) MIX.paint();
    return true;
  }
  /** Throws unless this list was made with the saved numbers: prices never go out on others than the page shows. */
  function listFits(c) {
    if (!LA.saved) throw new Error("your List at numbers can't be read (" + (LA.why || "not read yet") + "), so it isn't clear which ones these prices use: try again");
    if (!c.list || c.list.why || (c.list.listAt !== "odd" && puListSame(c.list.listAt, LA.saved, PU_LIST.daily))) return;   // a list with a reason of its own to stop says that one
    throw new Error("the list was made with other List at numbers than the saved ones: press Get today's prices for a new one");
  }
  /** A changed number: the list on screen was made with the old ones, so it goes. */
  function listStale() { if (S.cv) { S.cv = null; paintCurve(); $("cvnote").textContent = "You changed your List at numbers. Get the prices again to see what they do."; } }
  function listNote(note, save) {
    const n = laChanged(), bad = laBad();
    note.className = "bnote" + (LA.why || bad || /^Not/.test(LA.said || "") ? " warn" : "");
    if (bad) { const r = PU_LIST.rows.find((x) => bad.startsWith(x)), c = bad.slice(r.length), g = laRange(LA.saved.base[r][c]); note.textContent = laName(r, c) + ": a whole number from " + g[0] + " to " + g[1]; }
    else note.textContent = LA.why ? "Can't change these now: " + LA.why : LA.busy ? "Saving…" : n ? n + (n === 1 ? " number" : " numbers") + " not saved yet" : LA.said || "";
    save.hidden = !n; save.disabled = !!bad || LA.busy || S.busy;
  }
  function listTable() {
    const out = el("div", "la"), ready = !!(LA.saved && LA.want);
    const hd = el("div", "mr lhd"), h = el("div", "mh", "List at"), note = el("span", "bnote"), save = el("button", "", "Save"); note.setAttribute("role", "status");
    h.title = "What a typical card of each kind starts at. Every card in the box moves by the same share, so older sets and duplicates keep their extra. Your floors, $4.99, $49.99 and 1 cent under another seller's Direct price still come after it. It never moves your bids.";
    save.type = "button"; save.dataset.b = "lasave"; save.onclick = async () => {
      if (LA.busy || S.busy) return; LA.busy = true; LA.said = ""; listNote(note, save);
      try { if (await listSave()) LA.said = "Saved as starting prices. New uploads and your next daily prices use them; cards still come down after 30 days without a sale."; } catch (e) { LA.said = "Not saved: " + e.message; }
      LA.busy = false; MIX.paint(); };
    const say = el("div", "lsay"); say.append(el("span", "", "What a typical card starts at. Your price plan on the Pricing page comes first for near mint and LP cards at $5 and up, so change those there."), note, save); hd.append(h, say); out.append(hd);
    PU_LIST.rows.forEach((r) => {
      const row = el("div", "mr lrow"); row.append(el("div", "mh", MIX_ROWS.find((x) => x[0] === r)[1]), el("div", "mc top"));
      PU_LIST.cols.forEach((c) => {
        const d = el("div", "mc"), k = r + c, base = ready ? LA.saved.base[r][c] : 0, x = el("input"); x.type = "text"; x.inputMode = "numeric"; x.maxLength = 3; x.dataset.b = "la" + k; x.disabled = !ready || LA.busy || S.busy;
        x.value = ready ? (LA.want[k] == null ? LA.want[k + "t"] || "" : LA.want[k]) : ""; x.setAttribute("aria-label", "List at, " + laName(r, c) + ", % of market");
        const mark = () => { const v = LA.want[k]; x.classList.toggle("bad", !puListIn(base, v)); x.classList.toggle("on", v !== base); x.setAttribute("aria-invalid", String(!puListIn(base, v))); u.textContent = v !== base ? "usual " + base : ""; };
        const u = el("span", "u"); d.append(x, el("span", "p", "%"), u);
        if (ready) { mark(); x.title = "Usual: " + base + "%" + (PU_LIST.daily.includes(c) ? "" : ". New uploads only: after that, the Pull Sheet prices these.");
          x.oninput = () => { if (S.busy || LA.busy) return MIX.paint(); const t = x.value.trim(); LA.want[k] = /^\d{1,3}$/.test(t) ? Number(t) : null; LA.want[k + "t"] = t; LA.said = ""; mark(); listNote(note, save); if (PU_LIST.daily.includes(c)) listStale(); };
          x.onkeydown = (e) => { if (e.key === "Enter" && !save.hidden && !save.disabled) save.click(); }; }
        row.append(d);
      }); out.append(row);
    });
    const ft = el("div", "mr lft"); ft.append(el("div", "mh", ""), el("div", "mc top")); ["New uploads only", "Daily prices and new uploads", "Daily prices and new uploads", "Daily prices and new uploads"].forEach((t) => ft.append(el("div", "mc", t))); out.append(ft);
    listNote(note, save); return out;
  }
  if (self.MIX) MIX.foot("daily", listTable);

  // ---------------- New-card price curve (Derek, 2026-12-23: "try it out on the next cohort of cards and see how it behaves") ----
  // The private repo works the steps out (price-curve/); this page checks each one against Live as read now (puCurvePlan) and
  // sends them through the same run as Apply. Started by the buttons here, or once a day by itself with its own switch.
  const CV_FRESH = 30 * 60e3;
  /** Another round's record (still to show on Live, or to log) is finished first: a curve run would replace it. */
  const cvBusy = () => { const p = pendGet(); if (!p || p.curve) return false; log("Not yet: " + (p.rows.length ? "the last full round's prices haven't all shown on Live" : "the last full round isn't in the Pull Sheet's record yet") + ". Press \"" + $("recheck").textContent + "\" first.", "warn"); return true; };
  // The numbers beside each card (Derek, 2027-01-01: "I want to understand lowest listed, lowest direct, median of recent sales, just everything we said before"):
  // card-facts.js, the same as on the Pricing page. Read only once a list is on screen, and never in the way of it: without them the list works as before.
  const NB = { ids: {}, cut: null, paid: {}, state: "", miss: false, noIds: false, open: {}, why: "" };   // miss = a file could not be read: asked again with the next list
  const nbRead = CF.reader($("curve"), () => NB.ids, (sku) => nbDraw(sku), () => S.busy || !!CD);
  const nbItem = (sku) => { const cv = S.cv; return cv ? (cv.ask || []).concat(cv.send).find((i) => i.sku === sku) : null; };
  function nbDraw(sku) {
    const e = $("curve").querySelector('[data-fx="' + sku + '"]'), i = e && nbItem(sku); if (!i) return;
    const f = nbRead.got.get(sku), p = NB.paid[sku], jp = /Japan/.test(i.line || "");
    CF.draw(e, { name: i.name, cond: i.cond || "", lang: jp ? "Japanese" : "English", cur: i.cur, nw: i.nw, market: i.market, dl: i.dl }, f, NB.cut, !f && (NB.state !== "done" || nbRead.can(sku)),
      p ? { v: p.reduce((a, b) => a + b, 0) / p.length, n: p.length, of: Math.max(i.qty, p.length) } : null, NB.state === "done" ? NB.why : "…", "Press Get them again to retry", NB.noIds ? "Sales and listings couldn't be looked up. Press Get them again to retry" : "");
  }
  async function nbLoad() {
    if (NB.state) return; NB.state = "busy";
    const tok = (await get(["ghToken"])).ghToken, rd = async (p) => {
      const ac = new AbortController(), stop = setTimeout(() => ac.abort(), 20000);
      try { const r = await fetch("https://api.github.com/repos/pm-derek/cardcomp-data/contents/" + p + "?ref=main", { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github.raw" }, cache: "no-store", signal: ac.signal }); return r.ok ? await r.json() : null; } catch (_) { return null; } finally { clearTimeout(stop); } };
    const [P, K, D] = tok ? await Promise.all([rd("cohorts/pids.json"), rd("price-curve/console.json"), rd("cohorts/cohorts.json")]) : [];
    const F = K && K.facts, ok = (x) => typeof x === "number" && x > 0;
    NB.noIds = !(P && P.v === 1 && P.ids); NB.ids = (P && P.v === 1 && P.ids) || {}; NB.why = ""; NB.cut = F && [F.days, F.sales, F.sellers, F.near].every(ok) ? F : null; NB.paid = {};
    // copies still for sale with a cost on record (cohorts.json: row = [card, .., 5: day sold or -1, .., 7: cost]; card[15] = SKU)
    if (D && D.v === 1 && Array.isArray(D.sku) && Array.isArray(D.rows)) D.rows.forEach((r) => { const c = D.sku[r[0]], s = c && String(c[15]); if (s && r[5] < 0 && r[7] > 0) (NB.paid[s] = NB.paid[s] || []).push(r[7]); });
    else NB.why = "Couldn't be read";
    NB.state = "done"; NB.miss = !P || !K || !D; $("curve").querySelectorAll("[data-fx]").forEach((e) => nbDraw(e.dataset.fx)); nbRead.pump();
  }
  /** The row under a card's own row. */
  function nbRow(i, tr) { const r = el("tr", "fxr"), td = el("td"), e = el("div", "fx"); td.colSpan = 7; e.dataset.fx = i.sku; td.append(e); r.append(td); tr.classList.add("hasfx"); return r; }
  /** Reads the list and Live, and checks every step. -> { send, skip, stop, quiet, at } */
  async function curveLook(got) {   // got: the list just waited for, so an older copy can't slip in on a second read
    S.curve = got || await readCurve(); S.appr = await readApproved();
    const no = (stop, quiet) => ({ send: [], skip: [], stop, quiet: !!quiet, at: Date.now() });
    if (S.curve.why) return no("the curve's list couldn't be read (" + S.curve.why + ")");
    if (!S.curve.list) return no("no cards on the curve yet", true);
    if (!S.appr.list || S.appr.why) return no("your reviewed prices couldn't be checked (" + (S.appr.why || "no list") + ")");
    if (!S.curve.list.rows.length) return no("no steps due", true);   // rows holds the ones that wait for a tick too
    return Object.assign(puCurvePlan(await readLive(), S.curve.list, S.appr.list, Date.now(), await backGet()), { at: Date.now(), plan: S.curve.list.plan });
  }
  const curvePlan = (cv, auto) => ({ curve: true, auto: !!auto, send: cv.send, held: [], kept: [], photo: [], custom: [] });
  const cvVal = (i) => ({ name: i.name, cur: i.cur, nw: i.nw, d: i.diff, pct: pctOf(i.diff, i.cur), market: i.market, age: i.age });
  function paintCurve() {
    const L = S.curve && S.curve.list, n = L ? Object.keys(L.on).length : 0, cv = S.cv, fresh = cv && Date.now() - cv.at < CV_FRESH;
    const pick = cv ? puCurvePick(cv, cv.tick) : { send: [], stop: "" }, asks = (cv && cv.ask) || [], go = pick.send, left = asks.length + (cv ? cv.send.length : 0) - go.length;
    // a running step's own line stays; what stopped the last press comes before anything about the list itself
    const out = cv && cv.skip.length ? " " + cv.skip.length + " left out (" + cv.skip.slice(0, 3).map(([i, w]) => i.name + ": " + w).join("; ") + (cv.skip.length > 3 ? "; …" : "") + ")." : "";
    if (!S.busy) $("cvnote").textContent = cv && cv.stop ? "Nothing to send: " + cv.stop + "." + out
      : S.curve && S.curve.why ? "Couldn't read the curve's list: " + S.curve.why + "."
      : !n ? "No cards on it yet." : n.toLocaleString("en-US") + " card" + (n > 1 ? "s" : "") + " on it. " +
        (cv ? (go.length + " price change" + (go.length === 1 ? "" : "s") + " ready, " + sgn(r2(go.reduce((t, i) => t + i.usd, 0))) + " in total." + (left ? " " + left + " more wait" + (left > 1 ? "" : "s") + " for your tick below." : "") + (fresh ? "" : " This list is over 30 minutes old: get the prices again to send.")) +
          out
          : "Press the button for today's list.");
    $("cvsee").textContent = cv ? "Get them again" : "Get today's prices"; $("cvsee").className = cv && (cv.send.length || (cv.ask && cv.ask.length)) && fresh ? "" : "main";
    mixNext("daily", cv && fresh ? go : []);
    $("cvwrap").hidden = !(cv && cv.send.length); $("cvrows").replaceChildren(); $("cvask").hidden = !asks.length; $("cvarows").replaceChildren();
    const cvLine = (i) => {
      const tr = el("tr"), c = el("td"); c.append(el("div", "nm", i.name), el("div", "dim", [i.cond, i.qty > 1 ? i.qty + " copies" : "", i.set, i.num ? "#" + i.num : ""].filter(Boolean).join(" · ")));
      const V = cvVal(i); tr.append(c, el("td", "n", usd(i.cur)), el("td", "n nw", usd(i.nw)), ...chgCells(V.d, V.pct), el("td", "n", usd(i.market)), el("td", "n", String(i.age))); return tr;
    };
    if (cv) sorted("cv", cv.send, cvVal).forEach((i) => {
      const tr = cvLine(i), on = !!NB.open[i.sku], b = el("button", "fxb", on ? "Hide numbers" : "Numbers"); b.type = "button"; b.dataset.nb = i.sku; b.setAttribute("aria-expanded", String(on)); b.setAttribute("aria-label", (on ? "Hide" : "Show") + " numbers for " + i.name);
      b.onclick = () => { NB.open[i.sku] = !on; paintCurve(); const again = $("cvrows").querySelector('[data-nb="' + i.sku + '"]'); if (again) again.focus(); };
      tr.firstChild.append(b); $("cvrows").append(tr); if (on) $("cvrows").append(nbRow(i, tr));
    });
    if (asks.length) $("cvaskh").textContent = asks.length + " card" + (asks.length > 1 ? "s wait" : " waits") + " for your tick: over $" + PU_CURVE.tick + ", a big cut, or the market looks off (it fell, or is far from your price). Tick the ones to send. A card you leave alone keeps its price." + (pick.stop ? " Untick some: " + pick.stop + "." : "");
    if (asks.length) sorted("cva", asks, cvVal).forEach((i) => {
      const tr = cvLine(i), td = tr.firstChild, lb = el("label", "tick"), x = el("input"); x.type = "checkbox"; x.checked = !!(cv.tick && cv.tick[i.sku]); x.disabled = S.busy || !!CD || !fresh; x.setAttribute("aria-label", "Send " + i.name + " at " + usd(i.nw)); x.dataset.sku = i.sku;
      x.onchange = () => { if (S.busy || CD) { x.checked = !x.checked; return; } cv.tick = Object.assign({}, cv.tick, { [i.sku]: x.checked }); paintCurve(); const again = $("cvarows").querySelector('[data-sku="' + i.sku + '"]'); if (again) again.focus(); };
      lb.append(x, el("span", null, "")); lb.lastChild.append(...td.childNodes); td.append(lb);
      const w = (L && L.look && L.look[i.sku]) || (Math.max(i.market, i.cur) > PU_CURVE.tick ? "over $" + PU_CURVE.tick : "marked for a look"); lb.lastChild.append(el("div", "dim why", w.charAt(0).toUpperCase() + w.slice(1))); $("cvarows").append(tr, nbRow(i, tr));
    });
    const nb = $("curve").querySelectorAll("[data-fx]"); nb.forEach((e) => nbDraw(e.dataset.fx)); nbRead.watch(); if (nb.length) nbLoad();
    if (!CD) { $("cvgo").hidden = !pick.send.length || !!pick.stop || !fresh; if (pick.send.length) $("cvgo").textContent = "Send " + pick.send.length + " price" + (pick.send.length > 1 ? "s" : ""); }
    const u = undoGet(true); if (!CD) { $("cvundo").hidden = !u; if (u) $("cvundo").textContent = "Put back the " + u.rows.length + " curve prices from " + when(u.at); }
    if (!S.busy) ["cvsee", "cvgo", "cvundo"].forEach((id) => { $(id).disabled = false; });
    get(["puAuto", "puCurveLast"]).then((x) => {
      const on = !!(x.puAuto && x.puAuto.curve === true), l = x.puCurveLast; $("cvon").checked = on;
      $("cvlast").textContent = (on ? "On: prices of cards on the curve change once a day without you. Cards over $" + PU_CURVE.tick + ", big cuts, cards whose market looks off, and drops on cards under " + PU_CURVE.young + " days with no Direct price wait for you. Your Sales Tracker e-mails you the evening before when a card is worth a look, and after each run." : "Off: these prices change only when you press Send.") + (l && l.at ? " Last by itself " + when(l.at) + ": " + l.res + "." : "");
      $("cvlast").dataset.state = l && /^stopped/.test(l.res || "") ? "warn" : ""; markAuto();
    });
  }
  const r2 = (x) => Math.round(x * 100) / 100;

  // ---------------- The list from the Pricing page (Derek, 2026-12-28: "accumulate changes and then create the price update") ----
  // pcPlan: the list console.js left here on his press. pcSent: what went Live from it, so that page takes it off its waiting list.
  // Both live in this extension's own page storage. Checked against Live as read now (puConsolePlan), sent only by the button here.
  const conPlan = () => { try { return JSON.parse(localStorage.getItem("pcPlan") || "null"); } catch (_) { return null; } };
  const conSent = () => { try { const a = JSON.parse(localStorage.getItem("pcSent") || "[]"); return Array.isArray(a) ? a.filter((x) => x && Array.isArray(x.rows)) : []; } catch (_) { return []; } };
  /** What its sends took off the listed value in the last 7 days. */
  const conTook = () => conSent().filter((x) => Date.now() - x.at < 7 * 864e5).reduce((t, x) => t + (x.down > 0 ? x.down : 0), 0);
  /** {sku: 1} for cards a send from this computer moved in the last 6 days. */
  function conRecent() {
    const o = {}, add = (at, rows) => { if (Date.now() - at < 6 * 864e5) rows.forEach((r) => { o[r[0]] = 1; }); };
    conSent().forEach((x) => add(x.at, x.rows)); [undoGet(true), undoGet()].forEach((u) => { if (u && Array.isArray(u.rows)) add(Date.parse(u.at), u.rows); });
    return o;
  }
  /** Written the moment the move went through: from here on the list can't be offered again. sent: the items that went. */
  function conWent(plan, sent, held) {
    const usdOf = (a) => r2(a.reduce((t, i) => t + (i.nw - i.cur) * (i.qty || 0), 0));
    localStorage.setItem("pcSent", JSON.stringify(conSent().concat([{ id: plan.id, at: Date.now(), kind: plan.kind, of: plan.of || 0, keys: plan.keys || [], say: plan.say || [], held,
      down: -usdOf(sent.filter((i) => i.nw < i.cur)), d: usdOf(sent), rows: sent.map((i) => [i.sku, i.cur, i.nw]) }]).slice(-60)));
    localStorage.removeItem("pcPlan");
  }
  const conStop = (stop) => { S.con = { send: [], skip: [], stop, at: Date.now() }; };
  async function conLook() {
    const plan = conPlan(); if (!plan || S.busy) return;
    $("con").hidden = false; lockUI(true); S.con = null; $("conote").textContent = "Checking each price against Live…";
    try {
      const p = pendGet();   // an earlier send is finished first: this one would replace its record
      if (p) {
        await logTaken(await readLive());
        const q = pendGet();
        if (q && (!q.curve || Date.now() - Date.parse(q.at) < 3600e3)) throw new Error("your last price update hasn't all shown on Live yet. Wait a few minutes, press \"" + $("recheck").textContent + "\", then check again");
      }
      S.appr = await readApproved(); if (!S.appr.list || S.appr.why) throw new Error("your reviewed prices couldn't be checked (" + (S.appr.why || "no list") + ")");
      S.con = Object.assign(puConsolePlan(await readLive(), plan, S.appr.list, Date.now(), conTook() + (plan.other > 0 ? plan.other : 0), conRecent()), { at: Date.now(), plan });
    } catch (e) { conStop(e.message); } finally { lockUI(false); paintCon(); }
  }
  /** Photo listings ticked in the same review: TCGplayer's price upload skips them, so they are the second step, on their own page. */
  const conNext = () => { try { const p = JSON.parse(localStorage.getItem("ptPlan") || "null"); return p && p.v === 1 && Array.isArray(p.rows) && Date.now() - p.at < 30 * 60e3 ? p.rows.length : 0; } catch (_) { return 0; } };
  function paintCon() {
    const c = S.con, plan = conPlan(), nx = conNext(); $("conext").hidden = !nx || !!S.busy; $("conext").textContent = "Next: " + nx + " Chinese and Korean price" + (nx > 1 ? "s" : ""); $("conext").classList.toggle("main", !plan); if (!c || (!plan && !S.busy)) { if (!S.busy && !$("colog").children.length) $("con").hidden = true; else if (!plan) { $("cowrap").hidden = true; ["cogo", "coagain"].forEach((id) => { $(id).hidden = true; }); $("conot").textContent = "Back to Pricing"; } return; }
    const why = {}; c.skip.forEach(([, w]) => { why[w] = (why[w] || 0) + 1; });
    const out = c.skip.length ? " " + c.skip.length + " left out: " + Object.keys(why).map((w) => why[w] + " " + w).join(", ") + "." : "";
    const up = c.send.filter((i) => i.dir === "up").length;
    $("conote").textContent = c.stop ? "Nothing to send: " + c.stop + "." + out : c.send.length + " price" + (c.send.length > 1 ? "s" : "") + " ready (" + (c.send.length - up) + " down, " + up + " up), " + sgn(r2(c.send.reduce((t, i) => t + i.usd, 0))) + " in total." + out;
    $("cowrap").hidden = !c.send.length; $("corows").replaceChildren();
    sorted("co", c.send, cvVal).forEach((i) => {
      const tr = el("tr"), td = el("td"), V = cvVal(i); td.append(el("div", "nm", i.name), el("div", "dim", [i.cond, i.qty > 1 ? i.qty + " copies" : "", i.set, i.num ? "#" + i.num : ""].filter(Boolean).join(" · ")));
      tr.append(td, el("td", "n", usd(i.cur)), el("td", "n nw", usd(i.nw)), ...chgCells(V.d, V.pct), el("td", "n", usd(i.market))); $("corows").append(tr);
    });
    if (!CD) { $("cogo").hidden = !c.send.length; $("cogo").textContent = "Send " + c.send.length + " price" + (c.send.length > 1 ? "s" : ""); }
  }
  $("coagain").onclick = () => conLook();
  $("conot").onclick = () => { if (S.busy) return; ["pcPlan", "ptPlan"].forEach((k) => localStorage.removeItem(k)); location.href = "console.html"; };
  $("conext").onclick = () => { if (!S.busy) location.href = "photo.html#plan"; };
  $("cogo").onclick = () => {
    const c = S.con; if (S.busy && !CD) return;
    if (!CD && (!c || !c.send.length || !conPlan() || conPlan().id !== c.plan.id || Date.now() - c.at > 10 * 60e3)) { conLook(); return; }
    countdown($("cogo"), $("cogo").textContent, async () => {
      await applyRun(c.send, null, false, false, Object.assign(curvePlan(c), { con: c.plan, left: (c.plan.held || 0) + c.skip.length }));
      S.con = conPlan() ? null : S.con; paintCon(); if (conPlan()) { $("cogo").hidden = true; $("cowrap").hidden = true; $("conote").textContent = "Not sent. The reason is below. Check again when it's sorted out."; }
      paintCurve();
    }, 10);
  };
  $("cvon").onchange = async () => { const a = await autoGet(); await set({ puAuto: { on: a.on === true, curve: $("cvon").checked === true, hour: Number.isInteger(a.hour) ? a.hour : 6 } }); paintAuto(); paintCurve(); };
  // One button (Derek, 2026-12-24: "We should have a single stream"): read Live -> the private repo works the list out from that
  // very read -> every price checked against Live. An older list is never shown as today's: no new list, no Send.
  const CV_WAIT = window.__puCurveWait || [5000, 36];   // looks for the new list every 5 s, up to 3 minutes
  let WANT = null;   // the read whose list is still being worked out: a second press goes on waiting instead of reading again
  async function freshList(say) {
    if (!WANT || Date.now() - WANT.t > 10 * 60e3) {
      say("1 of 3: reading your TCGplayer prices…");
      const r = await Promise.race([new Promise((res) => chrome.runtime.sendMessage({ type: "cardcomp-pc-run" }, (x) => res(chrome.runtime.lastError ? null : x))), new Promise((res) => setTimeout(res, 120e3))]);
      if (!r) throw new Error("reading your prices gave no answer: press the button again");
      if (!r.ok) throw new Error(/signed out/.test(r.why || "") ? "you're signed out of TCGplayer: sign in to the Seller Portal, then press the button again" : "couldn't read your prices (" + (r.why || "no reason given") + ")");
      if (!r.wrote || !(Date.parse(r.at) > 0)) throw new Error("your prices were read but couldn't be saved for the pricing rules (" + (r.why || "no reason given") + ")");
      WANT = { at: Date.parse(r.at), t: Date.now() };
    }
    say("2 of 3: working out new prices (about a minute)…");
    let last = "";
    for (let i = 0; i < CV_WAIT[1]; i++) {
      const c = await readCurve();
      if (!c.why && c.list && Date.parse(c.list.at) >= WANT.at) { WANT = null; return c; }
      last = c.why;
      await new Promise((r) => setTimeout(r, CV_WAIT[0]));
    }
    throw new Error("the new list isn't ready yet" + (last ? " (" + last + ")" : "") + ": press the button again in a minute");
  }
  $("cvsee").onclick = async () => {
    if (S.busy) return;
    const say = (t) => { $("cvnote").textContent = t; };
    place(true); $("alog").replaceChildren(); S.cv = null; paintCurve(); lockUI(true);
    try {
      // a send that hasn't all shown on Live yet: a read now would work from its old prices
      const p = pendGet();
      if (p && p.curve) {
        say("Checking your last send…"); const now = {}; ((await logTaken(await readLive())).off || []).forEach((o) => { now[o.sku] = o.live; });
        const q = pendGet(), left = q ? q.rows : [], late = left.filter((r) => Math.abs(now[r[0]] - r[1]) < 0.005);   // still at the old price
        // Live lags a send by minutes. A price still not there an hour on (or changed since, or sold) is named and no longer waited for.
        if (late.length && Date.now() - Date.parse(p.at) < 3600e3) throw new Error("your last send hasn't all shown on Live yet: try again in a few minutes");
        if (left.length) log(left.length + " price" + (left.length > 1 ? "s" : "") + " from your last send never showed on Live (changed or sold since, or TCGplayer kept the old one). Today's list looks at them again.", "warn");
      }
      if (!await listRead()) throw new Error("the List at numbers were changed somewhere else: look at them at the top of the page, then try again");
      if (laChanged()) { say("Saving your List at numbers…"); await listSave(); }
      const got = await freshList(say);
      listFits(got);
      say("3 of 3: checking each price against Live…");
      nbRead.again(); if (NB.state === "done" && NB.miss) NB.state = ""; S.cv = await curveLook(got);
    } catch (e) { S.cv = { send: [], skip: [], stop: e.message, at: Date.now() }; } finally { lockUI(false); fillApproved(); paint(); paintCurve(); }
  };
  $("cvgo").onclick = () => {
    const cv = S.cv, go = cv ? puCurvePick(cv, cv.tick) : { send: [] }; if (!CD && (!cv || !go.send.length || go.stop || S.busy || Date.now() - cv.at > CV_FRESH)) { paintCurve(); return; }
    place(true); if (!CD && cvBusy()) return;
    countdown($("cvgo"), $("cvgo").textContent, async () => {
      // the numbers can have changed in another tab since this list was made
      try { await listRead(); if (laChanged()) throw new Error("a List at number isn't saved yet: get the prices again"); listFits(S.curve); }
      catch (e) { S.cv = null; paintCurve(); log("Stopped, nothing was sent: " + e.message, "err"); return; }
      const mark = cv.plan; S.cv = null; await applyRun(go.send, null, false, false, curvePlan(Object.assign({}, cv, { send: go.send })));
      if (RAN && !RAN.stop) await set({ puCurveSeen: mark });      // these percentages he has seen: from here on the switch may use them
      paintCurve(); });
  };
  $("cvundo").onclick = () => {
    const u = undoGet(true); if (!u || (S.busy && !CD)) return;
    place(true); if (!u.rows.every(UNDO_OK)) { log("Stopped: the saved old prices don't look right, so nothing was put back.", "err"); return; }
    if (!CD && cvBusy()) return;
    countdown($("cvundo"), $("cvundo").textContent, async () => {
      S.cv = null; const b = await backGet(); u.rows.forEach(([sku]) => { b[sku] = 1; }); await set({ puCurveBack: b, puCurveSeen: "" });   // before the send: a run that dies midway can't be repeated by tomorrow's
      await applyRun(u.rows.map(([sku, old, nw, name]) => ({ sku, cur: nw, nw: old, name })), null, false, true, curvePlan({ send: [] })); paintCurve();
    });
  };
  /** The run's report for the e-mail: kept in the extension's storage, filed by auto-bg.js, sent by the Sales Tracker. Never stops a run. */
  async function mailRun(o) {
    try { const a = (await get(["puMailRuns"])).puMailRuns; await set({ puMailRuns: (Array.isArray(a) ? a : []).concat([puRunMail(o, Date.now())]).slice(-6) }); } catch (e) { console.warn("run report: " + e.message); }
  }
  /** The curve with no one looking: only from a ticket (autoRound), only with its own switch on. -> false when it stopped. */
  async function curveAuto(close) {
    const M = { kind: "curve", items: [], sent: [], wait: 0, before: 0 };
    const end = async (res, o) => {
      await set({ puCurveLast: { at: new Date().toISOString(), res } });
      await mailRun(Object.assign(M, { res, why: (o && o.stop) || "" }));
      if (o) await roundSave(Object.assign({ auto: true, kind: "curve", sent: [] }, o));
      paintCurve();
      if (close && !(o && o.stop && !o.quiet)) setTimeout(() => chrome.tabs.getCurrent((t) => { if (t && !S.busy) chrome.tabs.remove(t.id, () => void chrome.runtime.lastError); }), 4000);
      return !(o && o.stop && !o.quiet);
    };
    const stop = (why, ran) => { if (!ran) log("Price curve: stopped, nothing was sent. " + why, "err"); M.mid = !!ran; return end("stopped: " + why, { stop: why }); };   // ran: the run has said on screen what happened
    if (S.busy) return stop("the page was busy");
    place(true);
    try {
      if (pendGet()) {
        await navigator.locks.request("pu-apply", { ifAvailable: true }, async (lk) => { if (lk) { lockUI(true); try { await logTaken(await readLive()); } finally { lockUI(false); } } });
        if (pendGet()) return stop("the last round isn't finished (press Check Live again)");
      }
      await listRead(); let cv = await curveLook(), old = "";
      // numbers saved since the last read: that list is from before them, so a new one is made first
      try { if (S.curve && S.curve.list && !S.curve.list.why) listFits(S.curve); } catch (e) { old = e.message; }
      if (old && LA.saved) { lockUI(true); try { const got = await freshList((t) => { $("cvnote").textContent = t; }); listFits(got); cv = await curveLook(got); } finally { lockUI(false); } }
      M.before = cv.before || 0; M.wait = (cv.ask || []).length;
      if (cv.stop) return cv.quiet ? end("nothing to change") : stop(cv.stop);
      if (!cv.send.length) return end("nothing to change, " + cv.ask.length + " wait for your tick");      // those never go by themselves
      listFits(S.curve);
      // counted with the full rounds by themselves
      const sum = ((await get(["puAutoSum"])).puAutoSum || []).filter((r) => Array.isArray(r) && Date.now() - r[0] < 7 * 864e5 && r[1] >= 0);
      const al = puCurveAlone(cv, S.curve.list.plan, (await get(["puCurveSeen"])).puCurveSeen, sum.reduce((t, r) => t + r[1], 0));
      M.wait = al.left + cv.ask.length; M.items = al.send; M.soft = S.curve.list.soft;
      if (!al.send.length) return end("nothing to change, " + (al.left + cv.ask.length) + " wait for you");
      if (al.stop) return stop(al.stop);
      await applyRun(al.send, null, false, false, curvePlan(Object.assign({}, cv, { send: al.send }), true));
      const r = RAN || { stop: "the run ended without a result" }; M.sent = r.sent || [];
      if (!r.stop) await set({ puAutoSum: sum.concat([[Date.now(), al.down]]).slice(-30) });
      return r.stop ? stop(r.stop, true) : end("sent " + r.sent.length + " prices" + (cv.skip.length ? ", " + cv.skip.length + " left out" : "") + (al.left ? ", " + al.left + " drops on newer cards wait for you" : ""));
    } catch (e) { return stop(e.message); }
  }

  $("dry").onclick = () => { const J = job(); if (!J || J.block || S.busy) return; place(false); applyRun(J.plan.send, J.rows, true, false); };
  const UNDO_OK = (r) => Array.isArray(r) && typeof r[0] === "string" && r[1] > 0 && r[1] <= PU_APPLY.maxPrice && r[2] > 0;
  $("go").onclick = async () => {
    const J = job(); if (!CD && (!J || J.block || S.busy)) return;
    place(false);
    if (!CD) {   // prices approved (or withdrawn) since this page read them: show them first, never send past them
      lockUI(true);
      let a; try { a = await readApproved(); } finally { lockUI(false); }
      const newWhy = a.why && a.why !== (S.appr || {}).why;
      if ((a.sig !== (S.appr || {}).sig || newWhy) && !(S.noRev && !a.list)) {
        S.appr = a; S.noRev = false; fillApproved(); S.filter = "review"; paint(); fold(2, false); $("alog").replaceChildren();
        log(a.why ? "Stopped: couldn't check your reviewed prices again (" + a.why + "). See the note above the list; press Apply again to go on. Nothing was sent." : "Stopped: your reviewed prices changed since this page read them. Look the list over, then press Apply again. Nothing was sent.", "warn"); return;
      }
      paintApply();
    }
    countdown($("go"), "Apply to TCGplayer", () => { const K = job(); if (!K || K.block) { lockUI(false); log("Stopped: " + (K ? K.block : "no review") + ".", "err"); paintApply(); return; } applyRun(K.plan.send, K.rows, false, false, K.plan); });
  };
  $("undo").onclick = async () => {
    const u = undoGet(); if (!u || (S.busy && !CD)) return;
    place(false);
    if (!CD && unlogged()) { log("Not yet: " + unlogged() + ".", "warn"); return; }
    if (!u.rows.every(UNDO_OK)) { log("Stopped: the saved old prices don't look right (a $0 or missing price), so nothing was put back.", "err"); return; }
    // put back = set the old price where Live still shows the price this run set
    countdown($("undo"), $("undo").textContent, () => applyRun(u.rows.map(([sku, old, nw, name]) => ({ sku, cur: nw, nw: old, name })), null, false, true));
  };
  $("recheck").onclick = async () => {
    const p = pendGet(); if (!p || S.busy) return;
    $("recheck").parentElement.after($("alog")); lockUI(true); $("alog").replaceChildren();
    try {
      log("Reading Live…");
      const r = await logTaken(await readLive());
      if (r.left) log(r.took.toLocaleString("en-US") + " of " + r.all.toLocaleString("en-US") + " new prices are Live. " + r.left.toLocaleString("en-US") + " not yet: " + r.off.slice(0, 8).map((o) => o.sku + " wants " + usd(o.want) + ", Live " + usd(o.live)).join(", ") + (r.off.length > 8 ? ", …" : "") + ". Try again in a few minutes; if they never show, look at them on the Pricing page.", "warn");
    } catch (e) { log("Couldn't read Live: " + e.message + ".", "err"); }
    finally { lockUI(false); paintApply(); }
  };
  $("undocsv").onclick = async () => {
    const u = undoGet(); if (!u) return; place(false);
    let rows; try { rows = await readLive(); } catch (e) { log("Couldn't make the undo file: " + e.message + ".", "err"); return; }
    const old = {}; u.rows.forEach(([sku, o]) => { old[sku] = o; });
    const a = el("a"); a.href = URL.createObjectURL(new Blob([puSubsetCSV(rows, old)], { type: "text/csv" }));
    a.download = "Undo price update " + new Date(u.at).toISOString().slice(0, 16).replace(/[T:]/g, "-") + ".csv"; document.body.append(a); a.click(); a.remove();
  };

  async function load() {
    const c = await get(["puUrl", "puKey"]);
    if (!c.puUrl || !c.puKey) { showSetup(); return; }
    $("setup").hidden = true; $("review").hidden = false;
    try { S.last = JSON.parse(localStorage.getItem("puLast") || "null"); } catch (_) { S.last = null; }
    pickLoad(); S.filter = "";
    listRead();
    S.curve = await readCurve(); S.appr = await readApproved(); fillApproved();
    // a round applied with 0.9.51-0.9.52 that Live didn't show in time was never logged: its undo record (no v) lists it
    const u = undoGet();
    if (u && !u.v && !pendGet() && Date.now() - Date.parse(u.at) < 3 * 864e5 && Array.isArray(u.rows)) {
      pendSet({ at: u.at, undo: false, rows: u.rows.filter(UNDO_OK).map((r) => r.slice(0, 3)), holds: [], run: {} });
      undoSet(Object.assign({}, u, { v: 2 }));
    }
    const pe = pendGet(); place(!pe || !!pe.curve);
    paint(); paintRecheck(); paintAuto(); paintCurve();
    fold(1, !!S.last && Date.now() - Date.parse(S.last.at) < STALE_MS);
    if (location.hash === "#console") { history.replaceState(null, "", location.pathname); await conLook(); }
    if (location.hash === "#auto") { history.replaceState(null, "", location.pathname); 
      autoRound().catch(async (e) => { log("By itself: stopped. " + e.message, "err"); set({ puAutoLast: { at: new Date().toISOString(), res: "stopped: " + e.message } }); await mailRun({ kind: "full", res: "stopped", why: e.message, mid: true }); })
        .then((ran) => (ran === false ? null : set({ puMailDone: new Date().toISOString() })));   // no mark = the tab closed or the computer slept midway: the e-mail says so
    }
  }
  chrome.storage.onChanged.addListener((ch, area) => { if (area === "local" && (ch.puAuto || ch.puAutoLast || ch.puRoundErr || ch.puCurveLast)) { paintAuto(); paintCurve(); } });
  sortHead("cv", "cvrows", paintCurve); sortHead("cva", "cvarows", paintCurve); sortHead("co", "corows", paintCon); sortHead("all", "rows", paint);
  load();
})();
