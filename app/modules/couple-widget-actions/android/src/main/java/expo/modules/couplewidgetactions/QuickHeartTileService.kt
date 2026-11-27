package expo.modules.couplewidgetactions

import android.content.ComponentName
import android.content.Context
import android.graphics.drawable.Icon
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/** Quick Settings "Send heart" tile: the Android parity for the iOS 18 Control Center control. */
class QuickHeartTileService : TileService() {
  override fun onStartListening() { render() }

  override fun onClick() {
    val paired = WidgetStore.hasCredentials(this)
    if (!paired) { render(); return }
    val sleeping = WidgetStore.partnerSleeping(this) && !WidgetStore.tuckedIn(this)
    WidgetActionWorker.enqueue(this, if (sleeping) WidgetActionWorker.ACTION_TUCK_IN else WidgetActionWorker.ACTION_TAP)
    if (!sleeping) WidgetStore.setTodayCount(this, WidgetStore.todayCount(this) + 1)
    render()
  }

  private fun render() {
    val tile = qsTile ?: return
    val paired = WidgetStore.hasCredentials(this)
    val sleeping = WidgetStore.partnerSleeping(this) && !WidgetStore.tuckedIn(this)
    tile.icon = Icon.createWithResource(this, R.drawable.ic_quick_heart_tile)
    tile.label = if (sleeping) "Tuck in" else "Send heart"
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
