package expo.modules.couplewidgetactions

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.util.Calendar
import java.util.Locale

/**
 * Token + base URL live in EncryptedSharedPreferences (Keystore-backed master key, ADR-015).
 * Non-secret display state (partner name, today count, sleeping, tucked-in) lives in plain prefs.
 */
object WidgetStore {
  private const val SECURE = "couple_widget_secure"
  private const val STATE = "couple_widget_state"

  @Volatile private var securePrefs: SharedPreferences? = null

  // Cached: building the master key and prefs on every read is slow. On failure return null and retry next call.
  private fun secure(context: Context): SharedPreferences? {
    securePrefs?.let { return it }
    synchronized(this) {
      securePrefs?.let { return it }
      return try {
        val app = context.applicationContext
        val key = MasterKey.Builder(app).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
        EncryptedSharedPreferences.create(
          app, SECURE, key,
          EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
          EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        ).also { securePrefs = it }
      } catch (e: Exception) {
        null // Keystore unavailable or corrupted: behave as "no credentials" rather than crash.
      }
    }
  }

  private fun fmt(c: Calendar) = String.format(Locale.US, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH))

  /** Local date (device zone) yyyy-MM-dd. The count is only valid on the day it was stored. */
  fun dayKey(): String = fmt(Calendar.getInstance())

  /** Date of the evening the night started: before noon it is yesterday, otherwise today. */
  fun nightKey(): String {
    val c = Calendar.getInstance()
    if (c.get(Calendar.HOUR_OF_DAY) < 12) c.add(Calendar.DAY_OF_MONTH, -1)
    return fmt(c)
  }

  private fun state(context: Context) = context.applicationContext.getSharedPreferences(STATE, Context.MODE_PRIVATE)

  fun setCredentials(context: Context, token: String, supabaseUrl: String, partnerName: String) {
    secure(context)?.edit()?.putString("token", token)?.putString("supabaseUrl", supabaseUrl)?.apply()
    state(context).edit().putString("partnerName", partnerName).remove("signedOut").apply()
  }

  fun clear(context: Context) {
    secure(context)?.edit()?.clear()?.apply()
    val hadDistance = distanceJson(context).isNotEmpty()
    state(context).edit().clear().apply()
    songArtFile(context).delete()
    if (hadDistance) DistanceWidget.redrawSoon(context) // also when a background 401 clears us
  }

  /** R18-05: after Sign out every widget shows "Signed out / Tap to sign in" (Figma 154:147). Fresh install and unpaired keep their own copy. */
  fun setSignedOut(context: Context, v: Boolean) {
    if (v) clear(context)
    val e = state(context).edit()
    if (v) e.putBoolean("signedOut", true) else e.remove("signedOut")
    e.apply()
  }
  fun signedOut(context: Context): Boolean = state(context).getBoolean("signedOut", false)

  fun token(context: Context): String? = secure(context)?.getString("token", null)
  /** False only when the store is readable and holds no token: an unreadable one must not make the app mint again. */
  fun hasToken(context: Context): Boolean {
    val p = secure(context) ?: return true
    return try { !p.getString("token", null).isNullOrEmpty() } catch (e: Exception) { true }
  }
  fun supabaseUrl(context: Context): String? = secure(context)?.getString("supabaseUrl", null)
  fun hasCredentials(context: Context) = !token(context).isNullOrEmpty() && !supabaseUrl(context).isNullOrEmpty()

  fun partnerName(context: Context): String = state(context).getString("partnerName", null) ?: "Your partner"
  fun todayCount(context: Context): Int {
    val st = state(context)
    return if (st.getString("countDay", null) == dayKey()) st.getInt("todayCount", 0) else 0
  }
  fun partnerSleeping(context: Context): Boolean = state(context).getBoolean("partnerSleeping", false)
  fun tuckedIn(context: Context): Boolean {
    val st = state(context)
    return st.getString("tuckedNight", null) == nightKey() && st.getBoolean("tuckedIn", false)
  }

  fun setState(context: Context, todayCount: Int, partnerSleeping: Boolean, tuckedIn: Boolean) {
    state(context).edit()
      .putInt("todayCount", todayCount)
      .putString("countDay", dayKey())
      .putBoolean("partnerSleeping", partnerSleeping)
      .putBoolean("tuckedIn", tuckedIn)
      .putString("tuckedNight", nightKey())
      .apply()
  }

  fun setTodayCount(context: Context, count: Int) = state(context).edit().putInt("todayCount", count).putString("countDay", dayKey()).apply()
  fun setTuckedIn(context: Context, v: Boolean) = state(context).edit().putBoolean("tuckedIn", v).putString("tuckedNight", nightKey()).apply()

  // Doodle widget: latest doodle received (stroke JSON, validated server-side; empty for photo doodles).
  fun setDoodle(context: Context, json: String, caption: String, sender: String, createdAtMs: Long) {
    state(context).edit().putString("doodleJson", json).putString("doodleCaption", caption).putString("doodleSender", sender).putLong("doodleAt", createdAtMs).apply()
  }
  /** Pro gate: locking also wipes the stored doodle so nothing leaks into the locked widget. */
  fun setDoodleLocked(context: Context, locked: Boolean) {
    val e = state(context).edit().putBoolean("doodleLocked", locked)
    if (locked) e.remove("doodleJson").remove("doodleCaption").remove("doodleSender").remove("doodleAt")
    e.apply()
  }
  fun doodleLocked(context: Context): Boolean = state(context).getBoolean("doodleLocked", false)
  fun doodleJson(context: Context): String = state(context).getString("doodleJson", "") ?: ""
  fun doodleCaption(context: Context): String = state(context).getString("doodleCaption", "") ?: ""
  fun doodleSender(context: Context): String = state(context).getString("doodleSender", "") ?: ""
  fun doodleAt(context: Context): Long = state(context).getLong("doodleAt", 0L)

  // Distance widget: the list of ready-made pictures from the app, kept as the JSON text. Wiped by clear().
  fun distanceJson(context: Context): String = state(context).getString("distanceJson", "") ?: ""
  /** False when nothing was written: signed out, or the same text as before. */
  fun setDistance(context: Context, json: String): Boolean {
    if (signedOut(context) || distanceJson(context) == json) return false
    state(context).edit().putString("distanceJson", json).apply()
    return true
  }

  // Song widget (Pro): newest song from the partner. Artwork is a 300 px square JPEG in filesDir, saved by SongArt.
  private val SONG_KEYS = arrayOf("songTitle", "songArtist", "songNote", "songSender", "songAt", "songArtUrl", "songArtSaved")
  fun songArtFile(context: Context) = java.io.File(context.applicationContext.filesDir, "song_art.jpg")
  /** Returns true when the artwork URL changed and a new download is needed. Ignored (false) while locked. */
  fun setSong(context: Context, title: String, artist: String, note: String, sender: String, at: Long, artUrl: String): Boolean {
    val st = state(context)
    if (st.getBoolean("songLocked", false)) return false
    val e = st.edit().putString("songTitle", title).putString("songArtist", artist).putString("songNote", note).putLong("songAt", at).putString("songArtUrl", artUrl)
    if (sender.isNotEmpty() || title.isEmpty()) e.putString("songSender", sender)
    val changed = artUrl.isNotEmpty() && st.getString("songArtSaved", "") != artUrl
    if (artUrl.isEmpty() || changed) { e.remove("songArtSaved"); songArtFile(context).delete() } // never show the old cover with a new song
    e.apply()
    return changed
  }
  fun setSongLocked(context: Context, locked: Boolean) {
    val e = state(context).edit().putBoolean("songLocked", locked)
    if (locked) { SONG_KEYS.forEach { e.remove(it) }; songArtFile(context).delete() }
    e.apply()
  }
  fun markSongArtSaved(context: Context, url: String) = state(context).edit().putString("songArtSaved", url).apply()
  fun songLocked(context: Context): Boolean = state(context).getBoolean("songLocked", false)
  fun songTitle(context: Context): String = state(context).getString("songTitle", "") ?: ""
  fun songArtist(context: Context): String = state(context).getString("songArtist", "") ?: ""
  fun songNote(context: Context): String = state(context).getString("songNote", "") ?: ""
  fun songSender(context: Context): String = state(context).getString("songSender", "") ?: ""
  fun songAt(context: Context): Long = state(context).getLong("songAt", 0L)
  fun songArtUrl(context: Context): String = state(context).getString("songArtUrl", "") ?: ""
  /** The saved artwork, only when it belongs to the current song. */
  fun songArtReady(context: Context): Boolean {
    val st = state(context)
    val want = st.getString("songArtUrl", "") ?: ""
    return want.isNotEmpty() && st.getString("songArtSaved", "") == want && songArtFile(context).exists()
  }
}
