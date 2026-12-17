package com.company.attendance.feature.punch.capture

import android.content.Context
import android.graphics.Bitmap
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.company.attendance.core.config.RemoteConfigRepository
import com.company.attendance.core.database.dao.UserLocalDao
import com.company.attendance.core.interfaces.FaceVerificationResult
import com.company.attendance.core.interfaces.FaceVerifier
import com.company.attendance.core.interfaces.PunchRepository
import com.company.attendance.core.interfaces.TrustedTimeProvider
import com.company.attendance.core.model.PunchType
import com.company.attendance.core.storage.TokenStorage
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import com.company.attendance.core.network.AttendanceApiService
import com.company.attendance.core.network.NetworkHelper
import com.company.attendance.core.network.model.SyncPunchItemDto
import com.company.attendance.core.util.ImageStorageUtils
import com.company.attendance.core.util.MatchedSiteShift
import com.company.attendance.core.util.ShiftEvaluator
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.asRequestBody
import com.company.attendance.face.guard.PunchAttemptGuard
import com.company.attendance.face.reference.FaceReferenceManager
import com.company.attendance.face.reference.ReferenceResult
import com.company.attendance.face.reference.EmbeddingVerificationResult
import okhttp3.OkHttpClient
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Collections
import java.util.Locale
import javax.inject.Inject

@HiltViewModel
class PunchCaptureViewModel @Inject constructor(
    @ApplicationContext private val context: Context,
    private val tokenStorage: TokenStorage,
    private val userLocalDao: UserLocalDao,
    private val faceVerifier: FaceVerifier,
    private val apiService: AttendanceApiService,
    private val okHttpClient: OkHttpClient,
    private val trustedTimeProvider: TrustedTimeProvider,
    private val remoteConfigRepository: RemoteConfigRepository,
    private val punchRepository: PunchRepository,
    private val faceReferenceManager: FaceReferenceManager,
    private val punchAttemptGuard: PunchAttemptGuard,
    private val punchEvidenceDao: com.company.attendance.core.database.dao.PunchEvidenceDao,
    private val punchDao: com.company.attendance.core.database.dao.PunchDao,
    private val proxyRosterCacheRepository: com.company.attendance.feature.proxy.ProxyRosterCacheRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow(PunchCaptureUiState())
    val uiState: StateFlow<PunchCaptureUiState> = _uiState.asStateFlow()

    private val _navigationEvents = Channel<PunchCaptureNavigationEvent>(Channel.BUFFERED)
    val navigationEvents = _navigationEvents.receiveAsFlow()

    private var targetPunchType: PunchType = PunchType.IN
    private var targetLatitude: Double = 0.0
    private var targetLongitude: Double = 0.0
    private var pendingSelfPunchContext: PendingSelfPunchContext? = null

    private data class PendingSelfPunchContext(
        val matchResult: FaceVerificationResult.Match,
        val imagePath: String?,
        val trustedTime: com.company.attendance.core.model.TrustedTime,
        val formattedTime: String,
        val formattedDate: String,
        val callerUserId: String,
        val frameScoresStr: String?,
        val rawBestScore: Float?,
        val siteCode: String,
        val isProxy: Boolean = false
    )
    private var targetDistanceMeters: Float = 0.0f
    private var targetLocationType: String = "OFFICE"
    private var isProxyMode: Boolean = false
    private var targetUserId: String = ""
    private var targetUserName: String = ""
    private var targetSiteCode: String = ""
    private var verifiedProxyEmbeddingBytes: ByteArray? = null
    private var verifiedProxyPhotoHash: String? = null
    private var verifiedProxyPhotoVersion: Int? = null

    private var capturedPhotoBitmap: Bitmap? = null
    private var sampledFramesCount: Int = 0
    private var captureStartTimeMs: Long = 0L
    private var lastSampleTimeMs: Long = 0L
    private var punchFlowStartMs: Long = 0L
    private var lastPreviewCheckMs: Long = 0L
    @Volatile
    private var isCheckingPreviewFrame: Boolean = false

    private val timeFormatter = DateTimeFormatter.ofPattern("hh:mm:ss a", Locale.getDefault())
    private val dateFormatter = DateTimeFormatter.ofPattern("EEEE, d MMMM yyyy", Locale.getDefault())

    companion object {
        const val CAPTURE_DURATION_MS = 2500L // kept for backwards compatibility
        const val MIN_REQUIRED_FRAMES = 1
        const val TARGET_SAMPLE_INTERVAL_MS = 120L
        const val PREVIEW_CHECK_INTERVAL_MS = 200L
        const val MAX_MATCH_FAILURES = 3
    }

    /**
     * Initializes the capture session with punch type and verified geofence coordinates.
     */
    fun initSession(
        punchType: PunchType,
        latitude: Double = 0.0,
        longitude: Double = 0.0,
        distanceMeters: Float = 0.0f,
        locationType: String = "OFFICE",
        isProxy: Boolean = false,
        proxyTargetUserId: String = "",
        proxyTargetUserName: String = "",
        proxyTargetSiteCode: String = ""
    ) {
        targetPunchType = punchType
        targetLatitude = latitude
        targetLongitude = longitude
        targetDistanceMeters = distanceMeters
        targetLocationType = locationType
        isProxyMode = isProxy
        targetUserId = proxyTargetUserId
        targetUserName = proxyTargetUserName
        targetSiteCode = proxyTargetSiteCode
        verifiedProxyEmbeddingBytes = null
        verifiedProxyPhotoHash = null
        verifiedProxyPhotoVersion = null

        _uiState.update {
            it.copy(
                punchType = punchType,
                step = CaptureStep.INITIALIZING,
                failureMessage = null,
                failureReason = null,
                isProxyMode = isProxy,
                targetUserId = proxyTargetUserId,
                targetUserName = proxyTargetUserName,
                targetSiteCode = proxyTargetSiteCode,
                targetPhotoBitmap = null,
                successHeadline = null
            )
        }

        prepareCaptureSession()
    }

    private fun prepareCaptureSession() {
        viewModelScope.launch {
            _uiState.update { it.copy(step = CaptureStep.INITIALIZING) }

            // 1. Verify ONNX models are present on device and pre-warm sessions
            if (!faceVerifier.areModelsReady()) {
                _uiState.update {
                    it.copy(
                        step = CaptureStep.FAILURE,
                        failureTitle = "Models Missing",
                        failureMessage = "Facial recognition models are not downloaded. Please download models first.",
                        failureReason = "ONNX model files missing on device storage."
                    )
                }
                return@launch
            }

            // Warm up ONNX runtime sessions in parallel with embedding retrieval
            faceVerifier.prepare()

            // 2. Validate reference face proof (Proxy vs Self)
            val callerUserId = tokenStorage.getUserId() ?: ""
            if (callerUserId.isBlank()) {
                _uiState.update {
                    it.copy(
                        step = CaptureStep.FAILURE,
                        failureTitle = "Authentication Required",
                        failureMessage = "Please log in again.",
                        failureReason = "User ID missing."
                    )
                }
                return@launch
            }

            if (isProxyMode && !tokenStorage.hasPermission("attendance.mark_others")) {
                _uiState.update {
                    it.copy(
                        step = CaptureStep.FAILURE,
                        failureTitle = "Permission Required",
                        failureMessage = "You no longer have permission to mark attendance for others.",
                        failureReason = "Missing attendance.mark_others permission."
                    )
                }
                return@launch
            }

            val subjectId = if (isProxyMode) targetUserId else callerUserId
            if (subjectId.isBlank()) {
                _uiState.update {
                    it.copy(
                        step = CaptureStep.FAILURE,
                        failureTitle = "Employee Required",
                        failureMessage = "No employee selected for attendance capture.",
                        failureReason = "Target employee ID missing."
                    )
                }
                return@launch
            }

            // Check retry cooldown guard (keyed by target employee in proxy mode)
            val cooldown = punchAttemptGuard.checkCooldown(subjectId)
            if (cooldown.isBlocked) {
                _uiState.update {
                    it.copy(
                        step = CaptureStep.FAILURE,
                        failureTitle = "Too Many Attempts",
                        failureMessage = "Too many failed face match attempts. Please wait ${cooldown.remainingSeconds} seconds before trying again.",
                        failureReason = "Retry limiter active. Cooldown remaining: ${cooldown.remainingSeconds}s."
                    )
                }
                return@launch
            }

            if (isProxyMode) {
                when (val validation = proxyRosterCacheRepository.verifyEmployeeReference(targetUserId)) {
                    is com.company.attendance.feature.proxy.ProxyRefValidationResult.Invalid -> {
                        _uiState.update {
                            it.copy(
                                step = CaptureStep.FAILURE,
                                failureTitle = "Employee Photo Required",
                                failureMessage = validation.reason,
                                failureReason = validation.reason
                            )
                        }
                        return@launch
                    }
                    is com.company.attendance.feature.proxy.ProxyRefValidationResult.Valid -> {
                        verifiedProxyEmbeddingBytes = validation.employee.embedding
                        verifiedProxyPhotoHash = validation.employee.photoHash
                        verifiedProxyPhotoVersion = validation.employee.photoVersion
                        _uiState.update { it.copy(targetPhotoBitmap = validation.photoBitmap) }
                    }
                }
            } else {
                val isValid = faceReferenceManager.validateLocalReference(callerUserId)
                if (!isValid) {
                    val ensureResult = faceReferenceManager.ensureReference(callerUserId)
                    if (ensureResult !is ReferenceResult.Success) {
                        _uiState.update {
                            it.copy(
                                step = CaptureStep.FAILURE,
                                failureTitle = "Face Profile Required",
                                failureMessage = "Your face profile needs to refresh. Connect to the internet once and try again.",
                                failureReason = "Face profile proof could not be verified."
                            )
                        }
                        return@launch
                    }
                } else {
                    val embeddingResult = faceReferenceManager.verifyEmbeddingMatchesPhoto(callerUserId)
                    if (embeddingResult is EmbeddingVerificationResult.Mismatch) {
                        _uiState.update {
                            it.copy(
                                step = CaptureStep.FAILURE,
                                failureTitle = "Face Profile Required",
                                failureMessage = "Your face profile needs to refresh. Connect to the internet once and try again.",
                                failureReason = "Face profile proof could not be verified."
                            )
                        }
                        return@launch
                    }
                }
            }

            sampledFramesCount = 0
            captureStartTimeMs = 0L
            lastSampleTimeMs = 0L

            _uiState.update {
                it.copy(
                    step = CaptureStep.READY,
                    captureProgress = 0f,
                    sampledFramesCount = 0,
                    failureMessage = null,
                    failureReason = null
                )
            }
        }
    }

    /**
     * Checks if a new camera frame should be sampled and converted to bitmap.
     */
    fun shouldSampleNow(): Boolean {
        if (_uiState.value.step != CaptureStep.CAPTURING) return false
        val now = System.currentTimeMillis()
        return (now - lastSampleTimeMs >= TARGET_SAMPLE_INTERVAL_MS)
    }

    fun shouldSamplePreviewNow(): Boolean {
        if (_uiState.value.step != CaptureStep.READY || isCheckingPreviewFrame) return false
        val now = System.currentTimeMillis()
        return (now - lastPreviewCheckMs >= PREVIEW_CHECK_INTERVAL_MS)
    }

    fun onPreviewFrameForAutoCapture(bitmap: Bitmap) {
        if (_uiState.value.step != CaptureStep.READY || isCheckingPreviewFrame) return
        lastPreviewCheckMs = System.currentTimeMillis()
        if (punchFlowStartMs == 0L) punchFlowStartMs = lastPreviewCheckMs
        isCheckingPreviewFrame = true

        viewModelScope.launch {
            try {
                when (faceVerifier.detectSingleClearFace(bitmap)) {
                    is com.company.attendance.core.interfaces.FaceDetectionCheck.ClearSingleFace -> {
                        if (_uiState.value.step == CaptureStep.READY) {
                            capturedPhotoBitmap = bitmap
                            sampledFramesCount = 1
                            _uiState.update { it.copy(guidanceText = null, sampledFramesCount = 1) }
                            processCapturedFrames()
                        }
                    }
                    is com.company.attendance.core.interfaces.FaceDetectionCheck.NoFace -> {
                        _uiState.update { it.copy(guidanceText = "Position your face in the frame") }
                    }
                    is com.company.attendance.core.interfaces.FaceDetectionCheck.MultipleFaces -> {
                        _uiState.update { it.copy(guidanceText = "Only one person in frame") }
                    }
                    is com.company.attendance.core.interfaces.FaceDetectionCheck.FaceUnclearOrTooSmall -> {
                        _uiState.update { it.copy(guidanceText = "Move closer and hold still") }
                    }
                    is com.company.attendance.core.interfaces.FaceDetectionCheck.EngineNotReady -> {
                        _uiState.update { it.copy(guidanceText = "Loading face engine...") }
                    }
                }
            } finally {
                isCheckingPreviewFrame = false
            }
        }
    }

    /**
     * User clicks the Capture button to start 2.5s face verification recording.
     */
    fun startCapture() {
        if (_uiState.value.step != CaptureStep.READY) return

        capturedPhotoBitmap = null
        sampledFramesCount = 0
        captureStartTimeMs = System.currentTimeMillis()
        lastSampleTimeMs = 0L

        _uiState.update {
            it.copy(
                step = CaptureStep.CAPTURING,
                captureProgress = 0f,
                sampledFramesCount = 0,
                failureMessage = null,
                failureReason = null
            )
        }
    }

    /**
     * Ingests a single captured photo frame from CameraX and runs single-photo verification.
     */
    fun onFrameSampled(bitmap: Bitmap) {
        if (_uiState.value.step != CaptureStep.CAPTURING) return

        capturedPhotoBitmap = bitmap
        sampledFramesCount = 1

        _uiState.update {
            it.copy(
                captureProgress = 1f,
                sampledFramesCount = 1
            )
        }

        processCapturedFrames()
    }

    /**
     * Completes face verification pipeline on the streaming session.
     */
    fun processCapturedFrames(overrideReferenceEmbeddingBytes: ByteArray? = null) {
        if (_uiState.value.step == CaptureStep.PROCESSING || _uiState.value.step == CaptureStep.SUCCESS) return

        _uiState.update { it.copy(step = CaptureStep.PROCESSING, captureProgress = 1f) }

        viewModelScope.launch {
            val currentUserId = tokenStorage.getUserId() ?: ""
            if (currentUserId.isBlank()) {
                _uiState.update {
                    it.copy(
                        step = CaptureStep.FAILURE,
                        failureTitle = "Authentication Required",
                        failureMessage = "Please log in again.",
                        failureReason = "User ID missing."
                    )
                }
                return@launch
            }

            if (isProxyMode && !tokenStorage.hasPermission("attendance.mark_others")) {
                _uiState.update {
                    it.copy(
                        step = CaptureStep.FAILURE,
                        failureTitle = "Permission Required",
                        failureMessage = "You no longer have permission to mark attendance for others.",
                        failureReason = "Missing attendance.mark_others permission."
                    )
                }
                return@launch
            }

            val finalEmbeddingBytes: ByteArray? = if (isProxyMode) {
                val existing = overrideReferenceEmbeddingBytes ?: verifiedProxyEmbeddingBytes
                if (existing != null && existing.isNotEmpty()) {
                    existing
                } else {
                    when (val validation = proxyRosterCacheRepository.verifyEmployeeReference(targetUserId)) {
                        is com.company.attendance.feature.proxy.ProxyRefValidationResult.Valid -> {
                            verifiedProxyEmbeddingBytes = validation.employee.embedding
                            verifiedProxyPhotoHash = validation.employee.photoHash
                            verifiedProxyPhotoVersion = validation.employee.photoVersion
                            validation.employee.embedding
                        }
                        is com.company.attendance.feature.proxy.ProxyRefValidationResult.Invalid -> {
                            _uiState.update {
                                it.copy(
                                    step = CaptureStep.FAILURE,
                                    failureTitle = "Employee Photo Required",
                                    failureMessage = validation.reason,
                                    failureReason = validation.reason
                                )
                            }
                            return@launch
                        }
                    }
                }
            } else {
                // Strictly validate reference against proof
                if (overrideReferenceEmbeddingBytes == null) {
                    val isValid = faceReferenceManager.validateLocalReference(currentUserId)
                    if (!isValid) {
                        val ensureResult = faceReferenceManager.ensureReference(currentUserId)
                        if (ensureResult !is ReferenceResult.Success) {
                            _uiState.update {
                                it.copy(
                                    step = CaptureStep.FAILURE,
                                    failureTitle = "Profile Photo Unavailable",
                                    failureMessage = "Profile photo is not available offline. Connect to the internet and try again.",
                                    failureReason = "Face profile proof could not be verified offline."
                                )
                            }
                            return@launch
                        }
                    }
                }

                val userEntity = userLocalDao.getUserDirect(currentUserId)

                // Direct Employee ID & model version cross-check against profile owner
                if (overrideReferenceEmbeddingBytes == null && userEntity != null &&
                    (!userEntity.ownerUserId.equals(currentUserId, ignoreCase = true) ||
                        userEntity.embeddingModelVersion != faceVerifier.modelVersion)
                ) {
                    _uiState.update {
                        it.copy(
                            step = CaptureStep.FAILURE,
                            failureTitle = "Profile Refresh Required",
                            failureMessage = "Stored face profile does not match current account or face model ($currentUserId). Connect to the internet once to refresh.",
                            failureReason = "Binding mismatch: owner=${userEntity.ownerUserId ?: "none"}, model=${userEntity.embeddingModelVersion ?: "none"}."
                        )
                    }
                    return@launch
                }

                overrideReferenceEmbeddingBytes ?: userEntity?.referenceEmbedding
            }

            if (finalEmbeddingBytes == null || finalEmbeddingBytes.isEmpty()) {
                _uiState.update {
                    it.copy(
                        step = CaptureStep.FAILURE,
                        failureTitle = "Profile Photo Missing",
                        failureMessage = if (isProxyMode) {
                            "No registered photo, ask them to enroll"
                        } else {
                            "No reference facial embedding found for your account. Please complete onboarding."
                        },
                        failureReason = "Reference embedding not found in local storage."
                    )
                }
                return@launch
            }

            val referenceEmbedding = CameraCaptureUtils.byteArrayToFloatArray(finalEmbeddingBytes)
            val config = remoteConfigRepository.getConfig()
            val threshold = config.matchThreshold
            val captureEvidence = if (isProxyMode) {
                remoteConfigRepository.isProxyEvidenceRequired()
            } else {
                tokenStorage.isEvidenceCaptureEnabled()
            }

            val photo = capturedPhotoBitmap
            val result = if (photo != null) {
                faceVerifier.verifySinglePhoto(
                    image = photo,
                    referenceEmbedding = referenceEmbedding,
                    threshold = threshold,
                    captureEvidence = captureEvidence
                )
            } else {
                FaceVerificationResult.NoFaceDetected
            }

            handleVerificationResult(result, threshold)
        }
    }

    private suspend fun handleVerificationResult(
        result: FaceVerificationResult,
        threshold: Float
    ) {
        when (result) {
            is FaceVerificationResult.Match -> {
                // 1. Save aligned face image to app-private storage
                val imagePath = try {
                    CameraCaptureUtils.savePunchImageToInternalStorage(context, result.alignedFaceBitmap)
                } catch (e: Exception) {
                    null
                }

                // 2. Obtain authoritative trusted time
                val trustedTime = trustedTimeProvider.getTrustedTime()
                val zoneId = ZoneId.of(trustedTime.timezoneId)
                val zonedDateTime = Instant.ofEpochMilli(trustedTime.epochMillis).atZone(zoneId)

                val formattedTime = zonedDateTime.format(timeFormatter)
                val formattedDate = zonedDateTime.format(dateFormatter)

                // 3. Record punch in Room database
                val callerUserId = tokenStorage.getUserId() ?: ""
                val subjectId = if (isProxyMode) targetUserId else callerUserId
                punchAttemptGuard.recordSuccess(subjectId)
                _uiState.update { it.copy(isSavingPunch = true) }

                val frameScoresStr = result.frameScores.takeIf { it.isNotEmpty() }?.joinToString(",")
                val rawBestScore = result.frameScores.maxOrNull()

                if (targetPunchType == PunchType.IN) {
                    val effectiveSite = if (isProxyMode) {
                        targetSiteCode.trim()
                    } else {
                        targetSiteCode.ifBlank { tokenStorage.getSiteCode() ?: "" }
                    }
                    val appConfig = remoteConfigRepository.getConfig()
                    val allShifts = ShiftEvaluator.allSiteShifts(
                        appConfig.shifts,
                        effectiveSite.ifBlank { null },
                        trustedTime.epochMillis
                    )
                    val windowMatches = ShiftEvaluator.findMatchingShifts(
                        appConfig.shifts,
                        effectiveSite.ifBlank { null },
                        trustedTime.epochMillis
                    )
                    if (allShifts.isNotEmpty() && windowMatches.size != 1) {
                        pendingSelfPunchContext = PendingSelfPunchContext(
                            matchResult = result,
                            imagePath = imagePath,
                            trustedTime = trustedTime,
                            formattedTime = formattedTime,
                            formattedDate = formattedDate,
                            callerUserId = callerUserId,
                            frameScoresStr = frameScoresStr,
                            rawBestScore = rawBestScore,
                            siteCode = effectiveSite,
                            isProxy = isProxyMode
                        )
                        _uiState.update {
                            it.copy(
                                isSavingPunch = false,
                                pendingShiftChoices = allShifts
                            )
                        }
                        return
                    }
                    val chosen = windowMatches.firstOrNull() ?: allShifts.firstOrNull()
                    if (!isProxyMode) {
                        completeSelfPunch(
                            matchResult = result,
                            imagePath = imagePath,
                            trustedTime = trustedTime,
                            formattedTime = formattedTime,
                            formattedDate = formattedDate,
                            callerUserId = callerUserId,
                            frameScoresStr = frameScoresStr,
                            rawBestScore = rawBestScore,
                            siteCode = effectiveSite,
                            chosenShift = chosen
                        )
                    } else {
                        completeProxyPunch(
                            matchResult = result,
                            imagePath = imagePath,
                            trustedTime = trustedTime,
                            formattedTime = formattedTime,
                            formattedDate = formattedDate,
                            callerUserId = callerUserId,
                            frameScoresStr = frameScoresStr,
                            rawBestScore = rawBestScore,
                            chosenShift = chosen
                        )
                    }
                    return
                }

                if (!isProxyMode) {
                    val effectiveSite = targetSiteCode.ifBlank { tokenStorage.getSiteCode() ?: "" }
                    completeSelfPunch(
                        matchResult = result,
                        imagePath = imagePath,
                        trustedTime = trustedTime,
                        formattedTime = formattedTime,
                        formattedDate = formattedDate,
                        callerUserId = callerUserId,
                        frameScoresStr = frameScoresStr,
                        rawBestScore = rawBestScore,
                        siteCode = effectiveSite,
                        chosenShift = null
                    )
                    return
                }

                val recordResult: Result<String> = if (isProxyMode) {
                    runCatching {
                        val validSiteCode = targetSiteCode.trim()
                        require(validSiteCode.isNotEmpty()) {
                            "A valid site code is required for proxy attendance."
                        }
                        val isoTimeUtc = Instant.ofEpochMilli(trustedTime.epochMillis).toString()
                        val proxyPunch = com.company.attendance.core.database.entity.PunchEntity(
                            punchUuid = java.util.UUID.randomUUID().toString(),
                            userId = targetUserId,
                            dateLocal = zonedDateTime.toLocalDate().toString(),
                            type = targetPunchType.name,
                            punchTimeUtc = trustedTime.epochMillis,
                            timeSource = trustedTime.source.name,
                            timeUnverified = trustedTime.isUnverified,
                            latitude = targetLatitude,
                            longitude = targetLongitude,
                            distanceMeters = targetDistanceMeters,
                            matchScore = result.score,
                            imagePath = imagePath,
                            syncStatus = "PENDING",
                            locationType = targetLocationType,
                            refUserId = targetUserId,
                            refPhotoHash = verifiedProxyPhotoHash,
                            refPhotoVersion = verifiedProxyPhotoVersion,
                            frameScores = frameScoresStr,
                            matchScoreRaw = rawBestScore,
                            method = "SUPERVISOR",
                            markedByUserId = callerUserId,
                            siteCode = validSiteCode,
                            markerDistanceMeters = targetDistanceMeters
                        )
                        punchDao.insertPunch(proxyPunch)
                        proxyRosterCacheRepository.markLocalTodayStatus(
                            userId = targetUserId,
                            type = targetPunchType.name,
                            isoTimeUtc = isoTimeUtc,
                            dateLocal = zonedDateTime.toLocalDate().toString()
                        )
                        proxyPunch.punchUuid
                    }
                } else {
                    val userEntity = if (callerUserId.isNotBlank()) userLocalDao.getUserDirect(callerUserId) else null
                    punchRepository.recordPunch(
                        userId = callerUserId,
                        punchType = targetPunchType,
                        time = trustedTime,
                        latitude = targetLatitude,
                        longitude = targetLongitude,
                        distanceMeters = targetDistanceMeters,
                        matchScore = result.score,
                        capturedImagePath = imagePath,
                        locationType = targetLocationType,
                        refUserId = userEntity?.ownerUserId ?: callerUserId,
                        refPhotoHash = userEntity?.photoHash,
                        refPhotoVersion = userEntity?.photoVersion,
                        frameScores = frameScoresStr,
                        matchScoreRaw = rawBestScore
                    ).map { it.punchUuid }
                }

                _uiState.update { it.copy(isSavingPunch = false) }

                if (recordResult.isSuccess) {
                    val savedPunchUuid = recordResult.getOrNull()
                    val shouldSaveEvidence = if (isProxyMode) {
                        remoteConfigRepository.isProxyEvidenceRequired()
                    } else {
                        tokenStorage.isEvidenceCaptureEnabled()
                    }
                    if (!savedPunchUuid.isNullOrBlank() && shouldSaveEvidence && result.evidenceFrames.isNotEmpty()) {
                        runCatching {
                            val dir = java.io.File(context.filesDir, "punch_evidence").apply { mkdirs() }
                            val entities = result.evidenceFrames.mapNotNull { frame ->
                                val outFile = java.io.File(dir, "${savedPunchUuid}_frame_${frame.frameIndex}.jpg")
                                outFile.writeBytes(frame.jpegBytes)
                                com.company.attendance.core.database.entity.PunchEvidenceEntity(
                                    punchId = savedPunchUuid,
                                    frameIndex = frame.frameIndex,
                                    filePath = outFile.absolutePath,
                                    frameScore = frame.frameScore,
                                    uploaded = false
                                )
                            }
                            if (entities.isNotEmpty()) {
                                punchEvidenceDao.insertAll(entities)
                                com.company.attendance.sync.worker.PunchEvidenceUploadWorker.enqueue(context)
                            }
                        }
                    }
                    if (isProxyMode) {
                        com.company.attendance.sync.worker.ProxySyncWorker.enqueue(context)
                    }
                    val elapsedMs = if (punchFlowStartMs > 0L) System.currentTimeMillis() - punchFlowStartMs else null
                    _uiState.update {
                        it.copy(
                            step = CaptureStep.SUCCESS,
                            matchScore = result.score,
                            requiredThreshold = result.threshold,
                            verificationElapsedMs = elapsedMs,
                            recordedTimeFormatted = formattedTime,
                            recordedDateFormatted = formattedDate,
                            isTimeUnverified = trustedTime.isUnverified,
                            capturedImagePreview = result.alignedFaceBitmap,
                            successHeadline = if (isProxyMode) {
                                "Marked ${targetPunchType.name} for $targetUserName at $formattedTime"
                            } else {
                                null
                            }
                        )
                    }
                } else {
                    _uiState.update {
                        it.copy(
                            step = CaptureStep.FAILURE,
                            failureTitle = "Storage Error",
                            failureMessage = "Failed to save punch record to database: ${recordResult.exceptionOrNull()?.message}",
                            failureReason = "Database insert failure."
                        )
                    }
                }
            }

            is FaceVerificationResult.Mismatch -> {
                val config = remoteConfigRepository.getConfig()
                val subjectId = if (isProxyMode) targetUserId else (tokenStorage.getUserId() ?: "")
                val attempts = _uiState.value.failedMatchAttempts + 1
                val cooldown = punchAttemptGuard.recordFailure(
                    userId = subjectId,
                    maxAttempts = config.maxFailedAttempts,
                    cooldownSeconds = config.cooldownSeconds
                )
                val maxReached = attempts >= MAX_MATCH_FAILURES || cooldown.isBlocked

                val failureTitle = if (maxReached) {
                    "Ask your supervisor to mark you"
                } else {
                    "Retake photo"
                }
                val failureMessage = if (maxReached) {
                    "Face verification failed 3 times. Ask your supervisor to mark your attendance."
                } else {
                    "Face did not match your registered profile photo. Please retake photo."
                }
                val failureReason = "Score: ${String.format(Locale.US, "%.3f", result.score)} (Required: ${String.format(Locale.US, "%.3f", result.threshold)})"

                _uiState.update {
                    it.copy(
                        step = CaptureStep.FAILURE,
                        failureTitle = failureTitle,
                        failureMessage = failureMessage,
                        failureReason = failureReason,
                        matchScore = result.score,
                        requiredThreshold = result.threshold,
                        failedMatchAttempts = attempts,
                        isMaxFailuresReached = maxReached
                    )
                }
            }

            is FaceVerificationResult.NoFaceDetected -> {
                _uiState.update {
                    it.copy(
                        step = CaptureStep.FAILURE,
                        failureTitle = "Retake photo",
                        failureMessage = "No face was detected. Please retake photo.",
                        failureReason = "No face detected in captured photo."
                    )
                }
            }

            is FaceVerificationResult.MultipleFacesDetected -> {
                _uiState.update {
                    it.copy(
                        step = CaptureStep.FAILURE,
                        failureTitle = "Retake photo",
                        failureMessage = if (isProxyMode) {
                            "Only ${targetUserName.ifBlank { "the employee" }} should be in frame. Please retake photo."
                        } else {
                            "Multiple faces detected. Only one person should be in frame."
                        },
                        failureReason = "Single person constraint violated (${result.faceCount} faces detected)."
                    )
                }
            }

            is FaceVerificationResult.ModelMissingOrCorrupt -> {
                _uiState.update {
                    it.copy(
                        step = CaptureStep.FAILURE,
                        failureTitle = "Model Missing",
                        failureMessage = "ONNX models missing: ${result.missingModels.joinToString()}",
                        failureReason = "Model files missing or failed checksum."
                    )
                }
            }

            is FaceVerificationResult.Error -> {
                _uiState.update {
                    it.copy(
                        step = CaptureStep.FAILURE,
                        failureTitle = "Processing Error",
                        failureMessage = "An unexpected error occurred during face verification: ${result.message}",
                        failureReason = result.throwable.localizedMessage
                    )
                }
            }
        }
    }

    fun onSelectShift(chosen: MatchedSiteShift) {
        val ctx = pendingSelfPunchContext ?: return
        pendingSelfPunchContext = null
        _uiState.update { it.copy(pendingShiftChoices = emptyList(), isSavingPunch = true) }
        viewModelScope.launch {
            if (ctx.isProxy) {
                completeProxyPunch(
                    matchResult = ctx.matchResult,
                    imagePath = ctx.imagePath,
                    trustedTime = ctx.trustedTime,
                    formattedTime = ctx.formattedTime,
                    formattedDate = ctx.formattedDate,
                    callerUserId = ctx.callerUserId,
                    frameScoresStr = ctx.frameScoresStr,
                    rawBestScore = ctx.rawBestScore,
                    chosenShift = chosen
                )
            } else {
                completeSelfPunch(
                    matchResult = ctx.matchResult,
                    imagePath = ctx.imagePath,
                    trustedTime = ctx.trustedTime,
                    formattedTime = ctx.formattedTime,
                    formattedDate = ctx.formattedDate,
                    callerUserId = ctx.callerUserId,
                    frameScoresStr = ctx.frameScoresStr,
                    rawBestScore = ctx.rawBestScore,
                    siteCode = ctx.siteCode,
                    chosenShift = chosen
                )
            }
        }
    }

    private suspend fun completeProxyPunch(
        matchResult: FaceVerificationResult.Match,
        imagePath: String?,
        trustedTime: com.company.attendance.core.model.TrustedTime,
        formattedTime: String,
        formattedDate: String,
        callerUserId: String,
        frameScoresStr: String?,
        rawBestScore: Float?,
        chosenShift: MatchedSiteShift?
    ) {
        val zonedDateTime = Instant.ofEpochMilli(trustedTime.epochMillis).atZone(ZoneId.of("Asia/Kolkata"))
        val recordResult = runCatching {
            val validSiteCode = targetSiteCode.trim()
            require(validSiteCode.isNotEmpty()) {
                "A valid site code is required for proxy attendance."
            }
            val isoTimeUtc = Instant.ofEpochMilli(trustedTime.epochMillis).toString()
            val proxyPunch = com.company.attendance.core.database.entity.PunchEntity(
                punchUuid = java.util.UUID.randomUUID().toString(),
                userId = targetUserId,
                dateLocal = zonedDateTime.toLocalDate().toString(),
                type = targetPunchType.name,
                punchTimeUtc = trustedTime.epochMillis,
                timeSource = trustedTime.source.name,
                timeUnverified = trustedTime.isUnverified,
                latitude = targetLatitude,
                longitude = targetLongitude,
                distanceMeters = targetDistanceMeters,
                matchScore = matchResult.score,
                imagePath = imagePath,
                syncStatus = "PENDING",
                locationType = targetLocationType,
                refUserId = targetUserId,
                refPhotoHash = verifiedProxyPhotoHash,
                refPhotoVersion = verifiedProxyPhotoVersion,
                frameScores = frameScoresStr,
                matchScoreRaw = rawBestScore,
                method = "SUPERVISOR",
                markedByUserId = callerUserId,
                siteCode = validSiteCode,
                markerDistanceMeters = targetDistanceMeters,
                shiftId = chosenShift?.shift?.shiftId,
                shiftName = chosenShift?.shift?.name,
                shiftDate = chosenShift?.shiftDate?.toString()
            )
            punchDao.insertPunch(proxyPunch)
            proxyRosterCacheRepository.markLocalTodayStatus(
                userId = targetUserId,
                type = targetPunchType.name,
                isoTimeUtc = isoTimeUtc,
                dateLocal = zonedDateTime.toLocalDate().toString()
            )
            proxyPunch.punchUuid
        }

        if (recordResult.isSuccess) {
            val savedPunchUuid = recordResult.getOrNull()
            if (savedPunchUuid != null) {
                val frameEvidences = matchResult.evidenceFrames
                if (frameEvidences.isNotEmpty()) {
                    val dir = java.io.File(context.filesDir, "punch_evidence")
                    if (!dir.exists()) dir.mkdirs()
                    val entities = frameEvidences.map { frame ->
                        val outFile = java.io.File(dir, "${savedPunchUuid}_frame_${frame.frameIndex}.jpg")
                        outFile.writeBytes(frame.jpegBytes)
                        com.company.attendance.core.database.entity.PunchEvidenceEntity(
                            punchId = savedPunchUuid,
                            frameIndex = frame.frameIndex,
                            filePath = outFile.absolutePath,
                            frameScore = frame.frameScore,
                            uploaded = false
                        )
                    }
                    if (entities.isNotEmpty()) {
                        punchEvidenceDao.insertAll(entities)
                        com.company.attendance.sync.worker.PunchEvidenceUploadWorker.enqueue(context)
                    }
                }
            }
            com.company.attendance.sync.worker.ProxySyncWorker.enqueue(context)
            _uiState.update {
                it.copy(
                    step = CaptureStep.SUCCESS,
                    matchScore = matchResult.score,
                    requiredThreshold = matchResult.threshold,
                    recordedTimeFormatted = formattedTime,
                    recordedDateFormatted = formattedDate,
                    isTimeUnverified = trustedTime.isUnverified,
                    capturedImagePreview = matchResult.alignedFaceBitmap,
                    successHeadline = "Marked ${targetPunchType.name} for $targetUserName at $formattedTime"
                )
            }
        } else {
            _uiState.update {
                it.copy(
                    step = CaptureStep.FAILURE,
                    failureTitle = "Storage Error",
                    failureMessage = "Failed to save punch record to database: ${recordResult.exceptionOrNull()?.message}",
                    failureReason = "Database insert failure."
                )
            }
        }
    }

    private suspend fun completeSelfPunch(
        matchResult: FaceVerificationResult.Match,
        imagePath: String?,
        trustedTime: com.company.attendance.core.model.TrustedTime,
        formattedTime: String,
        formattedDate: String,
        callerUserId: String,
        frameScoresStr: String?,
        rawBestScore: Float?,
        siteCode: String,
        chosenShift: MatchedSiteShift?
    ) {
        val userEntity = if (callerUserId.isNotBlank()) userLocalDao.getUserDirect(callerUserId) else null
        val recordResult = punchRepository.recordPunch(
            userId = callerUserId,
            punchType = targetPunchType,
            time = trustedTime,
            latitude = targetLatitude,
            longitude = targetLongitude,
            distanceMeters = targetDistanceMeters,
            matchScore = matchResult.score,
            capturedImagePath = imagePath,
            locationType = targetLocationType,
            refUserId = userEntity?.ownerUserId ?: callerUserId,
            refPhotoHash = userEntity?.photoHash,
            refPhotoVersion = userEntity?.photoVersion,
            frameScores = frameScoresStr,
            matchScoreRaw = rawBestScore,
            shiftId = chosenShift?.shift?.shiftId,
            shiftName = chosenShift?.shift?.name,
            shiftDate = chosenShift?.shiftDate?.toString(),
            siteCode = siteCode.ifBlank { null }
        )

        if (recordResult.isFailure) {
            _uiState.update {
                it.copy(
                    isSavingPunch = false,
                    step = CaptureStep.FAILURE,
                    failureTitle = "Storage Error",
                    failureMessage = "Failed to save punch record: ${recordResult.exceptionOrNull()?.message}",
                    failureReason = "Database insert failure."
                )
            }
            return
        }

        val savedPunch = recordResult.getOrThrow()
        if (tokenStorage.isEvidenceCaptureEnabled() && matchResult.evidenceFrames.isNotEmpty()) {
            runCatching {
                val dir = java.io.File(context.filesDir, "punch_evidence").apply { mkdirs() }
                val entities = matchResult.evidenceFrames.mapNotNull { frame ->
                    val outFile = java.io.File(dir, "${savedPunch.punchUuid}_frame_${frame.frameIndex}.jpg")
                    outFile.writeBytes(frame.jpegBytes)
                    com.company.attendance.core.database.entity.PunchEvidenceEntity(
                        punchId = savedPunch.punchUuid,
                        frameIndex = frame.frameIndex,
                        filePath = outFile.absolutePath,
                        frameScore = frame.frameScore,
                        uploaded = false
                    )
                }
                if (entities.isNotEmpty()) {
                    punchEvidenceDao.insertAll(entities)
                }
            }
        }

        var outcomeLabel = "Pending"
        var rejectedReason: String? = null
        try {
            val dto = SyncPunchItemDto(
                punchUuid = savedPunch.punchUuid,
                userId = savedPunch.userId,
                dateLocal = savedPunch.dateLocal,
                type = savedPunch.type.name,
                punchTimeUtc = Instant.ofEpochMilli(savedPunch.punchTimeUtcEpochMs).toString(),
                timeSource = savedPunch.timeSource.name,
                timeUnverified = savedPunch.timeUnverified,
                latitude = savedPunch.latitude,
                longitude = savedPunch.longitude,
                distanceM = savedPunch.distanceMeters,
                matchScore = savedPunch.matchScore,
                imageFileName = imagePath?.let { java.io.File(it).name },
                locationType = savedPunch.locationType,
                shiftType = savedPunch.shiftName ?: savedPunch.shiftType.name,
                refUserId = savedPunch.refUserId,
                refPhotoHash = savedPunch.refPhotoHash,
                refPhotoVersion = savedPunch.refPhotoVersion,
                frameScores = savedPunch.frameScores,
                appVersion = com.company.attendance.BuildConfig.VERSION_NAME,
                matchScoreRaw = savedPunch.matchScoreRaw,
                shiftId = savedPunch.shiftId,
                siteCode = siteCode.ifBlank { null }
            )
            val batchPart = MultipartBody.Part.createFormData(
                "batch_json",
                Json.encodeToString(listOf(dto))
            )
            val response = apiService.syncPunches(batchPart, emptyList())
            if (response.isSuccessful) {
                val resItem = response.body()?.results?.firstOrNull { it.punchUuid == savedPunch.punchUuid }
                when (resItem?.status?.uppercase()) {
                    "ACCEPTED", "DUPLICATE" -> {
                        punchRepository.markPunchesSynced(listOf(savedPunch.punchUuid))
                        if (resItem.shiftId != null || resItem.shiftName != null) {
                            punchRepository.updatePunchShiftInfo(
                                savedPunch.punchUuid,
                                resItem.shiftId,
                                resItem.shiftName,
                                resItem.shiftDate
                            )
                        }
                        if (punchEvidenceDao.countPending() > 0) {
                            com.company.attendance.sync.worker.PunchEvidenceUploadWorker.enqueue(context)
                        }
                        outcomeLabel = "Confirmed"
                    }
                    "REJECTED" -> {
                        punchRepository.markPunchRejected(
                            savedPunch.punchUuid,
                            resItem.code,
                            resItem.reason
                        )
                        rejectedReason = resItem.reason ?: resItem.code ?: "Rejected by server"
                    }
                    else -> {
                        enqueueBackupSync()
                    }
                }
            } else {
                enqueueBackupSync()
            }
        } catch (_: Exception) {
            enqueueBackupSync()
        }

        if (rejectedReason != null) {
            _uiState.update {
                it.copy(
                    isSavingPunch = false,
                    step = CaptureStep.FAILURE,
                    failureTitle = "Punch Rejected",
                    failureMessage = "Rejected: $rejectedReason",
                    failureReason = rejectedReason,
                    syncOutcomeLabel = "Rejected: $rejectedReason"
                )
            }
            return
        }

        val elapsedMs = if (punchFlowStartMs > 0L) System.currentTimeMillis() - punchFlowStartMs else null
        _uiState.update {
            it.copy(
                isSavingPunch = false,
                step = CaptureStep.SUCCESS,
                matchScore = matchResult.score,
                requiredThreshold = matchResult.threshold,
                verificationElapsedMs = elapsedMs,
                recordedTimeFormatted = formattedTime,
                recordedDateFormatted = formattedDate,
                isTimeUnverified = trustedTime.isUnverified,
                capturedImagePreview = matchResult.alignedFaceBitmap,
                syncOutcomeLabel = outcomeLabel,
                successHeadline = if (outcomeLabel == "Confirmed") {
                    "Confirmed (${chosenShift?.shift?.name ?: targetPunchType.name})"
                } else {
                    "Pending — Saved Offline"
                }
            )
        }
    }

    /**
     * Restarts the capture session without consuming punch attempts.
     */
    fun onTryAgain() {
        punchFlowStartMs = System.currentTimeMillis()
        _uiState.update { it.copy(guidanceText = null) }
        prepareCaptureSession()
    }

    fun onDoneClicked() {
        viewModelScope.launch {
            _navigationEvents.send(PunchCaptureNavigationEvent.FinishSuccess)
        }
    }

    fun onCancelClicked() {
        capturedPhotoBitmap = null
        viewModelScope.launch {
            _navigationEvents.send(PunchCaptureNavigationEvent.FinishCancel)
        }
    }

    private fun enqueueBackupSync() {
        runCatching {
            val constraints = androidx.work.Constraints.Builder()
                .setRequiredNetworkType(androidx.work.NetworkType.CONNECTED)
                .build()
            val req = androidx.work.OneTimeWorkRequestBuilder<com.company.attendance.sync.work.AttendanceSyncWorker>()
                .setConstraints(constraints)
                .build()
            androidx.work.WorkManager.getInstance(context).enqueue(req)
        }
    }

    override fun onCleared() {
        super.onCleared()
        capturedPhotoBitmap = null
        faceVerifier.releaseResources()
    }
}
