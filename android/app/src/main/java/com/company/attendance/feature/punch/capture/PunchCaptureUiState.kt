package com.company.attendance.feature.punch.capture

import android.graphics.Bitmap
import com.company.attendance.core.model.PunchType

enum class CaptureStep {
    INITIALIZING,
    READY,
    CAPTURING,
    PROCESSING,
    SUCCESS,
    FAILURE
}

/**
 * UI State for Face Punch Capture Flow.
 */
data class PunchCaptureUiState(
    val step: CaptureStep = CaptureStep.INITIALIZING,
    val punchType: PunchType = PunchType.IN,
    val captureProgress: Float = 0f, // 0.0 to 1.0
    val sampledFramesCount: Int = 0,
    val failureTitle: String = "Verification Failed",
    val failureMessage: String? = null,
    val failureReason: String? = null,
    val matchScore: Float? = null,
    val requiredThreshold: Float = 0.38f,
    val guidanceText: String? = null,
    val failedMatchAttempts: Int = 0,
    val isMaxFailuresReached: Boolean = false,
    val verificationElapsedMs: Long? = null,
    val recordedTimeFormatted: String? = null,
    val recordedDateFormatted: String? = null,
    val isTimeUnverified: Boolean = false,
    val capturedImagePreview: Bitmap? = null,
    val isSavingPunch: Boolean = false,
    val isProxyMode: Boolean = false,
    val targetUserId: String = "",
    val targetUserName: String = "",
    val targetSiteCode: String = "",
    val targetPhotoBitmap: Bitmap? = null,
    val successHeadline: String? = null,
    val syncOutcomeLabel: String? = null,
    val pendingShiftChoices: List<com.company.attendance.core.util.MatchedSiteShift> = emptyList()
)

sealed interface PunchCaptureNavigationEvent {
    data object FinishSuccess : PunchCaptureNavigationEvent
    data object FinishCancel : PunchCaptureNavigationEvent
}
