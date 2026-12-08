package com.company.attendance.feature.tracking.work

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
import com.company.attendance.core.database.dao.TrackingDao
import com.company.attendance.core.network.AttendanceApiService
import com.company.attendance.core.network.PresignedUploadHelper
import com.company.attendance.core.network.model.ConfirmStopPhotoDto
import com.company.attendance.core.network.model.RequestStopPhotoUrlDto
import com.company.attendance.core.storage.TokenStorage
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import java.io.File
import java.util.concurrent.TimeUnit

@HiltWorker
class StopPhotoUploadWorker @AssistedInject constructor(
    @Assisted appContext: Context,
    @Assisted workerParams: WorkerParameters,
    private val trackingDao: TrackingDao,
    private val apiService: AttendanceApiService,
    private val presignedUploadHelper: PresignedUploadHelper,
    private val tokenStorage: TokenStorage
) : CoroutineWorker(appContext, workerParams) {

    override suspend fun doWork(): Result {
        if (!tokenStorage.canUseTracking() || tokenStorage.getToken().isNullOrBlank()) {
            return Result.success()
        }

        val pendingStops = try {
            trackingDao.getPendingStopPhotos()
        } catch (e: Exception) {
            Log.e(TAG, "Failed to query pending stop photos", e)
            return Result.retry()
        }

        if (pendingStops.isEmpty()) return Result.success()

        var allDone = true
        for (stop in pendingStops) {
            val session = trackingDao.getSession(stop.sessionId)
            if (session == null || !session.isSynced) {
                // Wait until parent trip session has synced to the server
                allDone = false
                continue
            }

            val path = stop.photoPath ?: continue
            val file = File(path)
            if (!file.exists() || file.length() <= 0L) {
                trackingDao.markStopPhotoUploaded(stop.id)
                continue
            }

            try {
                val urlResp = apiService.requestStopPhotoUploadUrl(
                    stopId = stop.id,
                    request = RequestStopPhotoUrlDto(sizeBytes = file.length(), contentType = "image/jpeg")
                )
                if (!urlResp.isSuccessful || urlResp.body() == null) {
                    if (urlResp.code() == 403 || urlResp.code() == 404) {
                        // Non-retryable
                        continue
                    }
                    allDone = false
                    continue
                }
                val urlData = urlResp.body()!!
                val uploaded = presignedUploadHelper.putJpegFile(urlData.uploadUrl, file)
                if (!uploaded) {
                    allDone = false
                    continue
                }

                val confirmResp = apiService.confirmStopPhoto(
                    stopId = stop.id,
                    request = ConfirmStopPhotoDto(key = urlData.key)
                )
                if (confirmResp.isSuccessful) {
                    trackingDao.markStopPhotoUploaded(stop.id)
                    file.delete()
                } else {
                    allDone = false
                }
            } catch (e: Exception) {
                Log.w(TAG, "Error uploading stop photo ${stop.id}: ${e.message}")
                allDone = false
            }
        }

        return if (allDone) Result.success() else Result.retry()
    }

    companion object {
        private const val TAG = "StopPhotoUploadWorker"
        const val UNIQUE_WORK_NAME = "tracking_stop_photo_upload"

        fun enqueue(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val req = OneTimeWorkRequestBuilder<StopPhotoUploadWorker>()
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
