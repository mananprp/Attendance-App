package com.company.attendance.design.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.outlined.SystemUpdate
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import com.company.attendance.core.update.AppUpdateInfo
import com.company.attendance.core.update.UpdateDownloadState
import com.company.attendance.design.theme.AppAccent
import com.company.attendance.design.theme.AppAccentTint
import com.company.attendance.design.theme.AppBorder
import com.company.attendance.design.theme.AppDimensions
import com.company.attendance.design.theme.AppError
import com.company.attendance.design.theme.AppPrimaryText
import com.company.attendance.design.theme.AppSecondaryText
import com.company.attendance.design.theme.AppSurface
import com.company.attendance.design.theme.AppTypographyTokens
import java.io.File

@Composable
fun AppUpdateDialog(
    updateInfo: AppUpdateInfo,
    downloadState: UpdateDownloadState,
    onUpdateClick: () -> Unit,
    onInstallClick: (File) -> Unit,
    onDismiss: () -> Unit
) {
    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(AppDimensions.CardCornerRadius),
            color = AppSurface,
            border = BorderStroke(1.dp, AppBorder),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(AppDimensions.Spacing20)) {
                // Header with small top-right cross button
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = AppAccentTint,
                            modifier = Modifier.size(36.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.SystemUpdate,
                                contentDescription = null,
                                tint = AppAccent,
                                modifier = Modifier.padding(8.dp)
                            )
                        }
                        Spacer(modifier = Modifier.width(10.dp))
                        Column {
                            Text(
                                text = "Update Available",
                                style = AppTypographyTokens.Title.copy(fontWeight = FontWeight.Bold),
                                color = AppPrimaryText
                            )
                            Text(
                                text = "Version ${updateInfo.versionName}",
                                style = AppTypographyTokens.Caption.copy(fontWeight = FontWeight.SemiBold),
                                color = AppAccent
                            )
                        }
                    }

                    IconButton(
                        onClick = onDismiss,
                        modifier = Modifier.size(28.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.Close,
                            contentDescription = "Dismiss",
                            tint = AppSecondaryText,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }

                Spacer(modifier = Modifier.height(AppDimensions.Spacing12))

                Text(
                    text = updateInfo.releaseNotes?.takeIf { it.isNotBlank() }
                        ?: "A newer version of the Attendance App is available. Please update to get the latest fixes and features.",
                    style = AppTypographyTokens.BodyMedium,
                    color = AppSecondaryText
                )

                when (downloadState) {
                    is UpdateDownloadState.Downloading -> {
                        Spacer(modifier = Modifier.height(AppDimensions.Spacing16))
                        if (downloadState.progress != null) {
                            LinearProgressIndicator(
                                progress = { downloadState.progress },
                                modifier = Modifier.fillMaxWidth(),
                                color = AppAccent
                            )
                            Spacer(modifier = Modifier.height(6.dp))
                            Text(
                                text = "Downloading ${(downloadState.progress * 100).toInt()}%...",
                                style = AppTypographyTokens.Caption,
                                color = AppSecondaryText
                            )
                        } else {
                            LinearProgressIndicator(
                                modifier = Modifier.fillMaxWidth(),
                                color = AppAccent
                            )
                            Spacer(modifier = Modifier.height(6.dp))
                            Text(
                                text = "Starting download...",
                                style = AppTypographyTokens.Caption,
                                color = AppSecondaryText
                            )
                        }
                    }
                    is UpdateDownloadState.Error -> {
                        Spacer(modifier = Modifier.height(AppDimensions.Spacing12))
                        Text(
                            text = downloadState.message,
                            style = AppTypographyTokens.Caption,
                            color = AppError
                        )
                    }
                    is UpdateDownloadState.ReadyToInstall -> {
                        Spacer(modifier = Modifier.height(AppDimensions.Spacing12))
                        Text(
                            text = "Download complete. Tap Install Update if the installer did not open automatically.",
                            style = AppTypographyTokens.Caption,
                            color = AppAccent
                        )
                    }
                    UpdateDownloadState.Idle -> Unit
                }

                Spacer(modifier = Modifier.height(AppDimensions.Spacing20))

                when (downloadState) {
                    is UpdateDownloadState.Downloading -> {
                        PrimaryButton(
                            text = "Downloading...",
                            onClick = {},
                            enabled = false,
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                    is UpdateDownloadState.ReadyToInstall -> {
                        PrimaryButton(
                            text = "Install Update",
                            onClick = { onInstallClick(downloadState.apkFile) },
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                    is UpdateDownloadState.Error -> {
                        PrimaryButton(
                            text = "Retry Update",
                            onClick = onUpdateClick,
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                    UpdateDownloadState.Idle -> {
                        PrimaryButton(
                            text = "Update",
                            onClick = onUpdateClick,
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                }
            }
        }
    }
}
