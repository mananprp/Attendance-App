package com.company.attendance.face.verifier

import android.content.Context
import android.graphics.Bitmap
import android.graphics.RectF
import android.util.Log
import com.company.attendance.core.interfaces.EvidenceFrameBytes
import com.company.attendance.core.interfaces.FaceDetectionCheck
import com.company.attendance.core.interfaces.FaceVerificationResult
import com.company.attendance.core.interfaces.FaceVerifier
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.opencv.android.OpenCVLoader
import org.opencv.android.Utils
import org.opencv.core.CvType
import org.opencv.core.Mat
import org.opencv.core.Size
import org.opencv.imgproc.Imgproc
import org.opencv.objdetect.FaceDetectorYN
import org.opencv.objdetect.FaceRecognizerSF
import java.io.File
import java.io.FileOutputStream
import kotlin.math.max
import kotlin.math.min

class FaceVerifierImpl(
    private val context: Context
) : FaceVerifier {

    private val engineMutex = Mutex()

    @Volatile
    private var openCvLoaded = false

    @Volatile
    private var faceDetector: FaceDetectorYN? = null

    @Volatile
    private var faceRecognizer: FaceRecognizerSF? = null

    override suspend fun areModelsReady(): Boolean = withContext(Dispatchers.IO) {
        try {
            val assets = context.assets.list(MODELS_ASSET_DIR)?.toSet() ?: emptySet()
            assets.contains(YUNET_FILE_NAME) && assets.contains(SFACE_FILE_NAME)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to check model assets", e)
            false
        }
    }

    override suspend fun prepare(): Boolean = withContext(Dispatchers.IO) {
        engineMutex.withLock {
            ensureInitializedLocked()
        }
    }

    override suspend fun extractReferenceEmbedding(image: Bitmap): Result<FloatArray> = withContext(Dispatchers.Default) {
        engineMutex.withLock {
            if (!ensureInitializedLocked()) {
                return@withContext Result.failure(
                    IllegalStateException("OpenCV YuNet/SFace models failed to initialize")
                )
            }
            val detector = faceDetector!!
            val recognizer = faceRecognizer!!

            var bgrMat: Mat? = null
            var faces: Mat? = null
            var alignedFace: Mat? = null
            var featureMat: Mat? = null
            val (scaledBitmap, recycledNeeded) = scaleDownIfNeeded(image, MAX_PROCESS_DIM)

            try {
                bgrMat = bitmapToBgrMat(scaledBitmap)
                detector.setInputSize(Size(bgrMat.cols().toDouble(), bgrMat.rows().toDouble()))
                faces = Mat()
                detector.detect(bgrMat, faces)

                val count = faces.rows()
                if (count == 0) {
                    return@withContext Result.failure(IllegalArgumentException("No face found in profile photo"))
                }
                if (count > 1) {
                    return@withContext Result.failure(IllegalArgumentException("More than one face in profile photo"))
                }

                val faceRow = faces.row(0)
                try {
                    val w = faceRow.get(0, 2)[0].toFloat()
                    val h = faceRow.get(0, 3)[0].toFloat()
                    val score = faceRow.get(0, 14)[0].toFloat()

                    if (score < MIN_DETECTION_SCORE) {
                        return@withContext Result.failure(IllegalArgumentException("Face in profile photo is unclear"))
                    }
                    if (min(w, h) < MIN_FACE_SIZE_PX) {
                        return@withContext Result.failure(IllegalArgumentException("Face in profile photo is too small"))
                    }

                    alignedFace = Mat()
                    recognizer.alignCrop(bgrMat, faceRow, alignedFace)

                    featureMat = Mat()
                    recognizer.feature(alignedFace, featureMat)

                    val floats = FloatArray(FaceVerifier.EMBEDDING_DIM)
                    featureMat.get(0, 0, floats)
                    Result.success(floats)
                } finally {
                    faceRow.release()
                }
            } catch (e: Exception) {
                Log.e(TAG, "extractReferenceEmbedding failed", e)
                Result.failure(e)
            } finally {
                featureMat?.release()
                alignedFace?.release()
                faces?.release()
                bgrMat?.release()
                if (recycledNeeded) scaledBitmap.recycle()
            }
        }
    }

    override suspend fun detectSingleClearFace(image: Bitmap): FaceDetectionCheck = withContext(Dispatchers.Default) {
        engineMutex.withLock {
            if (!ensureInitializedLocked()) {
                return@withContext FaceDetectionCheck.EngineNotReady
            }
            val detector = faceDetector!!

            var bgrMat: Mat? = null
            var faces: Mat? = null
            val (scaledBitmap, recycledNeeded) = scaleDownIfNeeded(image, MAX_PREVIEW_DIM)

            try {
                bgrMat = bitmapToBgrMat(scaledBitmap)
                detector.setInputSize(Size(bgrMat.cols().toDouble(), bgrMat.rows().toDouble()))
                faces = Mat()
                detector.detect(bgrMat, faces)

                val count = faces.rows()
                when {
                    count == 0 -> FaceDetectionCheck.NoFace
                    count > 1 -> FaceDetectionCheck.MultipleFaces(count)
                    else -> {
                        val w = faces.get(0, 2)[0].toFloat()
                        val h = faces.get(0, 3)[0].toFloat()
                        val score = faces.get(0, 14)[0].toFloat()
                        if (score < MIN_DETECTION_SCORE || min(w, h) < MIN_PREVIEW_FACE_SIZE_PX) {
                            FaceDetectionCheck.FaceUnclearOrTooSmall
                        } else {
                            FaceDetectionCheck.ClearSingleFace(score)
                        }
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "detectSingleClearFace error: ${e.message}")
                FaceDetectionCheck.NoFace
            } finally {
                faces?.release()
                bgrMat?.release()
                if (recycledNeeded) scaledBitmap.recycle()
            }
        }
    }

    override suspend fun verifySinglePhoto(
        image: Bitmap,
        referenceEmbedding: FloatArray,
        threshold: Float,
        captureEvidence: Boolean
    ): FaceVerificationResult = withContext(Dispatchers.Default) {
        if (referenceEmbedding.size != FaceVerifier.EMBEDDING_DIM) {
            return@withContext FaceVerificationResult.Error(
                IllegalStateException("Incompatible reference embedding size: ${referenceEmbedding.size}"),
                "Reference embedding is incompatible with current face model. Refresh profile photo."
            )
        }

        engineMutex.withLock {
            if (!ensureInitializedLocked()) {
                return@withContext FaceVerificationResult.ModelMissingOrCorrupt(
                    listOf(YUNET_FILE_NAME, SFACE_FILE_NAME)
                )
            }
            val detector = faceDetector!!
            val recognizer = faceRecognizer!!

            var bgrMat: Mat? = null
            var faces: Mat? = null
            var alignedFace: Mat? = null
            var liveFeatureMat: Mat? = null
            var refFeatureMat: Mat? = null
            val (scaledBitmap, recycledNeeded) = scaleDownIfNeeded(image, MAX_PROCESS_DIM)

            try {
                bgrMat = bitmapToBgrMat(scaledBitmap)
                detector.setInputSize(Size(bgrMat.cols().toDouble(), bgrMat.rows().toDouble()))
                faces = Mat()
                detector.detect(bgrMat, faces)

                val count = faces.rows()
                if (count == 0) {
                    return@withContext FaceVerificationResult.NoFaceDetected
                }
                if (count > 1) {
                    return@withContext FaceVerificationResult.MultipleFacesDetected(count)
                }

                val faceRow = faces.row(0)
                try {
                    val x = faceRow.get(0, 0)[0].toFloat()
                    val y = faceRow.get(0, 1)[0].toFloat()
                    val w = faceRow.get(0, 2)[0].toFloat()
                    val h = faceRow.get(0, 3)[0].toFloat()
                    val detScore = faceRow.get(0, 14)[0].toFloat()

                    if (detScore < MIN_DETECTION_SCORE || min(w, h) < MIN_FACE_SIZE_PX) {
                        return@withContext FaceVerificationResult.NoFaceDetected
                    }

                    alignedFace = Mat()
                    recognizer.alignCrop(bgrMat, faceRow, alignedFace)

                    liveFeatureMat = Mat()
                    recognizer.feature(alignedFace, liveFeatureMat)

                    refFeatureMat = Mat(1, FaceVerifier.EMBEDDING_DIM, CvType.CV_32F)
                    refFeatureMat.put(0, 0, referenceEmbedding)

                    val cosineScore = recognizer.match(
                        refFeatureMat,
                        liveFeatureMat,
                        FaceRecognizerSF.FR_COSINE
                    ).toFloat()

                    val liveFloats = FloatArray(FaceVerifier.EMBEDDING_DIM)
                    liveFeatureMat.get(0, 0, liveFloats)

                    val alignedBitmap = matBgrToBitmap(alignedFace)
                    val bbox = RectF(x, y, x + w, y + h)

                    if (cosineScore >= threshold) {
                        val evidence = if (captureEvidence) {
                            EvidenceFrameEncoder.encodeFaceCenteredJpeg(scaledBitmap, bbox)?.let { bytes ->
                                listOf(EvidenceFrameBytes(frameIndex = 1, jpegBytes = bytes, frameScore = cosineScore))
                            } ?: emptyList()
                        } else {
                            emptyList()
                        }
                        FaceVerificationResult.Match(
                            score = cosineScore,
                            threshold = threshold,
                            alignedFaceBitmap = alignedBitmap,
                            embedding = liveFloats,
                            frameScores = listOf(cosineScore),
                            evidenceFrames = evidence
                        )
                    } else {
                        FaceVerificationResult.Mismatch(
                            score = cosineScore,
                            threshold = threshold,
                            bestFrameBitmap = alignedBitmap,
                            frameScores = listOf(cosineScore)
                        )
                    }
                } finally {
                    faceRow.release()
                }
            } catch (e: Exception) {
                Log.e(TAG, "verifySinglePhoto failed", e)
                FaceVerificationResult.Error(e, e.message ?: "Face verification error")
            } finally {
                refFeatureMat?.release()
                liveFeatureMat?.release()
                alignedFace?.release()
                faces?.release()
                bgrMat?.release()
                if (recycledNeeded) scaledBitmap.recycle()
            }
        }
    }

    override fun releaseResources() {
        faceDetector = null
        faceRecognizer = null
    }

    private fun ensureInitializedLocked(): Boolean {
        if (faceDetector != null && faceRecognizer != null) return true

        if (!openCvLoaded) {
            openCvLoaded = try {
                OpenCVLoader.initLocal()
            } catch (t: Throwable) {
                Log.e(TAG, "OpenCVLoader.initLocal() threw", t)
                false
            }
            if (!openCvLoaded) {
                Log.e(TAG, "OpenCV native library failed to load")
                return false
            }
        }

        return try {
            val yunetPath = copyModelAssetIfNeeded(YUNET_FILE_NAME)
            val sfacePath = copyModelAssetIfNeeded(SFACE_FILE_NAME)

            if (faceDetector == null) {
                faceDetector = FaceDetectorYN.create(
                    yunetPath,
                    "",
                    Size(640.0, 640.0),
                    MIN_DETECTION_SCORE,
                    NMS_THRESHOLD,
                    TOP_K
                )
            }
            if (faceRecognizer == null) {
                faceRecognizer = FaceRecognizerSF.create(
                    sfacePath,
                    ""
                )
            }
            true
        } catch (t: Throwable) {
            Log.e(TAG, "Failed to create FaceDetectorYN / FaceRecognizerSF (int8)", t)
            faceDetector = null
            faceRecognizer = null
            false
        }
    }

    private fun copyModelAssetIfNeeded(fileName: String): String {
        val modelsDir = File(context.filesDir, MODELS_ASSET_DIR).apply { mkdirs() }
        val outFile = File(modelsDir, fileName)
        val assetPath = "$MODELS_ASSET_DIR/$fileName"

        val assetSize = try {
            context.assets.openFd(assetPath).use { it.length }
        } catch (_: Exception) {
            -1L
        }

        if (outFile.exists() && outFile.length() > 0L && (assetSize <= 0L || outFile.length() == assetSize)) {
            return outFile.absolutePath
        }

        context.assets.open(assetPath).use { input ->
            FileOutputStream(outFile).use { output ->
                input.copyTo(output)
            }
        }
        return outFile.absolutePath
    }

    private fun scaleDownIfNeeded(bitmap: Bitmap, maxDim: Int): Pair<Bitmap, Boolean> {
        val longSide = max(bitmap.width, bitmap.height)
        if (longSide <= maxDim) return bitmap to false
        val scale = maxDim.toFloat() / longSide.toFloat()
        val targetW = (bitmap.width * scale).toInt().coerceAtLeast(1)
        val targetH = (bitmap.height * scale).toInt().coerceAtLeast(1)
        return Bitmap.createScaledBitmap(bitmap, targetW, targetH, true) to true
    }

    private fun bitmapToBgrMat(bitmap: Bitmap): Mat {
        val argbBitmap = if (bitmap.config == Bitmap.Config.ARGB_8888) {
            bitmap
        } else {
            bitmap.copy(Bitmap.Config.ARGB_8888, false)
        }
        val rgbaMat = Mat()
        val bgrMat = Mat()
        try {
            Utils.bitmapToMat(argbBitmap, rgbaMat)
            Imgproc.cvtColor(rgbaMat, bgrMat, Imgproc.COLOR_RGBA2BGR)
            return bgrMat
        } finally {
            rgbaMat.release()
            if (argbBitmap !== bitmap) argbBitmap.recycle()
        }
    }

    private fun matBgrToBitmap(bgrMat: Mat): Bitmap {
        val rgbaMat = Mat()
        try {
            Imgproc.cvtColor(bgrMat, rgbaMat, Imgproc.COLOR_BGR2RGBA)
            val bmp = Bitmap.createBitmap(rgbaMat.cols(), rgbaMat.rows(), Bitmap.Config.ARGB_8888)
            Utils.matToBitmap(rgbaMat, bmp)
            return bmp
        } finally {
            rgbaMat.release()
        }
    }

    companion object {
        private const val TAG = "FaceVerifierImpl"
        private const val MODELS_ASSET_DIR = "models"
        const val YUNET_FILE_NAME = "face_detection_yunet_2023mar.onnx"
        const val SFACE_FILE_NAME = "face_recognition_sface_2021dec_int8.onnx"

        private const val MAX_PROCESS_DIM = 960
        private const val MAX_PREVIEW_DIM = 640
        private const val MIN_DETECTION_SCORE = 0.7f
        private const val NMS_THRESHOLD = 0.3f
        private const val TOP_K = 50
        private const val MIN_FACE_SIZE_PX = 60f
        private const val MIN_PREVIEW_FACE_SIZE_PX = 50f
    }
}
