package expo.modules.couplewidgetactions

import android.os.Build
import androidx.glance.GlanceModifier
import androidx.glance.appwidget.cornerRadius
import android.content.Context
import android.content.res.Configuration
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

/** Brand rose from the Figma widgets: light and dark variants. */
val ROSE_LIGHT = Color(0xFFC2456A)
val ROSE_DARK = Color(0xFFF28CA6)

fun isSystemDark(context: Context): Boolean =
  (context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES

fun roseFor(context: Context): Color = if (isSystemDark(context)) ROSE_DARK else ROSE_LIGHT

/** System widget corner radius on Android 12+, 24dp fallback. */
fun GlanceModifier.widgetCorners(): GlanceModifier =
  if (Build.VERSION.SDK_INT >= 31) cornerRadius(android.R.dimen.system_app_widget_background_radius) else cornerRadius(24.dp)
