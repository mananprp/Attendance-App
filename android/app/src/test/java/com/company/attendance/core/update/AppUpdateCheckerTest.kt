package com.company.attendance.core.update

import com.company.attendance.core.network.model.AppVersionDto
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AppUpdateCheckerTest {

    @Test
    fun `isUpdateAvailable returns true when remote versionCode is higher and URL is valid`() {
        val dto = AppVersionDto(
            latestVersionCode = 3,
            latestVersionName = "1.0.2",
            apkDownloadUrl = "https://github.com/mananprp/attendance-releases/releases/download/v1.0.2/app.apk",
            releaseNotes = "Bug fixes"
        )

        assertTrue(AppUpdateChecker.isUpdateAvailable(2, dto))
        val info = AppUpdateChecker.toUpdateInfo(2, dto)
        assertNotNull(info)
        assertEquals(3, info!!.versionCode)
        assertEquals("1.0.2", info.versionName)
        assertEquals("Bug fixes", info.releaseNotes)
    }

    @Test
    fun `isUpdateAvailable returns false when current version is up to date or newer`() {
        val dto = AppVersionDto(
            latestVersionCode = 2,
            latestVersionName = "1.0.1",
            apkDownloadUrl = "https://github.com/mananprp/attendance-releases/releases/download/v1.0.1/app.apk"
        )

        assertFalse(AppUpdateChecker.isUpdateAvailable(2, dto))
        assertFalse(AppUpdateChecker.isUpdateAvailable(3, dto))
        assertNull(AppUpdateChecker.toUpdateInfo(2, dto))
    }

    @Test
    fun `isUpdateAvailable returns false when download URL is missing or invalid`() {
        val missingUrl = AppVersionDto(latestVersionCode = 5, latestVersionName = "1.0.4", apkDownloadUrl = null)
        val blankUrl = AppVersionDto(latestVersionCode = 5, latestVersionName = "1.0.4", apkDownloadUrl = "   ")
        val badScheme = AppVersionDto(latestVersionCode = 5, latestVersionName = "1.0.4", apkDownloadUrl = "ftp://example.com/app.apk")

        assertFalse(AppUpdateChecker.isUpdateAvailable(2, missingUrl))
        assertFalse(AppUpdateChecker.isUpdateAvailable(2, blankUrl))
        assertFalse(AppUpdateChecker.isUpdateAvailable(2, badScheme))
    }
}
