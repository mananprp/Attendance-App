package com.company.attendance.core.di

import android.content.Context
import androidx.room.Room
import com.company.attendance.core.database.AppDatabase
import com.company.attendance.core.database.dao.AppConfigDao
import com.company.attendance.core.database.dao.DaySummaryDao
import com.company.attendance.core.database.dao.ProxyRosterDao
import com.company.attendance.core.database.dao.PunchDao
import com.company.attendance.core.database.dao.PunchEvidenceDao
import com.company.attendance.core.database.dao.TrackingDao
import com.company.attendance.core.database.dao.UserLocalDao
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object DatabaseModule {

    @Provides
    @Singleton
    fun provideAppDatabase(
        @ApplicationContext context: Context
    ): AppDatabase {
        return Room.databaseBuilder(
            context,
            AppDatabase::class.java,
            AppDatabase.DATABASE_NAME
        )
            .addMigrations(
                AppDatabase.MIGRATION_1_2,
                AppDatabase.MIGRATION_2_3,
                AppDatabase.MIGRATION_3_4,
                AppDatabase.MIGRATION_4_5,
                AppDatabase.MIGRATION_5_6,
                AppDatabase.MIGRATION_6_7,
                AppDatabase.MIGRATION_7_8,
                AppDatabase.MIGRATION_8_9,
                AppDatabase.MIGRATION_9_10,
                AppDatabase.MIGRATION_10_11,
                AppDatabase.MIGRATION_11_12,
                AppDatabase.MIGRATION_12_13
            )
            .build()
    }

    @Provides
    @Singleton
    fun provideUserLocalDao(database: AppDatabase): UserLocalDao {
        return database.userLocalDao()
    }

    @Provides
    @Singleton
    fun providePunchDao(database: AppDatabase): PunchDao {
        return database.punchDao()
    }

    @Provides
    @Singleton
    fun provideDaySummaryDao(database: AppDatabase): DaySummaryDao {
        return database.daySummaryDao()
    }

    @Provides
    @Singleton
    fun provideAppConfigDao(database: AppDatabase): AppConfigDao {
        return database.appConfigDao()
    }

    @Provides
    @Singleton
    fun provideTrackingDao(database: AppDatabase): TrackingDao {
        return database.trackingDao()
    }

    @Provides
    @Singleton
    fun providePunchEvidenceDao(database: AppDatabase): PunchEvidenceDao {
        return database.punchEvidenceDao()
    }

    @Provides
    @Singleton
    fun provideProxyRosterDao(database: AppDatabase): ProxyRosterDao {
        return database.proxyRosterDao()
    }
}
