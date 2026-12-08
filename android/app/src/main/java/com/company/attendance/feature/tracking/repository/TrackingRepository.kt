package com.company.attendance.feature.tracking.repository

import android.annotation.SuppressLint
import android.content.Context
import android.location.Location
import android.net.Uri
import com.company.attendance.core.util.ImageStorageUtils
import com.company.attendance.feature.tracking.work.StopPhotoUploadWorker
import com.company.attendance.core.database.dao.TrackingDao
import com.company.attendance.core.database.entity.TrackingPointEntity
import com.company.attendance.core.database.entity.TrackingSessionEntity
import com.company.attendance.core.database.entity.TrackingStopEntity
import com.company.attendance.core.network.AttendanceApiService
import com.company.attendance.core.network.model.FinishTrackingRequestDto
import com.company.attendance.core.network.model.NetworkTrackingPointDto
import com.company.attendance.core.network.model.NetworkTrackingStopDto
import com.company.attendance.core.network.model.StartTrackingRequestDto
import com.company.attendance.core.storage.TokenStorage
import com.company.attendance.feature.tracking.service.LocationTrackerService
import com.company.attendance.feature.tracking.work.TrackingSyncWorker
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.Tasks
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.IOException
import java.time.Instant
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton

data class TrackingTripSummary(
    val sessionId: String,
    val startTimeUtc: Long,
    val endTimeUtc: Long,
    val totalDistanceM: Float,
    val points: List<TrackingPointEntity>,
    val stops: List<TrackingStopEntity>,
    val isSynced: Boolean = false
)

@Singleton
class TrackingRepository @Inject constructor(
    @ApplicationContext private val context: Context,
    private val trackingDao: TrackingDao,
    private val apiService: AttendanceApiService,
    private val tokenStorage: TokenStorage
) {
    private val sessionMutexes = ConcurrentHashMap<String, Mutex>()

    private fun mutexFor(sessionId: String): Mutex {
        return sessionMutexes.computeIfAbsent(sessionId) { Mutex() }
    }
    fun observeActiveSession(): Flow<TrackingSessionEntity?> {
        return trackingDao.observeActiveSession()
    }

    fun observeStopsForSession(sessionId: String): Flow<List<TrackingStopEntity>> {
        return trackingDao.observeStopsForSession(sessionId)
    }

    suspend fun getActiveSession(): TrackingSessionEntity? {
        return withContext(Dispatchers.IO) {
            trackingDao.getActiveSession()
        }
    }

    suspend fun startTracking(): String {
        if (!tokenStorage.canUseTracking()) {
            return ""
        }
        return withContext(Dispatchers.IO) {
            val sessionId = UUID.randomUUID().toString()
            val startTime = System.currentTimeMillis()

            val session = TrackingSessionEntity(
                sessionId = sessionId,
                startTimeUtc = startTime,
                status = "ACTIVE"
            )
            trackingDao.insertSession(session)

            // Notify backend asynchronously
            try {
                apiService.startTrackingSession(StartTrackingRequestDto(sessionId, startTime))
            } catch (_: Exception) {}

            LocationTrackerService.startTracking(context, sessionId)
            sessionId
        }
    }

    @SuppressLint("MissingPermission")
    suspend fun addStop(stopName: String, photoUri: Uri? = null): Boolean {
        return withContext(Dispatchers.IO) {
            val session = trackingDao.getActiveSession() ?: return@withContext false
            val fusedClient = LocationServices.getFusedLocationProviderClient(context)

            var loc: Location? = null
            try {
                loc = Tasks.await(
                    fusedClient.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, null),
                    5,
                    TimeUnit.SECONDS
                )
            } catch (_: Exception) {}

            if (loc == null) {
                try {
                    loc = Tasks.await(fusedClient.lastLocation, 3, TimeUnit.SECONDS)
                } catch (_: Exception) {}
            }

            val lat = loc?.latitude ?: 0.0
            val lng = loc?.longitude ?: 0.0
            val stopId = UUID.randomUUID().toString()
            val photoFile = photoUri?.let {
                ImageStorageUtils.compressAndStripExifForStopPhoto(context, it, stopId)
            }

            val stop = TrackingStopEntity(
                id = stopId,
                sessionId = session.sessionId,
                latitude = lat,
                longitude = lng,
                stopName = stopName.ifBlank { "Site Stop" },
                arrivedAtUtc = System.currentTimeMillis(),
                photoPath = photoFile?.absolutePath,
                photoUploaded = false
            )
            trackingDao.insertStop(stop)
            true
        }
    }

    fun observeUnsyncedCompletedSessions(): Flow<List<TrackingSessionEntity>> {
        return trackingDao.observeUnsyncedCompletedSessions()
    }

    fun observeCompletedSessions(): Flow<List<TrackingSessionEntity>> {
        return trackingDao.observeCompletedSessions()
    }

    suspend fun stopTracking(): TrackingTripSummary? {
        return withContext(Dispatchers.IO) {
            val session = trackingDao.getActiveSession() ?: return@withContext null
            val endTime = System.currentTimeMillis()

            // Save COMPLETED status to local database immediately
            val completedSession = session.copy(
                status = "COMPLETED",
                endTimeUtc = endTime,
                isSynced = false
            )
            trackingDao.updateSession(completedSession)

            LocationTrackerService.stopTracking(context)

            val points = trackingDao.getPointsForSession(session.sessionId)
            val stops = trackingDao.getStopsForSession(session.sessionId)

            TrackingTripSummary(
                sessionId = session.sessionId,
                startTimeUtc = session.startTimeUtc,
                endTimeUtc = endTime,
                totalDistanceM = session.totalDistanceM,
                points = points,
                stops = stops
            )
        }
    }

    suspend fun syncSession(sessionId: String): Result<Unit> {
        return withContext(Dispatchers.IO) {
            mutexFor(sessionId).withLock {
                try {
                    val session = trackingDao.getSession(sessionId)
                        ?: return@withContext Result.failure(IllegalStateException("Session $sessionId not found"))

                    if (session.isSynced) {
                        return@withContext Result.success(Unit)
                    }

                    val points = trackingDao.getPointsForSession(sessionId)
                    val stops = trackingDao.getStopsForSession(sessionId)
                    val endTimeUtc = session.endTimeUtc ?: System.currentTimeMillis()

                    val networkStops = stops.map {
                        NetworkTrackingStopDto(
                            id = it.id,
                            latitude = it.latitude,
                            longitude = it.longitude,
                            stopName = it.stopName,
                            arrivedAtUtc = it.arrivedAtUtc
                        )
                    }

                    val pointChunks: List<List<TrackingPointEntity>> = if (points.isEmpty()) {
                        listOf(emptyList())
                    } else {
                        points.chunked(MAX_POINTS_PER_CHUNK)
                    }

                    for (chunk in pointChunks) {
                        val payload = FinishTrackingRequestDto(
                            endTimeUtc = endTimeUtc,
                            totalDistanceM = session.totalDistanceM,
                            points = chunk.map {
                                NetworkTrackingPointDto(
                                    id = it.id,
                                    latitude = it.latitude,
                                    longitude = it.longitude,
                                    accuracyM = it.accuracyM,
                                    recordedAtUtc = it.timestampUtc,
                                    isPausedGap = it.isPausedGap
                                )
                            },
                            stops = networkStops
                        )

                        val response = apiService.finishTrackingSession(sessionId, payload)
                        if (!response.isSuccessful) {
                            return@withContext Result.failure(
                                IOException("Server returned HTTP ${response.code()}: ${response.message()}")
                            )
                        }
                    }

                    trackingDao.updateSession(session.copy(isSynced = true))
                    if (trackingDao.countPendingStopPhotos() > 0 && tokenStorage.canUseTracking()) {
                        StopPhotoUploadWorker.enqueue(context)
                    }
                    Result.success(Unit)
                } catch (e: Exception) {
                    Result.failure(e)
                }
            }
        }
    }

    fun scheduleRetrySync() {
        if (!tokenStorage.canUseTracking()) return
        TrackingSyncWorker.enqueue(context)
    }

    fun resumeTracking() {
        if (!tokenStorage.canUseTracking()) return
        LocationTrackerService.resumeTracking(context)
    }

    suspend fun syncDownCompletedSessions() {
        withContext(Dispatchers.IO) {
            try {
                val response = apiService.getMyTrackingSessions()
                if (!response.isSuccessful) return@withContext
                val serverSessions = response.body() ?: return@withContext

                for (remote in serverSessions) {
                    if (!remote.status.equals("COMPLETED", ignoreCase = true)) continue
                    val local = trackingDao.getSession(remote.id)
                    if (local != null && !local.isSynced) {
                        // Never overwrite an unsynced local session
                        continue
                    }
                    val startMs = parseIsoToEpochMs(remote.startTimeUtc) ?: continue
                    val endMs = remote.endTimeUtc?.let { parseIsoToEpochMs(it) }
                    trackingDao.insertSession(
                        TrackingSessionEntity(
                            sessionId = remote.id,
                            startTimeUtc = startMs,
                            endTimeUtc = endMs,
                            totalDistanceM = remote.totalDistanceM,
                            status = "COMPLETED",
                            isSynced = true
                        )
                    )
                }
            } catch (_: Exception) {}
        }
    }

    suspend fun getTripSummary(sessionId: String): TrackingTripSummary? {
        return withContext(Dispatchers.IO) {
            val session = trackingDao.getSession(sessionId) ?: return@withContext null
            var points = trackingDao.getPointsForSession(sessionId)
            var stops = trackingDao.getStopsForSession(sessionId)

            if (session.isSynced && points.isEmpty()) {
                try {
                    val response = apiService.getTrackingSessionDetails(sessionId)
                    if (response.isSuccessful) {
                        val details = response.body()
                        if (details != null) {
                            details.points.forEach { pt ->
                                val ts = parseIsoToEpochMs(pt.recordedAtUtc) ?: return@forEach
                                trackingDao.insertPoint(
                                    TrackingPointEntity(
                                        id = pt.id,
                                        sessionId = sessionId,
                                        latitude = pt.latitude,
                                        longitude = pt.longitude,
                                        accuracyM = pt.accuracyM,
                                        timestampUtc = ts,
                                        isPausedGap = pt.isPausedGap
                                    )
                                )
                            }
                            details.stops.forEach { st ->
                                val arrived = parseIsoToEpochMs(st.arrivedAtUtc) ?: return@forEach
                                trackingDao.insertStop(
                                    TrackingStopEntity(
                                        id = st.id,
                                        sessionId = sessionId,
                                        latitude = st.latitude,
                                        longitude = st.longitude,
                                        stopName = st.stopName,
                                        arrivedAtUtc = arrived
                                    )
                                )
                            }
                            points = trackingDao.getPointsForSession(sessionId)
                            stops = trackingDao.getStopsForSession(sessionId)
                        }
                    }
                } catch (_: Exception) {}
            }

            TrackingTripSummary(
                sessionId = session.sessionId,
                startTimeUtc = session.startTimeUtc,
                endTimeUtc = session.endTimeUtc ?: System.currentTimeMillis(),
                totalDistanceM = session.totalDistanceM,
                points = points,
                stops = stops,
                isSynced = session.isSynced
            )
        }
    }

    private fun parseIsoToEpochMs(iso: String): Long? {
        return runCatching { Instant.parse(iso).toEpochMilli() }.getOrNull()
    }

    companion object {
        const val MAX_POINTS_PER_CHUNK = 150
    }
}
