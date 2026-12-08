package com.company.attendance.core.network

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.asRequestBody
import java.io.File
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class PresignedUploadHelper @Inject constructor() {
    // Dedicated client without JWT auth interceptor so Authorization is never sent to S3/B2
    private val uploadClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()

    suspend fun putJpegFile(presignedUrl: String, file: File): Boolean = withContext(Dispatchers.IO) {
        if (!file.exists() || file.length() <= 0L) return@withContext false
        val body = file.asRequestBody("image/jpeg".toMediaType())
        val request = Request.Builder()
            .url(presignedUrl)
            .put(body)
            .header("Content-Type", "image/jpeg")
            .build()
        uploadClient.newCall(request).execute().use { response ->
            response.isSuccessful
        }
    }
}
