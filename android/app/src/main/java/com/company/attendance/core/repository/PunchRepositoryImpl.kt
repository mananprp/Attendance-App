package com.company.attendance.core.repository

import com.company.attendance.core.database.EntityMappers.toDomain
import com.company.attendance.core.database.EntityMappers.toEntity
import com.company.attendance.core.database.dao.DaySummaryDao
import com.company.attendance.core.database.dao.PunchDao
import com.company.attendance.core.database.entity.DaySummaryEntity
import com.company.attendance.core.database.entity.PunchEntity
import com.company.attendance.core.interfaces.PunchRepository
import com.company.attendance.core.model.DayStatus
import com.company.attendance.core.model.DaySummary
import com.company.attendance.core.model.Punch
import com.company.attendance.core.model.PunchType
import com.company.attendance.core.model.ShiftType
import com.company.attendance.core.model.SyncStatus
import com.company.attendance.core.model.TrustedTime
import com.company.attendance.core.util.ShiftEvaluator
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class PunchRepositoryImpl @Inject constructor(
    private val punchDao: PunchDao,
    private val daySummaryDao: DaySummaryDao
) : PunchRepository {

    override fun observeDaySummary(userId: String, dateLocal: String): Flow<DaySummary?> {
        return daySummaryDao.getDaySummary(userId, dateLocal).map { it?.toDomain() }
    }

    override suspend fun getDaySummary(userId: String, dateLocal: String): DaySummary? {
        return daySummaryDao.getDaySummaryDirect(userId, dateLocal)?.toDomain()
    }

    override fun observeMonthSummaries(userId: String, yearMonth: String): Flow<List<DaySummary>> {
        return daySummaryDao.getMonthSummaries(userId, yearMonth).map { list ->
            list.map { it.toDomain() }
        }
    }

    override suspend fun getPendingPunches(userId: String): List<Punch> {
        return punchDao.getPendingPunches(userId).map { it.toDomain() }
    }

    override suspend fun recordPunch(
        userId: String,
        punchType: PunchType,
        time: TrustedTime,
        latitude: Double,
        longitude: Double,
        distanceMeters: Float,
        matchScore: Float,
        capturedImagePath: String?,
        locationType: String,
        refUserId: String?,
        refPhotoHash: String?,
        refPhotoVersion: Int?,
        frameScores: String?,
        matchScoreRaw: Float?,
        shiftId: Int?,
        shiftName: String?,
        shiftDate: String?,
        siteCode: String?
    ): Result<Punch> {
        return try {
            val zoneId = ZoneId.of(time.timezoneId)
            val currentDateTime = LocalDateTime.ofInstant(Instant.ofEpochMilli(time.epochMillis), zoneId)

            val todayStr = time.localDate.toString()
            val yesterdayStr = time.localDate.minusDays(1).toString()

            val openYesterday = daySummaryDao.getDaySummaryDirect(userId, yesterdayStr)?.takeIf {
                it.inTimeUtc != null && it.outTimeUtc == null &&
                !ShiftEvaluator.isSessionExpired(
                    try { ShiftType.valueOf(it.shiftType) } catch (_: Exception) { ShiftType.GENERAL },
                    LocalDate.parse(it.dateLocal),
                    currentDateTime
                )
            }
            val openToday = daySummaryDao.getDaySummaryDirect(userId, todayStr)?.takeIf {
                it.inTimeUtc != null && it.outTimeUtc == null
            }

            val (shiftType, workDateStr) = if (shiftDate != null && !shiftName.isNullOrBlank()) {
                Pair(shiftName, shiftDate)
            } else if (punchType == PunchType.OUT) {
                val active = openToday ?: openYesterday
                if (active != null) {
                    Pair(active.shiftName ?: active.shiftType, active.dateLocal)
                } else {
                    val (evalShift, evalDate) = ShiftEvaluator.determineShift(currentDateTime)
                    Pair(evalShift.name, evalDate.toString())
                }
            } else {
                val (evalShift, evalDate) = ShiftEvaluator.determineShift(currentDateTime)
                Pair(evalShift.name, evalDate.toString())
            }

            val punchUuid = UUID.randomUUID().toString()

            // 1. Create and store PunchEntity
            val punchEntity = PunchEntity(
                punchUuid = punchUuid,
                userId = userId,
                dateLocal = workDateStr,
                type = punchType.name,
                punchTimeUtc = time.epochMillis,
                timeSource = time.source.name,
                timeUnverified = time.isUnverified,
                latitude = latitude,
                longitude = longitude,
                distanceMeters = distanceMeters,
                matchScore = matchScore,
                imagePath = capturedImagePath,
                syncStatus = SyncStatus.PENDING.name,
                syncAttempts = 0,
                createdAt = System.currentTimeMillis(),
                locationType = locationType,
                shiftType = shiftType,
                refUserId = refUserId,
                refPhotoHash = refPhotoHash,
                refPhotoVersion = refPhotoVersion,
                frameScores = frameScores,
                matchScoreRaw = matchScoreRaw,
                shiftId = shiftId,
                shiftName = shiftName,
                shiftDate = workDateStr,
                siteCode = siteCode
            )
            punchDao.insertPunch(punchEntity)

            // 2. Update DaySummary state machine
            val existingSummary = daySummaryDao.getDaySummaryDirect(userId, workDateStr)
            val updatedSummary = if (punchType == PunchType.IN) {
                if (existingSummary != null) {
                    existingSummary.copy(
                        inTimeUtc = existingSummary.inTimeUtc ?: time.epochMillis,
                        timeUnverified = existingSummary.timeUnverified || time.isUnverified,
                        anchorLat = if (locationType == "NEW_LOCATION") latitude else existingSummary.anchorLat,
                        anchorLng = if (locationType == "NEW_LOCATION") longitude else existingSummary.anchorLng,
                        locationType = if (locationType == "NEW_LOCATION") "NEW_LOCATION" else existingSummary.locationType,
                        shiftType = shiftType
                    )
                } else {
                    DaySummaryEntity(
                        userId = userId,
                        dateLocal = workDateStr,
                        inTimeUtc = time.epochMillis,
                        outTimeUtc = null,
                        status = DayStatus.NO_RECORD.name,
                        timeUnverified = time.isUnverified,
                        anchorLat = if (locationType == "NEW_LOCATION") latitude else null,
                        anchorLng = if (locationType == "NEW_LOCATION") longitude else null,
                        locationType = locationType,
                        shiftType = shiftType,
                        shiftId = shiftId,
                        shiftName = shiftName
                    )
                }
            } else {
                // Punch OUT completes the day
                if (existingSummary != null) {
                    existingSummary.copy(
                        outTimeUtc = time.epochMillis,
                        status = DayStatus.COMPLETE.name,
                        timeUnverified = existingSummary.timeUnverified || time.isUnverified
                    )
                } else {
                    DaySummaryEntity(
                        userId = userId,
                        dateLocal = workDateStr,
                        inTimeUtc = null,
                        outTimeUtc = time.epochMillis,
                        status = DayStatus.COMPLETE.name,
                        timeUnverified = time.isUnverified,
                        locationType = locationType,
                        shiftType = shiftType,
                        shiftId = shiftId,
                        shiftName = shiftName
                    )
                }
            }
            daySummaryDao.insertOrUpdate(updatedSummary)

            // 3. Resolve earlier days missed punches if this is next-day first punch
            resolvePastMissedPunches(userId, workDateStr)

            Result.success(punchEntity.toDomain())
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun resolvePastMissedPunches(userId: String, currentDateLocal: String) {
        val unclosedSummaries = daySummaryDao.getUnclosedSummariesBeforeDate(userId, currentDateLocal)
        val currentDateTime = LocalDateTime.now()
        for (summary in unclosedSummaries) {
            val shift = try { ShiftType.valueOf(summary.shiftType) } catch (_: Exception) { ShiftType.GENERAL }
            val workDate = try { LocalDate.parse(summary.dateLocal) } catch (_: Exception) { LocalDate.parse(currentDateLocal).minusDays(1) }
            if (ShiftEvaluator.isSessionExpired(shift, workDate, currentDateTime)) {
                val resolved = summary.copy(
                    outTimeUtc = summary.inTimeUtc,
                    status = DayStatus.MISSED_PUNCH.name
                )
                daySummaryDao.insertOrUpdate(resolved)
            }
        }
    }

    override suspend fun markPunchesSynced(punchUuids: List<String>) {
        if (punchUuids.isNotEmpty()) {
            punchDao.markPunchesSynced(punchUuids)
        }
    }

    override suspend fun markPunchSyncFailed(punchUuid: String, attemptCount: Int) {
        punchDao.updateSyncStatus(punchUuid, SyncStatus.FAILED.name, attemptCount)
    }

    override suspend fun markPunchRejected(punchUuid: String, code: String?, reason: String?) {
        val punch = punchDao.getPunch(punchUuid)
        punchDao.markPunchRejected(punchUuid, code, reason)
        if (punch != null) {
            val remaining = punchDao.getPunchesForDateDirect(punch.userId, punch.dateLocal)
                .filter { it.syncStatus != SyncStatus.REJECTED.name }
            val inPunches = remaining.filter { it.type == PunchType.IN.name }
            val outPunches = remaining.filter { it.type == PunchType.OUT.name }
            val newIn = inPunches.firstOrNull()?.punchTimeUtc
            val newOut = outPunches.lastOrNull()?.punchTimeUtc
            val newStatus = when {
                newIn != null && newOut != null -> DayStatus.COMPLETE.name
                else -> DayStatus.NO_RECORD.name
            }
            val existingSummary = daySummaryDao.getDaySummaryDirect(punch.userId, punch.dateLocal)
            if (existingSummary != null) {
                daySummaryDao.insertOrUpdate(
                    existingSummary.copy(
                        inTimeUtc = newIn,
                        outTimeUtc = newOut,
                        status = newStatus
                    )
                )
            }
        }
    }

    override suspend fun updatePunchShiftInfo(
        punchUuid: String,
        shiftId: Int?,
        shiftName: String?,
        shiftDate: String?
    ) {
        punchDao.updatePunchShiftInfo(punchUuid, shiftId, shiftName, shiftDate)
    }

    override suspend fun upsertDaySummaries(summaries: List<DaySummary>) {
        if (summaries.isEmpty()) return

        val mergedEntities = summaries.map { summary ->
            val existing = daySummaryDao.getDaySummaryDirect(summary.userId, summary.dateLocal)
            val localPunches = punchDao.getPunchesForDateDirect(summary.userId, summary.dateLocal)
                .filter { it.syncStatus != SyncStatus.REJECTED.name }
            val serverEntity = summary.toEntity()

            // If server cleared the day (e.g. supervisor deleted punches) and no unsynced local punches remain,
            // refresh local state to match server.
            val hasUnsyncedLocal = localPunches.any {
                it.syncStatus == SyncStatus.PENDING.name || it.syncStatus == SyncStatus.FAILED.name
            }
            if (serverEntity.inTimeUtc == null && serverEntity.outTimeUtc == null && !hasUnsyncedLocal) {
                punchDao.deleteSyncedSelfPunchesForDate(summary.userId, summary.dateLocal)
                return@map serverEntity
            }

            val hasLocalOutPunch = localPunches.any { it.type == "OUT" }
            val localOutTime = if (hasLocalOutPunch) {
                localPunches.lastOrNull { it.type == "OUT" }?.punchTimeUtc ?: existing?.outTimeUtc
            } else null

            if (existing != null || hasLocalOutPunch) {
                var resolvedOutTime = serverEntity.outTimeUtc ?: localOutTime

                val resolvedInTime = existing?.inTimeUtc
                    ?: localPunches.firstOrNull { it.type == "IN" }?.punchTimeUtc
                    ?: serverEntity.inTimeUtc

                // If outTime equals inTime and there is no genuine OUT punch, it is NOT a valid checkout!
                if (resolvedOutTime != null && resolvedOutTime == resolvedInTime && !hasLocalOutPunch) {
                    resolvedOutTime = null
                }

                val resolvedStatus = if (serverEntity.status == DayStatus.MISSED_PUNCH.name && resolvedOutTime == null) {
                    DayStatus.MISSED_PUNCH.name
                } else if (resolvedInTime != null && resolvedOutTime != null && resolvedOutTime != resolvedInTime) {
                    DayStatus.COMPLETE.name
                } else if (resolvedInTime != null && resolvedOutTime == null) {
                    val shift = summary.shiftType
                    val workDate = try { LocalDate.parse(summary.dateLocal) } catch (_: Exception) { LocalDate.now() }
                    if (ShiftEvaluator.isSessionExpired(shift, workDate, LocalDateTime.now())) {
                        DayStatus.MISSED_PUNCH.name
                    } else {
                        DayStatus.NO_RECORD.name
                    }
                } else {
                    serverEntity.status
                }

                DaySummaryEntity(
                    userId = summary.userId,
                    dateLocal = summary.dateLocal,
                    inTimeUtc = resolvedInTime,
                    outTimeUtc = resolvedOutTime,
                    status = resolvedStatus,
                    timeUnverified = (existing?.timeUnverified ?: false) || serverEntity.timeUnverified,
                    anchorLat = existing?.anchorLat ?: serverEntity.anchorLat,
                    anchorLng = existing?.anchorLng ?: serverEntity.anchorLng,
                    locationType = existing?.locationType ?: serverEntity.locationType
                )
            } else {
                serverEntity
            }
        }
        daySummaryDao.insertAll(mergedEntities)
    }
}
