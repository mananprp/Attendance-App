package com.company.attendance.face.verifier

import android.graphics.Bitmap
import android.graphics.RectF
import java.io.ByteArrayOutputStream
import kotlin.math.max
import kotlin.math.min

/**
 * Crops a face-centered square from [source] using [bbox] and encodes it immediately
 * as a <= 480px JPEG at quality 80 so bitmaps are not held in memory.
 */
internal object EvidenceFrameEncoder {
    fun encodeFaceCenteredJpeg(source: Bitmap, bbox: RectF): ByteArray? {
        return try {
            val w = source.width
            val h = source.height
            if (w <= 0 || h <= 0) return null

            val faceW = bbox.width().coerceAtLeast(1f)
            val faceH = bbox.height().coerceAtLeast(1f)
            val side = (max(faceW, faceH) * 1.8f).coerceAtLeast(120f)
            val cx = bbox.centerX()
            val cy = bbox.centerY()

            val left = (cx - side / 2f).toInt().coerceIn(0, w - 1)
            val top = (cy - side / 2f).toInt().coerceIn(0, h - 1)
            val right = (cx + side / 2f).toInt().coerceIn(left + 1, w)
            val bottom = (cy + side / 2f).toInt().coerceIn(top + 1, h)

            val cropW = (right - left).coerceAtLeast(1)
            val cropH = (bottom - top).coerceAtLeast(1)
            val cropped = Bitmap.createBitmap(source, left, top, cropW, cropH)

            val longSide = max(cropW, cropH)
            val scaled = if (longSide > 480) {
                val scale = 480f / longSide.toFloat()
                Bitmap.createScaledBitmap(
                    cropped,
                    min(480, (cropW * scale).toInt().coerceAtLeast(1)),
                    min(480, (cropH * scale).toInt().coerceAtLeast(1)),
                    true
                )
            } else {
                cropped
            }

            val baos = ByteArrayOutputStream()
            scaled.compress(Bitmap.CompressFormat.JPEG, 80, baos)
            if (scaled !== cropped) scaled.recycle()
            cropped.recycle()
            baos.toByteArray()
        } catch (_: Exception) {
            null
        }
    }
}
