import {
  AdminUser,
  AdminSite,
  AdminPunch,
  AdminDailyAttendance,
  AuthSession,
  AdminFlaggedPunch,
  AdminAuditFilter,
  AdminAuditResponse,
  AppVersionConfig,
  PermissionDefinition,
  RoleDto,
  PunchEvidenceResponse,
  EvidenceSettings,
  AttendanceSummaryMetrics,
  DayRawPunch,
  ManpowerDailyReport,
  ManpowerSiteEmployeeRow,
  ManpowerSummaryReport,
  SupervisorCandidate,
  SiteShiftDto,
  ManpowerPageResponse,
  ManpowerHistoryRow,
  ShortageReportResponse,
  TodayByShiftResponse,
} from './types';

const ADMIN_UI_PERMISSIONS = [
  'attendance.view',
  'punches.view',
  'users.manage',
  'sites.manage',
  'shifts.manage',
  'manpower.manage',
  'tracking.view',
  'audit.view',
  'settings.manage',
  'roles.manage',
];

const API_BASE = import.meta.env.VITE_API_BASE || '/v1';

export function getAuthToken(): string | null {
  return localStorage.getItem('admin_token');
}

export function getStoredUser(): AuthSession['user'] | null {
  const data = localStorage.getItem('admin_user');
  return data ? JSON.parse(data) : null;
}

export function saveSession(session: AuthSession) {
  localStorage.setItem('admin_token', session.token);
  localStorage.setItem('admin_user', JSON.stringify(session.user));
}

export function clearSession() {
  localStorage.removeItem('admin_token');
  localStorage.removeItem('admin_user');
}

let onUnauthorizedHandler: (() => void) | null = null;

export function setOnUnauthorized(callback: () => void) {
  onUnauthorizedHandler = callback;
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });

  if (response.status === 401) {
    if (endpoint !== '/auth/login') {
      clearSession();
      if (onUnauthorizedHandler) {
        onUnauthorizedHandler();
      }
    }
  }

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || `Request failed with status ${response.status}`);
  }

  return response.json();
}

export const api = {
  async login(userId: string, password: string): Promise<AuthSession> {
    const res = await request<any>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ user_id: userId, password }),
    });

    const token = res.token || res.access_token;
    if (!token) {
      throw new Error('Authentication failed: Server did not return an access token.');
    }

    const rawUser = res.user || {};
    const permissions: string[] = Array.isArray(rawUser.permissions) ? rawUser.permissions : [];
    const hasAdminAccess =
      rawUser.role === 'SUPER_ADMIN' ||
      permissions.some((p) => ADMIN_UI_PERMISSIONS.includes(p)) ||
      (!Array.isArray(rawUser.permissions) &&
        (rawUser.role === 'ADMIN' || rawUser.role === 'SUPERVISOR'));

    if (!hasAdminAccess) {
      throw new Error('Access denied: Account does not have admin portal permissions.');
    }

    const session: AuthSession = {
      token,
      user: {
        userId: rawUser.user_id || rawUser.userId,
        name: rawUser.display_name || rawUser.name || rawUser.user_id,
        role: rawUser.role,
        siteCode: rawUser.site_code || rawUser.siteCode,
        permissions,
        evidence_capture_enabled: Boolean(rawUser.evidence_capture_enabled),
      },
    };

    saveSession(session);
    return session;
  },

  async getMe(): Promise<{
    user_id: string;
    name: string;
    role: string;
    site_code: string;
    permissions: string[];
    evidence_capture_enabled: boolean;
  }> {
    return request('/users/me');
  },

  async getPunches(filter: {
    from_date?: string;
    to_date?: string;
    user_id?: string;
    site_code?: string;
  } = {}): Promise<AdminPunch[]> {
    const params = new URLSearchParams();
    if (filter.from_date) params.append('from_date', filter.from_date);
    if (filter.to_date) params.append('to_date', filter.to_date);
    if (filter.user_id) params.append('user_id', filter.user_id);
    if (filter.site_code) params.append('site_code', filter.site_code);

    const query = params.toString() ? `?${params.toString()}` : '';
    return request<AdminPunch[]>(`/admin/punches${query}`);
  },

  async getFlaggedPunches(date?: string): Promise<AdminFlaggedPunch[]> {
    const params = new URLSearchParams();
    if (date) params.append('date', date);
    const query = params.toString() ? `?${params.toString()}` : '';
    return request<AdminFlaggedPunch[]>(`/admin/punches/flagged${query}`);
  },

  async getAuditPunches(filter: AdminAuditFilter = {}): Promise<AdminAuditResponse> {
    const params = new URLSearchParams();
    if (filter.from_date) params.append('from_date', filter.from_date);
    if (filter.to_date) params.append('to_date', filter.to_date);
    if (filter.user_id) params.append('user_id', filter.user_id);
    if (filter.search) params.append('search', filter.search);
    if (filter.site_code) params.append('site_code', filter.site_code);
    if (filter.type) params.append('type', filter.type);
    if (filter.flagged_only !== undefined) params.append('flagged_only', String(filter.flagged_only));
    if (filter.method) params.append('method', filter.method);
    if (filter.flag) params.append('flag', filter.flag);
    if (filter.min_raw !== undefined && filter.min_raw !== '') params.append('min_raw', filter.min_raw);
    if (filter.max_raw !== undefined && filter.max_raw !== '') params.append('max_raw', filter.max_raw);
    if (filter.limit !== undefined) params.append('limit', String(filter.limit));
    if (filter.offset !== undefined) params.append('offset', String(filter.offset));

    const query = params.toString() ? `?${params.toString()}` : '';
    return request<AdminAuditResponse>(`/admin/punches/audit${query}`);
  },

  async downloadAuditPunchesCsv(filter: AdminAuditFilter = {}): Promise<void> {
    const params = new URLSearchParams();
    if (filter.from_date) params.append('from_date', filter.from_date);
    if (filter.to_date) params.append('to_date', filter.to_date);
    if (filter.user_id) params.append('user_id', filter.user_id);
    if (filter.search) params.append('search', filter.search);
    if (filter.site_code) params.append('site_code', filter.site_code);
    if (filter.type) params.append('type', filter.type);
    if (filter.flagged_only !== undefined) params.append('flagged_only', String(filter.flagged_only));
    if (filter.method) params.append('method', filter.method);
    if (filter.flag) params.append('flag', filter.flag);
    if (filter.min_raw !== undefined && filter.min_raw !== '') params.append('min_raw', filter.min_raw);
    if (filter.max_raw !== undefined && filter.max_raw !== '') params.append('max_raw', filter.max_raw);

    const query = params.toString() ? `?${params.toString()}` : '';
    const token = getAuthToken();

    const response = await fetch(`${API_BASE}/admin/punches/audit/export${query}`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      throw new Error('Failed to export audit CSV');
    }

    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `attendance_audit_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  },

  async fetchUserPhotoObjectUrl(userId: string): Promise<string | null> {
    const token = getAuthToken();
    const response = await fetch(`${API_BASE}/admin/users/${encodeURIComponent(userId)}/photo`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new Error(`Failed to load photo for ${userId}`);
    }
    const blob = await response.blob();
    return window.URL.createObjectURL(blob);
  },

  async getAppVersionConfig(): Promise<AppVersionConfig> {
    return request<AppVersionConfig>('/admin/app-version');
  },

  async updateAppVersionConfig(data: Partial<AppVersionConfig>): Promise<AppVersionConfig> {
    return request<AppVersionConfig>('/admin/app-version', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  async downloadPunchesCsv(filter: {
    from_date?: string;
    to_date?: string;
    user_id?: string;
    site_code?: string;
  } = {}): Promise<void> {
    const params = new URLSearchParams();
    if (filter.from_date) params.append('from_date', filter.from_date);
    if (filter.to_date) params.append('to_date', filter.to_date);
    if (filter.user_id) params.append('user_id', filter.user_id);
    if (filter.site_code) params.append('site_code', filter.site_code);

    const query = params.toString() ? `?${params.toString()}` : '';
    const token = getAuthToken();

    const response = await fetch(`${API_BASE}/admin/punches/export${query}`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      throw new Error('Failed to export CSV');
    }

    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `attendance_punches_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
  },

  async getAttendance(filter: {
    from_date?: string;
    to_date?: string;
    user_id?: string;
    site_code?: string;
    location_type?: string;
    shift_type?: string;
    status?: string;
    method?: string;
    search?: string;
  } = {}): Promise<AdminDailyAttendance[]> {
    const params = new URLSearchParams();
    if (filter.from_date) params.append('from_date', filter.from_date);
    if (filter.to_date) params.append('to_date', filter.to_date);
    if (filter.user_id) params.append('user_id', filter.user_id);
    if (filter.site_code) params.append('site_code', filter.site_code);
    if (filter.location_type) params.append('location_type', filter.location_type);
    if (filter.shift_type) params.append('shift_type', filter.shift_type);
    if (filter.status) params.append('status', filter.status);
    if (filter.method) params.append('method', filter.method);
    if (filter.search) params.append('search', filter.search);

    const query = params.toString() ? `?${params.toString()}` : '';
    return request<AdminDailyAttendance[]>(`/admin/attendance${query}`);
  },

  async getAttendanceSummary(filter: {
    from_date?: string;
    to_date?: string;
    user_id?: string;
    site_code?: string;
    shift_type?: string;
    status?: string;
    method?: string;
    search?: string;
  } = {}): Promise<AttendanceSummaryMetrics> {
    const params = new URLSearchParams();
    if (filter.from_date) params.append('from_date', filter.from_date);
    if (filter.to_date) params.append('to_date', filter.to_date);
    if (filter.user_id) params.append('user_id', filter.user_id);
    if (filter.site_code) params.append('site_code', filter.site_code);
    if (filter.shift_type) params.append('shift_type', filter.shift_type);
    if (filter.status) params.append('status', filter.status);
    if (filter.method) params.append('method', filter.method);
    if (filter.search) params.append('search', filter.search);
    const query = params.toString() ? `?${params.toString()}` : '';
    return request<AttendanceSummaryMetrics>(`/admin/attendance/summary${query}`);
  },

  async getDayPunchesForUser(userId: string, date: string): Promise<DayRawPunch[]> {
    return request<DayRawPunch[]>(
      `/admin/attendance/${encodeURIComponent(userId)}/${encodeURIComponent(date)}/punches`,
    );
  },

  async downloadAttendanceCsv(filter: {
    from_date?: string;
    to_date?: string;
    user_id?: string;
    site_code?: string;
    location_type?: string;
    shift_type?: string;
    status?: string;
    method?: string;
    search?: string;
  } = {}): Promise<void> {
    const params = new URLSearchParams();
    if (filter.from_date) params.append('from_date', filter.from_date);
    if (filter.to_date) params.append('to_date', filter.to_date);
    if (filter.user_id) params.append('user_id', filter.user_id);
    if (filter.site_code) params.append('site_code', filter.site_code);
    if (filter.location_type) params.append('location_type', filter.location_type);
    if (filter.shift_type) params.append('shift_type', filter.shift_type);
    if (filter.status) params.append('status', filter.status);
    if (filter.method) params.append('method', filter.method);
    if (filter.search) params.append('search', filter.search);

    const query = params.toString() ? `?${params.toString()}` : '';
    const token = getAuthToken();

    const response = await fetch(`${API_BASE}/admin/attendance/export${query}`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      throw new Error('Failed to export CSV');
    }

    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const userSuffix = filter.user_id ? `_${filter.user_id}` : '';
    a.download = `attendance${userSuffix}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
  },

  async getUsers(): Promise<AdminUser[]> {
    return request<AdminUser[]>('/admin/users');
  },

  async createUser(data: {
    user_id: string;
    name: string;
    password: string;
    role?: string;
    site_code?: string;
    site_codes?: string[];
  }): Promise<AdminUser> {
    return request<AdminUser>('/admin/users', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async updateUser(userId: string, data: {
    user_id?: string;
    name?: string;
    role?: string;
    site_code?: string;
    site_codes?: string[];
  }): Promise<AdminUser> {
    return request<AdminUser>(`/admin/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  async updateUserSite(userId: string, siteCode: string, siteCodes?: string[]): Promise<AdminUser> {
    return request<AdminUser>(`/admin/users/${userId}/site`, {
      method: 'PATCH',
      body: JSON.stringify({ site_code: siteCode, site_codes: siteCodes }),
    });
  },

  async updateUserRole(userId: string, role: string): Promise<AdminUser> {
    return request<AdminUser>(`/admin/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
  },

  async updateUserPassword(userId: string, password: string): Promise<AdminUser> {
    return request<AdminUser>(`/admin/users/${userId}/password`, {
      method: 'PATCH',
      body: JSON.stringify({ password }),
    });
  },

  async deleteUser(userId: string): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>(`/admin/users/${userId}`, {
      method: 'DELETE',
    });
  },

  async resetUserPhoto(userId: string): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>('/admin/users/' + userId + '/photo/reset', {
      method: 'POST',
    });
  },

  async getSites(): Promise<AdminSite[]> {
    return request<AdminSite[]>('/admin/sites');
  },

  async getSupervisorCandidates(): Promise<SupervisorCandidate[]> {
    return request<SupervisorCandidate[]>('/admin/sites/supervisor-candidates');
  },

  async createSite(data: {
    office_id?: string;
    name: string;
    latitude: number;
    longitude: number;
    radius_m?: number;
    timezone?: string;
    match_threshold?: number;
    required_manpower?: number;
    supervisor_ids?: string[];
  }): Promise<AdminSite> {
    return request<AdminSite>('/admin/sites', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async updateSite(
    officeId: string,
    data: {
      office_id?: string;
      name?: string;
      latitude?: number;
      longitude?: number;
      radius_m?: number;
      timezone?: string;
      match_threshold?: number;
      required_manpower?: number | null;
      supervisor_ids?: string[];
    },
  ): Promise<AdminSite> {
    return request<AdminSite>(`/admin/sites/${officeId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  async deactivateSite(officeId: string): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>(`/admin/sites/${officeId}/deactivate`, {
      method: 'PATCH',
    });
  },

  async activateSite(officeId: string): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>(`/admin/sites/${officeId}/activate`, {
      method: 'PATCH',
    });
  },

  async getTrackingSessions(userId?: string): Promise<import('./types').TrackingSessionSummary[]> {
    const query = userId ? `?userId=${encodeURIComponent(userId)}` : '';
    return request<import('./types').TrackingSessionSummary[]>(`/admin/tracking/sessions${query}`);
  },

  async getTrackingSessionDetails(sessionId: string): Promise<import('./types').TrackingSessionDetails> {
    return request<import('./types').TrackingSessionDetails>(`/admin/tracking/sessions/${sessionId}`);
  },

  async getPermissions(): Promise<PermissionDefinition[]> {
    return request<PermissionDefinition[]>('/admin/permissions');
  },

  async getRoles(): Promise<RoleDto[]> {
    return request<RoleDto[]>('/admin/roles');
  },

  async createRole(data: {
    name: string;
    description?: string;
    capture_evidence?: boolean;
    counts_towards_manpower?: boolean;
    permissions: string[];
  }): Promise<RoleDto> {
    return request<RoleDto>('/admin/roles', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async updateRole(
    id: number,
    data: {
      description?: string;
      capture_evidence?: boolean;
      counts_towards_manpower?: boolean;
      permissions?: string[];
    },
  ): Promise<RoleDto> {
    return request<RoleDto>(`/admin/roles/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  async deleteRole(id: number): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>(`/admin/roles/${id}`, {
      method: 'DELETE',
    });
  },

  async getPunchEvidence(punchId: string): Promise<PunchEvidenceResponse> {
    return request<PunchEvidenceResponse>(
      `/admin/punches/audit/${encodeURIComponent(punchId)}/evidence`,
    );
  },

  async getEvidenceSettings(): Promise<EvidenceSettings> {
    return request<EvidenceSettings>('/admin/evidence/settings');
  },

  async updateEvidenceSettings(data: Partial<EvidenceSettings>): Promise<EvidenceSettings> {
    return request<EvidenceSettings>('/admin/evidence/settings', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  async purgeEvidence(mode: 'expired' | 'all' = 'expired'): Promise<{
    mode: string;
    deleted_evidence_frames: number;
    deleted_stop_photos: number;
  }> {
    return request('/admin/evidence/purge', {
      method: 'POST',
      body: JSON.stringify({ confirm: true, mode }),
    });
  },

  async getPunchPolicySettings(): Promise<{
    min_app_version_for_punch: string;
    min_app_version_effective_from: string;
    enforce_score_policy_self: boolean;
    proxy_evidence_grace_hours: number;
  }> {
    return request('/admin/settings/punch-policy');
  },

  async updatePunchPolicySettings(data: {
    min_app_version_for_punch?: string;
    enforce_score_policy_self?: boolean;
    proxy_evidence_grace_hours?: number;
  }): Promise<{
    min_app_version_for_punch: string;
    min_app_version_effective_from: string;
    enforce_score_policy_self: boolean;
    proxy_evidence_grace_hours: number;
  }> {
    return request('/admin/settings/punch-policy', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  async getManpowerDailyReport(paramsObj: {
    date?: string;
    site_codes?: string[];
    shift?: string;
  } = {}): Promise<ManpowerDailyReport> {
    const params = new URLSearchParams();
    if (paramsObj.date) params.append('date', paramsObj.date);
    if (paramsObj.site_codes && paramsObj.site_codes.length > 0) {
      params.append('site_codes', paramsObj.site_codes.join(','));
    }
    if (paramsObj.shift) params.append('shift', paramsObj.shift);
    const q = params.toString() ? `?${params.toString()}` : '';
    return request<ManpowerDailyReport>(`/admin/reports/manpower/daily${q}`);
  },

  async getManpowerDailySiteEmployees(
    siteCode: string,
    date?: string,
  ): Promise<{ date: string; site_code: string; employees: ManpowerSiteEmployeeRow[] }> {
    const q = date ? `?date=${encodeURIComponent(date)}` : '';
    return request(`/admin/reports/manpower/daily/${encodeURIComponent(siteCode)}/employees${q}`);
  },

  async getManpowerSummaryReport(paramsObj: {
    from?: string;
    to?: string;
    group_by?: 'day' | 'week' | 'month';
    site_codes?: string[];
  } = {}): Promise<ManpowerSummaryReport> {
    const params = new URLSearchParams();
    if (paramsObj.from) params.append('from', paramsObj.from);
    if (paramsObj.to) params.append('to', paramsObj.to);
    if (paramsObj.group_by) params.append('group_by', paramsObj.group_by);
    if (paramsObj.site_codes && paramsObj.site_codes.length > 0) {
      params.append('site_codes', paramsObj.site_codes.join(','));
    }
    const q = params.toString() ? `?${params.toString()}` : '';
    return request<ManpowerSummaryReport>(`/admin/reports/manpower/summary${q}`);
  },

  async downloadReportCsv(path: string, filename: string): Promise<void> {
    const token = getAuthToken();
    const response = await fetch(`${API_BASE}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error('Failed to export CSV');
    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  },

  // --- Shifts & Manpower (Phase 1) ---
  async getShifts(siteCode?: string, includeInactive = false): Promise<SiteShiftDto[]> {
    const params = new URLSearchParams();
    if (siteCode) params.append('site_code', siteCode);
    if (includeInactive) params.append('include_inactive', 'true');
    const q = params.toString() ? `?${params.toString()}` : '';
    return request<SiteShiftDto[]>(`/admin/shifts${q}`);
  },

  async createShift(data: {
    site_code?: string;
    name: string;
    start_time: string;
    end_time: string;
    crosses_midnight?: boolean;
    duty_minutes: number;
    ot_enabled?: boolean;
    ot_after_minutes?: number;
    early_entry_minutes?: number;
    late_entry_minutes?: number;
    checkout_grace_minutes?: number;
  }): Promise<SiteShiftDto> {
    return request<SiteShiftDto>('/admin/shifts', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async updateShift(
    id: number,
    data: Partial<{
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
    }>,
  ): Promise<SiteShiftDto> {
    return request<SiteShiftDto>(`/admin/shifts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  async deactivateShift(id: number): Promise<SiteShiftDto> {
    return request<SiteShiftDto>(`/admin/shifts/${id}/deactivate`, { method: 'PATCH' });
  },

  async activateShift(id: number): Promise<SiteShiftDto> {
    return request<SiteShiftDto>(`/admin/shifts/${id}/activate`, { method: 'PATCH' });
  },

  async getManpowerSites(): Promise<{ office_id: string; name: string }[]> {
    return request<{ office_id: string; name: string }[]>('/admin/manpower/sites');
  },

  async getManpower(siteCode: string, date?: string): Promise<ManpowerPageResponse> {
    const params = new URLSearchParams({ site_code: siteCode });
    if (date) params.append('date', date);
    return request<ManpowerPageResponse>(`/admin/manpower?${params.toString()}`);
  },

  async saveManpower(data: {
    site_code: string;
    effective_from: string;
    entries: { shift_id?: number; shift_name?: string; approved_count?: number; required_count: number }[];
  }): Promise<ManpowerPageResponse> {
    return request<ManpowerPageResponse>('/admin/manpower', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async getManpowerHistory(
    siteCode: string,
    shiftId?: number,
    limit = 100,
  ): Promise<ManpowerHistoryRow[]> {
    const params = new URLSearchParams({ site_code: siteCode, limit: String(limit) });
    if (shiftId) params.append('shift_id', String(shiftId));
    return request<ManpowerHistoryRow[]>(`/admin/manpower/history?${params.toString()}`);
  },

  async deletePunch(
    punchUuid: string,
    reason: string,
  ): Promise<{ success: boolean; deleted_count: number; shift_date: string; user_id: string }> {
    return request(`/admin/punches/${encodeURIComponent(punchUuid)}`, {
      method: 'DELETE',
      body: JSON.stringify({ reason }),
    });
  },

  async getShortageReport(paramsObj: { date?: string; site_codes?: string[] } = {}): Promise<ShortageReportResponse> {
    const params = new URLSearchParams();
    if (paramsObj.date) params.append('date', paramsObj.date);
    if (paramsObj.site_codes && paramsObj.site_codes.length > 0) {
      params.append('site_codes', paramsObj.site_codes.join(','));
    }
    const q = params.toString() ? `?${params.toString()}` : '';
    return request<ShortageReportResponse>(`/admin/reports/manpower/shortage${q}`);
  },

  async downloadShortageCsv(paramsObj: { date?: string; site_codes?: string[] } = {}): Promise<void> {
    const params = new URLSearchParams({ format: 'csv' });
    if (paramsObj.date) params.append('date', paramsObj.date);
    if (paramsObj.site_codes && paramsObj.site_codes.length > 0) {
      params.append('site_codes', paramsObj.site_codes.join(','));
    }
    return this.downloadReportCsv(
      `/admin/reports/manpower/shortage?${params.toString()}`,
      `shortage_report_${paramsObj.date || 'today'}.csv`,
    );
  },

  async getTodayByShift(paramsObj: { date?: string; site_codes?: string[] } = {}): Promise<TodayByShiftResponse> {
    const params = new URLSearchParams();
    if (paramsObj.date) params.append('date', paramsObj.date);
    if (paramsObj.site_codes && paramsObj.site_codes.length > 0) {
      params.append('site_codes', paramsObj.site_codes.join(','));
    }
    const q = params.toString() ? `?${params.toString()}` : '';
    return request<TodayByShiftResponse>(`/admin/reports/manpower/today-by-shift${q}`);
  },
};
