package com.company.attendance.face.verifier

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FaceMatchPolicyEvaluatorTest {

    private fun unitVec(x: Float, y: Float, z: Float = 0f): FloatArray {
        val norm = kotlin.math.sqrt(x * x + y * y + z * z)
        return floatArrayOf(x / norm, y / norm, z / norm)
    }

    @Test
    fun `rejects EMP1002 style 0_628 -0_029 0_632 case against 0_38 threshold`() {
        val samePerson = unitVec(1f, 0f, 0f)
        val result = FaceMatchPolicyEvaluator.evaluate(
            scores = listOf(0.628f, -0.029f, 0.632f),
            embeddings = listOf(samePerson, samePerson, samePerson),
            threshold = 0.38f,
            minFramesPassing = 2
        )

        assertEquals(MatchPolicyOutcome.FRAME_BELOW_FLOOR, result.outcome)
        assertNotNull(result.rejectReason)
        assertTrue(result.rejectReason!!.contains("frame_below_floor"))
    }

    @Test
    fun `rejects inconsistent live frame embeddings even when scores pass`() {
        val personA = unitVec(1f, 0f, 0f)
        val personB = unitVec(0f, 1f, 0f) // cosine similarity = 0.0 < 0.50

        val result = FaceMatchPolicyEvaluator.evaluate(
            scores = listOf(0.65f, 0.66f, 0.64f),
            embeddings = listOf(personA, personB, personA),
            threshold = 0.38f,
            minFramesPassing = 2
        )

        assertEquals(MatchPolicyOutcome.IDENTITY_INCONSISTENT, result.outcome)
        assertNotNull(result.rejectReason)
        assertTrue(result.rejectReason!!.contains("identity_inconsistent"))
    }

    @Test
    fun `accepts consistent frames above floor and threshold`() {
        val p1 = unitVec(1f, 0.05f, 0f)
        val p2 = unitVec(1f, 0.02f, 0.01f)
        val p3 = unitVec(1f, -0.03f, 0.02f)

        val result = FaceMatchPolicyEvaluator.evaluate(
            scores = listOf(0.61f, 0.59f, 0.35f),
            embeddings = listOf(p1, p2, p3),
            threshold = 0.38f, // floor = 0.285
            minFramesPassing = 2
        )

        assertEquals(MatchPolicyOutcome.MATCH, result.outcome)
    }

    @Test
    fun `rejects single frame as insufficient`() {
        val p1 = unitVec(1f, 0f, 0f)
        val result = FaceMatchPolicyEvaluator.evaluate(
            scores = listOf(0.75f),
            embeddings = listOf(p1),
            threshold = 0.38f
        )
        assertEquals(MatchPolicyOutcome.INSUFFICIENT_FRAMES, result.outcome)
    }
}
