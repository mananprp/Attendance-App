package com.company.attendance.face

import android.content.Context
import android.content.SharedPreferences
import com.company.attendance.core.interfaces.TrustedTimeProvider
import com.company.attendance.core.model.TimeSource
import com.company.attendance.core.model.TrustedTime
import com.company.attendance.face.guard.PunchAttemptGuard
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.time.LocalDate

class PunchAttemptGuardTest {

    private val context: Context = mockk(relaxed = true)
    private val sharedPreferences: SharedPreferences = mockk(relaxed = true)
    private val editor: SharedPreferences.Editor = mockk(relaxed = true)
    private val trustedTimeProvider: TrustedTimeProvider = mockk(relaxed = true)

    private val storageMap = mutableMapOf<String, Any>()
    private var currentTimeMs = 100_000L

    private lateinit var guard: PunchAttemptGuard

    @Before
    fun setUp() {
        storageMap.clear()
        currentTimeMs = 100_000L

        every { context.getSharedPreferences("punch_attempt_guard_prefs", Context.MODE_PRIVATE) } returns sharedPreferences

        every { sharedPreferences.getInt(any(), any()) } answers {
            val key = firstArg<String>()
            val def = secondArg<Int>()
            storageMap[key] as? Int ?: def
        }
        every { sharedPreferences.getLong(any(), any()) } answers {
            val key = firstArg<String>()
            val def = secondArg<Long>()
            storageMap[key] as? Long ?: def
        }
        every { sharedPreferences.edit() } returns editor
        every { editor.putInt(any(), any()) } answers {
            storageMap[firstArg()] = secondArg<Int>()
            editor
        }
        every { editor.putLong(any(), any()) } answers {
            storageMap[firstArg()] = secondArg<Long>()
            editor
        }
        every { editor.remove(any()) } answers {
            storageMap.remove(firstArg())
            editor
        }
        every { editor.apply() } returns Unit

        val timeFlow = MutableStateFlow(
            TrustedTime(
                epochMillis = currentTimeMs,
                source = TimeSource.DEVICE,
                isUnverified = false,
                localDate = LocalDate.now(),
                timezoneId = "Asia/Kolkata"
            )
        )
        every { trustedTimeProvider.currentTimeFlow } answers {
            timeFlow.value = timeFlow.value.copy(epochMillis = currentTimeMs)
            timeFlow
        }

        guard = PunchAttemptGuard(context, trustedTimeProvider)
    }

    @Test
    fun `consecutive failures below threshold do not block`() {
        val s1 = guard.recordFailure("EMP1001", maxAttempts = 3, cooldownSeconds = 60)
        assertFalse(s1.isBlocked)
        assertEquals(1, s1.consecutiveFailures)

        val s2 = guard.recordFailure("EMP1001", maxAttempts = 3, cooldownSeconds = 60)
        assertFalse(s2.isBlocked)
        assertEquals(2, s2.consecutiveFailures)

        val check = guard.checkCooldown("EMP1001")
        assertFalse(check.isBlocked)
        assertEquals(2, check.consecutiveFailures)
    }

    @Test
    fun `reaching maxAttempts triggers cooldown and blocks`() {
        guard.recordFailure("EMP1001", maxAttempts = 3, cooldownSeconds = 60)
        guard.recordFailure("EMP1001", maxAttempts = 3, cooldownSeconds = 60)
        val s3 = guard.recordFailure("EMP1001", maxAttempts = 3, cooldownSeconds = 60)

        assertTrue(s3.isBlocked)
        assertEquals(60L, s3.remainingSeconds)

        val check = guard.checkCooldown("EMP1001")
        assertTrue(check.isBlocked)
        assertEquals(60L, check.remainingSeconds)
    }

    @Test
    fun `cooldown expires after cooldownSeconds has elapsed`() {
        guard.recordFailure("EMP1001", maxAttempts = 3, cooldownSeconds = 60)
        guard.recordFailure("EMP1001", maxAttempts = 3, cooldownSeconds = 60)
        guard.recordFailure("EMP1001", maxAttempts = 3, cooldownSeconds = 60)

        // Advance time by 30 seconds
        currentTimeMs += 30_000L
        val midCheck = guard.checkCooldown("EMP1001")
        assertTrue(midCheck.isBlocked)
        assertEquals(30L, midCheck.remainingSeconds)

        // Advance time by another 31 seconds (total 61s)
        currentTimeMs += 31_000L
        val afterCheck = guard.checkCooldown("EMP1001")
        assertFalse(afterCheck.isBlocked)
        assertEquals(0L, afterCheck.remainingSeconds)
    }

    @Test
    fun `recordSuccess resets failures and clears block`() {
        guard.recordFailure("EMP1001", maxAttempts = 3, cooldownSeconds = 60)
        guard.recordFailure("EMP1001", maxAttempts = 3, cooldownSeconds = 60)
        guard.recordFailure("EMP1001", maxAttempts = 3, cooldownSeconds = 60)

        assertTrue(guard.checkCooldown("EMP1001").isBlocked)

        guard.recordSuccess("EMP1001")

        val check = guard.checkCooldown("EMP1001")
        assertFalse(check.isBlocked)
        assertEquals(0, check.consecutiveFailures)
    }
}
