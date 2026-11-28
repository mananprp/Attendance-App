-- Migration 006: Add match_score_raw column for raw cosine score audit
-- For MSSQL:
IF NOT EXISTS (
    SELECT * FROM sys.columns 
    WHERE object_id = OBJECT_ID(N'attendance_punches') 
    AND name = 'match_score_raw'
)
BEGIN
    ALTER TABLE attendance_punches ADD match_score_raw DECIMAL(5, 4) NULL;
END;

-- For MySQL:
-- ALTER TABLE attendance_punches ADD COLUMN match_score_raw DECIMAL(5, 4) NULL;
