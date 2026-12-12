package com.company.attendance.sync.worker

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.company.attendance.core.storage.TokenStorage
import com.company.attendance.feature.proxy.ProxyRosterCacheRepository
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import java.util.concurrent.TimeUnit

@HiltWorker
class ProxyRosterSyncWorker @AssistedInject constructor(
    @Assisted appContext: Context,
    @Assisted workerParams: WorkerParameters,
    private val proxyRosterCacheRepository: ProxyRosterCacheRepository,
    private val tokenStorage: TokenStorage
) : CoroutineWorker(appContext, workerParams) {

    override suspend fun doWork(): Result {
        if (tokenStorage.getToken().isNullOrBlank() || !tokenStorage.hasPermission("attendance.mark_others")) {
            return Result.success()
        }
        val res = proxyRosterCacheRepository.syncAllAccessibleSites()
        return if (res.isSuccess) Result.success() else Result.retry()
    }

    companion object {
        private const val ONE_TIME_WORK_NAME = "proxy_roster_one_time_sync"
        private const val PERIODIC_WORK_NAME = "proxy_roster_periodic_sync"

        fun enqueueOneTime(context: Context) {
            val request = OneTimeWorkRequestBuilder<ProxyRosterSyncWorker>()
                .setConstraints(
                    Constraints.Builder()
                        .setRequiredNetworkType(NetworkType.CONNECTED)
                        .build()
                )
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(
                ONE_TIME_WORK_NAME,
                ExistingWorkPolicy.REPLACE,
                request
            )
        }

        fun schedulePeriodic(context: Context) {
            val request = PeriodicWorkRequestBuilder<ProxyRosterSyncWorker>(6, TimeUnit.HOURS)
                .setConstraints(
                    Constraints.Builder()
                        .setRequiredNetworkType(NetworkType.CONNECTED)
                        .build()
                )
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                PERIODIC_WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                request
            )
        }

        fun cancel(context: Context) {
            runCatching {
                val wm = WorkManager.getInstance(context)
                wm.cancelUniqueWork(ONE_TIME_WORK_NAME)
                wm.cancelUniqueWork(PERIODIC_WORK_NAME)
            }
        }
    }
}
