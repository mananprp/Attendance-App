package com.company.attendance.sync.worker

import android.content.Context
import androidx.work.ListenableWorker
import androidx.work.WorkerParameters
import com.company.attendance.core.database.dao.PunchDao
import com.company.attendance.core.database.dao.PunchEvidenceDao
import com.company.attendance.core.database.entity.PunchEntity
import com.company.attendance.core.network.AttendanceApiService
import com.company.attendance.core.network.model.PunchSyncResultDto
import com.company.attendance.core.network.model.SyncBatchResponseDto
import com.company.attendance.core.storage.TokenStorage
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Response

class ProxySyncRetryTest {

    @Test
    fun `classifier treats only SERVER_ERROR as retryable and absent or other codes as permanent`() {
        assertTrue(ProxySyncClassifier.isRetryableRejection("SERVER_ERROR"))
        assertFalse(ProxySyncClassifier.isRetryableRejection(null))
        assertFalse(ProxySyncClassifier.isRetryableRejection("FORBIDDEN_SITE"))
        assertFalse(ProxySyncClassifier.isRetryableRejection("LOW_SCORE"))
        assertFalse(ProxySyncClassifier.isRetryableRejection("APP_UPDATE_REQUIRED"))
    }

    private fun sampleProxyPunch(
        uuid: String = "p-1",
        siteCode: String? = "SITE_A",
        attempts: Int = 0
    ) = PunchEntity(
        punchUuid = uuid,
        userId = "EMP101",
        dateLocal = "2026-12-09",
        type = "IN",
        punchTimeUtc = 1_765_250_000_000L,
        timeSource = "NTP",
        timeUnverified = false,
        latitude = 28.5,
        longitude = 77.2,
        distanceMeters = 10f,
        matchScore = 0.7f,
        imagePath = null,
        syncStatus = "PENDING",
        syncAttempts = attempts,
        method = "SUPERVISOR",
        markedByUserId = "SUP1",
        siteCode = siteCode,
        markerDistanceMeters = 10f
    )

    @Test
    fun `worker marks permanent rejection as REJECTED without retrying and never falls back to supervisor siteCode`() = runTest {
        val context = mockk<Context>(relaxed = true)
        val params = mockk<WorkerParameters>(relaxed = true)
        val punchDao = mockk<PunchDao>(relaxed = true)
        val evidenceDao = mockk<PunchEvidenceDao>(relaxed = true)
        val apiService = mockk<AttendanceApiService>()
        val tokenStorage = mockk<TokenStorage>(relaxed = true)

        every { tokenStorage.getToken() } returns "jwt"
        every { tokenStorage.hasPermission("attendance.mark_others") } returns true
        every { tokenStorage.getSiteCode() } returns "SUP_HOME_SITE"
        coEvery { evidenceDao.countPending() } returns 0

        val noSitePunch = sampleProxyPunch(uuid = "p-no-site", siteCode = null)
        val updateReqPunch = sampleProxyPunch(uuid = "p-old-ver", siteCode = "SITE_A")
        coEvery { punchDao.getPendingProxyPunches() } returns listOf(noSitePunch, updateReqPunch)

        coEvery { apiService.syncProxyPunches(any()) } returns Response.success(
            SyncBatchResponseDto(
                batchId = "b-1",
                processedCount = 1,
                results = listOf(
                    PunchSyncResultDto(
                        punchUuid = "p-old-ver",
                        status = "REJECTED",
                        reason = "App update required",
                        code = "APP_UPDATE_REQUIRED"
                    )
                )
            )
        )

        val worker = ProxySyncWorker(context, params, punchDao, evidenceDao, apiService, tokenStorage)
        val result = worker.doWork()

        assertEquals(ListenableWorker.Result.success(), result)
        coVerify {
            punchDao.updateSyncFailure("p-no-site", "REJECTED", 1, "Missing site code on proxy punch", "INVALID_PAYLOAD")
            punchDao.updateSyncFailure("p-old-ver", "REJECTED", 1, "App update required", "APP_UPDATE_REQUIRED")
        }
        // Only the valid siteCode punch was sent (never fell back to SUP_HOME_SITE)
        coVerify(exactly = 1) {
            apiService.syncProxyPunches(match { it.items.size == 1 && it.items[0].siteCode == "SITE_A" })
        }
    }

    @Test
    fun `worker stops automatic retries once SERVER_ERROR reaches 5 attempts`() = runTest {
        val context = mockk<Context>(relaxed = true)
        val params = mockk<WorkerParameters>(relaxed = true)
        val punchDao = mockk<PunchDao>(relaxed = true)
        val evidenceDao = mockk<PunchEvidenceDao>(relaxed = true)
        val apiService = mockk<AttendanceApiService>()
        val tokenStorage = mockk<TokenStorage>(relaxed = true)

        every { tokenStorage.getToken() } returns "jwt"
        every { tokenStorage.hasPermission("attendance.mark_others") } returns true
        coEvery { evidenceDao.countPending() } returns 0
        coEvery { punchDao.getPendingProxyPunches() } returns listOf(
            sampleProxyPunch(uuid = "p-cap", siteCode = "SITE_A", attempts = 4)
        )
        coEvery { apiService.syncProxyPunches(any()) } returns Response.success(
            SyncBatchResponseDto(
                batchId = "b-2",
                processedCount = 1,
                results = listOf(
                    PunchSyncResultDto(
                        punchUuid = "p-cap",
                        status = "REJECTED",
                        reason = "Transient DB error",
                        code = "SERVER_ERROR"
                    )
                )
            )
        )

        val worker = ProxySyncWorker(context, params, punchDao, evidenceDao, apiService, tokenStorage)
        val result = worker.doWork()

        // Attempt 5 reaches MAX_PROXY_RETRY_ATTEMPTS -> stops returning Result.retry()
        assertEquals(ListenableWorker.Result.success(), result)
        coVerify {
            punchDao.updateSyncFailure("p-cap", "FAILED", 5, "Transient DB error", "SERVER_ERROR")
        }
    }
}
