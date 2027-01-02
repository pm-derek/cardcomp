package io.github.pmderek.cardcomp

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.Icon
import android.hardware.display.DisplayManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import android.view.ContextThemeWrapper
import android.view.Display
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.os.SystemClock
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * The floating CardComp: a foreground service (type mediaProjection) that owns the screen capture, two overlay
 * windows (the band holding CardComp in a WebView with READ on its top bar, and the READ pill shown while the panel is
 * minimized) and the bridge the page talks to
 * (phone/bridge.js in the cardcomp repo, injected after each page load).
 *
 * Layout (docs/mobile-overlay-handoff.md): the band is a top strip (under Whatnot's header), grows while typing,
 * or sits at the bottom as a panel; the card band of the stream is never covered except while the keyboard is up.
 * Keyboard rule: the band window is not focusable until a text field in the page takes focus, and drops focus on
 * any touch outside it, so Whatnot's own Custom bid box keeps its keyboard.
 */
class OverlayService : Service() {
    companion object {
        const val ACTION_START = "io.github.pmderek.cardcomp.START"
        const val ACTION_STOP = "io.github.pmderek.cardcomp.STOP"
        const val ACTION_DUMP = "io.github.pmderek.cardcomp.DUMP"
        const val ACTION_READ = "io.github.pmderek.cardcomp.READ"
        const val ACTION_SHOW = "io.github.pmderek.cardcomp.SHOW"
        const val EXTRA_CODE = "code"
        const val EXTRA_DATA = "data"
        const val APP_URL = "https://pm-derek.github.io/cardcomp/"
        const val APP_HOST = "pm-derek.github.io"
        private const val CHANNEL = "overlay"
        private const val NOTE_ID = 1
        private const val TAG = "CardComp"
        @Volatile var running = false
        @Volatile var instance: OverlayService? = null
        /** what this APK's Bridge offers; phone/bridge.js says which it needs (PHONE_API) */
        const val NATIVE_API = 13   // 13: prebid (fills Whatnot's pre-bid box); 12: list, nextBtn, openShow (▸ next room); 11: idle (READ at rest shows stream / month numbers); 10: win (READ celebrates a win); 8: find (search in the small card), room, api(), panel height; 9: READ bar, pill, docked, cardBox
        /** After each page load: run the newest bridge that this APK can serve. The live site's copy (main) wins when its
         *  version is higher than the one built into the APK and it needs no newer native API; else the built-in one.
         *  So page-side fixes reach the phone with no new APK once they are merged. Indirect eval keeps the globals global. */
        val LOADER = """
            (async function(){
              if (window.__phone) return;
              var A = window.Android, mine = A.bundledVer(), code = null;
              var newer = function(a, b){ a = a.split('.').map(Number); b = b.split('.').map(Number);
                for (var i = 0; i < 3; i++) { if ((a[i]||0) !== (b[i]||0)) return (a[i]||0) > (b[i]||0); } return false; };
              try {
                var get = function(u){ return fetch(u + '?t=' + Date.now(), {cache: 'no-store'}).then(function(r){ if (!r.ok) throw new Error(u); return r.text(); }); };
                var br = await get('phone/bridge.js');
                var v = (/const VER = "([0-9.]+)"/.exec(br) || [])[1], api = +((/const PHONE_API = ([0-9]+)/.exec(br) || [])[1] || 99);
                if (v && newer(v, mine) && api <= $NATIVE_API) {
                  var parts = await Promise.all([get('extension/recog/recog-read.js'), get('extension/recog/imgmatch.js')]);
                  code = parts[0] + '\n;\n' + parts[1] + '\n;\n' + br;
                }
              } catch (e) {}
              if (window.__phone) return;
              if (code) { try { (0, eval)(code); } catch (e) { A.log('live bridge failed: ' + e); } }
              if (!window.__phone) (0, eval)(A.bundled());   // a bad merge on the live site never leaves the phone without a bridge
            })();
        """.trimIndent()
    }

    private lateinit var prefs: Prefs
    private lateinit var uiCtx: Context
    private lateinit var wm: WindowManager
    private val main = Handler(Looper.getMainLooper())
    private var capture: Capture? = null
    fun hasCapture() = capture != null
    private var web: WebView? = null
    private var band: BandLayout? = null
    private var bandLp: WindowManager.LayoutParams? = null
    /** READ on the panel's top bar (2026-12-10, Derek: "a larger scan button"; the bubble is gone) */
    private var readBtn: ReadButton? = null
    /** ▸ next room (Derek, 2027-01-01), on the top bar and the pill: shown once Whatnot's list was read, with the rooms left */
    private var nextBar: TextView? = null
    private var nextPill: TextView? = null
    private var nextLeft = -1
    private var dotsBar: View? = null
    /** the READ pill: the panel minimized with –; READ / ⤢ (open) / ✕ (hide everything, the capture keeps running) */
    private var pill: LinearLayout? = null
    private var pillLp: WindowManager.LayoutParams? = null
    private var pillRead: ReadButton? = null
    private fun eachBtn(f: (ReadButton) -> Unit) { readBtn?.let(f); pillRead?.let(f) }
    private var screenW = 0
    private var screenH = 0
    private var dpi = 0

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        prefs = Prefs(this)
        instance = this
        val disp = getSystemService(DisplayManager::class.java).getDisplay(Display.DEFAULT_DISPLAY)
        val base = createDisplayContext(disp).createWindowContext(WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, null)
        uiCtx = ContextThemeWrapper(base, android.R.style.Theme_DeviceDefault_NoActionBar)
        wm = uiCtx.getSystemService(WindowManager::class.java)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent == null) { stopSelf(); return START_NOT_STICKY }   // restarted by the system: the capture token is gone
        when (intent.action) {
            ACTION_STOP -> { stopSelf(); return START_NOT_STICKY }
            ACTION_DUMP -> { dump(); return START_NOT_STICKY }
            ACTION_READ -> { readNow("notification"); return START_NOT_STICKY }
            ACTION_SHOW -> { main.post { showPanel(true) }; return START_NOT_STICKY }
            ACTION_START -> {
                startForeground(NOTE_ID, note(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
                measure()
                if (web == null) { makeBand(); makePill(); appOpen = MainActivity.resumed; applyVisibility(); LaunchLog.add(this, "panel made${if (appOpen) " (hidden while the CardComp app is open)" else ""}") }
                else main.post { showPanel(true) }   // started again: bring the panel back if it was minimized or hidden
                val code = intent.getIntExtra(EXTRA_CODE, 0)
                val data: Intent? = if (Build.VERSION.SDK_INT >= 34) intent.getParcelableExtra(EXTRA_DATA, Intent::class.java)
                    else @Suppress("DEPRECATION") intent.getParcelableExtra(EXTRA_DATA)   // the typed overload is broken on 33
                if (data != null) {
                    capture?.release()   // Start again (say, to switch to "a single app"): the new consent wins
                    var c: Capture? = null
                    c = Capture(this) {
                        main.post {
                            if (capture !== c) return@post
                            capture = null
                            captureLost("screen capture ended: tap START to allow it again")
                        }
                    }
                    capture = if (c.start(code, data, screenW, screenH, dpi)) c else null
                    if (capture == null) { toast("screen capture did not start"); LaunchLog.add(this, "capture did not start") }
                    else { noFrames = 0; btnIdle(); LaunchLog.add(this, "capture started: overlay ready") }
                    // started from START on the bar or the pill: go ahead with the read once the dialog is gone
                    if (capture != null && intent.getBooleanExtra(ConsentActivity.EXTRA_READ, false)) main.postDelayed({ readNow("bar") }, 700)
                }
                running = true
                return START_NOT_STICKY
            }
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        LaunchLog.add(this, "overlay stopped")
        try { pool.shutdownNow() } catch (_: Exception) {}
        running = false
        instance = null
        capture?.release(); capture = null
        try { band?.let { wm.removeView(it) } } catch (_: Exception) {}
        try { pill?.let { wm.removeView(it) } } catch (_: Exception) {}
        try { web?.destroy() } catch (_: Exception) {}
        web = null; band = null; pill = null; nextBar = null; nextPill = null; dotsBar = null; readBtn = null; pillRead = null
        super.onDestroy()
    }

    // ---------------------------------------------------------------- geometry
    private fun measure() {
        val b = wm.currentWindowMetrics.bounds
        screenW = b.width(); screenH = b.height()
        dpi = resources.displayMetrics.densityDpi
    }
    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).roundToInt()
    private val GRIP get() = dp(if (wide) 44 else 40)   // READ lives on it: a real target (was 26 / 40 with the bubble)

    /** The page asks for its height (CSS px): the panel is exactly as tall as what it shows, never dead space. */
    private var typingNow = false
    /** search in the small card (Derek, 2026-12-09: "I click the magnifying glass and it expands; sometimes I just want to
     *  search"): the keyboard is up, the panel keeps its width and place, and only moves up as far as the keyboard needs */
    private var findNow = false
    private var contentPx = 0   // what the page shows (px, grip included)
    /** the small card's height Derek dragged (px, 0 = as tall as what it shows): half the screen for split screen.
     *  The page fills the room under the card with the other matches. */
    private var userH = 0
    private fun setContentHeight(cssPx: Int) {
        contentPx = (cssPx * resources.displayMetrics.density).roundToInt() + GRIP
        applyHeight()
    }
    /** where the keyboard starts: learned from the keyboard's overlap with the panel, else an estimate (Gboard ~44%) */
    private var keyTopSeen = 0
    private fun keyTop(): Int = if (keyTopSeen > screenH * 0.3) keyTopSeen else (screenH * 0.56).toInt()
    private fun shownContent(): Int = contentPx.coerceAtMost((screenH * 0.62).toInt())
    private fun applyHeight() {
        val lp = bandLp ?: return
        val min = GRIP + dp(40)
        lp.height = when {
            wide -> contentPx.coerceIn(min, (screenH * (if (typingNow) 0.50 else 0.62)).toInt())   // typing: the keyboard takes the lower ~40%
            findNow -> {   // stay where Derek put it, shrunk to what fits above the keyboard; lifted only when the card itself does not fit
                val kt = keyTop() - dp(4); val roomHere = kt - homeY; val full = maxOf(contentPx, userH)
                (if (full <= roomHere) full else if (contentPx <= roomHere) roomHere else minOf(contentPx, kt - dp(8))).coerceAtLeast(min)
            }
            // the panel never moves by itself (Derek, 2026-12-11: "the overlay is jumping again, just remove that logic"): a card
            // taller than the room under where Derek put it is cut to that room and scrolls, instead of pushing the panel up
            // userH: the height Derek dragged, taller or shorter than the card (2026-12-11: "make the overlay shorter, drag to
            // shrink"); shorter cuts the card's bottom and it scrolls. 0 = as tall as the card
            else -> (if (userH > 0) userH else shownContent()).coerceIn(min, (screenH * 0.94).toInt()).coerceAtMost(maxOf(min, screenH - homeY))
        }
        if (!wide) cardH = lp.height
        place()
        pushRoom()
    }
    /** the page's room (CSS px) under the grip: more than it shows = Derek made it taller, the page lists the other matches there */
    @Volatile private var roomCss = 0
    private fun pushRoom() {
        val lp = bandLp ?: return
        val r = if (wide) 0 else ((lp.height - GRIP) / resources.displayMetrics.density).roundToInt()
        if (r == roomCss) return
        roomCss = r
        js("window.__phone && window.__phone.room && window.__phone.room($r)")
    }

    /** Where Derek put the panel (homeY); it stays there (a taller card is cut to the room below and scrolls).
     *  Typing: a panel in the lower 3/4 moves to the top until the keyboard closes. */
    private var homeY = 0
    private fun place() {
        val lp = bandLp ?: return
        val b = band ?: return
        val top = (screenH * 0.06).toInt()
        val y = if (findNow && !wide) { val kt = keyTop() - dp(4); if (homeY + lp.height <= kt) homeY else maxOf(0, kt - lp.height) }
            else if (typingNow && homeY > (screenH * 0.25).toInt()) top else homeY
        lp.y = y.coerceIn(0, maxOf(0, screenH - lp.height))
        if (b.isAttachedToWindow) try { wm.updateViewLayout(b, lp) } catch (e: Exception) { Log.w(TAG, "place: ${e.message}") }
    }
    private fun typing(on: Boolean) { if (on != typingNow) { typingNow = on; place() } }

    // ---------------------------------------------------------------- the floor is gone (Derek, 2026-12-10 "once I place it
    // somewhere I don't want to chase it down"; 2026-12-11 "the overlay is jumping again, just remove that logic"): the panel no
    // longer folds or moves for Whatnot's Bid / Custom / Submit. WhatnotReader still reports them; only Whatnot's window is kept
    // (it maps the card boxes below).
    private var wnRect = Rect()
    private var ctlSig = ""
    /** from WhatnotReader (any thread): {"w":[l,t,r,b],"c":[...]} */
    fun controls(json: String) {
        main.post {
            if (json == ctlSig) return@post
            ctlSig = json
            try {
                val w = JSONObject(json).optJSONArray("w")
                wnRect = if (w != null && w.length() == 4) Rect(w.getInt(0), w.getInt(1), w.getInt(2), w.getInt(3)) else Rect()
            } catch (_: Exception) {}
        }
    }

    // the card boxes of the last 3 reads, in screen px (kept for later: the panel no longer moves, so nothing reads them yet)
    private var frameW = 0
    private var frameH = 0
    private var cropY0 = 0
    private var cropH = 0
    private val boxes = ArrayList<Pair<Rect, Long>>()
    private fun addCardBox(json: String) {
        try {
            val a = org.json.JSONArray(json)
            if (a.length() != 4 || frameW <= 0 || cropH <= 0) return
            val l = a.getDouble(0) / 1000; val t = a.getDouble(1) / 1000; val r = a.getDouble(2) / 1000; val b = a.getDouble(3) / 1000
            if (r - l < 0.03 || b - t < 0.03 || l < 0 || t < 0 || r > 1.01 || b > 1.01) return
            // frame -> screen: "a single app" fills the frame full screen; in split screen it is fitted inside it, centered
            val wn = if (wnRect.isEmpty()) Rect(0, 0, screenW, screenH) else wnRect
            val k = minOf(frameW.toDouble() / wn.width(), frameH.toDouble() / wn.height())
            val ox = (frameW - wn.width() * k) / 2; val oy = (frameH - wn.height() * k) / 2
            fun sx(f: Double) = (wn.left + (f - ox) / k).toInt()
            fun sy(f: Double) = (wn.top + (f - oy) / k).toInt()
            val rect = Rect(sx(l * frameW), sy(cropY0 + t * cropH), sx(r * frameW), sy(cropY0 + b * cropH))
            boxes.add(Pair(rect, SystemClock.elapsedRealtime()))
            while (boxes.size > 3) boxes.removeAt(0)
        } catch (_: Exception) {}
    }

    /** docked = the small card wide and low (Derek's "lower third"): the page shows its compact layout */
    private var dockedNow = false
    private fun updateDocked() {
        val lp = bandLp ?: return
        if (wide) return
        val d = lp.width >= screenW * 0.85 && homeY >= screenH * 0.45
        if (d != dockedNow) { dockedNow = d; js("window.__phone&&window.__phone.dock&&window.__phone.dock($d)") }
    }
    /** Derek moved or sized the panel: its new place is home */
    private fun movedByUser() { updateDocked(); applyHeight() }

    /** Two saved layouts, a double tap on ⠿ swaps them (Derek: "sometimes bigger, sometimes half the screen"). Each keeps
     *  wherever it was last put; B starts as the bottom half, full width. */
    private fun swapLayout() {
        val lp = bandLp ?: return
        if (wide) toCard()
        val cur = if (prefs.lay == 1) 1 else 0
        val mine = "${lp.x},$homeY,${lp.width},$userH"
        if (cur == 0) prefs.lay0 = mine else prefs.lay1 = mine
        val next = 1 - cur
        val spec = (if (next == 0) prefs.lay0 else prefs.lay1).split(",").mapNotNull { it.trim().toIntOrNull() }
        val half = screenH / 2
        val (x, y, w, h) = if (spec.size == 4) spec else listOf(0, half, screenW, screenH - half - dp(8))
        lp.width = w.coerceIn(dp(200), screenW); lp.x = x.coerceIn(0, maxOf(0, screenW - lp.width))
        userW = lp.width; userX = lp.x
        homeY = y.coerceIn(0, maxOf(0, screenH - dp(80)))
        userH = if (h > 0) h.coerceAtMost(screenH - homeY) else 0
        prefs.panelX = lp.x; prefs.panelY = homeY; prefs.panelW2 = lp.width; prefs.panelH = userH; prefs.lay = next
        movedByUser()
        toast(if (next == 0) "layout A (double-tap ⠿ for B)" else "layout B (double-tap ⠿ for A)")
    }

    /** The full view (results, grid, search) gets the whole width; the small card goes back to Derek's width and place. */
    private var wide = false
    private var userW = 0
    private var userX = 0
    private var cardH = 0
    private fun widen(on: Boolean) {
        val lp = bandLp ?: return
        val b = band ?: return
        if (on == wide) return
        wide = on
        if (on) { userX = lp.x; userW = lp.width; lp.x = dp(8); lp.width = screenW - dp(16) }
        else {
            lp.width = userW.coerceIn(dp(200), screenW); lp.x = userX.coerceIn(0, maxOf(0, screenW - lp.width))
            if (cardH > 0) lp.height = cardH   // the small card's last height at once; the page refines it (never stuck tall)
            typingNow = false
        }
        styleCollapse(on)
        if (b.isAttachedToWindow) try { wm.updateViewLayout(b, lp) } catch (_: Exception) {}
        place()
        pushRoom()
    }
    /** back to the small card from anywhere: native first (works whatever the page is doing), then the page */
    private fun toCard() {
        setFocusable(false, false)
        widen(false)
        js("window.__phone&&(window.__phone.blur&&window.__phone.blur(),window.__phone.setMode&&window.__phone.setMode('card'))")
    }

    private fun setFocusable(want: Boolean, ime: Boolean) {
        val lp = bandLp ?: return
        val b = band ?: return
        val f = if (want) lp.flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE.inv() else lp.flags or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
        if (f != lp.flags) {
            lp.flags = f
            if (b.isAttachedToWindow) try { wm.updateViewLayout(b, lp) } catch (e: Exception) { Log.w(TAG, "focus: ${e.message}") }
        }
        val imm = getSystemService(InputMethodManager::class.java)
        if (want) {
            web?.requestFocus()
            if (ime) { wantIme = true; if (b.hasWindowFocus()) showIme() }   // else onWindowFocusChanged shows it
        } else {
            wantIme = false
            web?.let { imm.hideSoftInputFromWindow(it.windowToken, 0) }
        }
    }
    private var wantIme = false
    private fun showIme() {
        val w = web ?: return
        wantIme = false
        w.requestFocus()
        getSystemService(InputMethodManager::class.java).showSoftInput(w, 0)
    }

    /** collapsed = minimized to the READ pill (– on the bar); the panel comes back at its size and place on the pill's
     *  READ or ⤢, or when a read lands. hidden = nothing on screen (✕ on the pill); the capture keeps running and the
     *  notification's Show brings it back, Read reads, Stop ends it. (Derek, 2026-12-10: "I dismiss the overlay when
     *  I'm multitasking ... there should be a minimize option, an easy way back, and a way to dismiss it".) */
    private var collapsed = false
    private var hidden = false
    private var appOpen = false
    private var collapseBtn: TextView? = null
    private fun showPanel(show: Boolean) {
        if (!show && wide) toCard()   // folded away from the full view: it comes back as the small card
        collapsed = !show
        if (show) hidden = false
        applyVisibility()
    }
    private fun hideAll() { if (wide) toCard(); collapsed = true; hidden = true; applyVisibility(); toast("CardComp hidden: Show in the notification brings it back") }
    private var noteHidden: Boolean? = null
    private fun applyVisibility() {
        val panelOn = !collapsed && !hidden && !appOpen
        if (!panelOn) setFocusable(false, false)   // a hidden window gets no outside touch: drop focus now, or it takes Whatnot's keyboard when it shows again
        band?.visibility = if (panelOn) View.VISIBLE else View.GONE
        pill?.visibility = if (collapsed && !hidden && !appOpen) View.VISIBLE else View.GONE
        if (noteHidden != hidden && running) { noteHidden = hidden; try { getSystemService(NotificationManager::class.java).notify(NOTE_ID, note()) } catch (_: Exception) {} }
    }
    /** MainActivity in front: hide every overlay window so nothing covers its buttons */
    fun appVisible(v: Boolean) { main.post { appOpen = v; applyVisibility() } }

    // ---------------------------------------------------------------- the panel: grip (drag, resize, collapse) + CardComp in a WebView
    inner class BandLayout(ctx: Context) : LinearLayout(ctx) {
        override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
            when (ev.actionMasked) {
                MotionEvent.ACTION_OUTSIDE -> { setFocusable(false, false); js("window.__phone&&(window.__phone.blur&&window.__phone.blur(),window.__phone.outside&&window.__phone.outside())") }
            }
            return super.dispatchTouchEvent(ev)
        }
        override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
            super.onWindowFocusChanged(hasWindowFocus)
            if (hasWindowFocus && wantIme) main.postDelayed({ showIme() }, 50)
        }
        override fun dispatchKeyEvent(event: KeyEvent): Boolean {
            if (event.keyCode == KeyEvent.KEYCODE_BACK) {
                if (event.action == KeyEvent.ACTION_UP) { js("window.__phone&&window.__phone.back&&window.__phone.back()"); setFocusable(false, false) }
                return true
            }
            return super.dispatchKeyEvent(event)
        }
    }

    /** Full view: a gold "▾ shrink" pill back to the small card (Derek, 2026-10-29: the ✕ was "very small, hard to find");
     *  small card: the plain – that minimizes the panel to the READ pill. */
    private fun styleCollapse(full: Boolean) {
        val c = collapseBtn ?: return
        if (full) {
            c.text = "▾ shrink"; c.textSize = 14f; c.setTextColor(Color.BLACK)
            c.background = GradientDrawable().apply { setColor(Color.parseColor("#f5b301")); cornerRadius = dp(9).toFloat() }
            c.layoutParams = LinearLayout.LayoutParams(dp(112), ViewGroup.LayoutParams.MATCH_PARENT).apply { setMargins(dp(4), dp(4), dp(4), dp(4)) }
        } else {
            c.text = "–"; c.textSize = 18f; c.setTextColor(Color.parseColor("#8b97a5")); c.background = null
            c.layoutParams = LinearLayout.LayoutParams(dp(44), ViewGroup.LayoutParams.MATCH_PARENT)
        }
        (c.parent as? View)?.let { bar -> bar.layoutParams = bar.layoutParams?.apply { height = GRIP } }
    }
    private fun gripText(t: String, sizeSp: Float, color: String): TextView = TextView(uiCtx).apply {
        text = t; textSize = sizeSp; setTextColor(Color.parseColor(color)); gravity = Gravity.CENTER
        typeface = Typeface.DEFAULT_BOLD
    }

    /** CardComp's WebView (also rebuilt in place when its renderer dies) */
    @SuppressLint("SetJavaScriptEnabled")
    private fun makeWeb(): WebView {
        val wv = WebView(uiCtx)
        wv.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_DEFAULT
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            userAgentString = userAgentString + " CardCompPhone/" + BuildConfig.VERSION_NAME
            setSupportZoom(false)
            // Page scale locked at 1 (Derek's screenshots, 2026-10-23: after the panel's width changed, the page stayed
            // magnified ~2.5x). No wide viewport, no overview zoom, no built-in zoom, no system font boost.
            useWideViewPort = false
            loadWithOverviewMode = false
            builtInZoomControls = false
            displayZoomControls = false
            textZoom = 100
        }
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)   // chrome://inspect would expose the keys: debug builds only
        wv.setBackgroundColor(Color.parseColor("#0b0d10"))
        wv.addJavascriptInterface(Bridge(), "Android")
        wv.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val u = request.url
                if (u.toString().startsWith(APP_URL)) return false
                openExternal(u.toString())   // TCGplayer and the rest open in the browser over Whatnot
                return true
            }
            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) { pageUrl = url }
            // no network at start: retry instead of leaving Chromium's error page in the panel
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: android.webkit.WebResourceError) {
                if (request.isForMainFrame) main.postDelayed({ if (web === view) view.loadUrl(APP_URL) }, 5000)
            }
            // the renderer was killed (memory) or crashed: build a new WebView instead of taking the whole app down
            override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                main.post { rebuildWeb(view) }
                return true
            }
            override fun onPageFinished(view: WebView, url: String) {
                // the bridge and the shared reader ship inside the APK (copied from phone/ and extension/recog/ at
                // build time), so the app works whatever branch the live site is on
                if (url.startsWith(APP_URL)) view.evaluateJavascript(LOADER, null)
            }
        }
        wv.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(m: ConsoleMessage): Boolean { Log.d(TAG, "js: ${m.message()} @${m.lineNumber()}"); return true }
            // A WebView outside an Activity cannot show dialogs (BadTokenException): alerts become a toast, confirms and
            // prompts answer "cancel" (only stats clean-up uses them, and that is desktop only)
            override fun onJsAlert(view: WebView, url: String, message: String, result: JsResult): Boolean { toast(message); result.confirm(); return true }
            override fun onJsConfirm(view: WebView, url: String, message: String, result: JsResult): Boolean { toast("not on the phone: $message".take(120)); result.cancel(); return true }
            override fun onJsPrompt(view: WebView, url: String, message: String, defaultValue: String?, result: JsPromptResult): Boolean { result.cancel(); return true }
            override fun onJsBeforeUnload(view: WebView, url: String, message: String, result: JsResult): Boolean { result.confirm(); return true }
        }
        return wv
    }

    @Volatile private var pageUrl = ""
    private fun rebuildWeb(dead: WebView) {
        val root = band ?: return
        if (web !== dead) return
        val i = root.indexOfChild(dead)
        try { root.removeView(dead); dead.destroy() } catch (_: Exception) {}
        val wv = makeWeb()
        root.addView(wv, if (i >= 0) i else root.childCount, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        web = wv; pageUrl = ""
        wv.loadUrl(APP_URL)
        toast("CardComp reloaded (the page ran out of memory)")
    }

    @SuppressLint("SetJavaScriptEnabled", "ClickableViewAccessibility")
    private fun makeBand() {
        val root = BandLayout(uiCtx)
        root.orientation = LinearLayout.VERTICAL
        val bg = GradientDrawable(); bg.setColor(Color.parseColor("#0b0d10")); bg.cornerRadius = dp(12).toFloat()
        bg.setStroke(dp(1), Color.parseColor("#3a4350"))
        root.background = bg
        root.clipToOutline = true

        // top bar: – minimizes to the READ pill; READ reads (a press that moves drags the panel instead); ⠿ drags, a double
        // tap swaps the two saved layouts; ⤢ drags the top-right corner (width and height)
        val grip = LinearLayout(uiCtx)
        grip.orientation = LinearLayout.HORIZONTAL
        grip.setBackgroundColor(Color.parseColor("#1b2026"))
        val collapse = gripText("–", 18f, "#8b97a5")
        collapseBtn = collapse
        val rb = ReadButton(uiCtx)
        if (capture?.running != true) rb.setMode(ReadButton.Mode.OFF)
        readBtn = rb
        // 🔍 opens the search inside the small card (Derek, 2026-12-18: the page's own 🔍 hides once the panel is shrunk)
        val find = gripText("🔍", 15f, "#c9d1d9")
        val dots = gripText("⠿", 16f, "#5b6573")
        val resize = gripText("⤢", 15f, "#8b97a5")   // the top-right corner: right = wider, up = taller
        // narrower side buttons so READ keeps its width with 🔍 beside it (QA, PR 202): 36 + 36 + 28 + 36 dp (was 44 + 40 + 44)
        grip.addView(collapse, LinearLayout.LayoutParams(dp(36), ViewGroup.LayoutParams.MATCH_PARENT))
        grip.addView(find, LinearLayout.LayoutParams(dp(36), ViewGroup.LayoutParams.MATCH_PARENT))
        val next = nextText(); nextBar = next
        grip.addView(next, LinearLayout.LayoutParams(dp(38), ViewGroup.LayoutParams.MATCH_PARENT))
        grip.addView(rb, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f).apply { setMargins(dp(2), dp(4), dp(2), dp(4)) })
        grip.addView(dots, LinearLayout.LayoutParams(dp(28), ViewGroup.LayoutParams.MATCH_PARENT))
        dotsBar = dots
        grip.addOnLayoutChangeListener { _, l, _, rr, _, ol, _, or, _ -> if (rr - l != or - ol) main.post { fitBar() } }
        grip.addView(resize, LinearLayout.LayoutParams(dp(36), ViewGroup.LayoutParams.MATCH_PARENT))
        root.addView(grip, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, GRIP))

        val wv = makeWeb()
        root.addView(wv, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))

        // small card by default: ~60% of the width (Derek, 2026-10-23: "taking up most of the left-to-right"); ◢ changes it
        val w0 = if (prefs.panelW2 > 0) prefs.panelW2.coerceIn(dp(200), screenW) else (screenW * 0.6).toInt().coerceAtLeast(dp(220))
        userW = w0
        val lp = WindowManager.LayoutParams(
            w0, GRIP + dp(70),
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        )
        lp.gravity = Gravity.TOP or Gravity.START
        lp.x = if (prefs.panelX >= 0) prefs.panelX.coerceIn(0, maxOf(0, screenW - w0)) else dp(8)
        lp.y = if (prefs.panelY >= 0) prefs.panelY.coerceIn(0, (screenH * 0.85).toInt()) else (screenH * 0.09).toInt()
        homeY = lp.y
        userX = lp.x
        lp.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING
        lp.fitInsetsTypes = 0   // the drag clamps use the full display: let the window go there (nav bar strip included)

        val savePos = { if (!wide) { prefs.panelX = lp.x; userX = lp.x }; prefs.panelY = lp.y; homeY = lp.y; typingNow = false; movedByUser() }
        var dotsTapAt = 0L
        dots.setOnTouchListener(dragListener(lp, root, onTap = {
            val now = SystemClock.elapsedRealtime()
            if (now - dotsTapAt < 400) { dotsTapAt = 0L; swapLayout() } else { dotsTapAt = now }
        }, onLong = null, save = savePos))
        // READ: a tap that slides a little (20 dp) still reads; a real move drags the panel
        rb.setOnTouchListener(dragListener(lp, root, onTap = { rb.performHapticFeedback(HapticFeedbackConstants.CONFIRM); readNow("bar") }, onLong = null, save = savePos, slopPx = dp(20)))
        collapse.setOnClickListener { if (wide) toCard() else showPanel(false) }
        find.setOnClickListener { find.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY); js("window.__phone && window.__phone.search && window.__phone.search()") }
        resize.setOnTouchListener(sizeListener(lp, root))
        userH = if (prefs.panelH > 0) prefs.panelH.coerceAtMost((screenH * 0.94).toInt()) else 0
        // the keyboard's top, learned from its overlap with the panel while it is up (an overlay is never resized for it)
        root.setOnApplyWindowInsetsListener { v, ins ->
            try {
                val ime = ins.getInsets(android.view.WindowInsets.Type.ime()).bottom
                if (ime > 0) { val kt = lp.y + lp.height - ime; if (kt > screenH * 0.3 && kt < screenH * 0.95 && kotlin.math.abs(kt - keyTopSeen) > dp(6)) { keyTopSeen = kt; if (findNow) main.post { applyHeight() } } }
            } catch (_: Exception) {}
            v.onApplyWindowInsets(ins)
        }

        wm.addView(root, lp)
        band = root; bandLp = lp; web = wv
        dockedNow = lp.width >= screenW * 0.85 && homeY >= screenH * 0.45
        wv.loadUrl(APP_URL)
    }

    /** ⤢ drags the panel's top-right corner (Derek, 2026-12-09: "sometimes bigger, sometimes lots bigger, sometimes half the
     *  screen"): right / left = width, up = taller (the bottom stays), down = shorter, never shorter than what the card shows.
     *  Let go within ~28 dp of that and the panel goes back to fitting the card. The full view keeps its own height. */
    private fun sizeListener(lp: WindowManager.LayoutParams, win: View): View.OnTouchListener = object : View.OnTouchListener {
        var x0 = 0f; var y0 = 0f; var w0 = 0; var h0 = 0; var top0 = 0
        override fun onTouch(v: View, e: MotionEvent): Boolean {
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> { x0 = e.rawX; y0 = e.rawY; w0 = lp.width; h0 = lp.height; top0 = lp.y; return true }
                MotionEvent.ACTION_MOVE -> {
                    lp.width = (w0 + (e.rawX - x0)).toInt().coerceIn(dp(200), screenW - lp.x)
                    if (!wide && !findNow) {
                        val bottom = top0 + h0
                        val minH = GRIP + dp(48)   // down = shorter, to just the top bar and a strip of the card
                        val h = (h0 - (e.rawY - y0)).toInt().coerceIn(minOf(minH, bottom), bottom)
                        lp.height = h; lp.y = bottom - h
                    }
                    try { wm.updateViewLayout(win, lp) } catch (_: Exception) {}
                    pushRoom()
                    return true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    if (!wide) {
                        prefs.panelW2 = lp.width; userW = lp.width
                        if (!findNow) {
                            val bottom = lp.y + lp.height
                            userH = if (kotlin.math.abs(lp.height - shownContent()) < dp(28)) 0 else lp.height
                            prefs.panelH = userH
                            homeY = (bottom - (if (userH > 0) userH else shownContent())).coerceAtLeast(0); prefs.panelY = homeY
                            applyHeight()
                        }
                        movedByUser()
                    }
                    return true
                }
            }
            return false
        }
    }

    // ---------------------------------------------------------------- the READ pill (the panel minimized): READ, ⤢ open, ✕ hide
    @SuppressLint("ClickableViewAccessibility")
    private fun makePill() {
        val root = LinearLayout(uiCtx)
        root.orientation = LinearLayout.HORIZONTAL
        root.gravity = Gravity.CENTER_VERTICAL
        root.background = GradientDrawable().apply {
            setColor(Color.parseColor("#F20b0d10")); cornerRadius = dp(12).toFloat(); setStroke(dp(1), Color.parseColor("#3a4350"))
        }
        root.setPadding(dp(4), dp(4), dp(2), dp(4))
        val rb = ReadButton(uiCtx)
        if (capture?.running != true) rb.setMode(ReadButton.Mode.OFF)
        val open = gripText("⤢", 17f, "#c9d2dc").apply { contentDescription = "open the panel" }
        val close = gripText("✕", 15f, "#8b97a5").apply { contentDescription = "hide CardComp (Show in the notification)" }
        root.addView(rb, LinearLayout.LayoutParams(dp(104), dp(40)))
        val next = nextText(); nextPill = next
        root.addView(next, LinearLayout.LayoutParams(dp(44), dp(40)))
        root.addView(open, LinearLayout.LayoutParams(dp(40), dp(40)))
        root.addView(close, LinearLayout.LayoutParams(dp(36), dp(40)))
        val w = dp(104 + 40 + 36 + 6); val h = dp(48)
        val lp = WindowManager.LayoutParams(
            w, h,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT
        )
        lp.gravity = Gravity.TOP or Gravity.START
        lp.fitInsetsTypes = 0
        lp.x = (if (prefs.bubbleX >= 0) prefs.bubbleX else screenW - w - dp(8)).coerceIn(0, maxOf(0, screenW - w))
        lp.y = (if (prefs.bubbleY >= 0) prefs.bubbleY else (screenH * 0.26).toInt()).coerceIn(0, maxOf(0, screenH - h))
        val save = { prefs.bubbleX = lp.x; prefs.bubbleY = lp.y }
        // READ reads and opens the panel where it was; a press that moves drags the pill
        rb.setOnTouchListener(dragListener(lp, root, onTap = { rb.performHapticFeedback(HapticFeedbackConstants.CONFIRM); showPanel(true); readNow("pill") }, onLong = null, save = save, slopPx = dp(20)))
        open.setOnTouchListener(dragListener(lp, root, onTap = { showPanel(true) }, onLong = null, save = save))
        close.setOnClickListener { hideAll() }
        root.visibility = View.GONE
        wm.addView(root, lp)
        pill = root; pillLp = lp; pillRead = rb
        paintNext()
    }

    // ---------------------------------------------------------------- ▸ next room: the page picks (phone/bridge.js NEXT), only on a tap
    private fun nextText(): TextView = gripText("▸", 14f, "#58a6ff").apply {
        visibility = View.GONE; maxLines = 1
        setOnClickListener { performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY); js("window.__phone && window.__phone.next && window.__phone.next()") }
        setOnLongClickListener { swapLayout(); true }
    }
    /** a narrow panel (under 240 dp) has no room for both ▸ and ⠿: READ drags the panel too, so ⠿ steps aside; holding ▸ swaps the two layouts, as a double tap on ⠿ does */
    private fun fitBar() {
        val w = bandLp?.width ?: return
        dotsBar?.visibility = if (nextLeft >= 0 && w < dp(240)) View.GONE else View.VISIBLE
    }
    private fun paintNext() {
        fitBar()
        for (b in listOfNotNull(nextBar, nextPill)) {
            b.visibility = if (nextLeft >= 0) View.VISIBLE else View.GONE
            b.text = if (nextLeft > 99) "99▸" else "${maxOf(0, nextLeft)}▸"
            b.setTextColor(Color.parseColor(if (nextLeft > 0) "#58a6ff" else "#5b6573"))
            b.contentDescription = "next room, ${maxOf(0, nextLeft)} left"
        }
        val lp = pillLp ?: return; val root = pill ?: return
        val w = dp(104 + 40 + 36 + 6 + (if (nextLeft >= 0) 44 else 0))
        if (lp.width == w) return
        lp.width = w; lp.x = lp.x.coerceIn(0, maxOf(0, screenW - w))
        try { wm.updateViewLayout(root, lp) } catch (_: Exception) {}
    }
    /** the stream itself, in the Whatnot app; the id is checked, so the page can open nothing else with this */
    private fun openShow(id: String) {
        if (!SHOW_ID.matches(id)) return
        val url = "https://www.whatnot.com/live/$id"
        try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage("com.whatnot_mobile").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        catch (_: Exception) { openExternal(url) }
    }
    private val SHOW_ID = Regex("^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$")

    private fun dragListener(lp: WindowManager.LayoutParams, win: View, onTap: () -> Unit, onLong: (() -> Unit)?, save: () -> Unit, slopPx: Int = 0): View.OnTouchListener = object : View.OnTouchListener {
        val slop = if (slopPx > 0) slopPx else ViewConfiguration.get(this@OverlayService).scaledTouchSlop
        var sx = 0f; var sy = 0f; var ox = 0; var oy = 0; var moved = false; var longFired = false
        val longRun = Runnable { longFired = true; onLong?.invoke() }
        override fun onTouch(v: View, e: MotionEvent): Boolean {
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    sx = e.rawX; sy = e.rawY; ox = lp.x; oy = lp.y; moved = false; longFired = false
                    if (v is ReadButton) v.isPressed = true
                    if (onLong != null) main.postDelayed(longRun, 550)
                    return true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = e.rawX - sx; val dy = e.rawY - sy
                    if (!moved && (abs(dx) > slop || abs(dy) > slop)) { moved = true; main.removeCallbacks(longRun); if (v is ReadButton) v.isPressed = false }
                    if (moved) {
                        lp.x = (ox + dx).toInt().coerceIn(0, maxOf(0, screenW - win.width))
                        lp.y = (oy + dy).toInt().coerceIn(0, maxOf(0, screenH - win.height))
                        try { wm.updateViewLayout(win, lp) } catch (_: Exception) {}
                    }
                    return true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    main.removeCallbacks(longRun)
                    if (v is ReadButton) v.isPressed = false
                    if (moved) save()
                    else if (!longFired && e.actionMasked == MotionEvent.ACTION_UP) { v.performClick(); onTap() }
                    return true
                }
            }
            return false
        }
    }

    // ---------------------------------------------------------------- capture lost -> START on READ, one tap to re-allow
    private var noFrames = 0
    private fun captureLost(why: String) {
        LaunchLog.add(this, why)
        toast(why)
        btnIdle()
        js("window.__phone&&window.__phone.captureLost&&window.__phone.captureLost()")
    }
    /** the system's screen-capture dialog over the stream; with read = true the read follows once it is allowed */
    private fun askCapture(read: Boolean) {
        try { startActivity(Intent(this, ConsentActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION).putExtra(ConsentActivity.EXTRA_READ, read)) }
        catch (e: Exception) { toast("could not ask for screen capture: open the CardComp app") }
    }
    /** READ at rest (bar and pill): gold READ, or red START when the capture is gone */
    private fun btnIdle() {
        main.post {
            if (readingSince > 0) return@post
            val m = if (capture?.running != true) ReadButton.Mode.OFF else ReadButton.Mode.IDLE
            eachBtn { it.setMode(m) }
        }
    }
    private fun cheer(json: String) {
        try {
            val j = JSONObject(json); val tier = j.optString("tier", "plain")
            eachBtn { it.celebrate(tier, j.optString("t1"), j.optString("s1"), j.optString("t2"), j.optString("s2"), j.optBoolean("warn")) }
            val v = if (!collapsed && !hidden) readBtn else pillRead
            v?.performHapticFeedback(HapticFeedbackConstants.CONFIRM)
            if (tier == "big") { main.postDelayed({ v?.performHapticFeedback(HapticFeedbackConstants.CONFIRM) }, 160); main.postDelayed({ v?.performHapticFeedback(HapticFeedbackConstants.CONFIRM) }, 320) }
        } catch (_: Exception) {}
    }
    private fun flashBtn(txt: String, ms: Long = 1200) {
        if (readingSince > 0) return   // the reading look stays until the read is done
        eachBtn { it.flash(txt, "copied", ms) }
    }

    // ---------------------------------------------------------------- reading look (Derek: "clearer feedback when a search
    // is happening, sometimes I tap too many times"): READ sweeps (ReadButton READING) until the page says the read is done
    // (Bridge.reading), at most 25 s. Taps meanwhile buzz and only make the page say "still reading".
    private var readingSince = 0L
    private val readTimeout = Runnable { setReading(false) }
    private fun reading() = readingSince > 0 && SystemClock.elapsedRealtime() - readingSince < 25000
    private fun setReading(on: Boolean) {
        main.removeCallbacks(readTimeout)
        if (on) {
            readingSince = SystemClock.elapsedRealtime()
            eachBtn { it.setMode(ReadButton.Mode.READING) }
            main.postDelayed(readTimeout, 25000)
        } else {
            readingSince = 0L
            btnIdle()
        }
    }

    // Scan state on READ (Derek, 2026-11-30: "use the scan button to indicate state"): read = READING (taps restart the
    // scan in the page), check = CHECK (an answer is up and may still change; a tap starts a new scan), done = DONE for 1.3 s,
    // again = AGAIN until a tap or 8 s, idle = READ. CHECK is not "reading": a tap there goes straight to a new read.
    private val scanIdle = Runnable { if (readingSince == 0L) eachBtn { if (it.mode != ReadButton.Mode.OFF) it.setMode(ReadButton.Mode.IDLE) }; btnIdle() }
    private fun setScan(st: String) {
        main.removeCallbacks(scanIdle)
        when (st) {
            "read" -> setReading(true)
            "idle" -> { setReading(false); val m = if (capture?.running != true) ReadButton.Mode.OFF else ReadButton.Mode.IDLE; eachBtn { it.setMode(m) } }
            else -> {
                main.removeCallbacks(readTimeout); readingSince = 0L
                if (capture?.running != true) { eachBtn { it.setMode(ReadButton.Mode.OFF) }; return }
                when (st) {
                    "check" -> { eachBtn { it.setMode(ReadButton.Mode.CHECK) }; main.postDelayed(scanIdle, 20000) }
                    "done" -> { eachBtn { it.setMode(ReadButton.Mode.DONE) }; main.postDelayed(scanIdle, 1300) }
                    "again" -> { eachBtn { it.setMode(ReadButton.Mode.AGAIN) }; main.postDelayed(scanIdle, 8000) }
                    else -> btnIdle()
                }
            }
        }
    }

    // ---------------------------------------------------------------- actions
    /** src: "bar" (READ on the panel), "pill" (READ on the minimized pill), "notification" */
    private fun readNow(src: String) {
        if (web == null) return
        if (reading()) { js("window.__phone&&window.__phone.stillReading&&window.__phone.stillReading()"); return }
        if (capture?.running != true) { askCapture(true); return }   // one tap: the system dialog, then the read
        setReading(true)
        js("window.__phone&&window.__phone.blur&&window.__phone.blur()")   // the keyboard sits above every overlay: it would be in the frame
        setFocusable(false, false)
        if (src != "notification" && wide) toCard()
        main.postDelayed({ js("window.__phone&&window.__phone.readNow(" + JSONObject.quote(src) + ")") }, 120)
    }

    private fun dump() {
        val r = WhatnotReader.instance
        if (r == null) { toast("screen reader is off: turn on CardComp under Settings > Accessibility"); return }
        toast("dumping the screen…")
        pool.execute {
            val txt = try { r.dump() } catch (e: Exception) { "dump failed: ${e.message}" }
            main.post {
                copy(txt)
                toast("screen dump copied (${txt.length} chars), also saved in the app")
                js("window.__phone&&window.__phone.dumpNote&&window.__phone.dumpNote('screen dump copied')")
            }
        }
    }

    private fun copy(text: String) {
        try {
            getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("CardComp", text))
            if (Build.VERSION.SDK_INT < 33 && text.length < 40) toast("copied $text")
        } catch (e: Exception) { toast("copy failed: ${e.message}") }
    }

    private fun openExternal(url: String) {
        try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        catch (e: Exception) { toast("cannot open: ${e.message}") }
    }

    /** The part of the screen a held card is in (below the seller header, above the lot row), at full resolution:
     *  the collector number is a few pixels tall in a downscaled frame, which is why 720 px reads came back without one. */
    private fun cardBand(b: android.graphics.Bitmap): android.graphics.Bitmap {
        val y0 = (b.height * 0.07).toInt()
        val h = (b.height * 0.84).toInt() - y0
        frameW = b.width; frameH = b.height; cropY0 = y0; cropH = h   // where a read's card box sits on the screen
        var out = android.graphics.Bitmap.createBitmap(b, 0, y0, b.width, h)
        val k = 1600f / maxOf(out.width, out.height)
        if (k < 1f) out = android.graphics.Bitmap.createScaledBitmap(out, (out.width * k).toInt(), (out.height * k).toInt(), true)
        return out
    }

    private var bundledJs: String? = null
    private fun bundled(): String = bundledJs ?: try {
        listOf("recog-read.js", "imgmatch.js", "bridge.js").joinToString("\n;\n") { assets.open(it).bufferedReader().readText() }.also { bundledJs = it }
    } catch (e: Exception) { Log.w(TAG, "bundled js: ${e.message}"); "" }

    private val pool = java.util.concurrent.Executors.newFixedThreadPool(8)
    private fun fetchDataUrl(url: String): String {
        val c = java.net.URL(url).openConnection() as java.net.HttpURLConnection
        c.connectTimeout = 8000; c.readTimeout = 8000
        c.setRequestProperty("User-Agent", "CardComp/" + BuildConfig.VERSION_NAME)
        try {
            if (c.responseCode != 200) return ""
            val type = (c.contentType ?: "image/jpeg").substringBefore(';').trim()
            if (!type.startsWith("image/")) return ""
            val bytes = c.inputStream.use { it.readBytes() }
            if (bytes.size > 3_000_000) return ""
            return "data:$type;base64," + android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)
        } finally { c.disconnect() }
    }

    /** Whatnot's screen texts from WhatnotReader -> the page's lot reader */
    fun pushScreen(json: String) { js("window.__phone&&window.__phone.screen&&window.__phone.screen($json,${screenW},${screenH})") }

    /** the shows on Whatnot's list screen (WhatnotReader.listShows) -> the page's next-room list */
    fun pushList(json: String) { js("window.__phone&&window.__phone.list&&window.__phone.list($json)") }

    private fun js(code: String) { main.post { web?.evaluateJavascript(code, null) } }
    private fun toast(t: String) { main.post { Toast.makeText(this, t, Toast.LENGTH_SHORT).show() } }

    // ---------------------------------------------------------------- the bridge the page calls (phone/bridge.js); runs off the main thread
    inner class Bridge {
        @JavascriptInterface fun cfg(): String = JSONObject()
            .put("ver", BuildConfig.VERSION_NAME).put("build", BuildConfig.BUILD_ID)
            .put("model", prefs.model).put("mode", prefs.mode)
            .put("hasKey", prefs.anthropicKey.isNotEmpty()).put("hasToken", prefs.ghToken.isNotEmpty())
            .put("reader", WhatnotReader.connected()).put("capture", capture?.running == true)
            .put("w", screenW).put("h", screenH).toString()

        @JavascriptInterface fun key(name: String): String = if (!pageUrl.startsWith(APP_URL)) "" else when (name) {
            "anthropic" -> prefs.anthropicKey
            "github" -> prefs.ghToken
            else -> ""
        }

        @JavascriptInterface fun setCfg(json: String) {
            try {
                val o = JSONObject(json)
                if (o.has("mode") && !o.isNull("mode")) prefs.mode = o.getString("mode")
                if (o.has("model") && !o.isNull("model")) prefs.model = o.getString("model")
            } catch (_: Exception) {}
        }

        /** the page's scan state (bridge 0.16+): read / check / done / again / idle; READ shows it */
        @JavascriptInterface fun scan(st: String) { main.post { setScan(st) } }

        /** the page's read state: true when a read starts (also automatic ones), false when its reply is in or it failed */
        @JavascriptInterface fun reading(on: Boolean) { main.post { if (on != (readingSince > 0)) setReading(on) } }

        /** one frame of the screen -> window.__phone.frame(req, dataUrl, w, h), or frameFail(req, why) */
        @JavascriptInterface fun grab(req: String): String {
            val c = capture ?: run { main.post { askCapture(false) }; return "screen capture is off: allow it in the dialog, then read again" }
            if (!c.contentVisible) return "Whatnot is not on screen (the capture is set to Whatnot only): bring it up, then read"
            val q = JSONObject.quote(req)
            main.post {
                // a whole-screen capture would include the panel and pill: hide them for the frame (~0.2 s blink).
                // Capturing "a single app" leaves them out anyway.
                band?.alpha = 0f; pill?.alpha = 0f
                main.postDelayed({ val started = c.grab { bmp ->
                    band?.alpha = 1f; pill?.alpha = 1f
                    if (bmp == null) {
                        // two empty grabs in a row: the capture is alive in name only (its app gone): treat it as ended
                        if (c.contentVisible && ++noFrames >= 2 && capture === c) { c.release(); capture = null; captureLost("screen capture stopped giving pictures: tap START to allow it again") }
                        js("window.__phone.frameFail($q,'no frame from the screen capture: tap START if READ says so')")
                    }
                    else Thread {
                        noFrames = 0
                        val f = cardBand(bmp)
                        val url = Capture.jpegDataUrl(f, 88)
                        js("window.__phone.frame($q,${JSONObject.quote(url)},${f.width},${f.height})")
                    }.start()
                }
                    if (!started) { band?.alpha = 1f; pill?.alpha = 1f; js("window.__phone.frameFail($q,'still reading the last card')") }
                }, 150)
            }
            return "ok"
        }

        /** phase 0: the bid goes to the clipboard; phase 1 fills Whatnot's Custom bid box through WhatnotReader */
        /** Copies the bid; with the screen reader on (and the setting), also opens Whatnot's Custom sheet and enters it.
         *  Then answers later through window.__phone.bidAck({ok} / {why:"under", min} / {why:"sold"} / {why}). */
        @JavascriptInterface fun bid(amount: String, name: String): String {
            main.post { copy(amount); flashBtn("\$$amount", 1500) }
            val r = WhatnotReader.instance
            val v = amount.toIntOrNull()
            if (r == null || v == null || v < 1 || !prefs.fillBid) return JSONObject().put("ok", false).put("why", "copied").toString()
            r.fillBid(v) { res -> js("window.__phone&&window.__phone.bidAck(" + res.toString() + ")") }
            return JSONObject().put("pending", true).toString()
        }

        /** Pre-bid (13): from the live screen of the lot's own seller, between lots: opens the Shop listing that carries the lot's name, opens its "Place your Bid" box and
         *  enters the amount. Never presses Submit. Answers through window.__phone.prebidAck({ok, name, amount} / {why}). */
        @JavascriptInterface fun prebid(title: String, seller: String, amount: String): String {
            val r = WhatnotReader.instance
            val v = amount.toIntOrNull()
            if (r == null) return JSONObject().put("ok", false).put("why", "the screen reader is off").toString()
            if (v == null || v < 1) return JSONObject().put("ok", false).put("why", "not a whole dollar amount").toString()
            if (!prefs.fillBid) return JSONObject().put("ok", false).put("why", "filling bids is switched off in the app").toString()
            r.fillPrebid(title, seller, v) { res -> js("window.__phone&&window.__phone.prebidAck(" + res.toString() + ")") }
            return JSONObject().put("pending", true).toString()
        }

        /** a candidate's card photo for the picture match -> window.__phone.img(req, dataUrl or "") (the CDN allows no
         *  cross-origin reads from the page, so the app fetches it) */
        @JavascriptInterface fun img(url: String, req: String) {
            val q = JSONObject.quote(req)
            if (!(url.startsWith("https://tcgplayer-cdn.tcgplayer.com/") || url.startsWith("https://images.pokemontcg.io/"))) { js("window.__phone.img($q,'')"); return }
            pool.execute {
                val data = try { fetchDataUrl(url) } catch (_: Exception) { "" }
                js("window.__phone.img($q,${JSONObject.quote(data)})")
            }
        }
        /** A file shipped in the APK (assets/): the extension's store.js and tcgfast.js, run in the page with shims */
        @JavascriptInterface fun asset(name: String): String = if (!Regex("^[a-z0-9-]+\\.js$").matches(name)) "" else try { assets.open(name).bufferedReader().readText() } catch (_: Exception) { "" }
        /** HTTP for the TCGplayer fast read (its data services refuse cross-origin calls from a page) ->
         *  window.__phone.http(req, status, body). TCGplayer hosts only. */
        @JavascriptInterface fun http(req: String, method: String, url: String, body: String) {
            val q = JSONObject.quote(req)
            val host = try { java.net.URL(url).host } catch (_: Exception) { "" }
            if (!url.startsWith("https://") || !(host == "tcgplayer.com" || host.endsWith(".tcgplayer.com"))) { js("window.__phone.http($q,0,'')"); return }
            pool.execute {
                var code = 0; var txt = ""
                try {
                    val c = java.net.URL(url).openConnection() as java.net.HttpURLConnection
                    c.connectTimeout = 5000; c.readTimeout = 6000
                    c.setRequestProperty("Accept", "application/json")
                    c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 15) CardCompPhone/" + BuildConfig.VERSION_NAME)
                    if (method == "POST") {
                        c.requestMethod = "POST"; c.doOutput = true
                        c.setRequestProperty("Content-Type", "application/json")
                        c.outputStream.use { it.write(body.toByteArray()) }
                    }
                    code = c.responseCode
                    txt = ((if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: "").take(2_000_000)
                    c.disconnect()
                } catch (_: Exception) { code = 0 }
                js("window.__phone.http($q,$code,${JSONObject.quote(txt)})")
            }
        }
        @JavascriptInterface fun copy(text: String) { main.post { this@OverlayService.copy(text) } }
        @JavascriptInterface fun bundled(): String = this@OverlayService.bundled()
        @JavascriptInterface fun bundledVer(): String = Regex("const VER = \"([0-9.]+)\"").find(bundled())?.groupValues?.get(1) ?: "0"
        @JavascriptInterface fun open(url: String) { if (url.startsWith("https://")) main.post { openExternal(url) } }
        /** ▸ next room (12): rooms left, -1 = no list or an old one (▸ stays once shown, as a grey 0); and the stream to open */
        @JavascriptInterface fun nextBtn(left: Int) { main.post { nextLeft = if (left < 0 && nextLeft >= 0) 0 else left; paintNext() } }
        @JavascriptInterface fun openShow(id: String) { main.post { this@OverlayService.openShow(id) } }
        @JavascriptInterface fun focus(want: Boolean) { main.post { setFocusable(want, want) } }
        /** the page's mode changed (card, list, typing) or a read landed: the panel shows, collapsed or not */
        @JavascriptInterface fun layout(s: String) { main.post {
            val card = s.startsWith("card") || s == "find"   // find: the search box in the small card, keyboard up, no full view
            val f = s == "find"
            if (f != findNow) { findNow = f }
            typing(s == "typing"); widen(!card)
            applyHeight()
            if (!card || s == "card-show" || f) showPanel(true)
        } }
        /** what this APK offers (the page uses find and room only from 8) */
        @JavascriptInterface fun api(): Int = NATIVE_API
        /** the room under the grip (CSS px), asked by a page that just loaded */
        @JavascriptInterface fun room(): Int = roomCss
        @JavascriptInterface fun size(cssPx: Int) { main.post { setContentHeight(cssPx) } }
        @JavascriptInterface fun collapse() { main.post { showPanel(false) } }
        /** the card box a read returned ([l, t, r, b] in thousandths of the frame sent): where the streamer shows cards.
         *  The panel never moves itself into that area (Derek, 2026-12-10: "think of the card area as a safe space"). */
        @JavascriptInterface fun cardBox(json: String) { main.post { addCardBox(json) } }
        /** the panel is docked (wide and low): the page shows its compact layout */
        @JavascriptInterface fun docked(): Boolean = dockedNow
        /** a win, for READ to celebrate (10): {tier, t1, s1, t2, s2, warn} */
        @JavascriptInterface fun win(json: String) { main.post { cheer(json) } }
        @JavascriptInterface fun idle(json: String) { main.post { try { val j = JSONObject(json); eachBtn { it.setIdle(j.optString("t"), j.optString("s")) } } catch (_: Exception) {} } }
        @JavascriptInterface fun toast(t: String) { this@OverlayService.toast(t) }
        @JavascriptInterface fun log(s: String) { Log.d(TAG, "page: $s") }
        @JavascriptInterface fun dump() { main.post { this@OverlayService.dump() } }
    }

    // ---------------------------------------------------------------- notification (keeps the service alive; read / dump / stop)
    private fun note(): Notification {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL, "CardComp overlay", NotificationManager.IMPORTANCE_LOW))
        fun act(action: String, code: Int): PendingIntent = PendingIntent.getService(
            this, code, Intent(this, OverlayService::class.java).setAction(action),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val icon = Icon.createWithResource(this, R.drawable.ic_launcher)
        val b = Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat)
            .setContentIntent(open)
            .setOngoing(true)
        if (hidden) {   // ✕ on the pill: nothing on screen, the capture still runs
            b.setContentTitle("CardComp is hidden").setContentText("Show brings it back where it was; Read reads the card on screen")
                .addAction(Notification.Action.Builder(icon, "Show", act(ACTION_SHOW, 4)).build())
                .addAction(Notification.Action.Builder(icon, "Read", act(ACTION_READ, 1)).build())
                .addAction(Notification.Action.Builder(icon, "Stop", act(ACTION_STOP, 3)).build())
        } else {
            b.setContentTitle("CardComp over Whatnot").setContentText("READ on the panel reads the card on screen")
                .addAction(Notification.Action.Builder(icon, "Dump screen", act(ACTION_DUMP, 2)).build())
                .addAction(Notification.Action.Builder(icon, "Stop", act(ACTION_STOP, 3)).build())
        }
        return b.build()
    }
}
