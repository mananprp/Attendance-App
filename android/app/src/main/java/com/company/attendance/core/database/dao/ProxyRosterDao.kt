package com.company.attendance.core.database.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import com.company.attendance.core.database.entity.ProxyRosterEmployeeEntity
import kotlinx.coroutines.flow.Flow

@Dao
interface ProxyRosterDao {
    @Query("SELECT * FROM proxy_roster_cache WHERE site_code = :siteCode ORDER BY display_name ASC")
    fun observeRosterForSite(siteCode: String): Flow<List<ProxyRosterEmployeeEntity>>

    @Query("SELECT * FROM proxy_roster_cache WHERE site_code = :siteCode ORDER BY display_name ASC")
    suspend fun getRosterForSite(siteCode: String): List<ProxyRosterEmployeeEntity>

    @Query("SELECT * FROM proxy_roster_cache WHERE user_id = :userId")
    suspend fun getEmployee(userId: String): ProxyRosterEmployeeEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(employee: ProxyRosterEmployeeEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(employees: List<ProxyRosterEmployeeEntity>)

    @Query("UPDATE proxy_roster_cache SET in_time_utc = CASE WHEN status_date_local = :statusDateLocal THEN COALESCE(:inTimeUtc, in_time_utc) ELSE :inTimeUtc END, out_time_utc = CASE WHEN status_date_local = :statusDateLocal THEN COALESCE(:outTimeUtc, out_time_utc) ELSE :outTimeUtc END, status_date_local = :statusDateLocal, updated_at = :updatedAt WHERE user_id = :userId")
    suspend fun updateTodayStatus(userId: String, statusDateLocal: String, inTimeUtc: String?, outTimeUtc: String?, updatedAt: Long = System.currentTimeMillis())

    @Query("UPDATE proxy_roster_cache SET last_accessed_at = :accessedAt WHERE user_id = :userId")
    suspend fun touchAccess(userId: String, accessedAt: Long = System.currentTimeMillis())

    @Query("SELECT * FROM proxy_roster_cache ORDER BY last_accessed_at ASC")
    suspend fun getAllOldestFirst(): List<ProxyRosterEmployeeEntity>

    @Query("DELETE FROM proxy_roster_cache WHERE user_id IN (:userIds)")
    suspend fun deleteByUserIds(userIds: List<String>)

    @Query("DELETE FROM proxy_roster_cache WHERE site_code NOT IN (:activeSiteCodes)")
    suspend fun deleteOutsideSites(activeSiteCodes: List<String>)

    @Query("DELETE FROM proxy_roster_cache")
    suspend fun clearAll()
}
