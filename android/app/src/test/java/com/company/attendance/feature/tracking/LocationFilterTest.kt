package com.company.attendance.feature.tracking

import com.company.attendance.feature.tracking.service.FilterDecision
import com.company.attendance.feature.tracking.service.LocationFilter
import com.company.attendance.feature.tracking.service.LocationFix
import com.company.attendance.feature.tracking.service.RejectionReason
import com.company.attendance.feature.tracking.service.SpeedBand
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class LocationFilterTest {

    private lateinit var filter: LocationFilter

    // Base coordinate: Bengaluru
    private val baseLat = 12.9716
    private val baseLon = 77.5946

    @Before
    fun setUp() {
        filter = LocationFilter()
    }

    @Test
    fun `walking speed enforces strict 25m accuracy limit`() {
        val goodWalking = LocationFix(baseLat, baseLon, accuracyM = 20f, speedMps = 1.4f, elapsedRealtimeNanos = 1_000_000_000L)
        val badWalking = LocationFix(baseLat + 0.0005, baseLon, accuracyM = 30f, speedMps = 1.4f, elapsedRealtimeNanos = 10_000_000_000L)

        val d1 = filter.evaluate(goodWalking)
        val d2 = filter.evaluate(badWalking)

        assertTrue(d1 is FilterDecision.Accept)
        assertEquals(SpeedBand.STATIONARY_OR_SLOW, (d1 as FilterDecision.Accept).speedBand)
        assertEquals(FilterDecision.Reject(RejectionReason.POOR_ACCURACY), d2)
    }

    @Test
    fun `fast speed allows accuracy up to 60m and switches speed band`() {
        val initial = LocationFix(baseLat, baseLon, accuracyM = 15f, speedMps = 1.0f, elapsedRealtimeNanos = 1_000_000_000L)
        assertTrue(filter.evaluate(initial) is FilterDecision.Accept)

        // ~100m north in 5s => ~20 m/s, accuracy 45m (allowed when fast)
        val fast1 = LocationFix(baseLat + 0.0009, baseLon, accuracyM = 45f, speedMps = 20f, elapsedRealtimeNanos = 6_000_000_000L)
        val dFast1 = filter.evaluate(fast1)
        assertTrue(dFast1 is FilterDecision.Accept)
        dFast1 as FilterDecision.Accept
        assertEquals(SpeedBand.FAST, dFast1.speedBand)
        assertTrue(dFast1.bandChanged)

        // Subsequent fast fix keeps bandChanged = false
        val fast2 = LocationFix(baseLat + 0.0018, baseLon, accuracyM = 55f, speedMps = 20f, elapsedRealtimeNanos = 11_000_000_000L)
        val dFast2 = filter.evaluate(fast2)
        assertTrue(dFast2 is FilterDecision.Accept)
        assertFalse((dFast2 as FilterDecision.Accept).bandChanged)

        // Accuracy > 60m rejected even when moving fast
        val fastBadAcc = LocationFix(baseLat + 0.0027, baseLon, accuracyM = 65f, speedMps = 20f, elapsedRealtimeNanos = 16_000_000_000L)
        assertEquals(FilterDecision.Reject(RejectionReason.POOR_ACCURACY), filter.evaluate(fastBadAcc))
    }

    @Test
    fun `accuracy worse than 100m is always dropped`() {
        val fix = LocationFix(baseLat, baseLon, accuracyM = 105f, speedMps = 25f, elapsedRealtimeNanos = 1_000_000_000L)
        assertEquals(FilterDecision.Reject(RejectionReason.POOR_ACCURACY), filter.evaluate(fix))
    }

    @Test
    fun `jump filter allows highway speed up to 70 mps and rejects above 70 mps using elapsedRealtimeNanos`() {
        val p1 = LocationFix(baseLat, baseLon, accuracyM = 10f, speedMps = 40f, elapsedRealtimeNanos = 10_000_000_000L)
        assertTrue(filter.evaluate(p1) is FilterDecision.Accept)

        // ~500m in 10s = ~50 m/s (180 km/h) -> accepted under 70 m/s limit
        val p2 = LocationFix(baseLat + 0.0045, baseLon, accuracyM = 10f, speedMps = 50f, elapsedRealtimeNanos = 20_000_000_000L)
        assertTrue(filter.evaluate(p2) is FilterDecision.Accept)

        // ~1000m in 10s = ~100 m/s -> rejected as SPEED_JUMP
        val p3 = LocationFix(baseLat + 0.0135, baseLon, accuracyM = 10f, speedMps = 50f, elapsedRealtimeNanos = 30_000_000_000L)
        assertEquals(FilterDecision.Reject(RejectionReason.SPEED_JUMP), filter.evaluate(p3))
    }

    @Test
    fun `stationary jitter below deadband is rejected`() {
        val p1 = LocationFix(baseLat, baseLon, accuracyM = 10f, speedMps = 0f, elapsedRealtimeNanos = 1_000_000_000L)
        assertTrue(filter.evaluate(p1) is FilterDecision.Accept)

        // ~5m move (< 12m minimum)
        val p2 = LocationFix(baseLat + 0.00004, baseLon, accuracyM = 10f, speedMps = 0f, elapsedRealtimeNanos = 20_000_000_000L)
        assertEquals(FilterDecision.Reject(RejectionReason.STATIONARY_JITTER), filter.evaluate(p2))
    }

    @Test
    fun `gap over 2 minutes marks next accepted point as isPausedGap`() {
        val p1 = LocationFix(baseLat, baseLon, accuracyM = 10f, speedMps = 5f, elapsedRealtimeNanos = 10_000_000_000L)
        assertTrue(filter.evaluate(p1) is FilterDecision.Accept)

        // 30s later -> not a gap
        val p2 = LocationFix(baseLat + 0.001, baseLon, accuracyM = 10f, speedMps = 5f, elapsedRealtimeNanos = 40_000_000_000L)
        val d2 = filter.evaluate(p2) as FilterDecision.Accept
        assertFalse(d2.isPausedGap)

        // 150s later (> 120s) -> isPausedGap = true
        val p3 = LocationFix(baseLat + 0.005, baseLon, accuracyM = 10f, speedMps = 5f, elapsedRealtimeNanos = 190_000_000_000L)
        val d3 = filter.evaluate(p3) as FilterDecision.Accept
        assertTrue(d3.isPausedGap)
    }

    @Test
    fun `counts track accepted and rejected by reason`() {
        filter.evaluate(LocationFix(baseLat, baseLon, 10f, 1f, 1_000_000_000L)) // accept
        filter.evaluate(LocationFix(baseLat, baseLon, 40f, 1f, 2_000_000_000L)) // poor accuracy
        filter.evaluate(LocationFix(baseLat + 0.00002, baseLon, 10f, 0f, 3_000_000_000L)) // jitter
        filter.evaluate(LocationFix(baseLat + 0.01, baseLon, 10f, 10f, 4_000_000_000L)) // speed jump

        assertEquals(1, filter.acceptedCount)
        assertEquals(1, filter.rejectedCounts[RejectionReason.POOR_ACCURACY])
        assertEquals(1, filter.rejectedCounts[RejectionReason.STATIONARY_JITTER])
        assertEquals(1, filter.rejectedCounts[RejectionReason.SPEED_JUMP])
        assertTrue(filter.formatStatsSummary().contains("accepted=1"))
    }
}
