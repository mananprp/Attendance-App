package com.company.attendance.face.verifier

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DominantFaceRuleTest {

    @Test
    fun `empty or single face always passes`() {
        assertTrue(DominantFaceRule.checkDominantFace(emptyList()))
        assertTrue(DominantFaceRule.checkDominantFace(listOf(1000f)))
    }

    @Test
    fun `secondary face smaller than half of largest passes at default ratio 2_0`() {
        // largest = 1000, max secondary = 500
        assertTrue(DominantFaceRule.checkDominantFace(listOf(400f, 1000f)))
        assertTrue(DominantFaceRule.checkDominantFace(listOf(500f, 1000f)))
    }

    @Test
    fun `secondary face larger than half of largest is rejected at default ratio 2_0`() {
        assertFalse(DominantFaceRule.checkDominantFace(listOf(1000f, 501f)))
        assertFalse(DominantFaceRule.checkDominantFace(listOf(950f, 900f)))
    }

    @Test
    fun `custom ratio is respected`() {
        // ratio = 3.0 -> max secondary = 1000 / 3 = 333.33
        assertTrue(DominantFaceRule.checkDominantFace(listOf(1000f, 300f), minDominantFaceRatio = 3.0f))
        assertFalse(DominantFaceRule.checkDominantFace(listOf(1000f, 400f), minDominantFaceRatio = 3.0f))
    }
}
