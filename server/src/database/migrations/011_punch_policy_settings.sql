-- ==============================================================================
-- Migration 011: Punch Policy Settings (Score Enforcement, Min App Version, Grace)
-- Target: Microsoft SQL Server (MSSQL)
-- Compatibility Notes:
--   * MySQL: replace MERGE / IF NOT EXISTS with INSERT IGNORE INTO app_settings ...
--   * SQLite: replace with INSERT OR IGNORE INTO app_settings ...
-- Safe to run multiple times (idempotent).
-- ==============================================================================

IF NOT EXISTS (SELECT 1 FROM [dbo].[app_settings] WHERE [setting_key] = 'min_app_version_for_punch')
BEGIN
    INSERT INTO [dbo].[app_settings] ([setting_key], [setting_value])
    VALUES ('min_app_version_for_punch', '');
END;

IF NOT EXISTS (SELECT 1 FROM [dbo].[app_settings] WHERE [setting_key] = 'min_app_version_effective_from')
BEGIN
    INSERT INTO [dbo].[app_settings] ([setting_key], [setting_value])
    VALUES ('min_app_version_effective_from', '');
END;

IF NOT EXISTS (SELECT 1 FROM [dbo].[app_settings] WHERE [setting_key] = 'enforce_score_policy_self')
BEGIN
    INSERT INTO [dbo].[app_settings] ([setting_key], [setting_value])
    VALUES ('enforce_score_policy_self', 'false');
END;

IF NOT EXISTS (SELECT 1 FROM [dbo].[app_settings] WHERE [setting_key] = 'proxy_evidence_grace_hours')
BEGIN
    INSERT INTO [dbo].[app_settings] ([setting_key], [setting_value])
    VALUES ('proxy_evidence_grace_hours', '24');
END;
