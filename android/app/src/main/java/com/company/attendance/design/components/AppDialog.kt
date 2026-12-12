package com.company.attendance.design.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.company.attendance.design.theme.AppBorder
import com.company.attendance.design.theme.AppDimensions
import com.company.attendance.design.theme.AppError
import com.company.attendance.design.theme.AppPrimaryText
import com.company.attendance.design.theme.AppSecondaryText
import com.company.attendance.design.theme.AppSurface
import com.company.attendance.design.theme.AppTypographyTokens

/**
 * Standardized Findez Dark modal dialog replacing ad-hoc AlertDialogs.
 */
@Composable
fun AppModalDialog(
    title: String,
    onDismissRequest: () -> Unit,
    confirmText: String,
    onConfirm: () -> Unit,
    modifier: Modifier = Modifier,
    dismissText: String? = "Cancel",
    confirmEnabled: Boolean = true,
    isDestructive: Boolean = false,
    content: @Composable ColumnScope.() -> Unit
) {
    Dialog(
        onDismissRequest = onDismissRequest,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = modifier
                .fillMaxWidth()
                .padding(horizontal = AppDimensions.ScreenPadding),
            shape = RoundedCornerShape(AppDimensions.CardCornerRadius),
            color = AppSurface,
            border = BorderStroke(AppDimensions.CardBorderWidth, AppBorder)
        ) {
            Column(
                modifier = Modifier.padding(AppDimensions.Spacing20)
            ) {
                Text(
                    text = title,
                    style = AppTypographyTokens.Title.copy(fontWeight = FontWeight.SemiBold),
                    color = AppPrimaryText
                )
                Spacer(modifier = Modifier.height(AppDimensions.Spacing12))
                content()
                Spacer(modifier = Modifier.height(AppDimensions.Spacing20))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(AppDimensions.Spacing10)
                ) {
                    if (dismissText != null) {
                        AttendanceTextButton(
                            text = dismissText,
                            onClick = onDismissRequest,
                            color = AppSecondaryText,
                            modifier = Modifier.weight(1f)
                        )
                    }
                    if (isDestructive) {
                        DangerButton(
                            text = confirmText,
                            onClick = onConfirm,
                            enabled = confirmEnabled,
                            modifier = Modifier.weight(1f)
                        )
                    } else {
                        PrimaryButton(
                            text = confirmText,
                            onClick = onConfirm,
                            enabled = confirmEnabled,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }
        }
    }
}
