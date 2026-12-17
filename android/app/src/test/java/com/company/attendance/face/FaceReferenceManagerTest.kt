package com.company.attendance.face

import android.content.Context
import android.graphics.Bitmap
import com.company.attendance.core.database.dao.UserLocalDao
import com.company.attendance.core.database.entity.UserLocalEntity
import com.company.attendance.core.interfaces.FaceVerifier
import com.company.attendance.core.network.AttendanceApiService
import com.company.attendance.core.network.model.PhotoDetailResponseDto
import com.company.attendance.core.storage.TokenStorage
import com.company.attendance.face.reference.FaceReferenceManager
import com.company.attendance.face.reference.ReferenceResult
import com.company.attendance.face.reference.EmbeddingVerificationResult
import com.company.attendance.feature.punch.capture.CameraCaptureUtils
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkStatic
import io.mockk.unmockkStatic
import io.mockk.verify
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import retrofit2.Response as RetrofitResponse
import java.io.File
import java.security.MessageDigest

@OptIn(ExperimentalCoroutinesApi::class)
class FaceReferenceManagerTest {

    private val context: Context = mockk(relaxed = true)
    private val tokenStorage: TokenStorage = mockk(relaxed = true)
    private val apiService: AttendanceApiService = mockk(relaxed = true)
    private val okHttpClient: OkHttpClient = mockk(relaxed = true)
    private val faceVerifier: FaceVerifier = mockk(relaxed = true)
    private val userLocalDao: UserLocalDao = mockk(relaxed = true)

    private lateinit var tempDir: File
    private lateinit var manager: FaceReferenceManager

    private val sampleEmbeddingFloats = FloatArray(128) { 0.1f }
    private val sampleEmbeddingBytes = CameraCaptureUtils.floatArrayToByteArray(sampleEmbeddingFloats)

    private fun sha256Hex(bytes: ByteArray): String {
        val md = MessageDigest.getInstance("SHA-256")
        return md.digest(bytes).joinToString("") { "%02x".format(it) }
    }

    @Before
    fun setUp() {
        tempDir = File.createTempFile("test_ref", "dir").parentFile!!
        every { context.filesDir } returns tempDir

        every { tokenStorage.getToken() } returns "mock-token-xyz"
        every { tokenStorage.getSessionId() } returns "session-123"
        every { tokenStorage.getUserId() } returns "EMP1001"
        every { faceVerifier.modelVersion } returns FaceVerifier.MODEL_VERSION

        manager = FaceReferenceManager(
            context = context,
            tokenStorage = tokenStorage,
            apiService = apiService,
            okHttpClient = okHttpClient,
            faceVerifier = faceVerifier,
            userLocalDao = userLocalDao
        )
    }

    @After
    fun tearDown() {
        manager.cancelAll()
        val file = File(tempDir, "profile_EMP1001.jpg")
        if (file.exists()) file.delete()
    }

    @Test
    fun `ensureReference saves file with exact SHA-256 and validateLocalReference passes offline`() = runTest {
        val testBytes = byteArrayOf(10, 20, 30, 40, 50, 60, 70, 80)
        val testHash = sha256Hex(testBytes)

        val photoDto = PhotoDetailResponseDto(
            userId = "EMP1001",
            version = 1,
            photoUrl = "/files/profile_1.jpg",
            hash = testHash
        )
        coEvery { apiService.getActivePhotoWithToken("Bearer mock-token-xyz") } returns RetrofitResponse.success(photoDto)

        val mockCall = mockk<Call>()
        val okResponse = Response.Builder()
            .request(Request.Builder().url("http://localhost/files/profile_1.jpg").build())
            .protocol(Protocol.HTTP_1_1)
            .code(200)
            .message("OK")
            .body(testBytes.toResponseBody())
            .build()

        every { okHttpClient.newCall(any()) } returns mockCall
        every { mockCall.execute() } returns okResponse

        mockkStatic(android.graphics.BitmapFactory::class)
        val dummyBitmap = mockk<Bitmap>(relaxed = true)
        every { android.graphics.BitmapFactory.decodeByteArray(any(), any(), any()) } returns dummyBitmap
        coEvery { faceVerifier.extractReferenceEmbedding(dummyBitmap) } returns Result.success(sampleEmbeddingFloats)

        val result = manager.ensureReference("EMP1001")
        assertTrue(result is ReferenceResult.Success)

        // Verify photo file saved with exact bytes and hash
        val savedFile = File(tempDir, "profile_EMP1001.jpg")
        assertTrue(savedFile.exists())
        assertEquals(testHash, FaceReferenceManager.computeFileSha256Hex(savedFile))

        // Offline validation: simulate offline with no network
        val userEntity = UserLocalEntity(
            userId = "EMP1001",
            displayName = "Alice",
            photoChangeUsed = false,
            hasPhoto = true,
            referenceEmbedding = sampleEmbeddingBytes,
            ownerUserId = "EMP1001",
            photoVersion = 1,
            photoHash = testHash,
            embeddingModelVersion = FaceVerifier.MODEL_VERSION,
            updatedAt = System.currentTimeMillis()
        )
        coEvery { userLocalDao.getUserDirect("EMP1001") } returns userEntity
        every { tokenStorage.getActivePhotoVersion() } returns 1

        val isValidOffline = manager.validateLocalReference("EMP1001")
        assertTrue(isValidOffline)

        unmockkStatic(android.graphics.BitmapFactory::class)
    }

    @Test
    fun `ensureReference fails closed when server photo has missing userId`() = runTest {
        val photoDto = PhotoDetailResponseDto(
            userId = null, // Missing userId!
            version = 1,
            photoUrl = "/files/profile_1.jpg",
            hash = "somehash"
        )
        coEvery { apiService.getActivePhotoWithToken("Bearer mock-token-xyz") } returns RetrofitResponse.success(photoDto)

        val result = manager.ensureReference("EMP1001", force = true)
        assertTrue(result is ReferenceResult.Failure.MissingOwner)
        verify(exactly = 0) { okHttpClient.newCall(any()) }
    }

    @Test
    fun `ensureReference fails closed when server photo has mismatched userId`() = runTest {
        val photoDto = PhotoDetailResponseDto(
            userId = "EMP9999", // Different user!
            version = 1,
            photoUrl = "/files/profile_1.jpg",
            hash = "somehash"
        )
        coEvery { apiService.getActivePhotoWithToken("Bearer mock-token-xyz") } returns RetrofitResponse.success(photoDto)

        val result = manager.ensureReference("EMP1001", force = true)
        assertTrue(result is ReferenceResult.Failure.OwnerMismatch)
        val failure = result as ReferenceResult.Failure.OwnerMismatch
        assertEquals("EMP1001", failure.expected)
        assertEquals("EMP9999", failure.actual)
        verify(exactly = 0) { okHttpClient.newCall(any()) }
    }

    @Test
    fun `ensureReference fails closed when downloaded photo hash does not match expected hash`() = runTest {
        val testBytes = byteArrayOf(1, 2, 3, 4)
        val wrongHash = "0000000000000000000000000000000000000000000000000000000000000000"

        val photoDto = PhotoDetailResponseDto(
            userId = "EMP1001",
            version = 1,
            photoUrl = "/files/profile_1.jpg",
            hash = wrongHash
        )
        coEvery { apiService.getActivePhotoWithToken("Bearer mock-token-xyz") } returns RetrofitResponse.success(photoDto)

        val mockCall = mockk<Call>()
        val okResponse = Response.Builder()
            .request(Request.Builder().url("http://localhost/files/profile_1.jpg").build())
            .protocol(Protocol.HTTP_1_1)
            .code(200)
            .message("OK")
            .body(testBytes.toResponseBody())
            .build()

        every { okHttpClient.newCall(any()) } returns mockCall
        every { mockCall.execute() } returns okResponse

        val result = manager.ensureReference("EMP1001", force = true)
        assertTrue(result is ReferenceResult.Failure.HashMismatch)
    }

    @Test
    fun `syncPhotoReferenceState does not update tokenStorage on refresh failure`() = runTest {
        val serverPhoto = PhotoDetailResponseDto(
            userId = "EMP1001",
            version = 2, // New version on server
            photoUrl = "/files/profile_2.jpg",
            hash = "newhash123"
        )
        coEvery { apiService.getActivePhotoWithToken("Bearer mock-token-xyz") } returns RetrofitResponse.success(serverPhoto)

        // Existing local reference has version 1
        val userEntity = UserLocalEntity(
            userId = "EMP1001",
            displayName = "Alice",
            photoChangeUsed = false,
            hasPhoto = true,
            referenceEmbedding = sampleEmbeddingBytes,
            ownerUserId = "EMP1001",
            photoVersion = 1,
            photoHash = "oldhash",
            embeddingModelVersion = FaceVerifier.MODEL_VERSION,
            updatedAt = System.currentTimeMillis()
        )
        coEvery { userLocalDao.getUserDirect("EMP1001") } returns userEntity

        // Photo download fails with network error
        val mockCall = mockk<Call>()
        every { okHttpClient.newCall(any()) } returns mockCall
        every { mockCall.execute() } throws java.io.IOException("Network unavailable")

        val synced = manager.syncPhotoReferenceState("EMP1001")
        assertFalse(synced)

        // Should NOT update tokenStorage with version 2
        verify(exactly = 0) { tokenStorage.updateHasPhoto(true, 2, "newhash123") }
    }

    @Test
    fun `verifyEmbeddingMatchesPhoto deletes reference on mismatch`() = runTest {
        val testBytes = byteArrayOf(10, 20, 30, 40)
        val testHash = sha256Hex(testBytes)

        val photoFile = File(tempDir, "profile_EMP1001.jpg")
        photoFile.writeBytes(testBytes)

        val storedFloats = FloatArray(128) { 1.0f }
        val storedBytes = CameraCaptureUtils.floatArrayToByteArray(storedFloats)

        val userEntity = UserLocalEntity(
            userId = "EMP1001",
            displayName = "Alice",
            photoChangeUsed = false,
            hasPhoto = true,
            referenceEmbedding = storedBytes,
            ownerUserId = "EMP1001",
            photoVersion = 1,
            photoHash = testHash,
            embeddingModelVersion = FaceVerifier.MODEL_VERSION,
            updatedAt = System.currentTimeMillis()
        )
        coEvery { userLocalDao.getUserDirect("EMP1001") } returns userEntity
        every { tokenStorage.getActivePhotoVersion() } returns 1

        mockkStatic(android.graphics.BitmapFactory::class)
        val dummyBitmap = mockk<Bitmap>(relaxed = true)
        every { android.graphics.BitmapFactory.decodeFile(photoFile.absolutePath) } returns dummyBitmap

        // Extracted embedding has orthogonal vector (similarity = 0.0 < 0.99)
        val extractedFloats = FloatArray(128) { if (it % 2 == 0) -1.0f else 1.0f }
        coEvery { faceVerifier.extractReferenceEmbedding(dummyBitmap) } returns Result.success(extractedFloats)

        val result = manager.verifyEmbeddingMatchesPhoto("EMP1001")
        assertEquals(EmbeddingVerificationResult.Mismatch, result)

        // File and DB reference must be cleared
        assertFalse(photoFile.exists())
        coVerify { userLocalDao.clearReference("EMP1001") }
        verify { tokenStorage.updateHasPhoto(false, null, null) }

        unmockkStatic(android.graphics.BitmapFactory::class)
    }

    @Test
    fun `verifyEmbeddingMatchesPhoto does not delete reference on technical extraction failure`() = runTest {
        val testBytes = byteArrayOf(10, 20, 30, 40)
        val testHash = sha256Hex(testBytes)

        val photoFile = File(tempDir, "profile_EMP1001.jpg")
        photoFile.writeBytes(testBytes)

        val storedFloats = FloatArray(128) { 1.0f }
        val storedBytes = CameraCaptureUtils.floatArrayToByteArray(storedFloats)

        val userEntity = UserLocalEntity(
            userId = "EMP1001",
            displayName = "Alice",
            photoChangeUsed = false,
            hasPhoto = true,
            referenceEmbedding = storedBytes,
            ownerUserId = "EMP1001",
            photoVersion = 1,
            photoHash = testHash,
            embeddingModelVersion = FaceVerifier.MODEL_VERSION,
            updatedAt = System.currentTimeMillis()
        )
        coEvery { userLocalDao.getUserDirect("EMP1001") } returns userEntity
        every { tokenStorage.getActivePhotoVersion() } returns 1

        mockkStatic(android.graphics.BitmapFactory::class)
        val dummyBitmap = mockk<Bitmap>(relaxed = true)
        every { android.graphics.BitmapFactory.decodeFile(photoFile.absolutePath) } returns dummyBitmap

        // Model extraction fails due to missing model or ONNX error
        coEvery { faceVerifier.extractReferenceEmbedding(dummyBitmap) } returns Result.failure(IllegalStateException("ONNX model not loaded"))

        val result = manager.verifyEmbeddingMatchesPhoto("EMP1001")
        assertTrue(result is EmbeddingVerificationResult.Unverifiable)

        // Local data must NOT be wiped
        assertTrue(photoFile.exists())
        coVerify(exactly = 0) { userLocalDao.clearReference("EMP1001") }
        verify(exactly = 0) { tokenStorage.updateHasPhoto(false, null, null) }

        unmockkStatic(android.graphics.BitmapFactory::class)
    }

    @Test
    fun `verifyEmbeddingMatchesPhoto succeeds and caches on similarity above 0_99`() = runTest {
        val testBytes = byteArrayOf(10, 20, 30, 40)
        val testHash = sha256Hex(testBytes)

        val photoFile = File(tempDir, "profile_EMP1001.jpg")
        photoFile.writeBytes(testBytes)

        val storedFloats = FloatArray(128) { 1.0f }
        val storedBytes = CameraCaptureUtils.floatArrayToByteArray(storedFloats)

        val userEntity = UserLocalEntity(
            userId = "EMP1001",
            displayName = "Alice",
            photoChangeUsed = false,
            hasPhoto = true,
            referenceEmbedding = storedBytes,
            ownerUserId = "EMP1001",
            photoVersion = 1,
            photoHash = testHash,
            embeddingModelVersion = FaceVerifier.MODEL_VERSION,
            updatedAt = System.currentTimeMillis()
        )
        coEvery { userLocalDao.getUserDirect("EMP1001") } returns userEntity
        every { tokenStorage.getActivePhotoVersion() } returns 1

        mockkStatic(android.graphics.BitmapFactory::class)
        val dummyBitmap = mockk<Bitmap>(relaxed = true)
        every { android.graphics.BitmapFactory.decodeFile(photoFile.absolutePath) } returns dummyBitmap

        // Similarity is 1.0 >= 0.99
        coEvery { faceVerifier.extractReferenceEmbedding(dummyBitmap) } returns Result.success(storedFloats)

        val result = manager.verifyEmbeddingMatchesPhoto("EMP1001")
        assertEquals(EmbeddingVerificationResult.Verified, result)
        assertTrue(photoFile.exists())

        // Calling again should return cached Verified without re-calling faceVerifier
        val resultCached = manager.verifyEmbeddingMatchesPhoto("EMP1001")
        assertEquals(EmbeddingVerificationResult.Verified, resultCached)
        coVerify(exactly = 1) { faceVerifier.extractReferenceEmbedding(dummyBitmap) }

        unmockkStatic(android.graphics.BitmapFactory::class)
    }

    @Test
    fun `syncPhotoReferenceState keeps local data on 400 but wipes on 404`() = runTest {
        val testBytes = byteArrayOf(10, 20, 30, 40)
        val testHash = sha256Hex(testBytes)
        val photoFile = File(tempDir, "profile_EMP1001.jpg")
        photoFile.writeBytes(testBytes)

        val storedBytes = CameraCaptureUtils.floatArrayToByteArray(sampleEmbeddingFloats)
        val userEntity = UserLocalEntity(
            userId = "EMP1001",
            displayName = "Alice",
            photoChangeUsed = false,
            hasPhoto = true,
            referenceEmbedding = storedBytes,
            ownerUserId = "EMP1001",
            photoVersion = 1,
            photoHash = testHash,
            embeddingModelVersion = FaceVerifier.MODEL_VERSION,
            updatedAt = System.currentTimeMillis()
        )
        coEvery { userLocalDao.getUserDirect("EMP1001") } returns userEntity
        every { tokenStorage.getActivePhotoVersion() } returns 1

        // 1. On HTTP 400 Bad Request: keep local data, do NOT clear
        val error400Body = "Bad Request".toResponseBody()
        coEvery { apiService.getActivePhotoWithToken("Bearer mock-token-xyz") } returns RetrofitResponse.error(400, error400Body)

        val synced400 = manager.syncPhotoReferenceState("EMP1001")
        assertTrue(synced400) // validateLocalReference returns true
        assertTrue(photoFile.exists())
        coVerify(exactly = 0) { userLocalDao.clearReference("EMP1001") }

        // 2. On HTTP 404 Not Found: clear local reference
        val error404Body = "Not Found".toResponseBody()
        coEvery { apiService.getActivePhotoWithToken("Bearer mock-token-xyz") } returns RetrofitResponse.error(404, error404Body)

        val synced404 = manager.syncPhotoReferenceState("EMP1001")
        assertFalse(synced404)
        assertFalse(photoFile.exists())
        coVerify(exactly = 1) { userLocalDao.clearReference("EMP1001") }
    }
}
