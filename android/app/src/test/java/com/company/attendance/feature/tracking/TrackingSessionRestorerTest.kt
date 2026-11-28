package com.company.attendance.feature.tracking

import com.company.attendance.core.database.dao.TrackingDao
import com.company.attendance.core.database.entity.TrackingPointEntity
import com.company.attendance.core.database.entity.TrackingSessionEntity
import com.company.attendance.feature.tracking.service.RestoreOutcome
import com.company.attendance.feature.tracking.service.TrackingSessionRestorer
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class TrackingSessionRestorerTest {

    private lateinit var trackingDao: TrackingDao
    private lateinit var restorer: TrackingSessionRestorer

    @Before
    fun setUp() {
        trackingDao = mockk(relaxed = true)
        restorer = TrackingSessionRestorer(trackingDao)
    }

    @Test
    fun `restore returns NoActiveSession when no active session exists`() = runTest {
        coEvery { trackingDao.getActiveSession() } returns null

        val outcome = restorer.restore()

        assertTrue(outcome is RestoreOutcome.NoActiveSession)
        coVerify(exactly = 0) { trackingDao.getLatestPoint(any()) }
    }

    @Test
    fun `restore returns active session and latest point`() = runTest {
        val activeSession = TrackingSessionEntity(
            sessionId = "s-active",
            startTimeUtc = 1_000L,
            status = "ACTIVE"
        )
        val latestPoint = TrackingPointEntity(
            id = "pt-last",
            sessionId = "s-active",
            latitude = 12.97,
            longitude = 77.59,
            accuracyM = 12f,
            timestampUtc = 50_000L
        )
        coEvery { trackingDao.getActiveSession() } returns activeSession
        coEvery { trackingDao.getLatestPoint("s-active") } returns latestPoint

        val outcome = restorer.restore()

        assertTrue(outcome is RestoreOutcome.Restored)
        outcome as RestoreOutcome.Restored
        assertEquals(activeSession, outcome.session)
        assertEquals(latestPoint, outcome.latestPoint)
        coVerify(exactly = 0) { trackingDao.updateSession(any()) }
    }

    @Test
    fun `restore updates PAUSED session back to ACTIVE`() = runTest {
        val pausedSession = TrackingSessionEntity(
            sessionId = "s-paused",
            startTimeUtc = 1_000L,
            status = "PAUSED"
        )
        coEvery { trackingDao.getActiveSession() } returns pausedSession
        coEvery { trackingDao.getLatestPoint("s-paused") } returns null

        val outcome = restorer.restore()

        assertTrue(outcome is RestoreOutcome.Restored)
        outcome as RestoreOutcome.Restored
        assertEquals("ACTIVE", outcome.session.status)
        coVerify(exactly = 1) { trackingDao.updateSession(pausedSession.copy(status = "ACTIVE")) }
    }
}
