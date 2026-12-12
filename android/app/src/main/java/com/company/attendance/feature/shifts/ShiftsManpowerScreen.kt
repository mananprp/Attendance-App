package com.company.attendance.feature.shifts

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import com.company.attendance.core.network.model.AdminSiteShiftDto
import com.company.attendance.design.components.AppCard
import com.company.attendance.design.components.AppCompactButton
import com.company.attendance.design.components.AppFilterChip
import com.company.attendance.design.components.AppModalDialog
import com.company.attendance.design.components.AppScreenShell
import com.company.attendance.design.components.AppSegmentedTabs
import com.company.attendance.design.components.AttendanceTextButton
import com.company.attendance.design.components.AttendanceTextField
import com.company.attendance.design.components.PrimaryButton
import com.company.attendance.design.theme.AppAccent
import com.company.attendance.design.theme.AppBorder
import com.company.attendance.design.theme.AppDimensions
import com.company.attendance.design.theme.AppError
import com.company.attendance.design.theme.AppErrorTint
import com.company.attendance.design.theme.AppOnAccent
import com.company.attendance.design.theme.AppPrimaryText
import com.company.attendance.design.theme.AppSecondaryText
import com.company.attendance.design.theme.AppSuccess
import com.company.attendance.design.theme.AppSuccessTint
import com.company.attendance.design.theme.AppTypographyTokens
import java.time.LocalDate
import java.time.ZoneId

@Composable
fun ShiftsManpowerScreen(
    onNavigateBack: () -> Unit,
    viewModel: ShiftsManpowerViewModel = hiltViewModel()
) {
    val uiState by viewModel.uiState.collectAsState()
    var showShiftDialog by remember { mutableStateOf(false) }
    var editingShift by remember { mutableStateOf<AdminSiteShiftDto?>(null) }
    var showAddManpowerDialog by remember { mutableStateOf(false) }

    AppScreenShell(
        title = "Shifts & Manpower",
        canNavigateBack = true,
        onNavigateBack = onNavigateBack,
        floatingActionButton = {
            val isManpowerAddVisible = uiState.activeTab == 0 &&
                uiState.canManageManpower &&
                uiState.selectedSiteCode.isNotBlank() &&
                !(uiState.manpower?.isPastDate ?: false)
            val isShiftAddVisible = uiState.activeTab == 1 &&
                uiState.canManageShifts

            if (isManpowerAddVisible || isShiftAddVisible) {
                FloatingActionButton(
                    onClick = {
                        if (uiState.activeTab == 0) {
                            showAddManpowerDialog = true
                        } else {
                            editingShift = null
                            showShiftDialog = true
                        }
                    },
                    containerColor = AppAccent,
                    contentColor = AppOnAccent
                ) {
                    Icon(Icons.Default.Add, contentDescription = if (uiState.activeTab == 0) "Add Shift Manpower" else "Add Shift")
                }
            }
        }
    ) { _ ->
        Column(modifier = Modifier.fillMaxSize()) {
            val availableTabs = buildList {
                if (uiState.canManageManpower) add("Manpower" to 0)
                if (uiState.canManageShifts) add("Shifts" to 1)
            }
            if (availableTabs.size > 1) {
                val selectedIdx = availableTabs.indexOfFirst { it.second == uiState.activeTab }.coerceAtLeast(0)
                AppSegmentedTabs(
                    tabs = availableTabs.map { it.first },
                    selectedIndex = selectedIdx,
                    onSelect = { idx -> viewModel.selectTab(availableTabs[idx].second) },
                    modifier = Modifier.padding(horizontal = AppDimensions.ScreenPadding, vertical = AppDimensions.Spacing12)
                )
            }

            if (uiState.activeTab == 0 && uiState.sites.isNotEmpty()) {
                LazyRow(
                    contentPadding = PaddingValues(horizontal = AppDimensions.ScreenPadding, vertical = AppDimensions.Spacing4),
                    horizontalArrangement = Arrangement.spacedBy(AppDimensions.Spacing8)
                ) {
                    items(uiState.sites, key = { it.officeId }) { site ->
                        AppFilterChip(
                            label = site.name,
                            selected = site.officeId == uiState.selectedSiteCode,
                            onClick = { viewModel.selectSite(site.officeId) }
                        )
                    }
                }
            }

            uiState.error?.let { err ->
                AppCard(
                    containerColor = AppErrorTint,
                    borderColor = AppError.copy(alpha = 0.45f),
                    padding = AppDimensions.Spacing12,
                    modifier = Modifier.padding(horizontal = AppDimensions.ScreenPadding, vertical = AppDimensions.Spacing6)
                ) {
                    Text(text = err, color = AppError, style = AppTypographyTokens.Caption)
                }
            }

            uiState.message?.let { msg ->
                AppCard(
                    containerColor = AppSuccessTint,
                    borderColor = AppSuccess.copy(alpha = 0.45f),
                    padding = AppDimensions.Spacing12,
                    modifier = Modifier.padding(horizontal = AppDimensions.ScreenPadding, vertical = AppDimensions.Spacing6)
                ) {
                    Text(text = msg, color = AppSuccess, style = AppTypographyTokens.Caption)
                }
            }

            if (uiState.isLoading) {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(color = AppAccent)
                }
            } else if (uiState.activeTab == 0 && uiState.canManageManpower) {
                val todayStr = remember { LocalDate.now(ZoneId.of("Asia/Kolkata")).toString() }
                val tomorrowStr = remember { LocalDate.now(ZoneId.of("Asia/Kolkata")).plusDays(1).toString() }

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = AppDimensions.ScreenPadding, vertical = AppDimensions.Spacing8),
                    horizontalArrangement = Arrangement.spacedBy(AppDimensions.Spacing8),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    AppFilterChip(
                        label = "Today",
                        selected = uiState.selectedDate == todayStr,
                        onClick = { viewModel.selectDate(todayStr) }
                    )
                    AppFilterChip(
                        label = "Tomorrow",
                        selected = uiState.selectedDate == tomorrowStr,
                        onClick = { viewModel.selectDate(tomorrowStr) }
                    )
                    Text(
                        text = uiState.selectedDate,
                        style = AppTypographyTokens.Caption,
                        color = AppSecondaryText
                    )
                }

                val mp = uiState.manpower
                if (mp == null || mp.shifts.isEmpty()) {
                    Box(modifier = Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(AppDimensions.Spacing12)
                        ) {
                            Text(
                                text = "No shifts added for this site yet.",
                                style = AppTypographyTokens.BodyMedium,
                                color = AppSecondaryText
                            )
                            if (mp == null || !mp.isPastDate) {
                                AppCompactButton(
                                    text = "+ Add Shift Manpower",
                                    onClick = { showAddManpowerDialog = true },
                                    borderColor = AppAccent,
                                    contentColor = AppAccent
                                )
                            }
                        }
                    }
                } else {
                    LazyColumn(
                        contentPadding = PaddingValues(AppDimensions.ScreenPadding),
                        verticalArrangement = Arrangement.spacedBy(AppDimensions.Spacing10),
                        modifier = Modifier.weight(1f)
                    ) {
                        items(mp.shifts, key = { it.shiftId }) { s ->
                            AppCard {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = "Shift ${s.name}",
                                            style = AppTypographyTokens.BodyMedium.copy(fontWeight = FontWeight.Bold),
                                            color = AppPrimaryText
                                        )
                                        Spacer(modifier = Modifier.height(2.dp))
                                        Text(
                                            text = if (s.name.equals("Additional", ignoreCase = true)) {
                                                "Anytime (no time bound)"
                                            } else {
                                                "${s.startTime} - ${s.endTime}${if (s.crossesMidnight) " (+1d)" else ""}"
                                            },
                                            style = AppTypographyTokens.Caption,
                                            color = AppSecondaryText
                                        )
                                        Text(
                                            text = if (s.effectiveFrom != null) "Effective from ${s.effectiveFrom}" else "No figure set (unlocked)",
                                            style = AppTypographyTokens.Caption,
                                            color = AppSecondaryText
                                        )
                                    }
                                    Spacer(modifier = Modifier.width(AppDimensions.Spacing8))
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(AppDimensions.Spacing6)
                                    ) {
                                        if (!mp.isPastDate) {
                                            AppCompactButton(
                                                text = "-",
                                                onClick = { viewModel.adjustShiftRequiredCount(s.shiftId, -1) },
                                                enabled = !uiState.isSaving
                                            )
                                        }
                                        AttendanceTextField(
                                            value = uiState.manpowerDrafts[s.shiftId] ?: "",
                                            onValueChange = { viewModel.updateManpowerDraft(s.shiftId, it) },
                                            label = "Req",
                                            placeholder = "0",
                                            enabled = !mp.isPastDate,
                                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                            modifier = Modifier.width(78.dp)
                                        )
                                        if (!mp.isPastDate) {
                                            AppCompactButton(
                                                text = "+",
                                                onClick = { viewModel.adjustShiftRequiredCount(s.shiftId, 1) },
                                                enabled = !uiState.isSaving,
                                                borderColor = AppAccent,
                                                contentColor = AppAccent
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }

                    if (!mp.isPastDate) {
                        Box(modifier = Modifier.padding(AppDimensions.ScreenPadding)) {
                            PrimaryButton(
                                text = "Save Manpower (${uiState.selectedDate})",
                                onClick = { viewModel.saveManpower() },
                                isLoading = uiState.isSaving,
                                enabled = !uiState.isSaving
                            )
                        }
                    }
                }
            } else if (uiState.activeTab == 1 && uiState.canManageShifts) {
                if (uiState.shifts.isEmpty()) {
                    Box(modifier = Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
                        Text(
                            text = "No global shifts found. Tap + to add one.",
                            style = AppTypographyTokens.BodyMedium,
                            color = AppSecondaryText
                        )
                    }
                } else {
                    LazyColumn(
                        contentPadding = PaddingValues(AppDimensions.ScreenPadding),
                        verticalArrangement = Arrangement.spacedBy(AppDimensions.Spacing10),
                        modifier = Modifier.fillMaxSize()
                    ) {
                        items(uiState.shifts, key = { it.id }) { shift ->
                            AppCard {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = "Shift ${shift.name} ${if (!shift.isActive) "(Inactive)" else ""}",
                                            style = AppTypographyTokens.BodyMedium.copy(fontWeight = FontWeight.Bold),
                                            color = if (shift.isActive) AppPrimaryText else AppSecondaryText
                                        )
                                        Spacer(modifier = Modifier.height(2.dp))
                                        Text(
                                            text = "${shift.startTime} - ${shift.endTime} • ${shift.dutyMinutes}m • ${if (shift.otEnabled) "OT after ${shift.otAfterMinutes}m" else "No OT"}",
                                            style = AppTypographyTokens.Caption,
                                            color = AppSecondaryText
                                        )
                                    }
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(AppDimensions.Spacing4)
                                    ) {
                                        IconButton(onClick = {
                                            editingShift = shift
                                            showShiftDialog = true
                                        }) {
                                            Icon(Icons.Default.Edit, contentDescription = "Edit Shift", tint = AppPrimaryText)
                                        }
                                        AttendanceTextButton(
                                            text = if (shift.isActive) "Deactivate" else "Activate",
                                            color = if (shift.isActive) AppError else AppAccent,
                                            onClick = { viewModel.toggleShiftActive(shift) }
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showAddManpowerDialog) {
        AddShiftManpowerDialog(
            presets = uiState.manpower?.availablePresets.orEmpty(),
            selectedDate = uiState.selectedDate,
            onDismiss = { showAddManpowerDialog = false },
            onSave = { shiftName, count ->
                viewModel.addShiftManpower(shiftName, count)
                showAddManpowerDialog = false
            }
        )
    }

    if (showShiftDialog) {
        ShiftEditorDialog(
            editing = editingShift,
            onDismiss = { showShiftDialog = false },
            onSave = { name, start, end, midnight, duty, otEnabled, otAfter, early, late, grace ->
                viewModel.saveShift(
                    editingId = editingShift?.id,
                    name = name,
                    startTime = start,
                    endTime = end,
                    crossesMidnight = midnight,
                    dutyMinutes = duty,
                    otEnabled = otEnabled,
                    otAfterMinutes = otAfter,
                    earlyEntryMinutes = early,
                    lateEntryMinutes = late,
                    checkoutGraceMinutes = grace
                )
                showShiftDialog = false
            }
        )
    }
}

@Composable
private fun ShiftEditorDialog(
    editing: AdminSiteShiftDto?,
    onDismiss: () -> Unit,
    onSave: (String, String, String, Boolean, Int, Boolean, Int, Int, Int, Int) -> Unit
) {
    var name by remember { mutableStateOf(editing?.name ?: "") }
    var startTime by remember { mutableStateOf(editing?.startTime ?: "06:00") }
    var endTime by remember { mutableStateOf(editing?.endTime ?: "14:00") }
    var crossesMidnight by remember { mutableStateOf(editing?.crossesMidnight ?: false) }
    var dutyMinutes by remember { mutableStateOf((editing?.dutyMinutes ?: 480).toString()) }
    var otEnabled by remember { mutableStateOf(editing?.otEnabled ?: true) }
    var otAfterMinutes by remember { mutableStateOf((editing?.otAfterMinutes ?: 480).toString()) }
    var earlyEntry by remember { mutableStateOf((editing?.earlyEntryMinutes ?: 60).toString()) }
    var lateEntry by remember { mutableStateOf((editing?.lateEntryMinutes ?: 120).toString()) }
    var checkoutGrace by remember { mutableStateOf((editing?.checkoutGraceMinutes ?: 360).toString()) }

    AppModalDialog(
        title = if (editing == null) "Create Shift" else "Edit Shift ${editing.name}",
        onDismissRequest = onDismiss,
        confirmText = "Save",
        confirmEnabled = name.isNotBlank(),
        onConfirm = {
            if (name.isNotBlank()) {
                onSave(
                    name,
                    startTime,
                    endTime,
                    crossesMidnight,
                    dutyMinutes.toIntOrNull() ?: 480,
                    otEnabled,
                    otAfterMinutes.toIntOrNull() ?: 480,
                    earlyEntry.toIntOrNull() ?: 60,
                    lateEntry.toIntOrNull() ?: 120,
                    checkoutGrace.toIntOrNull() ?: 360
                )
            }
        }
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .height(380.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(AppDimensions.Spacing10)
        ) {
            if (editing == null) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(AppDimensions.Spacing6)
                ) {
                    listOf("A", "B", "C", "D").forEach { key ->
                        AppFilterChip(
                            selected = name.equals(key, ignoreCase = true),
                            onClick = {
                                name = key
                                when (key) {
                                    "A" -> { startTime = "07:00"; endTime = "15:00"; crossesMidnight = false; dutyMinutes = "480"; otEnabled = true; otAfterMinutes = "480" }
                                    "B" -> { startTime = "14:00"; endTime = "22:00"; crossesMidnight = false; dutyMinutes = "480"; otEnabled = true; otAfterMinutes = "480" }
                                    "C" -> { startTime = "22:00"; endTime = "06:00"; crossesMidnight = true; dutyMinutes = "480"; otEnabled = true; otAfterMinutes = "480" }
                                    "D" -> { startTime = "08:00"; endTime = "20:00"; crossesMidnight = false; dutyMinutes = "720"; otEnabled = true; otAfterMinutes = "720" }
                                }
                            },
                            label = key,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(AppDimensions.Spacing6)
                ) {
                    listOf("N", "G", "Single", "Additional").forEach { key ->
                        AppFilterChip(
                            selected = name.equals(key, ignoreCase = true),
                            onClick = {
                                name = key
                                when (key) {
                                    "N" -> { startTime = "21:00"; endTime = "09:00"; crossesMidnight = true; dutyMinutes = "720"; otEnabled = true; otAfterMinutes = "720" }
                                    "G", "Single" -> { startTime = "09:00"; endTime = "18:00"; crossesMidnight = false; dutyMinutes = "540"; otEnabled = false; otAfterMinutes = "540" }
                                    "Additional" -> { startTime = "00:00"; endTime = "23:59"; crossesMidnight = false; dutyMinutes = "480"; otEnabled = false; otAfterMinutes = "480" }
                                }
                            },
                            label = key,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }
            AttendanceTextField(
                value = name,
                onValueChange = { name = it },
                label = "Shift Name",
                placeholder = "e.g. A, B, C, N, G"
            )
            Row(horizontalArrangement = Arrangement.spacedBy(AppDimensions.Spacing8)) {
                AttendanceTextField(
                    value = startTime,
                    onValueChange = { startTime = it },
                    label = "Start (HH:mm)",
                    modifier = Modifier.weight(1f)
                )
                AttendanceTextField(
                    value = endTime,
                    onValueChange = { endTime = it },
                    label = "End (HH:mm)",
                    modifier = Modifier.weight(1f)
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(
                    checked = crossesMidnight,
                    onCheckedChange = { crossesMidnight = it },
                    colors = CheckboxDefaults.colors(checkedColor = AppAccent, checkmarkColor = AppOnAccent, uncheckedColor = AppBorder)
                )
                Text("Crosses midnight", style = AppTypographyTokens.BodyMedium, color = AppPrimaryText)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(AppDimensions.Spacing8)) {
                AttendanceTextField(
                    value = dutyMinutes,
                    onValueChange = { dutyMinutes = it },
                    label = "Duty (min)",
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.weight(1f)
                )
                AttendanceTextField(
                    value = otAfterMinutes,
                    onValueChange = { otAfterMinutes = it },
                    label = "OT After (min)",
                    enabled = otEnabled,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.weight(1f)
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(
                    checked = otEnabled,
                    onCheckedChange = { otEnabled = it },
                    colors = CheckboxDefaults.colors(checkedColor = AppAccent, checkmarkColor = AppOnAccent, uncheckedColor = AppBorder)
                )
                Text("OT Enabled", style = AppTypographyTokens.BodyMedium, color = AppPrimaryText)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(AppDimensions.Spacing8)) {
                AttendanceTextField(
                    value = earlyEntry,
                    onValueChange = { earlyEntry = it },
                    label = "Early (m)",
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.weight(1f)
                )
                AttendanceTextField(
                    value = lateEntry,
                    onValueChange = { lateEntry = it },
                    label = "Late (m)",
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.weight(1f)
                )
                AttendanceTextField(
                    value = checkoutGrace,
                    onValueChange = { checkoutGrace = it },
                    label = "Grace (m)",
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.weight(1f)
                )
            }
        }
    }
}

@Composable
private fun AddShiftManpowerDialog(
    presets: List<com.company.attendance.core.network.model.ShiftPresetOptionDto>,
    selectedDate: String,
    onDismiss: () -> Unit,
    onSave: (String, Int) -> Unit
) {
    val options = remember(presets) {
        if (presets.isNotEmpty()) presets
        else listOf(
            com.company.attendance.core.network.model.ShiftPresetOptionDto("A", "07:00", "15:00", false, true, false),
            com.company.attendance.core.network.model.ShiftPresetOptionDto("B", "14:00", "22:00", false, true, false),
            com.company.attendance.core.network.model.ShiftPresetOptionDto("C", "22:00", "06:00", true, true, false),
            com.company.attendance.core.network.model.ShiftPresetOptionDto("D", "08:00", "20:00", false, true, false),
            com.company.attendance.core.network.model.ShiftPresetOptionDto("N", "21:00", "09:00", true, true, false),
            com.company.attendance.core.network.model.ShiftPresetOptionDto("G", "09:00", "18:00", false, false, false),
            com.company.attendance.core.network.model.ShiftPresetOptionDto("Single", "09:00", "18:00", false, false, false),
            com.company.attendance.core.network.model.ShiftPresetOptionDto("Additional", "00:00", "23:59", false, false, false)
        )
    }
    var selectedName by remember {
        mutableStateOf(options.firstOrNull { !it.configured }?.name ?: options.first().name)
    }
    var countText by remember { mutableStateOf("1") }
    val selectedOption = options.firstOrNull { it.name.equals(selectedName, ignoreCase = true) }

    AppModalDialog(
        title = "Add Shift Manpower",
        onDismissRequest = onDismiss,
        confirmText = "Save",
        confirmEnabled = (countText.toIntOrNull() ?: -1) >= 0,
        onConfirm = {
            val count = countText.toIntOrNull() ?: return@AppModalDialog
            onSave(selectedName, count)
        }
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(AppDimensions.Spacing12)) {
            Text(
                text = "Effective from $selectedDate (carries forward until changed)",
                style = AppTypographyTokens.Caption,
                color = AppSecondaryText
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(AppDimensions.Spacing6)
            ) {
                options.take(4).forEach { opt ->
                    AppFilterChip(
                        selected = selectedName.equals(opt.name, ignoreCase = true),
                        onClick = { selectedName = opt.name },
                        label = opt.name,
                        modifier = Modifier.weight(1f)
                    )
                }
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(AppDimensions.Spacing6)
            ) {
                options.drop(4).forEach { opt ->
                    AppFilterChip(
                        selected = selectedName.equals(opt.name, ignoreCase = true),
                        onClick = { selectedName = opt.name },
                        label = opt.name,
                        modifier = Modifier.weight(1f)
                    )
                }
            }
            if (selectedOption != null) {
                Text(
                    text = if (selectedOption.name.equals("Additional", ignoreCase = true)) {
                        "Timing: Anytime (no time bound)"
                    } else {
                        "Timing: ${selectedOption.startTime} - ${selectedOption.endTime}"
                    },
                    style = AppTypographyTokens.Caption,
                    color = AppAccent
                )
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(AppDimensions.Spacing8)
            ) {
                AppCompactButton(
                    text = "-",
                    onClick = {
                        val cur = countText.toIntOrNull() ?: 0
                        countText = (cur - 1).coerceAtLeast(0).toString()
                    }
                )
                AttendanceTextField(
                    value = countText,
                    onValueChange = { countText = it },
                    label = "Required Count",
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.weight(1f)
                )
                AppCompactButton(
                    text = "+",
                    onClick = {
                        val cur = countText.toIntOrNull() ?: 0
                        countText = (cur + 1).toString()
                    },
                    borderColor = AppAccent,
                    contentColor = AppAccent
                )
            }
        }
    }
}
