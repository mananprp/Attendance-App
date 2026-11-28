package com.company.attendance.feature.tracking.service

import com.company.attendance.core.database.dao.TrackingDao
import com.company.attendance.core.database.entity.TrackingPointEntity
import com.company.attendance.core.database.entity.TrackingSessionEntity

sealed interface RestoreOutcome {
    data class Restored(
        val session: TrackingSessionEntity,
        val latestPoint: TrackingPointEntity?
    ) : RestoreOutcome

    data object NoActiveSession : RestoreOutcome
}

/**
 * Restores an active tracking session and its latest recorded point after a process kill
 * or service resume.
 */
class TrackingSessionRestorer(
    private val trackingDao: TrackingDao
) {
    suspend fun restore(): RestoreOutcome {
        val session = trackingDao.getActiveSession() ?: return RestoreOutcome.NoActiveSession
        val activeSession = if (session.status != "ACTIVE") {
            val updated = session.copy(status = "ACTIVE")
            trackingDao.updateSession(updated)
            updated
        } else {
            session
        }
        val latestPoint = trackingDao.getLatestPoint(activeSession.sessionId)
        return RestoreOutcome.Restored(session = activeSession, latestPoint = latestPoint)
    }
}
