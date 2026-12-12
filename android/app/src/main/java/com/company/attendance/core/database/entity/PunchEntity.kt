package com.company.attendance.core.database.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(
    tableName = "punches",
    indices = [
        Index(value = ["user_id", "date_local"], name = "index_punches_user_date"),
        Index(value = ["sync_status"], name = "index_punches_sync_status")
    ]
)
data class PunchEntity(
    @PrimaryKey
    @ColumnInfo(name = "punch_uuid")
    val punchUuid: String, // UUID v4

    @ColumnInfo(name = "user_id")
    val userId: String,

    @ColumnInfo(name = "date_local")
    val dateLocal: String, // YYYY-MM-DD

    @ColumnInfo(name = "type")
    val type: String, // IN, OUT

    @ColumnInfo(name = "punch_time_utc")
    val punchTimeUtc: Long, // Epoch ms (UTC)

    @ColumnInfo(name = "time_source")
    val timeSource: String, // NTP, DEVICE

    @ColumnInfo(name = "time_unverified")
    val timeUnverified: Boolean,

    @ColumnInfo(name = "latitude")
    val latitude: Double,

    @ColumnInfo(name = "longitude")
    val longitude: Double,

    @ColumnInfo(name = "distance_m")
    val distanceMeters: Float,

    @ColumnInfo(name = "match_score")
    val matchScore: Float,

    @ColumnInfo(name = "image_path")
    val imagePath: String?,

    @ColumnInfo(name = "sync_status")
    val syncStatus: String = "PENDING", // PENDING, SYNCED, FAILED

    @ColumnInfo(name = "sync_attempts")
    val syncAttempts: Int = 0,

    @ColumnInfo(name = "created_at")
    val createdAt: Long = System.currentTimeMillis(),

    @ColumnInfo(name = "location_type")
    val locationType: String = "OFFICE", // OFFICE, NEW_LOCATION

    @ColumnInfo(name = "shift_type")
    val shiftType: String = "GENERAL", // GENERAL, EVENING, NIGHT

    @ColumnInfo(name = "ref_user_id")
    val refUserId: String? = null,

    @ColumnInfo(name = "ref_photo_hash")
    val refPhotoHash: String? = null,

    @ColumnInfo(name = "ref_photo_version")
    val refPhotoVersion: Int? = null,

    @ColumnInfo(name = "frame_scores")
    val frameScores: String? = null,

    @ColumnInfo(name = "match_score_raw")
    val matchScoreRaw: Float? = null,

    @ColumnInfo(name = "method")
    val method: String = "SELF", // SELF, SUPERVISOR

    @ColumnInfo(name = "marked_by_user_id")
    val markedByUserId: String? = null,

    @ColumnInfo(name = "site_code")
    val siteCode: String? = null,

    @ColumnInfo(name = "marker_distance_m")
    val markerDistanceMeters: Float? = null,

    @ColumnInfo(name = "sync_error")
    val syncError: String? = null,

    @ColumnInfo(name = "sync_error_code")
    val syncErrorCode: String? = null,

    @ColumnInfo(name = "shift_id")
    val shiftId: Int? = null,

    @ColumnInfo(name = "shift_name")
    val shiftName: String? = null,

    @ColumnInfo(name = "shift_date")
    val shiftDate: String? = null
)

