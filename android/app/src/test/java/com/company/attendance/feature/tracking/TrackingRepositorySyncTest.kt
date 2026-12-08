package com.company.attendance.feature.tracking

import android.content.Context
import com.company.attendance.core.database.dao.TrackingDao
import com.company.attendance.core.database.entity.TrackingPointEntity
import com.company.attendance.core.database.entity.TrackingSessionEntity
import com.company.attendance.core.database.entity.TrackingStopEntity
import com.company.attendance.core.network.AttendanceApiService
import com.company.attendance.core.network.model.FinishTrackingRequestDto
import com.company.attendance.core.network.model.FinishTrackingResponseDto
import com.company.attendance.feature.tracking.repository.TrackingRepository
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.runTest
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import retrofit2.Response

class TrackingRepositorySyncTest {

    private lateinit var context: Context
    private lateinit var trackingDao: TrackingDao
    private lateinit var apiService: AttendanceApiService
    private lateinit var repository: TrackingRepository

    private val sessionId = "session-1"
    private val baseSession = TrackingSessionEntity(
        sessionId = sessionId,
        startTimeUtc = 1_000L,
        endTimeUtc = 500_000L,
        totalDistanceM = 33_500f,
        status = "COMPLETED",
        isSynced = false
    )
    private val sampleStops = listOf(
        TrackingStopEntity(
            id = "stop-1",
            sessionId = sessionId,
            latitude = 12.97,
            longitude = 77.59,
            stopName = "Client Site",
            arrivedAtUtc = 250_000L
        )
    )

    @Before
    fun setUp() {
        context = mockk(relaxed = true)
        trackingDao = mockk(relaxed = true)
        apiService = mockk()
        val tokenStorage = mockk<com.company.attendance.core.storage.TokenStorage>(relaxed = true)
        io.mockk.every { tokenStorage.canUseTracking() } returns true
        repository = TrackingRepository(context, trackingDao, apiService, tokenStorage)

        coEvery { trackingDao.getSession(sessionId) } returns baseSession
        coEvery { trackingDao.getStopsForSession(sessionId) } returns sampleStops
    }

    private fun makePoints(count: Int): List<TrackingPointEntity> {
        return (1..count).map { i ->
            TrackingPointEntity(
                id = "pt-$i",
                sessionId = sessionId,
                latitude = 12.9 + i * 0.0001,
                longitude = 77.5 + i * 0.0001,
                accuracyM = 10f,
                timestampUtc = 1_000L + i * 5_000L,
                isPausedGap = false
            )
        }
    }

    private fun successResponse(pointsSaved: Int): Response<FinishTrackingResponseDto> {
        return Response.success(
            FinishTrackingResponseDto(
                success = true,
                sessionId = sessionId,
                totalDistanceM = baseSession.totalDistanceM,
                stopsCount = sampleStops.size,
                totalPointsSaved = pointsSaved
            )
        )
    }

    @Test
    fun `zero points still makes one call and marks synced`() = runTest {
        coEvery { trackingDao.getPointsForSession(sessionId) } returns emptyList()
        val capturedPayloads = mutableListOf<FinishTrackingRequestDto>()
        coEvery { apiService.finishTrackingSession(sessionId, capture(capturedPayloads)) } returns successResponse(0)

        val result = repository.syncSession(sessionId)

        assertTrue(result.isSuccess)
        assertEquals(1, capturedPayloads.size)
        assertEquals(0, capturedPayloads[0].points.size)
        assertEquals(1, capturedPayloads[0].stops.size)
        assertEquals(500_000L, capturedPayloads[0].endTimeUtc)
        assertEquals(33_500f, capturedPayloads[0].totalDistanceM, 0.01f)
        coVerify(exactly = 1) { trackingDao.updateSession(baseSession.copy(isSynced = true)) }
    }

    @Test
    fun `1 point uploads in 1 chunk`() = runTest {
        coEvery { trackingDao.getPointsForSession(sessionId) } returns makePoints(1)
        val capturedPayloads = mutableListOf<FinishTrackingRequestDto>()
        coEvery { apiService.finishTrackingSession(sessionId, capture(capturedPayloads)) } returns successResponse(1)

        val result = repository.syncSession(sessionId)

        assertTrue(result.isSuccess)
        assertEquals(1, capturedPayloads.size)
        assertEquals(1, capturedPayloads[0].points.size)
        coVerify(exactly = 1) { trackingDao.updateSession(baseSession.copy(isSynced = true)) }
    }

    @Test
    fun `150 points uploads in 1 chunk`() = runTest {
        coEvery { trackingDao.getPointsForSession(sessionId) } returns makePoints(150)
        val capturedPayloads = mutableListOf<FinishTrackingRequestDto>()
        coEvery { apiService.finishTrackingSession(sessionId, capture(capturedPayloads)) } returns successResponse(150)

        val result = repository.syncSession(sessionId)

        assertTrue(result.isSuccess)
        assertEquals(1, capturedPayloads.size)
        assertEquals(150, capturedPayloads[0].points.size)
        coVerify(exactly = 1) { trackingDao.updateSession(baseSession.copy(isSynced = true)) }
    }

    @Test
    fun `151 points uploads in 2 chunks in chronological order`() = runTest {
        coEvery { trackingDao.getPointsForSession(sessionId) } returns makePoints(151)
        val capturedPayloads = mutableListOf<FinishTrackingRequestDto>()
        coEvery { apiService.finishTrackingSession(sessionId, capture(capturedPayloads)) } returns successResponse(150)

        val result = repository.syncSession(sessionId)

        assertTrue(result.isSuccess)
        assertEquals(2, capturedPayloads.size)
        assertEquals(150, capturedPayloads[0].points.size)
        assertEquals(1, capturedPayloads[1].points.size)
        assertEquals("pt-1", capturedPayloads[0].points.first().id)
        assertEquals("pt-150", capturedPayloads[0].points.last().id)
        assertEquals("pt-151", capturedPayloads[1].points.first().id)
        coVerify(exactly = 1) { trackingDao.updateSession(baseSession.copy(isSynced = true)) }
    }

    @Test
    fun `600 points uploads in 4 chunks with identical metadata and stops`() = runTest {
        coEvery { trackingDao.getPointsForSession(sessionId) } returns makePoints(600)
        val capturedPayloads = mutableListOf<FinishTrackingRequestDto>()
        coEvery { apiService.finishTrackingSession(sessionId, capture(capturedPayloads)) } returns successResponse(150)

        val result = repository.syncSession(sessionId)

        assertTrue(result.isSuccess)
        assertEquals(4, capturedPayloads.size)
        capturedPayloads.forEach { payload ->
            assertEquals(150, payload.points.size)
            assertEquals(500_000L, payload.endTimeUtc)
            assertEquals(33_500f, payload.totalDistanceM, 0.01f)
            assertEquals(1, payload.stops.size)
            assertEquals("stop-1", payload.stops[0].id)
        }
        coVerify(exactly = 1) { trackingDao.updateSession(baseSession.copy(isSynced = true)) }
    }

    @Test
    fun `failure on second chunk keeps session unsynced and retry re-uploads cleanly`() = runTest {
        coEvery { trackingDao.getPointsForSession(sessionId) } returns makePoints(300)
        var callCount = 0
        coEvery { apiService.finishTrackingSession(sessionId, any()) } answers {
            callCount++
            if (callCount == 2) {
                Response.error(500, "Server error".toResponseBody())
            } else {
                successResponse(150)
            }
        }

        val firstAttempt = repository.syncSession(sessionId)
        assertTrue(firstAttempt.isFailure)
        coVerify(exactly = 0) { trackingDao.updateSession(match { it.isSynced }) }

        // Retry: all 2 chunks succeed now
        val retryAttempt = repository.syncSession(sessionId)
        assertTrue(retryAttempt.isSuccess)
        assertEquals(4, callCount) // 2 calls on first attempt + 2 calls on retry
        coVerify(exactly = 1) { trackingDao.updateSession(baseSession.copy(isSynced = true)) }
    }

    @Test
    fun `concurrent syncSession calls for same session are serialized by mutex`() = runTest {
        var currentSession = baseSession
        coEvery { trackingDao.getSession(sessionId) } answers { currentSession }
        coEvery { trackingDao.updateSession(any()) } answers {
            currentSession = firstArg()
        }
        coEvery { trackingDao.getPointsForSession(sessionId) } returns makePoints(10)

        var apiCalls = 0
        coEvery { apiService.finishTrackingSession(sessionId, any()) } coAnswers {
            delay(50)
            apiCalls++
            successResponse(10)
        }

        val results = listOf(
            async { repository.syncSession(sessionId) },
            async { repository.syncSession(sessionId) }
        ).awaitAll()

        assertTrue(results.all { it.isSuccess })
        assertEquals(1, apiCalls)
        assertFalse(!currentSession.isSynced)
    }
}
