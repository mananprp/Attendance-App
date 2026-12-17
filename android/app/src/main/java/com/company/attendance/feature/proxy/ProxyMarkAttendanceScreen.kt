package com.company.attendance.feature.proxy

import android.graphics.BitmapFactory
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import com.company.attendance.core.database.entity.ProxyRosterEmployeeEntity
import com.company.attendance.core.model.PunchType
import com.company.attendance.design.components.AppCard
import com.company.attendance.design.components.AppFilterChip
import com.company.attendance.design.components.AppModalDialog
import com.company.attendance.design.components.AppScreenShell
import com.company.attendance.design.components.AppSegmentedTabs
import com.company.attendance.design.components.AttendanceTextField
import com.company.attendance.design.components.SearchableSitePicker
import com.company.attendance.design.components.SitePickerItem
import com.company.attendance.design.components.SyncStatusBar
import com.company.attendance.design.theme.AppAccent
import com.company.attendance.design.theme.AppAccentTint
import com.company.attendance.design.theme.AppBackground
import com.company.attendance.design.theme.AppBorder
import com.company.attendance.design.theme.AppDimensions
import com.company.attendance.design.theme.AppError
import com.company.attendance.design.theme.AppErrorTint
import com.company.attendance.design.theme.AppPrimaryText
import com.company.attendance.design.theme.AppSecondaryText
import com.company.attendance.design.theme.AppSuccess
import com.company.attendance.design.theme.AppSuccessTint
import com.company.attendance.design.theme.AppSurface
import com.company.attendance.design.theme.AppWarning
import com.company.attendance.design.theme.AppWarningTint
import com.company.attendance.design.theme.AppTypographyTokens
import com.company.attendance.design.theme.AppWarning
import kotlinx.coroutines.flow.collectLatest
import java.io.File
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

@Composable
fun ProxyMarkAttendanceScreen(
    showBackButton: Boolean = true,
    onBack: () -> Unit,
    onLaunchCapture: (
        punchType: PunchType,
        targetUserId: String,
        targetUserName: String,
        targetSiteCode: String,
        locationType: String,
        latitude: Double,
        longitude: Double,
        distanceMeters: Float
    ) -> Unit,
    viewModel: ProxyMarkAttendanceViewModel = hiltViewModel()
) {
    val uiState by viewModel.uiState.collectAsState()
    var deleteTargetEmployee by remember { mutableStateOf<ProxyRosterEmployeeEntity?>(null) }
    var deleteReason by remember { mutableStateOf("") }

    LaunchedEffect(Unit) {
        viewModel.loadInitial()
    }

    LaunchedEffect(Unit) {
        viewModel.navigationEvents.collectLatest { event ->
            when (event) {
                is ProxyMarkNavigationEvent.LaunchProxyCapture -> {
                    onLaunchCapture(
                        event.punchType,
                        event.targetUserId,
                        event.targetUserName,
                        event.targetSiteCode,
                        event.locationType,
                        event.latitude,
                        event.longitude,
                        event.distanceMeters
                    )
                }
            }
        }
    }

    val filteredRoster = remember(uiState.roster, uiState.searchQuery) {
        val q = uiState.searchQuery.trim()
        if (q.isEmpty()) {
            uiState.roster
        } else {
            uiState.roster.filter {
                it.displayName.contains(q, ignoreCase = true) ||
                    it.userId.contains(q, ignoreCase = true)
            }
        }
    }

    AppScreenShell(
        title = "Team Attendance",
        canNavigateBack = showBackButton,
        onNavigateBack = onBack,
        actions = {
            IconButton(onClick = { viewModel.refreshRoster() }) {
                Icon(
                    imageVector = Icons.Default.Refresh,
                    contentDescription = "Refresh Roster",
                    tint = AppPrimaryText
                )
            }
        }
    ) { _ ->
        Box(modifier = Modifier.fillMaxSize()) {
            Column(modifier = Modifier.fillMaxSize()) {
                if (uiState.isSyncing) {
                    LinearProgressIndicator(
                        modifier = Modifier.fillMaxWidth(),
                        color = AppAccent
                    )
                }

                // Site Picker
                if (uiState.sites.isNotEmpty()) {
                    SearchableSitePicker(
                        sites = uiState.sites.map { SitePickerItem(it.officeId, it.name.ifBlank { "Unnamed Site" }) },
                        selectedOfficeId = uiState.selectedSiteCode,
                        onSiteSelected = viewModel::onSiteSelected,
                        placeholder = "Select site",
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
                    )
                }

                // Search bar
                AttendanceTextField(
                    value = uiState.searchQuery,
                    onValueChange = viewModel::onSearchQueryChanged,
                    placeholder = "Search employee name or ID",
                    leadingIcon = {
                        Icon(Icons.Default.Search, contentDescription = null, tint = AppSecondaryText)
                    },
                    trailingIcon = {
                        if (uiState.searchQuery.isNotEmpty()) {
                            IconButton(onClick = { viewModel.onSearchQueryChanged("") }) {
                                Icon(Icons.Default.Close, contentDescription = "Clear", tint = AppSecondaryText)
                            }
                        }
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = AppDimensions.ScreenPadding, vertical = AppDimensions.Spacing4)
                )

                if (uiState.pendingTodayCount > 0 || uiState.isSyncingPunches) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 6.dp)
                    ) {
                        SyncStatusBar(
                            pendingCount = uiState.pendingTodayCount,
                            lastSyncedText = null,
                            isSyncing = uiState.isSyncingPunches,
                            onSyncNowClick = viewModel::syncPendingPunchesNow
                        )
                    }
                }

                if (uiState.appUpdateRequiredBanner) {
                    Surface(
                        color = AppError.copy(alpha = 0.16f),
                        border = BorderStroke(1.dp, AppError.copy(alpha = 0.45f)),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 6.dp)
                    ) {
                        Text(
                            text = "Please update the app. One or more punches require a newer app version.",
                            style = AppTypographyTokens.BodyMedium.copy(fontWeight = FontWeight.SemiBold),
                            color = AppError,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
                        )
                    }
                }

                if (uiState.rejectedPunches.isNotEmpty() || uiState.cappedFailedPunches.isNotEmpty()) {
                    Surface(
                        color = AppSurface,
                        border = BorderStroke(1.dp, AppError.copy(alpha = 0.35f)),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 6.dp)
                    ) {
                        Column(
                            modifier = Modifier.padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            if (uiState.rejectedPunches.isNotEmpty()) {
                                Text(
                                    text = "Not accepted (${uiState.rejectedPunches.size})",
                                    style = AppTypographyTokens.Caption.copy(fontWeight = FontWeight.Bold),
                                    color = AppError
                                )
                                uiState.rejectedPunches.take(3).forEach { p ->
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        modifier = Modifier.fillMaxWidth()
                                    ) {
                                        Text(
                                            text = "${p.userId} • ${p.type} (${formatEpochShortTime(p.punchTimeUtc)}): ${p.syncError ?: "Rejected"}",
                                            style = AppTypographyTokens.Caption,
                                            color = AppPrimaryText,
                                            modifier = Modifier.weight(1f)
                                        )
                                        IconButton(
                                            onClick = { viewModel.dismissRejectedPunch(p.punchUuid) },
                                            modifier = Modifier.size(24.dp)
                                        ) {
                                            Icon(
                                                imageVector = Icons.Default.Close,
                                                contentDescription = "Dismiss",
                                                tint = AppSecondaryText,
                                                modifier = Modifier.size(14.dp)
                                            )
                                        }
                                    }
                                }
                            }
                            if (uiState.cappedFailedPunches.isNotEmpty()) {
                                Text(
                                    text = "Not synced, tap to retry (${uiState.cappedFailedPunches.size})",
                                    style = AppTypographyTokens.Caption.copy(fontWeight = FontWeight.Bold),
                                    color = AppWarning
                                )
                                uiState.cappedFailedPunches.take(3).forEach { p ->
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clickable { viewModel.retryFailedPunch(p.punchUuid) }
                                            .padding(vertical = 2.dp)
                                    ) {
                                        Text(
                                            text = "${p.userId} • ${p.type} (${formatEpochShortTime(p.punchTimeUtc)}): Tap to retry",
                                            style = AppTypographyTokens.Caption,
                                            color = AppWarning,
                                            modifier = Modifier.weight(1f)
                                        )
                                        IconButton(
                                            onClick = { viewModel.discardFailedPunch(p.punchUuid) },
                                            modifier = Modifier.size(24.dp)
                                        ) {
                                            Icon(
                                                imageVector = Icons.Default.Close,
                                                contentDescription = "Discard",
                                                tint = AppSecondaryText,
                                                modifier = Modifier.size(14.dp)
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                if (uiState.isOfflineNotice) {
                    Surface(
                        color = AppWarning.copy(alpha = 0.12f),
                        shape = RoundedCornerShape(8.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 6.dp)
                    ) {
                    val selectedSiteName = uiState.sites.firstOrNull { it.officeId == uiState.selectedSiteCode }?.name ?: "this site"
                    Text(
                        text = "Offline mode: showing cached roster for $selectedSiteName.",
                            style = AppTypographyTokens.Caption,
                            color = AppWarning,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                        )
                    }
                }

                uiState.bannerMessage?.let { msg ->
                    Surface(
                        color = AppError.copy(alpha = 0.12f),
                        border = BorderStroke(1.dp, AppError.copy(alpha = 0.35f)),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 6.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = msg,
                                style = AppTypographyTokens.BodyMedium,
                                color = AppError,
                                modifier = Modifier.weight(1f)
                            )
                            IconButton(
                                onClick = viewModel::clearBanner,
                                modifier = Modifier.size(28.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Close,
                                    contentDescription = "Dismiss",
                                    tint = AppError,
                                    modifier = Modifier.size(16.dp)
                                )
                            }
                        }
                    }
                }

                AppSegmentedTabs(
                    tabs = listOf("Roster", "Today by Shift"),
                    selectedIndex = if (uiState.showShiftView) 1 else 0,
                    onSelect = { idx -> viewModel.toggleShiftView(idx == 1) },
                    modifier = Modifier.padding(horizontal = AppDimensions.ScreenPadding, vertical = AppDimensions.Spacing8)
                )

                if (uiState.showShiftView) {
                    val query = uiState.searchQuery.trim()
                    val filteredSites = uiState.todayByShiftSites.map { site ->
                        if (query.isBlank()) site
                        else site.copy(
                            shifts = site.shifts.map { grp ->
                                grp.copy(
                                    records = grp.records.filter {
                                        it.userName.contains(query, ignoreCase = true) ||
                                            it.userId.contains(query, ignoreCase = true)
                                    }
                                )
                            }.filter { it.records.isNotEmpty() },
                            rejectedPunches = site.rejectedPunches.filter {
                                it.userName.contains(query, ignoreCase = true) ||
                                    it.userId.contains(query, ignoreCase = true)
                            }
                        )
                    }.filter { it.shifts.isNotEmpty() || it.rejectedPunches.isNotEmpty() }

                    if (uiState.isLoadingShiftView) {
                        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(color = AppAccent)
                        }
                    } else if (filteredSites.isEmpty()) {
                        Box(modifier = Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
                            Text(
                                text = if (query.isBlank()) "No shift attendance data available." else "No shift records match \"$query\".",
                                style = AppTypographyTokens.BodyMedium,
                                color = AppSecondaryText
                            )
                        }
                    } else {
                        LazyColumn(
                            contentPadding = PaddingValues(AppDimensions.ScreenPadding),
                            verticalArrangement = Arrangement.spacedBy(AppDimensions.Spacing12),
                            modifier = Modifier.fillMaxSize()
                        ) {
                            filteredSites.forEach { site ->
                                site.shifts.forEach { grp ->
                                    item(key = "shift_hdr_${site.siteCode}_${grp.shiftId}_${grp.shiftName}") {
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .padding(top = 6.dp, bottom = 2.dp),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text(
                                                text = "Shift ${grp.shiftName}",
                                                style = AppTypographyTokens.BodyMedium.copy(fontWeight = FontWeight.Bold),
                                                color = AppPrimaryText
                                            )
                                            Surface(
                                                shape = RoundedCornerShape(10.dp),
                                                color = if (grp.records.isNotEmpty()) AppAccentTint else AppBackground,
                                                border = BorderStroke(1.dp, if (grp.records.isNotEmpty()) AppAccent.copy(alpha = 0.3f) else AppBorder)
                                            ) {
                                                Text(
                                                    text = "${grp.records.size} marked",
                                                    style = AppTypographyTokens.Caption.copy(fontWeight = FontWeight.Medium),
                                                    color = if (grp.records.isNotEmpty()) AppAccent else AppSecondaryText,
                                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                                )
                                            }
                                        }
                                    }
                                    if (grp.records.isEmpty()) {
                                        item(key = "shift_empty_${site.siteCode}_${grp.shiftId}_${grp.shiftName}") {
                                            Text(
                                                text = "No punches recorded yet",
                                                style = AppTypographyTokens.Caption,
                                                color = AppSecondaryText,
                                                modifier = Modifier.padding(bottom = 4.dp)
                                            )
                                        }
                                    } else {
                                        items(
                                            items = grp.records,
                                            key = { rec -> "shift_rec_${site.siteCode}_${grp.shiftId}_${rec.userId}" }
                                        ) { rec ->
                                            val rosterMatch = remember(uiState.roster, rec.userId) {
                                                uiState.roster.firstOrNull { it.userId == rec.userId }
                                            }
                                            val thumbBitmap = remember(rosterMatch?.photoPath) {
                                                val path = rosterMatch?.photoPath
                                                if (!path.isNullOrBlank() && File(path).exists()) {
                                                    runCatching { BitmapFactory.decodeFile(path) }.getOrNull()
                                                } else {
                                                    null
                                                }
                                            }
                                            val inT = rec.inTimeUtc?.let { formatLocalShortTime(it) }
                                            val outT = rec.outTimeUtc?.let { formatLocalShortTime(it) }
                                            val (pillText, pillColor, subHint) = when {
                                                !inT.isNullOrBlank() && !outT.isNullOrBlank() -> Triple(
                                                    "IN $inT • OUT $outT",
                                                    AppSuccess,
                                                    if (rec.otMinutes > 0) "Completed • OT ${rec.otMinutes}m" else "Completed"
                                                )
                                                !inT.isNullOrBlank() -> Triple(
                                                    "IN $inT",
                                                    AppAccent,
                                                    if (rec.status.uppercase() == "MISSED_PUNCH") "Missed Out" else "In Progress"
                                                )
                                                else -> Triple(
                                                    rec.status.lowercase().replace('_', ' ').replaceFirstChar { c -> c.uppercase() },
                                                    AppSecondaryText,
                                                    "Recorded"
                                                )
                                            }
                                            Surface(
                                                shape = RoundedCornerShape(AppDimensions.CardCornerRadius),
                                                color = AppSurface,
                                                border = BorderStroke(1.dp, AppBorder),
                                                modifier = Modifier.fillMaxWidth()
                                            ) {
                                                Row(
                                                    modifier = Modifier.padding(14.dp),
                                                    verticalAlignment = Alignment.CenterVertically
                                                ) {
                                                    if (thumbBitmap != null) {
                                                        Image(
                                                            bitmap = thumbBitmap.asImageBitmap(),
                                                            contentDescription = rec.userName,
                                                            contentScale = ContentScale.Crop,
                                                            modifier = Modifier
                                                                .size(44.dp)
                                                                .clip(CircleShape)
                                                        )
                                                    } else {
                                                        Box(
                                                            modifier = Modifier
                                                                .size(44.dp)
                                                                .clip(CircleShape)
                                                                .background(AppBackground),
                                                            contentAlignment = Alignment.Center
                                                        ) {
                                                            Text(
                                                                text = rec.userName.take(1).uppercase(),
                                                                color = AppPrimaryText,
                                                                fontWeight = FontWeight.Bold
                                                            )
                                                        }
                                                    }

                                                    Spacer(modifier = Modifier.width(12.dp))

                                                    Column(modifier = Modifier.weight(1f)) {
                                                        Text(
                                                            text = rec.userName,
                                                            style = AppTypographyTokens.BodyMedium.copy(fontWeight = FontWeight.SemiBold),
                                                            color = AppPrimaryText,
                                                            maxLines = 1,
                                                            overflow = TextOverflow.Ellipsis
                                                        )
                                                        Text(
                                                            text = rec.userId,
                                                            style = AppTypographyTokens.Caption,
                                                            color = AppSecondaryText
                                                        )
                                                    }

                                                    Column(horizontalAlignment = Alignment.End) {
                                                        Surface(
                                                            shape = RoundedCornerShape(12.dp),
                                                            color = pillColor.copy(alpha = 0.14f)
                                                        ) {
                                                            Text(
                                                                text = pillText,
                                                                style = AppTypographyTokens.Caption.copy(fontWeight = FontWeight.SemiBold),
                                                                color = pillColor,
                                                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                                                            )
                                                        }
                                                        Spacer(modifier = Modifier.height(4.dp))
                                                        Text(
                                                            text = subHint,
                                                            style = AppTypographyTokens.Caption,
                                                            color = AppSecondaryText
                                                        )
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                                if (site.rejectedPunches.isNotEmpty()) {
                                    item(key = "rej_${site.siteCode}") {
                                        AppCard(
                                            containerColor = AppErrorTint,
                                            borderColor = AppError.copy(alpha = 0.45f),
                                            padding = AppDimensions.Spacing14
                                        ) {
                                            Column(verticalArrangement = Arrangement.spacedBy(AppDimensions.Spacing8)) {
                                                Text(
                                                    text = "Rejected Punches (${site.rejectedPunches.size})",
                                                    style = AppTypographyTokens.BodyMedium.copy(fontWeight = FontWeight.Bold),
                                                    color = AppError
                                                )
                                                site.rejectedPunches.forEachIndexed { idx, rp ->
                                                    if (idx > 0) {
                                                        androidx.compose.material3.HorizontalDivider(
                                                            color = AppError.copy(alpha = 0.25f)
                                                        )
                                                    }
                                                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                                        Text(
                                                            text = "${rp.userName} (${rp.userId})",
                                                            style = AppTypographyTokens.BodyMedium.copy(fontWeight = FontWeight.SemiBold),
                                                            color = AppPrimaryText
                                                        )
                                                        Text(
                                                            text = "${rp.rejectionCode}: ${rp.rejectionReason}",
                                                            style = AppTypographyTokens.Caption,
                                                            color = AppError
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
                } else if (filteredRoster.isEmpty() && !uiState.isSyncing) {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(24.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        val selectedSiteName = uiState.sites.firstOrNull { it.officeId == uiState.selectedSiteCode }?.name ?: "this site"
                        Text(
                            text = if (uiState.roster.isEmpty()) {
                                "No employees found for $selectedSiteName."
                            } else {
                                "No employees match \"${uiState.searchQuery}\"."
                            },
                            style = AppTypographyTokens.BodyMedium,
                            color = AppSecondaryText
                        )
                    }
                } else {
                    LazyColumn(
                        contentPadding = PaddingValues(16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                        modifier = Modifier.fillMaxSize()
                    ) {
                        items(filteredRoster, key = { it.userId }) { employee ->
                            ProxyEmployeeRow(
                                employee = employee,
                                isQueuedForSync = employee.userId in uiState.queuedUserIds,
                                canDelete = uiState.canDeletePunches && !employee.inPunchUuid.isNullOrBlank(),
                                onDeleteClick = {
                                    deleteTargetEmployee = employee
                                    deleteReason = ""
                                },
                                onClick = { viewModel.onEmployeeClicked(employee) }
                            )
                        }
                    }
                }
            }

            if (deleteTargetEmployee != null) {
                val target = deleteTargetEmployee!!
                AppModalDialog(
                    title = "Delete Punch",
                    onDismissRequest = { deleteTargetEmployee = null },
                    confirmText = "Delete",
                    isDestructive = true,
                    confirmEnabled = deleteReason.trim().isNotEmpty(),
                    onConfirm = {
                        val uuid = target.inPunchUuid
                        val r = deleteReason.trim()
                        if (!uuid.isNullOrBlank() && r.isNotEmpty()) {
                            viewModel.deleteEmployeePunch(uuid, r)
                            deleteTargetEmployee = null
                        }
                    }
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(AppDimensions.Spacing10)) {
                        Text(
                            text = "Delete today's shift punch (IN & OUT) for ${target.displayName} (${target.userId})?",
                            style = AppTypographyTokens.BodyMedium,
                            color = AppSecondaryText
                        )
                        AttendanceTextField(
                            value = deleteReason,
                            onValueChange = { deleteReason = it },
                            label = "Reason (required)",
                            placeholder = "Enter reason..."
                        )
                    }
                }
            }

            if (uiState.isCheckingAction) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(Color.Black.copy(alpha = 0.35f)),
                    contentAlignment = Alignment.Center
                ) {
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = AppSurface
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 20.dp, vertical = 16.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            CircularProgressIndicator(modifier = Modifier.size(22.dp), strokeWidth = 2.5.dp)
                            Text(
                                text = "Verifying site GPS...",
                                style = AppTypographyTokens.BodyMedium,
                                color = AppPrimaryText
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ProxyEmployeeRow(
    employee: ProxyRosterEmployeeEntity,
    isQueuedForSync: Boolean = false,
    canDelete: Boolean = false,
    onDeleteClick: () -> Unit = {},
    onClick: () -> Unit
) {
    val thumbBitmap = remember(employee.photoPath) {
        val path = employee.photoPath
        if (!path.isNullOrBlank() && File(path).exists()) {
            runCatching { BitmapFactory.decodeFile(path) }.getOrNull()
        } else {
            null
        }
    }

    val statusText: String
    val statusColor: Color
    val actionHint: String

    when {
        !employee.hasPhoto || employee.embedding == null -> {
            statusText = "No Photo"
            statusColor = AppError
            actionHint = "Needs Enrollment"
        }
        !employee.inTimeUtc.isNullOrBlank() && !employee.outTimeUtc.isNullOrBlank() -> {
            val inStr = formatLocalShortTime(employee.inTimeUtc)
            val outStr = formatLocalShortTime(employee.outTimeUtc)
            statusText = "IN $inStr • OUT $outStr"
            statusColor = AppSuccess
            actionHint = "Tap to update OUT"
        }
        !employee.inTimeUtc.isNullOrBlank() -> {
            statusText = "IN ${formatLocalShortTime(employee.inTimeUtc)}"
            statusColor = AppAccent
            actionHint = "Tap for OUT"
        }
        else -> {
            statusText = "Not Marked"
            statusColor = AppSecondaryText
            actionHint = "Tap for IN"
        }
    }

    Surface(
        shape = RoundedCornerShape(AppDimensions.CardCornerRadius),
        color = AppSurface,
        border = BorderStroke(1.dp, AppBorder),
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
    ) {
        Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (thumbBitmap != null) {
                Image(
                    bitmap = thumbBitmap.asImageBitmap(),
                    contentDescription = employee.displayName,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .size(44.dp)
                        .clip(CircleShape)
                )
            } else {
                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .clip(CircleShape)
                        .background(AppBorder),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = employee.displayName.take(1).uppercase(),
                        style = AppTypographyTokens.BodyMedium.copy(fontWeight = FontWeight.Bold),
                        color = AppSecondaryText
                    )
                }
            }

            Spacer(modifier = Modifier.width(12.dp))

            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = employee.displayName,
                    style = AppTypographyTokens.BodyMedium.copy(fontWeight = FontWeight.SemiBold),
                    color = AppPrimaryText,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = employee.userId,
                    style = AppTypographyTokens.Caption,
                    color = AppSecondaryText
                )
            }

            Column(horizontalAlignment = Alignment.End) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    if (isQueuedForSync) {
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = AppWarning.copy(alpha = 0.16f)
                        ) {
                            Text(
                                text = "Queued",
                                style = AppTypographyTokens.Caption.copy(fontWeight = FontWeight.SemiBold),
                                color = AppWarning,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                            )
                        }
                    }
                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = statusColor.copy(alpha = 0.14f)
                    ) {
                        Text(
                            text = statusText,
                            style = AppTypographyTokens.Caption.copy(fontWeight = FontWeight.SemiBold),
                            color = statusColor,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                        )
                    }
                }
                Spacer(modifier = Modifier.height(4.dp))
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = actionHint,
                        style = AppTypographyTokens.Caption,
                        color = AppSecondaryText
                    )
                    if (canDelete) {
                        IconButton(
                            onClick = onDeleteClick,
                            modifier = Modifier.size(28.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Default.Delete,
                                contentDescription = "Delete Punch",
                                tint = AppError,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }
            }
        }
    }
}

private fun formatLocalShortTime(isoUtc: String): String {
    return runCatching {
        val instant = Instant.parse(isoUtc)
        val local = instant.atZone(ZoneId.systemDefault())
        local.format(DateTimeFormatter.ofPattern("hh:mm a"))
    }.getOrDefault("")
}

private fun formatEpochShortTime(epochMs: Long): String {
    return runCatching {
        val instant = Instant.ofEpochMilli(epochMs)
        val local = instant.atZone(ZoneId.systemDefault())
        local.format(DateTimeFormatter.ofPattern("hh:mm a"))
    }.getOrDefault("")
}
