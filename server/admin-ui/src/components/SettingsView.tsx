import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { AuthSession, PermissionDefinition, RoleDto, hasPermission } from '../types';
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
} from 'lucide-react';

interface SettingsViewProps {
  session: AuthSession;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ session }) => {
  const canManageSettings = hasPermission(session.user, 'settings.manage');
  const canManageRoles = hasPermission(session.user, 'roles.manage');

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

  // Create/Edit Role modal state
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleDto | null>(null);
  const [roleName, setRoleName] = useState('');
  const [roleDesc, setRoleDesc] = useState('');
  const [roleCaptureEvidence, setRoleCaptureEvidence] = useState(false);
  const [rolePermissions, setRolePermissions] = useState<string[]>([]);
  const [savingRole, setSavingRole] = useState(false);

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

  useEffect(() => {
    loadAppVersion();
    loadEvidenceSettings();
    loadRolesAndCatalog();
  }, [canManageSettings, canManageRoles]);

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
    setRolePermissions([]);
    setError(null);
    setShowRoleModal(true);
  };

  const openEditRoleModal = (role: RoleDto) => {
    setEditingRole(role);
    setRoleName(role.name);
    setRoleDesc(role.description || '');
    setRoleCaptureEvidence(role.capture_evidence);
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
          permissions: rolePermissions,
        });
        showNotice(`Role "${editingRole.name}" updated.`);
      } else {
        await api.createRole({
          name: roleName.trim().toUpperCase(),
          description: roleDesc.trim() || undefined,
          capture_evidence: roleCaptureEvidence,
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

          <form onSubmit={handleSaveRelease} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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

          <form onSubmit={handleSaveRetention} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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
                              cursor: isSuperAdmin ? 'not-allowed' : 'pointer',
                              opacity: isSuperAdmin ? 0.6 : 1,
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={role.capture_evidence}
                              disabled={isSuperAdmin || togglingEvidenceId === role.id}
                              onChange={() => handleToggleEvidence(role)}
                            />
                            <span>
                              {role.capture_evidence ? 'Enabled' : 'Disabled'}
                              {isSuperAdmin ? ' (locked)' : ''}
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
    </div>
  );
};
