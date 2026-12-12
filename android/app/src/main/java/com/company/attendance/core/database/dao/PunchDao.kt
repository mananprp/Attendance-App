package com.company.attendance.core.database.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import com.company.attendance.core.database.entity.PunchEntity
import kotlinx.coroutines.flow.Flow

@Dao
interface PunchDao {
    @Query("SELECT * FROM punches WHERE punch_uuid = :punchUuid")
    suspend fun getPunch(punchUuid: String): PunchEntity?

    @Query("SELECT * FROM punches WHERE user_id = :userId AND date_local = :dateLocal AND method = 'SELF' ORDER BY punch_time_utc ASC")
    fun getPunchesForDate(userId: String, dateLocal: String): Flow<List<PunchEntity>>

    @Query("SELECT * FROM punches WHERE user_id = :userId AND date_local = :dateLocal AND method = 'SELF' ORDER BY punch_time_utc ASC")
    suspend fun getPunchesForDateDirect(userId: String, dateLocal: String): List<PunchEntity>

    @Query("SELECT * FROM punches WHERE user_id = :userId AND method = 'SELF' AND (sync_status = 'PENDING' OR sync_status = 'FAILED') ORDER BY created_at ASC")
    suspend fun getPendingPunches(userId: String): List<PunchEntity>

    @Query("SELECT * FROM punches WHERE method = 'SELF' AND (sync_status = 'PENDING' OR sync_status = 'FAILED') ORDER BY created_at ASC")
    suspend fun getAllPendingPunches(): List<PunchEntity>

    @Query("SELECT * FROM punches WHERE method = 'SUPERVISOR' AND (sync_status = 'PENDING' OR (sync_status = 'FAILED' AND sync_attempts < 5)) ORDER BY created_at ASC")
    suspend fun getPendingProxyPunches(): List<PunchEntity>

    @Query("SELECT * FROM punches WHERE method = 'SUPERVISOR' AND date_local = :dateLocal AND (sync_status = 'PENDING' OR sync_status = 'FAILED') ORDER BY punch_time_utc ASC")
    fun observeTodayPendingProxyPunches(dateLocal: String): Flow<List<PunchEntity>>

    @Query("SELECT * FROM punches WHERE method = 'SUPERVISOR' AND sync_status = 'REJECTED' ORDER BY created_at DESC")
    fun observeRejectedProxyPunches(): Flow<List<PunchEntity>>

    @Query("SELECT * FROM punches WHERE method = 'SUPERVISOR' AND sync_status = 'REJECTED' ORDER BY created_at DESC")
    suspend fun getRejectedProxyPunchesDirect(): List<PunchEntity>

    @Query("SELECT * FROM punches WHERE method = 'SUPERVISOR' AND sync_status = 'FAILED' AND sync_attempts >= 5 ORDER BY created_at DESC")
    fun observeCappedFailedProxyPunches(): Flow<List<PunchEntity>>

    @Query("SELECT COUNT(*) FROM punches WHERE sync_status = 'PENDING' OR sync_status = 'FAILED'")
    suspend fun countAllPendingIncludingProxy(): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertPunch(punch: PunchEntity)

    @Query("UPDATE punches SET sync_status = :status, sync_attempts = :attempts WHERE punch_uuid = :punchUuid")
    suspend fun updateSyncStatus(punchUuid: String, status: String, attempts: Int)

    @Query("UPDATE punches SET sync_status = :status, sync_attempts = :attempts, sync_error = :error, sync_error_code = :errorCode WHERE punch_uuid = :punchUuid")
    suspend fun updateSyncFailure(punchUuid: String, status: String, attempts: Int, error: String?, errorCode: String?)

    @Query("UPDATE punches SET sync_status = 'PENDING', sync_attempts = 0, sync_error = NULL, sync_error_code = NULL WHERE punch_uuid = :punchUuid")
    suspend fun resetProxyRetry(punchUuid: String)

    @Query("DELETE FROM punches WHERE punch_uuid = :punchUuid")
    suspend fun deletePunch(punchUuid: String)

    @Query("UPDATE punches SET sync_status = 'SYNCED' WHERE punch_uuid IN (:punchUuids)")
    suspend fun markPunchesSynced(punchUuids: List<String>)

    @Query("UPDATE punches SET sync_status = 'REJECTED', sync_error_code = :code, sync_error = :reason WHERE punch_uuid = :punchUuid")
    suspend fun markPunchRejected(punchUuid: String, code: String?, reason: String?)

    @Query("UPDATE punches SET shift_id = :shiftId, shift_name = :shiftName, shift_date = :shiftDate WHERE punch_uuid = :punchUuid")
    suspend fun updatePunchShiftInfo(punchUuid: String, shiftId: Int?, shiftName: String?, shiftDate: String?)

    @Query("DELETE FROM punches WHERE user_id = :userId AND date_local = :dateLocal AND method = 'SELF' AND sync_status = 'SYNCED'")
    suspend fun deleteSyncedSelfPunchesForDate(userId: String, dateLocal: String)

    @Query("DELETE FROM punches WHERE user_id = :userId")
    suspend fun clearUserPunches(userId: String)

    @Query("DELETE FROM punches")
    suspend fun clearAll()
}
