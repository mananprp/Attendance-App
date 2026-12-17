package com.company.attendance.feature.punch.capture

import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Cameraswitch
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import com.company.attendance.core.model.PunchType
import com.company.attendance.design.components.PrimaryButton
import com.company.attendance.design.components.SecondaryButton
import com.company.attendance.design.components.TimeUnverifiedBadge
import com.company.attendance.design.theme.AppAccent
import com.company.attendance.design.theme.AppBackground
import com.company.attendance.design.theme.AppBorder
import com.company.attendance.design.theme.AppSurface
import com.company.attendance.design.theme.AppWarning
import com.company.attendance.design.theme.AppWarningTint
import com.company.attendance.design.theme.AppDimensions
import com.company.attendance.design.theme.AppError
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.view.WindowManager
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.filled.FlashOff
import androidx.compose.material.icons.filled.FlashOn
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.material.icons.filled.Close
import androidx.compose.ui.draw.clip
import androidx.compose.material3.Surface
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.company.attendance.design.theme.AppPrimaryText
import com.company.attendance.design.theme.AppSecondaryText
import com.company.attendance.design.theme.AppSuccess
import com.company.attendance.design.theme.AppTypographyTokens
import kotlinx.coroutines.flow.collectLatest
import androidx.compose.foundation.Image
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextOverflow
import androidx.hilt.navigation.compose.hiltViewModel
import java.util.concurrent.Executors

private fun Context.findActivity(): Activity? {
    var currentContext = this
    while (currentContext is ContextWrapper) {
        if (currentContext is Activity) return currentContext
        currentContext = currentContext.baseContext
    }
    return null
}

@Composable
fun PunchCaptureScreen(
    punchType: PunchType,
    latitude: Double = 0.0,
    longitude: Double = 0.0,
    distanceMeters: Float = 0.0f,
    locationType: String = "OFFICE",
    isProxy: Boolean = false,
    targetUserId: String = "",
    targetUserName: String = "",
    targetSiteCode: String = "",
    onCaptureComplete: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: PunchCaptureViewModel = hiltViewModel()
) {
    val lifecycleOwner = LocalLifecycleOwner.current
    val uiState by viewModel.uiState.collectAsState()

    LaunchedEffect(Unit) {
        viewModel.initSession(
            punchType = punchType,
            latitude = latitude,
            longitude = longitude,
            distanceMeters = distanceMeters,
            locationType = locationType,
            isProxy = isProxy,
            proxyTargetUserId = targetUserId,
            proxyTargetUserName = targetUserName,
            proxyTargetSiteCode = targetSiteCode
        )
    }

    LaunchedEffect(Unit) {
        viewModel.navigationEvents.collectLatest { event ->
            when (event) {
                is PunchCaptureNavigationEvent.FinishSuccess -> onCaptureComplete()
                is PunchCaptureNavigationEvent.FinishCancel -> onCaptureComplete()
            }
        }
    }

    LaunchedEffect(uiState.step) {
        if (uiState.step == CaptureStep.SUCCESS) {
            runCatching {
                val tg = android.media.ToneGenerator(android.media.AudioManager.STREAM_NOTIFICATION, 85)
                tg.startTone(android.media.ToneGenerator.TONE_PROP_ACK, 250)
                kotlinx.coroutines.delay(300)
                tg.release()
            }
        }
    }

    val context = LocalContext.current
    var isFlashEnabled by remember { mutableStateOf(false) }
    var isTorchEnabled by remember { mutableStateOf(false) }
    var useBackCamera by remember(isProxy) { mutableStateOf(isProxy) }
    var previewViewRef by remember { mutableStateOf<PreviewView?>(null) }
    var boundCamera by remember { mutableStateOf<androidx.camera.core.Camera?>(null) }
    var isAutoTriggered by remember { mutableStateOf(false) }
    var userManuallyToggled by remember { mutableStateOf(false) }

    LaunchedEffect(isTorchEnabled, boundCamera, useBackCamera) {
        if (useBackCamera) {
            runCatching { boundCamera?.cameraControl?.enableTorch(isTorchEnabled) }
        } else {
            runCatching { boundCamera?.cameraControl?.enableTorch(false) }
        }
    }

    val isLiveCaptureStep = uiState.step == CaptureStep.INITIALIZING ||
        uiState.step == CaptureStep.READY ||
        uiState.step == CaptureStep.CAPTURING

    // Screen brightness override: sets 100% full brightness only while front camera + screen flash is active
    DisposableEffect(isFlashEnabled, useBackCamera, isLiveCaptureStep) {
        val activity = context.findActivity()
        val prevBrightness = activity?.window?.attributes?.screenBrightness
            ?: WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
        val restoreBrightness = if (prevBrightness == WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_FULL) {
            WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
        } else {
            prevBrightness
        }

        if (!useBackCamera && isFlashEnabled && isLiveCaptureStep) {
            activity?.window?.let { window ->
                val params = window.attributes
                params.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_FULL // 1.0f
                window.attributes = params
            }
        } else {
            activity?.window?.let { window ->
                val params = window.attributes
                params.screenBrightness = restoreBrightness
                window.attributes = params
            }
        }

        onDispose {
            activity?.window?.let { window ->
                val params = window.attributes
                params.screenBrightness = restoreBrightness
                window.attributes = params
            }
            if (useBackCamera) {
                runCatching { boundCamera?.cameraControl?.enableTorch(false) }
            }
        }
    }

    val cameraExecutor = remember { Executors.newSingleThreadExecutor() }
    DisposableEffect(Unit) {
        onDispose {
            cameraExecutor.shutdown()
        }
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .background(Color.Black)
    ) {
        // 1. CameraX Preview Layer
        if (uiState.step == CaptureStep.READY || uiState.step == CaptureStep.CAPTURING || uiState.step == CaptureStep.INITIALIZING) {
            LaunchedEffect(useBackCamera, previewViewRef) {
                val pv = previewViewRef ?: return@LaunchedEffect
                val cameraProviderFuture = ProcessCameraProvider.getInstance(context)
                cameraProviderFuture.addListener({
                    val cameraProvider = cameraProviderFuture.get()
                    val preview = Preview.Builder().build().also {
                        it.setSurfaceProvider(pv.surfaceProvider)
                    }

                    val imageAnalysis = ImageAnalysis.Builder()
                        .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                        .build()

                    imageAnalysis.setAnalyzer(cameraExecutor) { imageProxy ->
                        try {
                            // Auto low-light detection: sample Y-plane luminance when using front camera
                            if (!useBackCamera && !userManuallyToggled && !isAutoTriggered) {
                                val yPlane = imageProxy.planes.getOrNull(0)
                                if (yPlane != null) {
                                    val buffer = yPlane.buffer
                                    val rowStride = yPlane.rowStride
                                    val pixelStride = yPlane.pixelStride
                                    val w = imageProxy.width
                                    val h = imageProxy.height
                                    var sum = 0L
                                    var count = 0
                                    val step = 16
                                    for (y in 0 until h step step) {
                                        val rowOffset = y * rowStride
                                        for (x in 0 until w step step) {
                                            val idx = rowOffset + x * pixelStride
                                            if (idx < buffer.limit()) {
                                                sum += (buffer.get(idx).toInt() and 0xFF)
                                                count++
                                            }
                                        }
                                    }
                                    if (count > 0 && (sum.toDouble() / count) < 50.0) {
                                        ContextCompat.getMainExecutor(context).execute {
                                            if (!userManuallyToggled) {
                                                isFlashEnabled = true
                                                isAutoTriggered = true
                                            }
                                        }
                                    }
                                }
                            }

                            if (viewModel.shouldSamplePreviewNow()) {
                                val bitmap = CameraCaptureUtils.imageProxyToRotatedBitmap(imageProxy)
                                viewModel.onPreviewFrameForAutoCapture(bitmap)
                            } else if (viewModel.shouldSampleNow()) {
                                val bitmap = CameraCaptureUtils.imageProxyToRotatedBitmap(imageProxy)
                                viewModel.onFrameSampled(bitmap)
                            }
                        } catch (_: Exception) {
                        } finally {
                            imageProxy.close()
                        }
                    }

                    val cameraSelector = if (useBackCamera) {
                        if (cameraProvider.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA)) {
                            CameraSelector.DEFAULT_BACK_CAMERA
                        } else {
                            CameraSelector.DEFAULT_FRONT_CAMERA
                        }
                    } else {
                        if (cameraProvider.hasCamera(CameraSelector.DEFAULT_FRONT_CAMERA)) {
                            CameraSelector.DEFAULT_FRONT_CAMERA
                        } else {
                            CameraSelector.DEFAULT_BACK_CAMERA
                        }
                    }

                    try {
                        cameraProvider.unbindAll()
                        val cam = cameraProvider.bindToLifecycle(
                            lifecycleOwner,
                            cameraSelector,
                            preview,
                            imageAnalysis
                        )
                        boundCamera = cam
                        if (useBackCamera && isTorchEnabled) {
                            cam.cameraControl.enableTorch(true)
                        }
                    } catch (_: Exception) {
                    }
                }, ContextCompat.getMainExecutor(context))
            }

            AndroidView(
                factory = { ctx ->
                    PreviewView(ctx).also { previewViewRef = it }
                },
                modifier = Modifier.fillMaxSize()
            )

            // Oval Guide Overlay with Screen Flash Softbox
            FaceOvalGuideOverlay(
                isScreenFlashActive = !useBackCamera && isFlashEnabled,
                isCapturing = uiState.step == CaptureStep.CAPTURING,
                modifier = Modifier.fillMaxSize()
            )

            // Top-right Flip Camera Button (front <-> back)
            IconButton(
                onClick = { useBackCamera = !useBackCamera },
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(top = 52.dp, end = 16.dp)
                    .size(44.dp)
                    .background(Color.Black.copy(alpha = 0.55f), CircleShape)
            ) {
                Icon(
                    imageVector = Icons.Default.Cameraswitch,
                    contentDescription = "Flip camera",
                    tint = Color.White
                )
            }
        }

        // Top Controls: Premium Frosted Capsule
        if (uiState.step == CaptureStep.READY || uiState.step == CaptureStep.CAPTURING || uiState.step == CaptureStep.INITIALIZING) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .align(Alignment.TopCenter)
                    .padding(top = 52.dp, start = 24.dp, end = 24.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Surface(
                    shape = RoundedCornerShape(24.dp),
                    color = Color.Black.copy(alpha = 0.65f),
                    border = BorderStroke(1.dp, Color.White.copy(alpha = 0.15f)),
                    modifier = Modifier.padding(horizontal = 8.dp)
                ) {
                    Column(
                        modifier = Modifier.padding(horizontal = 22.dp, vertical = 14.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        if (isProxy) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                modifier = Modifier.padding(bottom = 8.dp)
                            ) {
                                uiState.targetPhotoBitmap?.let { bmp ->
                                    Image(
                                        bitmap = bmp.asImageBitmap(),
                                        contentDescription = targetUserName,
                                        contentScale = ContentScale.Crop,
                                        modifier = Modifier
                                            .size(36.dp)
                                            .clip(CircleShape)
                                            .border(1.dp, AppAccent, CircleShape)
                                    )
                                }
                                Column {
                                    Text(
                                        text = targetUserName.ifBlank { targetUserId },
                                        style = AppTypographyTokens.BodyMedium.copy(
                                            fontWeight = FontWeight.SemiBold,
                                            color = Color.White
                                        ),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        text = targetUserId,
                                        style = AppTypographyTokens.Caption.copy(color = Color.White.copy(alpha = 0.75f))
                                    )
                                }
                            }
                        }
                        Text(
                            text = (if (punchType == PunchType.IN) "PUNCH IN" else "PUNCH OUT") + " VERIFICATION",
                            style = AppTypographyTokens.Caption.copy(
                                fontWeight = FontWeight.Bold,
                                letterSpacing = 1.2.sp,
                                color = AppAccent
                            )
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = if (uiState.step == CaptureStep.CAPTURING) {
                                "Hold still • Verifying photo"
                            } else if (!uiState.guidanceText.isNullOrBlank()) {
                                uiState.guidanceText!!
                            } else if (isProxy) {
                                "Frame ${targetUserName.ifBlank { "employee" }} inside the oval"
                            } else {
                                "Look at the camera to auto-capture"
                            },
                            style = AppTypographyTokens.BodyMedium.copy(
                                fontWeight = FontWeight.Medium,
                                color = Color.White
                            ),
                            textAlign = TextAlign.Center
                        )

                        if (uiState.step == CaptureStep.CAPTURING) {
                            Spacer(modifier = Modifier.height(10.dp))
                            LinearProgressIndicator(
                                progress = { uiState.captureProgress },
                                modifier = Modifier
                                    .fillMaxWidth(0.9f)
                                    .height(4.dp)
                                    .clip(RoundedCornerShape(2.dp)),
                                color = AppAccent,
                                trackColor = Color.White.copy(alpha = 0.20f)
                            )
                        }
                    }
                }
            }
        }

        // Bottom Controls: Single-line Native Camera Deck (Flash | Shutter | Cancel)
        if (uiState.step == CaptureStep.READY || uiState.step == CaptureStep.INITIALIZING || uiState.step == CaptureStep.CAPTURING) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .align(Alignment.BottomCenter)
                    .padding(start = 36.dp, end = 36.dp, bottom = 44.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                // 1. Left: Torch (back camera) or Screen Flash (front camera)
                val lightOn = if (useBackCamera) isTorchEnabled else isFlashEnabled
                Surface(
                    onClick = {
                        if (useBackCamera) {
                            isTorchEnabled = !isTorchEnabled
                        } else {
                            userManuallyToggled = true
                            isFlashEnabled = !isFlashEnabled
                        }
                    },
                    shape = CircleShape,
                    color = if (lightOn) Color(0xFFFEF08A) else Color.Black.copy(alpha = 0.60f),
                    contentColor = if (lightOn) Color(0xFF854D0E) else Color.White,
                    border = BorderStroke(
                        1.dp,
                        if (lightOn) Color(0xFFFACC15) else Color.White.copy(alpha = 0.20f)
                    ),
                    modifier = Modifier.size(48.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = if (lightOn) Icons.Filled.FlashOn else Icons.Filled.FlashOff,
                            contentDescription = if (isProxy) {
                                if (lightOn) "Torch ON" else "Torch OFF"
                            } else {
                                if (lightOn) "Screen Flash ON" else "Screen Flash OFF"
                            },
                            modifier = Modifier.size(22.dp),
                            tint = if (lightOn) Color(0xFF854D0E) else Color.White.copy(alpha = 0.65f)
                        )
                    }
                }

                // 2. Center: Professional Biometric Shutter Trigger (80dp)
                val isReady = uiState.step == CaptureStep.READY
                val isCapturing = uiState.step == CaptureStep.CAPTURING
                Box(
                    modifier = Modifier
                        .size(80.dp)
                        .clickable(enabled = isReady) {
                            viewModel.startCapture()
                        },
                    contentAlignment = Alignment.Center
                ) {
                    // Outer Ring / Circular Progress Track
                    Canvas(modifier = Modifier.fillMaxSize()) {
                        val strokeWidthPx = 3.5.dp.toPx()
                        // Base ring
                        drawCircle(
                            color = Color.White.copy(alpha = 0.45f),
                            radius = (size.minDimension - strokeWidthPx) / 2f,
                            style = Stroke(width = strokeWidthPx)
                        )
                        // Progress arc when capturing
                        if (isCapturing) {
                            val sweepAngle = uiState.captureProgress * 360f
                            drawArc(
                                color = AppAccent,
                                startAngle = -90f,
                                sweepAngle = sweepAngle,
                                useCenter = false,
                                style = Stroke(width = strokeWidthPx, cap = androidx.compose.ui.graphics.StrokeCap.Round)
                            )
                        }
                    }

                    // Inner Core
                    val innerSize = if (isCapturing) 32.dp else 60.dp
                    val cornerRadius = if (isCapturing) 10.dp else 30.dp
                    Surface(
                        shape = RoundedCornerShape(cornerRadius),
                        color = if (isCapturing) AppAccent else Color.White,
                        modifier = Modifier.size(innerSize)
                    ) {}
                }

                // 3. Right: Cancel / Dismiss (48dp circular glass button)
                Surface(
                    onClick = { viewModel.onCancelClicked() },
                    shape = CircleShape,
                    color = Color.Black.copy(alpha = 0.60f),
                    contentColor = Color.White,
                    border = BorderStroke(1.dp, Color.White.copy(alpha = 0.20f)),
                    modifier = Modifier.size(48.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = Icons.Default.Close,
                            contentDescription = "Cancel",
                            modifier = Modifier.size(22.dp),
                            tint = Color.White
                        )
                    }
                }
            }
        }

        // Shift Picker Dialog (only when > 1 shift window matches punch time)
        if (uiState.pendingShiftChoices.isNotEmpty()) {
            androidx.compose.ui.window.Dialog(onDismissRequest = { viewModel.onCancelClicked() }) {
                androidx.compose.material3.Surface(
                    shape = androidx.compose.foundation.shape.RoundedCornerShape(
                        com.company.attendance.design.theme.AppDimensions.CardCornerRadius
                    ),
                    color = com.company.attendance.design.theme.AppSurface,
                    border = androidx.compose.foundation.BorderStroke(
                        1.dp,
                        com.company.attendance.design.theme.AppBorder
                    ),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(20.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Text(
                            text = "Select Shift",
                            style = AppTypographyTokens.Title,
                            color = com.company.attendance.design.theme.AppPrimaryText
                        )
                        Text(
                            text = "Choose the shift for this punch-in:",
                            style = AppTypographyTokens.BodyMedium,
                            color = com.company.attendance.design.theme.AppSecondaryText
                        )
                        uiState.pendingShiftChoices.forEach { matched ->
                            val label = if (com.company.attendance.core.util.ShiftEvaluator.isUnbounded(matched.shift)) {
                                "${matched.shift.name} (Anytime)"
                            } else {
                                "${matched.shift.name} (${matched.shift.startTime} - ${matched.shift.endTime})"
                            }
                            com.company.attendance.design.components.AppCompactButton(
                                text = label,
                                onClick = { viewModel.onSelectShift(matched) },
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.End
                        ) {
                            com.company.attendance.design.components.AttendanceTextButton(
                                text = "Cancel",
                                onClick = { viewModel.onCancelClicked() },
                                color = com.company.attendance.design.theme.AppSecondaryText
                            )
                        }
                    }
                }
            }
        }

        // Processing State Overlay
        AnimatedVisibility(
            visible = uiState.step == CaptureStep.PROCESSING,
            enter = fadeIn(),
            exit = fadeOut()
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.8f)),
                contentAlignment = Alignment.Center
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center,
                    modifier = Modifier.padding(AppDimensions.ScreenPadding)
                ) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(56.dp),
                        color = AppAccent,
                        strokeWidth = 3.dp
                    )
                    Spacer(modifier = Modifier.height(AppDimensions.Spacing24))
                    Text(
                        text = "Verifying Face...",
                        style = AppTypographyTokens.Title.copy(color = Color.White),
                        fontWeight = FontWeight.Medium
                    )
                    Spacer(modifier = Modifier.height(AppDimensions.Spacing8))
                    Text(
                        text = "Matching against profile photo",
                        style = AppTypographyTokens.BodyMedium.copy(color = Color.White.copy(alpha = 0.7f))
                    )
                }
            }
        }

        // Success State Screen
        AnimatedVisibility(
            visible = uiState.step == CaptureStep.SUCCESS,
            enter = fadeIn(),
            exit = fadeOut()
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(AppBackground)
                    .padding(AppDimensions.ScreenPadding),
                contentAlignment = Alignment.Center
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center
                ) {
                    Box(
                        modifier = Modifier
                            .size(120.dp)
                            .background(AppSuccess.copy(alpha = 0.14f), CircleShape),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.CheckCircle,
                            contentDescription = "Success",
                            tint = AppSuccess,
                            modifier = Modifier.size(96.dp)
                        )
                    }

                    Spacer(modifier = Modifier.height(AppDimensions.Spacing16))

                    Text(
                        text = uiState.successHeadline
                            ?: if (punchType == PunchType.IN) "Punch In Recorded" else "Punch Out Recorded",
                        style = AppTypographyTokens.Title,
                        color = AppPrimaryText,
                        textAlign = TextAlign.Center
                    )

                    Spacer(modifier = Modifier.height(AppDimensions.Spacing8))

                    Text(
                        text = uiState.recordedTimeFormatted ?: "--:--:--",
                        style = AppTypographyTokens.ClockTime,
                        color = AppPrimaryText
                    )

                    Spacer(modifier = Modifier.height(AppDimensions.Spacing4))

                    Text(
                        text = uiState.recordedDateFormatted ?: "",
                        style = AppTypographyTokens.BodyMedium,
                        color = AppSecondaryText
                    )

                    if (com.company.attendance.BuildConfig.DEBUG && uiState.matchScore != null) {
                        Spacer(modifier = Modifier.height(AppDimensions.Spacing12))
                        val timeText = uiState.verificationElapsedMs?.let { " • ${it} ms" } ?: ""
                        Text(
                            text = "Debug: Score ${String.format(java.util.Locale.US, "%.4f", uiState.matchScore!!)}$timeText",
                            style = AppTypographyTokens.CaptionMedium.copy(color = AppSuccess)
                        )
                    }

                    if (uiState.isTimeUnverified) {
                        Spacer(modifier = Modifier.height(AppDimensions.Spacing12))
                        TimeUnverifiedBadge(text = "Time unverified (offline clock)")
                    }

                    Spacer(modifier = Modifier.height(AppDimensions.Spacing32))

                    PrimaryButton(
                        text = "Back to Home",
                        onClick = { viewModel.onDoneClicked() }
                    )
                }
            }
        }

        // Failure State Screen
        AnimatedVisibility(
            visible = uiState.step == CaptureStep.FAILURE,
            enter = fadeIn(),
            exit = fadeOut()
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(AppBackground)
                    .padding(AppDimensions.ScreenPadding),
                contentAlignment = Alignment.Center
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center
                ) {
                    Icon(
                        imageVector = Icons.Outlined.ErrorOutline,
                        contentDescription = "Failed",
                        tint = AppError,
                        modifier = Modifier.size(72.dp)
                    )

                    Spacer(modifier = Modifier.height(AppDimensions.Spacing16))

                    Text(
                        text = uiState.failureTitle,
                        style = AppTypographyTokens.Title,
                        color = AppPrimaryText
                    )

                    Spacer(modifier = Modifier.height(AppDimensions.Spacing8))

                    Text(
                        text = uiState.failureMessage ?: "Face verification could not be completed.",
                        style = AppTypographyTokens.BodyMedium,
                        color = AppSecondaryText,
                        textAlign = TextAlign.Center
                    )

                    if (com.company.attendance.BuildConfig.DEBUG && uiState.failureReason != null) {
                        Spacer(modifier = Modifier.height(AppDimensions.Spacing8))
                        Text(
                            text = uiState.failureReason!!,
                            style = AppTypographyTokens.Caption.copy(color = AppError),
                            textAlign = TextAlign.Center
                        )
                    }

                    Spacer(modifier = Modifier.height(AppDimensions.Spacing32))

                    if (!uiState.isMaxFailuresReached) {
                        PrimaryButton(
                            text = "Retake photo",
                            onClick = { viewModel.onTryAgain() },
                            leadingIcon = Icons.Outlined.Refresh
                        )

                        Spacer(modifier = Modifier.height(AppDimensions.Spacing12))

                        SecondaryButton(
                            text = "Cancel",
                            onClick = { viewModel.onCancelClicked() }
                        )
                    } else {
                        PrimaryButton(
                            text = "Back to Home",
                            onClick = { viewModel.onCancelClicked() }
                        )
                    }
                }
            }
        }
    }
}

/**
 * Canvas drawing an oval guide cutout with either white fill light (flash active) or darkened backdrop.
 */
@Composable
private fun FaceOvalGuideOverlay(
    isScreenFlashActive: Boolean = false,
    isCapturing: Boolean = false,
    modifier: Modifier = Modifier
) {
    Canvas(modifier = modifier) {
        val ovalWidth = size.width * 0.70f
        val ovalHeight = ovalWidth * 1.30f
        val left = (size.width - ovalWidth) / 2f
        val top = size.height * 0.20f

        val ovalRect = Rect(
            offset = Offset(left, top),
            size = Size(ovalWidth, ovalHeight)
        )

        // Draw background with oval cutout
        // When flash is active: bright white backdrop casts strong diffuse light onto face
        val backdropColor = if (isScreenFlashActive) {
            Color.White.copy(alpha = 0.94f)
        } else {
            Color.Black.copy(alpha = 0.60f)
        }

        drawPath(
            path = Path().apply {
                reset()
                addRect(Rect(0f, 0f, size.width, size.height))
                addOval(ovalRect)
                fillType = androidx.compose.ui.graphics.PathFillType.EvenOdd
            },
            color = backdropColor
        )

        // Draw refined biometric guide stroke
        val strokeColor = if (isCapturing) AppAccent else Color.White.copy(alpha = 0.45f)
        val strokeWidth = if (isCapturing) 2.5.dp.toPx() else 1.5.dp.toPx()

        drawOval(
            color = strokeColor,
            topLeft = Offset(left, top),
            size = Size(ovalWidth, ovalHeight),
            style = Stroke(width = strokeWidth)
        )

        // Draw precision corner/cardinal alignment ticks
        val tickLen = 14.dp.toPx()
        val tickWidth = 2.dp.toPx()
        val tickColor = if (isCapturing) AppAccent else Color.White.copy(alpha = 0.75f)
        val centerX = left + ovalWidth / 2f
        val centerY = top + ovalHeight / 2f

        // Top tick
        drawLine(tickColor, Offset(centerX, top - tickLen), Offset(centerX, top), tickWidth)
        // Bottom tick
        drawLine(tickColor, Offset(centerX, top + ovalHeight), Offset(centerX, top + ovalHeight + tickLen), tickWidth)
        // Left tick
        drawLine(tickColor, Offset(left - tickLen, centerY), Offset(left, centerY), tickWidth)
        // Right tick
        drawLine(tickColor, Offset(left + ovalWidth, centerY), Offset(left + ovalWidth + tickLen, centerY), tickWidth)
    }
}
