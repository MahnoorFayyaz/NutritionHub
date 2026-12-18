package com.nutritionhub.companion

import android.content.Context
import android.os.Build
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.time.TimeRangeFilter
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.Period
import java.time.ZoneId

enum class HealthAvailability {
    AVAILABLE,
    UPDATE_REQUIRED,
    UNAVAILABLE
}

data class DailyStepsSummary(
    val date: String,
    val steps: Long,
    val hasRecords: Boolean
)

/**
 * Wraps the official Android Health Connect SDK (`HealthConnectClient`).
 * Uses Health Connect's native daily aggregation (`StepsRecord.COUNT_TOTAL`)
 * so overlapping sources on the device are never double-counted.
 */
class HealthConnectManager(private val context: Context) {

    val requiredPermissions = setOf(
        HealthPermission.getReadPermission(StepsRecord::class)
    )

    fun checkAvailability(): HealthAvailability {
        return when (HealthConnectClient.getSdkStatus(context, "com.google.android.apps.healthdata")) {
            HealthConnectClient.SDK_AVAILABLE -> HealthAvailability.AVAILABLE
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> HealthAvailability.UPDATE_REQUIRED
            else -> HealthAvailability.UNAVAILABLE
        }
    }

    private fun client(): HealthConnectClient = HealthConnectClient.getOrCreate(context)

    suspend fun hasAllPermissions(): Boolean {
        if (checkAvailability() != HealthAvailability.AVAILABLE) return false
        val granted = client().permissionController.getGrantedPermissions()
        return granted.containsAll(requiredPermissions)
    }

    /**
     * Reads aggregated daily step total for today using Health Connect's built-in deduplication.
     */
    suspend fun readTodayAggregatedSteps(): DailyStepsSummary {
        val zone = ZoneId.systemDefault()
        val today = LocalDate.now(zone)
        val startOfDay = today.atStartOfDay()
        val now = LocalDateTime.now(zone)

        val request = AggregateGroupByPeriodRequest(
            metrics = setOf(StepsRecord.COUNT_TOTAL),
            timeRangeFilter = TimeRangeFilter.between(startOfDay, now),
            timeRangeSlicer = Period.ofDays(1)
        )

        val buckets = client().aggregateGroupByPeriod(request)
        if (buckets.isEmpty()) {
            return DailyStepsSummary(date = today.toString(), steps = 0L, hasRecords = false)
        }

        val todayBucket = buckets.lastOrNull()
        val stepsTotal = todayBucket?.result?.get(StepsRecord.COUNT_TOTAL) ?: 0L
        return DailyStepsSummary(
            date = today.toString(),
            steps = stepsTotal,
            hasRecords = stepsTotal > 0L
        )
    }

    fun getDeviceLabel(): String = "${Build.MANUFACTURER} ${Build.MODEL}"
}
