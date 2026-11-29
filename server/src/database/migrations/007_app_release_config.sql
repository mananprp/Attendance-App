-- ==============================================================================
-- Migration: In-App Update / Release Metadata
-- Target: Microsoft SQL Server (MSSQL)
-- Description:
--   Adds [latest_version_code], [latest_version_name], [apk_download_url],
--   and [release_notes] columns to [office_config] so admins can publish
--   Android APK update metadata from the Admin UI without editing .env.
-- Safe to run multiple times (idempotent).
-- ==============================================================================

IF NOT EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('[dbo].[office_config]') AND name = 'latest_version_code'
)
BEGIN
    ALTER TABLE [dbo].[office_config]
    ADD [latest_version_code] INT NULL;
END;

IF NOT EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('[dbo].[office_config]') AND name = 'latest_version_name'
)
BEGIN
    ALTER TABLE [dbo].[office_config]
    ADD [latest_version_name] VARCHAR(32) NULL;
END;

IF NOT EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('[dbo].[office_config]') AND name = 'apk_download_url'
)
BEGIN
    ALTER TABLE [dbo].[office_config]
    ADD [apk_download_url] VARCHAR(512) NULL;
END;

IF NOT EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('[dbo].[office_config]') AND name = 'release_notes'
)
BEGIN
    ALTER TABLE [dbo].[office_config]
    ADD [release_notes] VARCHAR(1000) NULL;
END;
