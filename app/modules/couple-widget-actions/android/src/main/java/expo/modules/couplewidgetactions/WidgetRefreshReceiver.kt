package expo.modules.couplewidgetactions

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** QA-W01: re-render the widgets after a reboot or an app update so they never sit on a stale placeholder. */
class WidgetRefreshReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    val pending = goAsync()
    CoroutineScope(Dispatchers.Default).launch {
      try {
        val app = context.applicationContext
        try { QuickHeartWidget.refreshAll(app) } catch (_: Exception) { /* best effort */ }
        try { DoodleWidget.refreshAll(app) } catch (_: Exception) { /* best effort */ }
        try { SongWidget.refreshAll(app) } catch (_: Exception) { /* best effort */ }
        try { DistanceWidget.refreshAll(app) } catch (_: Exception) { /* best effort */ }
        // Alarms are lost on reboot and app update.
        try { DistanceClock.plan(app) } catch (_: Exception) { /* best effort */ }
      } finally { pending.finish() }
    }
  }
}
