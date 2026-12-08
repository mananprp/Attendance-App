package com.company.attendance.face.verifier

import kotlin.math.sqrt

enum class MatchPolicyOutcome {
    MATCH,
    INSUFFICIENT_FRAMES,
    IDENTITY_INCONSISTENT,
    FRAME_BELOW_FLOOR,
    MISMATCH
}

data class MatchPolicyResult(
    val outcome: MatchPolicyOutcome,
    val bestScore: Float,
    val minScore: Float,
    val passingCount: Int,
    val requiredPassing: Int,
    val minPairwiseSimilarity: Float,
    val floorThreshold: Float,
    val rejectReason: String? = null
)

/**
 * Pure policy evaluator for multi-frame face verification:
 * 1. Requires at least 2 scored frames.
 * 2. Requires pairwise cosine similarity >= [minPairwiseConsistency] across all selected live frames.
 * 3. Requires the lowest frame score >= threshold * [minFrameFloorRatio].
 * 4. Requires best score >= threshold and at least [minFramesPassing] frames >= threshold.
 */
object FaceMatchPolicyEvaluator {
    const val DEFAULT_MIN_PAIRWISE_CONSISTENCY = 0.50f
    const val DEFAULT_MIN_FRAME_FLOOR_RATIO = 0.75f

    fun cosineSimilarity(a: FloatArray, b: FloatArray): Float {
        if (a.isEmpty() || b.isEmpty() || a.size != b.size) return 0f
        var dot = 0f
        var normA = 0f
        var normB = 0f
        for (i in a.indices) {
            dot += a[i] * b[i]
            normA += a[i] * a[i]
            normB += b[i] * b[i]
        }
        val denom = sqrt(normA) * sqrt(normB)
        return if (denom > 0f) dot / denom else 0f
    }

    fun minPairwiseSimilarity(embeddings: List<FloatArray>): Float {
        if (embeddings.size < 2) return 1f
        var minSim = Float.MAX_VALUE
        for (i in 0 until embeddings.size) {
            for (j in i + 1 until embeddings.size) {
                val sim = cosineSimilarity(embeddings[i], embeddings[j])
                if (sim < minSim) minSim = sim
            }
        }
        return if (minSim == Float.MAX_VALUE) 1f else minSim
    }

    fun evaluate(
        scores: List<Float>,
        embeddings: List<FloatArray>,
        threshold: Float,
        minFramesPassing: Int = 2,
        minPairwiseConsistency: Float = DEFAULT_MIN_PAIRWISE_CONSISTENCY,
        minFrameFloorRatio: Float = DEFAULT_MIN_FRAME_FLOOR_RATIO
    ): MatchPolicyResult {
        val floorThreshold = threshold * minFrameFloorRatio
        if (scores.size < 2) {
            val best = scores.maxOrNull() ?: 0f
            val minS = scores.minOrNull() ?: 0f
            return MatchPolicyResult(
                outcome = MatchPolicyOutcome.INSUFFICIENT_FRAMES,
                bestScore = best,
                minScore = minS,
                passingCount = if (best >= threshold) 1 else 0,
                requiredPassing = minFramesPassing,
                minPairwiseSimilarity = 1f,
                floorThreshold = floorThreshold,
                rejectReason = "insufficient_frames: count=${scores.size}"
            )
        }

        val minPairwise = minPairwiseSimilarity(embeddings)
        val bestScore = scores.maxOrNull() ?: 0f
        val minScore = scores.minOrNull() ?: 0f
        val passingCount = scores.count { it >= threshold }
        val requiredPassing = if (scores.size < minFramesPassing) scores.size else minFramesPassing

        if (embeddings.size >= 2 && minPairwise < minPairwiseConsistency) {
            return MatchPolicyResult(
                outcome = MatchPolicyOutcome.IDENTITY_INCONSISTENT,
                bestScore = bestScore,
                minScore = minScore,
                passingCount = passingCount,
                requiredPassing = requiredPassing,
                minPairwiseSimilarity = minPairwise,
                floorThreshold = floorThreshold,
                rejectReason = "identity_inconsistent: minPairwise=${"%.3f".format(minPairwise)} < ${"%.3f".format(minPairwiseConsistency)}"
            )
        }

        if (minScore < floorThreshold) {
            return MatchPolicyResult(
                outcome = MatchPolicyOutcome.FRAME_BELOW_FLOOR,
                bestScore = bestScore,
                minScore = minScore,
                passingCount = passingCount,
                requiredPassing = requiredPassing,
                minPairwiseSimilarity = minPairwise,
                floorThreshold = floorThreshold,
                rejectReason = "frame_below_floor: minScore=${"%.3f".format(minScore)} < floor=${"%.3f".format(floorThreshold)} (scores=${scores.joinToString(",") { "%.3f".format(it) }})"
            )
        }

        val isMatch = bestScore >= threshold && passingCount >= requiredPassing
        return MatchPolicyResult(
            outcome = if (isMatch) MatchPolicyOutcome.MATCH else MatchPolicyOutcome.MISMATCH,
            bestScore = bestScore,
            minScore = minScore,
            passingCount = passingCount,
            requiredPassing = requiredPassing,
            minPairwiseSimilarity = minPairwise,
            floorThreshold = floorThreshold,
            rejectReason = if (isMatch) null else "threshold_not_met: best=${"%.3f".format(bestScore)}, passing=$passingCount/$requiredPassing"
        )
    }
}
