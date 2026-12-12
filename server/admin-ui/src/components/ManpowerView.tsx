import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { ManpowerHistoryRow, ManpowerPageResponse } from '../types';
import { Users, Calendar, History, Save, AlertTriangle, CheckCircle, Lock, Plus, Minus, X } from 'lucide-react';

function getTodayKolkata(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export const ManpowerView: React.FC = () => {
  const [sites, setSites] = useState<{ office_id: string; name: string }[]>([]);
  const [selectedSite, setSelectedSite] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>(getTodayKolkata);
  const [data, setData] = useState<ManpowerPageResponse | null>(null);
  const [history, setHistory] = useState<ManpowerHistoryRow[]>([]);
  const [drafts, setDrafts] = useState<Record<number, { approved: string; required: string }>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [addShiftName, setAddShiftName] = useState<string>('A');
  const [addRequiredCount, setAddRequiredCount] = useState<string>('1');
  const [adding, setAdding] = useState(false);

  const FALLBACK_PRESETS = [
    { name: 'A', start_time: '07:00', end_time: '15:00', crosses_midnight: false, ot_enabled: true, configured: false },
    { name: 'B', start_time: '14:00', end_time: '22:00', crosses_midnight: false, ot_enabled: true, configured: false },
    { name: 'C', start_time: '22:00', end_time: '06:00', crosses_midnight: true, ot_enabled: true, configured: false },
    { name: 'D', start_time: '08:00', end_time: '20:00', crosses_midnight: false, ot_enabled: true, configured: false },
    { name: 'N', start_time: '21:00', end_time: '09:00', crosses_midnight: true, ot_enabled: true, configured: false },
    { name: 'G', start_time: '09:00', end_time: '18:00', crosses_midnight: false, ot_enabled: false, configured: false },
    { name: 'Single', start_time: '09:00', end_time: '18:00', crosses_midnight: false, ot_enabled: false, configured: false },
    { name: 'Additional', start_time: '00:00', end_time: '23:59', crosses_midnight: false, ot_enabled: false, configured: false },
  ];
  const presetOptions = data?.available_presets && data.available_presets.length > 0 ? data.available_presets : FALLBACK_PRESETS;

  useEffect(() => {
    api
      .getManpowerSites()
      .then((list) => {
        setSites(list);
        if (list.length > 0) {
          setSelectedSite((prev) => prev || list[0].office_id);
        }
      })
      .catch((err) => setError(err.message || 'Failed to load sites'));
  }, []);

  const loadSiteData = async (siteCode: string, date: string) => {
    if (!siteCode) return;
    setLoading(true);
    setError(null);
    try {
      const [mp, hist] = await Promise.all([
        api.getManpower(siteCode, date),
        api.getManpowerHistory(siteCode, undefined, 100),
      ]);
      setData(mp);
      setHistory(hist);
      const nextDrafts: Record<number, { approved: string; required: string }> = {};
      for (const s of mp.shifts) {
        nextDrafts[s.shift_id] = {
          approved: s.approved_count !== null ? String(s.approved_count) : '',
          required: s.required_count !== null ? String(s.required_count) : '',
        };
      }
      setDrafts(nextDrafts);
    } catch (err: any) {
      setError(err.message || 'Failed to load manpower data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedSite) {
      loadSiteData(selectedSite, selectedDate);
    }
  }, [selectedSite, selectedDate]);

  const handleDraftChange = (shiftId: number, field: 'approved' | 'required', value: string) => {
    setDrafts((prev) => ({
      ...prev,
      [shiftId]: {
        approved: field === 'approved' ? value : prev[shiftId]?.approved ?? '',
        required: field === 'required' ? value : prev[shiftId]?.required ?? '',
      },
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data || data.is_past_date) return;

    const entries: { shift_id: number; approved_count: number; required_count: number }[] = [];
    for (const s of data.shifts) {
      const d = drafts[s.shift_id];
      if (!d || d.required.trim() === '') {
        continue;
      }
      const required = parseInt(d.required, 10);
      if (isNaN(required) || required < 0) {
        setError(`Invalid required count for shift '${s.name}'. Must be a non-negative integer.`);
        return;
      }
      entries.push({
        shift_id: s.shift_id,
        approved_count: required,
        required_count: required,
      });
    }

    if (entries.length === 0) {
      setError('Enter required count for at least one shift.');
      return;
    }

    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await api.saveManpower({
        site_code: data.site_code,
        effective_from: selectedDate,
        entries,
      });
      setSuccess(`Manpower saved effective from ${selectedDate}.`);
      await loadSiteData(selectedSite, selectedDate);
    } catch (err: any) {
      setError(err.message || 'Failed to save manpower');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStep = async (shiftId: number, currentStr: string, delta: number) => {
    if (!data || data.is_past_date || saving) return;
    const current = parseInt(currentStr, 10);
    const next = Math.max(0, (isNaN(current) ? 0 : current) + delta);
    handleDraftChange(shiftId, 'required', String(next));
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await api.saveManpower({
        site_code: data.site_code,
        effective_from: selectedDate,
        entries: [{ shift_id: shiftId, approved_count: next, required_count: next }],
      });
      setSuccess(`Updated required count to ${next} (effective ${selectedDate}).`);
      await loadSiteData(selectedSite, selectedDate);
    } catch (err: any) {
      setError(err.message || 'Failed to update manpower');
    } finally {
      setSaving(false);
    }
  };

  const openAddShiftModal = () => {
    const firstUnconfigured = presetOptions.find((p) => !p.configured) || presetOptions[0];
    setAddShiftName(firstUnconfigured?.name || 'A');
    setAddRequiredCount('1');
    setError(null);
    setShowAddModal(true);
  };

  const handleAddShiftSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSite || data?.is_past_date) return;
    const count = parseInt(addRequiredCount, 10);
    if (isNaN(count) || count < 0) {
      setError('Required count must be a non-negative integer.');
      return;
    }
    setAdding(true);
    setError(null);
    setSuccess(null);
    try {
      await api.saveManpower({
        site_code: selectedSite,
        effective_from: selectedDate,
        entries: [{ shift_name: addShiftName, approved_count: count, required_count: count }],
      });
      setShowAddModal(false);
      setSuccess(`Added shift ${addShiftName} (${count} required) effective ${selectedDate}.`);
      await loadSiteData(selectedSite, selectedDate);
    } catch (err: any) {
      setError(err.message || 'Failed to add shift manpower');
    } finally {
      setAdding(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Shift Manpower</h1>
          <p className="page-subtitle">
            Configure approved and required manpower per shift. Figures carry forward from their effective date.
          </p>
        </div>
      </div>

      {error && (
        <div className="alert alert-error">
          <AlertTriangle size={18} />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="alert alert-success">
          <CheckCircle size={18} />
          <span>{success}</span>
        </div>
      )}

      <div className="card">
        <div
          style={{
            padding: '16px 24px',
            display: 'flex',
            gap: 16,
            flexWrap: 'wrap',
            alignItems: 'flex-end',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div className="filter-group" style={{ minWidth: 240 }}>
            <label className="filter-label">Office Site</label>
            <select
              className="input"
              value={selectedSite}
              onChange={(e) => setSelectedSite(e.target.value)}
            >
              {sites.length === 0 && <option value="">No accessible sites</option>}
              {sites.map((s) => (
                <option key={s.office_id} value={s.office_id}>
                  {s.name} ({s.office_id})
                </option>
              ))}
            </select>
          </div>

          <div className="filter-group">
            <label className="filter-label">
              <Calendar size={13} style={{ display: 'inline', marginRight: 4 }} />
              Effective Date
            </label>
            <input
              type="date"
              className="input"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
            />
          </div>

          {selectedSite && !data?.is_past_date && (
            <div style={{ marginLeft: 'auto' }}>
              <button type="button" className="btn btn-primary" onClick={openAddShiftModal}>
                <Plus size={16} /> Add Shift
              </button>
            </div>
          )}

          {data?.is_past_date && (
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '8px 12px',
                borderRadius: 8,
                background: 'rgba(245, 158, 11, 0.12)',
                color: '#b45309',
                fontSize: '0.85rem',
                fontWeight: 600,
              }}
            >
              <Lock size={15} />
              <span>Past dates are read-only (Today: {data.today})</span>
            </div>
          )}
        </div>

        <form onSubmit={handleSave}>
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>Shift</th>
                  <th>Timing</th>
                  <th>Duty / OT</th>
                  <th>Effective Status</th>
                  <th style={{ width: 140 }}>Required</th>
                </tr>
              </thead>
              <tbody>
                {loading && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', padding: 24 }}>
                      Loading shifts...
                    </td>
                  </tr>
                )}
                {!loading && data && data.shifts.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--text-secondary)' }}>
                      No shifts added for this site yet. Click <strong>+ Add Shift</strong> above to pick a shift and set its required count.
                    </td>
                  </tr>
                )}
                {!loading &&
                  data?.shifts.map((shift) => {
                    const draft = drafts[shift.shift_id] || { approved: '', required: '' };
                    return (
                      <tr key={shift.shift_id}>
                        <td style={{ fontWeight: 700 }}>{shift.name}</td>
                        <td>
                          {shift.start_time} – {shift.end_time}
                          {shift.crosses_midnight ? ' (+1d)' : ''}
                        </td>
                        <td style={{ fontSize: '0.85rem' }}>
                          {(shift.duty_minutes / 60).toFixed(shift.duty_minutes % 60 === 0 ? 0 : 1)}h
                          {' · '}
                          {shift.ot_enabled ? 'OT Enabled' : 'No OT'}
                        </td>
                        <td style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                          {shift.effective_from ? (
                            shift.effective_from === selectedDate ? (
                              <span style={{ color: 'var(--primary)', fontWeight: 600 }}>
                                Set on {shift.effective_from}
                              </span>
                            ) : (
                              <span>Carried forward from {shift.effective_from}</span>
                            )
                          ) : (
                            <span>No figure set (unlocked)</span>
                          )}
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={data.is_past_date || saving}
                              onClick={() => handleQuickStep(shift.shift_id, draft.required, -1)}
                              title="Decrease by 1"
                            >
                              <Minus size={14} />
                            </button>
                            <input
                              type="number"
                              min={0}
                              className="input"
                              style={{ width: 72, textAlign: 'center' }}
                              placeholder="—"
                              disabled={data.is_past_date}
                              value={draft.required}
                              onChange={(e) => handleDraftChange(shift.shift_id, 'required', e.target.value)}
                            />
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={data.is_past_date || saving}
                              onClick={() => handleQuickStep(shift.shift_id, draft.required, 1)}
                              title="Increase by 1"
                            >
                              <Plus size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>

          {data && data.shifts.length > 0 && !data.is_past_date && (
            <div style={{ padding: '14px 24px', display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid var(--border)' }}>
              <button type="submit" disabled={saving} className="btn btn-primary">
                <Save size={16} />
                {saving ? 'Saving...' : `Save Effective ${selectedDate}`}
              </button>
            </div>
          )}
        </form>
      </div>

      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <History size={20} color="var(--primary)" />
            <div>
              <h2 className="card-title">Manpower Change History</h2>
              <p className="card-subtitle">Audit log of approved and required headcount changes for {selectedSite || 'site'}</p>
            </div>
          </div>
        </div>
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>Effective From</th>
                <th>Shift</th>
                <th>Required</th>
                <th>Updated By</th>
                <th>Updated At</th>
              </tr>
            </thead>
            <tbody>
              {history.length === 0 && (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', padding: 20, color: 'var(--text-secondary)' }}>
                    No manpower changes recorded yet.
                  </td>
                </tr>
              )}
              {history.map((h) => (
                <tr key={h.id}>
                  <td style={{ fontWeight: 600 }}>{h.effective_from}</td>
                  <td>
                    <span className="badge badge-neutral">
                      <Users size={12} style={{ marginRight: 4 }} />
                      {h.shift_name}
                    </span>
                  </td>
                  <td>{h.required_count}</td>
                  <td>{h.updated_by_name ? `${h.updated_by_name} (${h.updated_by})` : h.updated_by || '—'}</td>
                  <td style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    {new Date(h.updated_at).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {showAddModal && (
        <div className="modal-overlay" onClick={() => setShowAddModal(false)}>
          <div className="modal-content" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0 }}>Add Shift Manpower ({selectedSite})</h3>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  Select a shift and set required headcount effective from {selectedDate}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleAddShiftSubmit}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="filter-group">
                  <label className="filter-label">Select Shift</label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {presetOptions.map((p) => (
                      <button
                        key={p.name}
                        type="button"
                        onClick={() => setAddShiftName(p.name)}
                        className={`btn btn-sm ${addShiftName.toLowerCase() === p.name.toLowerCase() ? 'btn-primary' : 'btn-secondary'}`}
                      >
                        {p.name} ({p.name.toLowerCase() === 'additional' ? 'Anytime' : `${p.start_time}–${p.end_time}`})
                      </button>
                    ))}
                  </div>
                </div>
                <div className="filter-group">
                  <label className="filter-label">Required Manpower Count</label>
                  <input
                    type="number"
                    min={0}
                    className="input"
                    value={addRequiredCount}
                    onChange={(e) => setAddRequiredCount(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowAddModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={adding}>
                  {adding ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
