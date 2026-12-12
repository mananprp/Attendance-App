package com.company.attendance.core.model

import java.time.Instant
import java.time.LocalDate

enum class PunchType {
    IN,
    OUT
}

enum class TimeSource {
    NTP,
    DEVICE
}

enum class DayStatus {
    COMPLETE,
    MISSED_PUNCH,
    NO_RECORD
}

enum class SyncStatus {
    PENDING,
    SYNCED,
    FAILED,
    REJECTED
}

data class UserSession(
    val userId: String,
    val displayName: String,
    val token: String,
    val role: String = "EMPLOYEE",
    val siteCode: String = "DEFAULT_OFFICE",
    val photoChangeUsed: Boolean,
    val hasPhoto: Boolean,
    val activePhotoVersion: Int? = null,
    val activePhotoHash: String? = null,
    val sessionId: String? = null,
    val permissions: Set<String> = emptySet(),
    val evidenceCaptureEnabled: Boolean = false
) {
    fun hasPermission(permission: String): Boolean {
        return role.equals("SUPER_ADMIN", ignoreCase = true) || permissions.contains(permission)
    }
}

@kotlinx.serialization.Serializable
data class OfficeSite(
    val officeId: String,
    val name: String,
    val latitude: Double,
    val longitude: Double,
    val radiusMeters: Int = 100
)

@kotlinx.serialization.Serializable
data class SiteShiftConfig(
    val shiftId: Int,
    val siteCode: String,
    val name: String,
    val startTime: String,
    val endTime: String,
    val crossesMidnight: Boolean,
    val dutyMinutes: Int,
    val otEnabled: Boolean,
    val otAfterMinutes: Int,
    val earlyEntryMinutes: Int,
    val lateEntryMinutes: Int,
    val checkoutGraceMinutes: Int
)

data class AppConfig(
    val officeLat: Double,
    val officeLng: Double,
    val radiusMeters: Int,
    val timezone: String,
    val syncWindows: List<String>,
    val syncJitterMinutes: Int,
    val matchThreshold: Float,
    val lastFetchedAt: Long = System.currentTimeMillis(),
    val assignedSites: List<OfficeSite> = emptyList(),
    val shifts: List<SiteShiftConfig> = emptyList(),
    val minFramesPassing: Int = 2,
    val maxFailedAttempts: Int = 3,
    val cooldownSeconds: Int = 60
)

enum class ShiftType {
    GENERAL, // 09:00 - 18:00 (cutoff 03:00 AM next day)
    EVENING, // 14:00 - 23:00 (cutoff 06:00 AM next day)
    NIGHT    // 21:00 - 06:00 (+1 day) (cutoff 12:00 PM next day)
}

data class Punch(
    val punchUuid: String,
    val userId: String,
    val dateLocal: String, // YYYY-MM-DD
    val type: PunchType,
    val punchTimeUtcEpochMs: Long,
    val timeSource: TimeSource,
    val timeUnverified: Boolean,
    val latitude: Double,
    val longitude: Double,
    val distanceMeters: Float,
    val matchScore: Float,
    val imagePath: String?,
    val syncStatus: SyncStatus = SyncStatus.PENDING,
    val syncAttempts: Int = 0,
    val createdAtEpochMs: Long = System.currentTimeMillis(),
    val locationType: String = "OFFICE", // OFFICE, NEW_LOCATION
    val shiftType: ShiftType = ShiftType.GENERAL,
    val refUserId: String? = null,
    val refPhotoHash: String? = null,
    val refPhotoVersion: Int? = null,
    val frameScores: String? = null,
    val matchScoreRaw: Float? = null,
    val shiftId: Int? = null,
    val shiftName: String? = null,
    val shiftDate: String? = null,
    val syncError: String? = null,
    val syncErrorCode: String? = null
)

data class DaySummary(
    val userId: String,
    val dateLocal: String, // YYYY-MM-DD
    val inTimeUtcEpochMs: Long?,
    val outTimeUtcEpochMs: Long?,
    val status: DayStatus,
    val timeUnverified: Boolean = false,
    val anchorLat: Double? = null,
    val anchorLng: Double? = null,
    val locationType: String = "OFFICE", // OFFICE, NEW_LOCATION
    val shiftType: ShiftType = ShiftType.GENERAL,
    val shiftId: Int? = null,
    val shiftName: String? = null
)

data class TrustedTime(
    val epochMillis: Long,
    val source: TimeSource,
    val isUnverified: Boolean,
    val localDate: LocalDate,
    val timezoneId: String
)
