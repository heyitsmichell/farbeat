package expo.modules.couplewidgetactions

import androidx.glance.appwidget.updateAll
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import android.util.Log
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

class CredentialsRecord : Record {
  @Field var token: String = ""
  @Field var supabaseUrl: String = ""
  @Field var partnerName: String = ""
}

class QuickHeartStateRecord : Record {
  @Field var todayCount: Int = 0
  @Field var partnerSleeping: Boolean = false
  @Field var tuckedIn: Boolean = false
}

class SongRecord : Record {
  @Field var title: String = ""
  @Field var artist: String = ""
  @Field var note: String = ""
  @Field var sender: String = ""
  @Field var sentAtMs: Double = 0.0
  @Field var artUrl: String = ""
}

class CoupleWidgetActionsModule : Module() {
  private val scope = CoroutineScope(
    SupervisorJob() + Dispatchers.Default + CoroutineExceptionHandler { _, e -> Log.w("CoupleWidgetActions", "refresh failed: " + e.javaClass.simpleName) },
  )
  private val context get() = appContext.reactContext ?: throw IllegalStateException("React context unavailable")

  private fun refresh() {
    val ctx = context
    scope.launch { runCatching { QuickHeartWidget.refreshAll(ctx) } }
    scope.launch { runCatching { DoodleWidget.refreshAll(ctx) } }
    scope.launch { runCatching { SongWidget.refreshAll(ctx) } }
    QuickHeartTileService.requestRefresh(ctx)
  }

  override fun definition() = ModuleDefinition {
    Name("CoupleWidgetActions")

    OnDestroy { scope.cancel() }

    Function("setWidgetCredentials") { c: CredentialsRecord ->
      WidgetStore.setCredentials(context, c.token, c.supabaseUrl, c.partnerName)
      refresh()
    }

    Function("clearWidgetCredentials") {
      WidgetStore.clear(context)
      VisitLiveUpdate.cancel(context)
      refresh()
    }

    // R18-05: true = wipe everything (as clearWidgetCredentials) and show the signed-out state; false = back to normal states.
    Function("setWidgetsSignedOut") { signedOut: Boolean ->
      WidgetStore.setSignedOut(context, signedOut)
      if (signedOut) VisitLiveUpdate.cancel(context)
      refresh()
    }

    Function("setQuickHeartState") { s: QuickHeartStateRecord ->
      WidgetStore.setState(context, s.todayCount, s.partnerSleeping, s.tuckedIn)
      refresh()
    }

    // Latest doodle for the "Farbeat doodle" widget. json = {"strokes":[...]} as stored server-side; empty for photo doodles.
    Function("setDoodle") { json: String, caption: String, sender: String, createdAtMs: Double ->
      WidgetStore.setDoodle(context, json, caption, sender, createdAtMs.toLong())
      refresh()
    }

    Function("setDoodleLocked") { locked: Boolean ->
      WidgetStore.setDoodleLocked(context, locked)
      refresh()
    }

    // Song widget. title "" = empty state. Ignored while locked, so a background refresh can never unlock it.
    Function("setSong") { s: SongRecord ->
      val ctx = context
      val art = if (s.title.isEmpty()) "" else SongArt.allowed(s.artUrl) ?: ""
      val download = WidgetStore.setSong(ctx, s.title, s.artist, s.note, s.sender, s.sentAtMs.toLong(), art)
      refresh()
      if (download) scope.launch(Dispatchers.IO) { runCatching { SongArt.download(ctx, art) } }
    }

    Function("setSongLocked") { locked: Boolean ->
      WidgetStore.setSongLocked(context, locked)
      refresh()
    }

    // Android 16+ only; returns false (no-op) elsewhere.
    Function("postVisitLiveUpdate") { progress: Double, etaText: String, statusText: String, landsText: String ->
      VisitLiveUpdate.post(context, progress, etaText, statusText, landsText)
    }

    Function("cancelVisitLiveUpdate") { VisitLiveUpdate.cancel(context) }
  }
}
