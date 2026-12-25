package expo.modules.foldstate

import androidx.window.layout.FoldingFeature
import androidx.window.layout.WindowInfoTracker
import androidx.window.layout.WindowLayoutInfo
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Hinge / posture of a foldable (Jetpack WindowManager). Bounds are dp, relative to the app window. */
class FoldStateModule : Module() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
  private var job: Job? = null
  private var retry: Job? = null
  @Volatile private var observing = false
  private var current: Map<String, Any?> = emptyState()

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

  override fun definition() = ModuleDefinition {
    Name("FoldState")
    Events("onChange")

    OnStartObserving {
      observing = true
      start()
    }
    OnStopObserving {
      observing = false
      stop()
    }
    // The activity may not exist yet at OnStartObserving; (re)attach when it is foregrounded.
    OnActivityEntersForeground { if (observing) start() }
    OnActivityEntersBackground { stop() }
    OnDestroy {
      stop()
      scope.cancel()
    }

    Function("getCurrent") { current }
  }
}
