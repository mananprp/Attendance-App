package com.company.attendance

import android.content.Context
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.unit.dp
import androidx.lifecycle.lifecycleScope
import com.company.attendance.core.network.AttendanceApiService
import com.company.attendance.core.storage.TokenStorage
import com.company.attendance.core.update.AppUpdateChecker
import com.company.attendance.core.update.AppUpdateDownloader
import com.company.attendance.core.update.AppUpdateInfo
import com.company.attendance.design.components.AppUpdateDialog
import com.company.attendance.design.navigation.AttendanceAppScaffold
import com.company.attendance.design.navigation.PunchCoordinator
import com.company.attendance.design.navigation.Screen
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

@AndroidEntryPoint
class MainActivity : ComponentActivity() {

    @Inject
    lateinit var tokenStorage: TokenStorage

    @Inject
    lateinit var punchCoordinator: PunchCoordinator

    @Inject
    lateinit var apiService: AttendanceApiService

    @Inject
    lateinit var forcedSignOutCoordinator: com.company.attendance.core.upgrade.ForcedSignOutCoordinator

    @Inject
    lateinit var proxyRosterCacheRepository: com.company.attendance.feature.proxy.ProxyRosterCacheRepository

    @Inject
    lateinit var faceVerifier: com.company.attendance.core.interfaces.FaceVerifier

    @Inject
    lateinit var locationChecker: com.company.attendance.core.interfaces.LocationChecker

    @Inject
    lateinit var remoteConfigRepository: com.company.attendance.core.config.RemoteConfigRepository

    private val availableUpdate = MutableStateFlow<AppUpdateInfo?>(null)
    private val pendingForcedSignOutNotice = MutableStateFlow<String?>(null)
    private lateinit var updateDownloader: AppUpdateDownloader

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        updateDownloader = AppUpdateDownloader(applicationContext, lifecycleScope)

        // Check for app update on every launch
        lifecycleScope.launch(Dispatchers.IO) {
            try {
                val response = apiService.getAppVersion()
                if (response.isSuccessful) {
                    val body = response.body()
                    if (body != null) {
                        availableUpdate.value = AppUpdateChecker.toUpdateInfo(
                            currentVersionCode = BuildConfig.VERSION_CODE,
                            dto = body
                        )
                    }
                }
            } catch (_: Exception) {
                // Ignore network errors on update check
            }
        }

        // One-time cleanup after update to migration 6: wipe unverified legacy profile photos
        val upgradePrefs = getSharedPreferences("app_upgrade_prefs", Context.MODE_PRIVATE)
        if (!upgradePrefs.getBoolean("photo_cache_cleaned_v6", false)) {
            com.company.attendance.core.util.ImageStorageUtils.deleteAllProfilePhotos(this)
            upgradePrefs.edit().putBoolean("photo_cache_cleaned_v6", true).apply()
        }

        // On app launch, silently refresh role, permissions, and evidence_capture_enabled from /users/me
        refreshUserAccessAsync()
        runForcedSignOutCheckAsync()
        warmUpFaceEngineAndLocationAsync()

        val startDestination = if (tokenStorage.getToken() != null) {
            if (tokenStorage.hasPhoto()) {
                Screen.Home.route
            } else {
                Screen.OnboardingWizard.route
            }
        } else {
            Screen.Login.route
        }

        setContent {
            val session by tokenStorage.sessionFlow.collectAsState()
            val isAdmin = session?.hasPermission("app.admin_panel") == true
            val canUseTracking = session?.hasPermission("tracking.use") == true
            val canMarkOthers = session?.hasPermission("attendance.mark_others") == true
            val updateInfo by availableUpdate.collectAsState()
            val downloadState by updateDownloader.state.collectAsState()
            val forcedNotice by pendingForcedSignOutNotice.collectAsState()

            androidx.compose.foundation.layout.Column(
                modifier = androidx.compose.ui.Modifier.fillMaxSize()
            ) {
                if (forcedNotice != null) {
                    androidx.compose.material3.Surface(
                        color = com.company.attendance.design.theme.AppAccentTint,
                        modifier = androidx.compose.ui.Modifier.fillMaxWidth()
                    ) {
                        androidx.compose.material3.Text(
                            text = forcedNotice ?: "",
                            style = com.company.attendance.design.theme.AppTypographyTokens.Caption,
                            color = com.company.attendance.design.theme.AppAccent,
                            modifier = androidx.compose.ui.Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
                        )
                    }
                }
                androidx.compose.foundation.layout.Box(modifier = androidx.compose.ui.Modifier.weight(1f)) {
                    AttendanceAppScaffold(
                        startDestination = startDestination,
                        isAdmin = isAdmin,
                        canUseTracking = canUseTracking,
                        canMarkOthers = canMarkOthers,
                        punchCoordinator = punchCoordinator
                    )
                }
            }

            updateInfo?.let { info ->
                AppUpdateDialog(
                    updateInfo = info,
                    downloadState = downloadState,
                    onUpdateClick = { updateDownloader.startDownload(info) },
                    onInstallClick = { file -> updateDownloader.launchInstaller(file) },
                    onDismiss = { availableUpdate.value = null }
                )
            }
        }
    }

    override fun onResume() {
        super.onResume()
        refreshUserAccessAsync()
        runForcedSignOutCheckAsync()
    }

    private fun runForcedSignOutCheckAsync() {
        lifecycleScope.launch(Dispatchers.IO) {
            when (val outcome = forcedSignOutCoordinator.evaluateOnLaunchOrResume(BuildConfig.VERSION_CODE)) {
                is com.company.attendance.core.upgrade.ForcedSignOutOutcome.NO_ACTION -> {
                    pendingForcedSignOutNotice.value = null
                }
                is com.company.attendance.core.upgrade.ForcedSignOutOutcome.PENDING_OFFLINE_OR_PARTIAL -> {
                    pendingForcedSignOutNotice.value =
                        "App updated: ${outcome.remainingCount} item(s) waiting to sync before re-login."
                }
                is com.company.attendance.core.upgrade.ForcedSignOutOutcome.SIGNED_OUT -> {
                    pendingForcedSignOutNotice.value = null
                    kotlinx.coroutines.withContext(Dispatchers.Main) {
                        val intent = android.content.Intent(this@MainActivity, MainActivity::class.java).apply {
                            flags = android.content.Intent.FLAG_ACTIVITY_NEW_TASK or android.content.Intent.FLAG_ACTIVITY_CLEAR_TASK
                        }
                        startActivity(intent)
                    }
                }
            }
        }
    }

    private fun refreshUserAccessAsync() {
        if (tokenStorage.getToken().isNullOrBlank()) return
        lifecycleScope.launch(Dispatchers.IO) {
            try {
                val res = apiService.getCurrentUserProfile()
                if (res.isSuccessful && res.body() != null) {
                    val p = res.body()!!
                    tokenStorage.updateAccess(
                        role = p.role,
                        permissions = p.permissions.toSet(),
                        evidenceCaptureEnabled = p.evidenceCaptureEnabled
                    )
                    if (tokenStorage.hasPermission("attendance.mark_others")) {
                        com.company.attendance.sync.worker.ProxyRosterSyncWorker.schedulePeriodic(this@MainActivity)
                        proxyRosterCacheRepository.syncAllAccessibleSites()
                    } else {
                        com.company.attendance.sync.worker.ProxyRosterSyncWorker.cancel(this@MainActivity)
                        proxyRosterCacheRepository.wipeAll()
                    }
                }
            } catch (_: Exception) {
                // Offline or transient error: keep stored permissions
            }
        }
    }

    private fun warmUpFaceEngineAndLocationAsync() {
        lifecycleScope.launch(Dispatchers.IO) {
            runCatching { faceVerifier.prepare() }
        }
        lifecycleScope.launch(Dispatchers.IO) {
            if (!tokenStorage.getToken().isNullOrBlank()) {
                runCatching { remoteConfigRepository.fetchAndCacheConfig() }
                runCatching { locationChecker.getCurrentCoordinates() }
            }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        if (::updateDownloader.isInitialized) {
            updateDownloader.cancel()
        }
    }
}
