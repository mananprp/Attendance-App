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

