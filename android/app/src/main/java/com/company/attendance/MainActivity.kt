package com.company.attendance

import android.content.Context
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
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

    private val availableUpdate = MutableStateFlow<AppUpdateInfo?>(null)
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

        // On app launch, silently check if user's role on server was promoted
        if (!tokenStorage.getToken().isNullOrBlank()) {
            lifecycleScope.launch(Dispatchers.IO) {
                try {
                    val currentUserId = tokenStorage.getUserId() ?: return@launch
                    val response = apiService.getAdminUsers()
                    if (response.isSuccessful && response.body() != null) {
                        val users = response.body()!!
                        val myRecord = users.find { it.userId.equals(currentUserId, ignoreCase = true) }
                        if (myRecord != null && !myRecord.role.equals(tokenStorage.getRole(), ignoreCase = true)) {
                            tokenStorage.updateRole(myRecord.role)
                        }
                    }
                } catch (_: Exception) {
                    // Silently ignore 403 Forbidden or offline errors (for standard employees)
                }
            }
        }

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
            val isAdmin = session?.role?.equals("ADMIN", ignoreCase = true) == true
            val updateInfo by availableUpdate.collectAsState()
            val downloadState by updateDownloader.state.collectAsState()

            AttendanceAppScaffold(
                startDestination = startDestination,
                isAdmin = isAdmin,
                punchCoordinator = punchCoordinator
            )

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

    override fun onDestroy() {
        super.onDestroy()
        if (::updateDownloader.isInitialized) {
            updateDownloader.cancel()
        }
    }
}
