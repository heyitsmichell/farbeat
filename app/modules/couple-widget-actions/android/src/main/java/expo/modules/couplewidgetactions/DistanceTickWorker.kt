package expo.modules.couplewidgetactions

import android.content.Context
import android.util.Log
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CancellationException

/**
 * The distance widget's clock while the phone is awake: one-time work set to the next picture. It redraws, then
 * plans the one after (see DistanceClock).
 * Never planned from onUpdate: WorkManager and widget updates can set each other off in a loop.
 */
class DistanceTickWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

  override suspend fun doWork(): Result {
    try {
      DistanceWidget.refreshAll(applicationContext)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      Log.w("DistanceTick", "redraw failed: " + e.javaClass.simpleName)
      // Try this picture again soon. Nothing is planned here, so the retry stays the only chain.
      if (runAttemptCount < 2) return Result.retry()
    }
    // Replaced by a newer list while drawing: that one has its own plan.
    if (!isStopped) {
      runCatching { DistanceClock.planAlarm(applicationContext) }
      runCatching { DistanceClock.planWork(applicationContext, ExistingWorkPolicy.APPEND_OR_REPLACE) }
    }
    return Result.success()
  }

  companion object {
    private const val NAME = "distance-tick"

    /** REPLACE from outside, APPEND_OR_REPLACE from inside the worker (REPLACE would cancel itself). */
    fun enqueue(context: Context, delayMs: Long, policy: ExistingWorkPolicy) {
      val req = OneTimeWorkRequestBuilder<DistanceTickWorker>()
        .setInitialDelay(delayMs, TimeUnit.MILLISECONDS)
        .build()
      WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(NAME, policy, req)
    }

    fun cancel(context: Context) {
      WorkManager.getInstance(context.applicationContext).cancelUniqueWork(NAME)
    }
  }
}
