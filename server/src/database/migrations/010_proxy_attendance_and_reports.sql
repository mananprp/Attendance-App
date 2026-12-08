-- ==============================================================================
-- Migration 010: Supervisor Proxy Attendance, Site Snapshots, and Scoping
-- Target: Microsoft SQL Server (MSSQL)
-- Compatibility Notes:
--   * MySQL: replace IDENTITY(1,1) with AUTO_INCREMENT, DATETIME2 with DATETIME(6),
--     GETUTCDATE() with UTC_TIMESTAMP(), and IF OBJECT_ID(...) with
--     CREATE TABLE IF NOT EXISTS.
--   * SQLite: replace IDENTITY(1,1) with INTEGER PRIMARY KEY AUTOINCREMENT,
--     DATETIME2 with TEXT/DATETIME, GETUTCDATE() with CURRENT_TIMESTAMP.
-- Safe to run multiple times (idempotent).
-- ==============================================================================

-- 1. Extend [attendance_punches] with site snapshot & proxy marker fields
IF NOT EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'site_code'
)
BEGIN
    ALTER TABLE [dbo].[attendance_punches]
    ADD [site_code] VARCHAR(64) NULL;
END;

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'IX_attendance_punches_site_date'
)
BEGIN
    CREATE INDEX [IX_attendance_punches_site_date]
    ON [dbo].[attendance_punches] ([site_code], [date_local]);
END;

IF NOT EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'method'
)
BEGIN
    ALTER TABLE [dbo].[attendance_punches]
    ADD [method] VARCHAR(16) NOT NULL CONSTRAINT [DF_attendance_punches_method] DEFAULT 'SELF';
END;

IF NOT EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'marked_by_user_id'
)
BEGIN
    ALTER TABLE [dbo].[attendance_punches]
    ADD [marked_by_user_id] VARCHAR(64) NULL;
END;

IF NOT EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'marker_latitude'
)
BEGIN
    ALTER TABLE [dbo].[attendance_punches]
    ADD [marker_latitude] DECIMAL(10, 7) NULL;
END;

IF NOT EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'marker_longitude'
)
BEGIN
    ALTER TABLE [dbo].[attendance_punches]
    ADD [marker_longitude] DECIMAL(10, 7) NULL;
END;

IF NOT EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('[dbo].[attendance_punches]') AND name = 'marker_distance_m'
)
BEGIN
    ALTER TABLE [dbo].[attendance_punches]
    ADD [marker_distance_m] DECIMAL(8, 2) NULL;
END;

-- 2. Extend [attendance_days] with [site_code] snapshot
IF NOT EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('[dbo].[attendance_days]') AND name = 'site_code'
)
BEGIN
    ALTER TABLE [dbo].[attendance_days]
    ADD [site_code] VARCHAR(64) NULL;
END;

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE object_id = OBJECT_ID('[dbo].[attendance_days]') AND name = 'IX_attendance_days_site_date'
)
BEGIN
    CREATE INDEX [IX_attendance_days_site_date]
    ON [dbo].[attendance_days] ([site_code], [date]);
END;

-- 3. Create [site_daily_snapshots]
IF OBJECT_ID('[dbo].[site_daily_snapshots]', 'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[site_daily_snapshots] (
        [id]                INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [date]              VARCHAR(10)       NOT NULL,
        [site_code]         VARCHAR(64)       NOT NULL,
        [required_manpower] INT               NULL,
        [assigned_count]    INT               NOT NULL DEFAULT 0,
        [created_at]        DATETIME2         NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT [UQ_site_daily_snapshots_date_site] UNIQUE ([date], [site_code])
    );

    CREATE INDEX [IX_site_daily_snapshots_site_date]
    ON [dbo].[site_daily_snapshots] ([site_code], [date]);
END;

-- 4. Seed [app_settings] key proxy_evidence_required = 'true'
IF NOT EXISTS (SELECT 1 FROM [dbo].[app_settings] WHERE [setting_key] = 'proxy_evidence_required')
BEGIN
    INSERT INTO [dbo].[app_settings] ([setting_key], [setting_value])
    VALUES ('proxy_evidence_required', 'true');
END;

-- 5. Seed new permissions into [role_permissions] for existing system roles
--    (SUPERVISOR: attendance.mark_others, reports.view; ADMIN: reports.view, scope.all_sites)
INSERT INTO [dbo].[role_permissions] ([role_id], [permission])
SELECT r.[id], p.[permission]
FROM [dbo].[roles] r
CROSS JOIN (
    SELECT 'attendance.mark_others' AS [permission]
    UNION ALL SELECT 'reports.view'
) p
WHERE r.[name] = 'SUPERVISOR'
  AND NOT EXISTS (
      SELECT 1 FROM [dbo].[role_permissions] rp
      WHERE rp.[role_id] = r.[id] AND rp.[permission] = p.[permission]
  );

INSERT INTO [dbo].[role_permissions] ([role_id], [permission])
SELECT r.[id], p.[permission]
FROM [dbo].[roles] r
CROSS JOIN (
    SELECT 'reports.view' AS [permission]
    UNION ALL SELECT 'scope.all_sites'
) p
WHERE r.[name] = 'ADMIN'
  AND NOT EXISTS (
      SELECT 1 FROM [dbo].[role_permissions] rp
      WHERE rp.[role_id] = r.[id] AND rp.[permission] = p.[permission]
  );

-- 6. Backfill historical [site_code] from each user's current primary [users].[site_code].
--    Note: History prior to this migration is approximate for employees who moved sites
--    or are assigned to multiple sites.
UPDATE p
SET p.[site_code] = u.[site_code]
FROM [dbo].[attendance_punches] p
INNER JOIN [dbo].[users] u ON u.[user_id] = p.[user_id]
WHERE p.[site_code] IS NULL;

UPDATE d
SET d.[site_code] = u.[site_code]
FROM [dbo].[attendance_days] d
INNER JOIN [dbo].[users] u ON u.[user_id] = d.[user_id]
WHERE d.[site_code] IS NULL;
