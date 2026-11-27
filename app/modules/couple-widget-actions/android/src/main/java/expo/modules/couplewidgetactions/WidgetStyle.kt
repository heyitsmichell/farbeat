package expo.modules.couplewidgetactions

import android.os.Build
import androidx.glance.GlanceModifier
import androidx.glance.appwidget.cornerRadius
import androidx.compose.ui.unit.dp

/** System widget corner radius on Android 12+, 24dp fallback. */
fun GlanceModifier.widgetCorners(): GlanceModifier =
  if (Build.VERSION.SDK_INT >= 31) cornerRadius(android.R.dimen.system_app_widget_background_radius) else cornerRadius(24.dp)
