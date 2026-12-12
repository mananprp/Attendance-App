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
import com.company.attendance.core.database.dao.PunchDao
import com.company.attendance.core.database.dao.PunchEvidenceDao
import com.company.attendance.core.interfaces.SyncScheduler
import com.company.attendance.core.model.SyncStatus
import com.company.attendance.core.network.AttendanceApiService
import com.company.attendance.core.network.PresignedUploadHelper
import com.company.attendance.core.network.model.ConfirmEvidenceFrameDto
import com.company.attendance.core.network.model.ConfirmPunchEvidenceDto
import com.company.attendance.core.network.model.EvidenceUploadFrameRequestDto
import com.company.attendance.core.network.model.RequestPunchEvidenceUrlsDto
import com.company.attendance.core.storage.TokenStorage
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import java.io.File
import java.util.concurrent.TimeUnit

@HiltWorker
class PunchEvidenceUploadWorker @AssistedInject constructor(
    @Assisted appContext: Context,
    @Assisted workerParams: WorkerParameters,
    private val punchEvidenceDao: PunchEvidenceDao,
    private val punchDao: PunchDao,
    private val apiService: AttendanceApiService,
    private val presignedUploadHelper: PresignedUploadHelper,
    private val tokenStorage: TokenStorage,
    private val syncScheduler: SyncScheduler
) : CoroutineWorker(appContext, workerParams) {

    override suspend fun doWork(): Result {
        if (tokenStorage.getToken().isNullOrBlank()) {
            return Result.success()
        }

        // If evidence capture was turned off on the server, delete local evidence files immediately
        if (!tokenStorage.isEvidenceCaptureEnabled()) {
            val allRows = punchEvidenceDao.getAll()
            for (row in allRows) {
                runCatching { File(row.filePath).delete() }
            }
            punchEvidenceDao.clearAll()
            return Result.success()
        }

        val pending = try {
            punchEvidenceDao.getPendingEvidence()
        } catch (e: Exception) {
            Log.e(TAG, "Failed to query pending punch evidence", e)
            return Result.retry()
        }

        if (pending.isEmpty()) return Result.success()

        val pendingPunches = punchDao.getAllPendingPunches().map { it.punchUuid }.toSet()
        val byPunch = pending.groupBy { it.punchId }
        var allDone = true

        for ((punchId, frames) in byPunch) {
            if (pendingPunches.contains(punchId)) {
                // Wait until the punch itself has synced to the server
                allDone = false
                continue
            }

            val validFrames = frames.filter { File(it.filePath).exists() && File(it.filePath).length() > 0L }
            if (validFrames.isEmpty()) {
                punchEvidenceDao.markPunchUploaded(punchId)
                continue
            }

            try {
                val urlReq = RequestPunchEvidenceUrlsDto(
                    frames = validFrames.map { f ->
                        EvidenceUploadFrameRequestDto(
                            frameIndex = f.frameIndex,
                            sizeBytes = File(f.filePath).length(),
                            contentType = "image/jpeg"
                        )
                    }
                )
                val urlResp = apiService.requestPunchEvidenceUploadUrls(punchId, urlReq)
                if (!urlResp.isSuccessful || urlResp.body() == null) {
                    if (urlResp.code() == 403 || urlResp.code() == 404) {
                        // Capture disabled or punch missing: clean up local files so queue doesn't stall
                        validFrames.forEach { runCatching { File(it.filePath).delete() } }
                        punchEvidenceDao.markPunchUploaded(punchId)
                    } else {
                        allDone = false
                    }
                    continue
                }

                val urlItems = urlResp.body()!!.items.associateBy { it.frameIndex }
                val confirmedFrames = mutableListOf<ConfirmEvidenceFrameDto>()
                var uploadFailed = false

                for (frame in validFrames) {
                    val item = urlItems[frame.frameIndex]
                    if (item == null) {
                        uploadFailed = true
                        break
                    }
                    val ok = presignedUploadHelper.putJpegFile(item.uploadUrl, File(frame.filePath))
                    if (!ok) {
                        uploadFailed = true
                        break
                    }
                    confirmedFrames.add(
                        ConfirmEvidenceFrameDto(
                            frameIndex = frame.frameIndex,
                            key = item.key,
                            frameScore = frame.frameScore
                        )
                    )
                }

                if (uploadFailed || confirmedFrames.isEmpty()) {
                    allDone = false
                    continue
                }

                val confirmResp = apiService.confirmPunchEvidence(
                    punchId = punchId,
                    request = ConfirmPunchEvidenceDto(frames = confirmedFrames)
                )
                if (confirmResp.isSuccessful) {
                    punchEvidenceDao.markPunchUploaded(punchId)
                    validFrames.forEach { runCatching { File(it.filePath).delete() } }
                } else {
                    allDone = false
                }
            } catch (e: Exception) {
                Log.w(TAG, "Error uploading punch evidence for $punchId: ${e.message}")
                allDone = false
            }
        }

        runCatching { syncScheduler.refreshPendingCount() }

        return if (allDone) Result.success() else Result.retry()
    }

    companion object {
        private const val TAG = "PunchEvidenceWorker"
        const val UNIQUE_WORK_NAME = "punch_evidence_upload"

        fun enqueue(context: Context, replace: Boolean = false) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val req = OneTimeWorkRequestBuilder<PunchEvidenceUploadWorker>()
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()

            WorkManager.getInstance(context).enqueueUniqueWork(
                UNIQUE_WORK_NAME,
                if (replace) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP,
                req
            )
        }
    }
}
