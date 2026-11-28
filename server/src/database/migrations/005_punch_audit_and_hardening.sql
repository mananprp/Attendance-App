-- ==============================================================================
-- Migration 005: Punch Audit & Hardening Fields
-- Description: Adds audit columns and review flags to [attendance_punches] table.
-- ==============================================================================

-- 1. MSSQL syntax
IF NOT EXISTS (
    SELECT * FROM sys.columns 
    WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'frame_scores'
)
BEGIN
    ALTER TABLE [dbo].[attendance_punches] ADD [frame_scores] VARCHAR(256) NULL;
END;

IF NOT EXISTS (
    SELECT * FROM sys.columns 
    WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'app_version'
)
BEGIN
    ALTER TABLE [dbo].[attendance_punches] ADD [app_version] VARCHAR(32) NULL;
END;

IF NOT EXISTS (
    SELECT * FROM sys.columns 
    WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'ref_user_id'
)
BEGIN
    ALTER TABLE [dbo].[attendance_punches] ADD [ref_user_id] VARCHAR(64) NULL;
END;

IF NOT EXISTS (
    SELECT * FROM sys.columns 
    WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'ref_photo_hash'
)
BEGIN
    ALTER TABLE [dbo].[attendance_punches] ADD [ref_photo_hash] VARCHAR(128) NULL;
END;

IF NOT EXISTS (
    SELECT * FROM sys.columns 
    WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'ref_photo_version'
)
BEGIN
    ALTER TABLE [dbo].[attendance_punches] ADD [ref_photo_version] INT NULL;
END;

IF NOT EXISTS (
    SELECT * FROM sys.columns 
    WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'review_flags'
)
BEGIN
    ALTER TABLE [dbo].[attendance_punches] ADD [review_flags] VARCHAR(256) NULL;
END;

-- 2. MySQL syntax (reference)
-- ALTER TABLE `attendance_punches` ADD COLUMN `frame_scores` VARCHAR(256) NULL;
-- ALTER TABLE `attendance_punches` ADD COLUMN `app_version` VARCHAR(32) NULL;
-- ALTER TABLE `attendance_punches` ADD COLUMN `ref_user_id` VARCHAR(64) NULL;
-- ALTER TABLE `attendance_punches` ADD COLUMN `ref_photo_hash` VARCHAR(128) NULL;
-- ALTER TABLE `attendance_punches` ADD COLUMN `ref_photo_version` INT NULL;
-- ALTER TABLE `attendance_punches` ADD COLUMN `review_flags` VARCHAR(256) NULL;
