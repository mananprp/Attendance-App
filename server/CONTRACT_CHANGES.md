# Contract Changes

## Phase 1: Roles, Permissions, and Super Admin

### 1. Migration
- Added `server/src/database/migrations/008_roles_and_permissions.sql` (MSSQL-first with MySQL/SQLite notes):
  - Widens `users.role` from `varchar(16)` to `varchar(64)`.
  - Creates `roles` (`id`, `name`, `description`, `is_system`, `capture_evidence`, `created_at`, `updated_at`) and `role_permissions` (`id`, `role_id`, `permission`).
  - Seeds system roles `EMPLOYEE`, `SUPERVISOR`, `ADMIN`, `SUPER_ADMIN`.
  - Promotes `EMP2001` to `SUPER_ADMIN` if present (prints guidance if not present yet).

### 2. Auth & User Profile Additive Fields
- `POST /v1/auth/login` (`LoginResponseDto.user`):
  - Added `permissions: string[]`
  - Added `evidence_capture_enabled: boolean`
- `GET /v1/users/me` (`UserProfileResponseDto`):
  - Added `permissions: string[]`
  - Added `evidence_capture_enabled: boolean`

### 3. Role & Permission Management Endpoints (`AdminController`)
- `GET /v1/admin/permissions` (`roles.manage`) — Returns the code-defined permission catalog (`key`, `label`, `description`, `group`).
- `GET /v1/admin/roles` (`users.manage`) — Lists all roles with permissions, `capture_evidence`, `is_system`, and `user_count`.
- `POST /v1/admin/roles` (`roles.manage`) — Creates a custom role (`name`, `description`, `capture_evidence`, `permissions`).
- `PATCH /v1/admin/roles/:id` (`roles.manage`) — Updates `description`, `capture_evidence`, and/or `permissions` (`SUPER_ADMIN` cannot be modified).
- `DELETE /v1/admin/roles/:id` (`roles.manage`) — Deletes a custom role (returns `409 ROLE_IN_USE` with `user_count` if assigned to any user; system roles cannot be deleted).

### 4. Permission Enforcement Changes
- Replaced `AdminGuard` and inline `user?.role !== UserRole.ADMIN` checks with `PermissionsGuard` + `@RequirePermissions(...)`.
- `tracking.use` is required for mobile tracking endpoints (`/v1/tracking/*`) and is no longer granted to `EMPLOYEE` (returns `403 FEATURE_NOT_PERMITTED`).
- `audit.view`, `settings.manage`, and `roles.manage` are granted only to `SUPER_ADMIN`.

---

## Phase 2: S3/B2 Storage, Punch Evidence, Stop Photos

### 1. Migration
- Added `server/src/database/migrations/009_evidence_and_stop_photos.sql` (MSSQL-first with MySQL/SQLite notes):
  - Creates `punch_evidence` (`id`, `punch_id`, `user_id`, `frame_index`, `s3_key`, `content_type`, `size_bytes`, `frame_score`, `created_at`) with unique `(punch_id, frame_index)`.
  - Adds nullable `photo_key`, `photo_size`, `photo_uploaded_at` to `tracking_stops`.
  - Creates `app_settings` (`setting_key`, `setting_value`, `updated_at`) seeded with `evidence_retention_days=30` and `stop_photo_retention_days=90`.
  - Creates `evidence_access_log` (`id`, `admin_user_id`, `kind`, `target_id`, `viewed_at`).

### 2. Mobile Upload Endpoints
- `POST /v1/evidence/punches/:punchId/upload-urls` (`JwtAuthGuard`) — Returns presigned PUT URLs (10 min expiry, max 300 KB/frame) when the caller owns the punch and their role has `capture_evidence = 1`.
- `POST /v1/evidence/punches/:punchId/confirm` (`JwtAuthGuard`) — Verifies uploaded objects via HEAD (deletes all versions if size/type invalid) and stores `punch_evidence` rows.
- `POST /v1/tracking/stops/:stopId/photo/upload-url` (`JwtAuthGuard` + `tracking.use`) — Returns a presigned PUT URL (max 1.5 MB) for a stop in the caller's own session.
- `POST /v1/tracking/stops/:stopId/photo/confirm` (`JwtAuthGuard` + `tracking.use`) — Verifies uploaded stop photo via HEAD and updates `tracking_stops`.

### 3. Admin Evidence, Stop Photo & Retention Endpoints
- `GET /v1/admin/punches/audit/:punchId/evidence` (`audit.view`) — Returns short-lived presigned GET URLs (5 min) and frame scores; writes `evidence_access_log` (`PUNCH_EVIDENCE`).
- `GET /v1/admin/tracking/sessions/:id` (`tracking.view`) — Each stop now includes `photo_url` (5 min presigned GET URL) when a photo exists; writes `evidence_access_log` (`STOP_PHOTO`).
- `GET /v1/admin/evidence/settings` (`settings.manage`) & `PATCH /v1/admin/evidence/settings` (`settings.manage`) — Read/update `evidence_retention_days` and `stop_photo_retention_days`.
- `POST /v1/admin/evidence/purge` (`settings.manage`) — Requires `{ confirm: true }`; permanently deletes all object versions from storage and removes DB references.

---

## Phase A: Server Foundations (Site Scoping, Proxy Attendance, Snapshots)

### 1. Migration
- Added `server/src/database/migrations/010_proxy_attendance_and_reports.sql` (MSSQL-first with MySQL/SQLite notes):
  - Seeds `attendance.mark_others` (SUPERVISOR), `reports.view` (SUPERVISOR, ADMIN), and `scope.all_sites` (ADMIN).
  - Adds `site_code` (indexed), `method` (`SELF`/`SUPERVISOR`), `marked_by_user_id`, `marker_latitude`, `marker_longitude`, `marker_distance_m` to `attendance_punches`.
  - Adds `site_code` (indexed) to `attendance_days`.
  - Creates `site_daily_snapshots` (`id`, `date`, `site_code`, `required_manpower`, `assigned_count`, `created_at`) with unique `(date, site_code)`.
  - Seeds `app_settings` key `proxy_evidence_required = 'true'`.
  - Backfills `site_code` on existing `attendance_punches` and `attendance_days` from `users.site_code`.

### 2. Supervisor Proxy Attendance Endpoints (`attendance.mark_others`, site-scoped)
- `GET /v1/attendance/proxy/roster?site_code=...` — Active employees of the site (excluding caller) with `has_photo`, `photo_hash`, `photo_version`, and today's `in_time` / `out_time`.
- `GET /v1/attendance/proxy/employees/:userId/photo` — Target employee active photo metadata (rate-limited, access-logged as `PROXY_PHOTO`).
- `GET /v1/attendance/proxy/employees/:userId/photo/file` — Target employee active photo bytes with ETag support (rate-limited, access-logged as `PROXY_PHOTO`).
- `POST /v1/attendance/proxy/sync` — Batch upload supervisor-marked punches with site-scope, geofence, target ownership, duplicate, and day validation (`method = SUPERVISOR`, `PROXY_PUNCH` review flag).

### 3. Evidence & Config Updates
- `/v1/evidence/punches/:punchId/upload-urls` & `/confirm` now also allow the supervisor recorded in `marked_by_user_id` and always allow capture for `method = SUPERVISOR` when `proxy_evidence_required` is `true`.
- `GET /v1/config` adds optional `proxy_evidence_required` (default `true`) and `proxy_min_dominant_face_ratio` (default `2.0`).

---

## Phase B: Manpower Reports and Attendance Logs

### 1. Manpower Report Endpoints (`reports.view`, site-scoped, support `format=csv`)
- `GET /v1/admin/reports/manpower/daily?date=&site_codes=&shift=&format=` — Per-site and global daily manpower breakdown (`required`, `assigned`, `present`, `complete`, `missed_punch`, `absent`, `shortfall`, `coverage_pct`, `total_hours`, `present_by_shift`, `estimated`).
- `GET /v1/admin/reports/manpower/daily/:siteCode/employees?date=&format=` — Employee list for a site and date (`PRESENT`/`COMPLETE`/`MISSED_PUNCH`/`ABSENT`, in/out, hours, method, marked_by_name).
- `GET /v1/admin/reports/manpower/summary?from=&to=&group_by=day|week|month&site_codes=&format=` — Range rollup (max 366 days, weeks start Monday) per period/site and global.
- `GET /v1/admin/reports/manpower/employees?from=&to=&site_codes=&page=&limit=&format=` — Paginated employee attendance summary over a date range (max 366 days).

### 2. Attendance Logs & Audit Extensions
- `GET /v1/admin/attendance` (`attendance.view`) — Adds `method`, `marked_by`, `punch_count`, and snapshot `site_code` while keeping all existing fields; supports `method` and `search` filters.
- `GET /v1/admin/attendance/summary` (`attendance.view`) — Returns `{ present, absent, missed, total_hours, proxy_punches }`.
- `GET /v1/admin/attendance/:userId/:date/punches` (`punches.view`) — Returns raw punches for an employee/day; biometric/reference fields are included only for `audit.view` holders.
- `GET /v1/admin/punches/audit` (`audit.view`) — Adds `method`, `marked_by_user_id`, `marked_by_name` and `method` / `flag` filters.





## Phase D — Review Fixes, Score/Version Policy & Missing Evidence

### 1. Proxy Sync & Self Sync Policy (`POST /v1/attendance/proxy/sync`, `POST /v1/attendance/sync`)
- Per-item results in `results[]` now include an optional `code?: string | null` (`FORBIDDEN_SITE`, `TARGET_NOT_ASSIGNED`, `TARGET_INACTIVE`, `OUTSIDE_GEOFENCE`, `REF_MISMATCH_USER`, `NO_PHOTO`, `DUPLICATE_DAY_PUNCH`, `MISSING_SCORE`, `LOW_SCORE`, `LOW_FRAME_SCORE`, `APP_UPDATE_REQUIRED`, `SERVER_ERROR`, `INVALID_PAYLOAD`, `SELF_PROXY_FORBIDDEN`).
- `POST /v1/attendance/proxy/sync` no longer throws batch-wide `403 FORBIDDEN_SITE` for an invalid item; each item is isolated in its own transaction and returns per-item `REJECTED` results.
- Self-punch review flags add `FLAG_LOW_FRAME` and `FLAG_NO_SCORE`; when `enforce_score_policy_self` is `true`, self-punches are rejected with `MISSING_SCORE` / `LOW_SCORE` / `LOW_FRAME_SCORE`.
- Hourly scheduled job flags supervisor punches older than `proxy_evidence_grace_hours` without evidence frames with `FLAG_PROXY_NO_EVIDENCE` (when `proxy_evidence_required` is `true`).

### 2. Config & Punch Policy Settings
- `GET /v1/config` — Adds optional `min_app_version_for_punch?: string | null`.
- `GET /v1/admin/settings/punch-policy` (`settings.manage`) — Returns `{ min_app_version_for_punch, min_app_version_effective_from, enforce_score_policy_self, proxy_evidence_grace_hours }`.
- `PATCH /v1/admin/settings/punch-policy` (`settings.manage`) — Updates punch policy settings; validates `X.Y.Z` version format and sets `min_app_version_effective_from` to current UTC timestamp when enabling/updating `min_app_version_for_punch`.

### 3. Multi-Sheet Excel Manpower Reports (`format=xlsx`)
- `GET /v1/admin/reports/manpower/daily?date=&site_codes=&format=xlsx` (`reports.view`) — Returns an `.xlsx` workbook:
  - Global / multi-site: Sheet 1 `Global Summary` (per-site Registered, Present, Complete, Missed, Absent, Required Allocation Request, Shortfall, Coverage %, Total Hours, Shift counts + Global Total) + Sheet 2+ per site (top summary line + employee IN/OUT table).
  - Single site (`site_codes=<one_site>`): Exports only that site's sheet.
- `GET /v1/admin/reports/manpower/summary?from=&to=&group_by=&site_codes=&format=xlsx` (`reports.view`) — Returns an `.xlsx` workbook for Weekly / Monthly / Custom ranges with `Global Summary` (when global/multi-site) + per-site sheets (top summary line + Employee Tally + Daily Punch Log).
