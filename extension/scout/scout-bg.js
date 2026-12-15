// SCOUT: good streamers (Derek, 2026-12-15). CardComp sends the sellers whose streams gave Derek a good net per hour
// (index.html scoutList); this keeps them in chrome.storage.local "scoutSellers" for scout.js, which outlines their live
// shows on the Whatnot pages Derek opens. Read-only: nothing here fetches Whatnot or opens a tab.
// Only CardComp's own pages reach this (cardcomp.js on pm-derek.github.io, the side panel's iframe); the list is checked
// field by field anyway, since it ends up drawn on Whatnot pages.
const SCOUT_NAME = /^[A-Za-z0-9_.-]{2,40}$/;
function scoutClean(msg) {
  if (!msg || !Array.isArray(msg.list)) return null;
  const num = (v) => (typeof v === "number" && isFinite(v) ? Math.round(v) : null);
  const list = [];
  for (const o of msg.list.slice(0, 100)) {
    if (!o || typeof o.s !== "string" || !SCOUT_NAME.test(o.s)) continue;
    const hr = num(o.hr); if (hr == null) continue;
    list.push({ s: o.s, hr, net: num(o.net), wins: num(o.wins), min: num(o.min), sell: num(o.sell), last: num(o.last), tier: o.tier === "great" ? "great" : "good" });
  }
  return { at: num(msg.at) || Date.now(), base: num(msg.base), list };
}
function scoutHandle(msg, reply) {
  if (!msg || msg.type !== "cardcomp-scout-sellers") return false;
  const v = scoutClean(msg);
  if (!v) { reply({ ok: false }); return true; }
  chrome.storage.local.set({ scoutSellers: v }, () => reply({ ok: true, n: v.list.length }));
  return true;
}
