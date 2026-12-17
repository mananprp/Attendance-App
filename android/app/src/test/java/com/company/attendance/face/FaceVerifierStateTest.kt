package com.company.attendance.face

import android.content.Context
import android.graphics.Bitmap
import com.company.attendance.core.interfaces.FaceVerificationResult
import com.company.attendance.core.interfaces.FaceVerifier
import com.company.attendance.face.verifier.FaceVerifierImpl
import io.mockk.mockk
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class FaceVerifierStateTest {

    private lateinit var mockContext: Context
    private lateinit var faceVerifier: FaceVerifierImpl

    @Before
    fun setUp() {
        mockContext = mockk(relaxed = true)
        faceVerifier = FaceVerifierImpl(context = mockContext)
    }

    @Test
    fun testVerifySinglePhotoRejectsIncompatibleEmbeddingSize() = runTest {
        val result = faceVerifier.verifySinglePhoto(
            image = mockk(relaxed = true),
            referenceEmbedding = FloatArray(512), // Old ArcFace 512-d embedding
            threshold = 0.38f
        )

        assertTrue(result is FaceVerificationResult.Error)
        val err = result as FaceVerificationResult.Error
        assertTrue(err.message.contains("incompatible", ignoreCase = true))
    }

    @Test
    fun testModelVersionMatchesConstant() {
        assertEquals(FaceVerifier.MODEL_VERSION, faceVerifier.modelVersion)
        assertEquals(128, FaceVerifier.EMBEDDING_DIM)
    }

    @Test
    fun testMatchResultEqualsAndHashCode() {
        val bitmap = mockk<Bitmap>()
        val emb1 = floatArrayOf(0.1f, 0.2f, 0.3f)
        val emb2 = floatArrayOf(0.1f, 0.2f, 0.3f)

        val m1 = FaceVerificationResult.Match(0.85f, 0.38f, bitmap, emb1)
        val m2 = FaceVerificationResult.Match(0.85f, 0.38f, bitmap, emb2)
        val m3 = FaceVerificationResult.Match(0.75f, 0.38f, bitmap, emb2)

        assertEquals(m1, m2)
        assertEquals(m1.hashCode(), m2.hashCode())
        assertNotEquals(m1, m3)
    }
}
