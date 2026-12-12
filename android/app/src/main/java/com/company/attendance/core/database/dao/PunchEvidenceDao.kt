package com.company.attendance.core.database.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import com.company.attendance.core.database.entity.PunchEvidenceEntity
import kotlinx.coroutines.flow.Flow

@Dao
interface PunchEvidenceDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(items: List<PunchEvidenceEntity>)

    @Query("SELECT * FROM punch_evidence WHERE uploaded = 0 ORDER BY created_at ASC, frame_index ASC")
    suspend fun getPendingEvidence(): List<PunchEvidenceEntity>

    @Query("SELECT * FROM punch_evidence WHERE punch_id = :punchId AND uploaded = 0 ORDER BY frame_index ASC")
    suspend fun getPendingForPunch(punchId: String): List<PunchEvidenceEntity>

    @Query("SELECT COUNT(*) FROM punch_evidence WHERE uploaded = 0")
    suspend fun countPending(): Int

    @Query("SELECT COUNT(*) FROM punch_evidence WHERE uploaded = 0")
    fun observePendingCount(): Flow<Int>

    @Query("UPDATE punch_evidence SET uploaded = 1 WHERE punch_id = :punchId")
    suspend fun markPunchUploaded(punchId: String)

    @Query("SELECT * FROM punch_evidence")
    suspend fun getAll(): List<PunchEvidenceEntity>

    @Query("DELETE FROM punch_evidence")
    suspend fun clearAll()
}
