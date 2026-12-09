-- Rollback of 0073_a18_audience_daily_counter (A18: first-party aggregate audience counters).
-- Journal idx 73, « when » 1795150000000. Run BEFORE 0072_down.sql. Roll back only with the code (the code before 0073 never reads this table; the code
-- after it works without it: nothing is counted). Idempotent: a second run changes nothing. Only anonymous daily counters are lost (no person, no identifier).
DROP TABLE IF EXISTS "AudienceDailyCounter";
-- forget the migration too (its journal row, by the journal's « when » of 0073), otherwise a later run believes 0073 is applied and silently skips it
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1795150000000;
