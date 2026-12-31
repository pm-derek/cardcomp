// CardComp extension pages: the shared top bar, and the state shown on each step's number.
// Display only. It reads classes and text the page's own script already set and writes two attributes for the
// stylesheet (data-state on a step, data-s on a status line). It never calls the extension, the Pull Sheet or TCGplayer,
// never changes a control, and builds the bar with textContent only.
(() => {
  const here = location.pathname.replace(/^.*\/extension\//, "/").replace(/\/cohorts\.html$/, "/console.html");   // Cohorts is a view of Pricing
  const root = /\/(pricing|feedback|recog|ship)\//.test(location.pathname) ? "../" : "";
  const TABS = [["Home", "options.html"], ["Pull sheet", "ship/pull.html"], ["Intake", "pricing/intake.html"], ["Language scans", "pricing/lang.html"], ["Pricing", "pricing/console.html"], ["Price update", "pricing/update.html"], ["CN / KR", "pricing/photo.html"],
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
