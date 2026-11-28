package com.company.attendance.face

import com.company.attendance.face.util.MathUtils
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class StricterMatchingTest {

    @Test
    fun `stricter matching fails when only 1 frame passes threshold out of 3`() {
        val scores = listOf(0.60f, 0.40f, 0.40f)
        val eval = MathUtils.evaluateFrameScores(scores, threshold = 0.46f, minFramesPassing = 2)

        assertFalse("Expected matching to fail with only 1 passing frame", eval.isMatch)
        assertEquals(0.60f, eval.bestScore, 1e-4f)
        assertEquals(1, eval.passingCount)
        assertEquals(2, eval.requiredPassing)
    }

    @Test
    fun `stricter matching passes when at least min_frames_passing pass threshold`() {
        val scores = listOf(0.60f, 0.55f, 0.40f)
        val eval = MathUtils.evaluateFrameScores(scores, threshold = 0.46f, minFramesPassing = 2)

        assertTrue("Expected matching to pass with 2 passing frames", eval.isMatch)
        assertEquals(0.60f, eval.bestScore, 1e-4f)
        assertEquals(2, eval.passingCount)
        assertEquals(2, eval.requiredPassing)
    }

    @Test
    fun `stricter matching fails with InsufficientFrames when only 1 candidate frame exists even above threshold`() {
        val scores = listOf(0.60f)
        val eval = MathUtils.evaluateFrameScores(scores, threshold = 0.46f, minFramesPassing = 2)

        assertFalse("Expected single frame to not match because at least 2 frames are required", eval.isMatch)
        assertTrue("Expected isInsufficientFrames to be true", eval.isInsufficientFrames)
        assertEquals(0.60f, eval.bestScore, 1e-4f)
    }

    @Test
    fun `stricter matching fails with InsufficientFrames on single candidate frame below threshold`() {
        val scores = listOf(0.40f)
        val eval = MathUtils.evaluateFrameScores(scores, threshold = 0.46f, minFramesPassing = 2)

        assertFalse("Expected single frame below threshold to fail", eval.isMatch)
        assertTrue("Expected isInsufficientFrames to be true", eval.isInsufficientFrames)
        assertEquals(0.40f, eval.bestScore, 1e-4f)
    }

    @Test
    fun `stricter matching fails on empty scores`() {
        val eval = MathUtils.evaluateFrameScores(emptyList(), threshold = 0.46f, minFramesPassing = 2)
        assertFalse(eval.isMatch)
        assertTrue(eval.isInsufficientFrames)
        assertEquals(0f, eval.bestScore, 1e-4f)
    }

    @Test
    fun `best frame tracking selects highest score frame not just the first`() {
        val scoresMiddle = listOf(0.50f, 0.75f, 0.60f)
        assertEquals(1, MathUtils.selectBestFrameIndex(scoresMiddle))

        val scoresFirst = listOf(0.75f, 0.50f, 0.60f)
        assertEquals(0, MathUtils.selectBestFrameIndex(scoresFirst))

        val scoresLast = listOf(0.50f, 0.60f, 0.75f)
        assertEquals(2, MathUtils.selectBestFrameIndex(scoresLast))
    }
}
