-- ==============================================================================
-- Migration 012: Site Shifts, Shift Manpower, Site Supervisors, Role Manpower Flag
-- Target: Microsoft SQL Server (MSSQL)
-- Description:
--   1. Adds [counts_towards_manpower] to [roles] (1 for EMPLOYEE, 0 for SUPERVISOR/ADMIN/SUPER_ADMIN).
--   2. Creates [site_shifts], [shift_manpower], and [site_supervisors] tables.
--   3. Seeds [shifts.manage] (SUPER_ADMIN) and [manpower.manage] (SUPERVISOR, SUPER_ADMIN) permissions.
-- Safe to run multiple times (idempotent).
--
-- MySQL notes:
--   Replace INT IDENTITY(1,1) with INT AUTO_INCREMENT, BIT with TINYINT(1),
--   GETUTCDATE() with UTC_TIMESTAMP().
-- SQLite notes:
--   Use INTEGER PRIMARY KEY AUTOINCREMENT, INTEGER DEFAULT 0/1 for booleans,
--   and TEXT DEFAULT (datetime('now')) for timestamps.
-- ==============================================================================

-- 1. Add [counts_towards_manpower] to [roles]
IF NOT EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('[dbo].[roles]') AND name = 'counts_towards_manpower'
)
BEGIN
    ALTER TABLE [dbo].[roles]
        ADD [counts_towards_manpower] BIT NOT NULL
        CONSTRAINT [DF_roles_counts_towards_manpower] DEFAULT 1;
END;

-- Set defaults for system roles (only if column was just added or ensuring system role baseline)
UPDATE [dbo].[roles]
SET [counts_towards_manpower] = 0
WHERE [name] IN ('SUPERVISOR', 'ADMIN', 'SUPER_ADMIN')
  AND [counts_towards_manpower] <> 0;

UPDATE [dbo].[roles]
SET [counts_towards_manpower] = 1
WHERE [name] = 'EMPLOYEE'
  AND [counts_towards_manpower] <> 1;

-- 2. Create [site_shifts] table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'site_shifts' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
    CREATE TABLE [dbo].[site_shifts] (
        [id] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [site_code] VARCHAR(64) NOT NULL,
        [name] VARCHAR(64) NOT NULL,
        [start_time] VARCHAR(5) NOT NULL,
        [end_time] VARCHAR(5) NOT NULL,
        [crosses_midnight] BIT NOT NULL CONSTRAINT [DF_site_shifts_crosses_midnight] DEFAULT 0,
        [duty_minutes] INT NOT NULL,
        [ot_enabled] BIT NOT NULL CONSTRAINT [DF_site_shifts_ot_enabled] DEFAULT 1,
        [ot_after_minutes] INT NOT NULL CONSTRAINT [DF_site_shifts_ot_after_minutes] DEFAULT 480,
        [early_entry_minutes] INT NOT NULL CONSTRAINT [DF_site_shifts_early_entry_minutes] DEFAULT 60,
        [late_entry_minutes] INT NOT NULL CONSTRAINT [DF_site_shifts_late_entry_minutes] DEFAULT 120,
        [checkout_grace_minutes] INT NOT NULL CONSTRAINT [DF_site_shifts_checkout_grace_minutes] DEFAULT 360,
        [is_active] BIT NOT NULL CONSTRAINT [DF_site_shifts_is_active] DEFAULT 1,
        [created_at] DATETIME NOT NULL CONSTRAINT [DF_site_shifts_created_at] DEFAULT GETUTCDATE(),
        [updated_at] DATETIME NOT NULL CONSTRAINT [DF_site_shifts_updated_at] DEFAULT GETUTCDATE(),
        CONSTRAINT [UQ_site_shifts_site_name] UNIQUE ([site_code], [name])
    );

    CREATE NONCLUSTERED INDEX [IX_site_shifts_site_code]
        ON [dbo].[site_shifts] ([site_code] ASC);
END;

-- 3. Create [shift_manpower] table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'shift_manpower' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
    CREATE TABLE [dbo].[shift_manpower] (
        [id] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [shift_id] INT NOT NULL,
        [effective_from] VARCHAR(10) NOT NULL,
        [approved_count] INT NOT NULL,
        [required_count] INT NOT NULL,
        [updated_by] VARCHAR(64) NULL,
        [updated_at] DATETIME NOT NULL CONSTRAINT [DF_shift_manpower_updated_at] DEFAULT GETUTCDATE(),
        CONSTRAINT [FK_shift_manpower_shift] FOREIGN KEY ([shift_id])
            REFERENCES [dbo].[site_shifts] ([id]) ON DELETE CASCADE
    );

    CREATE NONCLUSTERED INDEX [IX_shift_manpower_lookup]
        ON [dbo].[shift_manpower] ([shift_id] ASC, [effective_from] DESC, [id] DESC);
END;

-- 4. Create [site_supervisors] table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'site_supervisors' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
    CREATE TABLE [dbo].[site_supervisors] (
        [site_code] VARCHAR(64) NOT NULL,
        [user_id] VARCHAR(64) NOT NULL,
        [assigned_by] VARCHAR(64) NULL,
        [created_at] DATETIME NOT NULL CONSTRAINT [DF_site_supervisors_created_at] DEFAULT GETUTCDATE(),
        CONSTRAINT [PK_site_supervisors] PRIMARY KEY ([site_code], [user_id])
    );

    CREATE NONCLUSTERED INDEX [IX_site_supervisors_user_id]
        ON [dbo].[site_supervisors] ([user_id] ASC);
END;

-- 5. Seed new permissions: shifts.manage (SUPER_ADMIN) and manpower.manage (SUPERVISOR, SUPER_ADMIN)
DECLARE @SupervisorId INT = (SELECT [id] FROM [dbo].[roles] WHERE [name] = 'SUPERVISOR');
DECLARE @SuperAdminId INT = (SELECT [id] FROM [dbo].[roles] WHERE [name] = 'SUPER_ADMIN');

IF @SupervisorId IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM [dbo].[role_permissions] WHERE [role_id] = @SupervisorId AND [permission] = 'manpower.manage')
BEGIN
    INSERT INTO [dbo].[role_permissions] ([role_id], [permission]) VALUES (@SupervisorId, 'manpower.manage');
END;

IF @SuperAdminId IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM [dbo].[role_permissions] WHERE [role_id] = @SuperAdminId AND [permission] = 'shifts.manage')
BEGIN
    INSERT INTO [dbo].[role_permissions] ([role_id], [permission]) VALUES (@SuperAdminId, 'shifts.manage');
END;

IF @SuperAdminId IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM [dbo].[role_permissions] WHERE [role_id] = @SuperAdminId AND [permission] = 'manpower.manage')
BEGIN
    INSERT INTO [dbo].[role_permissions] ([role_id], [permission]) VALUES (@SuperAdminId, 'manpower.manage');
END;
