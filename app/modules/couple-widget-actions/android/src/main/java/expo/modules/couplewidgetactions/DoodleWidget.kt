package expo.modules.couplewidgetactions

import android.content.Context
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.glance.currentState
import androidx.glance.appwidget.state.updateAppWidgetState
import androidx.glance.appwidget.GlanceAppWidgetManager
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.net.Uri
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.ColorFilter
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.color.ColorProvider as DayNight
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.ContentScale
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.text.FontFamily
import androidx.glance.text.FontStyle
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextAlign
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import org.json.JSONObject

/** "Farbeat doodle" 2x2: the latest doodle the partner drew, rendered from its stroke JSON. Tap opens /doodle. */
class DoodleWidget : GlanceAppWidget() {
  companion object {
    val REV = longPreferencesKey("rev")
    /** QA-E02: bump Glance state so live sessions recompose. */
    suspend fun refreshAll(context: Context) {
      for (gid in GlanceAppWidgetManager(context).getGlanceIds(DoodleWidget::class.java)) {
        updateAppWidgetState(context, gid) { it[REV] = System.currentTimeMillis() }
        DoodleWidget().update(context, gid)
      }
    }
  }
  override suspend fun provideGlance(context: Context, id: GlanceId) {
    val open = Intent(Intent.ACTION_VIEW, Uri.parse("farbeat://doodle")).apply {
      setPackage(context.packageName)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    provideContent {
      val rev = currentState(DoodleWidget.REV) // QA-E02: subscribe to state changes
      if (WidgetStore.signedOut(context)) SignedOutWidget(context) else {
      // QA-E02: read store inside the lambda so update() recomposition sees fresh values.
      // Pro gate: when locked, never read or draw any doodle content.
      val locked = WidgetStore.doodleLocked(context)
      val json = if (locked) "" else WidgetStore.doodleJson(context)
      val sender = if (locked) "" else WidgetStore.doodleSender(context).ifEmpty { WidgetStore.partnerName(context) }
      val at = if (locked) 0L else WidgetStore.doodleAt(context)
      val caption = if (locked) "" else WidgetStore.doodleCaption(context)
      val bmp = if (json.isNotEmpty()) DoodleRenderer.render(json, 360) else null
      // R17-02: follow system dark mode like Quick Heart (same palette). A drawn doodle keeps its cream paper
      // (DoodleRenderer paints a rounded #FFFDF9 card), so it reads as paper on the dark tile. Figma 153:124.
      val bg = DayNight(day = Color(0xFFFBF6F1), night = Color(0xFF1E1A2E))
      val ink = DayNight(day = Color(0xFF2A1F24), night = Color(0xFFF4ECE8))
      val muted = DayNight(day = Color(0xFF6B5A60), night = Color(0xFFB9AAB0))
      val lockBg = DayNight(day = Color(0xFFE3DBF7), night = Color(0xFF665794))
      val lockTint = DayNight(day = Color(0xFF6E59B0), night = Color(0xFFFFF7F2))
      val link = DayNight(day = Color(0xFF6D59B0), night = ROSE_DARK)
      Column(
        modifier = GlanceModifier.fillMaxSize().background(bg).widgetCorners().padding(12.dp).clickable(actionStartActivity(open)),
        verticalAlignment = Alignment.CenterVertically,
        horizontalAlignment = Alignment.CenterHorizontally,
      ) {
        if (locked) {
          Box(
            modifier = GlanceModifier.size(44.dp).cornerRadius(22.dp).background(lockBg),
            contentAlignment = Alignment.Center,
          ) {
            Image(ImageProvider(R.drawable.ic_widget_lock), contentDescription = null, colorFilter = ColorFilter.tint(lockTint), modifier = GlanceModifier.size(18.dp))
          }
          Text("Doodles on your Home Screen are part of Farbeat Pro", modifier = GlanceModifier.padding(top = 8.dp), style = TextStyle(color = ink, fontSize = 12.sp, fontWeight = FontWeight.Medium, textAlign = TextAlign.Center))
          Text("Open Farbeat", modifier = GlanceModifier.padding(top = 6.dp), style = TextStyle(color = link, fontSize = 12.sp, fontWeight = FontWeight.Bold))
        } else if (bmp != null) {
          Image(ImageProvider(bmp), contentDescription = "Doodle from $sender", contentScale = ContentScale.Fit, modifier = GlanceModifier.defaultWeight().fillMaxWidth())
          if (caption.isNotEmpty()) Text(caption, maxLines = 1, style = TextStyle(color = ink, fontSize = 12.sp, fontStyle = FontStyle.Italic, fontFamily = FontFamily.Serif))
          Text(if (at > 0) "$sender · ${ago(at)}" else sender, maxLines = 1, style = TextStyle(color = muted, fontSize = 11.sp))
        } else {
          Text(if (at > 0) "$sender sent a photo" else "No doodle yet", style = TextStyle(color = ink, fontSize = 14.sp, fontWeight = FontWeight.Medium))
          Text("Tap to draw one", style = TextStyle(color = muted, fontSize = 12.sp))
        }
      }
      }
    }
  }

  private fun ago(at: Long): String {
    if (at <= 0) return ""
    val m = ((System.currentTimeMillis() - at) / 60000).coerceAtLeast(0)
    return when {
      m < 1 -> "just now"
      m < 60 -> "$m min ago"
      m < 1440 -> "${m / 60} h ago"
      else -> "${m / 1440} d ago"
    }
  }
}

class DoodleReceiver : GlanceAppWidgetReceiver() {
  override val glanceAppWidget: GlanceAppWidget = DoodleWidget()
}

object DoodleRenderer {
  private val colors = mapOf(
    "rose" to 0xFFC2456A.toInt(), "blush" to 0xFF3B2A2F.toInt(), "lavender" to 0xFF8F7CC9.toInt(),
    "sky" to 0xFF5C8FC2.toInt(), "butter" to 0xFFE3B23C.toInt(), "mint" to 0xFF4E9A7A.toInt(),
  )

  /** Draws {"strokes":[{color,width,points:[[x,y]..]}]} (points 0..1, width in a 320-unit canvas) onto a square bitmap. */
  fun render(json: String, size: Int): Bitmap? = try {
    val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bmp)
    // R17-02: rounded paper card with transparent corners, so it sits on the widget background in light and dark.
    val r = size * 0.08f
    canvas.clipPath(android.graphics.Path().apply { addRoundRect(android.graphics.RectF(0f, 0f, size.toFloat(), size.toFloat()), r, r, android.graphics.Path.Direction.CW) })
    canvas.drawColor(0xFFFFFDF9.toInt())
    val strokes = JSONObject(json).getJSONArray("strokes")
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND }
    for (i in 0 until strokes.length()) {
      val s = strokes.getJSONObject(i)
      val pts = s.getJSONArray("points")
      if (pts.length() == 0) continue
      paint.color = colors[s.getString("color")] ?: 0xFF3B2A2F.toInt()
      paint.strokeWidth = (s.getDouble("width") * size / 320.0).toFloat()
      val path = Path()
      for (k in 0 until pts.length()) {
        val p = pts.getJSONArray(k)
        val x = (p.getDouble(0) * size).toFloat()
        val y = (p.getDouble(1) * size).toFloat()
        if (k == 0) path.moveTo(x, y) else path.lineTo(x, y)
      }
      if (pts.length() == 1) {
        val p = pts.getJSONArray(0)
        path.lineTo((p.getDouble(0) * size).toFloat() + 0.1f, (p.getDouble(1) * size).toFloat())
      }
      canvas.drawPath(path, paint)
    }
    bmp
  } catch (e: Exception) {
    null
  }
}
