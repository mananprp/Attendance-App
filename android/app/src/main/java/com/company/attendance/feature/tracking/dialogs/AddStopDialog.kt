package com.company.attendance.feature.tracking.dialogs

import android.graphics.BitmapFactory
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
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
import androidx.compose.material3.BasicAlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import java.io.File
import java.util.UUID
import com.company.attendance.design.components.PrimaryButton
import com.company.attendance.design.components.SecondaryButton
import com.company.attendance.design.theme.AppAccent
import com.company.attendance.design.theme.AppBackground
import com.company.attendance.design.theme.AppBorder
import com.company.attendance.design.theme.AppDimensions
import com.company.attendance.design.theme.AppPrimaryText
import com.company.attendance.design.theme.AppSecondaryText
import com.company.attendance.design.theme.AppSurface
import com.company.attendance.design.theme.AppTypographyTokens

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AddStopDialog(
    onDismiss: () -> Unit,
    onConfirm: (stopName: String, photoUri: Uri?) -> Unit,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    var stopName by remember { mutableStateOf("") }
    var capturedPhotoUri by remember { mutableStateOf<Uri?>(null) }
    var pendingCaptureUri by remember { mutableStateOf<Uri?>(null) }

    val cameraLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.TakePicture()
    ) { success ->
        if (success && pendingCaptureUri != null) {
            capturedPhotoUri = pendingCaptureUri
        }
    }

    val launchCamera = {
        val cacheDir = File(context.cacheDir, "stop_capture").apply { mkdirs() }
        val tempFile = File(cacheDir, "stop_${UUID.randomUUID()}.jpg")
        val uri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            tempFile
        )
        pendingCaptureUri = uri
        cameraLauncher.launch(uri)
    }

    val previewBitmap = remember(capturedPhotoUri) {
        capturedPhotoUri?.let { uri ->
            try {
                context.contentResolver.openInputStream(uri)?.use { stream ->
                    val opts = BitmapFactory.Options().apply { inSampleSize = 4 }
                    BitmapFactory.decodeStream(stream, null, opts)
                }
            } catch (_: Exception) {
                null
            }
        }
    }

    BasicAlertDialog(
        onDismissRequest = onDismiss,
        modifier = modifier
    ) {
        Surface(
            shape = RoundedCornerShape(24.dp),
            color = AppSurface,
            border = BorderStroke(AppDimensions.BorderWidth, AppBorder),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(AppDimensions.Spacing24)
            ) {
                Text(
                    text = "Record Site Stop",
                    style = AppTypographyTokens.Title.copy(fontWeight = FontWeight.Bold),
                    color = AppPrimaryText
                )

                Spacer(modifier = Modifier.height(4.dp))

                Text(
                    text = "Log a checkpoint or inspection milestone at your current coordinates.",
                    style = AppTypographyTokens.Caption,
                    color = AppSecondaryText
                )

                Spacer(modifier = Modifier.height(AppDimensions.Spacing16))

                OutlinedTextField(
                    value = stopName,
                    onValueChange = { stopName = it },
                    placeholder = { Text("e.g. Site Visit #2, Cement Check", color = AppSecondaryText) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = AppAccent,
                        unfocusedBorderColor = AppBorder,
                        focusedTextColor = AppPrimaryText,
                        unfocusedTextColor = AppPrimaryText,
                        cursorColor = AppAccent
                    ),
                    modifier = Modifier.fillMaxWidth()
                )

                Spacer(modifier = Modifier.height(AppDimensions.Spacing12))

                if (previewBitmap != null) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Image(
                            bitmap = previewBitmap.asImageBitmap(),
                            contentDescription = "Stop photo preview",
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .size(64.dp)
                                .clip(RoundedCornerShape(10.dp))
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(onClick = launchCamera) {
                                Text("Retake")
                            }
                            TextButton(onClick = { capturedPhotoUri = null }) {
                                Text("Remove")
                            }
                        }
                    }
                } else {
                    OutlinedButton(
                        onClick = launchCamera,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("Add Photo (Optional)")
                    }
                }

                Spacer(modifier = Modifier.height(AppDimensions.Spacing20))

                Row(
                    modifier = Modifier.fillMaxWidth()
                ) {
                    SecondaryButton(
                        text = "Cancel",
                        onClick = onDismiss,
                        modifier = Modifier.weight(1f)
                    )

                    Spacer(modifier = Modifier.width(AppDimensions.Spacing12))

                    PrimaryButton(
                        text = "Add Stop",
                        onClick = {
                            onConfirm(stopName.ifBlank { "Site Stop" }, capturedPhotoUri)
                        },
                        modifier = Modifier.weight(1f)
                    )
                }
            }
        }
    }
}
