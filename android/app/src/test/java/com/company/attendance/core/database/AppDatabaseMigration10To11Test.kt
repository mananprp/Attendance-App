package com.company.attendance.core.database

import androidx.sqlite.db.SupportSQLiteDatabase
import io.mockk.mockk
import io.mockk.verify
import org.junit.Test

class AppDatabaseMigration10To11Test {

    @Test
    fun `migration 10 to 11 adds status_date_local column to proxy_roster_cache`() {
        val db = mockk<SupportSQLiteDatabase>(relaxed = true)

        AppDatabase.MIGRATION_10_11.migrate(db)

        verify { db.execSQL("ALTER TABLE proxy_roster_cache ADD COLUMN status_date_local TEXT") }
    }
}
