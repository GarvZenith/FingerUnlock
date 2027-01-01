package com.garv.fingerunlock

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.service.quicksettings.Tile
import android.view.WindowManager
import android.widget.Toast
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import java.math.BigInteger
import java.net.HttpURLConnection
import java.net.URL
import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.SecureRandom
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPrivateKeySpec
import java.security.spec.ECPublicKeySpec
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import org.json.JSONArray
import org.json.JSONObject

class TransparentAuthActivity : FragmentActivity() {
    companion object {
        @Volatile
        var lastCreatedAtMs: Long = 0L
    }

    data class LaptopTarget(
        val urls: List<String>,
        val token: String,
        val deviceId: String,
        val requestId: String,
        val pcPub: String,
        val pubHex: String,
        val privHex: String,
        val pw: String
    )

    data class PrefetchedChallenge(
        val baseUrl: String,
        val nonce: String,
        val pcPub: String
    )

    private var authPrompted = false
    @Volatile
    private var prefetchFuture: CompletableFuture<PrefetchedChallenge?>? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        lastCreatedAtMs = System.currentTimeMillis()

        TriggerMonitor.dismissLockNotifications(applicationContext)

        // Overlay on top of any app or lock screen
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD
            )
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.setBackgroundDrawableResource(android.R.color.transparent)

        val targets = getTargets()
        if (targets.isEmpty()) {
            Toast.makeText(applicationContext, "⚠️ Please pair laptop in FingerUnlock app", Toast.LENGTH_LONG).show()
            resetTileDefault()
            finish()
            return
        }

        FingerUnlockTileService.updateState(
            Tile.STATE_ACTIVE,
            R.drawable.ic_tile_authenticating,
            "Authenticating..."
        )

        // Fallback trigger in case window focus callback is delayed on some OEM skins
        Handler(Looper.getMainLooper()).postDelayed({
            if (!authPrompted && !isFinishing) {
                startBiometricPrompt(targets)
            }
        }, 180L)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        authPrompted = false
        val targets = getTargets()
        if (targets.isNotEmpty() && hasWindowFocus()) {
            startBiometricPrompt(targets)
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && !authPrompted && !isFinishing) {
            val targets = getTargets()
            if (targets.isNotEmpty()) {
                startBiometricPrompt(targets)
            }
        }
    }

    private fun startBiometricPrompt(targets: List<LaptopTarget>) {
        if (authPrompted) return
        authPrompted = true

        // Prefetch challenge + /pair2 key sync WHILE the user scans their fingerprint!
        prefetchFuture = startChallengePrefetch(targets.first())

        val executor = ContextCompat.getMainExecutor(this)
        val biometricPrompt = BiometricPrompt(this, executor,
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    super.onAuthenticationSucceeded(result)
                    performUnlock(targets)
                }

                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                    super.onAuthenticationError(errorCode, errString)
                    resetTileDefault()
                    finish()
                }

                override fun onAuthenticationFailed() {
                    super.onAuthenticationFailed()
                }
            })

        val promptInfo = BiometricPrompt.PromptInfo.Builder()
            .setTitle("Unlock Laptop")
            .setSubtitle("Touch the fingerprint sensor")
            .setNegativeButtonText("Cancel")
            .build()

        biometricPrompt.authenticate(promptInfo)
    }

    private fun performUnlock(targets: List<LaptopTarget>) {
        Thread {
            var success = false
            for (target in targets) {
                if (unlockTarget(target)) {
                    success = true
                    break
                }
            }
            runOnUiThread {
                if (success) {
                    TriggerMonitor.dismissLockNotifications(applicationContext)
                    FingerUnlockTileService.updateState(
                        Tile.STATE_ACTIVE,
                        R.drawable.ic_tile_success,
                        "Laptop Unlocked"
                    )
                    Toast.makeText(applicationContext, "✅ Laptop Unlocked!", Toast.LENGTH_SHORT).show()
                } else {
                    FingerUnlockTileService.updateState(
                        Tile.STATE_INACTIVE,
                        R.drawable.ic_tile_error,
                        "Unlock failed"
                    )
                    Toast.makeText(applicationContext, "❌ Unlock failed", Toast.LENGTH_SHORT).show()
                }

                Handler(Looper.getMainLooper()).postDelayed({
                    resetTileDefault()
                }, 2000)

                finish()
            }
        }.start()
    }

    private fun resetTileDefault() {
        FingerUnlockTileService.updateState(
            Tile.STATE_INACTIVE,
            R.drawable.ic_tile_default,
            "Unlock Laptop"
        )
    }

    private fun getTargets(): List<LaptopTarget> {
        val list = mutableListOf<LaptopTarget>()
        try {
            val prefs = getSharedPreferences("fu_prefs", MODE_PRIVATE)
            val laptopsJson = prefs.getString("laptops_json", null) ?: return list
            val arr = JSONArray(laptopsJson)
            for (i in 0 until arr.length()) {
                val obj = arr.getJSONObject(i)
                val mainIp = obj.optString("ip", "").trim()
                val tsIp = obj.optString("tailscaleIp", "").trim()
                val token = obj.optString("token", "").trim()
                val deviceId = obj.optString("deviceId", "").trim()
                val relayUrl = obj.optString("relayUrl", "").trim()
                val pcPub = obj.optString("pcPub", "").trim()
                val pubHex = obj.optString("pub", "").trim()
                val privHex = obj.optString("priv", "").trim()
                val pw = obj.optString("pw", "")
                val reqId = "req_" + System.currentTimeMillis() + "_" + (1000..9999).random()

                val baseUrls = mutableListOf<String>()
                if (mainIp.isNotEmpty()) baseUrls.add("http://$mainIp:5599")
                if (tsIp.isNotEmpty() && tsIp != mainIp) baseUrls.add("http://$tsIp:5599")
                val normRelay = relayUrl
                    .replace(Regex("^wss://", RegexOption.IGNORE_CASE), "https://")
                    .replace(Regex("^ws://", RegexOption.IGNORE_CASE), "http://")
                    .trimEnd('/')
                val effectiveRelay = if (normRelay.isEmpty() || normRelay.contains("localhost:5590")) {
                    "https://relay-production-c3358010.up.railway.app"
                } else {
                    normRelay
                }
                baseUrls.add(effectiveRelay)

                if (baseUrls.isNotEmpty()) {
                    list.add(LaptopTarget(baseUrls, token, deviceId, reqId, pcPub, pubHex, privHex, pw))
                }
            }
        } catch (_: Exception) {}
        return list
    }

    private fun startChallengePrefetch(target: LaptopTarget): CompletableFuture<PrefetchedChallenge?> {
        return CompletableFuture.supplyAsync {
            val hasEcdh = target.pcPub.length == 130 && target.privHex.length == 64 && target.pw.isNotEmpty()
            if (!hasEcdh || target.urls.isEmpty()) return@supplyAsync null

            val winner = AtomicReference<String?>(null)
            val remaining = AtomicInteger(target.urls.size)
            val doneLatch = CountDownLatch(1)

            target.urls.forEach { base ->
                Thread {
                    try {
                        val isDirect = base.startsWith("http://")
                        if (!isDirect && target.urls.any { it.startsWith("http://") }) {
                            Thread.sleep(240L) // tiny head start for direct LAN before hitting Railway
                        }
                        if (winner.get() != null) return@Thread

                        val chBody = JSONObject().apply {
                            put("token", target.token)
                            put("deviceId", target.deviceId)
                        }
                        val connMs = if (isDirect) 750 else 3000
                        val readMs = if (isDirect) 900 else 3500
                        val chResp = postJson("$base/challenge", chBody, target.token, connMs, readMs)
                        if (chResp != null && winner.compareAndSet(null, base)) {
                            val nonce = JSONObject(chResp).optString("nonce", "")
                            if (nonce.isNotEmpty()) {
                                var activePcPub = target.pcPub
                                if (target.pubHex.length == 130) {
                                    val p2Body = JSONObject().apply {
                                        put("token", target.token)
                                        put("deviceId", target.deviceId)
                                        put("phonePub", target.pubHex)
                                    }
                                    val p2Resp = postJson("$base/pair2", p2Body, target.token, connMs, readMs)
                                    if (p2Resp != null) {
                                        val p2Pub = JSONObject(p2Resp).optString("pcPub", "")
                                        if (p2Pub.length == 130) activePcPub = p2Pub
                                    }
                                }
                                prefetchResolved.set(PrefetchedChallenge(base, nonce, activePcPub))
                                doneLatch.countDown()
                            }
                        }
                    } catch (_: Throwable) {
                    } finally {
                        if (remaining.decrementAndGet() == 0) {
                            doneLatch.countDown()
                        }
                    }
                }.start()
            }

            doneLatch.await(4200, TimeUnit.MILLISECONDS)
            prefetchResolved.getAndSet(null)
        }
    }

    private val prefetchResolved = AtomicReference<PrefetchedChallenge?>(null)

    private fun unlockTarget(target: LaptopTarget): Boolean {
        val hasEcdh = target.pcPub.length == 130 && target.privHex.length == 64 && target.pw.isNotEmpty()
        if (hasEcdh) {
            try {
                val pre = prefetchFuture?.get(4500, TimeUnit.MILLISECONDS)
                if (pre != null && pre.nonce.isNotEmpty()) {
                    val (ivHex, ctHex) = encryptPasswordEcdh(pre.pcPub, target.privHex, pre.nonce, target.pw)
                    val appBody = JSONObject().apply {
                        put("token", target.token)
                        put("deviceId", target.deviceId)
                        put("requestId", target.requestId)
                        put("nonce", pre.nonce)
                        put("iv", ivHex)
                        put("ct", ctHex)
                    }
                    if (postJson("${pre.baseUrl}/approve", appBody, target.token, 1500, 3500) != null) return true
                }
            } catch (_: Throwable) {}
        }

        for (base in target.urls) {
            try {
                val isDirect = base.startsWith("http://")
                val connMs = if (isDirect) 850 else 3000
                val readMs = if (isDirect) 1000 else 3500
                if (hasEcdh) {
                    var activePcPub = target.pcPub
                    if (target.pubHex.length == 130) {
                        val p2Body = JSONObject().apply {
                            put("token", target.token)
                            put("deviceId", target.deviceId)
                            put("phonePub", target.pubHex)
                        }
                        val p2Resp = postJson("$base/pair2", p2Body, target.token, connMs, readMs)
                        if (p2Resp != null) {
                            val p2Pub = JSONObject(p2Resp).optString("pcPub", "")
                            if (p2Pub.length == 130) activePcPub = p2Pub
                        }
                    }
                    val chBody = JSONObject().apply {
                        put("token", target.token)
                        put("deviceId", target.deviceId)
                    }
                    val chResp = postJson("$base/challenge", chBody, target.token, connMs, readMs) ?: continue
                    val nonce = JSONObject(chResp).optString("nonce", "")
                    if (nonce.isEmpty()) continue
                    val (ivHex, ctHex) = encryptPasswordEcdh(activePcPub, target.privHex, nonce, target.pw)
                    val appBody = JSONObject().apply {
                        put("token", target.token)
                        put("deviceId", target.deviceId)
                        put("requestId", target.requestId)
                        put("nonce", nonce)
                        put("iv", ivHex)
                        put("ct", ctHex)
                    }
                    if (postJson("$base/approve", appBody, target.token, connMs, readMs) != null) return true
                } else {
                    val body = JSONObject().apply {
                        put("token", target.token)
                        put("deviceId", target.deviceId)
                        put("requestId", target.requestId)
                    }
                    if (postJson("$base/unlock", body, target.token, connMs, readMs) != null) return true
                }
            } catch (_: Exception) {}
        }
        return false
    }

    private fun postJson(
        urlStr: String,
        body: JSONObject,
        token: String,
        connMs: Int = 2500,
        readMs: Int = 3500
    ): String? {
        val conn = URL(urlStr).openConnection() as HttpURLConnection
        return try {
            conn.requestMethod = "POST"
            conn.setRequestProperty("Content-Type", "application/json")
            conn.setRequestProperty("X-Token", token)
            conn.setRequestProperty("Connection", "close")
            conn.connectTimeout = connMs
            conn.readTimeout = readMs
            conn.doOutput = true
            conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            if (conn.responseCode in 200..299) {
                conn.inputStream.bufferedReader().use { it.readText() }
            } else null
        } finally {
            conn.disconnect()
        }
    }

    // Matches FingerUnlockApp/crypto.js & Crypto.cs:
    // P-256 ECDH big-endian sharedX -> HKDF-SHA256(salt=nonce, info="FingerUnlock-v1", 32) -> AES-256-GCM(aad=nonce)
    private fun encryptPasswordEcdh(pcPubHex: String, privHex: String, nonce: String, password: String): Pair<String, String> {
        val params = AlgorithmParameters.getInstance("EC")
        params.init(ECGenParameterSpec("secp256r1"))
        val ecSpec = params.getParameterSpec(ECParameterSpec::class.java)
        val kf = KeyFactory.getInstance("EC")

        val privKey = kf.generatePrivate(ECPrivateKeySpec(BigInteger(privHex, 16), ecSpec))
        val pubBytes = hexToBytes(pcPubHex)
        val x = BigInteger(1, pubBytes.copyOfRange(1, 33))
        val y = BigInteger(1, pubBytes.copyOfRange(33, 65))
        val pcPubKey = kf.generatePublic(ECPublicKeySpec(ECPoint(x, y), ecSpec))

        val ka = KeyAgreement.getInstance("ECDH")
        ka.init(privKey)
        ka.doPhase(pcPubKey, true)
        val sharedX = ka.generateSecret() // 32-byte big-endian X

        val nonceBytes = nonce.toByteArray(Charsets.UTF_8)
        val infoBytes = "FingerUnlock-v1".toByteArray(Charsets.UTF_8)
        val aesKey = hkdfSha256(sharedX, nonceBytes, infoBytes, 32)

        val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(aesKey, "AES"), GCMParameterSpec(128, iv))
        cipher.updateAAD(nonceBytes)
        val ctWithTag = cipher.doFinal(password.toByteArray(Charsets.UTF_8))

        return Pair(bytesToHex(iv), bytesToHex(ctWithTag))
    }

    private fun hkdfSha256(ikm: ByteArray, salt: ByteArray, info: ByteArray, length: Int): ByteArray {
        val macExtract = Mac.getInstance("HmacSHA256")
        macExtract.init(SecretKeySpec(if (salt.isNotEmpty()) salt else ByteArray(32), "HmacSHA256"))
        val prk = macExtract.doFinal(ikm)

        val macExpand = Mac.getInstance("HmacSHA256")
        macExpand.init(SecretKeySpec(prk, "HmacSHA256"))
        val okm = ByteArray(length)
        var t = ByteArray(0)
        var offset = 0
        var counter = 1
        while (offset < length) {
            macExpand.reset()
            macExpand.update(t)
            macExpand.update(info)
            macExpand.update(counter.toByte())
            t = macExpand.doFinal()
            val copyLen = minOf(t.size, length - offset)
            System.arraycopy(t, 0, okm, offset, copyLen)
            offset += copyLen
            counter++
        }
        return okm
    }

    private fun hexToBytes(hex: String): ByteArray {
        val clean = hex.trim()
        return ByteArray(clean.length / 2) { i ->
            clean.substring(i * 2, i * 2 + 2).toInt(16).toByte()
        }
    }

    private fun bytesToHex(bytes: ByteArray): String =
        bytes.joinToString("") { "%02x".format(it) }
}
