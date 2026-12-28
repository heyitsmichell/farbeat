package expo.modules.foldstate

import android.app.Activity
import android.app.ActivityManager
import android.app.Application
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inspector.WindowInspector
import androidx.window.layout.FoldingFeature
import androidx.window.layout.WindowInfoTracker
import androidx.window.layout.WindowLayoutInfo
import com.facebook.react.ReactActivity
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.lang.ref.WeakReference
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Hinge / posture of a foldable (Jetpack WindowManager). Bounds are dp, relative to the app window.
 * Also turns the recents preview off for the app lock (Android 13+, screenshots stay allowed),
 * and hides the pages natively: every window fades by itself and JS is too late while paused.
 */
class FoldStateModule : Module() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
  private var job: Job? = null
  private var retry: Job? = null
  @Volatile private var observing = false
  private var current: Map<String, Any?> = emptyState()
  @Volatile private var recentsPreview = true
  @Volatile private var windowColor: Int? = null

  // App lock shield. Everything but `stopped` is touched on the main thread only.
  private val main = Handler(Looper.getMainLooper())
  private val stopped = AtomicBoolean(false)
  private var shieldOn = false
  private var afterMs = 0L
  private var held = false // JS is locked: pages stay hidden
  private var stoppedAt = 0L
  private var host: WeakReference<Activity>? = null
  private val hidden = mutableListOf<Pair<WeakReference<View>, Float>>()
  private var application: Application? = null

  private fun hostActivity(): Activity? = host?.get() ?: appContext.currentActivity

  // The window's content only: its background stays, and the root's visibility belongs to Android.
  private fun hide(root: View) {
    val child = (root as? ViewGroup)?.getChildAt(0) ?: return
    if (hidden.any { it.first.get() === child }) return
    hidden.add(WeakReference(child) to child.alpha)
    child.alpha = 0f
  }

  // The activity and its sheets, not another activity's windows (the photo cropper).
  private fun hideWindows(activity: Activity) {
    val decor = activity.window.decorView
    hide(decor)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
    val token = (decor.layoutParams as? WindowManager.LayoutParams)?.token ?: return
    WindowInspector.getGlobalWindowViews()
      .filter { (it.layoutParams as? WindowManager.LayoutParams)?.token == token }
      .forEach { hide(it) }
  }

  private fun restore() {
    hidden.forEach { (view, alpha) -> view.get()?.alpha = alpha }
    hidden.clear()
  }

  // The theme's colour behind the pages (main thread). Android 13+ also paints it while the app comes back without a preview.
  private fun applyWindowColor(activity: Activity?) {
    val color = windowColor ?: return
    if (activity == null) return
    activity.window.setBackgroundDrawable(ColorDrawable(color))
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      // The bars too, or a bright strip shows at the top.
      activity.setTaskDescription(
        ActivityManager.TaskDescription.Builder()
          .setBackgroundColor(color).setStatusBarColor(color).setNavigationBarColor(color).build(),
      )
    }
  }

  private val lifecycle = object : Application.ActivityLifecycleCallbacks {
    override fun onActivityStarted(activity: Activity) {
      if (activity !is ReactActivity) return
      host = WeakReference(activity)
      applyWindowColor(activity) // a new activity needs it again
      // While locked only the activity's own window: the lock is a window too.
      if (held) hide(activity.window.decorView)
      else if (stoppedAt > 0 && SystemClock.elapsedRealtime() - stoppedAt < afterMs) restore()
    }

    // Stopped, not paused: permission questions and split screen only pause.
    override fun onActivityStopped(activity: Activity) {
      if (activity !is ReactActivity || activity.isChangingConfigurations) return
      host = WeakReference(activity)
      stopped.set(true)
      stoppedAt = SystemClock.elapsedRealtime()
      if (held) hide(activity.window.decorView)
      else if (shieldOn && hidden.isEmpty()) hideWindows(activity)
    }

    override fun onActivityDestroyed(activity: Activity) {
      if (activity is ReactActivity) restore()
    }

    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
    override fun onActivityResumed(activity: Activity) {}
    override fun onActivityPaused(activity: Activity) {}
    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
  }

  private fun emptyState(): Map<String, Any?> = mapOf(
    "posture" to null, "orientation" to null, "separating" to false, "occludes" to false, "bounds" to null,
  )

  private fun toState(info: WindowLayoutInfo, density: Float): Map<String, Any?> {
    val fold = info.displayFeatures.filterIsInstance<FoldingFeature>().firstOrNull() ?: return emptyState()
    val b = fold.bounds
    val d = if (density > 0f) density else 1f
    return mapOf(
      "posture" to if (fold.state == FoldingFeature.State.HALF_OPENED) "half-opened" else "flat",
      "orientation" to if (fold.orientation == FoldingFeature.Orientation.VERTICAL) "vertical" else "horizontal",
      "separating" to fold.isSeparating,
      "occludes" to (fold.occlusionType == FoldingFeature.OcclusionType.FULL),
      "bounds" to mapOf(
        "x" to b.left / d, "y" to b.top / d, "width" to b.width() / d, "height" to b.height() / d,
      ),
    )
  }

  // After a cold start the activity can be missing for a moment: look again for a few seconds.
  private fun retryStart() {
    if (retry?.isActive == true) return
    retry = scope.launch {
      repeat(20) {
        delay(250)
        if (!observing) return@launch
        if (appContext.currentActivity != null) {
          start()
          return@launch
        }
      }
    }
  }

  @Synchronized
  private fun start() {
    if (job?.isActive == true) return
    val activity = appContext.currentActivity
    if (activity == null) {
      retryStart()
      return
    }
    val density = activity.resources.displayMetrics.density
    job = scope.launch {
      try {
        WindowInfoTracker.getOrCreate(activity).windowLayoutInfo(activity).collect { info ->
          val next = toState(info, activity.resources.displayMetrics.density.takeIf { it > 0f } ?: density)
          current = next
          sendEvent("onChange", next)
        }
      } catch (e: Exception) {
        if (e is kotlinx.coroutines.CancellationException) throw e
        // Non-critical: layouts just fall back to no fold.
      }
    }
  }

  @Synchronized
  private fun stop() {
    retry?.cancel()
    retry = null
    job?.cancel()
    job = null
  }

  // The setting belongs to one Activity, so a new one needs it again.
  private fun applyRecentsPreview() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
    val activity = appContext.currentActivity ?: return
    activity.runOnUiThread { activity.setRecentsScreenshotEnabled(recentsPreview) }
  }

  override fun definition() = ModuleDefinition {
    Name("FoldState")
    Events("onChange")

    OnCreate {
      application = appContext.reactContext?.applicationContext as? Application
      application?.registerActivityLifecycleCallbacks(lifecycle)
    }
    OnStartObserving {
      observing = true
      start()
    }
    OnStopObserving {
      observing = false
      stop()
    }
    // The activity may not exist yet at OnStartObserving; (re)attach when it is foregrounded.
    OnActivityEntersForeground {
      applyRecentsPreview()
      main.post { applyWindowColor(appContext.currentActivity) }
      // At a cold start the activity can be missing when JS locks.
      main.post { if (held) appContext.currentActivity?.let { hide(it.window.decorView) } }
      if (observing) start()
    }
    OnActivityEntersBackground { stop() }
    OnDestroy {
      application?.unregisterActivityLifecycleCallbacks(lifecycle)
      // A reload must never leave the app blank.
      main.post {
        held = false
        restore()
      }
      stop()
      scope.cancel()
    }

    Function("getCurrent") { current }
    Function("setShield") { on: Boolean, after: Double ->
      main.post {
        shieldOn = on
        afterMs = after.toLong()
        if (!on) {
          held = false
          restore()
        }
      }
      Unit
    }
    Function("hidePages") {
      main.post {
        held = true
        hostActivity()?.let { hideWindows(it) }
      }
      Unit
    }
    Function("showPages") {
      main.post {
        held = false
        restore()
      }
      Unit
    }
    Function("setWindowColor") { hex: String ->
      try {
        windowColor = Color.parseColor(hex) or (0xFF shl 24) // the window and the task need it opaque
        main.post { applyWindowColor(hostActivity()) }
      } catch (e: Exception) {
        // Bad input: keep the last colour.
      }
      Unit
    }
    Function("wasStopped") { stopped.getAndSet(false) }
    Function("isRecentsPreviewSupported") { Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU }
    Function("setRecentsPreview") { enabled: Boolean ->
      recentsPreview = enabled
      applyRecentsPreview()
    }
  }
}
