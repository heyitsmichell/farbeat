package expo.modules.couplewidgetactions

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.ServiceInfo
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.glance.appwidget.updateAll
import androidx.work.BackoffPolicy
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.Constraints
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.TimeUnit

/**
 * Expedited one-shot job: POST {SUPABASE_URL}/functions/v1/widget-action with the scoped widget token
 * (never the user session, ADR-015). The client_id is generated at enqueue time so WorkManager retries are idempotent.
 */
class WidgetActionWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

  override suspend fun doWork(): Result {
    val action = inputData.getString(KEY_ACTION) ?: return Result.failure()
    val clientId = inputData.getString(KEY_CLIENT_ID) ?: return Result.failure()
    val token = WidgetStore.token(applicationContext)
    val base = WidgetStore.supabaseUrl(applicationContext)
    if (token.isNullOrEmpty() || base.isNullOrEmpty()) return Result.failure()

    return try {
      val (status, body) = post(base, token, action, clientId)
      when {
        status in 200..299 -> {
          val count = runCatching { JSONObject(body).optInt("today_count", -1) }.getOrDefault(-1)
          if (action == ACTION_TAP) {
            WidgetStore.setTodayCount(applicationContext, if (count >= 0) count else WidgetStore.todayCount(applicationContext) + 1)
          } else if (action == ACTION_TUCK_IN) {
            WidgetStore.setTuckedIn(applicationContext, true)
          }
          refreshUi()
          Result.success()
        }
        status == 401 || status == 403 -> { WidgetStore.clear(applicationContext); refreshUi(); Result.failure() }
        status == 429 -> Result.failure() // rate limited: do not hammer
        status in 500..599 -> if (runAttemptCount < 3) Result.retry() else Result.failure()
        else -> Result.failure()
      }
    } catch (e: IOException) {
      if (runAttemptCount < 3) Result.retry() else Result.failure()
    }
  }

  private suspend fun refreshUi() {
    QuickHeartWidget().updateAll(applicationContext)
    QuickHeartTileService.requestRefresh(applicationContext)
  }

  private fun post(base: String, token: String, action: String, clientId: String): Pair<Int, String> {
    val url = URL(base.trimEnd('/') + "/functions/v1/widget-action")
    val conn = url.openConnection() as HttpURLConnection
    try {
      conn.requestMethod = "POST"
      conn.connectTimeout = 8000
      conn.readTimeout = 10000
      conn.doOutput = true
      conn.setRequestProperty("Authorization", "Bearer $token")
      conn.setRequestProperty("Content-Type", "application/json")
      val payload = JSONObject().put("action", action).put("client_id", clientId).toString()
      conn.outputStream.use { it.write(payload.toByteArray(Charsets.UTF_8)) }
      val status = conn.responseCode
      val stream = if (status in 200..299) conn.inputStream else conn.errorStream
      val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
      return status to text
    } finally {
      conn.disconnect()
    }
  }

  // Required for expedited work on Android < 12.
  override suspend fun getForegroundInfo(): ForegroundInfo {
    val nm = applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      nm.createNotificationChannel(NotificationChannel(CHANNEL, "Widget actions", NotificationManager.IMPORTANCE_MIN))
    }
    val n = NotificationCompat.Builder(applicationContext, CHANNEL)
      .setSmallIcon(R.drawable.ic_quick_heart_tile)
      .setContentTitle("Sending...")
      .setOngoing(true)
      .build()
    return if (Build.VERSION.SDK_INT >= 29) {
      ForegroundInfo(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    } else {
      ForegroundInfo(NOTIF_ID, n)
    }
  }

  companion object {
    const val KEY_ACTION = "action"
    const val KEY_CLIENT_ID = "client_id"
    const val ACTION_TAP = "tap"
    const val ACTION_TUCK_IN = "tuck_in"
    private const val CHANNEL = "couple_widget_actions"
    private const val NOTIF_ID = 7101

    fun enqueue(context: Context, action: String) {
      val data = Data.Builder().putString(KEY_ACTION, action).putString(KEY_CLIENT_ID, UUID.randomUUID().toString()).build()
      val req = OneTimeWorkRequestBuilder<WidgetActionWorker>()
        .setInputData(data)
        .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
        .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 10, TimeUnit.SECONDS)
        .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
        .build()
      // APPEND_OR_REPLACE keeps rapid taps ordered instead of cancelling earlier ones.
      WorkManager.getInstance(context.applicationContext)
        .beginUniqueWork("widget-action-$action", ExistingWorkPolicy.APPEND_OR_REPLACE, req)
        .enqueue()
    }
  }
}
