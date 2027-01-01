package com.garv.fingerunlock

import android.app.ActivityOptions
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

object TriggerMonitor {
    private const val TAG = "FingerUnlockTrigger"
    private const val PREFS_NAME = "fu_prefs"
    private const val CHANNEL_ID = "unlock_call_v3"
    private const val NOTIF_ID_TRIGGER = 7789
    private const val NOTIF_ID_LOCKED = 7790

    @Volatile
    private var executor: ScheduledExecutorService? = null

    @Volatile
    private var appContext: Context? = null

    @Volatile
    private var lastLaunchMs: Long = 0L

    @Volatile
    private var lastRelayCheckMs: Long = 0L

    @Volatile
    private var activeOverlayView: View? = null

    private val prevLockedByKey = ConcurrentHashMap<String, Boolean>()

    @Synchronized
    fun start(context: Context) {
        appContext = context.applicationContext
        if (executor != null && !executor!!.isShutdown) return

        executor = Executors.newSingleThreadScheduledExecutor { r ->
            Thread(r, "FingerUnlock-TriggerPoller").apply { isDaemon = true }
        }
        executor?.scheduleWithFixedDelay({
            try {
                pollOnce()
            } catch (t: Throwable) {
                Log.w(TAG, "Poll cycle error: ${t.message}")
            }
        }, 300L, 800L, TimeUnit.MILLISECONDS)
        Log.i(TAG, "Native TriggerMonitor started")
    }

    fun dismissLockNotifications(ctx: Context) {
        try {
            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.cancel(NOTIF_ID_TRIGGER)
            nm.cancel(NOTIF_ID_LOCKED)
        } catch (_: Throwable) {}
        dismissFloatingOverlay(ctx)
    }

    private data class LaptopCfg(
        val key: String,
        val name: String,
        val directIps: List<String>,
        val relayUrl: String,
        val deviceId: String,
        val token: String
    )

    private fun readConfiguredLaptops(ctx: Context): List<LaptopCfg> {
        val prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val laptopsJson = prefs.getString("laptops_json", null)
        val result = mutableListOf<LaptopCfg>()

        if (!laptopsJson.isNullOrBlank()) {
            try {
                val arr = JSONArray(laptopsJson)
                for (i in 0 until arr.length()) {
                    val obj = arr.getJSONObject(i)
                    val token = obj.optString("token", "").trim()
                    val deviceId = obj.optString("deviceId", "").trim()
                    val name = obj.optString("name", "").ifBlank { obj.optString("machine", "Laptop") }
                    val ip = obj.optString("ip", "").trim()
                    val tsIp = obj.optString("tailscaleIp", "").trim()
                    val rawRelay = obj.optString("relayUrl", "").trim()
                        .replace(Regex("^wss://", RegexOption.IGNORE_CASE), "https://")
                        .replace(Regex("^ws://", RegexOption.IGNORE_CASE), "http://")
                        .trimEnd('/')
                    val relay = if (rawRelay.isEmpty() || rawRelay.contains("localhost:5590")) {
                        "https://relay-production-c3358010.up.railway.app"
                    } else rawRelay
                    val ips = listOf(ip, tsIp).filter { it.isNotEmpty() }.distinct()
                    val key = deviceId.ifEmpty { ip.ifEmpty { "lap_$i" } }
                    if (ips.isNotEmpty() || (deviceId.isNotEmpty() && token.isNotEmpty())) {
                        result.add(LaptopCfg(key, name, ips, relay, deviceId, token))
                    }
                }
            } catch (_: Throwable) {}
        }

        if (result.isEmpty()) {
            val ip = prefs.getString("ip", "")?.trim().orEmpty()
            val token = prefs.getString("token", "")?.trim().orEmpty()
            val deviceId = prefs.getString("deviceId", "")?.trim().orEmpty()
            if (ip.isNotEmpty() || deviceId.isNotEmpty()) {
                result.add(
                    LaptopCfg(
                        deviceId.ifEmpty { ip },
                        "Laptop",
                        if (ip.isNotEmpty()) listOf(ip) else emptyList(),
                        "https://relay-production-c3358010.up.railway.app",
                        deviceId,
                        token
                    )
                )
            }
        }
        return result
    }

    private fun pollOnce() {
        val ctx = appContext ?: return
        val laptops = readConfiguredLaptops(ctx)
        if (laptops.isEmpty()) return

        var anyLocalReachable = false
        for (lap in laptops) {
            var lanOkForThis = false
            for (ip in lap.directIps) {
                // 1) Check [M] trigger from Windows Desktop Companion (:5598)
                val (trigOk, trigJson) = postJson("http://$ip:5598/trigger-check", JSONObject().put("token", lap.token), 500, 550)
                if (trigOk) {
                    lanOkForThis = true
                    anyLocalReachable = true
                    if (trigJson != null && trigJson.optBoolean("triggered", false)) {
                        fireTrigger(ctx, ip, trigJson.optString("machine", lap.name))
                    }
                }

                // 2) Check Windows lock state from FingerUnlockSvc (:5599) so lock notifications work even when app is closed!
                val (infoOk, infoJson) = postJson("http://$ip:5599/info", JSONObject().put("token", lap.token), 500, 550)
                if (infoOk && infoJson != null) {
                    lanOkForThis = true
                    anyLocalReachable = true
                    handleLockStateTransition(ctx, lap.key, infoJson.optString("machine", lap.name), infoJson.optBoolean("locked", false))
                    break
                }
            }

            if (lanOkForThis) continue
        }

        // Remote fallback via Railway relay when off-LAN (checks every ~1.8s)
        val now = System.currentTimeMillis()
        if (!anyLocalReachable && now - lastRelayCheckMs >= 1800L) {
            lastRelayCheckMs = now
            for (lap in laptops) {
                if (lap.deviceId.isEmpty() || lap.token.isEmpty()) continue
                val payload = JSONObject().put("deviceId", lap.deviceId).put("token", lap.token)
                val (_, trigJson) = postJson("${lap.relayUrl}/trigger-check", payload, 1500, 1800)
                if (trigJson != null && trigJson.optBoolean("triggered", false)) {
                    fireTrigger(ctx, lap.relayUrl, trigJson.optString("machine", lap.name))
                }

                val statusJson = getJson("${lap.relayUrl}/status/${lap.deviceId}", 1500, 1800)
                if (statusJson != null && statusJson.optBoolean("online", false)) {
                    handleLockStateTransition(
                        ctx,
                        lap.key,
                        statusJson.optString("machine", lap.name),
                        statusJson.optBoolean("locked", false)
                    )
                }
            }
        }
    }

    private fun handleLockStateTransition(ctx: Context, key: String, machine: String, isLocked: Boolean) {
        val wasLocked = prevLockedByKey[key] ?: false
        if (isLocked && !wasLocked) {
            prevLockedByKey[key] = true
            postLockStateNotification(ctx, machine.ifBlank { "Laptop" })
        } else if (!isLocked && wasLocked) {
            prevLockedByKey[key] = false
            dismissLockNotifications(ctx)
        }
    }

    private fun fireTrigger(ctx: Context, source: String, machine: String) {
        val now = System.currentTimeMillis()
        if (now - lastLaunchMs > 2200L) {
            lastLaunchMs = now
            Log.i(TAG, "Mobile [M] trigger received from $source -> launching notification & overlay")
            launchOverlay(ctx, machine)
        }
    }

    private fun postJson(fullUrl: String, payloadObj: JSONObject, connTimeout: Int, readTimeoutMs: Int): Pair<Boolean, JSONObject?> {
        var conn: HttpURLConnection? = null
        return try {
            val url = URL(fullUrl)
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = connTimeout
                readTimeout = readTimeoutMs
                setRequestProperty("Content-Type", "application/json")
                doOutput = true
            }
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(payloadObj.toString()) }
            if (conn.responseCode in 200..299) {
                val resp = conn.inputStream.bufferedReader().use { it.readText() }
                true to JSONObject(resp)
            } else {
                false to null
            }
        } catch (_: Throwable) {
            false to null
        } finally {
            conn?.disconnect()
        }
    }

    private fun getJson(fullUrl: String, connTimeout: Int, readTimeoutMs: Int): JSONObject? {
        var conn: HttpURLConnection? = null
        return try {
            val url = URL(fullUrl)
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = connTimeout
                readTimeout = readTimeoutMs
            }
            if (conn.responseCode in 200..299) {
                val resp = conn.inputStream.bufferedReader().use { it.readText() }
                JSONObject(resp)
            } else {
                null
            }
        } catch (_: Throwable) {
            null
        } finally {
            conn?.disconnect()
        }
    }

    fun launchOverlay(ctx: Context, machine: String = "Windows Laptop") {
        val attemptStartMs = System.currentTimeMillis()
        try {
            val pm = ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager
            @Suppress("DEPRECATION")
            val wl = pm?.newWakeLock(
                PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP,
                "FingerUnlock:TriggerWake"
            )
            wl?.acquire(4000L)
        } catch (_: Throwable) {}

        val intent = Intent(ctx, TransparentAuthActivity::class.java).apply {
            addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_CLEAR_TOP or
                Intent.FLAG_ACTIVITY_SINGLE_TOP
            )
        }

        // Always post notification bar alert so user sees the [M] trigger notification on mobile too
        postTriggerNotification(ctx, intent, machine)

        // 1. Try direct BAL-allowed PendingIntent.send(...)
        try {
            val pi = PendingIntent.getActivity(
                ctx,
                101,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                val opts = ActivityOptions.makeBasic().apply {
                    setPendingIntentBackgroundActivityStartMode(
                        ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED
                    )
                }
                pi.send(ctx, 0, null, null, null, null, opts.toBundle())
            } else {
                pi.send()
            }
        } catch (e: Throwable) {
            Log.w(TAG, "PendingIntent launch failed: ${e.message}")
            try {
                ctx.startActivity(intent)
            } catch (_: Throwable) {}
        }

        // 2. Fallback floating overlay card for strict OEM skins (ColorOS/Realme/vivo)
        Handler(Looper.getMainLooper()).postDelayed({
            if (TransparentAuthActivity.lastCreatedAtMs >= attemptStartMs) {
                Log.i(TAG, "TransparentAuthActivity opened directly over foreground")
                dismissFloatingOverlay(ctx)
                return@postDelayed
            }
            if (Settings.canDrawOverlays(ctx)) {
                Log.i(TAG, "Direct activity start was blocked by OEM -> showing TYPE_APPLICATION_OVERLAY card")
                showFloatingOverlay(ctx, intent, machine)
            }
        }, 350L)
    }

    private fun showFloatingOverlay(ctx: Context, authIntent: Intent, machine: String) {
        try {
            val wm = ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager
            dismissFloatingOverlay(ctx)

            val dp = { v: Int ->
                TypedValue.applyDimension(
                    TypedValue.COMPLEX_UNIT_DIP,
                    v.toFloat(),
                    ctx.resources.displayMetrics
                ).toInt()
            }

            val card = LinearLayout(ctx).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(dp(18), dp(16), dp(18), dp(16))
                background = GradientDrawable().apply {
                    setColor(Color.parseColor("#EE0F172A"))
                    cornerRadius = dp(18).toFloat()
                    setStroke(dp(1), Color.parseColor("#38BDF8"))
                }
                elevation = dp(12).toFloat()
            }

            val title = TextView(ctx).apply {
                text = "Unlock $machine Requested"
                setTextColor(Color.WHITE)
                textSize = 15f
                setTypeface(null, android.graphics.Typeface.BOLD)
            }

            val sub = TextView(ctx).apply {
                text = "Tap below to touch the fingerprint sensor"
                setTextColor(Color.parseColor("#94A3B8"))
                textSize = 13f
                setPadding(0, dp(4), 0, dp(14))
            }

            val btnRow = LinearLayout(ctx).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.END
            }

            val closeBtn = TextView(ctx).apply {
                text = "Cancel"
                setTextColor(Color.parseColor("#CBD5E1"))
                textSize = 13f
                setPadding(dp(14), dp(9), dp(14), dp(9))
                background = GradientDrawable().apply {
                    setColor(Color.parseColor("#1E293B"))
                    cornerRadius = dp(10).toFloat()
                }
                setOnClickListener { dismissFloatingOverlay(ctx) }
            }

            val spacer = View(ctx).apply {
                layoutParams = LinearLayout.LayoutParams(dp(10), 1)
            }

            val unlockBtn = TextView(ctx).apply {
                text = "Touch Fingerprint Sensor"
                setTextColor(Color.parseColor("#0F172A"))
                textSize = 13f
                setTypeface(null, android.graphics.Typeface.BOLD)
                setPadding(dp(16), dp(9), dp(16), dp(9))
                background = GradientDrawable().apply {
                    setColor(Color.parseColor("#38BDF8"))
                    cornerRadius = dp(10).toFloat()
                }
                setOnClickListener {
                    try {
                        ctx.startActivity(authIntent)
                    } catch (e: Throwable) {
                        Log.w(TAG, "Overlay tap launch failed: ${e.message}")
                    }
                    Handler(Looper.getMainLooper()).postDelayed({
                        dismissFloatingOverlay(ctx)
                    }, 120L)
                }
            }

            card.setOnClickListener { unlockBtn.performClick() }

            btnRow.addView(closeBtn)
            btnRow.addView(spacer)
            btnRow.addView(unlockBtn)
            card.addView(title)
            card.addView(sub)
            card.addView(btnRow)

            val overlayType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            } else {
                @Suppress("DEPRECATION")
                WindowManager.LayoutParams.TYPE_PHONE
            }

            val params = WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                overlayType,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or
                    WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON,
                PixelFormat.TRANSLUCENT
            ).apply {
                gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
                y = dp(48)
                width = (ctx.resources.displayMetrics.widthPixels * 0.92f).toInt()
            }

            wm.addView(card, params)
            activeOverlayView = card

            Handler(Looper.getMainLooper()).postDelayed({
                if (activeOverlayView === card) dismissFloatingOverlay(ctx)
            }, 20000L)
        } catch (e: Throwable) {
            Log.w(TAG, "WindowManager overlay failed: ${e.message}")
        }
    }

    private fun dismissFloatingOverlay(ctx: Context) {
        val view = activeOverlayView ?: return
        activeOverlayView = null
        try {
            val wm = ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager
            wm.removeViewImmediate(view)
        } catch (_: Throwable) {}
    }

    private fun ensureHighChannel(ctx: Context): NotificationManager {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(
                CHANNEL_ID,
                "Incoming Unlock Calls",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Lock alerts and [M] fingerprint unlock prompts"
                enableVibration(true)
                setBypassDnd(true)
                lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
            }
            nm.createNotificationChannel(ch)
        }
        return nm
    }

    private fun postLockStateNotification(ctx: Context, machine: String) {
        try {
            val nm = ensureHighChannel(ctx)
            val intent = Intent(ctx, TransparentAuthActivity::class.java).apply {
                addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP
                )
            }
            val pi = PendingIntent.getActivity(
                ctx,
                103,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val notif = NotificationCompat.Builder(ctx, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_tile_default)
                .setContentTitle("🔒 $machine Locked")
                .setContentText("Tap to unlock with your fingerprint")
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setAutoCancel(true)
                .setContentIntent(pi)
                .addAction(R.drawable.ic_tile_default, "Unlock", pi)
                .build()
            nm.notify(NOTIF_ID_LOCKED, notif)
        } catch (_: Throwable) {}
    }

    private fun postTriggerNotification(ctx: Context, intent: Intent, machine: String) {
        try {
            val nm = ensureHighChannel(ctx)
            val pi = PendingIntent.getActivity(
                ctx,
                102,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val notif = NotificationCompat.Builder(ctx, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_tile_default)
                .setContentTitle("Unlock $machine")
                .setContentText("Touch the fingerprint sensor to unlock")
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setAutoCancel(true)
                .setTimeoutAfter(20000L)
                .setFullScreenIntent(pi, true)
                .setContentIntent(pi)
                .build()
            nm.notify(NOTIF_ID_TRIGGER, notif)
        } catch (_: Throwable) {}
    }
}
