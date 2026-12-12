export interface AdminUser {
  user_id: string;
  name: string;
  role: string;
  site_code: string;
  site_name: string;
  assigned_sites?: { site_code: string; site_name: string }[];
  status: string;
  photo_change_used: boolean;
}

export interface AdminSite {
  office_id: string;
  name: string;
  latitude: number;
  longitude: number;
  radius_m: number;
  timezone: string;
  match_threshold: number;
  is_active?: boolean;
  created_by?: string;
  required_manpower?: number | null;
  current_manpower?: number;
  supervisors?: { user_id: string; name: string }[];
}

export interface SupervisorCandidate {
  user_id: string;
  name: string;
  role: string;
}

export interface SiteShiftDto {
  id: number;
  site_code: string;
  name: string;
  start_time: string;
  end_time: string;
  crosses_midnight: boolean;
  duty_minutes: number;
  ot_enabled: boolean;
  ot_after_minutes: number;
  early_entry_minutes: number;
  late_entry_minutes: number;
  checkout_grace_minutes: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ManpowerShiftRow {
  shift_id: number;
  name: string;
  start_time: string;
  end_time: string;
  crosses_midnight: boolean;
  duty_minutes: number;
  ot_enabled: boolean;
  approved_count: number | null;
  required_count: number | null;
  effective_from: string | null;
  updated_by: string | null;
  updated_by_name: string | null;
  updated_at: string | null;
}

export interface ShiftPresetOption {
  name: string;
  start_time: string;
  end_time: string;
  crosses_midnight: boolean;
  ot_enabled: boolean;
  configured: boolean;
}

export interface ManpowerPageResponse {
  site_code: string;
  site_name: string;
  date: string;
  today: string;
  is_past_date: boolean;
  available_presets?: ShiftPresetOption[];
  shifts: ManpowerShiftRow[];
}

export interface ManpowerHistoryRow {
  id: number;
  shift_id: number;
  shift_name: string;
  effective_from: string;
  approved_count: number;
  required_count: number;
  updated_by: string | null;
  updated_by_name: string | null;
  updated_at: string;
}

export interface ShortageReportRow {
  site_name: string;
  site_code: string;
  shift_id: number;
  shift_name: string;
  start_time: string;
  end_time: string;
  approved: number | null;
  required: number | null;
  marked: number;
  shortage: number;
  flag: 'UPCOMING' | 'GREEN' | 'YELLOW' | 'RED';
}

export interface ShortageReportResponse {
  date: string;
  rows: ShortageReportRow[];
}

export interface TodayByShiftRecord {
  user_id: string;
  user_name: string;
  role: string;
  in_punch_uuid: string | null;
  in_time_utc: string | null;
  out_time_utc: string | null;
  location_type: string;
  method: string;
  ot_minutes: number;
  status: string;
}

export interface TodayByShiftGroup {
  shift_id: number | null;
  shift_name: string;
  start_time: string | null;
  end_time: string | null;
  ot_enabled: boolean;
  records: TodayByShiftRecord[];
}

export interface TodayRejectedPunch {
  id: number;
  punch_uuid: string;
  user_id: string;
  user_name: string;
  shift_id: number | null;
  shift_name: string | null;
  type: string;
  method: string;
  rejection_code: string;
  rejection_reason: string;
  punch_time_utc: string;
}

export interface TodayByShiftSite {
  site_code: string;
  site_name: string;
  shifts: TodayByShiftGroup[];
  rejected_punches: TodayRejectedPunch[];
}

export interface TodayByShiftResponse {
  date: string;
  sites: TodayByShiftSite[];
}

export interface AdminPunch {
  punch_uuid: string;
  user_id: string;
  user_name: string;
  site_code: string;
  date_local: string;
  type: 'IN' | 'OUT';
  location_type: 'OFFICE' | 'NEW_LOCATION';
  punch_time_utc: string;
  punch_time_local: string;
  time_source: 'NTP' | 'DEVICE';
  time_unverified: boolean;
  latitude: number;
  longitude: number;
  maps_url: string;
  distance_m: number;
  match_score: number;
}

export interface AdminFlaggedPunch {
  punch_uuid: string;
  user_id: string;
  user_name: string;
  date_local: string;
  type: 'IN' | 'OUT';
  punch_time_utc: string;
  match_score: number;
  match_score_raw: number | null;
  frame_scores: string | null;
  app_version: string | null;
  ref_user_id: string | null;
  ref_photo_hash: string | null;
  ref_photo_version: number | null;
  review_flags: string[];
}

export interface AdminAuditPunch extends AdminFlaggedPunch {
  user_site_code: string | null;
  punch_time_local: string;
  location_type: 'OFFICE' | 'NEW_LOCATION' | string;
  distance_m: number | null;
  time_source: 'NTP' | 'DEVICE' | string;
  time_unverified: boolean;
  site_match_threshold: number;
  margin_over_threshold: number | null;
  ref_owner_mismatch: boolean;
  ref_hash_matches_active_photo: boolean | null;
  method?: string;
  marked_by_user_id?: string | null;
  marked_by_name?: string | null;
}

export interface AdminAuditResponse {
  total: number;
  items: AdminAuditPunch[];
}

export interface AdminAuditFilter {
  from_date?: string;
  to_date?: string;
  user_id?: string;
  search?: string;
  site_code?: string;
  type?: 'IN' | 'OUT' | '';
  flagged_only?: boolean;
  method?: 'SELF' | 'SUPERVISOR' | '';
  flag?: string;
  min_raw?: string;
  max_raw?: string;
  limit?: number;
  offset?: number;
}

export interface AppVersionConfig {
  latest_version_code: number;
  latest_version_name: string;
  apk_download_url: string | null;
  release_notes: string | null;
}

export interface AdminDailyAttendance {
  user_id: string;
  user_name: string;
  site_code: string;
  date_local: string;
  shift_type: 'GENERAL' | 'EVENING' | 'NIGHT';
  in_time_local: string | null;
  in_time_utc: string | null;
  out_time_local: string | null;
  out_time_utc: string | null;
  work_duration_formatted: string;
  work_duration_minutes: number | null;
  location_type: 'OFFICE' | 'NEW_LOCATION';
  latitude: number | null;
  longitude: number | null;
  maps_url: string | null;
  distance_m: number | null;
  status: 'COMPLETE' | 'MISSED_PUNCH' | 'IN_PROGRESS';
  match_score_avg: number | null;
  method?: 'SELF' | 'SUPERVISOR' | string;
  marked_by?: { user_id: string; name: string } | null;
  punch_count?: number;
}

export interface AttendanceSummaryMetrics {
  present: number;
  absent: number;
  missed: number;
  total_hours: number;
  proxy_punches: number;
}

export interface DayRawPunch {
  punch_uuid: string;
  type: 'IN' | 'OUT';
  punch_time_utc: string;
  punch_time_local: string;
  location_type: string;
  distance_m: number | null;
  maps_url: string;
  method: string;
  marked_by_user_id: string | null;
  marked_by_name: string | null;
  site_code: string;
  match_score?: number;
  match_score_raw?: number | null;
  frame_scores?: string | null;
  ref_user_id?: string | null;
  ref_photo_hash?: string | null;
  ref_photo_version?: number | null;
  review_flags?: string[];
}

export interface ManpowerDailySiteRow {
  site_code: string;
  site_name: string;
  required: number | null;
  assigned: number;
  present: number;
  complete: number;
  missed_punch: number;
  absent: number;
  shortfall: number;
  coverage_pct: number | null;
  total_hours: number;
  present_by_shift: { GENERAL: number; EVENING: number; NIGHT: number };
  estimated: boolean;
}

export interface ManpowerDailyShiftRow {
  site_code: string;
  site_name: string;
  shift_id: number | null;
  shift_name: string;
  start_time: string | null;
  end_time: string | null;
  required: number | null;
  present: number;
  complete: number;
  missed_punch: number;
  absent: number;
  shortfall: number;
  coverage_pct: number | null;
  total_hours: number;
}

export interface ManpowerDailyReport {
  date: string;
  global: ManpowerDailySiteRow;
  sites: ManpowerDailySiteRow[];
  shift_rows?: ManpowerDailyShiftRow[];
}

export interface ManpowerSiteEmployeeRow {
  user_id: string;
  name: string;
  status: 'COMPLETE' | 'PRESENT' | 'MISSED_PUNCH' | 'ABSENT';
  in_time: string | null;
  out_time: string | null;
  hours: number;
  method: string;
  marked_by_name: string | null;
}

export interface ManpowerSummaryBucket {
  period: string;
  site_code: string;
  site_name: string;
  manpower_days_required: number;
  manpower_days_present: number;
  avg_daily_headcount: number;
  avg_coverage_pct: number | null;
  days_understaffed: number;
  total_hours: number;
  attendance_pct: number | null;
  estimated: boolean;
}

export interface ManpowerSummaryReport {
  from: string;
  to: string;
  group_by: 'day' | 'week' | 'month';
  global: ManpowerSummaryBucket[];
  by_site: ManpowerSummaryBucket[];
}

export type AdminTab = 'punches' | 'manpower' | 'users' | 'sites' | 'tracking' | 'audit' | 'settings';

export interface PermissionDefinition {
  key: string;
  label: string;
  description: string;
  group: string;
}

export interface RoleDto {
  id: number;
  name: string;
  description: string | null;
  is_system: boolean;
  capture_evidence: boolean;
  counts_towards_manpower: boolean;
  permissions: string[];
  user_count: number;
  created_at: string;
  updated_at: string;
}

export interface AuthSession {
  token: string;
  user: {
    userId: string;
    name: string;
    role: string;
    siteCode?: string;
    permissions?: string[];
    evidence_capture_enabled?: boolean;
  };
}

export function hasPermission(
  user: AuthSession['user'] | null | undefined,
  permission: string,
): boolean {
  if (!user) return false;
  if (user.role === 'SUPER_ADMIN') return true;
  if (Array.isArray(user.permissions)) {
    return user.permissions.includes(permission);
  }
  return false;
}

export interface TrackingPoint {
  id: string;
  sessionId: string;
  latitude: number;
  longitude: number;
  accuracyM?: number;
  recordedAtUtc: string;
  isPausedGap?: boolean;
}

export interface TrackingStop {
  id: string;
  sessionId: string;
  latitude: number;
  longitude: number;
  stopName?: string;
  arrivedAtUtc: string;
  photo_url?: string | null;
}

export interface PunchEvidenceFrame {
  frame_index: number;
  frame_score: number | null;
  size_bytes: number;
  url: string;
}

export interface PunchEvidenceResponse {
  punch_id: string;
  status: 'AVAILABLE' | 'NOT_CAPTURED' | 'EXPIRED';
  expires_in_seconds: number;
  frames: PunchEvidenceFrame[];
}

export interface EvidenceSettings {
  evidence_retention_days: number;
  stop_photo_retention_days: number;
}

export interface TrackingSessionSummary {
  id: string;
  userId: string;
  startTimeUtc: string;
  endTimeUtc?: string;
  totalDistanceM: number;
  status: 'ACTIVE' | 'COMPLETED' | 'ABORTED';
  stopsCount: number;
  createdAt: string;
  user?: {
    userId: string;
    displayName: string;
  };
}

export interface TrackingSessionDetails extends TrackingSessionSummary {
  points: TrackingPoint[];
  stops: TrackingStop[];
}
