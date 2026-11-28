package com.company.attendance.feature.tracking.service

import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

data class LocationFix(
    val latitude: Double,
    val longitude: Double,
    val accuracyM: Float?,
    val speedMps: Float?,
    val elapsedRealtimeNanos: Long,
    val timestampUtc: Long = 0L
)

enum class SpeedBand {
    STATIONARY_OR_SLOW,
    FAST
}

enum class RejectionReason {
    POOR_ACCURACY,
    SPEED_JUMP,
    STATIONARY_JITTER
}

sealed interface FilterDecision {
    data class Accept(
        val addedDistanceMeters: Float,
        val isPausedGap: Boolean,
        val speedBand: SpeedBand,
        val bandChanged: Boolean
    ) : FilterDecision

    data class Reject(
        val reason: RejectionReason
    ) : FilterDecision
}

/**
 * Pure, stateful point accept/reject filter for field tracking.
 * Uses adaptive accuracy thresholds, elapsedRealtimeNanos-based speed jump detection,
 * stationary jitter deadband, and gap detection.
 */
class LocationFilter {

    var lastAcceptedFix: LocationFix? = null
        private set

    var currentSpeedBand: SpeedBand = SpeedBand.STATIONARY_OR_SLOW
        private set

    var acceptedCount: Int = 0
        private set

    private val _rejectedCounts = mutableMapOf<RejectionReason, Int>()
    val rejectedCounts: Map<RejectionReason, Int>
        get() = _rejectedCounts.toMap()

    fun seedLastFix(fix: LocationFix) {
        lastAcceptedFix = fix
    }

    fun reset() {
        lastAcceptedFix = null
        currentSpeedBand = SpeedBand.STATIONARY_OR_SLOW
        acceptedCount = 0
        _rejectedCounts.clear()
    }

    fun evaluate(fix: LocationFix): FilterDecision {
        val accuracy = fix.accuracyM
        if (accuracy == null || accuracy < 0f || accuracy > ABSOLUTE_MAX_ACCURACY_M) {
            return reject(RejectionReason.POOR_ACCURACY)
        }

        val prev = lastAcceptedFix
        var dist = 0f
        var timeDeltaSec = 0.0

        if (prev != null) {
            dist = haversineDistanceMeters(prev.latitude, prev.longitude, fix.latitude, fix.longitude)
            timeDeltaSec = computeTimeDeltaSeconds(prev, fix)
        }

        val computedSpeedMps = if (prev != null && timeDeltaSec > 0.0) {
            (dist / timeDeltaSec).toFloat()
        } else {
            null
        }

        val effectiveSpeedMps = fix.speedMps?.takeIf { it >= 0f } ?: computedSpeedMps ?: 0f
        val isMovingFast = effectiveSpeedMps > FAST_SPEED_THRESHOLD_MPS
        val maxAllowedAccuracy = if (isMovingFast) FAST_MAX_ACCURACY_M else WALKING_MAX_ACCURACY_M

        if (accuracy > maxAllowedAccuracy) {
            return reject(RejectionReason.POOR_ACCURACY)
        }

        if (prev != null) {
            if (timeDeltaSec > 0.0 && (dist / timeDeltaSec) > MAX_JUMP_SPEED_MPS) {
                return reject(RejectionReason.SPEED_JUMP)
            }

            val minMoveThreshold = maxOf(accuracy, MIN_MOVE_DISTANCE_M)
            if (dist < minMoveThreshold) {
                return reject(RejectionReason.STATIONARY_JITTER)
            }
        }

        val isPausedGap = if (prev != null) {
            if (prev.elapsedRealtimeNanos > 0L && fix.elapsedRealtimeNanos > 0L) {
                (fix.elapsedRealtimeNanos - prev.elapsedRealtimeNanos) > GAP_THRESHOLD_NANOS
            } else {
                (fix.timestampUtc - prev.timestampUtc) > GAP_THRESHOLD_MS
            }
        } else {
            false
        }

        val newBand = if (isMovingFast) SpeedBand.FAST else SpeedBand.STATIONARY_OR_SLOW
        val bandChanged = newBand != currentSpeedBand
        currentSpeedBand = newBand
        lastAcceptedFix = fix
        acceptedCount++

        return FilterDecision.Accept(
            addedDistanceMeters = dist,
            isPausedGap = isPausedGap,
            speedBand = newBand,
            bandChanged = bandChanged
        )
    }

    fun formatStatsSummary(): String {
        val poorAcc = _rejectedCounts[RejectionReason.POOR_ACCURACY] ?: 0
        val jump = _rejectedCounts[RejectionReason.SPEED_JUMP] ?: 0
        val jitter = _rejectedCounts[RejectionReason.STATIONARY_JITTER] ?: 0
        return "accepted=$acceptedCount, rejected=[poorAccuracy=$poorAcc, speedJump=$jump, stationaryJitter=$jitter]"
    }

    private fun reject(reason: RejectionReason): FilterDecision.Reject {
        _rejectedCounts[reason] = (_rejectedCounts[reason] ?: 0) + 1
        return FilterDecision.Reject(reason)
    }

    private fun computeTimeDeltaSeconds(prev: LocationFix, current: LocationFix): Double {
        return if (prev.elapsedRealtimeNanos > 0L && current.elapsedRealtimeNanos > 0L) {
            (current.elapsedRealtimeNanos - prev.elapsedRealtimeNanos) / 1_000_000_000.0
        } else {
            (current.timestampUtc - prev.timestampUtc) / 1000.0
        }
    }

    companion object {
        const val FAST_SPEED_THRESHOLD_MPS = 3.0f
        const val WALKING_MAX_ACCURACY_M = 25f
        const val FAST_MAX_ACCURACY_M = 60f
        const val ABSOLUTE_MAX_ACCURACY_M = 100f
        const val MAX_JUMP_SPEED_MPS = 70.0
        const val MIN_MOVE_DISTANCE_M = 12f
        const val GAP_THRESHOLD_NANOS = 120_000_000_000L
        const val GAP_THRESHOLD_MS = 120_000L

        private const val EARTH_RADIUS_M = 6_371_000.0

        fun haversineDistanceMeters(
            lat1: Double,
            lon1: Double,
            lat2: Double,
            lon2: Double
        ): Float {
            val dLat = Math.toRadians(lat2 - lat1)
            val dLon = Math.toRadians(lon2 - lon1)
            val a = sin(dLat / 2) * sin(dLat / 2) +
                cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) *
                sin(dLon / 2) * sin(dLon / 2)
            val c = 2 * atan2(sqrt(a), sqrt(1 - a))
            return (EARTH_RADIUS_M * c).toFloat()
        }
    }
}
