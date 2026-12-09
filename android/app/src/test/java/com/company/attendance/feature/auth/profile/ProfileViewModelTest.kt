package com.company.attendance.feature.auth.profile

import android.graphics.Bitmap
import app.cash.turbine.test
import com.company.attendance.core.database.dao.DaySummaryDao
import com.company.attendance.core.database.dao.PunchDao
import com.company.attendance.core.database.dao.TrackingDao
import com.company.attendance.core.database.dao.UserLocalDao
import com.company.attendance.core.database.entity.UserLocalEntity
import com.company.attendance.core.interfaces.FaceVerifier
import com.company.attendance.core.model.UserSession
import com.company.attendance.core.util.ImageStorageUtils
import com.company.attendance.core.network.AttendanceApiService
import com.company.attendance.core.network.model.PhotoDetailResponseDto
import com.company.attendance.core.network.model.PhotoUploadResponseDto
import com.company.attendance.core.storage.TokenStorage
import com.company.attendance.feature.auth.profile.model.ProfileNavigationEvent
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import io.mockk.verify
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import retrofit2.Response

import io.mockk.mockkStatic
import io.mockk.unmockkStatic
import androidx.room.withTransaction
import com.company.attendance.core.database.AppDatabase
import com.company.attendance.face.reference.FaceReferenceManager
import com.company.attendance.core.interfaces.SyncScheduler

@OptIn(ExperimentalCoroutinesApi::class)
class ProfileViewModelTest {

    private val testDispatcher = StandardTestDispatcher()

    private val tokenStorage: TokenStorage = mockk(relaxed = true)
    private val userLocalDao: UserLocalDao = mockk(relaxed = true)
    private val punchDao: PunchDao = mockk(relaxed = true)
    private val daySummaryDao: DaySummaryDao = mockk(relaxed = true)
    private val trackingDao: TrackingDao = mockk(relaxed = true)
    private val apiService: AttendanceApiService = mockk()
    private val faceVerifier: FaceVerifier = mockk()
    private val context: android.content.Context = mockk(relaxed = true)
    private val okHttpClient: okhttp3.OkHttpClient = mockk(relaxed = true)
    private val faceReferenceManager: FaceReferenceManager = mockk(relaxed = true)
    private val appDatabase: AppDatabase = mockk(relaxed = true)
    private val syncScheduler: SyncScheduler = mockk(relaxed = true)

    private lateinit var viewModel: ProfileViewModel

    private val initialSession = UserSession(
        userId = "EMP1001",
        displayName = "Alice Smith",
        token = "jwt-test-token",
        photoChangeUsed = false,
        hasPhoto = true,
        activePhotoVersion = 1
    )

    @Before
    fun setUp() {
        Dispatchers.setMain(testDispatcher)
        ImageStorageUtils.defaultDispatcher = testDispatcher
        mockkStatic("androidx.room.RoomDatabaseKt")
        coEvery { appDatabase.withTransaction(any<suspend () -> Unit>()) } coAnswers {
            val block = invocation.args[1] as suspend () -> Unit
            block.invoke()
        }
        coEvery { faceReferenceManager.validateLocalReference(any()) } returns true
        every { tokenStorage.getUserSession() } returns initialSession
        every { tokenStorage.getUserId() } returns initialSession.userId
        every { tokenStorage.getDisplayName() } returns initialSession.displayName
        every { tokenStorage.isPhotoChangeUsed() } returns initialSession.photoChangeUsed
        every { tokenStorage.hasPhoto() } returns initialSession.hasPhoto
        every { tokenStorage.getActivePhotoVersion() } returns initialSession.activePhotoVersion

        val mockUserLocal = UserLocalEntity(
            userId = "EMP1001",
            displayName = "Alice Smith",
            photoChangeUsed = false,
            hasPhoto = true,
            referenceEmbedding = null,
            updatedAt = System.currentTimeMillis()
        )
        coEvery { userLocalDao.getUserDirect(any()) } returns mockUserLocal

        val mockCall = mockk<okhttp3.Call>()
        every { okHttpClient.newCall(any()) } returns mockCall
        val mockOkHttpResponse = mockk<okhttp3.Response>(relaxed = true) {
            every { isSuccessful } returns false
            every { code } returns 404
        }
        every { mockCall.execute() } returns mockOkHttpResponse

        val photoDetail = PhotoDetailResponseDto(
            version = 1,
            photoUrl = "/uploads/profile_1.jpg",
            uploadedAt = "2026-09-30T10:00:00Z",
            hash = "sha256-hash-1"
        )
        coEvery { apiService.getActivePhoto() } returns Response.success(photoDetail)
    }

    @After
    fun tearDown() {
        unmockkStatic("androidx.room.RoomDatabaseKt")
        ImageStorageUtils.defaultDispatcher = Dispatchers.IO
        Dispatchers.resetMain()
    }

    private fun createViewModel(): ProfileViewModel {
        return ProfileViewModel(
            context = context,
            okHttpClient = okHttpClient,
            tokenStorage = tokenStorage,
            userLocalDao = userLocalDao,
            punchDao = punchDao,
            daySummaryDao = daySummaryDao,
            trackingDao = trackingDao,
            apiService = apiService,
            faceVerifier = faceVerifier,
            faceReferenceManager = faceReferenceManager,
            appDatabase = appDatabase,
            syncScheduler = syncScheduler,
            ioDispatcher = testDispatcher
        )
    }

    @Test
    fun `loadUserProfile populates details and fetches active photo`() = runTest {
        viewModel = createViewModel()
        advanceUntilIdle()

        assertEquals("EMP1001", viewModel.uiState.value.userId)
        assertEquals("Alice Smith", viewModel.uiState.value.displayName)
        assertFalse(viewModel.uiState.value.photoChangeUsed)
        assertTrue(viewModel.uiState.value.hasPhoto)
        assertEquals(1, viewModel.uiState.value.activePhotoVersion)
        assertTrue(viewModel.uiState.value.canChangePhoto)
    }


    @Test
    fun `when hasPhoto is false canChangePhoto is false even if photoChangeUsed is false`() = runTest {
        val noPhotoSession = initialSession.copy(hasPhoto = false, activePhotoVersion = null)
        every { tokenStorage.getUserSession() } returns noPhotoSession
        every { tokenStorage.hasPhoto() } returns false
        coEvery { userLocalDao.getUserDirect(any()) } returns UserLocalEntity(
            userId = "EMP1001",
            displayName = "Alice Smith",
            photoChangeUsed = false,
            hasPhoto = false,
            referenceEmbedding = null,
            updatedAt = System.currentTimeMillis()
        )

        viewModel = createViewModel()
        advanceUntilIdle()

        assertFalse(viewModel.uiState.value.hasPhoto)
        assertFalse(viewModel.uiState.value.canChangePhoto)
    }

    @Test
    fun `failed photo download leaves hasPhoto unchanged and does not reset session`() = runTest {
        coEvery { apiService.getActivePhoto() } returns Response.error(404, "{\"code\":\"PHOTO_NOT_FOUND\"}".toResponseBody())

        viewModel = createViewModel()
        advanceUntilIdle()

        // Rule: hasPhoto should keep coming from stored session / server data
        assertTrue(viewModel.uiState.value.hasPhoto)
        verify(exactly = 0) { tokenStorage.updateHasPhoto(false, any()) }
    }

    @Test
    fun `when photoChangeUsed is true canChangePhoto is false and openPhotoCapture is blocked`() = runTest {
        val usedSession = initialSession.copy(photoChangeUsed = true, activePhotoVersion = 2)
        every { tokenStorage.getUserSession() } returns usedSession
        every { tokenStorage.isPhotoChangeUsed() } returns true
        coEvery { userLocalDao.getUserDirect(any()) } returns UserLocalEntity(
            userId = "EMP1001",
            displayName = "Alice Smith",
            photoChangeUsed = true,
            hasPhoto = true,
            referenceEmbedding = null,
            updatedAt = System.currentTimeMillis()
        )

        viewModel = createViewModel()
        advanceUntilIdle()

        assertFalse(viewModel.uiState.value.canChangePhoto)

        viewModel.openPhotoCapture()
        assertFalse(viewModel.uiState.value.isPhotoCaptureOpen)
    }

    @Test
    fun `onNewPhotoCaptured extracts embedding on single face success`() = runTest {
        viewModel = createViewModel()
        advanceUntilIdle()

        val mockBitmap = mockk<Bitmap>(relaxed = true)
        val dummyEmbedding = FloatArray(512) { 0.2f }
        coEvery { faceVerifier.extractReferenceEmbedding(mockBitmap) } returns Result.success(dummyEmbedding)

        viewModel.openPhotoCapture()
        viewModel.onNewPhotoCaptured(mockBitmap)
        advanceUntilIdle()

        assertFalse(viewModel.uiState.value.isAnalyzingFace)
        assertNull(viewModel.uiState.value.faceValidationError)
        assertNotNull(viewModel.uiState.value.extractedNewEmbedding)
    }

    @Test
    fun `confirmPhotoReplacement success updates local Dao and TokenStorage and disables further changes`() = runTest {
        viewModel = createViewModel()
        advanceUntilIdle()

        val mockBitmap = mockk<Bitmap>(relaxed = true)
        every { mockBitmap.compress(any(), any(), any()) } answers {
            val stream = arg<java.io.OutputStream>(2)
            stream.write(byteArrayOf(5, 6, 7, 8))
            true
        }

        val dummyEmbedding = FloatArray(512) { 0.3f }
        coEvery { faceVerifier.extractReferenceEmbedding(mockBitmap) } returns Result.success(dummyEmbedding)

        val replaceResponse = PhotoUploadResponseDto(
            version = 2,
            photoUrl = "/uploads/profile_2.jpg",
            photoChangeUsed = true
        )
        coEvery { apiService.replacePhotoV2(any()) } returns Response.success(replaceResponse)
        coEvery { faceReferenceManager.ensureReference("EMP1001", force = true) } returns com.company.attendance.face.reference.ReferenceResult.Success(
            bitmap = mockBitmap,
            embedding = dummyEmbedding,
            embeddingBytes = byteArrayOf(1, 2),
            photoVersion = 2,
            photoHash = "hash123"
        )

        viewModel.openPhotoCapture()
        viewModel.onNewPhotoCaptured(mockBitmap)
        advanceUntilIdle()

        viewModel.confirmPhotoReplacement()
        advanceUntilIdle()

        assertFalse(viewModel.uiState.value.isReplacingPhoto)
        assertTrue(viewModel.uiState.value.photoChangeUsed)
        assertEquals(2, viewModel.uiState.value.activePhotoVersion)
        assertFalse(viewModel.uiState.value.canChangePhoto)
        assertFalse(viewModel.uiState.value.isPhotoCaptureOpen)
        assertNotNull(viewModel.uiState.value.successMessage)

        coVerify { faceReferenceManager.ensureReference("EMP1001", force = true) }
        verify { tokenStorage.updatePhotoChangeUsed(true) }
        coVerify { userLocalDao.updatePhotoChangeUsed("EMP1001", true, any()) }
    }

    @Test
    fun `confirmPhotoReplacement 403 Forbidden locks photoChangeUsed locally`() = runTest {
        viewModel = createViewModel()
        advanceUntilIdle()

        val mockBitmap = mockk<Bitmap>(relaxed = true)
        every { mockBitmap.compress(any(), any(), any()) } answers {
            val stream = arg<java.io.OutputStream>(2)
            stream.write(byteArrayOf(9, 10))
            true
        }

        coEvery { faceVerifier.extractReferenceEmbedding(mockBitmap) } returns Result.success(FloatArray(512))
        coEvery { apiService.replacePhotoV2(any()) } returns Response.error(
            403,
            "{\"code\":\"PHOTO_CHANGE_EXHAUSTED\",\"message\":\"Profile photo can only be replaced once.\"}".toResponseBody()
        )

        viewModel.openPhotoCapture()
        viewModel.onNewPhotoCaptured(mockBitmap)
        advanceUntilIdle()

        viewModel.confirmPhotoReplacement()
        advanceUntilIdle()

        assertFalse(viewModel.uiState.value.isReplacingPhoto)
        assertTrue(viewModel.uiState.value.photoChangeUsed)
        assertFalse(viewModel.uiState.value.canChangePhoto)
        assertTrue(viewModel.uiState.value.replacePhotoError?.contains("Photo change limit reached") == true)

        verify { tokenStorage.updatePhotoChangeUsed(true) }
        coVerify { userLocalDao.updatePhotoChangeUsed("EMP1001", true, any()) }
    }

    @Test
    fun `signOut clears session and navigates to Login`() = runTest {
        viewModel = createViewModel()
        advanceUntilIdle()

        viewModel.navigationEvent.test {
            viewModel.signOut()
            advanceUntilIdle()

            val event = awaitItem()
            assertEquals(ProfileNavigationEvent.NavigateToLogin, event)

            verify { tokenStorage.clearSession() }
            coVerify { userLocalDao.clearAll() }
            coVerify { punchDao.clearAll() }
            coVerify { daySummaryDao.clearAll() }
            coVerify { trackingDao.clearAllSessions() }
            coVerify { trackingDao.clearAllPoints() }
            coVerify { trackingDao.clearAllStops() }
        }
    }

    @Test
    fun `signOut with pending punches blocks logout and shows dialog if unsynced items remain`() = runTest {
        val dummyPendingPunch = mockk<com.company.attendance.core.database.entity.PunchEntity>(relaxed = true)
        coEvery { punchDao.getAllPendingPunches() } returns listOf(dummyPendingPunch)
        coEvery { punchDao.countAllPendingIncludingProxy() } returns 1
        viewModel = createViewModel()
        advanceUntilIdle()

        viewModel.signOut()
        advanceUntilIdle()

        assertTrue(viewModel.uiState.value.showUnsyncedLogoutDialog)
        assertEquals(1, viewModel.uiState.value.unsyncedCount)
        coVerify { syncScheduler.triggerSyncNow() }
        verify(exactly = 0) { tokenStorage.clearSession() }
    }
}
