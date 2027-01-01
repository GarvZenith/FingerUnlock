package com.garv.fingerunlock

import android.content.Context
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class SharedPreferencesModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {
    override fun getName(): String = "SharedPreferences"

    @ReactMethod
    fun setItem(key: String, value: String) {
        val prefs = reactApplicationContext.getSharedPreferences("fu_prefs", Context.MODE_PRIVATE)
        prefs.edit().putString(key, value).apply()
        if (key == "laptops_json" || key == "ip" || key == "token") {
            FingerUnlockWatchService.ensureStarted(reactApplicationContext.applicationContext)
        }
    }

    @ReactMethod
    fun startTriggerMonitor() {
        FingerUnlockWatchService.ensureStarted(reactApplicationContext.applicationContext)
    }

    @ReactMethod
    fun launchBiometricOverlay() {
        TriggerMonitor.launchOverlay(reactApplicationContext.applicationContext)
    }
}
