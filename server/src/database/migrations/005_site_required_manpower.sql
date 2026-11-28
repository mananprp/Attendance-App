-- ==============================================================================
-- Migration: Site Required Manpower
-- Target: Microsoft SQL Server (MSSQL)
-- Description:
--   Adds [required_manpower] column to [office_config] so supervisors/admins
--   can specify the target headcount for each site.
-- Safe to run multiple times (idempotent).
-- ==============================================================================

IF NOT EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('[dbo].[office_config]') AND name = 'required_manpower'
)
BEGIN
    ALTER TABLE [dbo].[office_config]
    ADD [required_manpower] INT NULL;
END;
