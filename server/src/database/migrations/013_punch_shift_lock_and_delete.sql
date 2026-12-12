-- ==============================================================================
-- Migration 013: Punch Shift Snapshot, Soft Delete, Punch Rejections, punches.delete
-- Target: Microsoft SQL Server (MSSQL)
-- Safe to run multiple times (idempotent).
-- ==============================================================================

-- 1. Widen [shift_type] to VARCHAR(64) on [attendance_punches] and [attendance_days]
IF EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'shift_type' AND max_length < 64
)
BEGIN
    ALTER TABLE [dbo].[attendance_punches] ALTER COLUMN [shift_type] VARCHAR(64) NOT NULL;
END;

IF EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('[dbo].[attendance_days]') AND name = 'shift_type' AND max_length < 64
)
BEGIN
    ALTER TABLE [dbo].[attendance_days] ALTER COLUMN [shift_type] VARCHAR(64) NOT NULL;
END;

-- 2. Add shift & soft-delete columns to [attendance_punches]
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'shift_id')
    ALTER TABLE [dbo].[attendance_punches] ADD [shift_id] INT NULL;

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'shift_name')
    ALTER TABLE [dbo].[attendance_punches] ADD [shift_name] VARCHAR(64) NULL;

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'shift_date')
    ALTER TABLE [dbo].[attendance_punches] ADD [shift_date] VARCHAR(10) NULL;

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'deleted_at')
    ALTER TABLE [dbo].[attendance_punches] ADD [deleted_at] DATETIME NULL;

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'deleted_by')
    ALTER TABLE [dbo].[attendance_punches] ADD [deleted_by] VARCHAR(64) NULL;

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'delete_reason')
    ALTER TABLE [dbo].[attendance_punches] ADD [delete_reason] VARCHAR(256) NULL;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_attendance_punches_shift_lock' AND object_id = OBJECT_ID('[dbo].[attendance_punches]'))
BEGIN
    CREATE NONCLUSTERED INDEX [IX_attendance_punches_shift_lock]
        ON [dbo].[attendance_punches] ([site_code] ASC, [shift_id] ASC, [shift_date] ASC, [type] ASC, [deleted_at] ASC);
END;

-- 3. Add [shift_id] to [attendance_days]
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('[dbo].[attendance_days]') AND name = 'shift_id')
    ALTER TABLE [dbo].[attendance_days] ADD [shift_id] INT NULL;

-- 4. Create [punch_rejections] table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'punch_rejections' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
    CREATE TABLE [dbo].[punch_rejections] (
        [id] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [punch_uuid] VARCHAR(36) NOT NULL,
        [user_id] VARCHAR(64) NOT NULL,
        [site_code] VARCHAR(64) NULL,
        [shift_id] INT NULL,
        [shift_name] VARCHAR(64) NULL,
        [shift_date] VARCHAR(10) NULL,
        [type] VARCHAR(8) NOT NULL,
        [method] VARCHAR(16) NOT NULL CONSTRAINT [DF_punch_rejections_method] DEFAULT 'SELF',
        [marked_by_user_id] VARCHAR(64) NULL,
        [rejection_code] VARCHAR(64) NOT NULL,
        [rejection_reason] VARCHAR(512) NOT NULL,
        [punch_time_utc] DATETIME NOT NULL,
        [created_at] DATETIME NOT NULL CONSTRAINT [DF_punch_rejections_created_at] DEFAULT GETUTCDATE()
    );

    CREATE NONCLUSTERED INDEX [IX_punch_rejections_site_date]
        ON [dbo].[punch_rejections] ([site_code] ASC, [shift_date] ASC);

    CREATE NONCLUSTERED INDEX [IX_punch_rejections_user_date]
        ON [dbo].[punch_rejections] ([user_id] ASC, [shift_date] ASC);
END;

-- 5. Seed [punches.delete] permission for SUPERVISOR, ADMIN, SUPER_ADMIN
DECLARE @SupervisorId INT = (SELECT [id] FROM [dbo].[roles] WHERE [name] = 'SUPERVISOR');
DECLARE @AdminId INT = (SELECT [id] FROM [dbo].[roles] WHERE [name] = 'ADMIN');
DECLARE @SuperAdminId INT = (SELECT [id] FROM [dbo].[roles] WHERE [name] = 'SUPER_ADMIN');

IF @SupervisorId IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM [dbo].[role_permissions] WHERE [role_id] = @SupervisorId AND [permission] = 'punches.delete')
    INSERT INTO [dbo].[role_permissions] ([role_id], [permission]) VALUES (@SupervisorId, 'punches.delete');

IF @AdminId IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM [dbo].[role_permissions] WHERE [role_id] = @AdminId AND [permission] = 'punches.delete')
    INSERT INTO [dbo].[role_permissions] ([role_id], [permission]) VALUES (@AdminId, 'punches.delete');

IF @SuperAdminId IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM [dbo].[role_permissions] WHERE [role_id] = @SuperAdminId AND [permission] = 'punches.delete')
    INSERT INTO [dbo].[role_permissions] ([role_id], [permission]) VALUES (@SuperAdminId, 'punches.delete');
