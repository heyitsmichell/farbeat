package expo.modules.couplewidgetactions

import android.content.Context
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.glance.currentState
import androidx.glance.appwidget.state.updateAppWidgetState
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.action.ActionParameters
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.provideContent
import androidx.glance.ColorFilter
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.background
import androidx.glance.layout.size
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.padding
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider

/** One-tap heart / tuck-in widget (F1, F4). Reads its display state from [WidgetStore]. */
class QuickHeartWidget : GlanceAppWidget() {
  companion object {
    val REV = longPreferencesKey("rev")
    /** QA-E02: bump Glance state so live sessions recompose. */
    suspend fun refreshAll(context: Context) {
      for (gid in GlanceAppWidgetManager(context).getGlanceIds(QuickHeartWidget::class.java)) {
        updateAppWidgetState(context, gid) { it[REV] = System.currentTimeMillis() }
        QuickHeartWidget().update(context, gid)
      }
    }
  }
  override suspend fun provideGlance(context: Context, id: GlanceId) {
    provideContent {
      val rev = currentState(REV) // QA-E02: subscribe to state changes
      // QA-E02: read store inside the lambda so update() recomposition sees fresh values.
      val name = WidgetStore.partnerName(context)
      val count = WidgetStore.todayCount(context)
      val sleeping = WidgetStore.partnerSleeping(context)
      val tucked = WidgetStore.tuckedIn(context)
      val paired = WidgetStore.hasCredentials(context)
      val night = sleeping && paired
      val dark = night || isSystemDark(context) // R5-AND-02: follow the system dark theme too
      val bg = if (dark) Color(0xFF1E1A2E) else Color(0xFFFBF6F1)
      val fg = if (dark) Color(0xFFF4ECE8) else Color(0xFF2A1F24)
      val muted = if (dark) Color(0xFFB9AAB0) else Color(0xFF6B5A60)
      val big = when {
        !paired -> "Open the app to set up"
        night && tucked -> "Tucked in"
        night -> "Tuck in"
        else -> "Send a heart"
      }
      val glyph = when {
        !paired -> 0
        night -> R.drawable.ic_widget_moon
        else -> R.drawable.ic_widget_heart
      }
      val onClick = when {
        !paired -> null
        night && !tucked -> actionRunCallback<TuckInAction>()
        night -> null
        else -> actionRunCallback<SendHeartAction>()
      }
      var mod = GlanceModifier.fillMaxSize().background(ColorProvider(bg)).widgetCorners().padding(12.dp)
      if (onClick != null) mod = mod.clickable(onClick)
      Column(modifier = mod, verticalAlignment = Alignment.CenterVertically, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(name, style = TextStyle(color = ColorProvider(muted), fontSize = 12.sp), maxLines = 1)
        if (glyph != 0) {
          Image(ImageProvider(glyph), contentDescription = if (night) "Moon" else "Heart", modifier = GlanceModifier.size(36.dp), colorFilter = if (night) null else ColorFilter.tint(ColorProvider(roseFor(context))))
        }
        Text(big, style = TextStyle(color = ColorProvider(fg), fontSize = 16.sp, fontWeight = FontWeight.Medium))
        if (paired && !night && count > 0) {
          Text("$count today", style = TextStyle(color = ColorProvider(muted), fontSize = 12.sp))
        }
      }
    }
  }
}

class QuickHeartReceiver : GlanceAppWidgetReceiver() {
  override val glanceAppWidget: GlanceAppWidget = QuickHeartWidget()
}

class SendHeartAction : ActionCallback {
  override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
    // Optimistic bump; the worker replaces it with the server's today_count.
    val prev = WidgetStore.todayCount(context)
    WidgetStore.setTodayCount(context, prev + 1)
    QuickHeartWidget.refreshAll(context)
    WidgetActionWorker.enqueue(context, WidgetActionWorker.ACTION_TAP, prevCount = prev)
  }
}

class TuckInAction : ActionCallback {
  override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
    val prev = WidgetStore.tuckedIn(context)
    WidgetStore.setTuckedIn(context, true)
    QuickHeartWidget.refreshAll(context)
    WidgetActionWorker.enqueue(context, WidgetActionWorker.ACTION_TUCK_IN, prevTucked = prev)
  }
}
