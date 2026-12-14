import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { AdminSite, SupervisorCandidate } from '../types';
import {
  Building2,
  Plus,
  ExternalLink,
  RefreshCw,
  X,
  Navigation,
  Edit2,
  PowerOff,
  Power,
  AlertTriangle,
  CheckCircle,
  Search,
} from 'lucide-react';

interface SitesViewProps {
  sites: AdminSite[];
  onRefreshSites: () => Promise<void>;
}

function generateSiteCodePreview(name: string): string {
  const slug = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return 'SITE_' + (slug.length > 0 ? slug.slice(0, 45) : 'OFFICE');
}

export const SitesView: React.FC<SitesViewProps> = ({ sites, onRefreshSites }) => {
  const [loading, setLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Create Site Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newLatitude, setNewLatitude] = useState('');
  const [newLongitude, setNewLongitude] = useState('');
  const [newRadiusM, setNewRadiusM] = useState('100');
  const [newMatchThreshold, setNewMatchThreshold] = useState('0.38');
  const [newRequiredManpower, setNewRequiredManpower] = useState('');
  const [newSupervisor1, setNewSupervisor1] = useState('');
  const [newSupervisor2, setNewSupervisor2] = useState('');
  const [creating, setCreating] = useState(false);
  const [gettingLocation, setGettingLocation] = useState(false);

  // Supervisor candidates
  const [supervisorCandidates, setSupervisorCandidates] = useState<SupervisorCandidate[]>([]);
  useEffect(() => {
    api
      .getSupervisorCandidates()
      .then(setSupervisorCandidates)
      .catch(() => {});
  }, []);

  // Edit Site Modal State
  const [editingSite, setEditingSite] = useState<AdminSite | null>(null);
  const [editOfficeId, setEditOfficeId] = useState('');
  const [editName, setEditName] = useState('');

  const canRenameSiteCode = (() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('admin_user') || '{}');
      return parsed?.role === 'ADMIN' || parsed?.role === 'SUPER_ADMIN';
    } catch {
      return false;
    }
  })();
  const [editLatitude, setEditLatitude] = useState('');
  const [editLongitude, setEditLongitude] = useState('');
  const [editRadiusM, setEditRadiusM] = useState('100');
  const [editMatchThreshold, setEditMatchThreshold] = useState('0.38');
  const [editRequiredManpower, setEditRequiredManpower] = useState('');
  const [editSupervisor1, setEditSupervisor1] = useState('');
  const [editSupervisor2, setEditSupervisor2] = useState('');
  const [updating, setUpdating] = useState(false);
  const [gettingEditLocation, setGettingEditLocation] = useState(false);

  // Deactivate Conflict Alert State
  const [deactivateError, setDeactivateError] = useState<string | null>(null);
  const [togglingSiteId, setTogglingSiteId] = useState<string | null>(null);

  // Search & Filter State
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'DEACTIVATED'>('ALL');

  const filteredSites = sites.filter((site) => {
    const matchesSearch =
      searchTerm.trim() === '' ||
      site.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      site.office_id.toLowerCase().includes(searchTerm.toLowerCase());
    const isActive = site.is_active !== false;
    const matchesStatus =
      statusFilter === 'ALL' ||
      (statusFilter === 'ACTIVE' && isActive) ||
      (statusFilter === 'DEACTIVATED' && !isActive);
    return matchesSearch && matchesStatus;
  });

  const handleRefresh = async () => {
    setLoading(true);
    setActionError(null);
    await onRefreshSites();
    setLoading(false);
  };

  const handleUseCurrentLocationForCreate = () => {
    if (!navigator.geolocation) {
      alert('Geolocation is not supported by your browser.');
      return;
    }
    setGettingLocation(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setNewLatitude(pos.coords.latitude.toFixed(6));
        setNewLongitude(pos.coords.longitude.toFixed(6));
        setGettingLocation(false);
      },
      (err) => {
        alert(`Failed to get location: ${err.message}`);
        setGettingLocation(false);
      },
      { enableHighAccuracy: true },
    );
  };

  const handleUseCurrentLocationForEdit = () => {
    if (!navigator.geolocation) {
      alert('Geolocation is not supported by your browser.');
      return;
    }
    setGettingEditLocation(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setEditLatitude(pos.coords.latitude.toFixed(6));
        setEditLongitude(pos.coords.longitude.toFixed(6));
        setGettingEditLocation(false);
      },
      (err) => {
        alert(`Failed to get location: ${err.message}`);
        setGettingEditLocation(false);
      },
      { enableHighAccuracy: true },
    );
  };

  const handleCreateSite = async (e: React.FormEvent) => {
    e.preventDefault();
    const lat = parseFloat(newLatitude);
    const lng = parseFloat(newLongitude);
    const rad = parseInt(newRadiusM, 10) || 100;
    const thresholdVal = parseFloat(newMatchThreshold);

    if (isNaN(lat) || isNaN(lng)) {
      alert('Please enter valid numeric latitude and longitude coordinates.');
      return;
    }
    if (isNaN(thresholdVal) || thresholdVal < 0.1 || thresholdVal > 0.99) {
      alert('Please enter a valid face match threshold between 0.10 and 0.99.');
      return;
    }

    try {
      setCreating(true);
      setActionError(null);
      await api.createSite({
        name: newName.trim(),
        latitude: lat,
        longitude: lng,
        radius_m: rad,
        timezone: 'Asia/Kolkata',
        match_threshold: Number(thresholdVal.toFixed(4)),
        required_manpower: newRequiredManpower.trim() ? parseInt(newRequiredManpower, 10) : undefined,
        supervisor_ids: [newSupervisor1, newSupervisor2].filter(Boolean),
      });
      setShowCreateModal(false);
      setNewName('');
      setNewLatitude('');
      setNewLongitude('');
      setNewRadiusM('100');
      setNewMatchThreshold('0.38');
      setNewRequiredManpower('');
      setNewSupervisor1('');
      setNewSupervisor2('');
      setActionSuccess('Office site created successfully!');
      setTimeout(() => setActionSuccess(null), 3000);
      await onRefreshSites();
    } catch (err: any) {
      setActionError(err.message || 'Failed to create site');
    } finally {
      setCreating(false);
    }
  };

  const handleOpenEdit = (site: AdminSite) => {
    setEditingSite(site);
    setEditOfficeId(site.office_id);
    setEditName(site.name);
    setEditLatitude(site.latitude.toString());
    setEditLongitude(site.longitude.toString());
    setEditRadiusM(site.radius_m.toString());
    setEditMatchThreshold((site.match_threshold ?? 0.38).toString());
    setEditRequiredManpower(site.required_manpower != null ? site.required_manpower.toString() : '');
    setEditSupervisor1(site.supervisors?.[0]?.user_id || '');
    setEditSupervisor2(site.supervisors?.[1]?.user_id || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSite) return;

    const lat = parseFloat(editLatitude);
    const lng = parseFloat(editLongitude);
    const rad = parseInt(editRadiusM, 10) || 100;
    const thresholdVal = parseFloat(editMatchThreshold);

    if (isNaN(lat) || isNaN(lng)) {
      alert('Please enter valid numeric latitude and longitude coordinates.');
      return;
    }
    if (isNaN(thresholdVal) || thresholdVal < 0.1 || thresholdVal > 0.99) {
      alert('Please enter a valid face match threshold between 0.10 and 0.99.');
      return;
    }

    try {
      setUpdating(true);
      setActionError(null);
      const trimmedOfficeId = editOfficeId.trim().toUpperCase();
      await api.updateSite(editingSite.office_id, {
        ...(canRenameSiteCode && trimmedOfficeId && trimmedOfficeId !== editingSite.office_id
          ? { office_id: trimmedOfficeId }
          : {}),
        name: editName.trim(),
        latitude: lat,
        longitude: lng,
        radius_m: rad,
        match_threshold: Number(thresholdVal.toFixed(4)),
        required_manpower: editRequiredManpower.trim() ? parseInt(editRequiredManpower, 10) : null,
        supervisor_ids: Array.from(new Set([editSupervisor1, editSupervisor2].filter(Boolean))),
      });
      setEditingSite(null);
      setActionSuccess(`Site '${editName.trim()}' updated successfully!`);
      setTimeout(() => setActionSuccess(null), 3000);
      await onRefreshSites();
    } catch (err: any) {
      setActionError(err.message || 'Failed to update site');
    } finally {
      setUpdating(false);
    }
  };

  const handleToggleActive = async (site: AdminSite) => {
    setDeactivateError(null);
    const isCurrentlyActive = site.is_active !== false;

    if (isCurrentlyActive) {
      const confirmDeactivate = window.confirm(
        `Are you sure you want to deactivate '${site.name}' (${site.office_id})?\nEmployees will not be able to punch at this location while deactivated.`,
      );
      if (!confirmDeactivate) return;

      try {
        setTogglingSiteId(site.office_id);
        await api.deactivateSite(site.office_id);
        setActionSuccess(`Site '${site.name}' deactivated successfully.`);
        setTimeout(() => setActionSuccess(null), 3000);
        await onRefreshSites();
      } catch (err: any) {
        setDeactivateError(err.message || 'Failed to deactivate site.');
      } finally {
        setTogglingSiteId(null);
      }
    } else {
      try {
        setTogglingSiteId(site.office_id);
        await api.activateSite(site.office_id);
        setActionSuccess(`Site '${site.name}' re-activated successfully.`);
        setTimeout(() => setActionSuccess(null), 3000);
        await onRefreshSites();
      } catch (err: any) {
        setActionError(err.message || 'Failed to activate site.');
      } finally {
        setTogglingSiteId(null);
      }
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Office Site Locations</h2>
            <p className="card-subtitle">
              Configured geofenced locations with customizable coordinates and boundaries
            </p>
          </div>
          <div style={{ display: 'flex', gap: 12 }}>
            <button
              onClick={() => {
                setActionError(null);
                setShowCreateModal(true);
              }}
              className="btn btn-primary"
            >
              <Plus size={16} /> Create New Site
            </button>
            <button
              onClick={handleRefresh}
              disabled={loading}
              className="btn btn-secondary"
            >
              <RefreshCw size={16} className={loading ? 'spin' : ''} /> Refresh
            </button>
          </div>
        </div>

        {actionSuccess && (
          <div style={{ padding: '12px 24px', background: 'var(--success-bg, #ecfdf5)', color: 'var(--success, #059669)', fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle size={16} /> {actionSuccess}
          </div>
        )}

        {actionError && (
          <div style={{ padding: '12px 24px', background: 'var(--error-bg)', color: 'var(--error)', fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={16} /> {actionError}
          </div>
        )}

        {deactivateError && (
          <div style={{ padding: '14px 24px', background: '#fff1f2', borderLeft: '4px solid #e11d48', color: '#9f1239', fontSize: '0.88rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <AlertTriangle size={18} color="#e11d48" />
              <span>{deactivateError}</span>
            </div>
            <button
              onClick={() => setDeactivateError(null)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9f1239', fontWeight: 600 }}
            >
              Dismiss
            </button>
          </div>
        )}

        <div style={{ padding: '16px 24px', display: 'flex', gap: 12, alignItems: 'center', borderBottom: '1px solid var(--border-color)', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
            <Search size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
            <input
              type="text"
              placeholder="Search by site code or name..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="form-input"
              style={{ paddingLeft: 36, width: '100%' }}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="form-input"
              style={{ width: 'auto', minWidth: 130 }}
            >
              <option value="ALL">All Sites</option>
              <option value="ACTIVE">Active</option>
              <option value="DEACTIVATED">Deactivated</option>
            </select>
          </div>
        </div>

        <div className="table-responsive">
          <table className="data-table">
            <thead>
              <tr>
                <th>Site Code</th>
                <th>Site Name</th>
                <th>GPS Coordinates</th>
                <th>Geofence Radius</th>
                <th>Face Threshold</th>
                <th>Manpower (Working / Req)</th>
                <th>Status</th>
                <th>Timezone</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredSites.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: '32px', color: 'var(--text-secondary)' }}>
                    No office sites match the current filters.
                  </td>
                </tr>
              ) : (
                filteredSites.map((site) => {
                  const isActive = site.is_active !== false;
                  return (
                    <tr key={site.office_id} style={{ opacity: isActive ? 1 : 0.65 }}>
                      <td>
                        <span style={{ fontWeight: 700, fontFamily: 'monospace', color: 'var(--primary)' }}>
                          {site.office_id}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <Building2 size={16} color="var(--primary)" />
                          <span style={{ fontWeight: 600 }}>{site.name}</span>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: '0.85rem', fontFamily: 'monospace' }}>
                            {site.latitude.toFixed(5)}, {site.longitude.toFixed(5)}
                          </span>
                          <a
                            href={`https://www.google.com/maps/search/?api=1&query=${site.latitude},${site.longitude}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Open in Google Maps"
                            style={{ color: 'var(--primary)', display: 'inline-flex', alignItems: 'center' }}
                          >
                            <ExternalLink size={14} />
                          </a>
                        </div>
                      </td>
                      <td>
                        <span className="badge badge-office">{site.radius_m}m</span>
                      </td>
                      <td>
                        <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, monospace', fontWeight: 600, fontSize: '0.88rem' }}>
                          {(site.match_threshold ?? 0.38).toFixed(2)}
                        </span>
                      </td>
                      <td>
                        <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>
                          {site.current_manpower ?? 0} / {site.required_manpower != null ? site.required_manpower : '—'}
                        </span>
                      </td>
                      <td>
                        {isActive ? (
                          <span className="badge badge-office" style={{ background: '#ecfdf5', color: '#059669', border: '1px solid #a7f3d0' }}>
                            Active
                          </span>
                        ) : (
                          <span className="badge badge-employee" style={{ background: '#f3f4f6', color: '#6b7280', border: '1px solid #e5e7eb' }}>
                            Deactivated
                          </span>
                        )}
                      </td>
                      <td>
                        <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                          {site.timezone || 'Asia/Kolkata'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: 8, justifyContent: 'flex-end' }}>
                          <button
                            onClick={() => handleOpenEdit(site)}
                            className="btn btn-secondary btn-sm"
                            title="Edit site name, GPS coordinates, and radius"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            <Edit2 size={13} /> Edit
                          </button>
                          {isActive ? (
                            <button
                              onClick={() => handleToggleActive(site)}
                              disabled={togglingSiteId === site.office_id}
                              className="btn btn-secondary btn-sm"
                              title="Deactivate site (blocked if employees are assigned)"
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#e11d48', borderColor: '#fecdd3' }}
                            >
                              <PowerOff size={13} /> Deactivate
                            </button>
                          ) : (
                            <button
                              onClick={() => handleToggleActive(site)}
                              disabled={togglingSiteId === site.office_id}
                              className="btn btn-secondary btn-sm"
                              title="Re-activate site for employee punches"
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#059669', borderColor: '#a7f3d0' }}
                            >
                              <Power size={13} /> Activate
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Site Modal */}
      {showCreateModal && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Create New Office Site</h3>
              <button
                onClick={() => setShowCreateModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleCreateSite}>
              <div className="modal-body">
                <div className="filter-group">
                  <label className="filter-label">Site Name</label>
                  <input
                    type="text"
                    className="input"
                    placeholder="e.g. Mumbai Regional Office"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    required
                  />
                </div>

                <div className="filter-group">
                  <label className="filter-label">Site Code (Auto-generated)</label>
                  <input
                    type="text"
                    className="input"
                    value={newName.trim() ? generateSiteCodePreview(newName) : 'SITE_...'}
                    disabled
                    style={{ background: '#f8fafc', color: 'var(--text-secondary)', fontFamily: 'monospace' }}
                  />
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                    Site code is permanent and generated automatically from the site name.
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
                  <button
                    type="button"
                    onClick={handleUseCurrentLocationForCreate}
                    disabled={gettingLocation}
                    className="btn btn-secondary btn-sm"
                  >
                    <Navigation size={14} /> {gettingLocation ? 'Acquiring GPS...' : 'Use Current Coordinates'}
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div className="filter-group">
                    <label className="filter-label">Latitude</label>
                    <input
                      type="number"
                      step="any"
                      className="input"
                      placeholder="e.g. 19.076000"
                      value={newLatitude}
                      onChange={(e) => setNewLatitude(e.target.value)}
                      required
                    />
                  </div>
                  <div className="filter-group">
                    <label className="filter-label">Longitude</label>
                    <input
                      type="number"
                      step="any"
                      className="input"
                      placeholder="e.g. 72.877700"
                      value={newLongitude}
                      onChange={(e) => setNewLongitude(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div className="filter-group">
                    <label className="filter-label">Geofence Radius (meters)</label>
                    <input
                      type="number"
                      className="input"
                      value={newRadiusM}
                      onChange={(e) => setNewRadiusM(e.target.value)}
                      required
                      min={10}
                      max={10000}
                    />
                  </div>
                  <div className="filter-group">
                    <label className="filter-label">Face Match Threshold (0.10 – 0.99)</label>
                    <input
                      type="number"
                      step="0.01"
                      className="input"
                      value={newMatchThreshold}
                      onChange={(e) => setNewMatchThreshold(e.target.value)}
                      required
                      min={0.1}
                      max={0.99}
                    />
                  </div>
                </div>

                <div className="filter-group">
                  <label className="filter-label">Required Manpower (Optional)</label>
                  <input
                    type="number"
                    className="input"
                    placeholder="e.g. 15"
                    value={newRequiredManpower}
                    onChange={(e) => setNewRequiredManpower(e.target.value)}
                    min={0}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div className="filter-group">
                    <label className="filter-label">Supervisor 1 (Optional)</label>
                    <select
                      className="input"
                      value={newSupervisor1}
                      onChange={(e) => setNewSupervisor1(e.target.value)}
                    >
                      <option value="">— None —</option>
                      {supervisorCandidates
                        .filter((u) => u.user_id !== newSupervisor2)
                        .map((u) => (
                          <option key={u.user_id} value={u.user_id}>
                            {u.name} ({u.user_id}) · {u.role}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="filter-group">
                    <label className="filter-label">Supervisor 2 (Optional)</label>
                    <select
                      className="input"
                      value={newSupervisor2}
                      onChange={(e) => setNewSupervisor2(e.target.value)}
                    >
                      <option value="">— None —</option>
                      {supervisorCandidates
                        .filter((u) => u.user_id !== newSupervisor1)
                        .map((u) => (
                          <option key={u.user_id} value={u.user_id}>
                            {u.name} ({u.user_id}) · {u.role}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="btn btn-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating || !newName.trim()}
                  className="btn btn-primary"
                >
                  {creating ? 'Creating...' : 'Create Office Site'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Site Modal */}
      {editingSite && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <div>
                <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Edit Office Site</h3>
                <span style={{ fontSize: '0.78rem', fontFamily: 'monospace', color: 'var(--text-secondary)' }}>
                  Code: {editingSite.office_id}{canRenameSiteCode ? '' : ' (Locked)'}
                </span>
              </div>
              <button
                onClick={() => setEditingSite(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleSaveEdit}>
              <div className="modal-body">
                {canRenameSiteCode && (
                  <div className="filter-group">
                    <label className="filter-label">Site Code</label>
                    <input
                      type="text"
                      className="input"
                      value={editOfficeId}
                      onChange={(e) => setEditOfficeId(e.target.value.toUpperCase())}
                      required
                      style={{ fontFamily: 'monospace' }}
                    />
                  </div>
                )}
                <div className="filter-group">
                  <label className="filter-label">Site Name</label>
                  <input
                    type="text"
                    className="input"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    required
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
                  <button
                    type="button"
                    onClick={handleUseCurrentLocationForEdit}
                    disabled={gettingEditLocation}
                    className="btn btn-secondary btn-sm"
                  >
                    <Navigation size={14} /> {gettingEditLocation ? 'Acquiring GPS...' : 'Use Current Coordinates'}
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div className="filter-group">
                    <label className="filter-label">Latitude</label>
                    <input
                      type="number"
                      step="any"
                      className="input"
                      value={editLatitude}
                      onChange={(e) => setEditLatitude(e.target.value)}
                      required
                    />
                  </div>
                  <div className="filter-group">
                    <label className="filter-label">Longitude</label>
                    <input
                      type="number"
                      step="any"
                      className="input"
                      value={editLongitude}
                      onChange={(e) => setEditLongitude(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div className="filter-group">
                    <label className="filter-label">Geofence Radius (meters)</label>
                    <input
                      type="number"
                      className="input"
                      value={editRadiusM}
                      onChange={(e) => setEditRadiusM(e.target.value)}
                      required
                      min={10}
                      max={10000}
                    />
                  </div>
                  <div className="filter-group">
                    <label className="filter-label">Face Match Threshold (0.10 – 0.99)</label>
                    <input
                      type="number"
                      step="0.01"
                      className="input"
                      value={editMatchThreshold}
                      onChange={(e) => setEditMatchThreshold(e.target.value)}
                      required
                      min={0.1}
                      max={0.99}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div className="filter-group">
                    <label className="filter-label">Currently Working (Auto)</label>
                    <input
                      type="number"
                      className="input"
                      value={editingSite.current_manpower ?? 0}
                      disabled
                      style={{ background: '#f8fafc', color: 'var(--text-secondary)' }}
                    />
                  </div>
                  <div className="filter-group">
                    <label className="filter-label">Required Manpower</label>
                    <input
                      type="number"
                      className="input"
                      placeholder="e.g. 15"
                      value={editRequiredManpower}
                      onChange={(e) => setEditRequiredManpower(e.target.value)}
                      min={0}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div className="filter-group">
                    <label className="filter-label">Supervisor 1 (Optional)</label>
                    <select
                      className="input"
                      value={editSupervisor1}
                      onChange={(e) => setEditSupervisor1(e.target.value)}
                    >
                      <option value="">— None —</option>
                      {supervisorCandidates
                        .filter((u) => u.user_id !== editSupervisor2)
                        .map((u) => (
                          <option key={u.user_id} value={u.user_id}>
                            {u.name} ({u.user_id}) · {u.role}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="filter-group">
                    <label className="filter-label">Supervisor 2 (Optional)</label>
                    <select
                      className="input"
                      value={editSupervisor2}
                      onChange={(e) => setEditSupervisor2(e.target.value)}
                    >
                      <option value="">— None —</option>
                      {supervisorCandidates
                        .filter((u) => u.user_id !== editSupervisor1)
                        .map((u) => (
                          <option key={u.user_id} value={u.user_id}>
                            {u.name} ({u.user_id}) · {u.role}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  onClick={() => setEditingSite(null)}
                  className="btn btn-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updating || !editName.trim()}
                  className="btn btn-primary"
                >
                  {updating ? 'Saving Changes...' : 'Save Site Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
