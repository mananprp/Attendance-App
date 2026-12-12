package com.company.attendance.core.util

import com.company.attendance.core.model.ShiftType
import com.company.attendance.core.model.SiteShiftConfig
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId

data class MatchedSiteShift(
    val shift: SiteShiftConfig,
    val shiftDate: LocalDate,
    val startEpochMs: Long,
    val endEpochMs: Long,
    val checkoutEndEpochMs: Long
)

/**
 * Evaluates shift windows, shift dates, and checkout grace cutoffs using
 * server-configured site shifts (cached in AppConfig).
 * Falls back to legacy ShiftType only for historical records or sites with no shifts.
 */
object ShiftEvaluator {
    private val IST_ZONE: ZoneId = ZoneId.of("Asia/Kolkata")

    fun isUnbounded(shift: SiteShiftConfig): Boolean {
        return shift.name.trim().equals("Additional", ignoreCase = true) ||
            (shift.startTime == "00:00" && shift.endTime == "23:59")
    }

    fun resolveShiftForDate(
        shift: SiteShiftConfig,
        punchTimeUtcMillis: Long
    ): MatchedSiteShift {
        val istDate = Instant.ofEpochMilli(punchTimeUtcMillis).atZone(IST_ZONE).toLocalDate()
        if (isUnbounded(shift)) {
            val startMs = istDate.atTime(LocalTime.MIN).atZone(IST_ZONE).toInstant().toEpochMilli()
            val endMs = istDate.atTime(LocalTime.of(23, 59)).atZone(IST_ZONE).toInstant().toEpochMilli()
            val checkoutEndMs = endMs + shift.checkoutGraceMinutes * 60_000L
            return MatchedSiteShift(
                shift = shift,
                shiftDate = istDate,
                startEpochMs = startMs,
                endEpochMs = endMs,
                checkoutEndEpochMs = checkoutEndMs
            )
        }

        val startLocalTime = runCatching { LocalTime.parse(shift.startTime) }.getOrNull() ?: LocalTime.of(9, 0)
        val endLocalTime = runCatching { LocalTime.parse(shift.endTime) }.getOrNull() ?: LocalTime.of(18, 0)
        val candidateDates = listOf(istDate.minusDays(1), istDate, istDate.plusDays(1))

        val inSpan = mutableListOf<Pair<Long, MatchedSiteShift>>()
        val all = mutableListOf<Pair<Long, MatchedSiteShift>>()

        for (shiftDate in candidateDates) {
            val startDt = shiftDate.atTime(startLocalTime)
            val endDate = if (shift.crossesMidnight) shiftDate.plusDays(1) else shiftDate
            val endDt = endDate.atTime(endLocalTime)

            val startMs = startDt.atZone(IST_ZONE).toInstant().toEpochMilli()
            val endMs = endDt.atZone(IST_ZONE).toInstant().toEpochMilli()
            val entryStartMs = startMs - shift.earlyEntryMinutes * 60_000L
            val checkoutEndMs = endMs + shift.checkoutGraceMinutes * 60_000L

            val matched = MatchedSiteShift(
                shift = shift,
                shiftDate = shiftDate,
                startEpochMs = startMs,
                endEpochMs = endMs,
                checkoutEndEpochMs = checkoutEndMs
            )
            val dist = kotlin.math.abs(punchTimeUtcMillis - startMs)
            all.add(dist to matched)
            if (punchTimeUtcMillis in entryStartMs..checkoutEndMs) {
                inSpan.add(dist to matched)
            }
        }

        val pool = if (inSpan.isNotEmpty()) inSpan else all
        return pool.minByOrNull { it.first }!!.second
    }

    fun allSiteShifts(
        shifts: List<SiteShiftConfig>,
        siteCode: String?,
        punchTimeUtcMillis: Long
    ): List<MatchedSiteShift> {
        val siteShifts = if (!siteCode.isNullOrBlank()) {
            shifts.filter { it.siteCode.equals(siteCode, ignoreCase = true) }
        } else {
            shifts
        }
        if (siteShifts.isEmpty()) return emptyList()

        val windowMatchedIds = findMatchingShifts(siteShifts, siteCode, punchTimeUtcMillis)
            .map { it.shift.shiftId }
            .toSet()

        return siteShifts
            .map { resolveShiftForDate(it, punchTimeUtcMillis) }
            .sortedWith(
                compareByDescending<MatchedSiteShift> { it.shift.shiftId in windowMatchedIds }
                    .thenBy { kotlin.math.abs(punchTimeUtcMillis - it.startEpochMs) }
                    .thenBy { it.shift.shiftId }
            )
    }

    fun findMatchingShifts(
        shifts: List<SiteShiftConfig>,
        siteCode: String?,
        punchTimeUtcMillis: Long
    ): List<MatchedSiteShift> {
        val siteShifts = if (!siteCode.isNullOrBlank()) {
            shifts.filter { it.siteCode.equals(siteCode, ignoreCase = true) }
        } else {
            shifts
        }
        if (siteShifts.isEmpty()) return emptyList()

        val istDate = Instant.ofEpochMilli(punchTimeUtcMillis).atZone(IST_ZONE).toLocalDate()
        val candidateDates = listOf(istDate.minusDays(1), istDate, istDate.plusDays(1))
        val matches = mutableListOf<Pair<Long, MatchedSiteShift>>()

        for (shift in siteShifts) {
            if (isUnbounded(shift)) continue
            val startLocalTime = runCatching { LocalTime.parse(shift.startTime) }.getOrNull() ?: continue
            val endLocalTime = runCatching { LocalTime.parse(shift.endTime) }.getOrNull() ?: continue

            for (shiftDate in candidateDates) {
                val startDt = shiftDate.atTime(startLocalTime)
                val endDate = if (shift.crossesMidnight) shiftDate.plusDays(1) else shiftDate
                val endDt = endDate.atTime(endLocalTime)

                val startMs = startDt.atZone(IST_ZONE).toInstant().toEpochMilli()
                val endMs = endDt.atZone(IST_ZONE).toInstant().toEpochMilli()
                val entryStartMs = startMs - shift.earlyEntryMinutes * 60_000L
                val entryEndMs = startMs + shift.lateEntryMinutes * 60_000L
                val checkoutEndMs = endMs + shift.checkoutGraceMinutes * 60_000L

                if (punchTimeUtcMillis in entryStartMs..entryEndMs) {
                    val dist = kotlin.math.abs(punchTimeUtcMillis - startMs)
                    matches.add(
                        dist to MatchedSiteShift(
                            shift = shift,
                            shiftDate = shiftDate,
                            startEpochMs = startMs,
                            endEpochMs = endMs,
                            checkoutEndEpochMs = checkoutEndMs
                        )
                    )
                }
            }
        }

        return matches.sortedBy { it.first }.map { it.second }
    }

    fun isDynamicSessionExpired(
        shift: SiteShiftConfig,
        workDate: LocalDate,
        nowUtcMillis: Long
    ): Boolean {
        val endLocalTime = runCatching { LocalTime.parse(shift.endTime) }.getOrNull() ?: return false
        val endDate = if (shift.crossesMidnight) workDate.plusDays(1) else workDate
        val endMs = endDate.atTime(endLocalTime).atZone(IST_ZONE).toInstant().toEpochMilli()
        val checkoutEndMs = endMs + shift.checkoutGraceMinutes * 60_000L
        return nowUtcMillis > checkoutEndMs
    }

    fun determineShift(dateTime: LocalDateTime): Pair<ShiftType, LocalDate> {
        val hour = dateTime.hour
        return when {
            hour in 6..12 -> Pair(ShiftType.GENERAL, dateTime.toLocalDate())
            hour in 13..18 -> Pair(ShiftType.EVENING, dateTime.toLocalDate())
            hour >= 19 -> Pair(ShiftType.NIGHT, dateTime.toLocalDate())
            else -> Pair(ShiftType.NIGHT, dateTime.toLocalDate().minusDays(1))
        }
    }

    fun getCutoffDateTime(shiftType: ShiftType, workDate: LocalDate): LocalDateTime {
        return when (shiftType) {
            ShiftType.GENERAL -> workDate.plusDays(1).atTime(LocalTime.of(3, 0, 0))
            ShiftType.EVENING -> workDate.plusDays(1).atTime(LocalTime.of(6, 0, 0))
            ShiftType.NIGHT -> workDate.plusDays(1).atTime(LocalTime.of(12, 0, 0))
        }
    }

    fun isSessionExpired(
        shiftType: ShiftType,
        workDate: LocalDate,
        currentDateTime: LocalDateTime
    ): Boolean {
        val cutoff = getCutoffDateTime(shiftType, workDate)
        return currentDateTime.isAfter(cutoff)
    }

    fun getShiftDisplayName(shiftType: ShiftType): String {
        return when (shiftType) {
            ShiftType.GENERAL -> "General Shift (09:00 - 18:00)"
            ShiftType.EVENING -> "Evening Shift (14:00 - 23:00)"
            ShiftType.NIGHT -> "Night Shift (21:00 - 06:00)"
        }
    }
}
