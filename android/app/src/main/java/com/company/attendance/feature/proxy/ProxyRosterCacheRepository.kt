package com.company.attendance.feature.proxy

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import com.company.attendance.core.config.RemoteConfigRepository
import com.company.attendance.core.database.dao.ProxyRosterDao
import com.company.attendance.core.database.entity.ProxyRosterEmployeeEntity
import com.company.attendance.core.interfaces.FaceVerifier
import com.company.attendance.core.interfaces.TrustedTimeProvider
import com.company.attendance.core.network.AttendanceApiService
import com.company.attendance.core.network.BackendConfig
import com.company.attendance.core.storage.TokenStorage
import com.company.attendance.face.util.MathUtils
import com.company.attendance.feature.punch.capture.CameraCaptureUtils
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.security.MessageDigest
import javax.inject.Inject
import javax.inject.Singleton

sealed interface ProxyRefValidationResult {
    data class Valid(
        val employee: ProxyRosterEmployeeEntity,
        val embedding: FloatArray,
        val photoBitmap: Bitmap?
    ) : ProxyRefValidationResult

    data class Invalid(val reason: String) : ProxyRefValidationResult
}

@Singleton
class ProxyRosterCacheRepository @Inject constructor(
    @ApplicationContext private val context: Context,
    private val proxyRosterDao: ProxyRosterDao,
    private val apiService: AttendanceApiService,
    private val okHttpClient: OkHttpClient,
    private val faceVerifier: FaceVerifier,
    private val tokenStorage: TokenStorage,
    private val remoteConfigRepository: RemoteConfigRepository,
    private val trustedTimeProvider: TrustedTimeProvider
) {
    private val syncMutex = Mutex()

    fun observeRosterForSite(siteCode: String): Flow<List<ProxyRosterEmployeeEntity>> =
        proxyRosterDao.observeRosterForSite(siteCode)

    suspend fun getRosterForSite(siteCode: String): List<ProxyRosterEmployeeEntity> =
        withContext(Dispatchers.IO) { proxyRosterDao.getRosterForSite(siteCode) }

    suspend fun syncAllAccessibleSites(): Result<Unit> = withContext(Dispatchers.IO) {
        if (!tokenStorage.hasPermission("attendance.mark_others")) {
            wipeAll()
            return@withContext Result.success(Unit)
        }
        val config = remoteConfigRepository.getConfig()
        val sites = config.assignedSites.map { it.officeId }
            .ifEmpty { listOf(tokenStorage.getSiteCode()) }
            .distinct()

        proxyRosterDao.deleteOutsideSites(sites)

        var lastError: Throwable? = null
        for (siteCode in sites) {
            val res = syncRosterForSite(siteCode)
            if (res.isFailure) lastError = res.exceptionOrNull()
        }
        if (lastError != null && sites.size == 1) Result.failure(lastError) else Result.success(Unit)
    }

    suspend fun syncRosterForSite(siteCode: String): Result<List<ProxyRosterEmployeeEntity>> =
        syncMutex.withLock {
            withContext(Dispatchers.IO) {
                if (!tokenStorage.hasPermission("attendance.mark_others")) {
                    wipeAll()
                    return@withContext Result.success(emptyList())
                }
                try {
                    val response = apiService.getProxyRoster(siteCode)
                    if (!response.isSuccessful || response.body() == null) {
                        return@withContext Result.failure(
                            IllegalStateException("Failed to fetch proxy roster (HTTP ${response.code()})")
                        )
                    }

                    val remote = response.body()!!.employees
                    val photoDir = File(context.filesDir, "proxy_photos").apply { mkdirs() }
                    val now = System.currentTimeMillis()
                    val todayDateLocal = trustedTimeProvider.getOfficeLocalDate().toString()
                    val updatedList = mutableListOf<ProxyRosterEmployeeEntity>()

                    for (dto in remote) {
                        val existing = proxyRosterDao.getEmployee(dto.userId)
                        val samePhoto = existing != null &&
                            existing.photoHash != null &&
                            existing.photoHash == dto.photoHash &&
                            existing.photoVersion == dto.photoVersion &&
                            existing.embeddingModelVersion == faceVerifier.modelVersion &&
                            existing.embedding != null &&
                            !existing.photoPath.isNullOrBlank() &&
                            File(existing.photoPath).exists()

                        var embeddingBytes: ByteArray? = if (samePhoto) existing?.embedding else null
                        var photoPath: String? = if (samePhoto) existing?.photoPath else null

                        if (dto.hasPhoto && !samePhoto && !dto.photoHash.isNullOrBlank()) {
                            val downloaded = downloadAndVerifyEmployeePhoto(dto.userId, dto.photoHash, photoDir)
                            if (downloaded != null) {
                                embeddingBytes = downloaded.first
                                photoPath = downloaded.second
                            }
                        } else if (!dto.hasPhoto) {
                            existing?.photoPath?.let { runCatching { File(it).delete() } }
                            embeddingBytes = null
                            photoPath = null
                        }

                        updatedList.add(
                            ProxyRosterEmployeeEntity(
                                userId = dto.userId,
                                displayName = dto.displayName,
                                siteCode = siteCode,
                                hasPhoto = dto.hasPhoto,
                                photoHash = dto.photoHash,
                                photoVersion = dto.photoVersion,
                                embedding = embeddingBytes,
                                embeddingModelVersion = if (embeddingBytes != null) faceVerifier.modelVersion else null,
                                photoPath = photoPath,
                                inTimeUtc = dto.inTime,
                                outTimeUtc = dto.outTime,
                                statusDateLocal = todayDateLocal,
                                inPunchUuid = dto.inPunchUuid,
                                lastAccessedAt = existing?.lastAccessedAt ?: now,
                                updatedAt = now
                            )
                        )
                    }

                    proxyRosterDao.upsertAll(updatedList)
                    evictIfOverLimit(MAX_CACHED_EMPLOYEES)
                    Result.success(updatedList)
                } catch (e: Exception) {
                    Result.failure(e)
                }
            }
        }

    private suspend fun downloadAndVerifyEmployeePhoto(
        userId: String,
        expectedHash: String,
        photoDir: File
    ): Pair<ByteArray, String>? {
        val url = "${BackendConfig.getBaseUrl()}attendance/proxy/employees/$userId/photo/file"
        val req = Request.Builder().url(url).get().build()
        val bytes = okHttpClient.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) return null
            resp.body?.bytes() ?: return null
        }

        val actualHash = sha256Hex(bytes)
        if (!actualHash.equals(expectedHash, ignoreCase = true)) {
            return null
        }

        val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return null
        return try {
            val extracted = faceVerifier.extractReferenceEmbedding(bitmap).getOrNull() ?: return null
            // Verify embedding-vs-photo >= 0.99 similarity (same rule as self flow)
            val reExtracted = faceVerifier.extractReferenceEmbedding(bitmap).getOrNull() ?: return null
            if (MathUtils.cosineSimilarity(extracted, reExtracted) < 0.99f) return null

            val outFile = File(photoDir, "$userId.jpg")
            outFile.writeBytes(bytes)
            Pair(CameraCaptureUtils.floatArrayToByteArray(extracted), outFile.absolutePath)
        } finally {
            bitmap.recycle()
        }
    }

    suspend fun verifyEmployeeReference(userId: String): ProxyRefValidationResult =
        withContext(Dispatchers.IO) {
            val emp = proxyRosterDao.getEmployee(userId)
                ?: return@withContext ProxyRefValidationResult.Invalid("Employee not found in cached roster.")
            if (!emp.hasPhoto || emp.embedding == null || emp.photoHash.isNullOrBlank() || emp.photoPath.isNullOrBlank()) {
                return@withContext ProxyRefValidationResult.Invalid("Profile photo not available offline. Connect to internet to sync and try again.")
            }
            if (emp.embeddingModelVersion != faceVerifier.modelVersion || emp.embedding.size != FaceVerifier.EMBEDDING_DIM * 4) {
                return@withContext ProxyRefValidationResult.Invalid("Face model updated. Connect to internet to refresh roster.")
            }
            val photoFile = File(emp.photoPath)
            if (!photoFile.exists()) {
                return@withContext ProxyRefValidationResult.Invalid("Cached photo missing. Connect to internet to refresh roster.")
            }
            val bytes = photoFile.readBytes()
            if (!sha256Hex(bytes).equals(emp.photoHash, ignoreCase = true)) {
                return@withContext ProxyRefValidationResult.Invalid("Photo hash mismatch. Refresh roster.")
            }
            val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                ?: return@withContext ProxyRefValidationResult.Invalid("Corrupt cached photo.")
            val storedEmb = CameraCaptureUtils.byteArrayToFloatArray(emp.embedding)
            val freshEmb = faceVerifier.extractReferenceEmbedding(bitmap).getOrNull()
            if (freshEmb == null || MathUtils.cosineSimilarity(storedEmb, freshEmb) < 0.99f) {
                bitmap.recycle()
                return@withContext ProxyRefValidationResult.Invalid("Reference embedding verification failed.")
            }
            proxyRosterDao.touchAccess(userId)
            ProxyRefValidationResult.Valid(emp, storedEmb, bitmap)
        }

    suspend fun markLocalTodayStatus(
        userId: String,
        type: String,
        isoTimeUtc: String,
        dateLocal: String? = null
    ) {
        withContext(Dispatchers.IO) {
            val resolvedDate = dateLocal ?: trustedTimeProvider.getOfficeLocalDate().toString()
            if (type == "IN") {
                proxyRosterDao.updateTodayStatus(
                    userId = userId,
                    statusDateLocal = resolvedDate,
                    inTimeUtc = isoTimeUtc,
                    outTimeUtc = null
                )
            } else {
                proxyRosterDao.updateTodayStatus(
                    userId = userId,
                    statusDateLocal = resolvedDate,
                    inTimeUtc = null,
                    outTimeUtc = isoTimeUtc
                )
            }
        }
    }

    suspend fun evictIfOverLimit(maxEmployees: Int = MAX_CACHED_EMPLOYEES) =
        withContext(Dispatchers.IO) {
            val all = proxyRosterDao.getAllOldestFirst()
            if (all.size <= maxEmployees) return@withContext
            val toEvict = all.take(all.size - maxEmployees)
            toEvict.forEach { emp ->
                emp.photoPath?.let { runCatching { File(it).delete() } }
            }
            proxyRosterDao.deleteByUserIds(toEvict.map { it.userId })
        }

    suspend fun wipeAll() = withContext(Dispatchers.IO) {
        proxyRosterDao.clearAll()
        File(context.filesDir, "proxy_photos").takeIf { it.exists() }?.deleteRecursively()
    }

    private fun sha256Hex(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        return digest.joinToString("") { "%02x".format(it) }
    }

    companion object {
        const val MAX_CACHED_EMPLOYEES = 500

        /**
         * Returns today's (inTimeUtc, outTimeUtc) only if [employee.statusDateLocal] matches [todayDateLocal].
         * Automatically clears yesterday's status at midnight without requiring internet.
         */
        fun effectiveTodayStatus(
            employee: ProxyRosterEmployeeEntity,
            todayDateLocal: String
        ): Pair<String?, String?> {
            if (employee.statusDateLocal != null && employee.statusDateLocal != todayDateLocal) {
                return null to null
            }
            return employee.inTimeUtc to employee.outTimeUtc
        }
    }
}
