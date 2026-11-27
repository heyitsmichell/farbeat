package expo.modules.couplehaptics

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class HapticEvent : Record {
  @Field var t_ms: Int = 0
  @Field var dur_ms: Int = 50
  @Field var intensity: Double = 0.7
}

/** Result of [buildWaveform]: parallel arrays for VibrationEffect.createWaveform. */
data class Waveform(val timings: LongArray, val amplitudes: IntArray)

/** Pure function (unit-testable): convert platform-neutral events into an alternating off/on waveform. */
fun buildWaveform(events: List<HapticEvent>, hasAmplitudeControl: Boolean): Waveform {
  val sorted = events.sortedBy { it.t_ms }.take(32)
  val timings = ArrayList<Long>()
  val amps = ArrayList<Int>()
  var cursor = 0L
  for (e in sorted) {
    val start = e.t_ms.toLong().coerceIn(0, 10_000)
    val dur = e.dur_ms.toLong().coerceIn(10, 500)
    val gap = (start - cursor).coerceAtLeast(0)
    timings.add(gap); amps.add(0)
    timings.add(dur)
    amps.add(if (hasAmplitudeControl) (e.intensity.coerceIn(0.0, 1.0) * 255).toInt().coerceIn(1, 255) else 255)
    cursor = maxOf(cursor, start) + dur
  }
  return Waveform(timings.toLongArray(), amps.toIntArray())
}

class CoupleHapticsModule : Module() {
  private fun vibrator(): Vibrator? {
    val ctx = appContext.reactContext ?: return null
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      (ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
    } else {
      @Suppress("DEPRECATION") ctx.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
    }
  }

  override fun definition() = ModuleDefinition {
    Name("CoupleHaptics")

    Function("isSupported") {
      vibrator()?.hasVibrator() == true
    }

    Function("playPattern") { events: List<HapticEvent> ->
      val v = vibrator() ?: return@Function false
      if (!v.hasVibrator() || events.isEmpty()) return@Function false
      val amp = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && v.hasAmplitudeControl()
      val w = buildWaveform(events, amp)
      val effect = if (amp) VibrationEffect.createWaveform(w.timings, w.amplitudes, -1)
      else VibrationEffect.createWaveform(w.timings, -1) // on/off fallback (some budget OEMs report no amplitude control)
      v.vibrate(effect)
      true
    }

    Function("cancel") { vibrator()?.cancel() }
  }
}
