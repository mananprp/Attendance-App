package com.company.attendance.face.guard

import android.content.Context
import android.content.SharedPreferences
import com.company.attendance.core.interfaces.TrustedTimeProvider
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

data class CooldownStatus(
    val isBlocked: Boolean,
    val remainingSeconds: Long = 0L,
    val consecutiveFailures: Int = 0
)

@Singleton
class PunchAttemptGuard @Inject constructor(
    @ApplicationContext private val context: Context,
    private val trustedTimeProvider: TrustedTimeProvider
) {
    private val prefs: SharedPreferences by lazy {
        context.getSharedPreferences("punch_attempt_guard_prefs", Context.MODE_PRIVATE)
    }

    private fun getCurrentTimeMs(): Long {
        return try {
            val epoch = trustedTimeProvider.currentTimeFlow.value.epochMillis
            if (epoch > 0) epoch else System.currentTimeMillis()
        } catch (_: Exception) {
            System.currentTimeMillis()
        }
    }

    @Synchronized
    fun checkCooldown(userId: String): CooldownStatus {
        if (userId.isBlank()) return CooldownStatus(isBlocked = false)

        val failures = prefs.getInt("failures_$userId", 0)
        val blockedUntil = prefs.getLong("blocked_until_$userId", 0L)
        val now = getCurrentTimeMs()

        if (blockedUntil > now) {
            val remainingSec = ((blockedUntil - now + 999) / 1000).coerceAtLeast(1L)
            return CooldownStatus(
                isBlocked = true,
                remainingSeconds = remainingSec,
                consecutiveFailures = failures
            )
        }

        return CooldownStatus(
            isBlocked = false,
            remainingSeconds = 0L,
            consecutiveFailures = failures
        )
    }

    @Synchronized
    fun recordFailure(
        userId: String,
        maxAttempts: Int = 3,
        cooldownSeconds: Int = 60
    ): CooldownStatus {
        if (userId.isBlank()) return CooldownStatus(isBlocked = false)

        val now = getCurrentTimeMs()
        val currentFailures = prefs.getInt("failures_$userId", 0) + 1
        val editor = prefs.edit().putInt("failures_$userId", currentFailures)

        if (currentFailures >= maxAttempts) {
            val blockedUntil = now + (cooldownSeconds * 1000L)
            editor.putLong("blocked_until_$userId", blockedUntil)
            editor.putInt("failures_$userId", 0)
            editor.apply()
            return CooldownStatus(
                isBlocked = true,
                remainingSeconds = cooldownSeconds.toLong(),
                consecutiveFailures = currentFailures
            )
        } else {
            editor.apply()
            return CooldownStatus(
                isBlocked = false,
                remainingSeconds = 0L,
                consecutiveFailures = currentFailures
            )
        }
    }

    @Synchronized
    fun recordSuccess(userId: String) {
        if (userId.isBlank()) return
        prefs.edit()
            .remove("failures_$userId")
            .remove("blocked_until_$userId")
            .apply()
    }

    @Synchronized
    fun reset(userId: String) {
        recordSuccess(userId)
    }
}
