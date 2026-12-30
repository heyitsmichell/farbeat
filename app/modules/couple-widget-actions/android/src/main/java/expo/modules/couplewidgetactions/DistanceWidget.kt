package expo.modules.couplewidgetactions

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProviderInfo
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.glance.ColorFilter
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalSize
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.LocalAppWidgetOptions
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.compose
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.appwidget.state.updateAppWidgetState
import androidx.glance.background
import androidx.glance.color.ColorProvider as DayNight
import androidx.glance.currentState
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.semantics.contentDescription
import androidx.glance.semantics.semantics
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONObject

/** One ready-made picture, worked out by the app. See docs/CONTRACT-distance-widget-2026-12-25.md §2. */
data class DistanceEntry(
  val at: Long,
  val big: String = "",
  val about: Boolean = false,
  val l1: String = "",
  val l2: String = "",
  val wide: String = "",
  val lock: String = "",
  val them: Float = 0f,
  val me: Float = 1f,
  val plane: String = "",
  val dashed: String = "",
  val heart: Boolean = false,
  val together: Boolean = false,
  val themName: String = "",
  val meName: String = "",
  val url: String = "",
  val say: String = "",
  val sayLock: String = "",
  /** Mochi body colours as ARGB (Your Mochi colour, 0072; contract §6). Missing or unreadable: yellow for me, pink for them. */
  val meColour: Long = DEFAULT_ME,
  val themColour: Long = DEFAULT_THEM,
)

const val DEFAULT_ME = 0xFFFFE7A8
const val DEFAULT_THEM = 0xFFFBC9D5

/** "#RRGGBB" from the app to an opaque ARGB colour, or null. */
fun mochiColour(hex: String?): Long? {
  val h = hex?.trim()?.removePrefix("#") ?: return null
  if (h.length != 6 || !h.all { it.isDigit() || it.lowercaseChar() in 'a'..'f' }) return null
  return 0xFF000000L or h.toLong(16)
}

/** The stored list: { v, look, entries }. Unknown fields are ignored. */
class DistanceList(val look: String, val entries: List<DistanceEntry>) {
  /** The last picture whose time has come (the first one if the phone's clock is behind). */
  fun at(now: Long): DistanceEntry = entries.lastOrNull { it.at <= now } ?: entries.first()

  companion object {
    fun read(context: Context): DistanceList? = parse(WidgetStore.distanceJson(context))

    /** Null when the text is missing, broken or has no usable picture. */
    fun parse(json: String): DistanceList? = runCatching {
      val root = JSONObject(json)
      val array = root.getJSONArray("entries")
      val me = mochiColour(root.text("me")) ?: DEFAULT_ME
      val them = mochiColour(root.text("them")) ?: DEFAULT_THEM
      val entries = (0 until array.length()).mapNotNull { i -> array.optJSONObject(i)?.let { entry(it)?.copy(meColour = me, themColour = them) } }.sortedBy { it.at }
      if (entries.isEmpty()) null else DistanceList(root.text("look"), entries)
    }.getOrNull()

    private fun JSONObject.text(key: String): String = if (isNull(key)) "" else optString(key, "")

    private fun JSONObject.part(key: String, fallback: Float): Float {
      val v = optDouble(key, Double.NaN)
      return if (v.isNaN()) fallback else v.toFloat().coerceIn(0f, 1f)
    }

    private fun entry(o: JSONObject): DistanceEntry? {
      val at = o.optLong("at", -1L)
      if (at < 0) return null
      val names = o.optJSONObject("names")
      return DistanceEntry(
        at = at, big = o.text("big"), about = o.optBoolean("about", false),
        l1 = o.text("l1"), l2 = o.text("l2"), wide = o.text("wide"), lock = o.text("lock"),
        them = o.part("them", 0f), me = o.part("me", 1f),
        plane = o.text("plane"), dashed = o.text("dashed"),
        heart = o.optBoolean("heart", false), together = o.text("card") == "together",
        themName = names?.text("them") ?: "", meName = names?.text("me") ?: "",
        url = o.text("url"), say = o.text("say"), sayLock = o.text("sayLock"),
      )
    }
  }
}

/** Card, text, muted and line colours of the Farbeat look (contract §5). */
private class Palette(
  val card: ColorProvider, val together: ColorProvider, val text: ColorProvider,
  val muted: ColorProvider, val line: ColorProvider, val edge: ColorProvider?,
)

private fun palette(look: String): Palette {
  fun one(v: Long) = ColorProvider(Color(v))
  fun two(day: Long, night: Long) = DayNight(day = Color(day), night = Color(night))
  return when (look) {
    "light" -> Palette(one(0xFFFFF7F1), one(0xFFF9D3DA), one(0xFF3B2A2F), one(0xFF7A6268), one(0xFFC2456A), null)
    "dusk" -> Palette(one(0xFF33284A), one(0xFF4A2B3F), one(0xFFF7EEF6), one(0xFFCDBEDB), one(0xFFFFD89A), null)
    "midnight" -> Palette(one(0xFF000000), one(0xFF000000), one(0xFFF7EEF6), one(0xFFBDB0C2), one(0xFFFFD89A), one(0xFF2E2638))
    else -> Palette( // match the phone: Light or Dusk
      two(0xFFFFF7F1, 0xFF33284A), two(0xFFF9D3DA, 0xFF4A2B3F), two(0xFF3B2A2F, 0xFFF7EEF6),
      two(0xFF7A6268, 0xFFCDBEDB), two(0xFFC2456A, 0xFFFFD89A), null,
    )
  }
}

/** Text sizes (sp) and the largest Mochi (dp) of one layout step. */
private class Type(val pad: Int, val about: Float, val number: Float, val line1: Float, val line2: Float, val mochi: Float)

private val SMALL = Type(14, 12f, 24f, 12.5f, 13f, 34f)
private val WIDE = Type(16, 16f, 30f, 13f, 13f, 44f)
private val TALL = Type(24, 22f, 44f, 16f, 16f, 66f)
private const val MOCHI_MIN = 22f
private const val NAME_SP = 12f

/** Measures in dp, with the phone's text size, so no line is cut in the middle. */
private class Measure(context: Context) {
  private val scale = context.resources.configuration.fontScale

  /** Factor for a text size that may grow with the phone's setting only up to `cap`. */
  fun upTo(cap: Float): Float = min(1f, cap / scale)
  private val paint = Paint()

  fun width(text: String, sp: Float, bold: Boolean): Float {
    paint.typeface = Typeface.create(Typeface.DEFAULT, if (bold) Typeface.BOLD else Typeface.NORMAL)
    paint.textSize = sp * scale
    return paint.measureText(text) * 1.07f // room for phones with a wider font
  }

  fun height(sp: Float): Float = sp * scale * 1.35f

  /** Lines needed when wrapped at spaces; a word wider than the space counts as too many. */
  fun lines(text: String, sp: Float, bold: Boolean, space: Float): Int {
    var lines = 1
    var row = ""
    for (word in text.split(' ')) {
      if (width(word, sp, bold) > space) return 99
      val next = if (row.isEmpty()) word else "$row $word"
      if (width(next, sp, bold) <= space) row = next else { lines++; row = word }
    }
    return lines
  }
}

/** One of the lines under the number, measured. */
private class TextRow(val text: String, val sp: Float, val bold: Boolean, val lines: Int, val height: Float)

/** The big line: a number on one row (maybe with "about"), or words on up to two rows. */
private class Head(val about: String, val big: String, val aboutSp: Float, val sp: Float, val lines: Int, val aboveAbout: Boolean, val height: Float, val width: Float)

/**
 * `grow` holds back very large text for the head only. `oneLine` asks head words to shrink onto one row
 * (they stay on two when they would get smaller than the lines below).
 */
private fun headFor(m: Measure, e: DistanceEntry, type: Type, grow: Float, w: Float, h: Float, oneLine: Boolean = false): Head? {
  var big = e.big
  var about = ""
  // "about 5,900 km": the first word is drawn smaller.
  if (e.about && big.contains(' ') && big.substringBefore(' ').none { it.isDigit() }) {
    about = big.substringBefore(' ')
    big = big.substringAfter(' ')
  }
  if (big.isEmpty()) return null
  val numberSp = type.number * grow
  val smallSp = type.about * grow
  if (big.any { it.isDigit() }) {
    val aboutW = if (about.isEmpty()) 0f else m.width("$about ", smallSp, false)
    var fit = min(1f, min(w / (aboutW + m.width(big, numberSp, true)), h / m.height(numberSp)))
    // Very large text on a narrow widget: "about" moves above, so the number can stay large.
    val above = about.isNotEmpty() && fit < 0.75f && h >= m.height(smallSp) + m.height(numberSp) * 0.75f
    if (above) fit = min(1f, min(w / m.width(big, numberSp, true), (h - m.height(smallSp)) / m.height(numberSp)))
    val sp = numberSp * fit
    val aboutSp = if (above) smallSp else smallSp * fit
    val height = m.height(sp) + if (above) m.height(aboutSp) else 0f
    val width = m.width(big, sp, true) + if (above || about.isEmpty()) 0f else aboutW * fit
    return Head(about, big, aboutSp, sp, 1, above, height, width)
  }
  val full = numberSp * 0.82f
  var sp = full
  var lines = m.lines(big, sp, true, w)
  if (oneLine) {
    while (sp > type.line1 && lines > 1) { sp -= 1f; lines = m.lines(big, sp, true, w) }
    if (lines > 1) { sp = full; lines = m.lines(big, sp, true, w) }
  }
  while (sp > 10f && (lines > 2 || lines * m.height(sp) > h)) { sp -= 1f; lines = m.lines(big, sp, true, w) }
  lines = lines.coerceIn(1, 2)
  return Head("", big, 0f, sp, lines, false, lines * m.height(sp), min(w, m.width(big, sp, true)))
}

/** "Farbeat distance": how far apart you are. No logic here, it draws the picture that is due (contract §4). */
class DistanceWidget : GlanceAppWidget() {
  companion object {
    val REV = longPreferencesKey("rev")

    suspend fun refreshAll(context: Context) {
      for (gid in GlanceAppWidgetManager(context).getGlanceIds(DistanceWidget::class.java)) {
        updateAppWidgetState(context, gid) { it[REV] = System.currentTimeMillis() }
        DistanceWidget().update(context, gid)
      }
    }

    /**
     * For the alarm: refreshAll draws in a Glance session, which is WorkManager work and waits while the phone
     * dozes (QA-P2-261). compose() runs the same picture right here, and we hand it to the launcher ourselves.
     */
    suspend fun drawNow(context: Context) {
      val widgets = AppWidgetManager.getInstance(context)
      val glance = GlanceAppWidgetManager(context)
      var failed: Exception? = null
      for (id in ids(context)) {
        // One widget that fails must not stop the others.
        try {
          // The options carry the size and whether it sits on the lock screen.
          val views = DistanceWidget().compose(context, glance.getGlanceIdBy(id), options = widgets.getAppWidgetOptions(id))
          widgets.updateAppWidget(id, views)
        } catch (e: CancellationException) {
          throw e
        } catch (e: Exception) {
          if (failed == null) failed = e
        }
      }
      failed?.let { throw it }
    }

    fun redrawSoon(context: Context) {
      val app = context.applicationContext
      CoroutineScope(Dispatchers.Default).launch { runCatching { refreshAll(app) } }
    }

    fun count(context: Context): Int = ids(context).size

    private fun ids(context: Context): IntArray =
      AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, DistanceReceiver::class.java))
  }

  override val sizeMode = SizeMode.Exact

  override suspend fun provideGlance(context: Context, id: GlanceId) {
    provideContent {
      currentState(REV) // recompose on refreshAll
      val options = LocalAppWidgetOptions.current
      val host = options.getInt(AppWidgetManager.OPTION_APPWIDGET_HOST_CATEGORY, AppWidgetProviderInfo.WIDGET_CATEGORY_HOME_SCREEN)
      val locked = host and AppWidgetProviderInfo.WIDGET_CATEGORY_KEYGUARD != 0

      val signedOut = WidgetStore.signedOut(context)
      val list = if (signedOut) null else DistanceList.read(context)
      // Without a list: signed out, not paired, or paired with nothing written yet.
      val entry = list?.at(System.currentTimeMillis()) ?: when {
        signedOut -> noList(context, R.string.distance_signed_out, R.string.distance_sign_in, R.string.distance_sign_in, "both")
        !WidgetStore.hasCredentials(context) -> noList(context, R.string.distance_pair_up, R.string.distance_needs_two, R.string.distance_needs_two_wide, "them")
        else -> noList(context, R.string.distance_set_up, 0, 0, "")
      }
      Card(context, entry, palette(list?.look ?: ""), locked, list != null)
    }
  }

  private fun noList(context: Context, big: Int, line: Int, wide: Int, dashed: String): DistanceEntry {
    val title = context.getString(big)
    val short = if (line == 0) "" else context.getString(line)
    val long = if (wide == 0) "" else context.getString(wide)
    val say = if (long.isEmpty()) "$title." else "$title. $long"
    return DistanceEntry(at = 0, big = title, l1 = short, wide = long, lock = short, dashed = dashed, say = say, sayLock = say)
  }

  private fun open(context: Context, url: String, hasList: Boolean): Intent {
    val intent = if (hasList) {
      Intent(Intent.ACTION_VIEW, Uri.parse(if (url.startsWith("farbeat://")) url else "farbeat://map"))
    } else {
      context.packageManager.getLaunchIntentForPackage(context.packageName) ?: Intent()
    }
    return intent.apply {
      setPackage(context.packageName)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
  }

  @Composable private fun Card(context: Context, e: DistanceEntry, p: Palette, locked: Boolean, hasList: Boolean) {
    val size = LocalSize.current
    val w = size.width.value
    val h = size.height.value
    // A lock screen never shows city names: only `lock` and `sayLock` are used there.
    val say = if (locked) e.sayLock.ifEmpty { listOf(e.big, e.lock).filter { it.isNotEmpty() }.joinToString(". ") } else e.say
    val spoken = say.ifEmpty { context.getString(R.string.distance_widget_label) } // only the two Mochis
    val root = GlanceModifier.fillMaxSize().clickable(actionStartActivity(open(context, e.url, hasList)))
      .semantics { contentDescription = spoken }
    val card = if (e.together) p.together else p.card
    val body: @Composable () -> Unit = {
      when {
        h < 90f -> Strip(context, e, p, locked, w, h)
        w < 230f -> Full(context, e, p, locked, w, h, SMALL, wideCard = false)
        else -> Full(context, e, p, locked, w, h, if (h >= 190f) TALL else WIDE, wideCard = true)
      }
    }
    if (p.edge == null) {
      Box(root.background(card).widgetCorners()) { body() }
    } else {
      // Midnight is black with a thin edge: an outer card in the edge colour, 1 dp showing.
      val inner = if (Build.VERSION.SDK_INT >= 31) {
        val r = context.resources
        (r.getDimension(android.R.dimen.system_app_widget_background_radius) / r.displayMetrics.density - 1f).dp
      } else 23.dp
      Box(root.background(p.edge).widgetCorners().padding(1.dp)) {
        Box(GlanceModifier.fillMaxSize().background(card).cornerRadius(inner)) { body() }
      }
    }
  }

  /** Under 90 dp high: the number and one line (2x1), from 170 dp wide with the picture beside them (3x1). */
  @Composable private fun Strip(context: Context, e: DistanceEntry, p: Palette, locked: Boolean, w: Float, h: Float) {
    val m = Measure(context)
    val inner = w - 28f
    val avail = h - 4f
    val wantPicture = w >= 170f
    val type = Type(14, 13f, 22f, 12.5f, 12.5f, 30f)
    val head = headFor(m, e, type, m.upTo(1.5f), if (wantPicture) max(inner - 70f, inner * 0.55f) else inner, avail)
    if (head == null) { // no words at all: just the two Mochis
      Box(GlanceModifier.fillMaxSize().padding(horizontal = 14.dp), contentAlignment = Alignment.Center) {
        Picture(context, e, p, inner, mochiFor(e, avail, type.mochi).coerceAtLeast(16f))
      }
      return
    }
    val text = if (locked) e.lock else e.l2.ifEmpty { e.l1 }
    val textSpace = if (wantPicture) max(head.width, inner - 80f) else inner
    val showText = text.isNotEmpty() && head.height + m.height(type.line2) <= avail && m.width(text, type.line2, false) <= textSpace
    val textW = max(head.width, if (showText) m.width(text, type.line2, false) else 0f)
    val picW = min(120f, inner - textW - 8f)
    val mochi = mochiFor(e, avail - 4f, type.mochi)
    Row(GlanceModifier.fillMaxSize().padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically) {
      Column(GlanceModifier.defaultWeight()) {
        HeadLine(head, p)
        if (showText) Line(text, type.line2, p.muted, 1)
      }
      if (wantPicture && picW >= 68f && mochi >= 16f) Picture(context, e, p, picW, mochi)
    }
  }

  /** The cards: picture, (cities), number, lines. Short of room, the second line goes first, then the picture. */
  @Composable private fun Full(context: Context, e: DistanceEntry, p: Palette, locked: Boolean, w: Float, h: Float, type: Type, wideCard: Boolean) {
    val m = Measure(context)
    val pad = if (h < 120f) 10 else type.pad
    val width = w - 2 * pad
    val height = h - 2 * pad
    val grow = m.upTo(if (wideCard) 1.3f else 1.5f)
    val trip = e.about || e.plane == "them" || e.plane == "me" || e.plane == "both"
    val smallest = pictureHeight(e, MOCHI_MIN) + 4f

    // A line: what it says, how it looks and the room it takes. Null when it needs more than two rows.
    fun row(text: String, sp: Float, bold: Boolean): TextRow? {
      if (text.isEmpty()) return null
      val lines = m.lines(text, sp, bold, width)
      return if (lines <= 2) TextRow(text, sp, bold, lines, lines * m.height(sp) + 2f) else null
    }
    val first: TextRow?
    val second: TextRow? // small card only
    if (locked) {
      first = row(e.lock, type.line1, false)
      second = null
    } else if (wideCard) {
      val whole = e.wide.ifEmpty { listOf(e.l1, e.l2).filter { it.isNotEmpty() }.joinToString(" · ") }
      first = row(whole, type.line1, false) ?: row(e.l2, type.line1, false) ?: row(e.l1, type.line1, false)
      second = null
    } else {
      first = row(e.l1, type.line1, false)
      second = row(e.l2, type.line2, true)
    }
    // In a trip the landing line is the one to keep.
    val wanted = if (trip) second ?: first else first ?: second

    // The head leaves room for one line, unless that would make it smaller than the line itself.
    val headRoom = height - (wanted?.height ?: 0f)
    var head = headFor(m, e, type, grow, width, if (headRoom >= m.height(type.line1) * 1.1f) headRoom else height)
    // Head words on two rows give way to one row before the line or the picture is lost.
    if (head != null && head.lines == 2 && head.height + (wanted?.height ?: 0f) + smallest > height) {
      val one = headFor(m, e, type, grow, width, height, oneLine = true)
      if (one != null && one.lines == 1) head = one
    }
    val room = height - (head?.height ?: 0f)

    var top: TextRow? = null
    var bottom: TextRow? = null
    if (first != null && second != null &&
      first.height + second.height + (if (room - first.height >= smallest) smallest else 0f) <= room
    ) {
      top = first
      bottom = second
    } else {
      val order = if (trip) listOf(second, first) else listOf(first, second)
      val one = order.firstOrNull { it != null && it.height <= room }
      if (one != null && one === second) bottom = one else top = one
      // A wide line that doesn't fit gives way to the landing line.
      if (one == null && wideCard && !locked) top = row(e.l2, type.line1, false)?.takeIf { it.height <= room }
    }
    val used = (head?.height ?: 0f) + (top?.height ?: 0f) + (bottom?.height ?: 0f)
    val hasPicture = height - used >= smallest

    var forPicture = height - used - 4f
    val names = wideCard && !locked && hasPicture && (e.themName.isNotEmpty() || e.meName.isNotEmpty()) &&
      forPicture - m.height(NAME_SP) >= smallest &&
      m.width(e.themName, NAME_SP, false) <= width / 2 && m.width(e.meName, NAME_SP, false) <= width / 2
    if (names) forPicture -= m.height(NAME_SP)
    val mochi = mochiFor(e, forPicture, min(type.mochi, width / 3.5f))
    val drawPicture = hasPicture && mochi >= MOCHI_MIN

    val title = head
    Column(
      GlanceModifier.fillMaxSize().padding(pad.dp),
      // Without the picture the words sit in the middle, not at the bottom of an empty card.
      verticalAlignment = if (title == null || !drawPicture) Alignment.CenterVertically else Alignment.Top,
    ) {
      if (drawPicture) Picture(context, e, p, width, mochi)
      if (names) {
        Row(GlanceModifier.fillMaxWidth()) {
          Line(e.themName, NAME_SP, p.muted, 1)
          Spacer(GlanceModifier.defaultWeight())
          Line(e.meName, NAME_SP, p.muted, 1)
        }
      }
      if (title != null) {
        if (drawPicture) Spacer(GlanceModifier.defaultWeight())
        HeadLine(title, p)
        if (drawPicture && !wideCard && (top != null || bottom != null)) Spacer(GlanceModifier.defaultWeight())
      }
      top?.let { Line(it.text, it.sp, p.muted, it.lines) }
      bottom?.let { Line(it.text, it.sp, p.text, it.lines, bold = true) }
    }
  }

  @Composable private fun Line(text: String, sp: Float, color: ColorProvider, lines: Int, bold: Boolean = false) {
    Text(text, maxLines = lines, style = TextStyle(color = color, fontSize = sp.sp, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal))
  }

  @Composable private fun HeadLine(head: Head, p: Palette) {
    val number: @Composable () -> Unit = {
      Text(head.big, maxLines = head.lines, style = TextStyle(color = p.text, fontSize = head.sp.sp, fontWeight = FontWeight.Bold))
    }
    val about: @Composable (GlanceModifier) -> Unit = { modifier ->
      Text("${head.about} ", modifier = modifier, maxLines = 1, style = TextStyle(color = p.text, fontSize = head.aboutSp.sp, fontWeight = FontWeight.Medium))
    }
    when {
      head.about.isEmpty() -> number()
      head.aboveAbout -> Column { about(GlanceModifier); number() }
      else -> Row(verticalAlignment = Alignment.Bottom) {
        about(GlanceModifier.padding(bottom = ((head.sp - head.aboutSp) * 0.17f).dp))
        number()
      }
    }
  }

  private fun flying(e: DistanceEntry, me: Boolean): Boolean {
    val plane = e.plane.removeSuffix("Home")
    return plane == "both" || plane == (if (me) "me" else "them")
  }

  private fun ghost(e: DistanceEntry, me: Boolean) = e.dashed == "both" || e.dashed == (if (me) "me" else "them")

  /**
   * The Mochi in two layers (contract §6): a white body tinted with the person's colour, and on top the face,
   * outline and plane, never tinted. Partner flies right to me; going home it flies left. Me the other way round.
   */
  private fun faceImage(e: DistanceEntry, me: Boolean): Int {
    if (!flying(e, me)) return R.drawable.ic_distance_face
    val home = e.plane.endsWith("Home")
    val left = if (me) !home else home
    return if (left) R.drawable.ic_distance_face_left else R.drawable.ic_distance_face_right
  }
  private fun bodyImage(e: DistanceEntry, me: Boolean) = if (flying(e, me)) R.drawable.ic_distance_body_plane else R.drawable.ic_distance_body

  // Heights in dp for a Mochi `m` dp wide. The drawables are 120 x 102, with a plane 120 x 146.
  private fun hasPlane(e: DistanceEntry) = flying(e, false) || flying(e, true)
  private fun tall(e: DistanceEntry, me: Boolean, m: Float) = m * (if (flying(e, me)) 146f else 102f) / 120f
  private fun rise(e: DistanceEntry, m: Float) = if (e.together) 0f else m * 0.35f
  private fun headroom(e: DistanceEntry, m: Float) = if (e.together && e.heart) m * 0.45f else 0f
  private fun pictureHeight(e: DistanceEntry, m: Float) = headroom(e, m) + rise(e, m) + m * (if (hasPlane(e)) 146f else 102f) / 120f
  private fun mochiFor(e: DistanceEntry, height: Float, max: Float) = min(max, height / pictureHeight(e, 1f))

  /** The two Mochis on their dotted line. Same places as on iPhone: they can't overlap. */
  @Composable private fun Picture(context: Context, e: DistanceEntry, p: Palette, w: Float, m: Float) {
    val xThem = max(0f, e.them * (w - 2 * m))
    val xMe = max(xThem + m, m + e.me * (w - 2 * m))
    val rise = rise(e, m)
    val top = headroom(e, m)
    val height = pictureHeight(e, m)
    // How far down the arc is at x (0 in the middle, `rise` at both ends).
    fun drop(centre: Float): Float {
      val t = ((centre - m / 2) / max(1f, w - m)).coerceIn(0f, 1f)
      return rise * (2 * t - 1) * (2 * t - 1)
    }
    val scale = min(2f, context.resources.displayMetrics.density)
    Box(GlanceModifier.width(w.dp).height(height.dp)) {
      if (!e.together) {
        Image(
          ImageProvider(line(w, height, m, scale, xThem + m / 2, xMe + m / 2) { x -> top + m * 0.55f + drop(x) }),
          contentDescription = null, colorFilter = ColorFilter.tint(p.line), modifier = GlanceModifier.size(w.dp, height.dp),
        )
      }
      Row {
        Spacer(GlanceModifier.width(xThem.dp))
        Mochi(context, e, false, p, m, top + drop(xThem + m / 2), scale)
        Spacer(GlanceModifier.width((xMe - xThem - m).dp))
        Mochi(context, e, true, p, m, top + drop(xMe + m / 2), scale)
      }
      if (e.heart) {
        val heart = m * 0.36f
        val mid = (xThem + xMe + m) / 2
        Row {
          Spacer(GlanceModifier.width(max(0f, mid - heart / 2).dp))
          Column {
            Spacer(GlanceModifier.height((if (e.together) 0f else max(0f, top + m * 0.55f + drop(mid) - heart / 2)).dp))
            Image(ImageProvider(R.drawable.ic_distance_heart), contentDescription = null, colorFilter = ColorFilter.tint(p.line), modifier = GlanceModifier.size(heart.dp))
          }
        }
      }
    }
  }

  @Composable private fun Mochi(context: Context, e: DistanceEntry, me: Boolean, p: Palette, m: Float, top: Float, scale: Float) {
    Column(GlanceModifier.width(m.dp)) {
      Spacer(GlanceModifier.height(top.dp))
      if (ghost(e, me)) {
        val height: Dp = (m * 102f / 120f).dp
        Image(ImageProvider(dashedMochi(m, scale)), contentDescription = null, colorFilter = ColorFilter.tint(p.muted), modifier = GlanceModifier.size(m.dp, height))
      } else {
        val size = GlanceModifier.size(m.dp, tall(e, me, m).dp)
        Box(size) {
          Image(ImageProvider(bodyImage(e, me)), contentDescription = null, colorFilter = ColorFilter.tint(ColorProvider(Color(if (me) e.meColour else e.themColour))), modifier = size)
          Image(ImageProvider(faceImage(e, me)), contentDescription = null, modifier = size)
        }
      }
    }
  }

  /** Someone who isn't there yet: the Mochi shape, dashed. One colour, tinted by the widget. */
  private fun dashedMochi(m: Float, scale: Float): Bitmap {
    val bmp = Bitmap.createBitmap(max(1, ceil(m * scale).toInt()), max(1, ceil(m * 102f / 120f * scale).toInt()), Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bmp)
    canvas.scale(m * scale / 120f, m * scale / 120f)
    val body = Path().apply {
      moveTo(14f, 72f)
      cubicTo(13f, 35f, 35f, 12f, 59f, 12f)
      cubicTo(85f, 11f, 107f, 33f, 106f, 73f)
      cubicTo(105f, 89f, 93f, 94.5f, 61f, 94f)
      cubicTo(28f, 93f, 15f, 87f, 14f, 72f)
      close()
    }
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = 5f
      pathEffect = DashPathEffect(floatArrayOf(10f, 9f), 0f)
    }
    canvas.drawPath(body, paint)
    return bmp
  }

  /** The dotted arc as a one-colour bitmap: solid between the two, faint where the way is already behind. */
  private fun line(w: Float, h: Float, m: Float, scale: Float, them: Float, me: Float, y: (Float) -> Float): Bitmap {
    val bmp = Bitmap.createBitmap(max(1, ceil(w * scale).toInt()), max(1, ceil(h * scale).toInt()), Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bmp)
    canvas.scale(scale, scale)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeCap = Paint.Cap.ROUND
      strokeWidth = 2.2f
      pathEffect = DashPathEffect(floatArrayOf(0.01f, 5.5f), 0f)
    }
    fun draw(from: Float, to: Float, alpha: Int) {
      if (to - from < 3f) return
      val path = Path().apply {
        moveTo(from, y(from))
        for (i in 1..32) { val x = from + (to - from) * i / 32; lineTo(x, y(x)) }
      }
      paint.alpha = alpha
      canvas.drawPath(path, paint)
    }
    val gap = m * 0.5f
    draw(m / 2, them - gap, 60)
    draw(them + gap, me - gap, 255)
    draw(me + gap, w - m / 2, 60)
    return bmp
  }
}

class DistanceReceiver : GlanceAppWidgetReceiver() {
  override val glanceAppWidget: GlanceAppWidget = DistanceWidget()

  // The clock starts with the first widget and stops with the last. Never from onUpdate (see DistanceClock).
  override fun onEnabled(context: Context) {
    super.onEnabled(context)
    runCatching { DistanceClock.plan(context) }
  }

  override fun onDisabled(context: Context) {
    super.onDisabled(context)
    runCatching { DistanceClock.cancel(context) }
  }
}
