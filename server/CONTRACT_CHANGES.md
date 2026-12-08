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
