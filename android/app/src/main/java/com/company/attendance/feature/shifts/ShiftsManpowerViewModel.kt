package com.company.attendance.feature.shifts

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.company.attendance.core.network.AttendanceApiService
import com.company.attendance.core.network.model.AdminSiteShiftDto
import com.company.attendance.core.network.model.CreateShiftRequestDto
import com.company.attendance.core.network.model.ManpowerEntryDto
import com.company.attendance.core.network.model.ManpowerPageResponseDto
import com.company.attendance.core.network.model.ManpowerSiteDto
import com.company.attendance.core.network.model.UpdateShiftRequestDto
import com.company.attendance.core.network.model.UpsertManpowerRequestDto
import com.company.attendance.core.config.RemoteConfigRepository
import com.company.attendance.core.storage.TokenStorage
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.ZoneId
import javax.inject.Inject

data class ShiftsManpowerUiState(
    val canManageShifts: Boolean = false,
    val canManageManpower: Boolean = false,
    val activeTab: Int = 0, // 0 = Manpower, 1 = Shifts
    val sites: List<ManpowerSiteDto> = emptyList(),
    val selectedSiteCode: String = "",
    val selectedDate: String = LocalDate.now(ZoneId.of("Asia/Kolkata")).toString(),
    val manpower: ManpowerPageResponseDto? = null,
    val manpowerDrafts: Map<Int, String> = emptyMap(),
    val shifts: List<AdminSiteShiftDto> = emptyList(),
    val isLoading: Boolean = false,
    val isSaving: Boolean = false,
    val message: String? = null,
    val error: String? = null
)

@HiltViewModel
class ShiftsManpowerViewModel @Inject constructor(
    private val apiService: AttendanceApiService,
    private val tokenStorage: TokenStorage,
    private val remoteConfigRepository: RemoteConfigRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow(ShiftsManpowerUiState())
    val uiState: StateFlow<ShiftsManpowerUiState> = _uiState.asStateFlow()

    init {
        val canShifts = tokenStorage.hasPermission("shifts.manage")
        val canManpower = tokenStorage.hasPermission("manpower.manage")
        _uiState.update {
            it.copy(
                canManageShifts = canShifts,
                canManageManpower = canManpower,
                activeTab = if (canManpower) 0 else 1
            )
        }
        loadSites()
    }

    fun selectTab(tab: Int) {
        _uiState.update { it.copy(activeTab = tab, error = null, message = null) }
        refreshCurrent()
    }

    fun selectSite(siteCode: String) {
        _uiState.update { it.copy(selectedSiteCode = siteCode, error = null, message = null) }
        refreshCurrent()
    }

    fun selectDate(date: String) {
        _uiState.update { it.copy(selectedDate = date, error = null, message = null) }
        loadManpower()
    }

    fun updateManpowerDraft(shiftId: Int, value: String) {
        _uiState.update {
            it.copy(manpowerDrafts = it.manpowerDrafts + (shiftId to value))
        }
    }

    fun clearNotices() {
        _uiState.update { it.copy(error = null, message = null) }
    }

    private fun loadSites() {
        viewModelScope.launch {
            _uiState.update { it.copy(isLoading = true, error = null) }
            try {
                val sites = if (_uiState.value.canManageManpower) {
                    val res = apiService.getManpowerSites()
                    if (res.isSuccessful) res.body().orEmpty() else emptyList()
                } else {
                    val res = apiService.getAdminSites()
                    if (res.isSuccessful) {
                        res.body().orEmpty().map { ManpowerSiteDto(it.officeId, it.name) }
                    } else emptyList()
                }
                val first = sites.firstOrNull()?.officeId ?: ""
                _uiState.update { it.copy(sites = sites, selectedSiteCode = first, isLoading = false) }
                if (first.isNotBlank()) refreshCurrent()
            } catch (e: Exception) {
                _uiState.update { it.copy(isLoading = false, error = "Failed to load sites: ${e.message}") }
            }
        }
    }

    fun refreshCurrent() {
        if (_uiState.value.activeTab == 0 && _uiState.value.canManageManpower) {
            if (_uiState.value.selectedSiteCode.isNotBlank()) loadManpower()
        } else if (_uiState.value.canManageShifts) {
            loadShifts()
        }
    }

    private fun loadManpower() {
        val site = _uiState.value.selectedSiteCode
        val date = _uiState.value.selectedDate
        if (site.isBlank()) return
        viewModelScope.launch {
            _uiState.update { it.copy(isLoading = true, error = null) }
            try {
                val res = apiService.getManpower(site, date)
                if (res.isSuccessful && res.body() != null) {
                    val body = res.body()!!
                    val drafts = body.shifts.associate {
                        it.shiftId to (it.requiredCount?.toString() ?: "")
                    }
                    _uiState.update {
                        it.copy(manpower = body, manpowerDrafts = drafts, isLoading = false)
                    }
                } else {
                    _uiState.update { it.copy(isLoading = false, error = "Failed to load manpower (HTTP ${res.code()})") }
                }
            } catch (e: Exception) {
                _uiState.update { it.copy(isLoading = false, error = "Error: ${e.message}") }
            }
        }
    }

    fun saveManpower() {
        val mp = _uiState.value.manpower ?: return
        if (mp.isPastDate) {
            _uiState.update { it.copy(error = "Past dates are read-only.") }
            return
        }
        val entries = mutableListOf<ManpowerEntryDto>()
        for (s in mp.shifts) {
            val raw = _uiState.value.manpowerDrafts[s.shiftId]?.trim().orEmpty()
            if (raw.isEmpty()) continue
            val req = raw.toIntOrNull()
            if (req == null || req < 0) {
                _uiState.update { it.copy(error = "Invalid required count for ${s.name}") }
                return
            }
            entries.add(ManpowerEntryDto(shiftId = s.shiftId, requiredCount = req))
        }
        if (entries.isEmpty()) {
            _uiState.update { it.copy(error = "Enter required count for at least one shift.") }
            return
        }

        viewModelScope.launch {
            _uiState.update { it.copy(isSaving = true, error = null, message = null) }
            try {
                val res = apiService.saveManpower(
                    UpsertManpowerRequestDto(
                        siteCode = mp.siteCode,
                        effectiveFrom = _uiState.value.selectedDate,
                        entries = entries
                    )
                )
                if (res.isSuccessful && res.body() != null) {
                    val body = res.body()!!
                    val drafts = body.shifts.associate {
                        it.shiftId to (it.requiredCount?.toString() ?: "")
                    }
                    _uiState.update {
                        it.copy(
                            manpower = body,
                            manpowerDrafts = drafts,
                            isSaving = false,
                            message = "Manpower saved effective ${_uiState.value.selectedDate}"
                        )
                    }
                } else {
                    _uiState.update { it.copy(isSaving = false, error = "Save failed (HTTP ${res.code()})") }
                }
            } catch (e: Exception) {
                _uiState.update { it.copy(isSaving = false, error = "Save failed: ${e.message}") }
            }
        }
    }

    fun addShiftManpower(shiftName: String, requiredCount: Int) {
        val site = _uiState.value.selectedSiteCode
        val date = _uiState.value.selectedDate
        val mp = _uiState.value.manpower
        if (site.isBlank() || (mp != null && mp.isPastDate)) {
            _uiState.update { it.copy(error = "Past dates are read-only.") }
            return
        }
        if (requiredCount < 0) {
            _uiState.update { it.copy(error = "Required count must be 0 or more.") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isSaving = true, error = null, message = null) }
            try {
                val res = apiService.saveManpower(
                    UpsertManpowerRequestDto(
                        siteCode = site,
                        effectiveFrom = date,
                        entries = listOf(ManpowerEntryDto(shiftName = shiftName, requiredCount = requiredCount))
                    )
                )
                if (res.isSuccessful && res.body() != null) {
                    val body = res.body()!!
                    val drafts = body.shifts.associate {
                        it.shiftId to (it.requiredCount?.toString() ?: "")
                    }
                    _uiState.update {
                        it.copy(
                            manpower = body,
                            manpowerDrafts = drafts,
                            isSaving = false,
                            message = "Added Shift $shiftName ($requiredCount required) effective $date"
                        )
                    }
                    runCatching { remoteConfigRepository.fetchAndCacheConfig() }
                } else {
                    _uiState.update { it.copy(isSaving = false, error = "Failed to add shift (HTTP ${res.code()})") }
                }
            } catch (e: Exception) {
                _uiState.update { it.copy(isSaving = false, error = "Failed to add shift: ${e.message}") }
            }
        }
    }

    fun adjustShiftRequiredCount(shiftId: Int, delta: Int) {
        val mp = _uiState.value.manpower ?: return
        if (mp.isPastDate || _uiState.value.isSaving) return
        val current = _uiState.value.manpowerDrafts[shiftId]?.toIntOrNull()
            ?: mp.shifts.find { it.shiftId == shiftId }?.requiredCount
            ?: 0
        val next = (current + delta).coerceAtLeast(0)
        updateManpowerDraft(shiftId, next.toString())

        viewModelScope.launch {
            _uiState.update { it.copy(isSaving = true, error = null, message = null) }
            try {
                val res = apiService.saveManpower(
                    UpsertManpowerRequestDto(
                        siteCode = mp.siteCode,
                        effectiveFrom = _uiState.value.selectedDate,
                        entries = listOf(ManpowerEntryDto(shiftId = shiftId, requiredCount = next))
                    )
                )
                if (res.isSuccessful && res.body() != null) {
                    val body = res.body()!!
                    val drafts = body.shifts.associate {
                        it.shiftId to (it.requiredCount?.toString() ?: "")
                    }
                    _uiState.update {
                        it.copy(
                            manpower = body,
                            manpowerDrafts = drafts,
                            isSaving = false,
                            message = "Updated required count to $next"
                        )
                    }
                } else {
                    _uiState.update { it.copy(isSaving = false, error = "Update failed (HTTP ${res.code()})") }
                }
            } catch (e: Exception) {
                _uiState.update { it.copy(isSaving = false, error = "Update failed: ${e.message}") }
            }
        }
    }

    private fun loadShifts() {
        viewModelScope.launch {
            _uiState.update { it.copy(isLoading = true, error = null) }
            try {
                val res = apiService.getShifts(siteCode = null, includeInactive = true)
                if (res.isSuccessful) {
                    _uiState.update { it.copy(shifts = res.body().orEmpty(), isLoading = false) }
                } else {
                    _uiState.update { it.copy(isLoading = false, error = "Failed to load shifts (HTTP ${res.code()})") }
                }
            } catch (e: Exception) {
                _uiState.update { it.copy(isLoading = false, error = "Error: ${e.message}") }
            }
        }
    }

    fun saveShift(
        editingId: Int?,
        name: String,
        startTime: String,
        endTime: String,
        crossesMidnight: Boolean,
        dutyMinutes: Int,
        otEnabled: Boolean,
        otAfterMinutes: Int,
        earlyEntryMinutes: Int,
        lateEntryMinutes: Int,
        checkoutGraceMinutes: Int
    ) {
        viewModelScope.launch {
            _uiState.update { it.copy(isSaving = true, error = null, message = null) }
            try {
                val res = if (editingId == null) {
                    apiService.createShift(
                        CreateShiftRequestDto(
                            siteCode = "GLOBAL",
                            name = name.trim(),
                            startTime = startTime.trim(),
                            endTime = endTime.trim(),
                            crossesMidnight = crossesMidnight,
                            dutyMinutes = dutyMinutes,
                            otEnabled = otEnabled,
                            otAfterMinutes = otAfterMinutes,
                            earlyEntryMinutes = earlyEntryMinutes,
                            lateEntryMinutes = lateEntryMinutes,
                            checkoutGraceMinutes = checkoutGraceMinutes
                        )
                    )
                } else {
                    apiService.updateShift(
                        editingId,
                        UpdateShiftRequestDto(
                            name = name.trim(),
                            startTime = startTime.trim(),
                            endTime = endTime.trim(),
                            crossesMidnight = crossesMidnight,
                            dutyMinutes = dutyMinutes,
                            otEnabled = otEnabled,
                            otAfterMinutes = otAfterMinutes,
                            earlyEntryMinutes = earlyEntryMinutes,
                            lateEntryMinutes = lateEntryMinutes,
                            checkoutGraceMinutes = checkoutGraceMinutes
                        )
                    )
                }
                if (res.isSuccessful) {
                    _uiState.update {
                        it.copy(
                            isSaving = false,
                            message = if (editingId == null) "Shift '${name.trim()}' created." else "Shift '${name.trim()}' updated."
                        )
                    }
                    loadShifts()
                } else {
                    _uiState.update { it.copy(isSaving = false, error = "Shift save failed (HTTP ${res.code()})") }
                }
            } catch (e: Exception) {
                _uiState.update { it.copy(isSaving = false, error = "Shift save failed: ${e.message}") }
            }
        }
    }

    fun toggleShiftActive(shift: AdminSiteShiftDto) {
        viewModelScope.launch {
            _uiState.update { it.copy(isSaving = true, error = null, message = null) }
            try {
                val res = if (shift.isActive) {
                    apiService.deactivateShift(shift.id)
                } else {
                    apiService.activateShift(shift.id)
                }
                if (res.isSuccessful) {
                    _uiState.update {
                        it.copy(
                            isSaving = false,
                            message = if (shift.isActive) "Shift '${shift.name}' deactivated." else "Shift '${shift.name}' reactivated."
                        )
                    }
                    loadShifts()
                } else {
                    _uiState.update { it.copy(isSaving = false, error = "Action failed (HTTP ${res.code()})") }
                }
            } catch (e: Exception) {
                _uiState.update { it.copy(isSaving = false, error = "Action failed: ${e.message}") }
            }
        }
    }
}
