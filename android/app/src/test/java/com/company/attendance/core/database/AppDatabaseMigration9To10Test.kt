package com.company.attendance.core.database

import androidx.sqlite.db.SupportSQLiteDatabase
import io.mockk.mockk
import io.mockk.verify
import org.junit.Test

class AppDatabaseMigration9To10Test {

    @Test
    fun `migration 9 to 10 adds sync_error and sync_error_code columns`() {
        val db = mockk<SupportSQLiteDatabase>(relaxed = true)

        AppDatabase.MIGRATION_9_10.migrate(db)

        verify { db.execSQL("ALTER TABLE punches ADD COLUMN sync_error TEXT") }
        verify { db.execSQL("ALTER TABLE punches ADD COLUMN sync_error_code TEXT") }
    }
}
