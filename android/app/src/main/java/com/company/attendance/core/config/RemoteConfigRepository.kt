package com.company.attendance.core.config

import com.company.attendance.core.database.EntityMappers.toDomain
import com.company.attendance.core.database.dao.AppConfigDao
import com.company.attendance.core.database.entity.AppConfigEntity
import com.company.attendance.core.model.AppConfig
import com.company.attendance.core.network.AttendanceApiService
import com.company.attendance.core.network.NetworkHelper
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import javax.inject.Inject
import javax.inject.Singleton

interface RemoteConfigRepository {
    fun observeConfig(): Flow<AppConfig>
    suspend fun getConfig(): AppConfig
    suspend fun fetchAndCacheConfig(): Result<AppConfig>
    fun getMinPairwiseConsistency(): Float = 0.50f
    fun getMinFrameFloorRatio(): Float = 0.75f
    fun isProxyEvidenceRequired(): Boolean = true
    fun getProxyMinDominantFaceRatio(): Float = 2.0f
}

@Singleton
class RemoteConfigRepositoryImpl @Inject constructor(
    private val apiService: AttendanceApiService,
    private val appConfigDao: AppConfigDao
) : RemoteConfigRepository {

    private val json = Json { ignoreUnknownKeys = true }
    @Volatile private var cachedMinPairwiseConsistency: Float = 0.50f
    @Volatile private var cachedMinFrameFloorRatio: Float = 0.75f
    @Volatile private var cachedProxyEvidenceRequired: Boolean = true
    @Volatile private var cachedProxyMinDominantFaceRatio: Float = 2.0f

    override fun getMinPairwiseConsistency(): Float = cachedMinPairwiseConsistency
    override fun getMinFrameFloorRatio(): Float = cachedMinFrameFloorRatio
    override fun isProxyEvidenceRequired(): Boolean = cachedProxyEvidenceRequired
    override fun getProxyMinDominantFaceRatio(): Float = cachedProxyMinDominantFaceRatio

    override fun observeConfig(): Flow<AppConfig> {
        return appConfigDao.getConfig().map { entity ->
            entity?.toDomain() ?: DEFAULT_CONFIG
        }
    }

    override suspend fun getConfig(): AppConfig {
        return appConfigDao.getConfigDirect()?.toDomain() ?: DEFAULT_CONFIG
    }

    override suspend fun fetchAndCacheConfig(): Result<AppConfig> {
        return try {
            val response = apiService.getConfig()
            val parsedResult = NetworkHelper.parseResponse(response)

            if (parsedResult.isFailure) {
                val cached = appConfigDao.getConfigDirect()?.toDomain()
                if (cached != null) {
                    return Result.success(cached)
                }
            }
            
            parsedResult.mapCatching { dto ->
                val mappedSites = dto.assignedSites?.map {
                    com.company.attendance.core.model.OfficeSite(
                        officeId = it.officeId,
                        name = it.name,
                        latitude = it.latitude,
                        longitude = it.longitude,
                        radiusMeters = it.radiusM
                    )
                } ?: emptyList()

                val mappedShifts = dto.shifts?.map {
                    com.company.attendance.core.model.SiteShiftConfig(
                        shiftId = it.shiftId,
                        siteCode = it.siteCode,
                        name = it.name,
                        startTime = it.startTime,
                        endTime = it.endTime,
                        crossesMidnight = it.crossesMidnight,
                        dutyMinutes = it.dutyMinutes,
                        otEnabled = it.otEnabled,
                        otAfterMinutes = it.otAfterMinutes,
                        earlyEntryMinutes = it.earlyEntryMinutes,
                        lateEntryMinutes = it.lateEntryMinutes,
                        checkoutGraceMinutes = it.checkoutGraceMinutes
                    )
                } ?: emptyList()

                val entity = AppConfigEntity(
                    id = 1,
                    officeLat = dto.officeLat,
                    officeLng = dto.officeLng,
                    radiusMeters = dto.radiusM,
                    timezone = dto.timezone,
                    syncWindowsJson = json.encodeToString(dto.syncWindows),
                    syncJitterMinutes = dto.syncJitterMinutes,
                    matchThreshold = dto.matchThreshold,
                    assignedSitesJson = json.encodeToString(mappedSites),
                    shiftsJson = json.encodeToString(mappedShifts),
                    minFramesPassing = dto.minFramesPassing ?: 2,
                    maxFailedAttempts = dto.maxFailedAttempts ?: 3,
                    cooldownSeconds = dto.cooldownSeconds ?: 60,
                    lastFetchedAt = System.currentTimeMillis()
                )
                appConfigDao.insertOrUpdate(entity)
                cachedMinPairwiseConsistency = dto.minPairwiseConsistency ?: 0.50f
                cachedMinFrameFloorRatio = dto.minFrameFloorRatio ?: 0.75f
                cachedProxyEvidenceRequired = dto.proxyEvidenceRequired ?: true
                cachedProxyMinDominantFaceRatio = dto.proxyMinDominantFaceRatio ?: 2.0f
                entity.toDomain()
            }
        } catch (e: Exception) {
            val cached = appConfigDao.getConfigDirect()?.toDomain()
            if (cached != null) {
                Result.success(cached)
            } else {
                Result.failure(e)
            }
        }
    }

    companion object {
        val DEFAULT_CONFIG = AppConfig(
            officeLat = 28.490293,
            officeLng = 77.060544,
            radiusMeters = 100,
            timezone = "Asia/Kolkata",
            syncWindows = listOf("16:00", "00:00"),
            syncJitterMinutes = 30,
            matchThreshold = 0.38f,
            lastFetchedAt = 0L,
            minFramesPassing = 2,
            maxFailedAttempts = 3,
            cooldownSeconds = 60
        )
    }
}
