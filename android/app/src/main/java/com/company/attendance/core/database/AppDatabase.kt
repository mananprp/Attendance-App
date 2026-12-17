package com.company.attendance.core.database

import androidx.room.Database
import androidx.room.RoomDatabase
import com.company.attendance.core.database.dao.AppConfigDao
import com.company.attendance.core.database.dao.DaySummaryDao
import com.company.attendance.core.database.dao.ProxyRosterDao
import com.company.attendance.core.database.dao.PunchDao
import com.company.attendance.core.database.dao.PunchEvidenceDao
import com.company.attendance.core.database.dao.TrackingDao
import com.company.attendance.core.database.dao.UserLocalDao
import com.company.attendance.core.database.entity.AppConfigEntity
import com.company.attendance.core.database.entity.DaySummaryEntity
import com.company.attendance.core.database.entity.ProxyRosterEmployeeEntity
import com.company.attendance.core.database.entity.PunchEntity
import com.company.attendance.core.database.entity.PunchEvidenceEntity
import com.company.attendance.core.database.entity.TrackingPointEntity
import com.company.attendance.core.database.entity.TrackingSessionEntity
import com.company.attendance.core.database.entity.TrackingStopEntity
import com.company.attendance.core.database.entity.UserLocalEntity

import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

@Database(
    entities = [
        UserLocalEntity::class,
        PunchEntity::class,
        DaySummaryEntity::class,
        AppConfigEntity::class,
        TrackingSessionEntity::class,
        TrackingPointEntity::class,
        TrackingStopEntity::class,
        PunchEvidenceEntity::class,
        ProxyRosterEmployeeEntity::class
    ],
    version = 13,
    exportSchema = false
)
abstract class AppDatabase : RoomDatabase() {
    abstract fun userLocalDao(): UserLocalDao
    abstract fun punchDao(): PunchDao
    abstract fun daySummaryDao(): DaySummaryDao
    abstract fun appConfigDao(): AppConfigDao
    abstract fun trackingDao(): TrackingDao
    abstract fun punchEvidenceDao(): PunchEvidenceDao
    abstract fun proxyRosterDao(): ProxyRosterDao

    companion object {
        const val DATABASE_NAME = "attendance_app.db"

        val MIGRATION_1_2 = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE punches ADD COLUMN location_type TEXT NOT NULL DEFAULT 'OFFICE'")
                db.execSQL("ALTER TABLE day_summary ADD COLUMN anchor_lat REAL")
                db.execSQL("ALTER TABLE day_summary ADD COLUMN anchor_lng REAL")
                db.execSQL("ALTER TABLE day_summary ADD COLUMN location_type TEXT NOT NULL DEFAULT 'OFFICE'")
            }
        }

        val MIGRATION_2_3 = object : Migration(2, 3) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE punches ADD COLUMN shift_type TEXT NOT NULL DEFAULT 'GENERAL'")
                db.execSQL("ALTER TABLE day_summary ADD COLUMN shift_type TEXT NOT NULL DEFAULT 'GENERAL'")
            }
        }

        val MIGRATION_3_4 = object : Migration(3, 4) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("""
                    CREATE TABLE IF NOT EXISTS tracking_sessions (
                        session_id TEXT PRIMARY KEY NOT NULL,
                        start_time_utc INTEGER NOT NULL,
                        end_time_utc INTEGER,
                        total_distance_m REAL NOT NULL DEFAULT 0,
                        status TEXT NOT NULL DEFAULT 'ACTIVE',
                        is_synced INTEGER NOT NULL DEFAULT 0
                    )
                """.trimIndent())

                db.execSQL("""
                    CREATE TABLE IF NOT EXISTS tracking_points (
                        id TEXT PRIMARY KEY NOT NULL,
                        session_id TEXT NOT NULL,
                        latitude REAL NOT NULL,
                        longitude REAL NOT NULL,
                        accuracy_m REAL,
                        timestamp_utc INTEGER NOT NULL,
                        is_paused_gap INTEGER NOT NULL DEFAULT 0
                    )
                """.trimIndent())
                db.execSQL("CREATE INDEX IF NOT EXISTS index_tracking_points_session_time ON tracking_points(session_id, timestamp_utc)")

                db.execSQL("""
                    CREATE TABLE IF NOT EXISTS tracking_stops (
                        id TEXT PRIMARY KEY NOT NULL,
                        session_id TEXT NOT NULL,
                        latitude REAL NOT NULL,
                        longitude REAL NOT NULL,
                        stop_name TEXT,
                        arrived_at_utc INTEGER NOT NULL
                    )
                """.trimIndent())
                db.execSQL("CREATE INDEX IF NOT EXISTS index_tracking_stops_session_time ON tracking_stops(session_id, arrived_at_utc)")
            }
        }

        val MIGRATION_4_5 = object : Migration(4, 5) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE app_config ADD COLUMN assigned_sites_json TEXT NOT NULL DEFAULT '[]'")
            }
        }

        val MIGRATION_5_6 = object : Migration(5, 6) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE user_local ADD COLUMN owner_user_id TEXT")
                db.execSQL("ALTER TABLE user_local ADD COLUMN photo_version INTEGER")
                db.execSQL("ALTER TABLE user_local ADD COLUMN photo_hash TEXT")
                db.execSQL("UPDATE user_local SET reference_embedding = NULL")
                db.execSQL("ALTER TABLE punches ADD COLUMN ref_user_id TEXT")
                db.execSQL("ALTER TABLE punches ADD COLUMN ref_photo_hash TEXT")
                db.execSQL("ALTER TABLE punches ADD COLUMN ref_photo_version INTEGER")
            }
        }

        val MIGRATION_6_7 = object : Migration(6, 7) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE punches ADD COLUMN frame_scores TEXT")
                db.execSQL("ALTER TABLE punches ADD COLUMN match_score_raw REAL")
                db.execSQL("ALTER TABLE app_config ADD COLUMN min_frames_passing INTEGER NOT NULL DEFAULT 2")
                db.execSQL("ALTER TABLE app_config ADD COLUMN max_failed_attempts INTEGER NOT NULL DEFAULT 3")
                db.execSQL("ALTER TABLE app_config ADD COLUMN cooldown_seconds INTEGER NOT NULL DEFAULT 60")
            }
        }

        val MIGRATION_7_8 = object : Migration(7, 8) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE tracking_stops ADD COLUMN photo_path TEXT")
                db.execSQL("ALTER TABLE tracking_stops ADD COLUMN photo_uploaded INTEGER NOT NULL DEFAULT 0")
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS punch_evidence (
                        id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
                        punch_id TEXT NOT NULL,
                        frame_index INTEGER NOT NULL,
                        file_path TEXT NOT NULL,
                        frame_score REAL,
                        uploaded INTEGER NOT NULL DEFAULT 0,
                        created_at INTEGER NOT NULL
                    )
                    """.trimIndent()
                )
                db.execSQL(
                    "CREATE UNIQUE INDEX IF NOT EXISTS index_punch_evidence_punch_frame ON punch_evidence(punch_id, frame_index)"
                )
            }
        }

        val MIGRATION_8_9 = object : Migration(8, 9) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE punches ADD COLUMN method TEXT NOT NULL DEFAULT 'SELF'")
                db.execSQL("ALTER TABLE punches ADD COLUMN marked_by_user_id TEXT")
                db.execSQL("ALTER TABLE punches ADD COLUMN site_code TEXT")
                db.execSQL("ALTER TABLE punches ADD COLUMN marker_distance_m REAL")
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS proxy_roster_cache (
                        user_id TEXT PRIMARY KEY NOT NULL,
                        display_name TEXT NOT NULL,
                        site_code TEXT NOT NULL,
                        has_photo INTEGER NOT NULL DEFAULT 0,
                        photo_hash TEXT,
                        photo_version INTEGER,
                        embedding BLOB,
                        photo_path TEXT,
                        in_time_utc TEXT,
                        out_time_utc TEXT,
                        last_accessed_at INTEGER NOT NULL,
                        updated_at INTEGER NOT NULL
                    )
                    """.trimIndent()
                )
                db.execSQL(
                    "CREATE INDEX IF NOT EXISTS index_proxy_roster_site ON proxy_roster_cache(site_code)"
                )
            }
        }

        val MIGRATION_9_10 = object : Migration(9, 10) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE punches ADD COLUMN sync_error TEXT")
                db.execSQL("ALTER TABLE punches ADD COLUMN sync_error_code TEXT")
            }
        }

        val MIGRATION_10_11 = object : Migration(10, 11) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE proxy_roster_cache ADD COLUMN status_date_local TEXT")
            }
        }

        val MIGRATION_11_12 = object : Migration(11, 12) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE app_config ADD COLUMN shifts_json TEXT NOT NULL DEFAULT '[]'")
                db.execSQL("ALTER TABLE punches ADD COLUMN shift_id INTEGER")
                db.execSQL("ALTER TABLE punches ADD COLUMN shift_name TEXT")
                db.execSQL("ALTER TABLE punches ADD COLUMN shift_date TEXT")
                db.execSQL("ALTER TABLE day_summary ADD COLUMN shift_id INTEGER")
                db.execSQL("ALTER TABLE day_summary ADD COLUMN shift_name TEXT")
                db.execSQL("ALTER TABLE proxy_roster_cache ADD COLUMN in_punch_uuid TEXT")
            }
        }

        val MIGRATION_12_13 = object : Migration(12, 13) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE user_local ADD COLUMN embedding_model_version TEXT")
                db.execSQL("UPDATE user_local SET reference_embedding = NULL")
                db.execSQL("ALTER TABLE proxy_roster_cache ADD COLUMN embedding_model_version TEXT")
                db.execSQL("UPDATE proxy_roster_cache SET embedding = NULL")
            }
        }
    }
}
