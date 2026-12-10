package expo.modules.couplewidgetactions

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.net.Uri
import android.text.format.DateUtils
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.ColorFilter
import androidx.glance.LocalSize
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.appwidget.state.updateAppWidgetState
import androidx.glance.background
import androidx.glance.color.ColorProvider
import androidx.glance.currentState
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.ContentScale
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxHeight
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontFamily
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextAlign
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider as GColor
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.Calendar
import java.util.Locale

/**
 * "Farbeat song" widget (Pro): the newest song the partner sent in the last 7 days. 2x2 small layout, 4x2 medium.
 * Design: Figma "Soundtrack · Song widget · states" (101:1470). Day/night colours via ColorProvider(day, night),
 * so switching dark mode recolours it without waiting for an update.
 */
class SongWidget : GlanceAppWidget() {
  companion object {
    val REV = longPreferencesKey("rev")
    private val SMALL = DpSize(110.dp, 110.dp)
    private val MEDIUM = DpSize(250.dp, 110.dp)
    const val DAYS_MS = 7L * 86_400_000L
    suspend fun refreshAll(context: Context) {
      for (gid in GlanceAppWidgetManager(context).getGlanceIds(SongWidget::class.java)) {
        updateAppWidgetState(context, gid) { it[REV] = System.currentTimeMillis() }
        SongWidget().update(context, gid)
      }
    }
  }

  override val sizeMode = SizeMode.Responsive(setOf(SMALL, MEDIUM))

  private fun c(day: Long, night: Long) = ColorProvider(day = Color(day), night = Color(night))
  private val ink = c(0xFF3B2A2F, 0xFFF5ECF0)
  private val muted = c(0xFF7A6268, 0xFFBEB0C8)
  private val rose = c(0xFFA63759, 0xFFF0AABE)
  private val chip = c(0xFFE3DBF7, 0xFF5C4F8C)
  private val chipInk = c(0xFF6E59B0, 0xFFE0D9FA)
  private val cream = c(0xFFFAF5F2, 0xFF1F1A2E)
  private val lavender = c(0xFFDCCBFF, 0xFF3E3460)
  private val noteBg = c(0xFFECE2FF, 0xFF5C4F8C)

  private fun open(context: Context, url: String) = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
    setPackage(context.packageName)
    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
  }

  override suspend fun provideGlance(context: Context, id: GlanceId) {
    provideContent {
      currentState(REV) // recompose on refreshAll
      if (WidgetStore.signedOut(context)) SignedOutWidget(context) else {
      val locked = WidgetStore.songLocked(context)
      val at = if (locked) 0L else WidgetStore.songAt(context)
      val title = if (locked) "" else WidgetStore.songTitle(context)
      val fresh = title.isNotEmpty() && at > 0 && System.currentTimeMillis() - at < DAYS_MS
      val sender = WidgetStore.songSender(context).ifEmpty { WidgetStore.partnerName(context) }
      val art = if (fresh && WidgetStore.songArtReady(context)) BitmapFactory.decodeFile(WidgetStore.songArtFile(context).path) else null
      val medium = LocalSize.current.width >= MEDIUM.width
      val url = when { locked -> "farbeat://settings/pro"; fresh -> "farbeat://soundtrack"; else -> "farbeat://song-send" }
      Box(
        modifier = GlanceModifier.fillMaxSize().background(if (fresh && medium) lavender else cream).widgetCorners()
          .padding(if (medium) 16.dp else 14.dp).clickable(actionStartActivity(open(context, url))),
        contentAlignment = if (fresh && !medium) Alignment.TopStart else Alignment.Center,
      ) {
        when {
          locked -> Locked(medium)
          fresh -> if (medium) SongMedium(title, WidgetStore.songArtist(context), WidgetStore.songNote(context), sender, at, art)
                   else SongSmall(title, WidgetStore.songArtist(context), sender, art)
          else -> Empty(medium, sender)
        }
      }
      }
    }
  }

  @Composable private fun Artwork(art: Bitmap?, side: Int, radius: Int) {
    if (art != null) {
      Image(ImageProvider(art), contentDescription = null, contentScale = ContentScale.Crop,
        modifier = GlanceModifier.size(side.dp).cornerRadius(radius.dp))
    } else {
      Box(GlanceModifier.size(side.dp).cornerRadius(radius.dp).background(noteBg), contentAlignment = Alignment.Center) {
        Text("♪", style = TextStyle(color = chipInk, fontSize = (side * 0.45).sp, fontWeight = FontWeight.Bold))
      }
    }
  }

  @Composable private fun SongSmall(title: String, artist: String, sender: String, art: Bitmap?) {
    Column(modifier = GlanceModifier.fillMaxSize()) {
      Artwork(art, 64, 12)
      Spacer(GlanceModifier.defaultWeight())
      Text("FROM ${sender.uppercase(Locale.getDefault())}", maxLines = 1, style = TextStyle(color = rose, fontSize = 11.sp, fontWeight = FontWeight.Bold))
      Text(title, maxLines = 1, style = TextStyle(color = ink, fontSize = 15.sp, fontWeight = FontWeight.Bold))
      if (artist.isNotEmpty()) Text(artist, maxLines = 1, style = TextStyle(color = muted, fontSize = 13.sp))
    }
  }

  @Composable private fun SongMedium(title: String, artist: String, note: String, sender: String, at: Long, art: Bitmap?) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = GlanceModifier.fillMaxSize()) {
      Artwork(art, 128, 16)
      Spacer(GlanceModifier.width(16.dp))
      Column(modifier = GlanceModifier.defaultWeight()) {
        Text("${dayWord(at)} · FROM ${sender.uppercase(Locale.getDefault())}", maxLines = 1, style = TextStyle(color = ink, fontSize = 11.sp, fontWeight = FontWeight.Bold))
        Text(title, maxLines = 1, style = TextStyle(color = ink, fontSize = 18.sp, fontWeight = FontWeight.Bold))
        if (artist.isNotEmpty()) Text(artist, maxLines = 1, style = TextStyle(color = ink, fontSize = 14.sp))
        if (note.isNotEmpty()) {
          Spacer(GlanceModifier.height(4.dp))
          Text(note, maxLines = 2, style = TextStyle(color = ink, fontSize = 20.sp, fontFamily = FontFamily.Cursive))
        }
      }
    }
  }

  @Composable private fun Empty(medium: Boolean, sender: String) {
    val who = sender.ifEmpty { "your person" }
    if (medium) {
      Row(verticalAlignment = Alignment.CenterVertically, modifier = GlanceModifier.fillMaxSize()) {
        Box(GlanceModifier.size(84.dp).cornerRadius(42.dp).background(noteBg), contentAlignment = Alignment.Center) {
          Text("♪", style = TextStyle(color = chipInk, fontSize = 36.sp, fontWeight = FontWeight.Bold))
        }
        Spacer(GlanceModifier.width(18.dp))
        Column(modifier = GlanceModifier.defaultWeight()) {
          Text("No song from $who this week", maxLines = 2, style = TextStyle(color = ink, fontSize = 16.sp, fontWeight = FontWeight.Bold))
          Text("Tap to send them one", style = TextStyle(color = muted, fontSize = 13.sp))
        }
      }
    } else {
      Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Box(GlanceModifier.size(52.dp).cornerRadius(26.dp).background(noteBg), contentAlignment = Alignment.Center) {
          Text("♪", style = TextStyle(color = chipInk, fontSize = 24.sp, fontWeight = FontWeight.Bold))
        }
        Text("No song yet", modifier = GlanceModifier.padding(top = 6.dp), style = TextStyle(color = ink, fontSize = 13.sp, fontWeight = FontWeight.Bold))
        Text("Tap to send $who one", maxLines = 2, style = TextStyle(color = muted, fontSize = 12.sp, textAlign = TextAlign.Center))
      }
    }
  }

  @Composable private fun Locked(medium: Boolean) {
    val copy = "Songs on your Home Screen are part of Farbeat Pro"
    val lock: @Composable () -> Unit = {
      Box(GlanceModifier.size(44.dp).cornerRadius(22.dp).background(chip), contentAlignment = Alignment.Center) {
        Image(ImageProvider(R.drawable.ic_widget_lock), contentDescription = null, colorFilter = ColorFilter.tint(chipInk), modifier = GlanceModifier.size(18.dp))
      }
    }
    val pill: @Composable () -> Unit = {
      Box(GlanceModifier.cornerRadius(13.dp).background(chip).padding(horizontal = 12.dp, vertical = 4.dp)) {
        Text("Open Farbeat", style = TextStyle(color = chipInk, fontSize = 12.sp, fontWeight = FontWeight.Bold))
      }
    }
    if (medium) {
      Row(verticalAlignment = Alignment.CenterVertically, modifier = GlanceModifier.fillMaxSize()) {
        lock()
        Spacer(GlanceModifier.width(14.dp))
        Column(modifier = GlanceModifier.defaultWeight()) {
          Text(copy, maxLines = 2, style = TextStyle(color = ink, fontSize = 15.sp))
          Spacer(GlanceModifier.height(8.dp))
          pill()
        }
      }
    } else {
      Column(horizontalAlignment = Alignment.CenterHorizontally) {
        lock()
        Text(copy, maxLines = 3, modifier = GlanceModifier.padding(vertical = 6.dp), style = TextStyle(color = ink, fontSize = 11.sp, textAlign = TextAlign.Center))
        pill()
      }
    }
  }

  /** TODAY, YESTERDAY or the weekday (device calendar). */
  private fun dayWord(at: Long): String {
    if (DateUtils.isToday(at)) return "TODAY"
    if (DateUtils.isToday(at + DateUtils.DAY_IN_MILLIS)) return "YESTERDAY"
    val c = Calendar.getInstance().apply { timeInMillis = at }
    return (c.getDisplayName(Calendar.DAY_OF_WEEK, Calendar.LONG, Locale.getDefault()) ?: "").uppercase(Locale.getDefault())
  }
}

class SongReceiver : GlanceAppWidgetReceiver() {
  override val glanceAppWidget: GlanceAppWidget = SongWidget()
}

/** Downloads song artwork (allow-listed music CDNs only) into a 300 px square JPEG for the widget. */
object SongArt {
  private val HOSTS = listOf(
    Regex("^i\\.scdn\\.co$"), Regex("^[a-z0-9-]+\\.spotifycdn\\.com$"),
    Regex("^is[0-9]+-ssl\\.mzstatic\\.com$"), Regex("^i[0-9]?\\.ytimg\\.com$"),
  )
  private const val SIDE = 300
  private const val MAX_BYTES = 5_000_000

  /** Same rule as songs.allowedArt in the app: https and a known image host. */
  fun allowed(url: String): String? {
    if (url.isEmpty() || url.length > 500 || url.any { it.isWhitespace() }) return null
    val u = runCatching { URL(url) }.getOrNull() ?: return null
    if (u.protocol != "https") return null
    val host = u.host.lowercase(Locale.US)
    return if (HOSTS.any { it.matches(host) }) url else null
  }

  suspend fun download(context: Context, url: String) {
    val conn = URL(url).openConnection() as HttpURLConnection
    conn.connectTimeout = 10_000
    conn.readTimeout = 10_000
    conn.instanceFollowRedirects = false
    val bytes = try {
      if (conn.responseCode != 200) return
      conn.inputStream.use { input ->
        val out = java.io.ByteArrayOutputStream()
        val buf = ByteArray(16_384)
        while (true) {
          val n = input.read(buf)
          if (n < 0) break
          out.write(buf, 0, n)
          if (out.size() > MAX_BYTES) return
        }
        out.toByteArray()
      }
    } finally { conn.disconnect() }
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return
    var sample = 1
    while (minOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= SIDE) sample *= 2
    val src = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return
    val side = minOf(src.width, src.height) // centred square crop
    val square = Bitmap.createBitmap(SIDE, SIDE, Bitmap.Config.ARGB_8888)
    Canvas(square).drawBitmap(src, Rect((src.width - side) / 2, (src.height - side) / 2, (src.width + side) / 2, (src.height + side) / 2),
      Rect(0, 0, SIDE, SIDE), Paint(Paint.FILTER_BITMAP_FLAG))
    src.recycle()
    // Drop the result if the song changed or the widget was locked while downloading.
    if (WidgetStore.songLocked(context) || WidgetStore.songArtUrl(context) != url) return
    val file = WidgetStore.songArtFile(context)
    val tmp = File(file.parentFile, "song_art.tmp")
    tmp.outputStream().use { square.compress(Bitmap.CompressFormat.JPEG, 85, it) }
    square.recycle()
    if (!tmp.renameTo(file)) { tmp.delete(); return }
    WidgetStore.markSongArtSaved(context, url)
    SongWidget.refreshAll(context)
  }
}
