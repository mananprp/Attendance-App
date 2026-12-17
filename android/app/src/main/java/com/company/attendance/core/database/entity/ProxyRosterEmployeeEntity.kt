package com.company.attendance.core.database.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(
    tableName = "proxy_roster_cache",
    indices = [
        Index(value = ["site_code"], name = "index_proxy_roster_site")
    ]
)
data class ProxyRosterEmployeeEntity(
    @PrimaryKey
    @ColumnInfo(name = "user_id")
    val userId: String,

    @ColumnInfo(name = "display_name")
    val displayName: String,

    @ColumnInfo(name = "site_code")
    val siteCode: String,

    @ColumnInfo(name = "has_photo")
    val hasPhoto: Boolean = false,

    @ColumnInfo(name = "photo_hash")
    val photoHash: String? = null,

    @ColumnInfo(name = "photo_version")
    val photoVersion: Int? = null,

    @ColumnInfo(name = "embedding", typeAffinity = ColumnInfo.BLOB)
    val embedding: ByteArray? = null,

    @ColumnInfo(name = "embedding_model_version")
    val embeddingModelVersion: String? = null,

    @ColumnInfo(name = "photo_path")
    val photoPath: String? = null,

    @ColumnInfo(name = "in_time_utc")
    val inTimeUtc: String? = null,

    @ColumnInfo(name = "out_time_utc")
    val outTimeUtc: String? = null,

    @ColumnInfo(name = "status_date_local")
    val statusDateLocal: String? = null,

    @ColumnInfo(name = "in_punch_uuid")
    val inPunchUuid: String? = null,

    @ColumnInfo(name = "last_accessed_at")
    val lastAccessedAt: Long = System.currentTimeMillis(),

    @ColumnInfo(name = "updated_at")
    val updatedAt: Long = System.currentTimeMillis()
) {
    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is ProxyRosterEmployeeEntity) return false
        return userId == other.userId && siteCode == other.siteCode && photoHash == other.photoHash && photoVersion == other.photoVersion
    }

    override fun hashCode(): Int = userId.hashCode()
}
