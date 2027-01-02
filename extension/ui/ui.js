// CardComp extension pages: the shared top bar, and the state shown on each step's number.
// Display only. It reads classes and text the page's own script already set and writes two attributes for the
// stylesheet (data-state on a step, data-s on a status line). It never calls the extension, the Pull Sheet or TCGplayer,
// never changes a control, and builds the bar with textContent only.
(() => {
  const here = location.pathname.replace(/^.*\/extension\//, "/").replace(/\/cohorts\.html$/, "/console.html").replace(/\/lang\.html$/, "/intake.html");   // Cohorts is a view of Pricing
  const root = /\/(pricing|feedback|recog|ship)\//.test(location.pathname) ? "../" : "";
  const TABS = [["Home", "options.html"], ["Pull sheet", "ship/pull.html"], ["Intake", "pricing/intake.html"], ["Pricing", "pricing/console.html"], ["Price update", "pricing/update.html"], ["CN / KR", "pricing/photo.html"],
    ["Price check", "pricing/drift.html"], ["Customers", "feedback/customers.html"]];
  const nav = document.createElement("nav"); nav.className = "ccnav"; nav.setAttribute("aria-label", "CardComp tools");
  const brand = document.createElement("a"); brand.className = "brand"; brand.href = root + "options.html"; brand.textContent = "CardComp";
  const dot = document.createElement("i"); dot.textContent = "."; brand.append(dot); nav.append(brand);
  TABS.forEach(([name, file]) => {
    const a = document.createElement("a"); a.className = "tab"; a.href = root + file; a.textContent = name;
    if (here.endsWith("/" + file) || here.endsWith("/" + file.split("/").pop())) { a.classList.add("on"); a.setAttribute("aria-current", "page"); }
    nav.append(a);
  });
  try { const v = chrome.runtime.getManifest().version; const s = document.createElement("span"); s.className = "ver"; s.textContent = "v" + v; nav.append(s); } catch (_) {}
  document.body.prepend(nav);
  const on = nav.querySelector(".on"); if (on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = on.offsetLeft + on.offsetWidth - nav.clientWidth + 24;   // a narrow window: the open page's tab is in sight

  // a step's state, from the status line its script writes: running (ends "…"), stopped (.err), done (.ok or "✓ ...")
  const stateOf = (e) => {
    if (!e) return "";
    const t = e.textContent.trim();
    if (!t) return "";
    if (e.classList.contains("err")) return "err";
    if (e.classList.contains("warn")) return "warn";
    if (e.classList.contains("ok") || /^✓/.test(t)) return "ok";
    if (/(…|\.\.\.)$/.test(t)) return "busy";
    return "";
  };
  const set = (e, k, v) => { if (e.getAttribute(k) !== v) { if (v) e.setAttribute(k, v); else e.removeAttribute(k); } };
  const paint = () => {
    document.querySelectorAll(".bar > span[id]").forEach((s) => set(s, "data-s", stateOf(s) === "busy" ? "busy" : ""));
    document.querySelectorAll(".step[data-status], .step[data-done]").forEach((st) => {
      let s = st.dataset.status ? stateOf(document.getElementById(st.dataset.status)) : "";
      // data-ok names the element that proves the step is done: the status line alone then only shows trouble or work
      if (st.dataset.ok) { const o = stateOf(document.getElementById(st.dataset.ok)); if (s === "ok" || !s) s = o === "ok" ? "ok" : (s === "ok" ? "" : s); }
      if (!s && st.dataset.done && document.querySelector(st.dataset.done)) s = "ok";
      set(st, "data-state", s);
    });
  };
  // while a step is working, the other pages open in a new tab, so a stray click on the bar can't leave a run halfway
  nav.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a");
    if (a) a.target = document.querySelector('.step[data-state=busy], .bar > span[data-s=busy]') ? "_blank" : "";
  }, true);
  const main = document.querySelector("main");
  if (!main || !document.body.classList.contains("cc")) return;
  let due = false;
  new MutationObserver(() => { if (due) return; due = true; requestAnimationFrame(() => { due = false; paint(); }); })
    .observe(main, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class"] });
  paint();
})();

/** A Roca scan photo, for looking (Derek, 2026-12-30: "the card image you show is the stock image, not the scanned image. We
 *  need to show both"). A plain <img> on an extension page didn't show it on his Chrome (before the extension had leave to
 *  read that host): the photo most likely needs his TCGplayer sign-in, which a picture tag on another site doesn't carry.
 *  So the page fetches it itself, signed in, and says why when it can't. Chrome's host permission covers the whole host
 *  whatever path the manifest names, so the fence is the address check here: digits only, this one file name.
 *  -> Promise of a picture address. A failure is remembered for a minute, so a redraw doesn't ask again. */
const ccScanPic = (() => {
  const got = new Map(), bad = new Map();
  return (url) => {
    if (!/^https:\/\/ql-api\.tcgplayer\.com\/images\/\d{1,15}\/\d{1,15}\/thumb\.jpg$/.test(String(url))) return Promise.reject(new Error("not a scan photo"));
    const b = bad.get(url); if (b && Date.now() - b.at < 60000) return Promise.reject(b.e);
    if (!got.has(url)) {
      const p = (async () => {
        let r;
        try { r = await fetch(url, { credentials: "include", referrerPolicy: "no-referrer" }); }
        catch (_) { throw new Error("TCGplayer didn't answer for the scan photo. Reload the extension if you just updated it."); }
        if (r.redirected || r.status === 401 || r.status === 403) throw new Error("TCGplayer wants a sign-in for the scan photo" + (r.redirected ? "" : " (" + r.status + ")") + ". Sign in to the Seller Portal in this Chrome, then read the batch again.");
        if (!r.ok) throw new Error("The scan photo didn't load (TCGplayer answered " + r.status + ").");
        const bl = await r.blob();
        if (!/^image\/(jpeg|png|webp)/i.test(bl.type) || bl.size > 5e6) throw new Error("The scan photo came back as something that isn't a picture.");
        return URL.createObjectURL(bl);
      })();
      got.set(url, p); p.catch((e) => { got.delete(url); bad.set(url, { at: Date.now(), e }); });
    }
    return got.get(url);
  };
})();
/** Fill an <img> with a scan photo once it is near the screen (a 600-scan batch doesn't ask for 600 at once). When it can't
 *  load, the img is swapped for a box of the same size that says so (reason on hover). */
const ccScanSee = typeof IntersectionObserver === "function" ? new IntersectionObserver((es) => {
  es.forEach((e) => { if (!e.isIntersecting) return; ccScanSee.unobserve(e.target); const f = e.target.ccLoad; e.target.ccLoad = null; if (f) f(); });
}, { rootMargin: "600px" }) : null;
function ccScanInto(im, url) {
  const load = () => ccScanPic(url).then((src) => { im.src = src; }, (e) => {
    const d = document.createElement("div"); d.className = "noscan"; d.textContent = "No scan photo"; d.title = String(e && e.message || e);
    d.dataset.why = d.title; if (im.parentNode) im.replaceWith(d);
  });
  if (ccScanSee) { im.ccLoad = load; ccScanSee.observe(im); } else load();
}
