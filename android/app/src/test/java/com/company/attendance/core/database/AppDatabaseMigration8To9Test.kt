package com.company.attendance.core.database

import androidx.sqlite.db.SupportSQLiteDatabase
import io.mockk.mockk
import io.mockk.verify
import org.junit.Test

class AppDatabaseMigration8To9Test {

    @Test
    fun `migration 8 to 9 adds proxy columns and creates proxy_roster_cache table`() {
        val db = mockk<SupportSQLiteDatabase>(relaxed = true)

        AppDatabase.MIGRATION_8_9.migrate(db)

        verify { db.execSQL("ALTER TABLE punches ADD COLUMN method TEXT NOT NULL DEFAULT 'SELF'") }
        verify { db.execSQL("ALTER TABLE punches ADD COLUMN marked_by_user_id TEXT") }
        verify { db.execSQL("ALTER TABLE punches ADD COLUMN site_code TEXT") }
        verify { db.execSQL("ALTER TABLE punches ADD COLUMN marker_distance_m REAL") }
        verify {
            db.execSQL(match<String> { sql ->
                sql.contains("CREATE TABLE IF NOT EXISTS proxy_roster_cache") &&
                    sql.contains("user_id TEXT PRIMARY KEY NOT NULL") &&
                    sql.contains("embedding BLOB") &&
                    sql.contains("photo_path TEXT")
            })
        }
        verify {
            db.execSQL("CREATE INDEX IF NOT EXISTS index_proxy_roster_site ON proxy_roster_cache(site_code)")
        }
    }
}
