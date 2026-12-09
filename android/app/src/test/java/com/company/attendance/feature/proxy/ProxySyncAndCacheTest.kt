package com.company.attendance.feature.proxy

import android.content.Context
import app.cash.turbine.test
import com.company.attendance.core.config.RemoteConfigRepository
import com.company.attendance.core.database.dao.ProxyRosterDao
import com.company.attendance.core.database.entity.ProxyRosterEmployeeEntity
import com.company.attendance.core.interfaces.FaceVerifier
import com.company.attendance.core.interfaces.GeofenceResult
import com.company.attendance.core.interfaces.LocationChecker
import com.company.attendance.core.model.AppConfig
import com.company.attendance.core.model.OfficeSite
import com.company.attendance.core.model.PunchType
import com.company.attendance.core.network.AttendanceApiService
import com.company.attendance.core.storage.TokenStorage
import com.company.attendance.face.guard.CooldownStatus
import com.company.attendance.face.guard.PunchAttemptGuard
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

@OptIn(ExperimentalCoroutinesApi::class)
class ProxySyncAndCacheTest {

    @get:Rule
    val tempDir = TemporaryFolder()

    private val testDispatcher = StandardTestDispatcher()

    private val context: Context = mockk(relaxed = true)
    private val proxyRosterDao: ProxyRosterDao = mockk(relaxed = true)
    private val apiService: AttendanceApiService = mockk(relaxed = true)
    private val okHttpClient: OkHttpClient = mockk(relaxed = true)
    private val faceVerifier: FaceVerifier = mockk(relaxed = true)
    private val tokenStorage: TokenStorage = mockk(relaxed = true)
    private val remoteConfigRepository: RemoteConfigRepository = mockk(relaxed = true)
    private val locationChecker: LocationChecker = mockk(relaxed = true)
    private val punchAttemptGuard: PunchAttemptGuard = mockk(relaxed = true)

    @Before
    fun setUp() {
        Dispatchers.setMain(testDispatcher)
        every { context.filesDir } returns tempDir.root
        every { tokenStorage.hasPermission("attendance.mark_others") } returns true
        every { tokenStorage.getUserId() } returns "SUP001"
        every { punchAttemptGuard.checkCooldown(any()) } returns CooldownStatus(isBlocked = false, remainingSeconds = 0)
        coEvery { remoteConfigRepository.getConfig() } returns AppConfig(
            officeLat = 28.5,
            officeLng = 77.2,
            radiusMeters = 200,
            timezone = "Asia/Kolkata",
            syncWindows = listOf("16:00", "00:00"),
            syncJitterMinutes = 30,
            matchThreshold = 0.46f,
            assignedSites = listOf(
                OfficeSite(officeId = "SITE_A", name = "Site A", latitude = 28.5, longitude = 77.2, radiusMeters = 200)
            )
        )
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    @Test
    fun `syncAllAccessibleSites wipes cache when mark_others permission is revoked`() = runTest {
        every { tokenStorage.hasPermission("attendance.mark_others") } returns false
        val repo = ProxyRosterCacheRepository(
            context = context,
            proxyRosterDao = proxyRosterDao,
            apiService = apiService,
            okHttpClient = okHttpClient,
            faceVerifier = faceVerifier,
            tokenStorage = tokenStorage,
            remoteConfigRepository = remoteConfigRepository
        )

        repo.syncAllAccessibleSites()

        coVerify { proxyRosterDao.clearAll() }
    }

    @Test
    fun `tapping employee without photo shows enroll error`() = runTest {
        val repo = mockk<ProxyRosterCacheRepository>(relaxed = true)
        every { repo.observeRosterForSite("SITE_A") } returns flowOf(emptyList())
        coEvery { repo.syncRosterForSite("SITE_A") } returns Result.success(emptyList())

        val vm = ProxyMarkAttendanceViewModel(
            tokenStorage = tokenStorage,
            remoteConfigRepository = remoteConfigRepository,
            proxyRosterCacheRepository = repo,
            locationChecker = locationChecker,
            punchAttemptGuard = punchAttemptGuard
        )
        advanceUntilIdle()

        val empNoPhoto = ProxyRosterEmployeeEntity(
            userId = "EMP101",
            displayName = "Ravi Kumar",
            siteCode = "SITE_A",
            hasPhoto = false,
            photoHash = null,
            photoVersion = null,
            embedding = null,
            photoPath = null,
            inTimeUtc = null,
            outTimeUtc = null,
            lastAccessedAt = 1L,
            updatedAt = 1L
        )

        vm.onEmployeeClicked(empNoPhoto)
        advanceUntilIdle()

        assertEquals("No registered photo, ask them to enroll", vm.uiState.value.bannerMessage)
    }

    @Test
    fun `tapping eligible employee inside geofence launches IN then OUT capture`() = runTest {
        val repo = mockk<ProxyRosterCacheRepository>(relaxed = true)
        every { repo.observeRosterForSite("SITE_A") } returns flowOf(emptyList())
        coEvery { repo.syncRosterForSite("SITE_A") } returns Result.success(emptyList())
        coEvery { locationChecker.checkGeofence(28.5, 77.2, 200) } returns GeofenceResult.Inside(12f, 28.5, 77.2)

        val vm = ProxyMarkAttendanceViewModel(
            tokenStorage = tokenStorage,
            remoteConfigRepository = remoteConfigRepository,
            proxyRosterCacheRepository = repo,
            locationChecker = locationChecker,
            punchAttemptGuard = punchAttemptGuard
        )
        advanceUntilIdle()

        val empReadyForIn = ProxyRosterEmployeeEntity(
            userId = "EMP102",
            displayName = "Asha Devi",
            siteCode = "SITE_A",
            hasPhoto = true,
            photoHash = "h1",
            photoVersion = 1,
            embedding = byteArrayOf(1, 2, 3, 4),
            photoPath = "/tmp/asha.jpg",
            inTimeUtc = null,
            outTimeUtc = null,
            lastAccessedAt = 1L,
            updatedAt = 1L
        )

        vm.navigationEvents.test {
            vm.onEmployeeClicked(empReadyForIn)
            advanceUntilIdle()
            val event1 = awaitItem() as ProxyMarkNavigationEvent.LaunchProxyCapture
            assertEquals(PunchType.IN, event1.punchType)
            assertEquals("EMP102", event1.targetUserId)

            val empReadyForOut = empReadyForIn.copy(inTimeUtc = "2026-12-09T03:00:00Z")
            vm.onEmployeeClicked(empReadyForOut)
            advanceUntilIdle()
            val event2 = awaitItem() as ProxyMarkNavigationEvent.LaunchProxyCapture
            assertEquals(PunchType.OUT, event2.punchType)
        }
    }

    @Test
    fun `tapping employee outside site geofence shows Outside site area error`() = runTest {
        val repo = mockk<ProxyRosterCacheRepository>(relaxed = true)
        every { repo.observeRosterForSite("SITE_A") } returns flowOf(emptyList())
        coEvery { repo.syncRosterForSite("SITE_A") } returns Result.success(emptyList())
        coEvery { locationChecker.checkGeofence(28.5, 77.2, 200) } returns GeofenceResult.Outside(350f, 200, 28.6, 77.3)

        val vm = ProxyMarkAttendanceViewModel(
            tokenStorage = tokenStorage,
            remoteConfigRepository = remoteConfigRepository,
            proxyRosterCacheRepository = repo,
            locationChecker = locationChecker,
            punchAttemptGuard = punchAttemptGuard
        )
        advanceUntilIdle()

        val emp = ProxyRosterEmployeeEntity(
            userId = "EMP103",
            displayName = "Vikram",
            siteCode = "SITE_A",
            hasPhoto = true,
            photoHash = "h1",
            photoVersion = 1,
            embedding = byteArrayOf(1, 2, 3, 4),
            photoPath = "/tmp/vikram.jpg",
            inTimeUtc = null,
            outTimeUtc = null,
            lastAccessedAt = 1L,
            updatedAt = 1L
        )

        vm.onEmployeeClicked(emp)
        advanceUntilIdle()

        assertTrue(vm.uiState.value.bannerMessage?.startsWith("Outside site area") == true)
    }
}
