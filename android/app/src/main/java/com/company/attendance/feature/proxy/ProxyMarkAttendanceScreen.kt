package com.company.attendance.feature.proxy

import android.graphics.BitmapFactory
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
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
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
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
import com.company.attendance.design.theme.AppAccent
import com.company.attendance.design.theme.AppBackground
import com.company.attendance.design.theme.AppBorder
import com.company.attendance.design.theme.AppDimensions
import com.company.attendance.design.theme.AppError
import com.company.attendance.design.theme.AppPrimaryText
import com.company.attendance.design.theme.AppSecondaryText
import com.company.attendance.design.theme.AppSuccess
import com.company.attendance.design.theme.AppSurface
import com.company.attendance.design.theme.AppTypographyTokens
import com.company.attendance.design.theme.AppWarning
import kotlinx.coroutines.flow.collectLatest
import java.io.File
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProxyMarkAttendanceScreen(
    onBack: () -> Unit,
    onLaunchCapture: (
        punchType: PunchType,
        targetUserId: String,
        targetUserName: String,
        targetSiteCode: String,
        latitude: Double,
        longitude: Double,
        distanceMeters: Float
    ) -> Unit,
    viewModel: ProxyMarkAttendanceViewModel = hiltViewModel()
) {
    val uiState by viewModel.uiState.collectAsState()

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

    Scaffold(
        containerColor = AppBackground,
        topBar = {
            TopAppBar(
                title = {
                    Text(
                        text = "Mark Attendance",
                        style = AppTypographyTokens.Title,
                        color = AppPrimaryText
                    )
                },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = "Back",
                            tint = AppPrimaryText
                        )
                    }
                },
                actions = {
                    IconButton(onClick = { viewModel.refreshRoster() }) {
                        Icon(
                            imageVector = Icons.Default.Refresh,
                            contentDescription = "Refresh Roster",
                            tint = AppPrimaryText
                        )
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = AppSurface)
            )
        }
    ) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
        ) {
            Column(modifier = Modifier.fillMaxSize()) {
                if (uiState.isSyncing) {
                    LinearProgressIndicator(
                        modifier = Modifier.fillMaxWidth(),
                        color = AppAccent
                    )
                }

                // Site Picker
                if (uiState.sites.isNotEmpty()) {
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        items(uiState.sites, key = { it.officeId }) { site ->
                            val selected = site.officeId == uiState.selectedSiteCode
                            FilterChip(
                                selected = selected,
                                onClick = { viewModel.onSiteSelected(site.officeId) },
                                label = {
                                    Text(
                                        text = site.name.ifBlank { site.officeId },
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = AppAccent,
                                    selectedLabelColor = Color.White
                                )
                            )
                        }
                    }
                }

                // Search bar
                OutlinedTextField(
                    value = uiState.searchQuery,
                    onValueChange = viewModel::onSearchQueryChanged,
                    placeholder = { Text("Search employee name or ID") },
                    leadingIcon = {
                        Icon(Icons.Default.Search, contentDescription = null, tint = AppSecondaryText)
                    },
                    trailingIcon = {
                        if (uiState.searchQuery.isNotEmpty()) {
                            IconButton(onClick = { viewModel.onSearchQueryChanged("") }) {
                                Icon(Icons.Default.Close, contentDescription = "Clear")
                            }
                        }
                    },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 4.dp)
                )

                if (uiState.isOfflineNotice) {
                    Surface(
                        color = AppWarning.copy(alpha = 0.12f),
                        shape = RoundedCornerShape(8.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 6.dp)
                    ) {
                        Text(
                            text = "Offline mode: showing cached roster for ${uiState.selectedSiteCode}.",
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

                if (filteredRoster.isEmpty() && !uiState.isSyncing) {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(24.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = if (uiState.roster.isEmpty()) {
                                "No employees found for ${uiState.selectedSiteCode}."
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
                                onClick = { viewModel.onEmployeeClicked(employee) }
                            )
                        }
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
            statusText = "Complete"
            statusColor = AppSuccess
            actionHint = "IN & OUT Done"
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
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = actionHint,
                    style = AppTypographyTokens.Caption,
                    color = AppSecondaryText
                )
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
