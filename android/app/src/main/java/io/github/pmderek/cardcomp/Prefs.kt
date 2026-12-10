package io.github.pmderek.cardcomp

import android.content.Context
import android.content.SharedPreferences

/** App settings. App-private storage (the Android sandbox); keys never leave the phone except to the API they are for. */
class Prefs(ctx: Context) {
    private val p: SharedPreferences = ctx.getSharedPreferences("cardcomp", Context.MODE_PRIVATE)

    var anthropicKey: String
        get() = p.getString("anthropicKey", "") ?: ""
        set(v) = p.edit().putString("anthropicKey", v).apply()

    var ghToken: String
        get() = p.getString("ghToken", "") ?: ""
        set(v) = p.edit().putString("ghToken", v).apply()

    /** haiku / sonnet / opus, set from CardComp's auto line */
    var model: String
        get() = p.getString("model", "sonnet") ?: "sonnet"
        set(v) = p.edit().putString("model", v).apply()

    /** off / manual / auto (phase 0 reads only on a tap, so auto behaves like manual) */
    var mode: String
        get() = p.getString("mode", "manual") ?: "manual"
        set(v) = p.edit().putString("mode", v).apply()

    /** the floating panel's place and width (px); -1 = default (top, full width) */
    var panelX: Int
        get() = p.getInt("panelX", -1)
        set(v) = p.edit().putInt("panelX", v).apply()

    var panelY: Int
        get() = p.getInt("panelY", -1)
        set(v) = p.edit().putInt("panelY", v).apply()

    var panelW: Int
        get() = p.getInt("panelW", -1)
        set(v) = p.edit().putInt("panelW", v).apply()

    /** width of the small card since 0.7 (the old full-width default is not carried over) */
    var panelW2: Int
        get() = p.getInt("panelW2", -1)
        set(v) = p.edit().putInt("panelW2", v).apply()

    /** the small card's height Derek dragged with ⤢ (px); -1 / 0 = as tall as what it shows */
    var panelH: Int
        get() = p.getInt("panelH", -1)
        set(v) = p.edit().putInt("panelH", v).apply()

    /** a bid tap also opens Whatnot's Custom sheet and enters the amount (needs the screen reader) */
    var fillBid: Boolean
        get() = p.getBoolean("fillBid", true)
        set(v) = p.edit().putBoolean("fillBid", v).apply()

    var bubbleX: Int
        get() = p.getInt("bubbleX", -1)
        set(v) = p.edit().putInt("bubbleX", v).apply()

    var bubbleY: Int
        get() = p.getInt("bubbleY", -1)
        set(v) = p.edit().putInt("bubbleY", v).apply()

    /** two saved panel layouts ("x,y,w,h"), a double tap on ⠿ swaps them; lay = the one in use (0 = A, 1 = B) */
    var lay: Int
        get() = p.getInt("lay", 0)
        set(v) = p.edit().putInt("lay", v).apply()

    var lay0: String
        get() = p.getString("lay0", "") ?: ""
        set(v) = p.edit().putString("lay0", v).apply()

    var lay1: String
        get() = p.getString("lay1", "") ?: ""
        set(v) = p.edit().putString("lay1", v).apply()
}
