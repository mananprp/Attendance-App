package com.company.attendance.core.database

import androidx.sqlite.db.SupportSQLiteDatabase
import io.mockk.mockk
import io.mockk.verify
import org.junit.Assert.assertEquals
import org.junit.Test

class Migration6To7Test {

    @Test
    fun `migration 6 to 7 executes expected alter table statements`() {
        val db = mockk<SupportSQLiteDatabase>(relaxed = true)

        assertEquals(6, AppDatabase.MIGRATION_6_7.startVersion)
        assertEquals(7, AppDatabase.MIGRATION_6_7.endVersion)

        AppDatabase.MIGRATION_6_7.migrate(db)

        verify { db.execSQL("ALTER TABLE punches ADD COLUMN frame_scores TEXT") }
        verify { db.execSQL("ALTER TABLE punches ADD COLUMN match_score_raw REAL") }
        verify { db.execSQL("ALTER TABLE app_config ADD COLUMN min_frames_passing INTEGER NOT NULL DEFAULT 2") }
        verify { db.execSQL("ALTER TABLE app_config ADD COLUMN max_failed_attempts INTEGER NOT NULL DEFAULT 3") }
        verify { db.execSQL("ALTER TABLE app_config ADD COLUMN cooldown_seconds INTEGER NOT NULL DEFAULT 60") }
    }
}
