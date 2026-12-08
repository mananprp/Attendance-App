package com.company.attendance.core.database

import androidx.sqlite.db.SupportSQLiteDatabase
import io.mockk.mockk
import io.mockk.verify
import org.junit.Test

class AppDatabaseMigration7To8Test {

    @Test
    fun `migration 7 to 8 adds stop photo columns and punch_evidence table with unique index`() {
        val db = mockk<SupportSQLiteDatabase>(relaxed = true)

        AppDatabase.MIGRATION_7_8.migrate(db)

        verify { db.execSQL("ALTER TABLE tracking_stops ADD COLUMN photo_path TEXT") }
        verify { db.execSQL("ALTER TABLE tracking_stops ADD COLUMN photo_uploaded INTEGER NOT NULL DEFAULT 0") }
        verify {
            db.execSQL(match { sql ->
                sql.contains("CREATE TABLE IF NOT EXISTS punch_evidence") &&
                    sql.contains("punch_id TEXT NOT NULL") &&
                    sql.contains("frame_index INTEGER NOT NULL") &&
                    sql.contains("file_path TEXT NOT NULL") &&
                    sql.contains("frame_score REAL") &&
                    sql.contains("uploaded INTEGER NOT NULL DEFAULT 0")
            })
        }
        verify {
            db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS index_punch_evidence_punch_frame ON punch_evidence(punch_id, frame_index)")
        }
    }
}
