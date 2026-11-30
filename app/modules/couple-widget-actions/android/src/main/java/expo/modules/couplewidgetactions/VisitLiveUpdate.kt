package expo.modules.couplewidgetactions

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build

/** Android 16+ native ProgressStyle "Live Update" for visit day (ADR-020, optional enhancement). */
object VisitLiveUpdate {
  private const val CHANNEL = "couple_visit_live"
  private const val ID = 7102

  fun post(context: Context, progress: Double, etaText: String, statusText: String, landsText: String): Boolean {
    if (Build.VERSION.SDK_INT < 36) return false
    return try { postApi36(context, progress, etaText, statusText, landsText) } catch (e: Throwable) { false }
  }

  fun cancel(context: Context) {
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    nm.cancel(ID)
  }

  @androidx.annotation.RequiresApi(36)
  private fun postApi36(context: Context, progress: Double, etaText: String, statusText: String, landsText: String): Boolean {
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (!nm.areNotificationsEnabled()) return false
    nm.createNotificationChannel(NotificationChannel(CHANNEL, "Visit countdown", NotificationManager.IMPORTANCE_DEFAULT))
    val pct = (progress.coerceIn(0.0, 1.0) * 100).toInt()
    val style = Notification.ProgressStyle()
      .setStyledByProgress(true)
      .setProgress(pct)
      .setProgressSegments(listOf(Notification.ProgressStyle.Segment(100)))
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
    val pi = launch?.let {
      android.app.PendingIntent.getActivity(context, 0, it, android.app.PendingIntent.FLAG_IMMUTABLE or android.app.PendingIntent.FLAG_UPDATE_CURRENT)
    }
    val n = Notification.Builder(context, CHANNEL)
      .setSmallIcon(R.drawable.ic_quick_heart_tile)
      .setColor(0xFFC2456A.toInt())
      .setContentTitle("Visit day")
      .setSubText(landsText.ifEmpty { null })
      .setContentText(statusText.ifEmpty { "On the way" })
      .setStyle(style)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setContentIntent(pi)
      .setShortCriticalText(etaText.take(7))
      .setRequestPromotedOngoing(true)
      .build()
    nm.notify(ID, n)
    return true
  }
}
