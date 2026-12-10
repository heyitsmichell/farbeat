package expo.modules.couplewidgetactions

import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.graphics.drawable.Icon
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/** Quick Settings "Send heart" tile: the Android parity for the iOS 18 Control Center control. */
class QuickHeartTileService : TileService() {
  override fun onTileAdded() { render() }

  override fun onStartListening() { render() }

  override fun onClick() {
    val paired = WidgetStore.hasCredentials(this)
    if (!paired) { render(); return }
    val sleeping = WidgetStore.partnerSleeping(this) && !WidgetStore.tuckedIn(this)
    if (sleeping) {
      WidgetActionWorker.enqueue(this, WidgetActionWorker.ACTION_TUCK_IN, prevTucked = WidgetStore.tuckedIn(this))
    } else {
      val prev = WidgetStore.todayCount(this)
      WidgetActionWorker.enqueue(this, WidgetActionWorker.ACTION_TAP, prevCount = prev)
      WidgetStore.setTodayCount(this, prev + 1)
    }
    render()
  }

  private fun render() {
    val tile = qsTile ?: return
    val paired = WidgetStore.hasCredentials(this)
    val sleeping = WidgetStore.partnerSleeping(this) && !WidgetStore.tuckedIn(this)
    tile.icon = Icon.createWithResource(this, R.drawable.ic_quick_heart_tile)
    tile.label = if (sleeping) "Tuck in" else "Send heart"
    if (Build.VERSION.SDK_INT >= 29) tile.subtitle = if (WidgetStore.signedOut(this)) "Signed out" else "Farbeat" // R18-05
    tile.state = if (paired) Tile.STATE_INACTIVE else Tile.STATE_UNAVAILABLE
    tile.updateTile()
  }

  companion object {
    fun requestRefresh(context: Context) {
      try {
        requestListeningState(context, ComponentName(context, QuickHeartTileService::class.java))
      } catch (_: Exception) { /* tile not added */ }
    }
  }
}
