package com.company.attendance.face.verifier

object DominantFaceRule {
    const val DEFAULT_MIN_DOMINANT_FACE_RATIO = 2.0f

    /**
     * Returns true if there is at most one face, OR every secondary face has area <= largestArea / [minDominantFaceRatio].
     */
    fun checkDominantFace(
        faceAreas: List<Float>,
        minDominantFaceRatio: Float = DEFAULT_MIN_DOMINANT_FACE_RATIO
    ): Boolean {
        if (faceAreas.size <= 1) return true
        val sorted = faceAreas.sortedDescending()
        val largest = sorted[0]
        if (largest <= 0f) return true
        val ratio = minDominantFaceRatio.coerceAtLeast(1.0f)
        val maxAllowedSecondary = largest / ratio
        return sorted[1] <= maxAllowedSecondary
    }
}
