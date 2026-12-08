-- ==============================================================================
-- Migration 008: Roles & Permissions (RBAC)
-- Target: Microsoft SQL Server (MSSQL)
-- Description:
--   1. Creates [roles] and [role_permissions] tables.
--   2. Widens [users].[role] from VARCHAR(16) to VARCHAR(64).
--   3. Seeds system roles: EMPLOYEE, SUPERVISOR, ADMIN, SUPER_ADMIN.
--   4. Sets EMP2001 to SUPER_ADMIN if present (logs note if absent).
-- Safe to run multiple times (idempotent).
--
-- MySQL notes:
--   Replace INT IDENTITY(1,1) with INT AUTO_INCREMENT, BIT with TINYINT(1),
--   GETUTCDATE() with UTC_TIMESTAMP(), and ALTER TABLE users MODIFY COLUMN role VARCHAR(64) NOT NULL DEFAULT 'EMPLOYEE'.
-- SQLite notes:
--   Use INTEGER PRIMARY KEY AUTOINCREMENT, INTEGER DEFAULT 0 for booleans,
--   and TEXT DEFAULT (datetime('now')) for timestamps.
-- ==============================================================================

-- 1. Create [roles] table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'roles' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
    CREATE TABLE [dbo].[roles] (
        [id] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [name] VARCHAR(64) NOT NULL,
        [description] VARCHAR(256) NULL,
        [is_system] BIT NOT NULL CONSTRAINT [DF_roles_is_system] DEFAULT 0,
        [capture_evidence] BIT NOT NULL CONSTRAINT [DF_roles_capture_evidence] DEFAULT 0,
        [created_at] DATETIME NOT NULL CONSTRAINT [DF_roles_created_at] DEFAULT GETUTCDATE(),
        [updated_at] DATETIME NOT NULL CONSTRAINT [DF_roles_updated_at] DEFAULT GETUTCDATE(),
        CONSTRAINT [UQ_roles_name] UNIQUE ([name])
    );
END;

-- 2. Create [role_permissions] table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'role_permissions' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
    CREATE TABLE [dbo].[role_permissions] (
        [id] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [role_id] INT NOT NULL,
        [permission] VARCHAR(64) NOT NULL,
        CONSTRAINT [FK_role_permissions_role] FOREIGN KEY ([role_id])
            REFERENCES [dbo].[roles] ([id]) ON DELETE CASCADE,
        CONSTRAINT [UQ_role_permissions_pair] UNIQUE ([role_id], [permission])
    );

    CREATE NONCLUSTERED INDEX [IX_role_permissions_role_id]
        ON [dbo].[role_permissions] ([role_id] ASC);
END;

-- 3. Widen [users].[role] to VARCHAR(64)
IF EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('[dbo].[users]') AND name = 'role' AND max_length < 64
)
BEGIN
    ALTER TABLE [dbo].[users] ALTER COLUMN [role] VARCHAR(64) NOT NULL;
END;

-- 4. Seed system roles
IF NOT EXISTS (SELECT 1 FROM [dbo].[roles] WHERE [name] = 'EMPLOYEE')
    INSERT INTO [dbo].[roles] ([name], [description], [is_system], [capture_evidence])
    VALUES ('EMPLOYEE', 'Standard employee (attendance punch, no field tracker)', 1, 0);

IF NOT EXISTS (SELECT 1 FROM [dbo].[roles] WHERE [name] = 'SUPERVISOR')
    INSERT INTO [dbo].[roles] ([name], [description], [is_system], [capture_evidence])
    VALUES ('SUPERVISOR', 'Site supervisor (site-scoped management, field tracker, roaming punch)', 1, 0);

IF NOT EXISTS (SELECT 1 FROM [dbo].[roles] WHERE [name] = 'ADMIN')
    INSERT INTO [dbo].[roles] ([name], [description], [is_system], [capture_evidence])
    VALUES ('ADMIN', 'System administrator (full attendance, users, sites, tracking)', 1, 0);

IF NOT EXISTS (SELECT 1 FROM [dbo].[roles] WHERE [name] = 'SUPER_ADMIN')
    INSERT INTO [dbo].[roles] ([name], [description], [is_system], [capture_evidence])
    VALUES ('SUPER_ADMIN', 'Super administrator (all permissions including audit trail, roles, and settings)', 1, 0);

-- 5. Seed permissions for system roles
DECLARE @SupervisorId INT = (SELECT [id] FROM [dbo].[roles] WHERE [name] = 'SUPERVISOR');
DECLARE @AdminId INT = (SELECT [id] FROM [dbo].[roles] WHERE [name] = 'ADMIN');
DECLARE @SuperAdminId INT = (SELECT [id] FROM [dbo].[roles] WHERE [name] = 'SUPER_ADMIN');

-- EMPLOYEE intentionally has no admin/tracker permissions

-- SUPERVISOR permissions
DECLARE @SupPerms TABLE (perm VARCHAR(64));
INSERT INTO @SupPerms (perm) VALUES
    ('attendance.view'), ('attendance.export'),
    ('punches.view'), ('punches.export'),
    ('users.manage'), ('sites.manage'),
    ('tracking.view'), ('tracking.use'),
    ('roaming.punch'), ('app.admin_panel');

INSERT INTO [dbo].[role_permissions] ([role_id], [permission])
SELECT @SupervisorId, sp.perm
FROM @SupPerms sp
WHERE @SupervisorId IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM [dbo].[role_permissions] rp
      WHERE rp.[role_id] = @SupervisorId AND rp.[permission] = sp.perm
  );

-- ADMIN permissions
DECLARE @AdmPerms TABLE (perm VARCHAR(64));
INSERT INTO @AdmPerms (perm) VALUES
    ('attendance.view'), ('attendance.export'),
    ('punches.view'), ('punches.export'),
    ('users.manage'), ('sites.manage'),
    ('tracking.view'), ('tracking.use'),
    ('roaming.punch'), ('app.admin_panel');

INSERT INTO [dbo].[role_permissions] ([role_id], [permission])
SELECT @AdminId, ap.perm
FROM @AdmPerms ap
WHERE @AdminId IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM [dbo].[role_permissions] rp
      WHERE rp.[role_id] = @AdminId AND rp.[permission] = ap.perm
  );

-- SUPER_ADMIN permissions (also implicitly granted all permissions in code)
DECLARE @SuperPerms TABLE (perm VARCHAR(64));
INSERT INTO @SuperPerms (perm) VALUES
    ('attendance.view'), ('attendance.export'),
    ('punches.view'), ('punches.export'),
    ('users.manage'), ('sites.manage'),
    ('tracking.view'), ('tracking.use'),
    ('roaming.punch'), ('app.admin_panel'),
    ('audit.view'), ('settings.manage'), ('roles.manage');

INSERT INTO [dbo].[role_permissions] ([role_id], [permission])
SELECT @SuperAdminId, sp.perm
FROM @SuperPerms sp
WHERE @SuperAdminId IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM [dbo].[role_permissions] rp
      WHERE rp.[role_id] = @SuperAdminId AND rp.[permission] = sp.perm
  );

-- 6. Promote EMP2001 to SUPER_ADMIN if present
IF EXISTS (SELECT 1 FROM [dbo].[users] WHERE [user_id] = 'EMP2001')
BEGIN
    UPDATE [dbo].[users] SET [role] = 'SUPER_ADMIN' WHERE [user_id] = 'EMP2001';
END
ELSE
BEGIN
    PRINT 'NOTE: EMP2001 does not exist yet. Run: UPDATE [dbo].[users] SET [role] = ''SUPER_ADMIN'' WHERE [user_id] = ''EMP2001''; once EMP2001 is created.';
END;
