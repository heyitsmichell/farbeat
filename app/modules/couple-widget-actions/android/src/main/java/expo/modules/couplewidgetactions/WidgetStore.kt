package expo.modules.couplewidgetactions

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/**
 * Token + base URL live in EncryptedSharedPreferences (Keystore-backed master key, ADR-015).
 * Non-secret display state (partner name, today count, sleeping, tucked-in) lives in plain prefs.
 */
object WidgetStore {
  private const val SECURE = "couple_widget_secure"
  private const val STATE = "couple_widget_state"

  private fun secure(context: Context): SharedPreferences? = try {
    val key = MasterKey.Builder(context.applicationContext).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
    EncryptedSharedPreferences.create(
      context.applicationContext, SECURE, key,
      EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
      EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
    )
  } catch (e: Exception) {
    null // Keystore unavailable or corrupted: behave as "no credentials" rather than crash.
  }

  private fun state(context: Context) = context.applicationContext.getSharedPreferences(STATE, Context.MODE_PRIVATE)

  fun setCredentials(context: Context, token: String, supabaseUrl: String, partnerName: String) {
    secure(context)?.edit()?.putString("token", token)?.putString("supabaseUrl", supabaseUrl)?.apply()
    state(context).edit().putString("partnerName", partnerName).apply()
  }

  fun clear(context: Context) {
    secure(context)?.edit()?.clear()?.apply()
    state(context).edit().clear().apply()
  }

  fun token(context: Context): String? = secure(context)?.getString("token", null)
  fun supabaseUrl(context: Context): String? = secure(context)?.getString("supabaseUrl", null)
  fun hasCredentials(context: Context) = !token(context).isNullOrEmpty() && !supabaseUrl(context).isNullOrEmpty()

  fun partnerName(context: Context): String = state(context).getString("partnerName", null) ?: "Your partner"
  fun todayCount(context: Context): Int = state(context).getInt("todayCount", 0)
  fun partnerSleeping(context: Context): Boolean = state(context).getBoolean("partnerSleeping", false)
  fun tuckedIn(context: Context): Boolean = state(context).getBoolean("tuckedIn", false)

  fun setState(context: Context, todayCount: Int, partnerSleeping: Boolean, tuckedIn: Boolean) {
    state(context).edit()
      .putInt("todayCount", todayCount)
      .putBoolean("partnerSleeping", partnerSleeping)
      .putBoolean("tuckedIn", tuckedIn)
      .apply()
  }

  fun setTodayCount(context: Context, count: Int) = state(context).edit().putInt("todayCount", count).apply()
  fun setTuckedIn(context: Context, v: Boolean) = state(context).edit().putBoolean("tuckedIn", v).apply()

  // Doodle widget: latest doodle received (stroke JSON, validated server-side; empty for photo doodles).
  fun setDoodle(context: Context, json: String, caption: String, sender: String, createdAtMs: Long) {
    state(context).edit().putString("doodleJson", json).putString("doodleCaption", caption).putString("doodleSender", sender).putLong("doodleAt", createdAtMs).apply()
  }
  fun doodleJson(context: Context): String = state(context).getString("doodleJson", "") ?: ""
  fun doodleCaption(context: Context): String = state(context).getString("doodleCaption", "") ?: ""
  fun doodleSender(context: Context): String = state(context).getString("doodleSender", "") ?: ""
  fun doodleAt(context: Context): Long = state(context).getLong("doodleAt", 0L)
}
