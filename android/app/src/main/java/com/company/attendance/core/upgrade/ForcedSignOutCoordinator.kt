package com.company.attendance.core.upgrade

import android.content.Context
import androidx.room.withTransaction
import androidx.work.WorkManager
import com.company.attendance.core.database.AppDatabase
import com.company.attendance.core.database.dao.DaySummaryDao
import com.company.attendance.core.database.dao.PunchDao
import com.company.attendance.core.database.dao.PunchEvidenceDao
import com.company.attendance.core.database.dao.TrackingDao
import com.company.attendance.core.database.dao.UserLocalDao
import com.company.attendance.core.interfaces.SyncScheduler
import com.company.attendance.core.network.AttendanceApiService
import com.company.attendance.core.network.PresignedUploadHelper
import com.company.attendance.core.network.model.ConfirmEvidenceFrameDto
import com.company.attendance.core.network.model.ConfirmPunchEvidenceDto
import com.company.attendance.core.network.model.ConfirmStopPhotoDto
import com.company.attendance.core.network.model.EvidenceUploadFrameRequestDto
import com.company.attendance.core.network.model.RequestPunchEvidenceUrlsDto
import com.company.attendance.core.network.model.RequestStopPhotoUrlDto
import com.company.attendance.core.storage.TokenStorage
import com.company.attendance.core.util.ImageStorageUtils
import com.company.attendance.face.reference.FaceReferenceManager
import com.company.attendance.feature.tracking.repository.TrackingRepository
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import java.io.File
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class ForcedSignOutCoordinator @Inject constructor(
    @ApplicationContext private val context: Context,
    private val tokenStorage: TokenStorage,
    private val appDatabase: AppDatabase,
    private val userLocalDao: UserLocalDao,
    private val punchDao: PunchDao,
    private val daySummaryDao: DaySummaryDao,
    private val trackingDao: TrackingDao,
    private val punchEvidenceDao: PunchEvidenceDao,
    private val syncScheduler: SyncScheduler,
    private val trackingRepository: TrackingRepository,
    private val apiService: AttendanceApiService,
    private val presignedUploadHelper: PresignedUploadHelper,
    private val faceReferenceManager: FaceReferenceManager,
    private val okHttpClient: OkHttpClient,
    private val workManager: WorkManager
) {
    private val mutex = Mutex()

    // Stored in separate SharedPreferences so it survives TokenStorage.clearSession()
    private val lifecyclePrefs by lazy {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    }

    val prefsStore: LifecyclePrefsStore = object : LifecyclePrefsStore {
        override fun getLastRunVersionCode(): Int? {
            return if (lifecyclePrefs.contains(KEY_LAST_RUN_VERSION_CODE)) {
                lifecyclePrefs.getInt(KEY_LAST_RUN_VERSION_CODE, -1).takeIf { it >= 0 }
            } else {
                null
            }
        }

        override fun setLastRunVersionCode(versionCode: Int) {
            lifecyclePrefs.edit().putInt(KEY_LAST_RUN_VERSION_CODE, versionCode).commit()
        }

        override fun isPendingForcedSignOut(): Boolean =
            lifecyclePrefs.getBoolean(KEY_PENDING_FORCED_SIGNOUT, false)

        override fun setPendingForcedSignOut(pending: Boolean) {
            lifecyclePrefs.edit().putBoolean(KEY_PENDING_FORCED_SIGNOUT, pending).commit()
        }

        override fun getForcedSignOutMessage(): String? =
            lifecyclePrefs.getString(KEY_FORCED_SIGNOUT_MESSAGE, null)

        override fun setForcedSignOutMessage(message: String?) {
            lifecyclePrefs.edit().apply {
                if (message == null) remove(KEY_FORCED_SIGNOUT_MESSAGE)
                else putString(KEY_FORCED_SIGNOUT_MESSAGE, message)
                commit()
            }
        }
    }

    private val syncDelegate = object : PendingDataSyncDelegate {
        override fun hasSession(): Boolean = !tokenStorage.getToken().isNullOrBlank()

        override suspend fun countRemainingUnsynced(): Int = withContext(Dispatchers.IO) {
            val punches = punchDao.countAllPendingIncludingProxy()
            val sessions = trackingDao.getUnsyncedCompletedSessions().size
            val stopPhotos = trackingDao.countPendingStopPhotos()
            val evidence = punchEvidenceDao.countPending()
            punches + sessions + stopPhotos + evidence
        }

        override suspend fun syncAllPendingData() {
            withContext(Dispatchers.IO) {
                // 1. Sync pending self & proxy punches
                runCatching { syncScheduler.triggerSyncNow() }
                val pendingProxy = runCatching { punchDao.getPendingProxyPunches() }.getOrDefault(emptyList())
                    .filter { !it.siteCode.isNullOrBlank() }
                if (pendingProxy.isNotEmpty() && tokenStorage.hasPermission("attendance.mark_others")) {
                    runCatching {
                        val dtoItems = pendingProxy.map { p ->
                            com.company.attendance.core.network.model.ProxySyncPunchItemDto(
                                punchUuid = p.punchUuid,
                                userId = p.userId,
                                targetUserId = p.userId,
                                siteCode = p.siteCode!!,
                                dateLocal = p.dateLocal,
                                type = p.type,
                                punchTimeUtc = java.time.Instant.ofEpochMilli(p.punchTimeUtc).toString(),
                                timeSource = p.timeSource,
                                timeUnverified = p.timeUnverified,
                                latitude = p.latitude,
                                longitude = p.longitude,
                                distanceM = p.distanceMeters,
                                matchScore = p.matchScore,
                                locationType = p.locationType,
                                shiftType = p.shiftType,
                                refUserId = p.refUserId,
                                refPhotoHash = p.refPhotoHash,
                                refPhotoVersion = p.refPhotoVersion,
                                frameScores = p.frameScores,
                                appVersion = com.company.attendance.BuildConfig.VERSION_NAME,
                                matchScoreRaw = p.matchScoreRaw,
                                markerLatitude = p.latitude,
                                markerLongitude = p.longitude,
                                markerDistanceM = p.markerDistanceMeters
                            )
                        }
                        val resp = apiService.syncProxyPunches(
                            com.company.attendance.core.network.model.ProxySyncBatchRequestDto(dtoItems)
                        )
                        if (resp.isSuccessful && resp.body() != null) {
                            val byUuid = pendingProxy.associateBy { it.punchUuid }
                            val synced = mutableListOf<String>()
                            for (res in resp.body()!!.results) {
                                if (res.status.equals("ACCEPTED", true) || res.status.equals("DUPLICATE", true)) {
                                    synced.add(res.punchUuid)
                                } else if (res.status.equals("REJECTED", true)) {
                                    val prev = byUuid[res.punchUuid]?.syncAttempts ?: 0
                                    val retryable = com.company.attendance.sync.worker.ProxySyncClassifier.isRetryableRejection(res.code)
                                    punchDao.updateSyncFailure(
                                        punchUuid = res.punchUuid,
                                        status = if (retryable) "FAILED" else "REJECTED",
                                        attempts = prev + 1,
                                        error = res.reason,
                                        errorCode = res.code
                                    )
                                }
                            }
                            if (synced.isNotEmpty()) punchDao.markPunchesSynced(synced)
                        }
                    }
                }

                // 2. Sync completed tracking sessions
                val unsyncedSessions = runCatching { trackingDao.getUnsyncedCompletedSessions() }.getOrDefault(emptyList())
                for (session in unsyncedSessions) {
                    runCatching { trackingRepository.syncSession(session.sessionId) }
                }

                // 3. Upload pending stop photos whose sessions are synced
                val pendingStops = runCatching { trackingDao.getPendingStopPhotos() }.getOrDefault(emptyList())
                for (stop in pendingStops) {
                    val session = trackingDao.getSession(stop.sessionId) ?: continue
                    if (!session.isSynced) continue
                    val file = stop.photoPath?.let { File(it) } ?: continue
                    if (!file.exists() || file.length() <= 0L) {
                        trackingDao.markStopPhotoUploaded(stop.id)
                        continue
                    }
                    runCatching {
                        val urlResp = apiService.requestStopPhotoUploadUrl(
                            stop.id,
                            RequestStopPhotoUrlDto(file.length(), "image/jpeg")
                        )
                        if (urlResp.isSuccessful && urlResp.body() != null) {
                            val data = urlResp.body()!!
                            if (presignedUploadHelper.putJpegFile(data.uploadUrl, file)) {
                                val confirm = apiService.confirmStopPhoto(stop.id, ConfirmStopPhotoDto(data.key))
                                if (confirm.isSuccessful) {
                                    trackingDao.markStopPhotoUploaded(stop.id)
                                    file.delete()
                                }
                            }
                        } else if (urlResp.code() == 403 || urlResp.code() == 404) {
                            trackingDao.markStopPhotoUploaded(stop.id)
                            file.delete()
                        }
                    }
                }

                // 4. Upload pending punch evidence frames whose punches are synced
                val pendingEvidence = runCatching { punchEvidenceDao.getPendingEvidence() }.getOrDefault(emptyList())
                if (pendingEvidence.isNotEmpty()) {
                    if (!tokenStorage.isEvidenceCaptureEnabled()) {
                        pendingEvidence.forEach { runCatching { File(it.filePath).delete() } }
                        punchEvidenceDao.clearAll()
                    } else {
                        val pendingPunchUuids = punchDao.getAllPendingPunches().map { it.punchUuid }.toSet()
                        for ((punchId, frames) in pendingEvidence.groupBy { it.punchId }) {
                            if (pendingPunchUuids.contains(punchId)) continue
                            val valid = frames.filter { File(it.filePath).exists() && File(it.filePath).length() > 0L }
                            if (valid.isEmpty()) {
                                punchEvidenceDao.markPunchUploaded(punchId)
                                continue
                            }
                            runCatching {
                                val urlResp = apiService.requestPunchEvidenceUploadUrls(
                                    punchId,
                                    RequestPunchEvidenceUrlsDto(
                                        valid.map { EvidenceUploadFrameRequestDto(it.frameIndex, File(it.filePath).length()) }
                                    )
                                )
                                if (urlResp.isSuccessful && urlResp.body() != null) {
                                    val byIdx = urlResp.body()!!.items.associateBy { it.frameIndex }
                                    val confirmed = mutableListOf<ConfirmEvidenceFrameDto>()
                                    var okAll = true
                                    for (f in valid) {
                                        val item = byIdx[f.frameIndex]
                                        if (item == null || !presignedUploadHelper.putJpegFile(item.uploadUrl, File(f.filePath))) {
                                            okAll = false
                                            break
                                        }
                                        confirmed.add(ConfirmEvidenceFrameDto(f.frameIndex, item.key, f.frameScore))
                                    }
                                    if (okAll && confirmed.isNotEmpty()) {
                                        val confirmResp = apiService.confirmPunchEvidence(punchId, ConfirmPunchEvidenceDto(confirmed))
                                        if (confirmResp.isSuccessful) {
                                            punchEvidenceDao.markPunchUploaded(punchId)
                                            valid.forEach { runCatching { File(it.filePath).delete() } }
                                        }
                                    }
                                } else if (urlResp.code() == 403 || urlResp.code() == 404) {
                                    valid.forEach { runCatching { File(it.filePath).delete() } }
                                    punchEvidenceDao.markPunchUploaded(punchId)
                                }
                            }
                        }
                    }
                }
            }
        }

        override suspend fun performFullLogout() {
            withContext(Dispatchers.IO + NonCancellable) {
                faceReferenceManager.cancelAll()
                runCatching { workManager.cancelAllWork() }

                appDatabase.withTransaction {
                    userLocalDao.clearAll()
                    punchDao.clearAll()
                    daySummaryDao.clearAll()
                    trackingDao.clearAllSessions()
                    trackingDao.clearAllPoints()
                    trackingDao.clearAllStops()
                    punchEvidenceDao.clearAll()
                    appDatabase.proxyRosterDao().clearAll()
                }

                ImageStorageUtils.deleteAllUserData(context)
                tokenStorage.clearSession()

                runCatching {
                    okHttpClient.connectionPool.evictAll()
                    okHttpClient.cache?.evictAll()
                }
            }
        }
    }

    private val stateMachine = ForcedSignOutStateMachine(prefsStore, syncDelegate)

    suspend fun evaluateOnLaunchOrResume(currentVersionCode: Int): ForcedSignOutOutcome {
        return mutex.withLock {
            stateMachine.evaluateAndProcess(currentVersionCode)
        }
    }

    fun consumeForcedSignOutMessage(): String? {
        val msg = prefsStore.getForcedSignOutMessage()
        if (msg != null) {
            prefsStore.setForcedSignOutMessage(null)
        }
        return msg
    }

    companion object {
        private const val PREFS_NAME = "app_lifecycle_prefs"
        private const val KEY_LAST_RUN_VERSION_CODE = "last_run_version_code"
        private const val KEY_PENDING_FORCED_SIGNOUT = "pending_forced_signout"
        private const val KEY_FORCED_SIGNOUT_MESSAGE = "forced_signout_message"
    }
}
