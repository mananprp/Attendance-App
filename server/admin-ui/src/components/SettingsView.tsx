import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { AuthSession, PermissionDefinition, RoleDto, SiteShiftDto, hasPermission } from '../types';
import {
  Smartphone,
  Shield,
  Plus,
  Edit2,
  Trash2,
  X,
  CheckCircle,
  AlertTriangle,
  Camera,
  Lock,
  Clock,
  PowerOff,
  Power,
} from 'lucide-react';

interface SettingsViewProps {
  session: AuthSession;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ session }) => {
  const canManageSettings = hasPermission(session.user, 'settings.manage');
  const canManageRoles = hasPermission(session.user, 'roles.manage');
  const canManageShifts = hasPermission(session.user, 'shifts.manage');

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // App Update state
  const [releaseVersionCode, setReleaseVersionCode] = useState('0');
  const [releaseVersionName, setReleaseVersionName] = useState('');
  const [releaseApkUrl, setReleaseApkUrl] = useState('');
  const [releaseNotes, setReleaseNotes] = useState('');
  const [loadingRelease, setLoadingRelease] = useState(false);
  const [savingRelease, setSavingRelease] = useState(false);

  // Roles & Permissions state
  const [roles, setRoles] = useState<RoleDto[]>([]);
  const [catalog, setCatalog] = useState<PermissionDefinition[]>([]);
  const [loadingRoles, setLoadingRoles] = useState(false);
  const [togglingEvidenceId, setTogglingEvidenceId] = useState<number | null>(null);

  // Evidence Retention state
  const [evidenceRetentionDays, setEvidenceRetentionDays] = useState('30');
  const [stopPhotoRetentionDays, setStopPhotoRetentionDays] = useState('90');
  const [savingRetention, setSavingRetention] = useState(false);
  const [purgingEvidence, setPurgingEvidence] = useState(false);

  // Punch Policy state
  const [minAppVersionForPunch, setMinAppVersionForPunch] = useState('');
  const [minAppVersionEffectiveFrom, setMinAppVersionEffectiveFrom] = useState('');
  const [enforceScorePolicySelf, setEnforceScorePolicySelf] = useState(false);
  const [proxyEvidenceGraceHours, setProxyEvidenceGraceHours] = useState('24');
  const [savingPolicy, setSavingPolicy] = useState(false);

  // Create/Edit Role modal state
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleDto | null>(null);
  const [roleName, setRoleName] = useState('');
  const [roleDesc, setRoleDesc] = useState('');
  const [roleCaptureEvidence, setRoleCaptureEvidence] = useState(false);
  const [roleCountsTowardsManpower, setRoleCountsTowardsManpower] = useState(true);
  const [rolePermissions, setRolePermissions] = useState<string[]>([]);
  const [savingRole, setSavingRole] = useState(false);

  // Global Shifts state
  const [includeInactiveShifts, setIncludeInactiveShifts] = useState(true);
  const [shifts, setShifts] = useState<SiteShiftDto[]>([]);
  const [loadingShifts, setLoadingShifts] = useState(false);
  const [showShiftModal, setShowShiftModal] = useState(false);
  const [editingShift, setEditingShift] = useState<SiteShiftDto | null>(null);
  const [shiftName, setShiftName] = useState('');
  const [shiftStartTime, setShiftStartTime] = useState('06:00');
  const [shiftEndTime, setShiftEndTime] = useState('14:00');
  const [shiftCrossesMidnight, setShiftCrossesMidnight] = useState(false);
  const [shiftDutyMinutes, setShiftDutyMinutes] = useState('480');
  const [shiftOtEnabled, setShiftOtEnabled] = useState(true);
  const [shiftOtAfterMinutes, setShiftOtAfterMinutes] = useState('480');
  const [shiftEarlyEntry, setShiftEarlyEntry] = useState('60');
  const [shiftLateEntry, setShiftLateEntry] = useState('120');
  const [shiftCheckoutGrace, setShiftCheckoutGrace] = useState('360');
  const [savingShift, setSavingShift] = useState(false);

  const showNotice = (msg: string) => {
    setSuccess(msg);
    setTimeout(() => setSuccess(null), 3500);
  };

  const loadAppVersion = async () => {
    if (!canManageSettings) return;
    try {
      setLoadingRelease(true);
      const cfg = await api.getAppVersionConfig();
      setReleaseVersionCode(String(cfg.latest_version_code || 0));
      setReleaseVersionName(cfg.latest_version_name || '');
      setReleaseApkUrl(cfg.apk_download_url || '');
      setReleaseNotes(cfg.release_notes || '');
    } catch (err: any) {
      setError(err.message || 'Failed to load app release settings');
    } finally {
      setLoadingRelease(false);
    }
  };

  const loadRolesAndCatalog = async () => {
    if (!canManageRoles) return;
    try {
      setLoadingRoles(true);
      const [rolesData, catalogData] = await Promise.all([
        api.getRoles(),
        api.getPermissions(),
      ]);
      setRoles(rolesData);
      setCatalog(catalogData);
    } catch (err: any) {
      setError(err.message || 'Failed to load roles and permissions');
    } finally {
      setLoadingRoles(false);
    }
  };

  const loadEvidenceSettings = async () => {
    if (!canManageSettings) return;
    try {
      const cfg = await api.getEvidenceSettings();
      setEvidenceRetentionDays(String(cfg.evidence_retention_days));
      setStopPhotoRetentionDays(String(cfg.stop_photo_retention_days));
    } catch (err: any) {
      setError(err.message || 'Failed to load retention settings');
    }
  };

  const loadPunchPolicySettings = async () => {
    if (!canManageSettings) return;
    try {
      const cfg = await api.getPunchPolicySettings();
      setMinAppVersionForPunch(cfg.min_app_version_for_punch || '');
      setMinAppVersionEffectiveFrom(cfg.min_app_version_effective_from || '');
      setEnforceScorePolicySelf(Boolean(cfg.enforce_score_policy_self));
      setProxyEvidenceGraceHours(String(cfg.proxy_evidence_grace_hours || 24));
    } catch (err: any) {
      setError(err.message || 'Failed to load punch policy settings');
    }
  };

  useEffect(() => {
    loadAppVersion();
    loadEvidenceSettings();
    loadPunchPolicySettings();
    loadRolesAndCatalog();
  }, [canManageSettings, canManageRoles]);

  const loadGlobalShifts = async (includeInactive: boolean) => {
    if (!canManageShifts) return;
    try {
      setLoadingShifts(true);
      const list = await api.getShifts(undefined, includeInactive);
      setShifts(list);
    } catch (err: any) {
      setError(err.message || 'Failed to load shifts');
    } finally {
      setLoadingShifts(false);
    }
  };

  useEffect(() => {
    loadGlobalShifts(includeInactiveShifts);
  }, [includeInactiveShifts, canManageShifts]);

  const openCreateShiftModal = () => {
    setEditingShift(null);
    setShiftName('');
    setShiftStartTime('06:00');
    setShiftEndTime('14:00');
    setShiftCrossesMidnight(false);
    setShiftDutyMinutes('480');
    setShiftOtEnabled(true);
    setShiftOtAfterMinutes('480');
    setShiftEarlyEntry('60');
    setShiftLateEntry('120');
    setShiftCheckoutGrace('360');
    setError(null);
    setShowShiftModal(true);
  };

  const openEditShiftModal = (s: SiteShiftDto) => {
    setEditingShift(s);
    setShiftName(s.name);
    setShiftStartTime(s.start_time);
    setShiftEndTime(s.end_time);
    setShiftCrossesMidnight(s.crosses_midnight);
    setShiftDutyMinutes(String(s.duty_minutes));
    setShiftOtEnabled(s.ot_enabled);
    setShiftOtAfterMinutes(String(s.ot_after_minutes));
    setShiftEarlyEntry(String(s.early_entry_minutes));
    setShiftLateEntry(String(s.late_entry_minutes));
    setShiftCheckoutGrace(String(s.checkout_grace_minutes));
    setError(null);
    setShowShiftModal(true);
  };

  const STANDARD_PRESETS: Array<{
    key: string;
    label: string;
    startTime: string;
    endTime: string;
    crossesMidnight: boolean;
    dutyMinutes: string;
    otEnabled: boolean;
    otAfterMinutes: string;
  }> = [
    { key: 'A', label: 'A (7am-3pm)', startTime: '07:00', endTime: '15:00', crossesMidnight: false, dutyMinutes: '480', otEnabled: true, otAfterMinutes: '480' },
    { key: 'B', label: 'B (2pm-10pm)', startTime: '14:00', endTime: '22:00', crossesMidnight: false, dutyMinutes: '480', otEnabled: true, otAfterMinutes: '480' },
    { key: 'C', label: 'C (10pm-6am)', startTime: '22:00', endTime: '06:00', crossesMidnight: true, dutyMinutes: '480', otEnabled: true, otAfterMinutes: '480' },
    { key: 'D', label: 'D (8am-8pm)', startTime: '08:00', endTime: '20:00', crossesMidnight: false, dutyMinutes: '720', otEnabled: true, otAfterMinutes: '720' },
    { key: 'N', label: 'N (9pm-9am)', startTime: '21:00', endTime: '09:00', crossesMidnight: true, dutyMinutes: '720', otEnabled: true, otAfterMinutes: '720' },
    { key: 'G', label: 'G (9am-6pm)', startTime: '09:00', endTime: '18:00', crossesMidnight: false, dutyMinutes: '540', otEnabled: false, otAfterMinutes: '540' },
    { key: 'Single', label: 'Single (General)', startTime: '09:00', endTime: '18:00', crossesMidnight: false, dutyMinutes: '540', otEnabled: false, otAfterMinutes: '540' },
    { key: 'Additional', label: 'Additional (Anytime)', startTime: '00:00', endTime: '23:59', crossesMidnight: false, dutyMinutes: '480', otEnabled: false, otAfterMinutes: '480' },
  ];

  const applyShiftPreset = (preset: (typeof STANDARD_PRESETS)[number]) => {
    setShiftName(preset.key);
    setShiftStartTime(preset.startTime);
    setShiftEndTime(preset.endTime);
    setShiftCrossesMidnight(preset.crossesMidnight);
    setShiftDutyMinutes(preset.dutyMinutes);
    setShiftOtEnabled(preset.otEnabled);
    setShiftOtAfterMinutes(preset.otAfterMinutes);
  };

  const handleSaveShift = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingShift(true);
      setError(null);
      const payload = {
        name: shiftName.trim(),
        start_time: shiftStartTime,
        end_time: shiftEndTime,
        crosses_midnight: shiftCrossesMidnight,
        duty_minutes: parseInt(shiftDutyMinutes, 10) || 480,
        ot_enabled: shiftOtEnabled,
        ot_after_minutes: parseInt(shiftOtAfterMinutes, 10) || 480,
        early_entry_minutes: parseInt(shiftEarlyEntry, 10) || 60,
        late_entry_minutes: parseInt(shiftLateEntry, 10) || 120,
        checkout_grace_minutes: parseInt(shiftCheckoutGrace, 10) || 360,
      };
      if (editingShift) {
        await api.updateShift(editingShift.id, payload);
        showNotice(`Shift "${payload.name}" updated.`);
      } else {
        await api.createShift({ ...payload, site_code: 'GLOBAL' });
        showNotice(`Global shift "${payload.name}" created.`);
      }
      setShowShiftModal(false);
      await loadGlobalShifts(includeInactiveShifts);
    } catch (err: any) {
      setError(err.message || 'Failed to save shift');
    } finally {
      setSavingShift(false);
    }
  };

  const handleToggleShiftActive = async (s: SiteShiftDto) => {
    try {
      setError(null);
      if (s.is_active) {
        await api.deactivateShift(s.id);
        showNotice(`Shift "${s.name}" deactivated.`);
      } else {
        await api.activateShift(s.id);
        showNotice(`Shift "${s.name}" reactivated.`);
      }
      await loadGlobalShifts(includeInactiveShifts);
    } catch (err: any) {
      setError(err.message || 'Failed to toggle shift status');
    }
  };

  const handleSavePunchPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    const ver = minAppVersionForPunch.trim();
    if (ver !== '' && !/^\d+\.\d+\.\d+$/.test(ver)) {
      setError('Minimum app version must match X.Y.Z (e.g. 1.2.1) or be blank to disable.');
      return;
    }
    const grace = parseInt(proxyEvidenceGraceHours, 10);
    if (!Number.isFinite(grace) || grace < 1 || grace > 720) {
      setError('Proxy evidence grace hours must be between 1 and 720.');
      return;
    }
    try {
      setSavingPolicy(true);
      setError(null);
      const updated = await api.updatePunchPolicySettings({
        min_app_version_for_punch: ver,
        enforce_score_policy_self: enforceScorePolicySelf,
        proxy_evidence_grace_hours: grace,
      });
      setMinAppVersionForPunch(updated.min_app_version_for_punch || '');
      setMinAppVersionEffectiveFrom(updated.min_app_version_effective_from || '');
      setEnforceScorePolicySelf(Boolean(updated.enforce_score_policy_self));
      setProxyEvidenceGraceHours(String(updated.proxy_evidence_grace_hours || 24));
      showNotice('Punch policy settings saved.');
    } catch (err: any) {
      setError(err.message || 'Failed to save punch policy settings');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleSaveRetention = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingRetention(true);
      setError(null);
      await api.updateEvidenceSettings({
        evidence_retention_days: parseInt(evidenceRetentionDays, 10) || 30,
        stop_photo_retention_days: parseInt(stopPhotoRetentionDays, 10) || 90,
      });
      showNotice('Retention settings saved.');
    } catch (err: any) {
      setError(err.message || 'Failed to save retention settings');
    } finally {
      setSavingRetention(false);
    }
  };

  const handlePurgeNow = async (mode: 'expired' | 'all') => {
    const prompt =
      mode === 'all'
        ? 'Permanently delete ALL punch evidence frames and stop photos from storage and database?'
        : 'Permanently delete expired punch evidence frames and stop photos now?';
    if (!window.confirm(prompt)) return;
    try {
      setPurgingEvidence(true);
      setError(null);
      const res = await api.purgeEvidence(mode);
      showNotice(
        `Purged ${res.deleted_evidence_frames} evidence frame(s) and ${res.deleted_stop_photos} stop photo(s).`,
      );
    } catch (err: any) {
      setError(err.message || 'Failed to purge evidence');
    } finally {
      setPurgingEvidence(false);
    }
  };

  const handleSaveRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingRelease(true);
      setError(null);
      await api.updateAppVersionConfig({
        latest_version_code: parseInt(releaseVersionCode, 10) || 0,
        latest_version_name: releaseVersionName.trim(),
        apk_download_url: releaseApkUrl.trim() || null,
        release_notes: releaseNotes.trim() || null,
      });
      showNotice('Android app release settings saved.');
    } catch (err: any) {
      setError(err.message || 'Failed to save app release settings');
    } finally {
      setSavingRelease(false);
    }
  };

  const openCreateRoleModal = () => {
    setEditingRole(null);
    setRoleName('');
    setRoleDesc('');
    setRoleCaptureEvidence(false);
    setRoleCountsTowardsManpower(true);
    setRolePermissions([]);
    setError(null);
    setShowRoleModal(true);
  };

  const openEditRoleModal = (role: RoleDto) => {
    setEditingRole(role);
    setRoleName(role.name);
    setRoleDesc(role.description || '');
    setRoleCaptureEvidence(role.capture_evidence);
    setRoleCountsTowardsManpower(role.counts_towards_manpower);
    setRolePermissions([...role.permissions]);
    setError(null);
    setShowRoleModal(true);
  };

  const togglePermission = (key: string) => {
    setRolePermissions((prev) =>
      prev.includes(key) ? prev.filter((p) => p !== key) : [...prev, key],
    );
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingRole(true);
      setError(null);
      if (editingRole) {
        await api.updateRole(editingRole.id, {
          description: roleDesc.trim() || undefined,
          capture_evidence: roleCaptureEvidence,
          counts_towards_manpower: roleCountsTowardsManpower,
          permissions: rolePermissions,
        });
        showNotice(`Role "${editingRole.name}" updated.`);
      } else {
        await api.createRole({
          name: roleName.trim().toUpperCase(),
          description: roleDesc.trim() || undefined,
          capture_evidence: roleCaptureEvidence,
          counts_towards_manpower: roleCountsTowardsManpower,
          permissions: rolePermissions,
        });
        showNotice(`Role "${roleName.trim().toUpperCase()}" created.`);
      }
      setShowRoleModal(false);
      await loadRolesAndCatalog();
    } catch (err: any) {
      setError(err.message || 'Failed to save role');
    } finally {
      setSavingRole(false);
    }
  };

  const handleDeleteRole = async (role: RoleDto) => {
    if (!window.confirm(`Delete custom role "${role.name}"?`)) return;
    try {
      setError(null);
      await api.deleteRole(role.id);
      showNotice(`Role "${role.name}" deleted.`);
      await loadRolesAndCatalog();
    } catch (err: any) {
      setError(err.message || 'Failed to delete role');
    }
  };

  const handleToggleEvidence = async (role: RoleDto) => {
    try {
      setTogglingEvidenceId(role.id);
      setError(null);
      await api.updateRole(role.id, {
        capture_evidence: !role.capture_evidence,
      });
      await loadRolesAndCatalog();
      showNotice(
        `Evidence capture ${!role.capture_evidence ? 'enabled' : 'disabled'} for ${role.name}.`,
      );
    } catch (err: any) {
      setError(err.message || 'Failed to update evidence capture setting');
    } finally {
      setTogglingEvidenceId(null);
    }
  };

  const groupedCatalog = catalog.reduce<Record<string, PermissionDefinition[]>>((acc, item) => {
    if (!acc[item.group]) acc[item.group] = [];
    acc[item.group].push(item);
    return acc;
  }, {});

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      {error && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 10,
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <AlertTriangle size={18} />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 10,
            background: '#f0fdf4',
            border: '1px solid #bbf7d0',
            color: '#166534',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <CheckCircle size={18} />
          <span>{success}</span>
        </div>
      )}

      {canManageSettings && (
        <div className="card">
          <div className="card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Smartphone size={20} color="var(--primary)" />
              <div>
                <h2 className="card-title">Android App Update Settings</h2>
                <p className="card-subtitle">
                  Users with a lower versionCode will be prompted to update on launch
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleSaveRelease} style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: '20px 24px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div className="filter-group">
                <label className="filter-label">Latest Version Code</label>
                <input
                  type="number"
                  className="input"
                  min={0}
                  value={releaseVersionCode}
                  onChange={(e) => setReleaseVersionCode(e.target.value)}
                  disabled={loadingRelease}
                  required
                />
              </div>
              <div className="filter-group">
                <label className="filter-label">Latest Version Name</label>
                <input
                  type="text"
                  className="input"
                  placeholder="e.g. 1.0.2"
                  value={releaseVersionName}
                  onChange={(e) => setReleaseVersionName(e.target.value)}
                  disabled={loadingRelease}
                />
              </div>
            </div>

            <div className="filter-group">
              <label className="filter-label">Direct APK Download URL</label>
              <input
                type="url"
                className="input"
                placeholder="https://github.com/mananprp/attendance-releases/releases/download/v1.0.2/app-release.apk"
                value={releaseApkUrl}
                onChange={(e) => setReleaseApkUrl(e.target.value)}
                disabled={loadingRelease}
              />
            </div>

            <div className="filter-group">
              <label className="filter-label">Release Notes (Optional)</label>
              <textarea
                className="input"
                rows={3}
                placeholder="What's new in this release..."
                value={releaseNotes}
                onChange={(e) => setReleaseNotes(e.target.value)}
                disabled={loadingRelease}
                style={{ resize: 'vertical' }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" disabled={savingRelease || loadingRelease} className="btn btn-primary">
                {savingRelease ? 'Saving...' : 'Save Release Settings'}
              </button>
            </div>
          </form>
        </div>
      )}

      {canManageSettings && (
        <>
        <div className="card">
          <div className="card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Camera size={20} color="var(--primary)" />
              <div>
                <h2 className="card-title">Evidence & Stop Photo Retention</h2>
                <p className="card-subtitle">
                  Configure automatic retention days and run an immediate storage purge
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleSaveRetention} style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: '20px 24px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div className="filter-group">
                <label className="filter-label">Punch Evidence Retention (Days)</label>
                <input
                  type="number"
                  className="input"
                  min={1}
                  max={3650}
                  value={evidenceRetentionDays}
                  onChange={(e) => setEvidenceRetentionDays(e.target.value)}
                  required
                />
              </div>
              <div className="filter-group">
                <label className="filter-label">Stop Photo Retention (Days)</label>
                <input
                  type="number"
                  className="input"
                  min={1}
                  max={3650}
                  value={stopPhotoRetentionDays}
                  onChange={(e) => setStopPhotoRetentionDays(e.target.value)}
                  required
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  disabled={purgingEvidence}
                  onClick={() => handlePurgeNow('expired')}
                  className="btn btn-secondary"
                >
                  {purgingEvidence ? 'Purging...' : 'Purge Expired Now'}
                </button>
              </div>
              <button type="submit" disabled={savingRetention} className="btn btn-primary">
                {savingRetention ? 'Saving...' : 'Save Retention Settings'}
              </button>
            </div>
          </form>
        </div>

        <div className="card">
          <div className="card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Shield size={20} color="var(--primary)" />
              <div>
                <h2 className="card-title">Punch Policy</h2>
                <p className="card-subtitle">
                  Control minimum app version cutoffs, self-punch score enforcement, and missing-evidence grace hours
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleSavePunchPolicy} style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: '20px 24px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div className="filter-group">
                <label className="filter-label">Minimum App Version for Punches (X.Y.Z)</label>
                <input
                  type="text"
                  className="input"
                  placeholder="e.g. 1.2.1 (blank = disabled)"
                  value={minAppVersionForPunch}
                  onChange={(e) => setMinAppVersionForPunch(e.target.value)}
                />
                <span style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                  Punches recorded on or after the cutoff timestamp by older builds are rejected with APP_UPDATE_REQUIRED.
                  {minAppVersionEffectiveFrom ? ` Effective from: ${new Date(minAppVersionEffectiveFrom).toLocaleString()}` : ''}
                </span>
              </div>

              <div className="filter-group">
                <label className="filter-label">Proxy Evidence Grace Hours</label>
                <input
                  type="number"
                  className="input"
                  min={1}
                  max={720}
                  value={proxyEvidenceGraceHours}
                  onChange={(e) => setProxyEvidenceGraceHours(e.target.value)}
                  required
                />
                <span style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                  Supervisor-marked punches without evidence frames older than this window are flagged FLAG_PROXY_NO_EVIDENCE.
                </span>
              </div>
            </div>

            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={enforceScorePolicySelf}
                onChange={(e) => setEnforceScorePolicySelf(e.target.checked)}
                style={{ marginTop: 3 }}
              />
              <div>
                <div style={{ fontWeight: 600, fontSize: 14 }}>Enforce score policy on self-punches</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  When disabled (default), low/missing scores on self-punches are flagged (FLAG_LOW_FRAME / FLAG_NO_SCORE). When enabled, they are rejected on sync.
                </div>
              </div>
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" disabled={savingPolicy} className="btn btn-primary">
                {savingPolicy ? 'Saving...' : 'Save Punch Policy'}
              </button>
            </div>
          </form>
        </div>
        </>
      )}

      {canManageRoles && (
        <>
          <div className="card">
            <div className="card-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Shield size={20} color="var(--primary)" />
                <div>
                  <h2 className="card-title">Roles & Permissions</h2>
                  <p className="card-subtitle">
                    Configure role bundles and fine-grained feature access across web and mobile
                  </p>
                </div>
              </div>
              <button onClick={openCreateRoleModal} className="btn btn-primary">
                <Plus size={16} /> Create Role
              </button>
            </div>

            {loadingRoles ? (
              <p style={{ color: 'var(--text-secondary)' }}>Loading roles...</p>
            ) : (
              <div className="table-container">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Role</th>
                      <th>Description</th>
                      <th>Users</th>
                      <th>Counts Manpower</th>
                      <th>Permissions</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {roles.map((role) => {
                      const isSuperAdmin = role.name === 'SUPER_ADMIN';
                      return (
                        <tr key={role.id}>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <span style={{ fontWeight: 700 }}>{role.name}</span>
                              {role.is_system && (
                                <span
                                  style={{
                                    fontSize: '0.7rem',
                                    padding: '2px 6px',
                                    borderRadius: 6,
                                    background: '#eff6ff',
                                    color: '#1d4ed8',
                                    fontWeight: 600,
                                  }}
                                >
                                  SYSTEM
                                </span>
                              )}
                            </div>
                          </td>
                          <td style={{ color: 'var(--text-secondary)' }}>
                            {role.description || '—'}
                          </td>
                          <td>{role.user_count}</td>
                          <td>
                            <span
                              style={{
                                fontSize: '0.75rem',
                                fontWeight: 600,
                                color: role.counts_towards_manpower ? '#15803d' : 'var(--text-secondary)',
                              }}
                            >
                              {role.counts_towards_manpower ? 'Yes' : 'No (exempt)'}
                            </span>
                          </td>
                          <td>
                            {isSuperAdmin
                              ? 'All permissions (locked)'
                              : `${role.permissions.length} permission${role.permissions.length === 1 ? '' : 's'}`}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', gap: 8 }}>
                              {isSuperAdmin ? (
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    fontSize: '0.8rem',
                                    color: 'var(--text-secondary)',
                                  }}
                                >
                                  <Lock size={14} /> Immutable
                                </span>
                              ) : (
                                <>
                                  <button
                                    onClick={() => openEditRoleModal(role)}
                                    className="btn btn-secondary btn-sm"
                                    title="Edit Role"
                                  >
                                    <Edit2 size={14} /> Edit
                                  </button>
                                  {!role.is_system && (
                                    <button
                                      onClick={() => handleDeleteRole(role)}
                                      className="btn btn-secondary btn-sm"
                                      style={{ color: 'var(--error)' }}
                                      title="Delete Role"
                                    >
                                      <Trash2 size={14} /> Delete
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Camera size={20} color="var(--primary)" />
                <div>
                  <h2 className="card-title">Punch Evidence Capture</h2>
                  <p className="card-subtitle">
                    Enable per-role capture of the 3 scored face frames during punches (defaults to off)
                  </p>
                </div>
              </div>
            </div>

            <div className="table-container">
              <table className="table">
                <thead>
                  <tr>
                    <th>Role</th>
                    <th>Users</th>
                    <th>Evidence Capture</th>
                  </tr>
                </thead>
                <tbody>
                  {roles.map((role) => {
                    const isSuperAdmin = role.name === 'SUPER_ADMIN';
                    const isLocked = isSuperAdmin && session.user.role !== 'SUPER_ADMIN';
                    return (
                      <tr key={`ev-${role.id}`}>
                        <td style={{ fontWeight: 600 }}>{role.name}</td>
                        <td>{role.user_count}</td>
                        <td>
                          <label
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 8,
                              cursor: isLocked ? 'not-allowed' : 'pointer',
                              opacity: isLocked ? 0.6 : 1,
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={role.capture_evidence}
                              disabled={isLocked || togglingEvidenceId === role.id}
                              onChange={() => handleToggleEvidence(role)}
                            />
                            <span>
                              {role.capture_evidence ? 'Enabled' : 'Disabled'}
                              {isLocked ? ' (locked)' : ''}
                            </span>
                          </label>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {showRoleModal && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: 680 }}>
            <div className="modal-header">
              <div>
                <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>
                  {editingRole ? `Edit Role: ${editingRole.name}` : 'Create Custom Role'}
                </h3>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  Select the permissions granted to users assigned this role
                </span>
              </div>
              <button
                onClick={() => setShowRoleModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveRole}>
              <div className="modal-body" style={{ maxHeight: '65vh', overflowY: 'auto' }}>
                {!editingRole && (
                  <div className="filter-group">
                    <label className="filter-label">Role Name (UPPERCASE_UNDERSCORE)</label>
                    <input
                      type="text"
                      className="input"
                      placeholder="e.g. SITE_AUDITOR"
                      value={roleName}
                      onChange={(e) => setRoleName(e.target.value.toUpperCase())}
                      pattern="^[A-Z0-9_]{2,64}$"
                      required
                    />
                  </div>
                )}

                <div className="filter-group">
                  <label className="filter-label">Description</label>
                  <input
                    type="text"
                    className="input"
                    placeholder="Short description of this role"
                    value={roleDesc}
                    onChange={(e) => setRoleDesc(e.target.value)}
                  />
                </div>

                <div className="filter-group">
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={roleCaptureEvidence}
                      onChange={(e) => setRoleCaptureEvidence(e.target.checked)}
                    />
                    <span style={{ fontWeight: 600 }}>Capture punch evidence frames for this role</span>
                  </label>
                </div>

                <div className="filter-group">
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={roleCountsTowardsManpower}
                      onChange={(e) => setRoleCountsTowardsManpower(e.target.checked)}
                    />
                    <span style={{ fontWeight: 600 }}>Counts towards site shift manpower</span>
                  </label>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 8 }}>
                  {Object.entries(groupedCatalog).map(([group, perms]) => (
                    <div
                      key={group}
                      style={{
                        border: '1px solid var(--border)',
                        borderRadius: 10,
                        padding: 12,
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: 8 }}>
                        {group}
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                        {perms.map((perm) => (
                          <label
                            key={perm.key}
                            style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              gap: 8,
                              cursor: 'pointer',
                              fontSize: '0.85rem',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={rolePermissions.includes(perm.key)}
                              onChange={() => togglePermission(perm.key)}
                              style={{ marginTop: 3 }}
                            />
                            <div>
                              <div style={{ fontWeight: 600 }}>{perm.label}</div>
                              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                {perm.key}
                              </div>
                            </div>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  onClick={() => setShowRoleModal(false)}
                  className="btn btn-secondary"
                >
                  Cancel
                </button>
                <button type="submit" disabled={savingRole} className="btn btn-primary">
                  {savingRole ? 'Saving...' : editingRole ? 'Save Changes' : 'Create Role'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {canManageShifts && (
        <div className="card">
          <div className="card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Clock size={20} color="var(--primary)" />
              <div>
                <h2 className="card-title">Global Shifts</h2>
                <p className="card-subtitle">
                  Preloaded global shifts (A, B, C, D, N, G, Single, Additional). Edit timings or add shifts; sites enforce them when required manpower is set.
                </p>
              </div>
            </div>
            <button
              onClick={openCreateShiftModal}
              className="btn btn-primary"
            >
              <Plus size={16} /> Add Shift
            </button>
          </div>

          <div
            style={{
              padding: '12px 24px',
              display: 'flex',
              gap: 16,
              alignItems: 'center',
              flexWrap: 'wrap',
              borderBottom: '1px solid var(--border)',
            }}
          >
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={includeInactiveShifts}
                onChange={(e) => setIncludeInactiveShifts(e.target.checked)}
              />
              <span style={{ fontSize: '0.88rem' }}>Show deactivated shifts</span>
            </label>
          </div>

          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Window</th>
                  <th>Duty</th>
                  <th>OT</th>
                  <th>Entry / Grace (min)</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loadingShifts && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: 20 }}>
                      Loading shifts...
                    </td>
                  </tr>
                )}
                {!loadingShifts && shifts.length === 0 && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: 20, color: 'var(--text-secondary)' }}>
                      No global shifts found.
                    </td>
                  </tr>
                )}
                {!loadingShifts &&
                  shifts.map((s) => (
                    <tr key={s.id} style={{ opacity: s.is_active ? 1 : 0.6 }}>
                      <td style={{ fontWeight: 700 }}>{s.name}</td>
                      <td>
                        {s.start_time} – {s.end_time}
                        {s.crosses_midnight ? ' (+1d)' : ''}
                      </td>
                      <td>{s.duty_minutes} min</td>
                      <td>{s.ot_enabled ? `After ${s.ot_after_minutes}m` : 'Disabled'}</td>
                      <td style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                        -{s.early_entry_minutes}m / +{s.late_entry_minutes}m · Grace {s.checkout_grace_minutes}m
                      </td>
                      <td>
                        <span className={`badge ${s.is_active ? 'badge-success' : 'badge-neutral'}`}>
                          {s.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button
                            type="button"
                            onClick={() => openEditShiftModal(s)}
                            className="btn btn-secondary btn-sm"
                          >
                            <Edit2 size={14} /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleShiftActive(s)}
                            className="btn btn-secondary btn-sm"
                            style={{ color: s.is_active ? 'var(--error)' : 'var(--primary)' }}
                          >
                            {s.is_active ? <PowerOff size={14} /> : <Power size={14} />}
                            {s.is_active ? 'Deactivate' : 'Activate'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showShiftModal && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: 560 }}>
            <div className="modal-header">
              <div>
                <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>
                  {editingShift ? `Edit Shift: ${editingShift.name}` : 'Add Global Shift'}
                </h3>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  Configure shift window, duty duration, OT rules, and grace period
                </span>
              </div>
              <button
                onClick={() => setShowShiftModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleSaveShift}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {!editingShift && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {STANDARD_PRESETS.map((p) => (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => applyShiftPreset(p)}
                        className={`btn btn-sm ${shiftName.trim().toLowerCase() === p.key.toLowerCase() ? 'btn-primary' : 'btn-secondary'}`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                )}

                <div className="filter-group">
                  <label className="filter-label">Shift Name</label>
                  <input
                    type="text"
                    className="input"
                    placeholder="e.g. A, B, C, D, N, G, Single, Additional"
                    value={shiftName}
                    onChange={(e) => setShiftName(e.target.value)}
                    required
                  />
                </div>

                {shiftName.trim().toLowerCase() === 'additional' ? (
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', padding: '8px 10px', borderRadius: 6, background: 'rgba(255,255,255,0.04)' }}>
                    Additional shift has no time boundation (00:00–23:59). Guards can punch in at any time.
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <div className="filter-group">
                      <label className="filter-label">Start Time (HH:mm)</label>
                      <input
                        type="time"
                        className="input"
                        value={shiftStartTime}
                        onChange={(e) => {
                          const val = e.target.value;
                          setShiftStartTime(val);
                          if (shiftEndTime && val) setShiftCrossesMidnight(shiftEndTime < val);
                        }}
                        required
                      />
                    </div>
                    <div className="filter-group">
                      <label className="filter-label">End Time (HH:mm)</label>
                      <input
                        type="time"
                        className="input"
                        value={shiftEndTime}
                        onChange={(e) => {
                          const val = e.target.value;
                          setShiftEndTime(val);
                          if (shiftStartTime && val) setShiftCrossesMidnight(val < shiftStartTime);
                        }}
                        required
                      />
                    </div>
                  </div>
                )}

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={shiftCrossesMidnight}
                    onChange={(e) => setShiftCrossesMidnight(e.target.checked)}
                  />
                  <span style={{ fontWeight: 600 }}>Crosses midnight (night shift)</span>
                </label>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div className="filter-group">
                    <label className="filter-label">Duty Minutes</label>
                    <input
                      type="number"
                      min={1}
                      max={1440}
                      className="input"
                      value={shiftDutyMinutes}
                      onChange={(e) => setShiftDutyMinutes(e.target.value)}
                      required
                    />
                  </div>
                  <div className="filter-group">
                    <label className="filter-label">OT After Minutes</label>
                    <input
                      type="number"
                      min={0}
                      max={1440}
                      className="input"
                      value={shiftOtAfterMinutes}
                      onChange={(e) => setShiftOtAfterMinutes(e.target.value)}
                      disabled={!shiftOtEnabled}
                      required
                    />
                  </div>
                </div>

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={shiftOtEnabled}
                    onChange={(e) => setShiftOtEnabled(e.target.checked)}
                  />
                  <span style={{ fontWeight: 600 }}>Overtime (OT) enabled</span>
                </label>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                  <div className="filter-group">
                    <label className="filter-label">Early Entry (min)</label>
                    <input
                      type="number"
                      min={0}
                      max={720}
                      className="input"
                      value={shiftEarlyEntry}
                      onChange={(e) => setShiftEarlyEntry(e.target.value)}
                      required
                    />
                  </div>
                  <div className="filter-group">
                    <label className="filter-label">Late Entry (min)</label>
                    <input
                      type="number"
                      min={0}
                      max={720}
                      className="input"
                      value={shiftLateEntry}
                      onChange={(e) => setShiftLateEntry(e.target.value)}
                      required
                    />
                  </div>
                  <div className="filter-group">
                    <label className="filter-label">Checkout Grace (min)</label>
                    <input
                      type="number"
                      min={0}
                      max={1440}
                      className="input"
                      value={shiftCheckoutGrace}
                      onChange={(e) => setShiftCheckoutGrace(e.target.value)}
                      required
                    />
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" onClick={() => setShowShiftModal(false)} className="btn btn-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={savingShift} className="btn btn-primary">
                  {savingShift ? 'Saving...' : editingShift ? 'Save Changes' : 'Create Shift'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
