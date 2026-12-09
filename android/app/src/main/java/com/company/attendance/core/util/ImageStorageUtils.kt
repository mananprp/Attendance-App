package com.company.attendance.core.util

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Log
import com.company.attendance.core.network.BackendConfig
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream

object ImageStorageUtils {

    private const val TAG = "ImageStorageUtils"
    var defaultDispatcher: CoroutineDispatcher = Dispatchers.IO

    fun saveProfilePhotoBytes(context: Context, userId: String, bytes: ByteArray): File? {
        return try {
            val file = File(context.filesDir, "profile_${userId}.jpg")
            FileOutputStream(file).use { out ->
                out.write(bytes)
                out.flush()
            }
            file
        } catch (e: Exception) {
            Log.e(TAG, "Error saving profile photo bytes for $userId: ${e.message}", e)
            null
        }
    }

    fun saveProfilePhoto(context: Context, userId: String, bitmap: Bitmap): File? {
        return try {
            val file = File(context.filesDir, "profile_${userId}.jpg")
            FileOutputStream(file).use { out ->
                bitmap.compress(Bitmap.CompressFormat.JPEG, 90, out)
            }
            file
        } catch (e: Exception) {
            Log.e(TAG, "Error saving profile photo for $userId: ${e.message}", e)
            null
        }
    }

    fun loadProfilePhoto(context: Context, userId: String): Bitmap? {
        return try {
            val file = File(context.filesDir, "profile_${userId}.jpg")
            if (file.exists() && file.length() > 0) {
                BitmapFactory.decodeFile(file.absolutePath)
            } else {
                null
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error loading profile photo for $userId: ${e.message}", e)
            null
        }
    }

    fun deleteProfilePhoto(context: Context, userId: String): Boolean {
        return try {
            val file = File(context.filesDir, "profile_${userId}.jpg")
            if (file.exists()) {
                file.delete()
            } else {
                true
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error deleting profile photo for $userId: ${e.message}", e)
            false
        }
    }

    fun deleteAllProfilePhotos(context: Context) {
        try {
            context.filesDir.listFiles()
                ?.filter { it.name.startsWith("profile_") && it.name.endsWith(".jpg") }
                ?.forEach { it.delete() }
        } catch (e: Exception) {
            Log.e(TAG, "Error deleting all profile photos: ${e.message}", e)
        }
    }

    fun deleteAllUserData(context: Context) {
        try {
            // 1. Delete all profile photos
            deleteAllProfilePhotos(context)

            // 2. Delete all punch capture frames, stop photos, and punch evidence
            val filesDir = context.filesDir
            if (filesDir != null) {
                File(filesDir, "punches").takeIf { it.exists() }?.deleteRecursively()
                File(filesDir, "stop_photos").takeIf { it.exists() }?.deleteRecursively()
                File(filesDir, "punch_evidence").takeIf { it.exists() }?.deleteRecursively()
                File(filesDir, "proxy_photos").takeIf { it.exists() }?.deleteRecursively()
            }

            // 3. Delete all cached image/network files
            context.cacheDir?.listFiles()?.forEach { it.deleteRecursively() }
        } catch (e: Exception) {
            Log.e(TAG, "Error deleting user data: ${e.message}", e)
        }
    }

    /**
     * Scales a bitmap so its longest side is at most [maxLongSidePx].
     */
    private fun scaleBitmap(bitmap: Bitmap, maxLongSidePx: Int): Bitmap {
        val w = bitmap.width
        val h = bitmap.height
        val longSide = maxOf(w, h)
        if (longSide <= maxLongSidePx || w <= 0 || h <= 0) return bitmap
        val scale = maxLongSidePx.toFloat() / longSide.toFloat()
        val newW = (w * scale).toInt().coerceAtLeast(1)
        val newH = (h * scale).toInt().coerceAtLeast(1)
        return Bitmap.createScaledBitmap(bitmap, newW, newH, true)
    }

    /**
     * Compresses a stop photo URI to <= 1280px long side, JPEG quality 75, stripping EXIF metadata
     * by decoding to Bitmap and re-encoding into app-private storage keyed by [stopId].
     */
    fun compressAndStripExifForStopPhoto(context: Context, sourceUri: Uri, stopId: String): File? {
        return try {
            val rawBitmap = context.contentResolver.openInputStream(sourceUri)?.use { input ->
                BitmapFactory.decodeStream(input)
            } ?: return null

            val scaled = scaleBitmap(rawBitmap, 1280)
            val dir = File(context.filesDir, "stop_photos").apply { mkdirs() }
            val outFile = File(dir, "$stopId.jpg")
            FileOutputStream(outFile).use { out ->
                scaled.compress(Bitmap.CompressFormat.JPEG, 75, out)
                out.flush()
            }
            if (scaled !== rawBitmap) scaled.recycle()
            rawBitmap.recycle()
            outFile
        } catch (e: Exception) {
            Log.e(TAG, "Error compressing stop photo for $stopId: ${e.message}", e)
            null
        }
    }

    /**
     * Encodes a scored punch evidence frame to <= 480px JPEG quality 80 in app-private storage.
     */
    fun savePunchEvidenceFrame(
        context: Context,
        punchId: String,
        frameIndex: Int,
        bitmap: Bitmap
    ): File? {
        return try {
            val scaled = scaleBitmap(bitmap, 480)
            val dir = File(context.filesDir, "punch_evidence").apply { mkdirs() }
            val outFile = File(dir, "${punchId}_frame_${frameIndex}.jpg")
            FileOutputStream(outFile).use { out ->
                scaled.compress(Bitmap.CompressFormat.JPEG, 80, out)
                out.flush()
            }
            if (scaled !== bitmap) scaled.recycle()
            outFile
        } catch (e: Exception) {
            Log.e(TAG, "Error saving punch evidence frame $frameIndex for $punchId: ${e.message}", e)
            null
        }
    }
}
