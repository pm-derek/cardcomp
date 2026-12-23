package io.github.pmderek.cardcomp

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/** Setup screen: permissions, keys, model, start / stop the overlay, updates, screen dumps. */
class MainActivity : Activity() {
    companion object {
        @Volatile var resumed = false
        /** the screen in front, so the installer's confirm dialog is opened from it (a receiver may not start activities) */
        @Volatile var front: java.lang.ref.WeakReference<Activity>? = null
        const val RELEASE_API = "https://api.github.com/repos/pm-derek/cardcomp/releases/tags/phone-latest"
        const val APK_URL = "https://github.com/pm-derek/cardcomp/releases/download/phone-latest/cardcomp-phone.apk"
    }
    private lateinit var prefs: Prefs
    private lateinit var status: TextView
    private lateinit var keyIn: EditText
    private lateinit var tokIn: EditText
    private lateinit var keyNote: TextView
    private lateinit var updNote: TextView
    private lateinit var updBtn: Button
    private lateinit var launchNote: TextView
    private lateinit var dumpNote: TextView
    private var updChecked = 0L

    // ---------------------------------------------------------------- look (Derek, Dec 22: "it looks like an old console log")
    // Same palette as the CardComp page and extension (near-black, gold accent). One number first: running or not, then
    // one big Start. Everything set once (keys, model, screen layouts) sits lower, in quiet cards.
    private val BG = 0xFF0B0D10.toInt(); private val PANEL = 0xFF14181D.toInt(); private val PANEL2 = 0xFF1B2026.toInt()
    private val LINE = 0xFF2A313A.toInt(); private val INK = 0xFFE8EDF2.toInt(); private val DIM = 0xFF9AA5B3.toInt()
    private val FAINT = 0xFF677282.toInt(); private val GOLD = 0xFFF5B301.toInt(); private val GREEN = 0xFF5FD6A0.toInt()
    private val RED = 0xFFFF7A7A.toInt()
    private val SANS = android.graphics.Typeface.create("sans-serif", android.graphics.Typeface.NORMAL)
    private val SANS_MED = android.graphics.Typeface.create("sans-serif-medium", android.graphics.Typeface.NORMAL)
    private val SANS_BOLD = android.graphics.Typeface.create("sans-serif", android.graphics.Typeface.BOLD)
    private val MONO = android.graphics.Typeface.MONOSPACE

    private fun box(fill: Int, stroke: Int = 0, r: Int = 14) = android.graphics.drawable.GradientDrawable().apply {
        setColor(fill); cornerRadius = dp(r).toFloat(); if (stroke != 0) setStroke(dp(1), stroke)
    }
    private fun lp(top: Int = 0, bottom: Int = 0) = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
        topMargin = dp(top); bottomMargin = dp(bottom)
    }
    private fun label(s: String, size: Float, color: Int = INK, face: android.graphics.Typeface = SANS): TextView = TextView(this).apply {
        text = s; textSize = size; setTextColor(color); typeface = face; setLineSpacing(0f, 1.15f)
    }
    /** a rounded card with a small upper-case title */
    private fun card(parent: LinearLayout, title: String?): LinearLayout {
        val c = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; background = box(PANEL, LINE); setPadding(dp(16), dp(14), dp(16), dp(14))
        }
        if (title != null) c.addView(label(title.uppercase(), 11.5f, FAINT, SANS_BOLD).apply { letterSpacing = 0.09f; setPadding(0, 0, 0, dp(8)) })
        parent.addView(c, lp(0, 12)); return c
    }
    private fun primary(parent: LinearLayout, s: String, on: () -> Unit): Button = Button(this).apply {
        text = s; isAllCaps = false; textSize = 17f; typeface = SANS_BOLD; setTextColor(0xFF111111.toInt())
        background = box(GOLD, 0, 14); stateListAnimator = null; minHeight = dp(56); setOnClickListener { on() }
    }.also { parent.addView(it, lp(0, 8)) }
    private fun secondary(parent: LinearLayout, s: String, on: () -> Unit): Button = Button(this).apply {
        text = s; isAllCaps = false; textSize = 15f; typeface = SANS_MED; setTextColor(INK)
        background = box(PANEL2, LINE, 12); stateListAnimator = null; minHeight = dp(48); setOnClickListener { on() }
    }.also { parent.addView(it, lp(0, 8)) }
    private fun note(parent: LinearLayout, s: String = ""): TextView =
        label(s, 13f, DIM).apply { setPadding(0, dp(2), 0, dp(6)) }.also { parent.addView(it) }
    /** a field with its label above, styled like the page's inputs */
    private fun field(parent: LinearLayout, title: String, hintText: String, value: String): EditText {
        parent.addView(label(title, 13.5f, DIM, SANS_MED).apply { setPadding(0, dp(4), 0, dp(6)) })
        return EditText(this).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            hint = hintText; setHintTextColor(FAINT); setTextColor(INK); textSize = 15f; typeface = MONO
            background = box(0xFF0E1115.toInt(), LINE, 10); setPadding(dp(12), dp(12), dp(12), dp(12)); setText(value)
        }.also { parent.addView(it, lp(0, 10)) }
    }
    /** a switch row: words on the left, the switch on the right */
    private fun toggle(parent: LinearLayout, title: String, sub: String, on: Boolean, set: (Boolean) -> Unit) {
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = android.view.Gravity.CENTER_VERTICAL; setPadding(0, dp(6), 0, dp(6)) }
        val words = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        words.addView(label(title, 15f, INK, SANS_MED))
        words.addView(label(sub, 12.5f, DIM).apply { setPadding(0, dp(2), 0, 0) })
        row.addView(words, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        row.addView(android.widget.Switch(this).apply {
            isChecked = on; setOnCheckedChangeListener { _, v -> set(v) }
            thumbTintList = android.content.res.ColorStateList(arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()), intArrayOf(GOLD, DIM))
            trackTintList = android.content.res.ColorStateList(arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()), intArrayOf(0x80F5B301.toInt(), LINE))
        })
        parent.addView(row)
    }
    /** a fold: a tappable header that shows or hides what is under it */
    private fun fold(parent: LinearLayout, title: String): LinearLayout {
        val body = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; visibility = View.GONE; setPadding(0, dp(6), 0, 0) }
        val head = label("▸  $title", 14.5f, INK, SANS_MED).apply { setPadding(0, dp(4), 0, dp(4)) }
        head.setOnClickListener {
            val open = body.visibility != View.VISIBLE
            body.visibility = if (open) View.VISIBLE else View.GONE
            head.text = (if (open) "▾  " else "▸  ") + title
        }
        parent.addView(head); parent.addView(body); return body
    }

    private lateinit var pill: TextView
    private lateinit var startBtn: Button
    private lateinit var stopBtn: Button
    private val checks = mutableListOf<Triple<TextView, TextView, () -> Boolean>>()
    private lateinit var appInfoRow: LinearLayout
    private lateinit var updCard: LinearLayout

    /** one row of the "ready to bid" list: a dot, what it is, and (when it is off) what a tap does */
    private fun checkRow(parent: LinearLayout, what: String, fix: String, ok: () -> Boolean, on: () -> Unit) {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = android.view.Gravity.CENTER_VERTICAL; setPadding(0, dp(9), 0, dp(9))
            setOnClickListener { if (!ok()) on() }
        }
        val dot = label("●", 13f, GREEN, SANS_BOLD).apply { setPadding(0, 0, dp(12), 0) }
        val words = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        words.addView(label(what, 15f, INK, SANS_MED))
        val hint = label(fix, 12.5f, GOLD).apply { setPadding(0, dp(2), 0, 0) }
        words.addView(hint)
        row.addView(dot); row.addView(words, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        parent.addView(row)
        checks.add(Triple(dot, hint, ok))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        window.statusBarColor = BG; window.navigationBarColor = BG
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(16), dp(20), dp(16), dp(28)) }

        // ---- top: name and whether the overlay runs
        val top = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = android.view.Gravity.CENTER_VERTICAL }
        val names = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        names.addView(label("CardComp", 28f, INK, SANS_BOLD).apply { letterSpacing = -0.02f })
        names.addView(label("comps and bids over Whatnot", 13.5f, DIM))
        top.addView(names, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        pill = label("", 13f, INK, SANS_BOLD).apply { setPadding(dp(12), dp(6), dp(12), dp(6)) }
        top.addView(pill)
        col.addView(top, lp(0, 18))

        // ---- start
        val go = card(col, null)
        startBtn = primary(go, "▶  Start overlay") { start() }
        stopBtn = secondary(go, "Stop overlay") {
            startService(Intent(this, OverlayService::class.java).setAction(OverlayService.ACTION_STOP)); pill.postDelayed({ refresh() }, 300)
        }
        note(go, "Pick \"A single app\", then Whatnot. Quickest: hold the \"CardComp ▶\" icon in your app list and drag it to your " +
            "home screen. One tap starts it, or brings the panel back if it is already running.")

        // ---- update (only loud when there is one)
        updCard = card(col, "Update")
        updNote = note(updCard, "checking…")
        updBtn = primary(updCard, "Install update") { update() }
        updBtn.visibility = View.GONE

        // ---- ready to bid
        val ready = card(col, "Ready to bid")
        status = note(ready).apply { visibility = View.GONE }   // kept for older code paths; the rows below say the same
        checkRow(ready, "Display over other apps", "tap to allow", { Settings.canDrawOverlays(this) }) {
            startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
        }
        checkRow(ready, "Notifications", "tap to allow", { checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED }) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
        checkRow(ready, "Screen reader (fills Custom bids)", "tap to turn on in Accessibility", { WhatnotReader.connected() }) {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        }
        checkRow(ready, "Card reading key", "add it under Keys below", { prefs.anthropicKey.isNotEmpty() }) {}
        appInfoRow = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        appInfoRow.addView(label("Android blocks the screen reader switch for apps installed from a download. Try it once (it says " +
            "denied), then tap Open App info: ⋮ at the top right › Allow restricted settings.", 12.5f, DIM).apply { setPadding(0, dp(4), 0, dp(8)) })
        secondary(appInfoRow, "Open App info") {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
        }
        ready.addView(appInfoRow)

        // ---- bidding
        val bid = card(col, "Bidding")
        toggle(bid, "Fill Whatnot's Custom bid", "A bid tap opens Custom and enters the amount. You press Submit. Off: the bid is copied.",
            prefs.fillBid) { prefs.fillBid = it }
        toggle(bid, "Read each lot by itself", "About 1 s after the timer starts. Needs the screen reader, about 1¢ a read.",
            prefs.mode == "auto") { prefs.mode = if (it) "auto" else "manual" }

        // ---- model
        val mod = card(col, "Model that reads the card")
        val models = listOf("haiku" to "Haiku · fastest, cheapest", "sonnet" to "Sonnet · what desktop uses", "opus" to "Opus · slowest, priciest")
        val group = RadioGroup(this)
        models.forEach { (k, t) ->
            group.addView(RadioButton(this).apply {
                id = View.generateViewId(); text = t; tag = k; isChecked = prefs.model == k; setTextColor(INK); textSize = 15f
                buttonTintList = android.content.res.ColorStateList(arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()), intArrayOf(GOLD, DIM))
                setPadding(dp(6), dp(8), 0, dp(8))
            })
        }
        group.setOnCheckedChangeListener { g, id -> (g.findViewById<RadioButton>(id)?.tag as? String)?.let { prefs.model = it } }
        mod.addView(group)

        // ---- keys
        val keys = card(col, "Keys")
        keyIn = field(keys, "Anthropic API key (reads the card on screen)", "sk-ant-...", prefs.anthropicKey)
        tokIn = field(keys, "GitHub token (log, scan journal, screen layouts)", "github_pat_... (optional)", prefs.ghToken)
        secondary(keys, "Save and test the key") { saveKeys(); testKey() }
        keyNote = note(keys)

        // ---- help and the rest
        val more = card(col, null)
        val how = fold(more, "How the panel works")
        how.addView(label("READ on the panel's top bar reads the card; at rest it shows your stream or spend. Drag the panel by its top bar " +
            "(READ too: a press that moves drags), size it with ⤢, double-tap ⠿ to swap your two layouts. – shrinks it to a small READ pill; ✕ " +
            "on the pill hides everything, Show in the notification brings it back. 🔍 searches. Tap a bid to send it to Whatnot's Custom box.",
            13f, DIM).apply { setPadding(0, 0, 0, dp(8)) })
        val log = fold(more, "Start log")
        launchNote = label("", 12f, DIM, MONO).apply { background = box(0xFF0E1115.toInt(), LINE, 10); setPadding(dp(12), dp(10), dp(12), dp(10)) }
        log.addView(launchNote, lp(0, 8))
        secondary(log, "Copy start log") {
            (getSystemService(android.content.ClipboardManager::class.java)).setPrimaryClip(android.content.ClipData.newPlainText("CardComp start log", LaunchLog.text(this)))
            toast("start log copied: paste it to Claude")
        }
        val dumps = fold(more, "Screen layouts")
        dumps.addView(label("With the screen reader on, nothing to do: during a stream it saves Whatnot's layout whenever the auction " +
            "changes. With the GitHub token saved they go to your private cardcomp-data repo, where Claude reads them.", 13f, DIM).apply { setPadding(0, 0, 0, dp(6)) })
        dumpNote = note(dumps)
        secondary(dumps, "Share last screen dump") { lastDump()?.let { share(it) } ?: toast("no dump yet") }

        col.addView(label("Version ${BuildConfig.VERSION_NAME} · build ${BuildConfig.BUILD_ID.take(7)}", 12f, FAINT, MONO).apply {
            gravity = android.view.Gravity.CENTER; setPadding(0, dp(6), 0, 0)
        }, lp(4, 0))

        val sv = ScrollView(this).apply { addView(col); fitsSystemWindows = true; setBackgroundColor(BG) }   // targetSdk 35 draws edge to edge: keep clear of the status bar
        setContentView(sv)
    }

    // the overlay never covers this screen (it hid the Stop button)
    override fun onResume() {
        super.onResume(); resumed = true; front = java.lang.ref.WeakReference(this); OverlayService.instance?.appVisible(true); refresh()
        if (System.currentTimeMillis() - updChecked > 5 * 60_000) checkUpdate()
    }
    override fun onPause() { resumed = false; front = null; OverlayService.instance?.appVisible(false); super.onPause() }

    private fun refresh() {
        val run = OverlayService.running
        pill.text = if (run) "●  Running" else "○  Stopped"
        pill.setTextColor(if (run) GREEN else DIM)
        pill.background = box(if (run) 0x1F5FD6A0 else PANEL2, if (run) 0x665FD6A0 else LINE, 20)
        startBtn.text = if (run) "Show the panel" else "▶  Start overlay"
        stopBtn.visibility = if (run) View.VISIBLE else View.GONE
        var off = 0
        for ((dot, hint, ok) in checks) {
            val y = ok(); if (!y) off++
            dot.setTextColor(if (y) GREEN else RED); hint.visibility = if (y) View.GONE else View.VISIBLE
        }
        appInfoRow.visibility = if (WhatnotReader.connected()) View.GONE else View.VISIBLE
        val overlay = Settings.canDrawOverlays(this)
        val notes = checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        status.text = "display over apps ${mark(overlay)} · notifications ${mark(notes)} · API key ${mark(prefs.anthropicKey.isNotEmpty())} · " +
            "screen reader ${mark(WhatnotReader.connected())}\noverlay ${if (run) "running" else "stopped"}"
        launchNote.text = LaunchLog.text(this).trim().lines().takeLast(6).joinToString("\n").ifEmpty { "no starts logged yet" }
        val n = File(filesDir, "dumps").listFiles()?.size ?: 0
        val up = WhatnotReader.lastUpload
        dumpNote.text = "$n layouts saved on the phone" + when {
            prefs.ghToken.isEmpty() -> " · no GitHub token: tap Share below after a stream"
            up == "201" -> " · uploading to cardcomp-data ✓"
            up.isEmpty() -> ""
            up == "401" || up == "403" || up == "404" -> " · upload refused ($up): the token needs Contents read/write on cardcomp-data"
            else -> " · last upload: $up"
        }
    }
    private fun mark(b: Boolean) = if (b) "✓" else "✗"

    private fun saveKeys() {
        prefs.anthropicKey = keyIn.text.toString().trim()
        prefs.ghToken = tokIn.text.toString().trim()
        refresh()
    }

    /** a tiny text-only call (Haiku, 16 tokens) so a bad key shows here, not mid-stream */
    private fun testKey() {
        val key = prefs.anthropicKey
        if (key.isEmpty()) { keyNote.text = "no key saved"; return }
        keyNote.text = "testing…"
        Thread {
            val msg = try {
                val c = URL("https://api.anthropic.com/v1/messages").openConnection() as HttpURLConnection
                c.requestMethod = "POST"; c.doOutput = true; c.connectTimeout = 10000; c.readTimeout = 20000
                c.setRequestProperty("content-type", "application/json")
                c.setRequestProperty("x-api-key", key)
                c.setRequestProperty("anthropic-version", "2023-06-01")
                val body = JSONObject().put("model", "claude-haiku-5-5").put("max_tokens", 16)
                    .put("messages", JSONArray().put(JSONObject().put("role", "user").put("content", "Reply with: ok")))
                c.outputStream.use { it.write(body.toString().toByteArray()) }
                val code = c.responseCode
                val txt = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
                c.disconnect()
                when {
                    code in 200..299 -> "key works ✓"
                    code == 401 -> "key rejected (401): check it was pasted whole"
                    code == 403 -> "key not allowed to use this model (403)"
                    code == 400 && Regex("credit|balance", RegexOption.IGNORE_CASE).containsMatchIn(txt) -> "out of API credit"
                    else -> "API error $code: ${txt.take(120)}"
                }
            } catch (e: Exception) { "network: ${e.message}" }
            runOnUiThread { keyNote.text = msg }
        }.start()
    }

    /** one path for every start: the same invisible screen the home icon "CardComp ▶" opens (ConsentActivity) */
    private fun start() {
        if (!Settings.canDrawOverlays(this)) { toast("allow display over other apps first (Setup 1)"); return }
        if (prefs.anthropicKey.isEmpty()) toast("no API key yet: reads will fail until you add one")
        startActivity(Intent(this, ConsentActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        moveTaskToBack(true)   // out of the way: the overlay shows once this screen is gone
    }

    // ---------------------------------------------------------------- in-app update (no browser download)
    /** The phone-latest release says which commit it was built from; a different one than this build = update. */
    private fun checkUpdate() {
        updChecked = System.currentTimeMillis()
        Thread {
            val (latest, err) = try {
                val c = URL(RELEASE_API).openConnection() as HttpURLConnection
                c.setRequestProperty("Accept", "application/vnd.github+json"); c.connectTimeout = 8000; c.readTimeout = 8000
                val body = c.inputStream.bufferedReader().use { it.readText() }; c.disconnect()
                Pair(Regex("built from ([0-9a-f]{7})").find(JSONObject(body).optString("body"))?.groupValues?.get(1), null)
            } catch (e: Exception) { Pair(null, e.message) }
            runOnUiThread {
                val mine = BuildConfig.BUILD_ID.take(7)
                when {
                    latest == null -> { updNote.text = "could not check for updates${if (err != null) " ($err)" else ""}"; updBtn.visibility = View.GONE }
                    latest == mine -> { updNote.text = "Up to date ($mine)"; updBtn.visibility = View.GONE; updCard.background = box(PANEL, LINE) }
                    else -> { updNote.text = "New version ready: $latest (you have $mine)"; updBtn.visibility = View.VISIBLE; updCard.background = box(PANEL, GOLD) }
                }
            }
        }.start()
    }

    private fun update() {
        if (!packageManager.canRequestPackageInstalls()) {
            toast("allow CardComp to install updates, then tap Install update again")
            startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")))
            return
        }
        updBtn.isEnabled = false; updNote.text = "downloading…"
        Thread {
            val err = try {
                val f = File(cacheDir, "update.apk")
                val c = URL(APK_URL).openConnection() as HttpURLConnection
                c.instanceFollowRedirects = true; c.connectTimeout = 10000; c.readTimeout = 30000
                c.inputStream.use { inp -> f.outputStream().use { inp.copyTo(it) } }; c.disconnect()
                Updater.install(this, f); null
            } catch (e: Exception) { e.message ?: "failed" }
            runOnUiThread {
                updBtn.isEnabled = true
                updNote.text = err?.let { "update failed: $it" } ?: "Tap Install in the dialog Android shows"
            }
        }.start()
    }

    private fun lastDump(): File? = File(filesDir, "dumps").listFiles()?.maxByOrNull { it.lastModified() }

    private fun share(f: File) {
        var txt = f.readText()
        if (txt.length > 400_000) txt = txt.substring(0, 400_000) + "\n[cut]"
        startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, f.name).putExtra(Intent.EXTRA_TEXT, txt), "Share screen dump"))
    }

    @Suppress("unused")
    private fun copy(text: String) {
        getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("CardComp dump", text))
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density + 0.5f).toInt()
    private fun toast(t: String) = Toast.makeText(this, t, Toast.LENGTH_SHORT).show()
}
