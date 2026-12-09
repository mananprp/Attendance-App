package com.company.attendance.feature.proxy

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.company.attendance.core.config.RemoteConfigRepository
import com.company.attendance.core.database.entity.ProxyRosterEmployeeEntity
import com.company.attendance.core.interfaces.GeofenceResult
import com.company.attendance.core.interfaces.LocationChecker
import com.company.attendance.core.model.OfficeSite
import com.company.attendance.core.model.PunchType
import com.company.attendance.core.storage.TokenStorage
import com.company.attendance.face.guard.PunchAttemptGuard
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class ProxyMarkAttendanceUiState(
    val hasPermission: Boolean = true,
    val sites: List<OfficeSite> = emptyList(),
    val selectedSiteCode: String = "",
    val roster: List<ProxyRosterEmployeeEntity> = emptyList(),
    val searchQuery: String = "",
    val isSyncing: Boolean = false,
    val isCheckingAction: Boolean = false,
    val bannerMessage: String? = null,
    val isOfflineNotice: Boolean = false
)

sealed interface ProxyMarkNavigationEvent {
    data class LaunchProxyCapture(
        val punchType: PunchType,
        val targetUserId: String,
        val targetUserName: String,
        val targetSiteCode: String,
        val latitude: Double,
        val longitude: Double,
        val distanceMeters: Float
    ) : ProxyMarkNavigationEvent
}

@HiltViewModel
class ProxyMarkAttendanceViewModel @Inject constructor(
    private val tokenStorage: TokenStorage,
    private val remoteConfigRepository: RemoteConfigRepository,
    private val proxyRosterCacheRepository: ProxyRosterCacheRepository,
    private val locationChecker: LocationChecker,
    private val punchAttemptGuard: PunchAttemptGuard
) : ViewModel() {

    private val _uiState = MutableStateFlow(ProxyMarkAttendanceUiState())
    val uiState: StateFlow<ProxyMarkAttendanceUiState> = _uiState.asStateFlow()

    private val _navigationEvents = Channel<ProxyMarkNavigationEvent>(Channel.BUFFERED)
    val navigationEvents = _navigationEvents.receiveAsFlow()

    private var rosterObserveJob: Job? = null

    init {
        loadInitial()
    }

    fun loadInitial() {
        viewModelScope.launch {
            if (!tokenStorage.hasPermission("attendance.mark_others")) {
                proxyRosterCacheRepository.wipeAll()
                _uiState.update {
                    it.copy(
                        hasPermission = false,
                        bannerMessage = "You do not have permission to mark attendance for others."
                    )
                }
                return@launch
            }

            val config = remoteConfigRepository.getConfig()
            val sites = if (config.assignedSites.isNotEmpty()) {
                config.assignedSites
            } else {
                val fallbackCode = tokenStorage.getSiteCode() ?: "DEFAULT"
                listOf(
                    OfficeSite(
                        officeId = fallbackCode,
                        name = fallbackCode,
                        latitude = config.officeLat,
                        longitude = config.officeLng,
                        radiusMeters = config.radiusMeters
                    )
                )
            }

            val currentSelected = _uiState.value.selectedSiteCode
                .takeIf { code -> sites.any { it.officeId == code } }
                ?: sites.firstOrNull()?.officeId
                ?: ""

            _uiState.update {
                it.copy(
                    hasPermission = true,
                    sites = sites,
                    selectedSiteCode = currentSelected,
                    bannerMessage = null
                )
            }

            if (currentSelected.isNotBlank()) {
                observeSiteRoster(currentSelected)
                syncSiteRoster(currentSelected)
            }
        }
    }

    fun onSiteSelected(siteCode: String) {
        if (siteCode == _uiState.value.selectedSiteCode) return
        _uiState.update {
            it.copy(
                selectedSiteCode = siteCode,
                bannerMessage = null,
                isOfflineNotice = false
            )
        }
        observeSiteRoster(siteCode)
        syncSiteRoster(siteCode)
    }

    fun onSearchQueryChanged(query: String) {
        _uiState.update { it.copy(searchQuery = query) }
    }

    fun clearBanner() {
        _uiState.update { it.copy(bannerMessage = null) }
    }

    fun refreshRoster() {
        val siteCode = _uiState.value.selectedSiteCode
        if (siteCode.isNotBlank()) {
            syncSiteRoster(siteCode)
        }
    }

    private fun observeSiteRoster(siteCode: String) {
        rosterObserveJob?.cancel()
        rosterObserveJob = viewModelScope.launch {
            proxyRosterCacheRepository.observeRosterForSite(siteCode).collectLatest { list ->
                _uiState.update { it.copy(roster = list) }
            }
        }
    }

    private fun syncSiteRoster(siteCode: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(isSyncing = true, isOfflineNotice = false) }
            val result = proxyRosterCacheRepository.syncRosterForSite(siteCode)
            _uiState.update {
                it.copy(
                    isSyncing = false,
                    isOfflineNotice = result.isFailure
                )
            }
        }
    }

    fun onEmployeeClicked(employee: ProxyRosterEmployeeEntity) {
        if (_uiState.value.isCheckingAction) return

        viewModelScope.launch {
            if (!tokenStorage.hasPermission("attendance.mark_others")) {
                proxyRosterCacheRepository.wipeAll()
                _uiState.update {
                    it.copy(
                        hasPermission = false,
                        bannerMessage = "Permission revoked: attendance.mark_others is required."
                    )
                }
                return@launch
            }

            val callerId = tokenStorage.getUserId()
            if (!callerId.isNullOrBlank() && callerId.equals(employee.userId, ignoreCase = true)) {
                _uiState.update {
                    it.copy(bannerMessage = "Use self punch on the Home tab for your own attendance.")
                }
                return@launch
            }

            if (!employee.hasPhoto || employee.embedding == null || employee.embedding.isEmpty() || employee.photoPath.isNullOrBlank()) {
                _uiState.update {
                    it.copy(bannerMessage = "No registered photo, ask them to enroll")
                }
                return@launch
            }

            val nextPunchType = when {
                employee.inTimeUtc.isNullOrBlank() -> PunchType.IN
                employee.outTimeUtc.isNullOrBlank() -> PunchType.OUT
                else -> {
                    _uiState.update {
                        it.copy(bannerMessage = "${employee.displayName} already marked IN & OUT today.")
                    }
                    return@launch
                }
            }

            val cooldown = punchAttemptGuard.checkCooldown(employee.userId)
            if (cooldown.isBlocked) {
                _uiState.update {
                    it.copy(
                        bannerMessage = "Too many failed attempts for ${employee.displayName}. Wait ${cooldown.remainingSeconds}s."
                    )
                }
                return@launch
            }

            val site = _uiState.value.sites.firstOrNull { it.officeId == _uiState.value.selectedSiteCode }
            if (site == null) {
                _uiState.update { it.copy(bannerMessage = "Select a site first.") }
                return@launch
            }

            _uiState.update { it.copy(isCheckingAction = true, bannerMessage = null) }
            val geoResult = locationChecker.checkGeofence(
                officeLat = site.latitude,
                officeLng = site.longitude,
                radiusMeters = site.radiusMeters
            )
            _uiState.update { it.copy(isCheckingAction = false) }

            when (geoResult) {
                is GeofenceResult.Inside -> {
                    _navigationEvents.send(
                        ProxyMarkNavigationEvent.LaunchProxyCapture(
                            punchType = nextPunchType,
                            targetUserId = employee.userId,
                            targetUserName = employee.displayName,
                            targetSiteCode = site.officeId,
                            latitude = geoResult.latitude,
                            longitude = geoResult.longitude,
                            distanceMeters = geoResult.distanceMeters
                        )
                    )
                }
                is GeofenceResult.Outside -> {
                    _uiState.update {
                        it.copy(
                            bannerMessage = "Outside site area (${geoResult.distanceMeters.toInt()}m away, limit ${geoResult.allowedRadiusMeters}m)"
                        )
                    }
                }
                is GeofenceResult.MockLocationDetected -> {
                    _uiState.update { it.copy(bannerMessage = "Mock GPS location detected. Disable fake GPS.") }
                }
                is GeofenceResult.PermissionDenied -> {
                    _uiState.update { it.copy(bannerMessage = "Location permission is required.") }
                }
                is GeofenceResult.LocationServicesDisabled -> {
                    _uiState.update { it.copy(bannerMessage = "Enable GPS / location services to mark attendance.") }
                }
                is GeofenceResult.LocationUnavailable -> {
                    _uiState.update { it.copy(bannerMessage = "Unable to get GPS fix: ${geoResult.reason}") }
                }
            }
        }
    }
}
