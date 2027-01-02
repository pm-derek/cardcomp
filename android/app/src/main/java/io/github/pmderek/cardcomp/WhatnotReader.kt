package io.github.pmderek.cardcomp

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.content.Intent
import android.graphics.Rect
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * The phone twin of extension/whatnot.js: reads the Whatnot app's view tree instead of the web page's DOM.
 * Phase 0: [dump], a text listing of every window on screen (class, id, text, bounds, flags), saved under
 * files/dumps, so the lot reader and the bid fill (phase 1) can be written from what Whatnot's Android app really
 * shows. Dumps are taken by themselves (Derek, 2026-10-23: pulling down the notification mid-stream is not a thing
 * he will do): while a Whatnot live screen is up ("Say something" chat box), whenever the auction words on screen
 * change (timer start, bids, Sold / won, Custom bid sheet, Awaiting next item), at most one per 8 s, 60 kept.
 * With a GitHub token saved, each dump is also uploaded to the private repo pm-derek/cardcomp-data (phone-dumps/),
 * where Claude reads them. Nothing here acts on the screen.
 */
class WhatnotReader : AccessibilityService() {
    companion object {
        @Volatile var instance: WhatnotReader? = null
        @Volatile var lastPackage: String = ""
        /** HTTP status of the last dump upload ("201" = saved in cardcomp-data), shown on the setup screen */
        @Volatile var lastUpload: String = ""
        fun connected(): Boolean = instance != null
    }

    override fun onServiceConnected() {
        instance = this
        serviceInfo = (serviceInfo ?: AccessibilityServiceInfo()).apply {
            flags = flags or AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS or AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS
        }
    }

    private val worker = android.os.HandlerThread("cardcomp-reader").apply { start() }
    private val bg = android.os.Handler(worker.looper)
    private var lastSig = ""
    private var lastDumpAt = 0L
    private val check = Runnable { autoDump() }
    private var lastPush = 0L
    private val push = Runnable { pushScreen() }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val p = event?.packageName?.toString() ?: return
        if (p.isEmpty() || p == packageName || p == "com.android.systemui") return
        lastPackage = p
        // a start whose answer is stuck: only once Whatnot is the window in front (not while the dialog is still up)
        if (p == WHATNOT && ConsentActivity.pendingSince != 0L &&
            (try { rootInActiveWindow?.packageName?.toString() == WHATNOT } catch (_: Exception) { false })) ConsentActivity.nudge(this)
        bg.removeCallbacks(check); bg.postDelayed(check, 1500)   // settle: Whatnot re-renders in bursts
        // the lot reader: at most ~3 snapshots a second, the last change always sent
        if (!bg.hasCallbacks(push)) bg.postDelayed(push, maxOf(0L, 350L - (System.currentTimeMillis() - lastPush)))
    }

    /** Every text on Whatnot's screen with its bounds, to the CardComp page (phone/bridge.js reads the lot from it,
     *  like extension/whatnot.js reads the web page). Only while a Whatnot live screen is up. */
    private fun pushScreen() {
        lastPush = System.currentTimeMillis()
        val svc = OverlayService.instance ?: return
        val all = try { nodes() } catch (_: Exception) { return }
        if (all.none { it.pkg == WHATNOT && LIVE.containsMatchIn(it.text) }) { svc.controls(NO_CONTROLS); try { listShows(all, svc) } catch (_: Exception) {}; return }   // chat minimized: the bid row still says it is live
        val arr = org.json.JSONArray()
        for (n in all) {
            // Whatnot's own window only (2026-10-30: in split screen the other half, Chrome on eBay / TCGplayer / CardComp,
            // was sent too, and its prices and headings were logged as $1,500 "wins")
            if (n.pkg != WHATNOT) continue
            // on screen only (2026-10-31 audit: 300 hidden nodes with a size in 159 dumps, a stale "Sold" / "X won!" under the
            // keyboard among them, read as a sale)
            if (!n.node.isVisibleToUser) continue
            if (n.text.isEmpty() || n.r.width() <= 0 || n.r.height() <= 0) continue
            arr.put(org.json.JSONObject().put("t", n.text.take(160)).put("l", n.r.left).put("y", n.r.top).put("r", n.r.right).put("b", n.r.bottom)
                .put("c", if (n.node.isClickable) 1 else 0))
            if (arr.length() > 600) break
        }
        svc.pushScreen(arr.toString())
        try { svc.controls(controls(all)) } catch (_: Exception) {}
    }

    /** The shows on Whatnot's list screen, as Derek scrolls it (▸ next room, 2027-01-02; layout from his screen copies that day):
     *  a tile is #show_item_<id>, its seller #show_item_host_<name>, the viewers are on #show_item_thumbnail, the title, category
     *  and tags below it. Texts only, sorted out in the page. Read only: nothing is tapped or scrolled. */
    private val SHOW = Regex("^show_item_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$", RegexOption.IGNORE_CASE)
    private var listSig = ""
    private var listAt = 0L
    private fun idOf(n: AccessibilityNodeInfo) = (n.viewIdResourceName ?: "").substringAfterLast('/')
    private fun listShows(all: List<N>, svc: OverlayService) {
        val arr = org.json.JSONArray()
        for (n in all) {
            if (n.pkg != WHATNOT) continue
            val id = SHOW.find(idOf(n.node))?.groupValues?.get(1) ?: continue
            if (!n.node.isVisibleToUser) continue
            var host = ""; val pic = org.json.JSONArray(); val under = org.json.JSONArray()
            fun walk(x: AccessibilityNodeInfo, d: Int, part: Int) {   // part: 0 under the picture, 1 the seller, 2 the picture
                if (d > 25) return
                val xi = idOf(x); var p = part
                if (xi.startsWith("show_item_host_")) { host = xi.removePrefix("show_item_host_"); p = 1 } else if (xi == "show_item_thumbnail") p = 2
                val t = (x.text ?: "").toString().replace('\n', ' ').trim().take(160)
                if (t.isNotEmpty() && p != 1) { val to = if (p == 2) pic else under; if (to.length() < 12) to.put(t) }
                for (i in 0 until x.childCount) { val c = try { x.getChild(i) } catch (_: Exception) { null } ?: continue; walk(c, d + 1, p) }
            }
            walk(n.node, 0, 0)
            arr.put(org.json.JSONObject().put("id", id.lowercase()).put("host", host).put("v", pic).put("x", under))
            if (arr.length() >= 40) break
        }
        if (arr.length() == 0) return
        val s = arr.toString(); val now = System.currentTimeMillis()
        if (s == listSig && now - listAt < 10000) return
        listSig = s; listAt = now
        svc.pushList(s)
    }

    /** Where Whatnot's key controls are (OverlayService.controls keeps only Whatnot's window now; the floor is gone): the Bid / Custom row and, on
     *  the Custom sheet, Submit and the amount box. [l, t, r, b, press]: press = 1 for a button Derek taps, 0 for the box.
     *  Plus Whatnot's window, for the card area in split screen. Bounds only; nothing is pressed. */
    private val NO_CONTROLS = "{\"c\":[]}"
    private val PRESS = Regex("""^(Custom|Bid \$[0-9,]+.*|Max bid added.*|Submit (Max |Exact )?Bid)$""", RegexOption.IGNORE_CASE)
    private fun controls(all: List<N>): String {
        val wn = all.filter { it.pkg == WHATNOT && it.node.isVisibleToUser && it.r.width() > 0 && it.r.height() > 0 }
        val out = org.json.JSONArray()
        val seen = HashSet<String>()
        fun add(r: Rect, press: Int) {
            if (r.width() <= 0 || r.height() <= 0) return
            val k = "${r.left},${r.top},${r.right},${r.bottom}"
            if (!seen.add(k)) return
            out.put(org.json.JSONArray().put(r.left).put(r.top).put(r.right).put(r.bottom).put(press))
        }
        for (n in wn) {
            if (!PRESS.matches(n.text)) continue
            val c = clickable(n.node)
            val r = Rect(); (c ?: n.node).getBoundsInScreen(r)
            // a clickable ancestor as wide as the screen is a container, not the button: keep the text's own bounds then
            add(if (c != null && r.height() < n.r.height() * 4) r else n.r, 1)
        }
        val submit = wn.firstOrNull { SUBMIT.matches(it.text) }
        if (submit != null) {
            val box = wn.filter { it.node.isEditable && it.r.bottom <= submit.r.top + 4 && submit.r.top - it.r.bottom < 600 && !it.text.startsWith("Say something", true) }
                .maxByOrNull { it.r.bottom }
            if (box != null) add(box.r, 0)
        }
        val win = Rect()
        try {
            val w = windows.firstOrNull { try { it.root?.packageName?.toString() == WHATNOT } catch (_: Exception) { false } }
            w?.getBoundsInScreen(win)
        } catch (_: Exception) {}
        val o = org.json.JSONObject().put("c", out)
        if (win.width() > 0) o.put("w", org.json.JSONArray().put(win.left).put(win.top).put(win.right).put(win.bottom))
        return o.toString()
    }

    /** auction words on screen, as a signature: a new one means a new state worth a dump */
    private val AUCTION = Regex("""^(Sold|Custom|Submit (Max |Exact )?Bid|Max Bid|Awaiting Next Item|Bid \$[0-9,]+.*|\$[0-9,]+|[0-9]{1,2}:[0-9]{2}|[0-9]+ Bids?|.* won!?|.* is winning!?|Won the auction!?|Set Max Bid.*|.*\b(coupons?|promo code|discount)\b.*)$""", RegexOption.IGNORE_CASE)   // coupon: dump the screen so its switch can be read (2026-10-31)
    private fun autoDump() {
        try {
            val texts = nodes().map { it.text }.filter { it.isNotEmpty() }
            if (texts.none { it.startsWith("Say something") }) return   // not a Whatnot live screen
            val sig = texts.filter { AUCTION.matches(it) }.map { if (Regex("^[0-9]{1,2}:[0-9]{2}$").matches(it)) "timer" else it }.distinct().sorted().joinToString("|")
            val now = System.currentTimeMillis()
            if (sig == lastSig || now - lastDumpAt < 8000) return
            lastSig = sig; lastDumpAt = now
            val txt = dump()
            upload(txt)
        } catch (_: Exception) {}
    }
    private fun collect(n: AccessibilityNodeInfo, out: MutableList<String>, depth: Int) {
        if (depth > 60 || out.size > 2000) return
        n.text?.toString()?.trim()?.takeIf { it.isNotEmpty() }?.let { out.add(it.replace('\n', ' ')) }
        for (i in 0 until n.childCount) { val c = try { n.getChild(i) } catch (_: Exception) { null } ?: continue; collect(c, out, depth + 1) }
    }

    // ---------------------------------------------------------------- the bid into Whatnot's Custom sheet (the phone twin of whatnot.js's fill)
    // Opens Custom, enters the amount, and stops: Derek presses Submit Max Bid. Never presses Submit or Bid.
    // Rules as on desktop: a lot already sold / "Awaiting Next Item" enters nothing; a max under the next bid ("Bid $5")
    // does not open the sheet ({why:"under", min}). The amount goes in by ACTION_SET_TEXT when the sheet's amount is a
    // text field; else by the sheet's − / + buttons, reading the amount back after every press (works whatever the step).
    private val WHATNOT = "com.whatnot_mobile"
    // The Custom sheet's button reads "Submit Max Bid" with its Max Bid switch on and "Submit Exact Bid" with it off
    // (2026-10-28 dumps: both); only the first was known, so with the switch off the sheet looked closed.
    private val SUBMIT = Regex("""^Submit (Max |Exact )?Bid$""", RegexOption.IGNORE_CASE)
    // A Whatnot live screen: its bid row, the Custom sheet, a sold lot or the chat box (the chat can be minimized)
    private val LIVE = Regex("""^(Custom|Submit (Max |Exact )?Bid|Awaiting Next Item|Sold|Bid \$[0-9,]+)$|^Say something|^Max bid added""", RegexOption.IGNORE_CASE)
    private class N(val node: AccessibilityNodeInfo, val text: String, val r: Rect, val pkg: String = "")
    private fun nodes(): List<N> {
        val out = ArrayList<N>()
        val wins = try { windows } catch (_: Exception) { null } ?: emptyList()
        val roots = wins.mapNotNull { try { it.root } catch (_: Exception) { null } }.filter { it.packageName?.toString() != packageName }
        fun walk(n: AccessibilityNodeInfo, d: Int, pkg: String) {
            if (d > 60 || out.size > 4000) return
            val r = Rect(); n.getBoundsInScreen(r)
            out.add(N(n, (n.text ?: n.contentDescription ?: "").toString().replace('\n', ' ').trim(), r, pkg))
            for (i in 0 until n.childCount) { val c = try { n.getChild(i) } catch (_: Exception) { null } ?: continue; walk(c, d + 1, pkg) }
        }
        for (r in (if (roots.isEmpty()) listOfNotNull(rootInActiveWindow) else roots)) walk(r, 0, r.packageName?.toString() ?: "")
        return out
    }
    private fun clickable(n: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        var c: AccessibilityNodeInfo? = n; var i = 0
        while (c != null && i < 6) { if (c.isClickable) return c; c = c.parent; i++ }
        return null
    }
    private val MONEY = Regex("""^\$\s?([0-9][0-9,]*)$""")
    private fun dollars(t: String): Int? = MONEY.find(t)?.groupValues?.get(1)?.replace(",", "")?.toIntOrNull()

    // its own thread: never queued behind a screen save or a screen push (a fill must land within a second or two)
    private val fillThread = android.os.HandlerThread("cardcomp-fill").apply { start() }
    private val fillBg = android.os.Handler(fillThread.looper)
    fun fillBid(amount: Int, done: (org.json.JSONObject) -> Unit) {
        fillBg.removeCallbacksAndMessages(null)   // a newer tap replaces one still waiting
        fillBg.post {
            val res = try { fill(amount) } catch (e: Exception) { org.json.JSONObject().put("ok", false).put("why", "error: ${e.message}") }
            done(res)
            // the screen as the fill left it, so the next fix is written from facts (uploaded with a token)
            if (!res.optBoolean("ok") && res.optString("why") !in setOf("sold", "under")) try { upload("custom fill: ${res.optString("why")}\n" + dump()) } catch (_: Exception) {}
        }
    }
    private fun fill(amount: Int): org.json.JSONObject {
        fun no(why: String) = org.json.JSONObject().put("ok", false).put("why", why)
        // Whatnot's window only (split screen puts Chrome or Claude beside it: Chrome's "Customize and control" once
        // matched as Custom). Live = its bid row or sheet is on screen; the chat box is often not readable, so it is not
        // required (28 of 31 failed fills before 2026-10-29 had Custom and "Bid $N" on screen and stopped here).
        fun wn() = nodes().filter { it.pkg == WHATNOT }
        var all = wn()
        if (all.none { LIVE.containsMatchIn(it.text) }) return no(if (all.isEmpty()) "Whatnot not on screen" else "Whatnot live screen not in front")
        if (all.any { it.text.equals("Awaiting Next Item", true) || it.text == "Sold" }) return no("sold")
        val next = all.mapNotNull { Regex("""^Bid \$([0-9,]+)""").find(it.text)?.groupValues?.get(1)?.replace(",", "")?.toIntOrNull() }.firstOrNull()
        if (next != null && amount < next) return no("under").put("min", next)
        if (all.none { SUBMIT.matches(it.text) }) {
            val customRx = Regex("^(custom|max bid added|edit max|increase max|your max)", RegexOption.IGNORE_CASE)
            fun findCustom() = all.firstOrNull { it.text.equals("Custom", true) } ?: all.firstOrNull { customRx.containsMatchIn(it.text) }
            var custom = findCustom()
            var w = 0
            while (custom == null && w < 10 && all.none { SUBMIT.matches(it.text) }) { Thread.sleep(100); all = wn(); custom = findCustom(); w++ }   // buttons still animating in
        }
        if (all.none { SUBMIT.matches(it.text) }) {
            val custom = (all.firstOrNull { it.text.equals("Custom", true) } ?: all.firstOrNull { Regex("^(custom|max bid added|edit max|increase max|your max)", RegexOption.IGNORE_CASE).containsMatchIn(it.text) })
                ?: return no("no Custom button on screen")
            val target = clickable(custom.node) ?: return no("Custom is not tappable")
            if (!target.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return no("Whatnot refused the tap on Custom")
            var t = 0
            while (t < 20) { Thread.sleep(100); all = wn(); if (all.any { SUBMIT.matches(it.text) }) break; t++ }
            if (all.none { SUBMIT.matches(it.text) }) return no("Custom sheet did not open")
        }
        var submit = all.first { SUBMIT.matches(it.text) }
        // Max bids only (Derek, 2026-10-29: "I'll never want an exact bid; check it is a max bid and correct it"): the sheet's
        // Max Bid switch off reads "Submit Exact Bid". Turn it on (the switch, else its row) and wait for "Submit Max Bid";
        // if it stays off the amount is still entered and the result says exact, so the small card warns before Submit.
        var exact = submit.text.contains("Exact", true)
        var switched = false
        if (exact) {
            val zone = all.filter { it.r.top >= submit.r.top - (submit.r.height() * 12) && it.r.bottom <= submit.r.bottom }
            val toggle = zone.firstOrNull { (it.node.viewIdResourceName ?: "").contains("toggle", true) }?.let { clickable(it.node) }
                ?: zone.firstOrNull { it.text.equals("Max Bid", true) }?.let { clickable(it.node) }
            if (toggle != null && toggle.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                var t = 0
                while (t < 12) {
                    Thread.sleep(100); all = wn()
                    val s2 = all.firstOrNull { SUBMIT.matches(it.text) }
                    if (s2 != null) submit = s2
                    if (s2 != null && !s2.text.contains("Exact", true)) { exact = false; switched = true; break }
                    t++
                }
            }
            // still off: enter nothing (Derek, 2026-10-29: "we shouldn't put in the price for me to accidentally bid incorrectly,
            // give me a signal"); the small card shows a red warning instead
            if (exact) return no("exact")
        }
        // the sheet: everything between its title row and Submit; the amount is the biggest "$N" there
        val sheet = all.filter { it.r.top >= submit.r.top - (submit.r.height() * 12) && it.r.bottom <= submit.r.bottom }
        // the amount box: the editable nearest above Submit, never the chat box ("Say something…" can sit in the zone)
        val edit = sheet.filter { it.node.isEditable && !it.text.contains("say something", true) && it.r.bottom <= submit.r.top + 4 }.maxByOrNull { it.r.top }
        if (edit != null) {
            // Clear, type, read back (2026-10-31 audit: $19 sent became a $1,919 max, $16 became $116: the box kept what was
            // in it, the fill said ok without looking, and the amount was pasted on top). Only an exact read-back is ok; a box
            // that will not hold the amount is cleared, so a wrong number never waits behind Submit.
            // An empty box reports its grey hint as its text, and Whatnot's hint is the minimum bid (Derek, 2026-11-08: "when
            // the suggested bid matches the stream's minimum it doesn't enter the amount"): the read-back took the hint "$3"
            // for a typed $3 and said ok with the box empty, and at other amounts the same empty box failed as "would not
            // hold". So the hint never counts, and a tap + paste is the fallback when typing will not stick.
            var box = edit.node
            fun setBox(v: String) = box.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,
                android.os.Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, v) })
            fun boxAmount(): Int? {
                if (!box.refresh()) {   // the node was re-made: find the box again
                    val e = wn().filter { it.node.isEditable && !it.text.contains("say something", true) && it.r.bottom <= submit.r.top + 4 && it.r.top >= submit.r.top - submit.r.height() * 12 }.maxByOrNull { it.r.top } ?: return null
                    box = e.node
                }
                if (box.isShowingHintText) return null
                return (box.text ?: "").toString().replace(Regex("[^0-9]"), "").toIntOrNull()
            }
            fun paste(v: String): Boolean {
                return try {
                    (getSystemService(android.content.ClipboardManager::class.java))?.setPrimaryClip(android.content.ClipData.newPlainText("bid", v))
                    box.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
                    val len = (box.text ?: "").length
                    box.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, android.os.Bundle().apply {
                        putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, 0); putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, if (box.isShowingHintText) 0 else len) })
                    box.performAction(AccessibilityNodeInfo.ACTION_PASTE)
                } catch (_: Exception) { false }
            }
            // No focus or tap on the first try (Derek, 2026-11-08: "I don't like how the keyboard comes up, it moves the
            // Submit button"): setting the text needs no focus and keeps the keyboard down. Only when that does not hold is
            // the box focused / tapped / pasted into, and then let go so the keyboard closes and Submit stays put.
            // While the box is touched the keyboard is held hidden (softKeyboardController), so it never slides up mid-fill.
            var touched = false
            fun touch() { if (!touched) { touched = true; try { softKeyboardController.showMode = SHOW_MODE_HIDDEN } catch (_: Exception) {} } }
            fun letGo() { if (touched) { try { box.performAction(AccessibilityNodeInfo.ACTION_CLEAR_FOCUS) } catch (_: Exception) {}
                try { softKeyboardController.showMode = SHOW_MODE_AUTO } catch (_: Exception) {} } }
            var got: Int? = null
            for (attempt in 0 until 3) {
                if (attempt == 1) { touch(); box.performAction(AccessibilityNodeInfo.ACTION_FOCUS); box.performAction(AccessibilityNodeInfo.ACTION_CLICK); Thread.sleep(120) }
                if (attempt == 2) touch()
                if (attempt < 2) { setBox(""); Thread.sleep(80); setBox(amount.toString()) }
                else { setBox(""); Thread.sleep(80); paste(amount.toString()) }
                Thread.sleep(180)
                got = boxAmount()
                if (got == amount) {
                    letGo()
                    val fin = wn().firstOrNull { SUBMIT.matches(it.text) }   // still a max bid after the amount went in
                    return org.json.JSONObject().put("ok", true).put("how", if (attempt < 2) "typed" else "pasted").put("exact", fin?.text?.contains("Exact", true) ?: exact).put("maxOn", switched)
                }
            }
            setBox(""); letGo()
            return no("the box would not hold $" + amount + (if (got != null) " (it showed $" + got + ")" else " (it stayed empty)") + ": cleared it, type the amount")
        }
        fun amountNode(list: List<N>) = list.filter { dollars(it.text) != null && it.r.bottom < submit.r.top }.maxByOrNull { it.r.height() }
        var am = amountNode(sheet) ?: return no("no amount in the Custom sheet")
        val row = sheet.filter { it.node.isClickable && it.r.centerY() in am.r.top..am.r.bottom && it !== am }
        val minus = row.filter { it.r.centerX() < am.r.left }.maxByOrNull { it.r.centerX() }
        val plus = row.filter { it.r.centerX() > am.r.right }.minByOrNull { it.r.centerX() }
        if (minus == null || plus == null) return no("no − / + in the Custom sheet")
        var stuck = 0; var last = dollars(am.text) ?: return no("amount unreadable")
        for (i in 0 until 60) {
            if (last == amount) return org.json.JSONObject().put("ok", true).put("how", "stepped").put("exact", exact).put("maxOn", switched)
            (if (last < amount) plus else minus).node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            Thread.sleep(90)
            val now = wn().filter { it.r.top >= submit.r.top - (submit.r.height() * 12) && it.r.bottom <= submit.r.bottom }
            am = amountNode(now) ?: return no("amount gone")
            val v = dollars(am.text) ?: return no("amount unreadable")
            if (v == last) { if (++stuck >= 3) return no("the amount does not move: set it by hand") } else stuck = 0
            // overshoot on a coarse step: stop at the highest value not above the max (never bid over it)
            if (last < amount && v > amount) { minus.node.performAction(AccessibilityNodeInfo.ACTION_CLICK); Thread.sleep(90); return org.json.JSONObject().put("ok", true).put("how", "stepped, below max (step)").put("exact", exact).put("maxOn", switched) }
            last = v
        }
        return no("too many steps: set it by hand")
    }

    // ---------------------------------------------------------------- pre-bid (the phone twin of extension/prebid.js)
    // Derek, 2027-01-01: "I want to add prebids to mobile too". Written from his two screen captures of 2027-01-02: the Shop
    // list ("Products (1)", a row with its name, "Qty 328 • Card", "$1", "0 Bids" and a "Pre-bid" button) and the box
    // ("Place your Bid", "You are entering a max bid for <name>. By entering…", an amount box, "Submit").
    // A pre-bid sits on a Shop LISTING and cannot be lowered or cancelled, so every rule is about the wrong listing:
    //   - it starts from the live screen of the SAME seller, between lots ("Sold" / "Awaiting Next Item" showing, no "Bid $N").
    //     A Shop or a box that is already open is refused: whose it is cannot be proven (skeptic review, 2027-01-02).
    //   - the listing is the one whose whole name is the lot's title (with or without its "#119"), sold by quantity (Qty 2+),
    //     and EVERY listing of the Shop is on screen ("Products (N)" = N rows), so a same-name listing cannot hide below.
    //     A Shop with "name #38" listings of that name is one listing per card: refused here, that stays on the computer.
    //   - the box is opened and the amount entered, and that is all: "Submit" is never pressed, by anything in this file
    //   - the box must name the same listing, and the amount is read back; a box that will not hold it is emptied
    //   - an amount still waiting after 90 s is taken out again (the seller has moved on); a later bid tap does not cancel that
    // Any screen this does not recognise is a refusal with the reason, and the screen is saved for the next fix.
    private val PB_TITLE = "Place your Bid"
    private val PB_FOR = Regex("""^You are entering a max bid for (.+?)\. By entering""")
    private val PB_ROWTEXT = Regex("""^(Qty\b.*|\$.*|[0-9,]+ Bids?|Pre-bid|Reminder.*)$""", RegexOption.IGNORE_CASE)
    private val PB_AMOUNT = Regex("""^\$?\s*([0-9][0-9,]*)(\.0{1,2})?$""")
    private val PB_PRODUCTS = Regex("""^Products \(([0-9,]+)\)$""")
    private val PB_QTY = Regex("""^Qty\.? ?([0-9,]+)""")
    private val PB_RUNNING = Regex("""^Bid \$[0-9,]+|^Max bid added""", RegexOption.IGNORE_CASE)
    private val PB_NUMBERED = Regex("""\s*#\s*\d+$""")
    private fun pbNorm(s: String) = s.replace(Regex("\\s+"), " ").trim().lowercase(Locale.US)
    private fun pbBase(s: String) = pbNorm(s).replace(PB_NUMBERED, "")
    private val pbClear = android.os.Handler(fillThread.looper)   // its own queue: fillBid's "a newer tap replaces" never cancels the 90 s clear-out
    @Volatile private var pbTouched = false   // the amount box was written to in this run: a failure after that never says "nothing entered"
    fun fillPrebid(title: String, seller: String, amount: Int, done: (org.json.JSONObject) -> Unit) {
        fillBg.removeCallbacksAndMessages(null)
        fillBg.post {
            val res = try { prebid(title, seller, amount) } catch (e: Exception) {
                org.json.JSONObject().put("ok", false).put("why", "error: ${e.message}").also { if (pbTouched) it.put("left", true) }
            }
            done(res)
            if (!res.optBoolean("ok")) try { upload("pre-bid: ${res.optString("why")}\n" + dump()) } catch (_: Exception) {}
        }
    }
    private fun prebid(title: String, seller: String, amount: Int): org.json.JSONObject {
        fun no(why: String) = org.json.JSONObject().put("ok", false).put("why", why)
        // an older run's 90 s clear-out never outlives it: it could empty a box he has since opened and typed in himself
        pbClear.removeCallbacksAndMessages(null); pbTouched = false
        val base = pbBase(title)
        if (base.isEmpty()) return no("the lot's title was not read")
        if (seller.isBlank()) return no("the seller's name was not read")
        // on screen only: hidden leftovers of an earlier screen were once read as a sale (2026-10-31)
        fun wn() = nodes().filter { it.pkg == WHATNOT && it.node.isVisibleToUser && it.r.width() > 0 && it.r.height() > 0 }
        fun boxOpen(l: List<N>) = l.any { it.text == PB_TITLE }
        fun shopOpen(l: List<N>) = l.any { PB_PRODUCTS.matches(it.text) }
        var all = wn()
        if (all.isEmpty()) return no("Whatnot not on screen")
        if (boxOpen(all)) return no("a pre-bid box is already open: close it first")
        if (shopOpen(all)) return no("the Shop is already open: close it first")
        if (all.any { SUBMIT.matches(it.text) }) return no("the Custom box is open")
        if (all.any { PB_RUNNING.containsMatchIn(it.text) }) return no("an auction is running")
        if (all.none { it.text == "Sold" || it.text.equals("Awaiting Next Item", true) }) return no("the lot is not shown as over")
        val top = resources.displayMetrics.heightPixels * 0.15
        if (all.none { it.r.top >= 0 && it.r.top < top && it.text.equals(seller, true) }) return no("this is not the seller the lot came from")
        val shops = all.filter { (it.node.viewIdResourceName ?: "").endsWith("storeButton") }
        if (shops.size != 1) return no("no Shop button on screen")
        if (!shops[0].node.isClickable) return no("Shop is not tappable")
        if (!shops[0].node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return no("Whatnot refused the tap on Shop")
        var i = 0
        while (i < 25) { Thread.sleep(100); all = wn(); if (shopOpen(all)) break; i++ }
        if (!shopOpen(all)) return no("the Shop did not open")
        Thread.sleep(350); all = wn()   // its rows are still drawing
        // from here the Shop is open: a refusal closes it again with its own "Go Back", so the lot reader is not left blind
        fun back(why: String): org.json.JSONObject {
            try {
                val l = wn()
                if (shopOpen(l) && !boxOpen(l)) l.filter { it.text == "Go Back" }.takeIf { it.size == 1 }?.get(0)?.let { n ->
                    // itself or its own parent only: never an unknown box further up
                    val t = if (n.node.isClickable) n.node else n.node.parent?.takeIf { it.isClickable }
                    t?.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                }
            } catch (_: Exception) {}
            return no(why)
        }
        // every listing must be on screen: "Products (N)" against the rows drawn (each has one "Qty …" line)
        val total = all.firstNotNullOfOrNull { PB_PRODUCTS.find(it.text)?.groupValues?.get(1)?.replace(",", "")?.toIntOrNull() } ?: return back("the Shop list was not read")
        if (all.count { PB_QTY.containsMatchIn(it.text) } != total) return back("the Shop has more listings than fit on screen: pre-bid from the computer")
        // every row with a Pre-bid button: the button's own tappable box, the row's tappable box around it, the row's name
        class Row(val name: String, val qty: Int?, val btn: AccessibilityNodeInfo)
        val marks = all.filter { it.text.equals("Pre-bid", true) }
        val rows = marks.mapNotNull { m ->
            val btn = clickable(m.node) ?: return@mapNotNull null
            var row: AccessibilityNodeInfo? = btn.parent; var k = 0
            while (row != null && k < 6 && !row.isClickable) { row = row.parent; k++ }
            if (row == null || !row.isClickable) return@mapNotNull null
            val rr = Rect(); row.getBoundsInScreen(rr)
            if (marks.count { rr.contains(it.r) } != 1) return@mapNotNull null   // not one row: a box around several
            val inside = all.filter { it.text.isNotEmpty() && rr.contains(it.r) }.sortedBy { it.r.top }
            val q = inside.firstNotNullOfOrNull { PB_QTY.find(it.text)?.groupValues?.get(1)?.replace(",", "")?.toIntOrNull() }
            val name = inside.firstOrNull { !PB_ROWTEXT.matches(it.text) }?.text ?: return@mapNotNull null
            Row(name, q, btn)
        }
        // the listing carries the lot's name without its number ("Single On Screen" for the lot "Single On Screen #101").
        // Any text on screen that is this name WITH a number is a one-per-card listing: not for the phone.
        if (all.any { pbBase(it.text) == base && PB_NUMBERED.containsMatchIn(pbNorm(it.text)) }) return back("one listing per card: pre-bid from the computer")
        val hits = rows.filter { pbNorm(it.name) == base }
        if (hits.isEmpty()) return back("this lot's listing is not in the Shop list")
        if (hits.size > 1 || all.count { pbNorm(it.text) == base } != 1) return back("more than one listing with this name")
        val hit = hits[0]
        val qty = hit.qty ?: 0
        if (qty < 2) return back("one listing per card: pre-bid from the computer")
        if (!hit.btn.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return back("Whatnot refused the tap on Pre-bid")
        i = 0
        while (i < 25) { Thread.sleep(100); all = wn(); if (boxOpen(all)) break; i++ }
        if (!boxOpen(all)) return back("the pre-bid box did not open")
        Thread.sleep(200); all = wn()
        val name = all.firstNotNullOfOrNull { PB_FOR.find(it.text)?.groupValues?.get(1) } ?: return no("the pre-bid box does not say which listing").put("open", true)
        // a box for another listing is on screen with a live Submit: nothing went in, but he must close it, not submit it
        if (pbNorm(name) != base) return no("the open box is for another listing").put("open", true)
        // the amount box: the one editable between the heading and Submit. Found again whenever Whatnot re-makes it.
        fun findBox(l: List<N>): AccessibilityNodeInfo? {
            val head = l.firstOrNull { it.text == PB_TITLE } ?: return null
            val submit = l.filter { it.text.equals("Submit", true) && it.r.top >= head.r.bottom }.minByOrNull { it.r.top } ?: return null
            val eds = l.filter { it.node.isEditable && it.r.top >= head.r.bottom && it.r.bottom <= submit.r.top + 4 }
            return if (eds.size == 1) eds[0].node else null
        }
        var box = findBox(all) ?: return no("no amount box in the pre-bid box").put("open", true)
        fun live(): Boolean { if (box.refresh()) return true; box = findBox(wn()) ?: return false; return true }
        fun setBox(v: String): Boolean = live() && box.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,
            android.os.Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, v) })
        // the grey hint never counts as an amount (2026-11-08: the Custom box's hint is the minimum bid).
        // -1 = the box could not be read at all, 0 = empty
        fun rawAmount(): Int {
            if (box.isShowingHintText) return 0
            val t = (box.text ?: "").toString().trim()
            if (t.isEmpty() || t == "$") return 0
            return PB_AMOUNT.find(t)?.groupValues?.get(1)?.replace(",", "")?.toIntOrNull() ?: -1
        }
        fun boxAmount(): Int = if (!live()) -1 else rawAmount()
        // a refusal after the box was touched says whether an amount may still be in it
        fun empty(why: String): org.json.JSONObject {
            setBox(""); Thread.sleep(120)
            return if (boxAmount() == 0) no(why) else no(why).put("left", true)
        }
        pbTouched = true
        for (attempt in 0 until 2) {
            if (attempt == 1) Thread.sleep(150)
            setBox(""); Thread.sleep(80); setBox(amount.toString()); Thread.sleep(200)
            if (boxAmount() == amount) {
                // still the same listing's box after the amount went in
                val now = wn().firstNotNullOfOrNull { PB_FOR.find(it.text)?.groupValues?.get(1) }
                if (now == null || pbNorm(now) != base) return empty("the box changed while the amount went in")
                pbClear.removeCallbacksAndMessages(null)
                val mine = box   // only this very box, never one found again later: a box he opened himself is not touched
                pbClear.postDelayed({
                    try {
                        val l = wn(); val n2 = l.firstNotNullOfOrNull { PB_FOR.find(it.text)?.groupValues?.get(1) }
                        if (mine.refresh() && box === mine && boxOpen(l) && n2 != null && pbNorm(n2) == base && rawAmount() == amount)
                            mine.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, android.os.Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, "") })
                    } catch (_: Exception) {}
                }, 90000L)
                return org.json.JSONObject().put("ok", true).put("name", name).put("amount", amount).put("qty", qty)
            }
        }
        return empty("the pre-bid box would not hold the amount: enter it by hand")
    }

    /** to the private log repo, so Derek never has to share anything (needs Contents write on cardcomp-data) */
    private fun upload(txt: String) {
        val tok = Prefs(this).ghToken
        if (tok.isEmpty()) return
        val name = "phone-dumps/dump-" + SimpleDateFormat("yyyy-MM-dd_HH-mm-ss", Locale.US).format(Date()) + ".txt"
        try {
            val c = java.net.URL("https://api.github.com/repos/pm-derek/cardcomp-data/contents/$name").openConnection() as java.net.HttpURLConnection
            c.requestMethod = "PUT"; c.doOutput = true; c.connectTimeout = 10000; c.readTimeout = 20000
            c.setRequestProperty("Authorization", "Bearer $tok")
            c.setRequestProperty("Accept", "application/vnd.github+json")
            c.setRequestProperty("Content-Type", "application/json")
            val body = org.json.JSONObject().put("message", "phone screen dump").put("branch", "main")
                .put("content", android.util.Base64.encodeToString(txt.toByteArray(), android.util.Base64.NO_WRAP))
            c.outputStream.use { it.write(body.toString().toByteArray()) }
            lastUpload = "${c.responseCode}"
            c.disconnect()
        } catch (e: Exception) { lastUpload = "error: ${e.message}" }
    }

    override fun onInterrupt() {}

    override fun onUnbind(intent: Intent?): Boolean {
        instance = null
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        worker.quitSafely(); fillThread.quitSafely()
        instance = null
        super.onDestroy()
    }

    fun dump(): String {
        val ts = SimpleDateFormat("yyyy-MM-dd_HH-mm-ss", Locale.US).format(Date())
        val sb = StringBuilder()
        sb.append("CardComp screen dump ").append(ts).append(" last event from ").append(lastPackage).append('\n')
        val wins = try { windows } catch (_: Exception) { null } ?: emptyList()
        for (w in wins) {
            val root = try { w.root } catch (_: Exception) { null } ?: continue
            sb.append("== window type=").append(w.type).append(" layer=").append(w.layer)
                .append(" pkg=").append(root.packageName).append(" title=").append(w.title ?: "").append('\n')
            walk(root, 0, sb)
        }
        if (wins.isEmpty()) {
            val root = rootInActiveWindow
            if (root != null) { sb.append("== active pkg=").append(root.packageName).append('\n'); walk(root, 0, sb) }
            else sb.append("(no windows readable)\n")
        }
        val txt = sb.toString()
        try {
            val dir = File(filesDir, "dumps"); dir.mkdirs()
            File(dir, "dump-$ts.txt").writeText(txt)
            dir.listFiles()?.sortedByDescending { it.lastModified() }?.drop(60)?.forEach { it.delete() }
        } catch (_: Exception) {}
        return txt
    }

    private fun walk(n: AccessibilityNodeInfo, depth: Int, sb: StringBuilder) {
        if (depth > 60) return
        val r = Rect(); n.getBoundsInScreen(r)
        val cls = (n.className ?: "").toString().substringAfterLast('.')
        val id = n.viewIdResourceName?.substringAfter('/') ?: ""
        val t = n.text?.toString()?.replace('\n', ' ') ?: ""
        val d = n.contentDescription?.toString()?.replace('\n', ' ') ?: ""
        val flags = buildString {
            if (n.isClickable) append('c'); if (n.isEditable) append('e'); if (n.isFocusable) append('f')
            if (n.isScrollable) append('s'); if (!n.isVisibleToUser) append('h')
        }
        if (t.isNotEmpty() || d.isNotEmpty() || id.isNotEmpty() || n.isClickable || n.isEditable) {
            sb.append("  ".repeat(depth)).append(cls).append(' ')
                .append(r.left).append(',').append(r.top).append('-').append(r.right).append(',').append(r.bottom)
            if (flags.isNotEmpty()) sb.append(" [").append(flags).append(']')
            if (id.isNotEmpty()) sb.append(" #").append(id)
            if (t.isNotEmpty()) sb.append(" \"").append(t).append('"')
            if (d.isNotEmpty()) sb.append(" (").append(d).append(')')
            sb.append('\n')
        }
        for (i in 0 until n.childCount) {
            val c = try { n.getChild(i) } catch (_: Exception) { null } ?: continue
            walk(c, depth + 1, sb)
        }
    }
}
