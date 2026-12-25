package expo.modules.couplewidgetactions

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.work.ExistingWorkPolicy
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/**
 * The distance widget's clock: work and an alarm, both set to the next picture, each covering the other.
 * Work (DistanceTickWorker) is on time while the phone is awake, but waits while it dozes.
 * The alarm runs in Doze. It is inexact (no extra permission), so it can be some minutes late.
 * Whichever runs first moves both on; drawing one picture twice is harmless.
 * Never planned from onUpdate (update loops).
 */
object DistanceClock {
  private const val REQUEST = 4301
  /** Lands just after the picture is due, so an early wake-up can't run the same step over and over. */
  private const val AFTER_MS = 1_000L

  /** For everyone but the worker. No widget on screen or no later picture: both are cancelled. */
  fun plan(context: Context) {
    // Apart, so one that fails doesn't leave the other unset.
    val alarm = runCatching { planAlarm(context) }
    planWork(context, ExistingWorkPolicy.REPLACE)
    alarm.getOrThrow()
  }

  fun planAlarm(context: Context) {
    val app = context.applicationContext
    val at = nextAt(app, System.currentTimeMillis())
    if (at == null) {
      cancelAlarm(app)
      return
    }
    app.getSystemService(AlarmManager::class.java).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at + AFTER_MS, tick(app))
  }

  /** With nothing to plan, only REPLACE cancels: a worker appending must not cancel itself. */
  fun planWork(context: Context, policy: ExistingWorkPolicy) {
    val app = context.applicationContext
    val now = System.currentTimeMillis()
    val at = nextAt(app, now)
    if (at != null) DistanceTickWorker.enqueue(app, at - now + AFTER_MS, policy)
    else if (policy == ExistingWorkPolicy.REPLACE) DistanceTickWorker.cancel(app)
  }

  fun cancel(context: Context) {
    val alarm = runCatching { cancelAlarm(context.applicationContext) }
    DistanceTickWorker.cancel(context)
    alarm.getOrThrow()
  }

  /** When the next picture is due; null without a widget on screen. */
  private fun nextAt(context: Context, now: Long): Long? =
    if (DistanceWidget.count(context) == 0) null else DistanceList.read(context)?.entries?.firstOrNull { it.at > now }?.at

  private fun cancelAlarm(context: Context) {
    context.getSystemService(AlarmManager::class.java).cancel(tick(context))
  }

  /** Always the same request and receiver, so there is only ever one alarm. */
  private fun tick(context: Context): PendingIntent = PendingIntent.getBroadcast(
    context, REQUEST, Intent(context, DistanceTickReceiver::class.java),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
  )
}

class DistanceTickReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val app = context.applicationContext
    val pending = goAsync()
    CoroutineScope(Dispatchers.Default).launch {
      try {
        // Plan first, so the clock goes on even if Android kills the process while drawing.
        try { DistanceClock.plan(app) } catch (e: Exception) { Log.w(TAG, e.javaClass.simpleName) }
        // A broadcast may not stay open for long.
        val done = withTimeoutOrNull(DRAW_MS) {
          try {
            DistanceWidget.drawNow(app)
            Log.i(TAG, "drew")
          } catch (e: CancellationException) {
            throw e
          } catch (e: Exception) {
            Log.w(TAG, e.javaClass.simpleName)
          }
          // So a Glance session that is still open doesn't keep an older picture.
          try { DistanceWidget.refreshAll(app) } catch (e: Exception) { Log.w(TAG, e.javaClass.simpleName) }
        }
        if (done == null) Log.w(TAG, "TimeoutCancellationException")
      } finally {
        pending.finish()
      }
    }
  }

  private companion object {
    const val TAG = "DistanceTick"
    const val DRAW_MS = 8_000L
  }
}
