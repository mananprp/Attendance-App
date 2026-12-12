package com.company.attendance.feature.proxy

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.company.attendance.core.config.RemoteConfigRepository
import com.company.attendance.core.database.dao.PunchDao
import com.company.attendance.core.database.dao.PunchEvidenceDao
import com.company.attendance.core.database.entity.ProxyRosterEmployeeEntity
import com.company.attendance.core.database.entity.PunchEntity
import com.company.attendance.core.interfaces.GeofenceResult
import com.company.attendance.core.interfaces.LocationChecker
import com.company.attendance.core.interfaces.TrustedTimeProvider
import com.company.attendance.core.model.OfficeSite
import com.company.attendance.core.model.PunchType
import com.company.attendance.core.network.AttendanceApiService
import com.company.attendance.core.network.model.DeletePunchRequestDto
import com.company.attendance.core.network.model.TodayByShiftSiteDto
import com.company.attendance.core.storage.TokenStorage
import com.company.attendance.face.guard.PunchAttemptGuard
import com.company.attendance.sync.worker.ProxySyncClassifier
import com.company.attendance.sync.worker.ProxySyncWorker
import com.company.attendance.sync.worker.PunchEvidenceUploadWorker
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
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
    val isOfflineNotice: Boolean = false,
    val rejectedPunches: List<PunchEntity> = emptyList(),
    val cappedFailedPunches: List<PunchEntity> = emptyList(),
    val queuedUserIds: Set<String> = emptySet(),
    val pendingTodayCount: Int = 0,
    val isSyncingPunches: Boolean = false,
    val appUpdateRequiredBanner: Boolean = false,
    val canDeletePunches: Boolean = false,
    val showShiftView: Boolean = false,
    val todayByShiftSites: List<TodayByShiftSiteDto> = emptyList(),
    val isLoadingShiftView: Boolean = false
)

sealed interface ProxyMarkNavigationEvent {
    data class LaunchProxyCapture(
        val punchType: PunchType,
        val targetUserId: String,
        val targetUserName: String,
        val targetSiteCode: String,
        val locationType: String,
        val latitude: Double,
        val longitude: Double,
        val distanceMeters: Float
    ) : ProxyMarkNavigationEvent
}

@HiltViewModel
class ProxyMarkAttendanceViewModel @Inject constructor(
    @ApplicationContext private val context: Context,
    private val tokenStorage: TokenStorage,
    private val remoteConfigRepository: RemoteConfigRepository,
    private val proxyRosterCacheRepository: ProxyRosterCacheRepository,
    private val locationChecker: LocationChecker,
    private val punchAttemptGuard: PunchAttemptGuard,
    private val punchDao: PunchDao,
    private val punchEvidenceDao: PunchEvidenceDao,
    private val trustedTimeProvider: TrustedTimeProvider,
    private val apiService: AttendanceApiService
) : ViewModel() {

    private val _uiState = MutableStateFlow(ProxyMarkAttendanceUiState())
    val uiState: StateFlow<ProxyMarkAttendanceUiState> = _uiState.asStateFlow()

    private val _navigationEvents = Channel<ProxyMarkNavigationEvent>(Channel.BUFFERED)
    val navigationEvents = _navigationEvents.receiveAsFlow()

    private var rosterObserveJob: Job? = null

    init {
        loadInitial()
        observeSyncIssues()
    }

    private fun observeSyncIssues() {
        viewModelScope.launch {
            punchDao.observeRejectedProxyPunches().collectLatest { rejected ->
                _uiState.update {
                    it.copy(
                        rejectedPunches = rejected,
                        appUpdateRequiredBanner = rejected.any { p ->
                            p.syncErrorCode == ProxySyncClassifier.CODE_APP_UPDATE_REQUIRED
                        }
                    )
                }
            }
        }
        viewModelScope.launch {
            punchDao.observeCappedFailedProxyPunches().collectLatest { capped ->
                _uiState.update { it.copy(cappedFailedPunches = capped) }
            }
        }
    }

    fun dismissRejectedPunch(punchUuid: String) {
        viewModelScope.launch {
            punchDao.deletePunch(punchUuid)
        }
    }

    fun retryFailedPunch(punchUuid: String) {
        viewModelScope.launch {
            punchDao.resetProxyRetry(punchUuid)
            ProxySyncWorker.enqueue(context)
        }
    }

    fun discardFailedPunch(punchUuid: String) {
        viewModelScope.launch {
            punchDao.deletePunch(punchUuid)
        }
    }

    fun toggleShiftView(show: Boolean) {
        _uiState.update { it.copy(showShiftView = show) }
        if (show) {
            loadTodayByShift()
        }
    }

    fun loadTodayByShift() {
        val siteCode = _uiState.value.selectedSiteCode
        viewModelScope.launch {
            _uiState.update { it.copy(isLoadingShiftView = true) }
            try {
                val res = apiService.getTodayByShift(siteCode.ifBlank { null })
                if (res.isSuccessful && res.body() != null) {
                    _uiState.update { it.copy(todayByShiftSites = res.body()!!.sites) }
                }
            } catch (_: Exception) {
            } finally {
                _uiState.update { it.copy(isLoadingShiftView = false) }
            }
        }
    }

    fun deleteEmployeePunch(punchUuid: String, reason: String) {
        val trimmed = reason.trim()
        if (trimmed.isEmpty()) {
            _uiState.update { it.copy(bannerMessage = "A reason is required to delete a punch.") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isCheckingAction = true, bannerMessage = null) }
            try {
                val res = apiService.deletePunch(punchUuid, DeletePunchRequestDto(trimmed))
                if (res.isSuccessful) {
                    val siteCode = _uiState.value.selectedSiteCode
                    if (siteCode.isNotBlank()) {
                        proxyRosterCacheRepository.syncRosterForSite(siteCode)
                    }
                    _uiState.update { it.copy(bannerMessage = "Punch deleted.") }
                } else {
                    _uiState.update {
                        it.copy(bannerMessage = "Delete failed (HTTP ${res.code()}).")
                    }
                }
            } catch (e: Exception) {
                _uiState.update { it.copy(bannerMessage = "Delete failed: ${e.message}") }
            } finally {
                _uiState.update { it.copy(isCheckingAction = false) }
            }
        }
    }

    fun syncPendingPunchesNow() {
        _uiState.update { it.copy(isSyncingPunches = true) }
        ProxySyncWorker.enqueue(context)
        PunchEvidenceUploadWorker.enqueue(context, replace = true)
        viewModelScope.launch {
            kotlinx.coroutines.delay(2500)
            _uiState.update { it.copy(isSyncingPunches = false) }
        }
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

            val canDelete = tokenStorage.hasPermission("punches.delete")
            _uiState.update { it.copy(canDeletePunches = canDelete) }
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
            val todayDateLocal = trustedTimeProvider.getOfficeLocalDate().toString()
            combine(
                proxyRosterCacheRepository.observeRosterForSite(siteCode),
                punchDao.observeTodayPendingProxyPunches(todayDateLocal),
                punchEvidenceDao.observePendingCount()
            ) { list, pendingToday, pendingEvidenceCount ->
                val pendingByUser = pendingToday.groupBy { it.userId }
                val normalizedList = list.map { emp ->
                    val (effIn, effOut) = ProxyRosterCacheRepository.effectiveTodayStatus(emp, todayDateLocal)
                    val localPunches = pendingByUser[emp.userId].orEmpty()
                    val localIn = localPunches.firstOrNull { it.type == "IN" }?.let {
                        java.time.Instant.ofEpochMilli(it.punchTimeUtc).toString()
                    }
                    val localOut = localPunches.lastOrNull { it.type == "OUT" }?.let {
                        java.time.Instant.ofEpochMilli(it.punchTimeUtc).toString()
                    }
                    emp.copy(
                        inTimeUtc = localIn ?: effIn,
                        outTimeUtc = localOut ?: effOut,
                        statusDateLocal = todayDateLocal
                    )
                }
                Triple(normalizedList, pendingToday, pendingEvidenceCount)
            }.collectLatest { (normalizedList, pendingToday, pendingEvidenceCount) ->
                val queuedIds = pendingToday.map { it.userId }.toSet()
                val totalPending = pendingToday.size + pendingEvidenceCount
                _uiState.update {
                    it.copy(
                        roster = normalizedList,
                        queuedUserIds = queuedIds,
                        pendingTodayCount = totalPending,
                        isSyncingPunches = if (totalPending == 0) false else it.isSyncingPunches
                    )
                }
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

            val todayDateLocal = trustedTimeProvider.getOfficeLocalDate().toString()
            val (effIn, effOut) = ProxyRosterCacheRepository.effectiveTodayStatus(employee, todayDateLocal)
            val nextPunchType = when {
                effIn.isNullOrBlank() -> PunchType.IN
                else -> PunchType.OUT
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
                            locationType = "OFFICE",
                            latitude = geoResult.latitude,
                            longitude = geoResult.longitude,
                            distanceMeters = geoResult.distanceMeters
                        )
                    )
                }
                is GeofenceResult.Outside -> {
                    if (tokenStorage.canRoamingPunch()) {
                        _navigationEvents.send(
                            ProxyMarkNavigationEvent.LaunchProxyCapture(
                                punchType = nextPunchType,
                                targetUserId = employee.userId,
                                targetUserName = employee.displayName,
                                targetSiteCode = site.officeId,
                                locationType = "NEW_LOCATION",
                                latitude = geoResult.latitude,
                                longitude = geoResult.longitude,
                                distanceMeters = geoResult.distanceMeters
                            )
                        )
                    } else {
                        _uiState.update {
                            it.copy(
                                bannerMessage = "Outside site area (${geoResult.distanceMeters.toInt()}m away, limit ${geoResult.allowedRadiusMeters}m)"
                            )
                        }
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
