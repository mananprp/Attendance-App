package com.company.attendance.sync.worker

import android.content.Context
import android.util.Log
import androidx.hilt.work.HiltWorker
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.company.attendance.BuildConfig
import com.company.attendance.core.database.dao.PunchDao
import com.company.attendance.core.database.dao.PunchEvidenceDao
import com.company.attendance.core.network.AttendanceApiService
import com.company.attendance.core.network.model.ProxySyncBatchRequestDto
import com.company.attendance.core.network.model.ProxySyncPunchItemDto
import com.company.attendance.core.storage.TokenStorage
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import java.time.Instant
import java.util.concurrent.TimeUnit

@HiltWorker
class ProxySyncWorker @AssistedInject constructor(
    @Assisted appContext: Context,
    @Assisted workerParams: WorkerParameters,
    private val punchDao: PunchDao,
    private val punchEvidenceDao: PunchEvidenceDao,
    private val apiService: AttendanceApiService,
    private val tokenStorage: TokenStorage
) : CoroutineWorker(appContext, workerParams) {

    override suspend fun doWork(): Result {
        if (tokenStorage.getToken().isNullOrBlank() || !tokenStorage.hasPermission("attendance.mark_others")) {
            return Result.success()
        }

        val pending = try {
            punchDao.getPendingProxyPunches()
        } catch (e: Exception) {
            Log.e(TAG, "Failed to query pending proxy punches", e)
            return Result.retry()
        }

        if (pending.isEmpty()) {
            if (punchEvidenceDao.countPending() > 0) {
                PunchEvidenceUploadWorker.enqueue(applicationContext)
            }
            return Result.success()
        }

        val dtoItems = pending.map { p ->
            ProxySyncPunchItemDto(
                punchUuid = p.punchUuid,
                userId = p.userId,
                targetUserId = p.userId,
                siteCode = p.siteCode ?: tokenStorage.getSiteCode(),
                dateLocal = p.dateLocal,
                type = p.type,
                punchTimeUtc = Instant.ofEpochMilli(p.punchTimeUtc).toString(),
                timeSource = p.timeSource,
                timeUnverified = p.timeUnverified,
                latitude = p.latitude,
                longitude = p.longitude,
                distanceM = p.distanceMeters,
                matchScore = p.matchScore,
                locationType = p.locationType,
                shiftType = p.shiftType,
                refUserId = p.refUserId,
                refPhotoHash = p.refPhotoHash,
                refPhotoVersion = p.refPhotoVersion,
                frameScores = p.frameScores,
                appVersion = BuildConfig.VERSION_NAME,
                matchScoreRaw = p.matchScoreRaw,
                markerLatitude = p.latitude,
                markerLongitude = p.longitude,
                markerDistanceM = p.markerDistanceMeters
            )
        }

        return try {
            val response = apiService.syncProxyPunches(ProxySyncBatchRequestDto(dtoItems))
            if (!response.isSuccessful || response.body() == null) {
                return if (response.code() in 400..499 && response.code() != 408 && response.code() != 429) {
                    Result.failure()
                } else {
                    Result.retry()
                }
            }

            val byUuid = pending.associateBy { it.punchUuid }
            val syncedUuids = mutableListOf<String>()
            var hasRetryable = false

            for (res in response.body()!!.results) {
                when (res.status.uppercase()) {
                    "ACCEPTED", "DUPLICATE" -> syncedUuids.add(res.punchUuid)
                    "REJECTED" -> {
                        val prevAttempts = byUuid[res.punchUuid]?.syncAttempts ?: 0
                        punchDao.updateSyncStatus(res.punchUuid, "FAILED", prevAttempts + 1)
                        Log.w(TAG, "Proxy punch ${res.punchUuid} rejected: ${res.reason}")
                    }
                    else -> hasRetryable = true
                }
            }

            if (syncedUuids.isNotEmpty()) {
                punchDao.markPunchesSynced(syncedUuids)
            }
            if (punchEvidenceDao.countPending() > 0) {
                PunchEvidenceUploadWorker.enqueue(applicationContext)
            }

            if (hasRetryable) Result.retry() else Result.success()
        } catch (e: Exception) {
            Log.w(TAG, "Proxy sync failed: ${e.message}")
            Result.retry()
        }
    }

    companion object {
        private const val TAG = "ProxySyncWorker"
        const val UNIQUE_WORK_NAME = "proxy_attendance_sync"

        fun enqueue(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val req = OneTimeWorkRequestBuilder<ProxySyncWorker>()
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()

            WorkManager.getInstance(context).enqueueUniqueWork(
                UNIQUE_WORK_NAME,
                ExistingWorkPolicy.KEEP,
                req
            )
        }
    }
}
