-- ==============================================================================
-- Migration 009: Punch Evidence, Stop Photos, Retention Settings, Access Log
-- Target: Microsoft SQL Server (MSSQL)
-- Compatibility Notes:
--   * MySQL: replace IDENTITY(1,1) with AUTO_INCREMENT, NVARCHAR/VARCHAR,
--     DATETIME2 with DATETIME(6), GETUTCDATE() with UTC_TIMESTAMP(), and
--     IF OBJECT_ID(...) with CREATE TABLE IF NOT EXISTS.
--   * SQLite: replace IDENTITY(1,1) with INTEGER PRIMARY KEY AUTOINCREMENT,
--     DATETIME2 with TEXT/DATETIME, GETUTCDATE() with CURRENT_TIMESTAMP.
-- Safe to run multiple times (idempotent).
-- ==============================================================================

-- 1. Create [punch_evidence]
IF OBJECT_ID('[dbo].[punch_evidence]', 'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[punch_evidence] (
        [id]           INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [punch_id]     VARCHAR(36)       NOT NULL,
        [user_id]      VARCHAR(64)       NOT NULL,
        [frame_index]  INT               NOT NULL,
        [s3_key]       VARCHAR(512)      NOT NULL,
        [content_type] VARCHAR(64)       NOT NULL,
        [size_bytes]   INT               NOT NULL,
        [frame_score]  FLOAT             NULL,
        [created_at]   DATETIME2         NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT [UQ_punch_evidence_punch_frame] UNIQUE ([punch_id], [frame_index])
    );

    CREATE INDEX [IX_punch_evidence_created_at] ON [dbo].[punch_evidence] ([created_at]);
    CREATE INDEX [IX_punch_evidence_user_id] ON [dbo].[punch_evidence] ([user_id]);
END;

-- 2. Add stop photo columns to [tracking_stops]
IF NOT EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('[dbo].[tracking_stops]') AND name = 'photo_key'
)
BEGIN
    ALTER TABLE [dbo].[tracking_stops]
    ADD [photo_key] VARCHAR(512) NULL;
END;

IF NOT EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('[dbo].[tracking_stops]') AND name = 'photo_size'
)
BEGIN
    ALTER TABLE [dbo].[tracking_stops]
    ADD [photo_size] INT NULL;
END;

IF NOT EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('[dbo].[tracking_stops]') AND name = 'photo_uploaded_at'
)
BEGIN
    ALTER TABLE [dbo].[tracking_stops]
    ADD [photo_uploaded_at] DATETIME2 NULL;
END;

-- 3. Create [app_settings] and seed retention defaults
IF OBJECT_ID('[dbo].[app_settings]', 'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[app_settings] (
        [setting_key]   VARCHAR(64)  NOT NULL PRIMARY KEY,
        [setting_value] VARCHAR(255) NOT NULL,
        [updated_at]    DATETIME2    NOT NULL DEFAULT GETUTCDATE()
    );
END;

IF NOT EXISTS (SELECT 1 FROM [dbo].[app_settings] WHERE [setting_key] = 'evidence_retention_days')
BEGIN
    INSERT INTO [dbo].[app_settings] ([setting_key], [setting_value])
    VALUES ('evidence_retention_days', '30');
END;

IF NOT EXISTS (SELECT 1 FROM [dbo].[app_settings] WHERE [setting_key] = 'stop_photo_retention_days')
BEGIN
    INSERT INTO [dbo].[app_settings] ([setting_key], [setting_value])
    VALUES ('stop_photo_retention_days', '90');
END;

-- 4. Create [evidence_access_log]
IF OBJECT_ID('[dbo].[evidence_access_log]', 'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[evidence_access_log] (
        [id]            INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [admin_user_id] VARCHAR(64)       NOT NULL,
        [kind]          VARCHAR(32)       NOT NULL,
        [target_id]     VARCHAR(64)       NOT NULL,
        [viewed_at]     DATETIME2         NOT NULL DEFAULT GETUTCDATE()
    );

    CREATE INDEX [IX_evidence_access_log_target] ON [dbo].[evidence_access_log] ([kind], [target_id]);
END;
