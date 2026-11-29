package com.company.attendance.core.update

import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import androidx.core.content.FileProvider
import com.company.attendance.core.network.model.AppVersionDto
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.io.File

data class AppUpdateInfo(
    val versionCode: Int,
    val versionName: String,
    val downloadUrl: String,
    val releaseNotes: String?
)

sealed interface UpdateDownloadState {
    data object Idle : UpdateDownloadState
    data class Downloading(val progress: Float?) : UpdateDownloadState
    data class ReadyToInstall(val apkFile: File) : UpdateDownloadState
    data class Error(val message: String) : UpdateDownloadState
}

object AppUpdateChecker {
    fun isUpdateAvailable(currentVersionCode: Int, dto: AppVersionDto): Boolean {
        val url = dto.apkDownloadUrl?.trim() ?: return false
        val isValidUrl = url.startsWith("https://", ignoreCase = true) ||
            url.startsWith("http://", ignoreCase = true)
        return dto.latestVersionCode > currentVersionCode && isValidUrl
    }

    fun toUpdateInfo(currentVersionCode: Int, dto: AppVersionDto): AppUpdateInfo? {
        if (!isUpdateAvailable(currentVersionCode, dto)) return null
        return AppUpdateInfo(
            versionCode = dto.latestVersionCode,
            versionName = dto.latestVersionName.ifBlank { dto.latestVersionCode.toString() },
            downloadUrl = dto.apkDownloadUrl!!.trim(),
            releaseNotes = dto.releaseNotes
        )
    }
}

class AppUpdateDownloader(
    private val context: Context,
    private val scope: CoroutineScope
) {
    private val _state = MutableStateFlow<UpdateDownloadState>(UpdateDownloadState.Idle)
    val state: StateFlow<UpdateDownloadState> = _state.asStateFlow()

    private var pollJob: Job? = null

    fun startDownload(info: AppUpdateInfo) {
        if (_state.value is UpdateDownloadState.Downloading) return

        val downloadsDir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
        if (downloadsDir == null) {
            _state.value = UpdateDownloadState.Error("Storage unavailable for download.")
            return
        }

        // Clean up any older downloaded update APKs
        downloadsDir.listFiles()
            ?.filter { it.name.startsWith("attendance-update-") && it.name.endsWith(".apk") }
            ?.forEach { it.delete() }

        val fileName = "attendance-update-${info.versionCode}.apk"
        val targetFile = File(downloadsDir, fileName)

        val downloadManager = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
        val request = DownloadManager.Request(Uri.parse(info.downloadUrl))
            .setTitle("Attendance App v${info.versionName}")
            .setDescription("Downloading app update...")
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
            .setDestinationInExternalFilesDir(context, Environment.DIRECTORY_DOWNLOADS, fileName)
            .setAllowedOverMetered(true)
            .setAllowedOverRoaming(true)

        val downloadId = try {
            downloadManager.enqueue(request)
        } catch (e: Exception) {
            _state.value = UpdateDownloadState.Error(e.message ?: "Failed to start download.")
            return
        }

        _state.value = UpdateDownloadState.Downloading(progress = null)
        pollJob?.cancel()
        pollJob = scope.launch(Dispatchers.IO) {
            while (true) {
                val query = DownloadManager.Query().setFilterById(downloadId)
                val cursor = downloadManager.query(query)
                var finished = false
                cursor?.use { c ->
                    if (c.moveToFirst()) {
                        val statusIdx = c.getColumnIndex(DownloadManager.COLUMN_STATUS)
                        val bytesIdx = c.getColumnIndex(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)
                        val totalIdx = c.getColumnIndex(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)

                        val status = if (statusIdx >= 0) c.getInt(statusIdx) else DownloadManager.STATUS_RUNNING
                        val downloaded = if (bytesIdx >= 0) c.getLong(bytesIdx) else 0L
                        val total = if (totalIdx >= 0) c.getLong(totalIdx) else -1L

                        when (status) {
                            DownloadManager.STATUS_SUCCESSFUL -> {
                                finished = true
                                _state.value = UpdateDownloadState.ReadyToInstall(targetFile)
                                launchInstaller(targetFile)
                            }
                            DownloadManager.STATUS_FAILED -> {
                                finished = true
                                _state.value = UpdateDownloadState.Error("Download failed. Please try again.")
                            }
                            else -> {
                                val progress = if (total > 0L) {
                                    (downloaded.toFloat() / total.toFloat()).coerceIn(0f, 1f)
                                } else {
                                    null
                                }
                                _state.value = UpdateDownloadState.Downloading(progress)
                            }
                        }
                    } else {
                        finished = true
                        _state.value = UpdateDownloadState.Error("Download was cancelled.")
                    }
                }
                if (finished) break
                delay(400L)
            }
        }
    }

    fun launchInstaller(apkFile: File) {
        if (!apkFile.exists()) {
            _state.value = UpdateDownloadState.Error("Downloaded APK not found.")
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
            val settingsIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}")
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(settingsIntent)
            return
        }

        val uri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            apkFile
        )
        val installIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(installIntent)
    }

    fun cancel() {
        pollJob?.cancel()
        pollJob = null
    }
}
