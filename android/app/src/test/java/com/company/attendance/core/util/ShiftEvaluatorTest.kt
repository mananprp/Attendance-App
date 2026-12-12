package com.company.attendance.core.util

import com.company.attendance.core.model.SiteShiftConfig
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId

class ShiftEvaluatorTest {
    private val ist = ZoneId.of("Asia/Kolkata")

    private fun shift(
        id: Int,
        name: String,
        start: String,
        end: String,
        crossesMidnight: Boolean = false
    ) = SiteShiftConfig(
        shiftId = id,
        siteCode = "SITE1",
        name = name,
        startTime = start,
        endTime = end,
        crossesMidnight = crossesMidnight,
        dutyMinutes = 480,
        otEnabled = true,
        otAfterMinutes = 480,
        earlyEntryMinutes = 60,
        lateEntryMinutes = 120,
        checkoutGraceMinutes = 360
    )

    @Test
    fun `allSiteShifts returns all site shifts even outside entry windows`() {
        val a = shift(1, "A", "07:00", "15:00")
        val additional = shift(8, "Additional", "00:00", "23:59")
        // 20:00 IST (outside A's entry window)
        val ms = LocalDateTime.of(LocalDate.of(2026, 12, 10), LocalTime.of(20, 0))
            .atZone(ist).toInstant().toEpochMilli()

        val windowMatches = ShiftEvaluator.findMatchingShifts(listOf(a, additional), "SITE1", ms)
        assertTrue(windowMatches.isEmpty())

        val all = ShiftEvaluator.allSiteShifts(listOf(a, additional), "SITE1", ms)
        assertEquals(2, all.size)
        assertTrue(ShiftEvaluator.isUnbounded(additional))
    }

    @Test
    fun `night shift C 22_00 to 06_00 resolves post-midnight punch to yesterday`() {
        val c = shift(3, "C", "22:00", "06:00", crossesMidnight = true)
        val ms = LocalDateTime.of(LocalDate.of(2026, 12, 11), LocalTime.of(2, 0))
            .atZone(ist).toInstant().toEpochMilli()

        val resolved = ShiftEvaluator.resolveShiftForDate(c, ms)
        assertEquals(LocalDate.of(2026, 12, 10), resolved.shiftDate)
    }
}
