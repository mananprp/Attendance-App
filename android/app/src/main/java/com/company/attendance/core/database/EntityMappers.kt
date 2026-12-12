package com.company.attendance.core.database

import com.company.attendance.core.database.entity.AppConfigEntity
import com.company.attendance.core.database.entity.DaySummaryEntity
import com.company.attendance.core.database.entity.PunchEntity
import com.company.attendance.core.database.entity.UserLocalEntity
import com.company.attendance.core.model.AppConfig
import com.company.attendance.core.model.DayStatus
import com.company.attendance.core.model.DaySummary
import com.company.attendance.core.model.Punch
import com.company.attendance.core.model.PunchType
import com.company.attendance.core.model.ShiftType
import com.company.attendance.core.model.SyncStatus
import com.company.attendance.core.model.TimeSource
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

object EntityMappers {
    private val json = Json { ignoreUnknownKeys = true }

    fun UserLocalEntity.toUserSession(token: String): com.company.attendance.core.model.UserSession {
        return com.company.attendance.core.model.UserSession(
            userId = userId,
            displayName = displayName,
            token = token,
            photoChangeUsed = photoChangeUsed,
            hasPhoto = hasPhoto
        )
    }

    fun AppConfigEntity.toDomain(): AppConfig {
        val windows = try {
            json.decodeFromString<List<String>>(syncWindowsJson)
        } catch (_: Exception) {
            listOf("16:00", "00:00")
        }
        val sites = try {
            json.decodeFromString<List<com.company.attendance.core.model.OfficeSite>>(assignedSitesJson)
        } catch (_: Exception) {
            emptyList()
        }
        val shiftsList = try {
            json.decodeFromString<List<com.company.attendance.core.model.SiteShiftConfig>>(shiftsJson)
        } catch (_: Exception) {
            emptyList()
        }
        return AppConfig(
            officeLat = officeLat,
            officeLng = officeLng,
            radiusMeters = radiusMeters,
            timezone = timezone,
            syncWindows = windows,
            syncJitterMinutes = syncJitterMinutes,
            matchThreshold = matchThreshold,
            lastFetchedAt = lastFetchedAt,
            assignedSites = sites,
            shifts = shiftsList,
            minFramesPassing = minFramesPassing,
            maxFailedAttempts = maxFailedAttempts,
            cooldownSeconds = cooldownSeconds
        )
    }

    fun AppConfig.toEntity(id: Int = 1): AppConfigEntity {
        val windowsJson = json.encodeToString(syncWindows)
        val sitesJson = json.encodeToString(assignedSites)
        val shiftsJsonStr = json.encodeToString(shifts)
        return AppConfigEntity(
            id = id,
            officeLat = officeLat,
            officeLng = officeLng,
            radiusMeters = radiusMeters,
            timezone = timezone,
            syncWindowsJson = windowsJson,
            syncJitterMinutes = syncJitterMinutes,
            matchThreshold = matchThreshold,
            assignedSitesJson = sitesJson,
            shiftsJson = shiftsJsonStr,
            minFramesPassing = minFramesPassing,
            maxFailedAttempts = maxFailedAttempts,
            cooldownSeconds = cooldownSeconds,
            lastFetchedAt = lastFetchedAt
        )
    }

    fun PunchEntity.toDomain(): Punch {
        return Punch(
            punchUuid = punchUuid,
            userId = userId,
            dateLocal = dateLocal,
            type = try { PunchType.valueOf(type) } catch (_: Exception) { PunchType.IN },
            punchTimeUtcEpochMs = punchTimeUtc,
            timeSource = try { TimeSource.valueOf(timeSource) } catch (_: Exception) { TimeSource.DEVICE },
            timeUnverified = timeUnverified,
            latitude = latitude,
            longitude = longitude,
            distanceMeters = distanceMeters,
            matchScore = matchScore,
            imagePath = imagePath,
            syncStatus = try { SyncStatus.valueOf(syncStatus) } catch (_: Exception) { SyncStatus.PENDING },
            syncAttempts = syncAttempts,
            createdAtEpochMs = createdAt,
            locationType = locationType,
            shiftType = try { ShiftType.valueOf(shiftType) } catch (_: Exception) { ShiftType.GENERAL },
            refUserId = refUserId,
            refPhotoHash = refPhotoHash,
            refPhotoVersion = refPhotoVersion,
            frameScores = frameScores,
            matchScoreRaw = matchScoreRaw,
            shiftId = shiftId,
            shiftName = shiftName,
            shiftDate = shiftDate,
            syncError = syncError,
            syncErrorCode = syncErrorCode
        )
    }

    fun Punch.toEntity(): PunchEntity {
        return PunchEntity(
            punchUuid = punchUuid,
            userId = userId,
            dateLocal = dateLocal,
            type = type.name,
            punchTimeUtc = punchTimeUtcEpochMs,
            timeSource = timeSource.name,
            timeUnverified = timeUnverified,
            latitude = latitude,
            longitude = longitude,
            distanceMeters = distanceMeters,
            matchScore = matchScore,
            imagePath = imagePath,
            syncStatus = syncStatus.name,
            syncAttempts = syncAttempts,
            createdAt = createdAtEpochMs,
            locationType = locationType,
            shiftType = shiftType.name,
            refUserId = refUserId,
            refPhotoHash = refPhotoHash,
            refPhotoVersion = refPhotoVersion,
            frameScores = frameScores,
            matchScoreRaw = matchScoreRaw,
            shiftId = shiftId,
            shiftName = shiftName,
            shiftDate = shiftDate,
            syncError = syncError,
            syncErrorCode = syncErrorCode
        )
    }

    fun DaySummaryEntity.toDomain(): DaySummary {
        return DaySummary(
            userId = userId,
            dateLocal = dateLocal,
            inTimeUtcEpochMs = inTimeUtc,
            outTimeUtcEpochMs = outTimeUtc,
            status = try { DayStatus.valueOf(status) } catch (_: Exception) { DayStatus.NO_RECORD },
            timeUnverified = timeUnverified,
            anchorLat = anchorLat,
            anchorLng = anchorLng,
            locationType = locationType,
            shiftType = try { ShiftType.valueOf(shiftType) } catch (_: Exception) { ShiftType.GENERAL },
            shiftId = shiftId,
            shiftName = shiftName ?: shiftType
        )
    }

    fun DaySummary.toEntity(): DaySummaryEntity {
        return DaySummaryEntity(
            userId = userId,
            dateLocal = dateLocal,
            inTimeUtc = inTimeUtcEpochMs,
            outTimeUtc = outTimeUtcEpochMs,
            status = status.name,
            timeUnverified = timeUnverified,
            anchorLat = anchorLat,
            anchorLng = anchorLng,
            locationType = locationType,
            shiftType = shiftName ?: shiftType.name,
            shiftId = shiftId,
            shiftName = shiftName
        )
    }
}
