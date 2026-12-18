package io.github.pmderek.cardcomp

import android.animation.TimeAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.SweepGradient
import android.graphics.Typeface
import android.os.SystemClock
import android.view.View
import android.view.animation.OvershootInterpolator
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

/**
 * The floating read button (Derek, 2026-10-29: "make the read button look cool and thoughtfully designed"), drawn by hand:
 * a dark glass disc with a gold ring, a card-shaped viewfinder (corner brackets, 5:7) and a small label.
 *  - IDLE     gold viewfinder with a resting scan line, "READ"
 *  - READING  a scan line sweeps the viewfinder, a gold comet circles the ring, "READING" (a ping on start)
 *  - OFF      the screen capture is gone: red, a play mark, the ring breathes, "START"
 *  - CHECK    an answer is up but may still change (closer read, picture match, prices): a slow arc, "CHECK"
 *  - DONE     the scan settled on a card: green, a check mark, "DONE" (the service puts it back to IDLE)
 *  - AGAIN    the scan found nothing: red, the ring breathes, "AGAIN" (Derek, 2026-11-30: state on the scan button)
 *  - flash    the copied bid, large, "COPIED", for a moment
 * Pressing squishes it to 90%. Animates only while something moves.
 *
 * Wider than tall (the panel's top bar and the READ pill, 2026-12-10: Derek, "a larger scan button"; the bubble is gone)
 * it is drawn as a bar instead: gold READ, a gold sweep while READING, a breathing gold edge on CHECK, green DONE ✓, red
 * AGAIN, a red-edged START, the copied bid as "$24 COPIED".
 */
class ReadButton(ctx: Context) : View(ctx) {
    enum class Mode { IDLE, READING, OFF, CHECK, DONE, AGAIN }

    var mode = Mode.IDLE
        private set
    private var flashTxt: String? = null
    private var flashLabel = ""
    private var flashAt = 0L
    private var flashUntil = 0L
    private var pingAt = 0L
    // a win (Derek, 2026-12-16: "each win should have the read button give me feedback; larger celebrations for bigger %
    // wins or cash wins"): two phases, the win (profit and % of market) then the month (profit vs goal, budget room)
    private class Cheer(val tier: String, val t1: String, val s1: String, val t2: String, val s2: String, val warn: Boolean,
                        val at: Long, val p1: Long, val until: Long)
    private var cheer: Cheer? = null
    private var modeAt = SystemClock.uptimeMillis()

    private val d = resources.displayMetrics.density
    private fun dp(v: Float) = v * d

    private val gold = Color.parseColor("#f5b301")
    private val goldHi = Color.parseColor("#ffd65c")
    private val red = Color.parseColor("#ff6b6b")
    private val green = Color.parseColor("#5fd6a0")
    private val check = Path()

    private val halo = Paint(Paint.ANTI_ALIAS_FLAG)
    private val disc = Paint(Paint.ANTI_ALIAS_FLAG)
    private val tint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val ring = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val gloss = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; color = Color.WHITE }
    private val comet = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND }
    private val dot = Paint(Paint.ANTI_ALIAS_FLAG)
    private val bracket = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND }
    private val scan = Paint(Paint.ANTI_ALIAS_FLAG).apply { strokeCap = Paint.Cap.ROUND }
    private val trail = Paint(Paint.ANTI_ALIAS_FLAG)
    private val fillP = Paint(Paint.ANTI_ALIAS_FLAG)
    private val label = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create(Typeface.create("sans-serif-condensed", Typeface.NORMAL), 700, false)
    }
    private val big = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create(Typeface.create("sans-serif", Typeface.NORMAL), 800, false)
    }
    private val pingP = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }

    private var cx = 0f; private var cy = 0f; private var r = 0f
    private val oval = RectF()
    private val glossOval = RectF()
    private val path = Path()
    private val play = Path()

    private val ticker = TimeAnimator().apply { setTimeListener { _, _, _ -> if (busy()) invalidate() else { invalidate(); end() } } }

    init {
        contentDescription = "read the card on screen"
        isHapticFeedbackEnabled = true
    }

    fun setMode(m: Mode) {
        if (m == mode) return
        mode = m
        modeAt = SystemClock.uptimeMillis()
        if (m == Mode.READING) { pingAt = modeAt; flashTxt = null; cheer = null }
        contentDescription = when (m) {
            Mode.IDLE -> "read the card on screen"; Mode.READING -> "reading"; Mode.OFF -> "start screen capture"
            Mode.CHECK -> "checking the answer, tap to scan again"; Mode.DONE -> "done"; Mode.AGAIN -> "nothing found, tap to scan again"
        }
        kick()
    }

    /** a short message in place of the icon, e.g. the bid that was just copied */
    fun flash(txt: String, sub: String, ms: Long) {
        flashTxt = txt; flashLabel = sub
        flashAt = SystemClock.uptimeMillis(); flashUntil = flashAt + ms
        kick()
    }

    // at rest the bar shows how you are doing (Derek, 2026-12-18: "it can just be the known place for clicking on for
    // scanning, but otherwise, by default, it's giving me key information about my performance"): the page sends the
    // stream's net and buy %, else the month's profit; empty = "READ". Same gold bar, so it still reads as the button.
    private var idleT = ""
    private var idleS = ""
    fun setIdle(t: String, s: String) {
        if (t == idleT && s == idleS) return
        idleT = t; idleS = s
        contentDescription = if (mode == Mode.IDLE && t.isNotEmpty()) "read the card on screen ($t $s)" else contentDescription
        invalidate()
    }

    /** a win: tier big / good / win / loss / plain sets the look and how long it stays */
    fun celebrate(tier: String, t1: String, s1: String, t2: String, s2: String, warn: Boolean) {
        val t = SystemClock.uptimeMillis()
        val (p1, p2) = when (tier) { "big" -> 3200L to 2200L; "good" -> 2400L to 1800L; "win" -> 1900L to 1600L; else -> 1800L to 1400L }
        cheer = Cheer(tier, t1, s1, t2, s2, warn, t, p1, t + p1 + (if (t2.isEmpty()) 0L else p2))
        flashTxt = null
        kick()
    }

    override fun setPressed(pressed: Boolean) {
        if (pressed == isPressed) return
        super.setPressed(pressed)
        animate().cancel()
        val k = if (isBar()) 0.95f else 0.9f
        if (pressed) animate().scaleX(k).scaleY(k).setDuration(90).setInterpolator(null).start()
        else animate().scaleX(1f).scaleY(1f).setDuration(260).setInterpolator(OvershootInterpolator(3f)).start()
    }

    private fun now() = SystemClock.uptimeMillis()
    private fun busy(): Boolean {
        val t = now()
        return mode != Mode.IDLE || t - pingAt < 500 || t < flashUntil || t - modeAt < 300 || t < (cheer?.until ?: 0L)
    }
    private fun kick() { invalidate(); if (busy() && !ticker.isStarted && isAttachedToWindow) ticker.start() }
    override fun onAttachedToWindow() { super.onAttachedToWindow(); kick() }
    override fun onDetachedFromWindow() { ticker.cancel(); super.onDetachedFromWindow() }

    override fun onSizeChanged(w: Int, h: Int, ow: Int, oh: Int) {
        cx = w / 2f; cy = h / 2f
        r = min(w, h) / 2f - dp(3f)
        halo.shader = RadialGradient(cx, cy + dp(1.2f), r + dp(3f), intArrayOf(0x73000000, 0x73000000, 0x00000000),
            floatArrayOf(0f, r / (r + dp(3f)), 1f), Shader.TileMode.CLAMP)
        disc.shader = RadialGradient(cx - r * 0.35f, cy - r * 0.5f, r * 1.7f, intArrayOf(Color.parseColor("#F22C333C"), Color.parseColor("#F20C0F13")),
            null, Shader.TileMode.CLAMP)
        val rr = r - dp(1f)
        oval.set(cx - rr, cy - rr, cx + rr, cy + rr)
        val g = r - dp(3f)
        glossOval.set(cx - g, cy - g, cx + g, cy + g)
        gloss.strokeWidth = dp(1f)
    }

    private fun isBar() = width > height * 1.6f
    private val barR = RectF()
    private val barFill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val barEdge = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val barTxt = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create(Typeface.create("sans-serif", Typeface.NORMAL), 800, false)
    }
    private val barSub = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create(Typeface.create("sans-serif-condensed", Typeface.NORMAL), 700, false)
    }
    private val sweep = Paint(Paint.ANTI_ALIAS_FLAG)
    private val dark = Color.parseColor("#14110a")

    private fun drawBar(c: Canvas) {
        val t = now()
        val sec = (t - modeAt) / 1000f
        val w = width.toFloat(); val h = height.toFloat()
        val rad = dp(9f)
        barR.set(dp(1f), dp(1f), w - dp(1f), h - dp(1f))
        val cb = cheer
        if (cb != null && t < cb.until) { drawCheer(c, cb, t, w, h, rad); return }
        cheer = null
        val ft = flashTxt
        if (ft != null && t < flashUntil) {
            barFill.color = Color.parseColor("#5c4a0e"); c.drawRoundRect(barR, rad, rad, barFill)
            barEdge.color = goldHi; barEdge.strokeWidth = dp(1.5f); c.drawRoundRect(barR, rad, rad, barEdge)
            barTxt.color = goldHi; barTxt.textSize = dp(17f)
            val sub = flashLabel.uppercase()
            barSub.color = gold; barSub.textSize = dp(10f); barSub.letterSpacing = 0.12f
            val tw = barTxt.measureText(ft); val sw = barSub.measureText(sub); val gap = dp(6f)
            val x0 = w / 2 - (tw + gap + sw) / 2
            barTxt.textAlign = Paint.Align.LEFT; barSub.textAlign = Paint.Align.LEFT
            c.drawText(ft, x0, h / 2 + dp(6f), barTxt)
            c.drawText(sub, x0 + tw + gap, h / 2 + dp(4f), barSub)
            barTxt.textAlign = Paint.Align.CENTER; barSub.textAlign = Paint.Align.CENTER
            return
        }
        flashTxt = null
        val breathe = 0.5f + 0.5f * sin(sec * 2f * PI.toFloat() / 1.6f)
        var txtColor = dark
        var label = "READ"
        when (mode) {
            Mode.IDLE -> {
                barFill.color = gold; c.drawRoundRect(barR, rad, rad, barFill); label = "READ"
                if (idleT.isNotEmpty() && w >= dp(72f)) { drawPair(c, idleT, idleS, dark, Color.parseColor("#3d2f05"), w, h, 16f); return }
            }
            Mode.READING -> {
                barFill.color = Color.parseColor("#5c4a0e"); c.drawRoundRect(barR, rad, rad, barFill)
                // a gold band sweeping left to right across the bar
                val ph = (sec % 1.1f) / 1.1f
                val bw = w * 0.45f
                val x = -bw + (w + bw) * ph
                sweep.shader = LinearGradient(x, 0f, x + bw, 0f, intArrayOf(0x00f5b301, Color.argb(150, 255, 214, 92), 0x00f5b301), null, Shader.TileMode.CLAMP)
                c.save(); c.clipRect(barR); c.drawRoundRect(barR, rad, rad, sweep); c.restore()
                txtColor = goldHi; label = "READING"
            }
            Mode.CHECK -> {
                barFill.color = Color.parseColor("#1b2026"); c.drawRoundRect(barR, rad, rad, barFill)
                barEdge.color = gold; barEdge.alpha = (90 + 165 * breathe).toInt(); barEdge.strokeWidth = dp(2f)
                c.drawRoundRect(barR, rad, rad, barEdge); barEdge.alpha = 255
                txtColor = gold; label = "CHECK"
            }
            Mode.DONE -> { barFill.color = green; c.drawRoundRect(barR, rad, rad, barFill); label = "DONE ✓" }
            Mode.AGAIN -> { barFill.color = red; c.drawRoundRect(barR, rad, rad, barFill); label = "AGAIN" }
            Mode.OFF -> {
                barFill.color = Color.parseColor("#1b2026"); c.drawRoundRect(barR, rad, rad, barFill)
                barEdge.color = red; barEdge.alpha = (140 + 115 * breathe).toInt(); barEdge.strokeWidth = dp(2f)
                c.drawRoundRect(barR, rad, rad, barEdge); barEdge.alpha = 255
                txtColor = red; label = "START"
            }
        }
        barTxt.color = txtColor
        var sz = dp(16f); barTxt.textSize = sz; barTxt.letterSpacing = 0.1f
        while (barTxt.measureText(label) > w - dp(10f) && sz > dp(10f)) { sz -= dp(0.5f); barTxt.textSize = sz }
        c.drawText(label, w / 2, h / 2 + sz * 0.36f, barTxt)
        // ping when a read starts: the edge flares
        val pp = (t - pingAt) / 500f
        if (pingAt > 0 && pp in 0f..1f) {
            pingP.color = goldHi; pingP.alpha = (220 * (1f - pp)).toInt(); pingP.strokeWidth = dp(3f) * (1f - pp) + dp(0.5f)
            c.drawRoundRect(barR, rad, rad, pingP)
        }
    }

    private val confetti = intArrayOf(Color.parseColor("#ffd65c"), Color.parseColor("#5fd6a0"), Color.parseColor("#3987e5"),
        Color.parseColor("#ff8fa3"), Color.WHITE, Color.parseColor("#f5b301"))
    private val sparkP = Paint(Paint.ANTI_ALIAS_FLAG)
    private fun drawCheer(c: Canvas, cb: Cheer, t: Long, w: Float, h: Float, rad: Float) {
        val e = (t - cb.at).toFloat()
        if (e < cb.p1) {
            // pop in: 0.86 -> 1 with a little overshoot over 260 ms
            val k = (e / 260f).coerceIn(0f, 1f); val o = 1.70158f; val q = k - 1f
            val sc = 0.86f + 0.14f * (1f + (o + 1f) * q * q * q + o * q * q)
            c.save(); c.scale(sc, sc, w / 2, h / 2)
            var ink = Color.WHITE; var subInk = Color.WHITE
            when (cb.tier) {
                "big" -> {
                    val ph = (e % 900f) / 900f; val sw = w * 0.5f; val x = -sw + (w + sw) * ph
                    barFill.shader = LinearGradient(0f, 0f, w, 0f, intArrayOf(gold, goldHi, gold), null, Shader.TileMode.CLAMP)
                    c.drawRoundRect(barR, rad, rad, barFill); barFill.shader = null
                    sweep.shader = LinearGradient(x, 0f, x + sw, 0f, intArrayOf(0x00ffffff, Color.argb(170, 255, 255, 255), 0x00ffffff), null, Shader.TileMode.CLAMP)
                    c.save(); c.clipRect(barR); c.drawRoundRect(barR, rad, rad, sweep); c.restore()
                    // confetti falling through the bar
                    c.save(); c.clipRect(barR)
                    for (i in 0 until 22) {
                        val sx = ((i * 97 + 13) % 100) / 100f * w
                        val sp = h * (0.9f + (i % 5) * 0.25f)
                        val y = ((e / 1000f) * sp + (i * 37 % 100) / 100f * h) % (h + dp(6f)) - dp(3f)
                        sparkP.color = confetti[i % confetti.size]
                        c.save(); c.rotate((e / 4f + i * 40f) % 360f, sx, y)
                        c.drawRect(sx - dp(2.2f), y - dp(1.1f), sx + dp(2.2f), y + dp(1.1f), sparkP); c.restore()
                    }
                    c.restore()
                    ink = dark; subInk = Color.parseColor("#3d2f05")
                }
                "good" -> {
                    barFill.color = Color.parseColor("#1f7a52"); c.drawRoundRect(barR, rad, rad, barFill)
                    // sparks out from the middle, twice
                    val pe = (e % 1200f) / 700f
                    if (pe <= 1f) for (i in 0 until 10) {
                        val a = i * (2f * PI.toFloat() / 10f); val d = (w * 0.45f) * pe
                        sparkP.color = goldHi; sparkP.alpha = (255 * (1f - pe)).toInt()
                        c.drawCircle(w / 2 + cos(a) * d, h / 2 + sin(a) * d * 0.35f, dp(2f), sparkP)
                    }
                    sparkP.alpha = 255
                    barEdge.color = green; barEdge.strokeWidth = dp(2f); c.drawRoundRect(barR, rad, rad, barEdge)
                    subInk = Color.parseColor("#c8f5df")
                }
                "win" -> {
                    barFill.color = Color.parseColor("#163a2a"); c.drawRoundRect(barR, rad, rad, barFill)
                    barEdge.color = green; barEdge.strokeWidth = dp(1.5f); c.drawRoundRect(barR, rad, rad, barEdge)
                    ink = green; subInk = Color.parseColor("#9fe3c2")
                }
                "loss" -> {
                    barFill.color = Color.parseColor("#1b2026"); c.drawRoundRect(barR, rad, rad, barFill)
                    barEdge.color = Color.parseColor("#f0a030"); barEdge.strokeWidth = dp(1.5f); c.drawRoundRect(barR, rad, rad, barEdge)
                    ink = Color.parseColor("#f0a030"); subInk = Color.parseColor("#f0a030")
                }
                else -> {
                    barFill.color = Color.parseColor("#5c4a0e"); c.drawRoundRect(barR, rad, rad, barFill)
                    ink = goldHi; subInk = gold
                }
            }
            drawPair(c, cb.t1, cb.s1, ink, subInk, w, h, if (cb.tier == "big") 19f else 17f)
            c.restore()
        } else {
            val k = ((e - cb.p1) / 220f).coerceIn(0f, 1f)
            barFill.color = Color.parseColor("#1b2026"); c.drawRoundRect(barR, rad, rad, barFill)
            barEdge.color = green; barEdge.alpha = (120 * k).toInt(); barEdge.strokeWidth = dp(1.5f); c.drawRoundRect(barR, rad, rad, barEdge); barEdge.alpha = 255
            drawPair(c, cb.t2, cb.s2, green, if (cb.warn) red else gold, w, h, 14f, (255 * k).toInt())
        }
    }
    /** big text then a small label, centred as one line, shrunk to fit */
    private fun drawPair(c: Canvas, a: String, b: String, ink: Int, subInk: Int, w: Float, h: Float, size: Float, alpha: Int = 255) {
        var sz = dp(size); barTxt.textSize = sz; barTxt.letterSpacing = 0.02f
        barSub.textSize = dp(10.5f); barSub.letterSpacing = 0.08f
        val gap = dp(7f)
        while (barTxt.measureText(a) + gap + barSub.measureText(b) > w - dp(14f) && sz > dp(10f)) {
            sz -= dp(0.5f); barTxt.textSize = sz; barSub.textSize = min(dp(10.5f), sz * 0.62f)
        }
        // a narrow bar (QA, PR 202: READ is ~110 dp at a 250 dp panel): the small words go, the big number stays whole
        if (b.isNotEmpty() && barTxt.measureText(a) + gap + barSub.measureText(b) > w - dp(14f)) {
            drawPair(c, a, "", ink, subInk, w, h, size, alpha); return
        }
        val tw = barTxt.measureText(a); val sw = if (b.isEmpty()) 0f else barSub.measureText(b) + gap
        val x0 = w / 2 - (tw + sw) / 2
        barTxt.textAlign = Paint.Align.LEFT; barSub.textAlign = Paint.Align.LEFT
        barTxt.color = ink; barTxt.alpha = alpha; barSub.color = subInk; barSub.alpha = alpha
        c.drawText(a, x0, h / 2 + sz * 0.36f, barTxt)
        if (b.isNotEmpty()) c.drawText(b, x0 + tw + gap, h / 2 + sz * 0.30f, barSub)
        barTxt.alpha = 255; barSub.alpha = 255
        barTxt.textAlign = Paint.Align.CENTER; barSub.textAlign = Paint.Align.CENTER; barTxt.letterSpacing = 0.1f
    }

    override fun onDraw(c: Canvas) {
        if (isBar()) { drawBar(c); return }
        val t = now()
        val sec = (t - modeAt) / 1000f
        val accent = when (mode) { Mode.OFF, Mode.AGAIN -> red; Mode.DONE -> green; else -> gold }

        c.drawCircle(cx, cy + dp(1.2f), r + dp(3f), halo)
        c.drawCircle(cx, cy, r, disc)
        if (mode == Mode.READING) { tint.color = Color.argb(46, 245, 179, 1); c.drawCircle(cx, cy, r, tint) }
        if (mode == Mode.OFF || mode == Mode.AGAIN) { tint.color = Color.argb(30, 255, 107, 107); c.drawCircle(cx, cy, r, tint) }
        if (mode == Mode.DONE) { tint.color = Color.argb(46, 95, 214, 160); c.drawCircle(cx, cy, r, tint) }

        // top gloss
        gloss.alpha = 26
        c.drawArc(glossOval, 205f, 130f, false, gloss)

        // ring
        ring.strokeWidth = dp(1.6f)
        ring.color = accent
        ring.alpha = when (mode) {
            Mode.IDLE -> 255
            Mode.READING -> 70
            Mode.OFF, Mode.AGAIN -> (120 + 135 * (0.5f + 0.5f * sin(sec * 2f * PI.toFloat() / 1.6f))).toInt()
            Mode.CHECK -> 110
            Mode.DONE -> 255
        }
        c.drawCircle(cx, cy, r - dp(1f), ring)

        // reading: a comet circling the ring
        if (mode == Mode.READING) {
            val ang = (sec * 330f) % 360f
            c.save(); c.rotate(ang, cx, cy)
            comet.strokeWidth = dp(2.6f)
            comet.shader = SweepGradient(cx, cy, intArrayOf(0x00f5b301, 0x00f5b301, gold, goldHi), floatArrayOf(0f, 0.45f, 0.97f, 1f))
            c.drawArc(oval, 0f, 359f, false, comet)
            dot.color = goldHi
            c.drawCircle(cx + (r - dp(1f)), cy, dp(1.9f), dot)
            c.restore()
        }
        // checking: a short gold arc going round slowly (the answer may still change)
        if (mode == Mode.CHECK) {
            val ang = (sec * 160f) % 360f
            comet.strokeWidth = dp(2.6f)
            comet.shader = null
            comet.color = gold
            c.drawArc(oval, ang - 90f, 70f, false, comet)
        }

        val ft = flashTxt
        if (ft != null && t < flashUntil) {
            drawFlash(c, ft, t)
        } else {
            flashTxt = null
            drawViewfinder(c, accent, sec)
            drawLabel(c, when (mode) { Mode.IDLE -> "READ"; Mode.READING -> "READING"; Mode.OFF -> "START"; Mode.CHECK -> "CHECK"; Mode.DONE -> "DONE"; Mode.AGAIN -> "AGAIN" }, accent)
        }

        // ping when a read starts
        val pp = (t - pingAt) / 500f
        if (pingAt > 0 && pp in 0f..1f) {
            val e = 1f - (1f - pp) * (1f - pp)
            pingP.color = goldHi
            pingP.alpha = (220 * (1f - pp)).toInt()
            pingP.strokeWidth = dp(2.2f) * (1f - pp) + dp(0.4f)
            c.drawCircle(cx, cy, r * (0.35f + 0.6f * e), pingP)
        }
    }

    private fun drawViewfinder(c: Canvas, accent: Int, sec: Float) {
        val h = dp(19f); val w = h * 5f / 7f
        val vx = cx; val vy = cy - dp(4f)
        val l = vx - w / 2; val rt = vx + w / 2; val tp = vy - h / 2; val bt = vy + h / 2
        val k = dp(4.6f)
        path.reset()
        path.moveTo(l, tp + k); path.lineTo(l, tp); path.lineTo(l + k, tp)
        path.moveTo(rt - k, tp); path.lineTo(rt, tp); path.lineTo(rt, tp + k)
        path.moveTo(rt, bt - k); path.lineTo(rt, bt); path.lineTo(rt - k, bt)
        path.moveTo(l + k, bt); path.lineTo(l, bt); path.lineTo(l, bt - k)
        bracket.strokeWidth = dp(2f)
        bracket.color = accent
        bracket.alpha = if (mode == Mode.READING) (200 + 55 * (0.5f + 0.5f * sin(sec * 9f))).toInt() else 255
        if (mode != Mode.DONE) c.drawPath(path, bracket)

        val inset = dp(2.6f)
        when (mode) {
            Mode.IDLE, Mode.CHECK, Mode.AGAIN -> {
                scan.color = accent; scan.alpha = 120; scan.strokeWidth = dp(1.3f)
                c.drawLine(l + inset, vy, rt - inset, vy, scan)
            }
            Mode.READING -> {
                // ping-pong sweep, with a fading trail behind the line
                val period = 1.05f
                val ph = (sec % period) / period
                val down = ph < 0.5f
                val q = if (down) ph * 2f else (1f - ph) * 2f
                val e = 0.5f - 0.5f * cos(q * PI.toFloat())
                val y = tp + inset + (h - 2 * inset) * e
                val tl = dp(6f)
                val y0 = if (down) y - tl else y + tl
                trail.shader = LinearGradient(0f, y0, 0f, y, 0x00f5b301, Color.argb(110, 245, 179, 1), Shader.TileMode.CLAMP)
                c.save(); c.clipRect(l + dp(1f), tp + dp(1f), rt - dp(1f), bt - dp(1f))
                c.drawRect(l + inset, min(y0, y), rt - inset, maxOf(y0, y), trail)
                c.restore()
                scan.color = goldHi; scan.alpha = 70; scan.strokeWidth = dp(3.4f)
                c.drawLine(l + inset, y, rt - inset, y, scan)
                scan.alpha = 255; scan.strokeWidth = dp(1.4f)
                c.drawLine(l + inset, y, rt - inset, y, scan)
            }
            Mode.OFF -> {
                val s = dp(4.2f)
                play.reset()
                play.moveTo(vx - s * 0.7f, vy - s); play.lineTo(vx + s, vy); play.lineTo(vx - s * 0.7f, vy + s); play.close()
                fillP.color = accent
                c.drawPath(play, fillP)
            }
            Mode.DONE -> {
                val s = dp(5.5f)
                check.reset()
                check.moveTo(vx - s, vy); check.lineTo(vx - s * 0.3f, vy + s * 0.7f); check.lineTo(vx + s, vy - s * 0.7f)
                bracket.strokeWidth = dp(2.6f); bracket.alpha = 255
                c.drawPath(check, bracket)
            }
        }
    }

    private fun drawLabel(c: Canvas, txt: String, accent: Int) {
        label.color = accent
        label.textSize = dp(if (txt.length > 5) 6.5f else 7.8f)
        label.letterSpacing = if (txt.length > 5) 0.05f else 0.2f
        c.drawText(txt, cx + if (txt.length > 5) 0f else dp(0.6f), cy + dp(15.2f), label)
    }

    private fun drawFlash(c: Canvas, txt: String, t: Long) {
        val p = ((t - flashAt) / 260f).coerceIn(0f, 1f)
        val pop = 1f + 0.14f * sin(p * PI.toFloat())
        c.save(); c.scale(pop, pop, cx, cy)
        big.color = goldHi
        var sz = dp(17f)
        big.textSize = sz
        val maxW = r * 1.55f
        while (big.measureText(txt) > maxW && sz > dp(9f)) { sz -= dp(0.5f); big.textSize = sz }
        c.drawText(txt, cx, cy + sz * 0.28f, big)
        label.color = gold; label.textSize = dp(6.6f); label.letterSpacing = 0.18f
        c.drawText(flashLabel.uppercase(), cx + dp(0.5f), cy + dp(15.2f), label)
        c.restore()
    }
}
