package expo.modules.couplewidgetactions

import android.content.Context
import android.content.Intent
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.ColorFilter
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.action.clickable
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.background
import androidx.glance.color.ColorProvider as DayNight
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextAlign
import androidx.glance.text.TextStyle

/**
 * R18-05 / R18-06: the one signed-out look for every native widget (Figma 154:147). No partner data at all.
 * Tap opens the app; the gate then shows Welcome back (log in).
 */
@Composable
fun SignedOutWidget(context: Context) {
  val launch = (context.packageManager.getLaunchIntentForPackage(context.packageName) ?: Intent()).apply {
    setPackage(context.packageName)
    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
  }
  val bg = DayNight(day = Color(0xFFFAF5F2), night = Color(0xFF1F1A2E))
  val ink = DayNight(day = Color(0xFF2A1F24), night = Color(0xFFF4ECE8))
  val muted = DayNight(day = Color(0xFF4F4046), night = Color(0xFFB9AAB0))
  val badge = DayNight(day = Color(0xFFF8E1E7), night = Color(0xFF4A2D45))
  val glyph = DayNight(day = ROSE_LIGHT, night = ROSE_DARK)
  Box(
    modifier = GlanceModifier.fillMaxSize().background(bg).widgetCorners().padding(12.dp).clickable(actionStartActivity(launch)),
    contentAlignment = Alignment.Center,
  ) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
      Box(modifier = GlanceModifier.size(44.dp).cornerRadius(22.dp).background(badge), contentAlignment = Alignment.Center) {
        Image(ImageProvider(R.drawable.ic_widget_key), contentDescription = null, colorFilter = ColorFilter.tint(glyph), modifier = GlanceModifier.size(20.dp))
      }
      Text("Signed out", modifier = GlanceModifier.padding(top = 10.dp), style = TextStyle(color = ink, fontSize = 14.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center))
      Text("Tap to sign in", modifier = GlanceModifier.padding(top = 2.dp), style = TextStyle(color = muted, fontSize = 12.sp, textAlign = TextAlign.Center))
    }
  }
}
