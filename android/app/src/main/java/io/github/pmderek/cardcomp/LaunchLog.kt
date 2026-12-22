package io.github.pmderek.cardcomp

import android.content.Context
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * The last starts of the overlay, step by step, on the phone only (Derek, 2026-12-22: "10-20% of the time, the overlay
 * doesn't fire"). Each step is one line with its time, so a start that stalls shows where: the capture dialog asked, its
 * answer, the service started, the capture started, the panel shown. The app's Start section shows it with a Copy button.
 */
object LaunchLog {
    private const val KEEP = 80
    private val fmt = SimpleDateFormat("MM-dd HH:mm:ss.SSS", Locale.US)

    @Synchronized fun add(ctx: Context, step: String) {
        try {
            val f = File(ctx.filesDir, "launch.log")
            val old = if (f.exists()) f.readLines() else emptyList()
            f.writeText((old + (fmt.format(Date()) + "  " + step)).takeLast(KEEP).joinToString("\n") + "\n")
        } catch (_: Exception) {}
    }

    @Synchronized fun text(ctx: Context): String =
        try { File(ctx.filesDir, "launch.log").takeIf { it.exists() }?.readText() ?: "" } catch (_: Exception) { "" }
}
