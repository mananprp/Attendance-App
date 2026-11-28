package com.company.attendance.feature.tracking.service

import android.annotation.SuppressLint
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.location.Location
import android.location.LocationManager
import android.os.IBinder
import android.os.Looper
import android.util.Log
import com.company.attendance.core.database.dao.TrackingDao
import com.company.attendance.core.database.entity.TrackingPointEntity
import com.company.attendance.core.database.entity.TrackingSessionEntity
import com.company.attendance.feature.tracking.notification.TrackingNotificationManager
import com.company.attendance.feature.tracking.work.TrackingSyncWorker
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID
import javax.inject.Inject

@AndroidEntryPoint
class LocationTrackerService : Service() {

    @Inject
    lateinit var trackingDao: TrackingDao

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private lateinit var notificationManager: TrackingNotificationManager
    private lateinit var fusedLocationClient: FusedLocationProviderClient

    private val locationFilter = LocationFilter()

    private var activeSessionId: String? = null
    private var isPaused = false
    private var isReceiverRegistered = false
    private var midnightJob: kotlinx.coroutines.Job? = null

    private fun scheduleMidnightAutoStop() {
        midnightJob?.cancel()
        midnightJob = serviceScope.launch {
            val now = java.util.Calendar.getInstance()
            val nextMidnight = java.util.Calendar.getInstance().apply {
                add(java.util.Calendar.DAY_OF_YEAR, 1)
                set(java.util.Calendar.HOUR_OF_DAY, 0)
                set(java.util.Calendar.MINUTE, 0)
                set(java.util.Calendar.SECOND, 0)
                set(java.util.Calendar.MILLISECOND, 0)
            }
            val delayMs = nextMidnight.timeInMillis - now.timeInMillis
            if (delayMs > 0) {
                kotlinx.coroutines.delay(delayMs)
            }
            Log.i(TAG, "Midnight 12:00 AM reached: Auto-stopping tracking session.")
            stopTrackingSession()
        }
    }

    private val locationCallback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            val location = result.lastLocation ?: return
            handleNewLocation(location)
        }
    }

    private val providersChangedReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == LocationManager.PROVIDERS_CHANGED_ACTION) {
                checkGpsState()
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        notificationManager = TrackingNotificationManager(this)
        fusedLocationClient = LocationServices.getFusedLocationProviderClient(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> {
                val sessionId = intent.getStringExtra(EXTRA_SESSION_ID) ?: UUID.randomUUID().toString()
                startTracking(sessionId)
            }
            ACTION_RESUME, null -> {
                restoreAndResumeTracking()
            }
            ACTION_STOP -> {
                stopTrackingSession()
            }
        }
        return START_STICKY
    }

    private fun startTracking(sessionId: String) {
        activeSessionId = sessionId
        isPaused = false
        locationFilter.reset()

        startForeground(
            TrackingNotificationManager.NOTIFICATION_ID,
            notificationManager.buildActiveNotification("0m", "0.0 km")
        )

        serviceScope.launch {
            var session = trackingDao.getSession(sessionId)
            if (session == null) {
                session = TrackingSessionEntity(
                    sessionId = sessionId,
                    startTimeUtc = System.currentTimeMillis(),
                    status = "ACTIVE"
                )
                trackingDao.insertSession(session)
            }
        }

        registerProvidersReceiverIfNeeded()
        requestLocationUpdates(locationFilter.currentSpeedBand)
        checkGpsState()
        scheduleMidnightAutoStop()
    }

    private fun restoreAndResumeTracking() {
        startForeground(
            TrackingNotificationManager.NOTIFICATION_ID,
            notificationManager.buildActiveNotification("0m", "0.0 km")
        )

        serviceScope.launch {
            when (val outcome = TrackingSessionRestorer(trackingDao).restore()) {
                is RestoreOutcome.NoActiveSession -> {
                    Log.i(TAG, "No active tracking session found on restore; stopping service.")
                    withContext(Dispatchers.Main) {
                        stopForeground(STOP_FOREGROUND_REMOVE)
                        stopSelf()
                    }
                }
                is RestoreOutcome.Restored -> {
                    activeSessionId = outcome.session.sessionId
                    isPaused = false
                    locationFilter.reset()
                    outcome.latestPoint?.let { point ->
                        locationFilter.seedLastFix(
                            LocationFix(
                                latitude = point.latitude,
                                longitude = point.longitude,
                                accuracyM = point.accuracyM,
                                speedMps = null,
                                elapsedRealtimeNanos = 0L,
                                timestampUtc = point.timestampUtc
                            )
                        )
                    }
                    updateActiveNotification(outcome.session)

                    withContext(Dispatchers.Main) {
                        registerProvidersReceiverIfNeeded()
                        requestLocationUpdates(locationFilter.currentSpeedBand)
                        checkGpsState()
                        scheduleMidnightAutoStop()
                    }
                    Log.i(TAG, "Restored active tracking session ${outcome.session.sessionId}")
                }
            }
        }
    }

    private fun registerProvidersReceiverIfNeeded() {
        if (!isReceiverRegistered) {
            registerReceiver(
                providersChangedReceiver,
                IntentFilter(LocationManager.PROVIDERS_CHANGED_ACTION)
            )
            isReceiverRegistered = true
        }
    }

    @SuppressLint("MissingPermission")
    private fun requestLocationUpdates(speedBand: SpeedBand) {
        val (intervalMs, minIntervalMs) = when (speedBand) {
            SpeedBand.FAST -> FAST_INTERVAL_MS to FAST_MIN_INTERVAL_MS
            SpeedBand.STATIONARY_OR_SLOW -> SLOW_INTERVAL_MS to SLOW_MIN_INTERVAL_MS
        }

        val locationRequest = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, intervalMs)
            .setMinUpdateDistanceMeters(LocationFilter.MIN_MOVE_DISTANCE_M)
            .setMinUpdateIntervalMillis(minIntervalMs)
            .build()

        try {
            fusedLocationClient.requestLocationUpdates(
                locationRequest,
                locationCallback,
                Looper.getMainLooper()
            )
        } catch (e: Exception) {
            Log.e(TAG, "Failed to request location updates", e)
        }
    }

    private fun checkGpsState() {
        val locationManager = getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val isGpsEnabled = locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER) ||
            locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)

        if (!isGpsEnabled && !isPaused) {
            isPaused = true
            serviceScope.launch {
                activeSessionId?.let { sId ->
                    val session = trackingDao.getSession(sId)
                    if (session != null) {
                        trackingDao.updateSession(session.copy(status = "PAUSED"))
                    }
                }
            }
            notificationManager.notifyPaused()
        } else if (isGpsEnabled && isPaused) {
            restoreAndResumeTracking()
        }
    }

    private fun handleNewLocation(location: Location) {
        val sId = activeSessionId ?: return
        if (isPaused) return

        val nowMs = System.currentTimeMillis()
        val fix = LocationFix(
            latitude = location.latitude,
            longitude = location.longitude,
            accuracyM = if (location.hasAccuracy()) location.accuracy else null,
            speedMps = if (location.hasSpeed()) location.speed else null,
            elapsedRealtimeNanos = location.elapsedRealtimeNanos,
            timestampUtc = nowMs
        )

        when (val decision = locationFilter.evaluate(fix)) {
            is FilterDecision.Reject -> {
                Log.d(TAG, "GPS fix rejected (${decision.reason}): acc=${fix.accuracyM}")
            }
            is FilterDecision.Accept -> {
                if (decision.bandChanged) {
                    Log.i(TAG, "Speed band changed to ${decision.speedBand}; updating LocationRequest.")
                    requestLocationUpdates(decision.speedBand)
                }

                serviceScope.launch {
                    val session = trackingDao.getSession(sId) ?: return@launch
                    val updatedDist = session.totalDistanceM + decision.addedDistanceMeters

                    val point = TrackingPointEntity(
                        id = UUID.randomUUID().toString(),
                        sessionId = sId,
                        latitude = fix.latitude,
                        longitude = fix.longitude,
                        accuracyM = fix.accuracyM,
                        timestampUtc = nowMs,
                        isPausedGap = decision.isPausedGap
                    )
                    trackingDao.insertPoint(point)

                    val updatedSession = session.copy(totalDistanceM = updatedDist)
                    trackingDao.updateSession(updatedSession)

                    updateActiveNotification(updatedSession)
                }
            }
        }
    }

    private fun updateActiveNotification(session: TrackingSessionEntity) {
        val durationMins = (System.currentTimeMillis() - session.startTimeUtc) / 60000
        val durationText = if (durationMins >= 60) {
            "${durationMins / 60}h ${durationMins % 60}m"
        } else {
            "${durationMins}m"
        }

        val distanceKm = (session.totalDistanceM / 1000f)
        val distanceText = String.format("%.1f km", distanceKm)

        val notif = notificationManager.buildActiveNotification(durationText, distanceText)
        val notifManager = getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
        notifManager.notify(TrackingNotificationManager.NOTIFICATION_ID, notif)
    }

    private fun stopTrackingSession() {
        midnightJob?.cancel()
        midnightJob = null
        val sId = activeSessionId
        activeSessionId = null

        try {
            fusedLocationClient.removeLocationUpdates(locationCallback)
        } catch (_: Exception) {}

        if (isReceiverRegistered) {
            try {
                unregisterReceiver(providersChangedReceiver)
            } catch (_: Exception) {}
            isReceiverRegistered = false
        }

        Log.i(TAG, "Tracking session $sId finished. Filter stats: ${locationFilter.formatStatsSummary()}")
        locationFilter.reset()

        serviceScope.launch(NonCancellable) {
            if (sId != null) {
                val session = trackingDao.getSession(sId)
                if (session != null) {
                    val completed = if (session.status != "COMPLETED") {
                        val cs = session.copy(
                            status = "COMPLETED",
                            endTimeUtc = System.currentTimeMillis()
                        )
                        trackingDao.updateSession(cs)
                        cs
                    } else {
                        session
                    }
                    if (!completed.isSynced) {
                        TrackingSyncWorker.enqueue(applicationContext)
                    }
                }
            }
            withContext(Dispatchers.Main) {
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        serviceScope.cancel()
        if (isReceiverRegistered) {
            try {
                unregisterReceiver(providersChangedReceiver)
            } catch (_: Exception) {}
            isReceiverRegistered = false
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        private const val TAG = "LocationTrackerService"
        private const val FAST_INTERVAL_MS = 5_000L
        private const val FAST_MIN_INTERVAL_MS = 3_000L
        private const val SLOW_INTERVAL_MS = 20_000L
        private const val SLOW_MIN_INTERVAL_MS = 15_000L

        const val ACTION_START = "com.company.attendance.action.START_TRACKING"
        const val ACTION_RESUME = "com.company.attendance.action.RESUME_TRACKING"
        const val ACTION_STOP = "com.company.attendance.action.STOP_TRACKING"
        const val EXTRA_SESSION_ID = "extra_session_id"

        fun startTracking(context: Context, sessionId: String) {
            val intent = Intent(context, LocationTrackerService::class.java).apply {
                action = ACTION_START
                putExtra(EXTRA_SESSION_ID, sessionId)
            }
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun resumeTracking(context: Context) {
            val intent = Intent(context, LocationTrackerService::class.java).apply {
                action = ACTION_RESUME
            }
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun stopTracking(context: Context) {
            val intent = Intent(context, LocationTrackerService::class.java).apply {
                action = ACTION_STOP
            }
            context.startService(intent)
        }
    }
}
