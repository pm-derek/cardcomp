package io.github.pmderek.cardcomp

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Bundle
import android.provider.Settings
import android.widget.Toast

/**
 * Screen-capture consent without leaving the stream (Derek, 2026-10-29: "I often have to stop and restart the overlay
 * because scanning stops working when I switch screens"). Android ends a capture on its own at times (most of all a
 * "single app" capture when that app's screen changes); the bubble then reads "start", and a tap opens this invisible
 * screen: the system dialog only, then the capture starts again in the running overlay and the read goes ahead.
 * The dialog is Android's usual one: pick "A single app" and Whatnot, as in the setup screen.
 *
 * Also the one-tap start (Derek, 2026-12-22: "home screen shortcut, start overlay, then select Whatnot, and 10-20% of the
 * time the overlay doesn't fire"): the "CardComp ▶" icon (an alias of this screen) and the app's Start overlay both come
 * here. Overlay already running with a capture: it only shows the panel, no dialog. The likely misses: after "A single
 * app" Android brings Whatnot to the front, and a screen that is not in front gets the dialog's answer only when it comes
 * back, so the overlay never started until the app was opened again. When the screen reader sees Whatnot in front with
 * the answer still out, it brings this screen back for a moment (`nudge`), which lets the answer through.
 */
class ConsentActivity : Activity() {
    companion object {
        const val EXTRA_READ = "read"
        /** when the dialog was asked and its answer has not come yet (0 = none out) */
        @Volatile var pendingSince = 0L
        @Volatile private var nudged = false
        @Volatile private var taskOf = -1
        @Volatile private var inFront = false

        fun captureIntent(ctx: Context): Intent {
            // the user's choice, not forced to the entire screen (Derek, 2026-10-29: in split screen the whole screen
            // would put the other app in the frame and shrink the card; "A single app" (Whatnot) reads well)
            return ctx.getSystemService(MediaProjectionManager::class.java).createScreenCaptureIntent()
        }

        /** Whatnot came to the front while the dialog's answer is still out: bring this screen back so it gets it. */
        fun nudge(ctx: Context) {
            val since = pendingSince
            if (since == 0L || nudged || inFront) return
            val age = System.currentTimeMillis() - since
            if (age < 1200) return                       // the dialog is still closing
            if (age > 120_000) { pendingSince = 0; return }   // stale: the dialog was left or the screen died
            nudged = true
            LaunchLog.add(ctx, "Whatnot in front, no answer yet after ${age / 1000.0}s: bringing the start screen back")
            try {
                val t = taskOf
                if (t >= 0) ctx.getSystemService(ActivityManager::class.java).moveTaskToFront(t, 0)
                else ctx.startActivity(Intent(ctx, ConsentActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT))
            } catch (e: Exception) { LaunchLog.add(ctx, "bring back failed: ${e.message}") }
        }
    }

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        taskOf = taskId
        if (b != null) return   // recreated while the dialog is up: the result still comes here
        val from = if (intent.getBooleanExtra(EXTRA_READ, false)) "START on the panel" else if (intent.action == Intent.ACTION_MAIN) "home icon" else "Start overlay"
        if (!Settings.canDrawOverlays(this)) {
            LaunchLog.add(this, "$from: display over other apps is off, opening setup")
            Toast.makeText(this, "allow display over other apps first (Setup 1)", Toast.LENGTH_LONG).show()
            startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); finish(); return
        }
        if (OverlayService.running && OverlayService.instance?.hasCapture() == true && !intent.getBooleanExtra(EXTRA_READ, false)) {
            LaunchLog.add(this, "$from: overlay already running with a capture, showing the panel")
            startService(Intent(this, OverlayService::class.java).setAction(OverlayService.ACTION_SHOW))
            finish(); @Suppress("DEPRECATION") overridePendingTransition(0, 0); return
        }
        LaunchLog.add(this, "$from: asking for screen capture (overlay ${if (OverlayService.running) "running, no capture" else "stopped"})")
        pendingSince = System.currentTimeMillis(); nudged = false
        @Suppress("DEPRECATION")
        try { startActivityForResult(captureIntent(this), 8) } catch (e: Exception) {
            pendingSince = 0
            LaunchLog.add(this, "could not open the capture dialog: ${e.message}")
            Toast.makeText(this, "could not ask for screen capture: ${e.message}", Toast.LENGTH_LONG).show(); finish()
        }
    }

    override fun onResume() { super.onResume(); inFront = true }
    override fun onPause() { inFront = false; super.onPause() }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != 8) return
        val waited = if (pendingSince > 0) (System.currentTimeMillis() - pendingSince) / 1000.0 else 0.0
        pendingSince = 0
        if (resultCode == RESULT_OK && data != null) {
            LaunchLog.add(this, "capture allowed after ${waited}s${if (nudged) " (after bringing the screen back)" else ""}: starting the overlay")
            startForegroundService(Intent(this, OverlayService::class.java).setAction(OverlayService.ACTION_START)
                .putExtra(OverlayService.EXTRA_CODE, resultCode).putExtra(OverlayService.EXTRA_DATA, data)
                .putExtra(EXTRA_READ, intent.getBooleanExtra(EXTRA_READ, false)))
        } else {
            LaunchLog.add(this, "capture not allowed (dialog closed or cancelled after ${waited}s)")
            Toast.makeText(this, "screen capture not allowed: the read button cannot work", Toast.LENGTH_SHORT).show()
        }
        finish()
        @Suppress("DEPRECATION") overridePendingTransition(0, 0)
    }

    override fun onDestroy() { if (taskOf == taskId) taskOf = -1; super.onDestroy() }
}
