package com.company.attendance.core.interfaces

import android.graphics.Bitmap

data class EvidenceFrameBytes(
    val frameIndex: Int,
    val jpegBytes: ByteArray,
    val frameScore: Float
)

/**
 * Result of a fast YuNet-only face check on a camera preview frame.
 */
sealed interface FaceDetectionCheck {
    data class ClearSingleFace(val confidence: Float) : FaceDetectionCheck
    data object NoFace : FaceDetectionCheck
    data class MultipleFaces(val count: Int) : FaceDetectionCheck
    data object FaceUnclearOrTooSmall : FaceDetectionCheck
    data object EngineNotReady : FaceDetectionCheck
}

/**
 * Result returned by the single-photo face verification pipeline.
 */
sealed interface FaceVerificationResult {
    data class Match(
        val score: Float,
        val threshold: Float,
        val alignedFaceBitmap: Bitmap,
        val embedding: FloatArray,
        val frameScores: List<Float> = listOf(score),
        val evidenceFrames: List<EvidenceFrameBytes> = emptyList()
    ) : FaceVerificationResult {
        override fun equals(other: Any?): Boolean {
            if (this === other) return true
            if (other !is Match) return false
            return score == other.score &&
                threshold == other.threshold &&
                embedding.contentEquals(other.embedding) &&
                frameScores == other.frameScores
        }

        override fun hashCode(): Int =
            31 * (31 * score.hashCode() + embedding.contentHashCode()) + frameScores.hashCode()
    }

    data class Mismatch(
        val score: Float,
        val threshold: Float,
        val bestFrameBitmap: Bitmap?,
        val frameScores: List<Float> = listOf(score)
    ) : FaceVerificationResult

    data object NoFaceDetected : FaceVerificationResult

    data class MultipleFacesDetected(val faceCount: Int) : FaceVerificationResult

    data class ModelMissingOrCorrupt(val missingModels: List<String>) : FaceVerificationResult

    data class Error(val throwable: Throwable, val message: String) : FaceVerificationResult
}

/**
 * Contract for the on-device OpenCV YuNet + SFace single-photo face pipeline.
 */
interface FaceVerifier {
    val modelVersion: String
        get() = MODEL_VERSION

    suspend fun areModelsReady(): Boolean

    suspend fun prepare(): Boolean

    suspend fun extractReferenceEmbedding(image: Bitmap): Result<FloatArray>

    suspend fun detectSingleClearFace(image: Bitmap): FaceDetectionCheck

    suspend fun verifySinglePhoto(
        image: Bitmap,
        referenceEmbedding: FloatArray,
        threshold: Float,
        captureEvidence: Boolean = false
    ): FaceVerificationResult

    fun releaseResources()

    companion object {
        const val MODEL_VERSION = "yunet_2023mar_sface_2021dec_int8_v1"
        const val EMBEDDING_DIM = 128
    }
}
