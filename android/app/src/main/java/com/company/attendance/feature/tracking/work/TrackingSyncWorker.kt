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
import com.company.attendance.feature.tracking.repository.TrackingRepository
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import java.util.concurrent.TimeUnit

@HiltWorker
class TrackingSyncWorker @AssistedInject constructor(
    @Assisted appContext: Context,
    @Assisted workerParams: WorkerParameters,
    private val trackingDao: TrackingDao,
    private val trackingRepository: TrackingRepository
) : CoroutineWorker(appContext, workerParams) {

    override suspend fun doWork(): Result {
        val unsyncedSessions = try {
            trackingDao.getUnsyncedCompletedSessions()
        } catch (e: Exception) {
            Log.e(TAG, "Failed to query unsynced tracking sessions", e)
            return Result.retry()
        }

        if (unsyncedSessions.isEmpty()) {
            Log.d(TAG, "No unsynced completed tracking sessions.")
            return Result.success()
        }

        Log.i(TAG, "Retrying upload for ${unsyncedSessions.size} unsynced tracking session(s).")
        var allSucceeded = true
        for (session in unsyncedSessions) {
            val result = trackingRepository.syncSession(session.sessionId)
            if (result.isFailure) {
                Log.w(TAG, "Failed to sync tracking session ${session.sessionId}: ${result.exceptionOrNull()?.message}")
                allSucceeded = false
            }
        }

        return if (allSucceeded) Result.success() else Result.retry()
    }

    companion object {
        private const val TAG = "TrackingSyncWorker"
        const val UNIQUE_WORK_NAME = "tracking_session_sync"

        fun enqueue(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val request = OneTimeWorkRequestBuilder<TrackingSyncWorker>()
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()

            WorkManager.getInstance(context).enqueueUniqueWork(
                UNIQUE_WORK_NAME,
                ExistingWorkPolicy.APPEND_OR_REPLACE,
                request
            )
        }
    }
}
