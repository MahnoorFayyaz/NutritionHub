package com.nutritionhub.companion

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.IBinder
import android.os.SystemClock
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.time.LocalDate
import java.util.concurrent.Executors

class StepTrackingService : Service(), SensorEventListener {

    private lateinit var sensorManager: SensorManager
    private var stepSensor: Sensor? = null
    private val executor = Executors.newSingleThreadExecutor()

    private val prefs by lazy {
        getSharedPreferences("nutritionhub_companion", Context.MODE_PRIVATE)
    }

    private var lastSyncElapsed = 0L
    private var listenerRegistered = false

    override fun onCreate() {
        super.onCreate()
        sensorManager = getSystemService(Context.SENSOR_SERVICE) as SensorManager
    }

    private fun reportFailureAndStop(
        permissionStatus: String,
        errorMessage: String,
        startId: Int
    ) {
        prefs.edit()
            .putBoolean("tracking_enabled", false)
            .putBoolean("needs_baseline_reset", true)
            .apply()

        val token = prefs.getString("jwt_token", null)
        val baseUrl = (prefs.getString("server_url", "") ?: "").trimEnd('/')

        stopSelfResult(startId)

        Thread {
            var connection: HttpURLConnection? = null
            try {
                if (!token.isNullOrBlank() && baseUrl.isNotBlank()) {
                    val body = JSONObject().apply {
                        put("permissionStatus", permissionStatus)
                        put("trackingEnabled", false)
                        put("deviceModel", "${Build.MANUFACTURER} ${Build.MODEL}")
                        put("errorMessage", errorMessage)
                    }

                    connection = (URL("$baseUrl/api/activity/native-steps/status")
                        .openConnection() as HttpURLConnection).apply {
                        requestMethod = "POST"
                        connectTimeout = 8000
                        readTimeout = 8000
                        doOutput = true
                        setRequestProperty("Content-Type", "application/json")
                        setRequestProperty("Authorization", "Bearer $token")
                    }

                    connection.outputStream.use {
                        it.write(body.toString().toByteArray(Charsets.UTF_8))
                    }
                    connection.responseCode
                }
            } catch (_: Exception) {
                // Local tracking is already OFF. The next app interaction can report status again.
            } finally {
                connection?.disconnect()
            }
        }.start()
    }
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {

        // Never run unless the user explicitly enabled tracking.
        if (!prefs.getBoolean("tracking_enabled", false)) {
            stopSelf(startId)
            return START_NOT_STICKY
        }

        // Independently verify the runtime permission.
        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
            checkSelfPermission(Manifest.permission.ACTIVITY_RECOGNITION) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            reportFailureAndStop(
                "revoked",
                "Activity Recognition permission is missing or revoked.",
                startId
            )
            return START_NOT_STICKY
        }

        stepSensor = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)

        if (stepSensor == null) {
            reportFailureAndStop(
                "unavailable",
                "This device does not provide a hardware step counter sensor.",
                startId
            )
            return START_NOT_STICKY
        }

        createNotificationChannel()

        try {
            val notification = buildNotification()

            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(
                    1001,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH
                )
            } else {
                startForeground(1001, notification)
            }
        } catch (e: Exception) {
            reportFailureAndStop(
                "granted",
                "Unable to start foreground tracking service: ${e.message ?: "Unknown error"}",
                startId
            )
            return START_NOT_STICKY
        }

        if (!listenerRegistered) {
            listenerRegistered = sensorManager.registerListener(
                this,
                stepSensor,
                SensorManager.SENSOR_DELAY_NORMAL
            )
        }

        if (!listenerRegistered) {
            reportFailureAndStop(
                "unavailable",
                "Unable to register the hardware step counter listener.",
                startId
            )
            return START_NOT_STICKY
        }

        return START_STICKY
    }

    override fun onSensorChanged(event: SensorEvent?) {
        if (event?.sensor?.type != Sensor.TYPE_STEP_COUNTER) return
        if (!prefs.getBoolean("tracking_enabled", false)) return

        val cumulativeSteps = event.values[0].toLong().coerceAtLeast(0L)
        val today = LocalDate.now().toString()

        var shouldSync = false
        var dailySteps = 0L

        synchronized(this) {
            val savedDate = prefs.getString("step_date", "") ?: ""
            val previousCumulative = prefs.getLong("last_cumulative_steps", -1L)
            dailySteps = prefs.getLong("daily_steps", 0L)
            val resetBaseline = prefs.getBoolean("needs_baseline_reset", true)

            when {
                savedDate != today -> {
                    // New local day: start a new daily total.
                    dailySteps = 0L
                }

                resetBaseline || previousCumulative < 0L -> {
                    // First activation or resume: do not count paused steps.
                    // Preserve today's previously accumulated total.
                }

                cumulativeSteps >= previousCumulative -> {
                    dailySteps += cumulativeSteps - previousCumulative
                }

                else -> {
                    // Sensor counter decreased, normally because of a reboot.
                    // Preserve the existing daily total and establish a new baseline.
                }
            }

            prefs.edit()
                .putString("step_date", today)
                .putLong("last_cumulative_steps", cumulativeSteps)
                .putLong("daily_steps", dailySteps)
                .putBoolean("needs_baseline_reset", false)
                .apply()

            val now = SystemClock.elapsedRealtime()

            if (lastSyncElapsed == 0L || now - lastSyncElapsed >= 5 * 60 * 1000L) {
                lastSyncElapsed = now
                shouldSync = true
            }
        }

        if (shouldSync) {
            sendDailyTotal(today, dailySteps)
        }
    }

    private fun sendDailyTotal(date: String, steps: Long) {
        if (!prefs.getBoolean("tracking_enabled", false)) return

        val token = prefs.getString("jwt_token", null) ?: return
        val baseUrl = (prefs.getString("server_url", "") ?: "").trimEnd('/')

        if (baseUrl.isBlank()) return

        executor.execute {
            if (!prefs.getBoolean("tracking_enabled", false)) return@execute

            var connection: HttpURLConnection? = null

            try {
                val body = JSONObject().apply {
                    put("date", date)
                    put("steps", steps)
                    put("permissionStatus", "granted")
                    put("deviceModel", "${Build.MANUFACTURER} ${Build.MODEL}")
                }

                connection = (URL("$baseUrl/api/activity/native-steps/sync")
                    .openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 10000
                    readTimeout = 10000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                    setRequestProperty("Authorization", "Bearer $token")
                }

                connection.outputStream.use {
                    it.write(body.toString().toByteArray(Charsets.UTF_8))
                }

                connection.responseCode

            } catch (_: Exception) {
                // A later sensor update will attempt synchronization again.
            } finally {
                connection?.disconnect()
            }
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    override fun onDestroy() {
        if (::sensorManager.isInitialized) {
            sensorManager.unregisterListener(this)
        }

        listenerRegistered = false
        executor.shutdownNow()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                "nutritionhub_steps",
                "NutritionHub Step Tracking",
                NotificationManager.IMPORTANCE_LOW
            )

            getSystemService(NotificationManager::class.java)
                .createNotificationChannel(channel)
        }
    }

    private fun buildNotification(): Notification {
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, "nutritionhub_steps")
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        return builder
            .setContentTitle("NutritionHub Step Tracking")
            .setContentText("Automatic step tracking is active")
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setOngoing(true)
            .build()
    }
}







