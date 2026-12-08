package com.company.attendance.core.database.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(
    tableName = "punch_evidence",
    indices = [
        Index(value = ["punch_id", "frame_index"], unique = true, name = "index_punch_evidence_punch_frame")
    ]
)
data class PunchEvidenceEntity(
    @PrimaryKey(autoGenerate = true)
    @ColumnInfo(name = "id")
    val id: Long = 0,

    @ColumnInfo(name = "punch_id")
    val punchId: String,

    @ColumnInfo(name = "frame_index")
    val frameIndex: Int,

    @ColumnInfo(name = "file_path")
    val filePath: String,

    @ColumnInfo(name = "frame_score")
    val frameScore: Float? = null,

    @ColumnInfo(name = "uploaded")
    val uploaded: Boolean = false,

    @ColumnInfo(name = "created_at")
    val createdAt: Long = System.currentTimeMillis()
)
