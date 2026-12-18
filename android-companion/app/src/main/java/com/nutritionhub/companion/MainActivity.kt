package com.nutritionhub.companion

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class MainActivity : AppCompatActivity() {

    private lateinit var serverUrlInput: EditText
    private lateinit var emailInput: EditText
    private lateinit var passwordInput: EditText
    private lateinit var statusText: TextView
    private lateinit var trackingStatusText: TextView
    private lateinit var enableButton: Button
    private lateinit var pauseButton: Button

    private var jwtToken: String? = null
    private var enableRequested = false

    private val prefs by lazy {
        getSharedPreferences("nutritionhub_companion", MODE_PRIVATE)
    }

    private val activityPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) {
                requestNotificationPermissionIfNeeded()
            } else {
                enableRequested = false
                prefs.edit().putBoolean("tracking_enabled", false).apply()
                statusText.text =
                    "Activity Recognition permission was denied. Tracking remains OFF."
                updateTrackingUi(false)
                reportTrackingStatus("denied", false, "Activity Recognition permission denied")
            }
        }

    private val notificationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) {
                startTrackingAfterConsent()
            } else {
                enableRequested = false
                prefs.edit()
                    .putBoolean("tracking_enabled", false)
                    .putBoolean("needs_baseline_reset", true)
                    .apply()
                statusText.text =
                    "Notification permission is required for visible tracking status. Tracking remains OFF."
                updateTrackingUi(false)
                reportTrackingStatus("granted", false, "Notification permission denied")
            }
        }

    override fun onResume() {
        super.onResume()

        val trackingEnabled = prefs.getBoolean("tracking_enabled", false)
        val permissionGranted =
            Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
            ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.ACTIVITY_RECOGNITION
            ) == PackageManager.PERMISSION_GRANTED

        if (trackingEnabled && !permissionGranted) {
            prefs.edit()
                .putBoolean("tracking_enabled", false)
                .putBoolean("needs_baseline_reset", true)
                .apply()

            stopService(Intent(this, StepTrackingService::class.java))
            updateTrackingUi(false)
            reportTrackingStatus(
                "revoked",
                false,
                "Activity Recognition permission was revoked."
            )
        } else {
            updateTrackingUi(trackingEnabled)
        }
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        serverUrlInput = findViewById(R.id.inputServerUrl)
        emailInput = findViewById(R.id.inputEmail)
        passwordInput = findViewById(R.id.inputPassword)
        statusText = findViewById(R.id.txtStatus)
        trackingStatusText = findViewById(R.id.txtTrackingStatus)
        enableButton = findViewById(R.id.btnEnableTracking)
        pauseButton = findViewById(R.id.btnPauseTracking)

        jwtToken = prefs.getString("jwt_token", null)
        serverUrlInput.setText(
            prefs.getString("server_url", "http://10.0.2.2:5000")
        )

        findViewById<Button>(R.id.btnLogin).setOnClickListener {
            loginAndSaveToken()
        }

        enableButton.setOnClickListener {
            requestEnableTracking()
        }

        pauseButton.setOnClickListener {
            pauseTracking()
        }

        findViewById<Button>(R.id.btnSyncSteps).setOnClickListener {
            if (prefs.getBoolean("tracking_enabled", false)) {
                statusText.text =
                    "Automatic synchronization is active. Steps will sync as your device records them."
            } else {
                statusText.text =
                    "Tracking is OFF. Tap Enable Automatic Tracking before synchronizing steps."
            }
        }

        updateTrackingUi(prefs.getBoolean("tracking_enabled", false))
    }

    private fun requestEnableTracking() {
        if (jwtToken.isNullOrBlank()) {
            statusText.text = "Sign in to your NutritionHub account before enabling tracking."
            return
        }

        if (serverUrlInput.text.toString().trim().isBlank()) {
            statusText.text = "Enter your NutritionHub API URL first."
            return
        }

        AlertDialog.Builder(this)
            .setTitle("Enable Automatic Step Tracking?")
            .setMessage(
                "NutritionHub will use your device's built-in step counter. " +
                "Tracking starts only after you grant permission and confirm this action. " +
                "You can pause tracking at any time."
            )
            .setNegativeButton("Cancel") { _, _ ->
                enableRequested = false
            }
            .setPositiveButton("Continue") { _, _ ->
                enableRequested = true
                checkActivityRecognitionPermission()
            }
            .show()
    }

    private fun checkActivityRecognitionPermission() {
        if (
            Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
            ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.ACTIVITY_RECOGNITION
            ) == PackageManager.PERMISSION_GRANTED
        ) {
            requestNotificationPermissionIfNeeded()
        } else {
            activityPermissionLauncher.launch(
                Manifest.permission.ACTIVITY_RECOGNITION
            )
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (!enableRequested) return

        if (
            Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) != PackageManager.PERMISSION_GRANTED
        ) {
            notificationPermissionLauncher.launch(
                Manifest.permission.POST_NOTIFICATIONS
            )
        } else {
            startTrackingAfterConsent()
        }
    }

    private fun startTrackingAfterConsent() {
        if (!enableRequested) return

        if (jwtToken.isNullOrBlank()) {
            enableRequested = false
            statusText.text = "Please sign in again before enabling tracking."
            return
        }

        val baseUrl = serverUrlInput.text.toString().trim().trimEnd('/')

        prefs.edit()
            .putString("server_url", baseUrl)
            .putBoolean("tracking_enabled", true)
            .apply()

        try {
            val serviceIntent = Intent(this, StepTrackingService::class.java)
            ContextCompat.startForegroundService(this, serviceIntent)

            enableRequested = false
            updateTrackingUi(true)
            reportTrackingStatus("granted", true)
            statusText.text = "Automatic step tracking has been enabled."
        } catch (e: Exception) {
            prefs.edit()
                .putBoolean("tracking_enabled", false)
                .putBoolean("needs_baseline_reset", true)
                .apply()
            enableRequested = false
            updateTrackingUi(false)
            reportTrackingStatus("granted", false, e.message ?: "Unable to start tracking service")
            statusText.text =
                "Could not start step tracking: ${e.message ?: "Unknown error"}"
        }
    }

    private fun pauseTracking() {
        enableRequested = false

        prefs.edit()
            .putBoolean("tracking_enabled", false)
            .putBoolean("needs_baseline_reset", true)
            .apply()

        stopService(Intent(this, StepTrackingService::class.java))

        updateTrackingUi(false)
        reportTrackingStatus(
            "granted",
            false,
            "Tracking paused by user"
        )
        statusText.text = "Automatic step tracking is paused. No new steps will be tracked."
    }

    private fun reportTrackingStatus(
        permissionStatus: String,
        trackingEnabled: Boolean,
        errorMessage: String = ""
    ) {
        val baseUrl = (prefs.getString("server_url", "") ?: "").trim().trimEnd('/')
        val token = prefs.getString("jwt_token", null) ?: return

        if (baseUrl.isBlank()) return

        lifecycleScope.launch {
            val body = JSONObject().apply {
                put("permissionStatus", permissionStatus)
                put("trackingEnabled", trackingEnabled)
                put("deviceModel", "${Build.MANUFACTURER} ${Build.MODEL}")
                put("errorMessage", errorMessage)
            }

            postJson(
                "$baseUrl/api/activity/native-steps/status",
                body,
                token
            )
        }
    }
    private fun updateTrackingUi(enabled: Boolean) {
        trackingStatusText.text = if (enabled) {
            "Tracking is ON"
        } else {
            "Tracking is currently OFF"
        }

        enableButton.isEnabled = !enabled
        pauseButton.isEnabled = enabled
    }

    private fun loginAndSaveToken() {
        val baseUrl = serverUrlInput.text.toString().trim().trimEnd('/')
        val email = emailInput.text.toString().trim()
        val password = passwordInput.text.toString()

        if (baseUrl.isBlank() || email.isBlank() || password.isBlank()) {
            statusText.text = "Enter your API URL, email and password first."
            return
        }

        lifecycleScope.launch {
            statusText.text = "Signing in..."

            val response = postJson(
                "$baseUrl/api/auth/login",
                JSONObject().apply {
                    put("email", email)
                    put("password", password)
                },
                null
            )

            if (response.optBoolean("success", false) && response.has("token")) {
                jwtToken = response.getString("token")

                prefs.edit()
                    .putString("jwt_token", jwtToken)
                    .putString("server_url", baseUrl)
                    .apply()

                statusText.text =
                    "Signed in successfully. Automatic step tracking is still OFF. Enable it when you are ready."
            } else {
                statusText.text =
                    response.optString("message", "Sign-in failed. Check your details and API URL.")
            }
        }
    }

    private suspend fun postJson(
        urlStr: String,
        body: JSONObject,
        bearerToken: String?
    ): JSONObject {
        return withContext(Dispatchers.IO) {
            var connection: HttpURLConnection? = null

            try {
                connection = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 8000
                    readTimeout = 8000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")

                    if (!bearerToken.isNullOrBlank()) {
                        setRequestProperty(
                            "Authorization",
                            "Bearer $bearerToken"
                        )
                    }
                }

                connection.outputStream.use {
                    it.write(body.toString().toByteArray(Charsets.UTF_8))
                }

                val stream = if (connection.responseCode in 200..299) {
                    connection.inputStream
                } else {
                    connection.errorStream
                }

                val raw = stream?.bufferedReader()?.use { it.readText() } ?: "{}"
                JSONObject(raw)

            } catch (e: Exception) {
                JSONObject()
                    .put("success", false)
                    .put("message", e.message ?: "Network error")
            } finally {
                connection?.disconnect()
            }
        }
    }
}






