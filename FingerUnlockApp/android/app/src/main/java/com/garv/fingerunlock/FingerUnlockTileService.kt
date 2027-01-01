package com.garv.fingerunlock

import android.app.ActivityOptions
import android.app.PendingIntent
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

class FingerUnlockTileService : TileService() {
    companion object {
        var activeInstance: FingerUnlockTileService? = null

        fun updateState(state: Int, iconRes: Int, label: String) {
            val service = activeInstance ?: return
            try {
                val tile = service.qsTile ?: return
                tile.state = state
                tile.icon = Icon.createWithResource(service, iconRes)
                tile.label = label
                tile.updateTile()
            } catch (e: Exception) {
                e.printStackTrace()
            }
        }
    }

    override fun onStartListening() {
        super.onStartListening()
        activeInstance = this
        setTileDefaultState()
    }

    override fun onStopListening() {
        super.onStopListening()
        if (activeInstance == this) activeInstance = null
    }

    private fun setTileDefaultState() {
        try {
            val tile = qsTile ?: return
            tile.state = Tile.STATE_INACTIVE
            tile.icon = Icon.createWithResource(this, R.drawable.ic_tile_default)
            tile.label = "Unlock Laptop"
            tile.updateTile()
        } catch (e: Exception) {}
    }

    override fun onClick() {
        super.onClick()
        activeInstance = this
        try {
            // State 2: PRESSED
            val tile = qsTile
            if (tile != null) {
                tile.state = Tile.STATE_ACTIVE
                tile.icon = Icon.createWithResource(this, R.drawable.ic_tile_pressed)
                tile.label = "Unlock Laptop"
                tile.updateTile()
            }

            val intent = Intent(this, TransparentAuthActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NO_ANIMATION
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                val options = ActivityOptions.makeBasic().apply {
                    setPendingIntentBackgroundActivityStartMode(ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED)
                }
                val pendingIntent = PendingIntent.getActivity(
                    this,
                    0,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                    options.toBundle()
                )
                startActivityAndCollapse(pendingIntent)
            } else {
                @Suppress("DEPRECATION")
                startActivityAndCollapse(intent)
            }
        } catch (e: Exception) {
            e.printStackTrace()
            updateState(Tile.STATE_INACTIVE, R.drawable.ic_tile_error, "Connection failed")
            Handler(Looper.getMainLooper()).postDelayed({ setTileDefaultState() }, 2500)
        }
    }
}
