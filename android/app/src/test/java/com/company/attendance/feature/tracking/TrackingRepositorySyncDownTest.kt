package com.company.attendance.feature.tracking

import android.content.Context
import com.company.attendance.core.database.dao.TrackingDao
import com.company.attendance.core.database.entity.TrackingPointEntity
import com.company.attendance.core.database.entity.TrackingSessionEntity
import com.company.attendance.core.network.AttendanceApiService
import com.company.attendance.core.network.model.ServerTrackingPointDto
import com.company.attendance.core.network.model.ServerTrackingSessionDetailsDto
import com.company.attendance.core.network.model.ServerTrackingSessionDto
import com.company.attendance.core.network.model.ServerTrackingStopDto
import com.company.attendance.feature.tracking.repository.TrackingRepository
import com.company.attendance.feature.tracking.ui.buildRouteSegments
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Before
import org.junit.Test
import retrofit2.Response

class TrackingRepositorySyncDownTest {

    private lateinit var context: Context
    private lateinit var trackingDao: TrackingDao
    private lateinit var apiService: AttendanceApiService
    private lateinit var repository: TrackingRepository

    @Before
    fun setUp() {
        context = mockk(relaxed = true)
        trackingDao = mockk(relaxed = true)
        apiService = mockk()
        val tokenStorage = mockk<com.company.attendance.core.storage.TokenStorage>(relaxed = true)
        io.mockk.every { tokenStorage.canUseTracking() } returns true
        repository = TrackingRepository(context, trackingDao, apiService, tokenStorage)
    }

    @Test
    fun `syncDownCompletedSessions inserts synced server sessions and preserves unsynced local sessions`() = runTest {
        val remoteSessions = listOf(
            ServerTrackingSessionDto(
                id = "remote-1",
                startTimeUtc = "2026-11-28T10:00:00.000Z",
                endTimeUtc = "2026-11-28T11:00:00.000Z",
                totalDistanceM = 12_500f,
                status = "COMPLETED"
            ),
            ServerTrackingSessionDto(
                id = "local-unsynced",
                startTimeUtc = "2026-11-28T12:00:00.000Z",
                endTimeUtc = "2026-11-28T12:30:00.000Z",
                totalDistanceM = 3_000f,
                status = "COMPLETED"
            )
        )
        coEvery { apiService.getMyTrackingSessions() } returns Response.success(remoteSessions)
        coEvery { trackingDao.getSession("remote-1") } returns null
        coEvery { trackingDao.getSession("local-unsynced") } returns TrackingSessionEntity(
            sessionId = "local-unsynced",
            startTimeUtc = 1000L,
            endTimeUtc = 2000L,
            totalDistanceM = 3_000f,
            status = "COMPLETED",
            isSynced = false
        )

        repository.syncDownCompletedSessions()

        coVerify(exactly = 1) {
            trackingDao.insertSession(match { it.sessionId == "remote-1" && it.isSynced && it.totalDistanceM == 12_500f })
        }
        coVerify(exactly = 0) {
            trackingDao.insertSession(match { it.sessionId == "local-unsynced" })
        }
    }

    @Test
    fun `getTripSummary fetches details from server when synced session has no local points`() = runTest {
        val sessionId = "remote-1"
        val syncedSession = TrackingSessionEntity(
            sessionId = sessionId,
            startTimeUtc = 1_000L,
            endTimeUtc = 2_000L,
            totalDistanceM = 5_000f,
            status = "COMPLETED",
            isSynced = true
        )
        val cachedPoint = TrackingPointEntity(
            id = "pt-1",
            sessionId = sessionId,
            latitude = 12.97,
            longitude = 77.59,
            accuracyM = 10f,
            timestampUtc = 1_500L
        )

        coEvery { trackingDao.getSession(sessionId) } returns syncedSession
        coEvery { trackingDao.getPointsForSession(sessionId) } returnsMany listOf(emptyList(), listOf(cachedPoint))
        coEvery { trackingDao.getStopsForSession(sessionId) } returns emptyList()
        coEvery { apiService.getTrackingSessionDetails(sessionId) } returns Response.success(
            ServerTrackingSessionDetailsDto(
                id = sessionId,
                startTimeUtc = "2026-11-28T10:00:00.000Z",
                endTimeUtc = "2026-11-28T11:00:00.000Z",
                totalDistanceM = 5_000f,
                status = "COMPLETED",
                points = listOf(
                    ServerTrackingPointDto(
                        id = "pt-1",
                        sessionId = sessionId,
                        latitude = 12.97,
                        longitude = 77.59,
                        accuracyM = 10f,
                        recordedAtUtc = "2026-11-28T10:05:00.000Z",
                        isPausedGap = false
                    )
                ),
                stops = listOf(
                    ServerTrackingStopDto(
                        id = "st-1",
                        sessionId = sessionId,
                        latitude = 12.97,
                        longitude = 77.59,
                        stopName = "Site A",
                        arrivedAtUtc = "2026-11-28T10:30:00.000Z"
                    )
                )
            )
        )

        val summary = repository.getTripSummary(sessionId)

        assertNotNull(summary)
        assertEquals(1, summary!!.points.size)
        coVerify(exactly = 1) { trackingDao.insertPoint(match { it.id == "pt-1" }) }
        coVerify(exactly = 1) { trackingDao.insertStop(match { it.id == "st-1" && it.stopName == "Site A" }) }
    }

    @Test
    fun `buildRouteSegments splits route at isPausedGap points`() {
        val points = listOf(
            TrackingPointEntity("1", "s", 12.9, 77.5, 10f, 1000L, isPausedGap = false),
            TrackingPointEntity("2", "s", 12.91, 77.51, 10f, 2000L, isPausedGap = false),
            TrackingPointEntity("3", "s", 12.95, 77.55, 10f, 200000L, isPausedGap = true),
            TrackingPointEntity("4", "s", 12.96, 77.56, 10f, 205000L, isPausedGap = false)
        )

        val segments = buildRouteSegments(points)

        assertEquals(2, segments.size)
        assertEquals(listOf("1", "2"), segments[0].map { it.id })
        assertEquals(listOf("3", "4"), segments[1].map { it.id })
    }
}
