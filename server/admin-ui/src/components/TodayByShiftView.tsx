import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { AdminSite, AuthSession, TodayByShiftSite, hasPermission } from '../types';
import { AlertTriangle, Clock, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';

function getTodayKolkata(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function formatIstTime(iso: string | null): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(iso));
}

export const TodayByShiftView: React.FC<{ sites: AdminSite[]; session: AuthSession }> = ({
  sites,
  session,
}) => {
  const canDelete = hasPermission(session.user, 'punches.delete');
  const [date, setDate] = useState(getTodayKolkata);
  const [selectedSite, setSelectedSite] = useState('');
  const [siteData, setSiteData] = useState<TodayByShiftSite[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getTodayByShift({
        date,
        site_codes: selectedSite ? [selectedSite] : undefined,
      });
      setSiteData(res.sites);
    } catch (err: any) {
      setError(err.message || 'Failed to load today attendance by shift');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [date, selectedSite]);

  const handleDelete = async (punchUuid: string, userName: string) => {
    const reason = window.prompt(`Delete shift punch (IN & OUT) for ${userName}?\nEnter required reason:`);
    if (reason === null) return;
    if (!reason.trim()) {
      setError('A reason is required to delete a punch.');
      return;
    }
    try {
      await api.deletePunch(punchUuid, reason.trim());
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to delete punch');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card" style={{ padding: '14px 20px', display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="filter-group">
            <label className="filter-label">Shift Date</label>
            <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="filter-group" style={{ minWidth: 220 }}>
            <label className="filter-label">Site</label>
            <select className="input" value={selectedSite} onChange={(e) => setSelectedSite(e.target.value)}>
              <option value="">All Accessible Sites</option>
              {sites.map((s) => (
                <option key={s.office_id} value={s.office_id}>
                  {s.name} ({s.office_id})
                </option>
              ))}
            </select>
          </div>
        </div>
        <button type="button" onClick={loadData} className="btn btn-secondary">
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      {error && (
        <div className="alert alert-error">
          <AlertTriangle size={16} />
          <span>{error}</span>
        </div>
      )}

      {loading && <div className="card" style={{ padding: 24, textAlign: 'center' }}>Loading...</div>}

      {!loading &&
        siteData.map((site) => (
          <div key={site.site_code} className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">{site.site_name} ({site.site_code})</h2>
                <p className="card-subtitle">Shift-grouped attendance and rejected punches for {date}</p>
              </div>
            </div>

            <div style={{ padding: '16px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
              {site.shifts.length === 0 && (
                <div style={{ color: 'var(--text-secondary)' }}>No shifts or punches for this site.</div>
              )}

              {site.shifts.map((grp) => (
                <div key={`${site.site_code}-${grp.shift_id ?? grp.shift_name}`} style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
                  <div style={{ padding: '10px 14px', background: '#f8fafc', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Clock size={15} color="var(--primary)" />
                      <strong>Shift {grp.shift_name}</strong>
                      {grp.start_time && (
                        <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                          ({grp.start_time} – {grp.end_time})
                        </span>
                      )}
                    </div>
                    <span className="badge badge-neutral">{grp.records.length} marked</span>
                  </div>

                  {grp.records.length === 0 ? (
                    <div style={{ padding: 12, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>No punches recorded.</div>
                  ) : (
                    <div className="table-container">
                      <table className="table">
                        <thead>
                          <tr>
                            <th>Employee</th>
                            <th>IN</th>
                            <th>OUT</th>
                            <th>OT (min)</th>
                            <th>Status</th>
                            {canDelete && <th style={{ textAlign: 'right' }}>Action</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {grp.records.map((rec) => (
                            <tr key={`${rec.user_id}-${rec.in_punch_uuid}`}>
                              <td>
                                <strong>{rec.user_name}</strong>{' '}
                                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>({rec.user_id})</span>
                              </td>
                              <td>{formatIstTime(rec.in_time_utc)}</td>
                              <td>{formatIstTime(rec.out_time_utc)}</td>
                              <td>{rec.ot_minutes > 0 ? `${rec.ot_minutes}m` : '0'}</td>
                              <td>
                                <span className={`badge ${rec.status === 'COMPLETE' ? 'badge-success' : rec.status === 'MISSED_PUNCH' ? 'badge-error' : 'badge-neutral'}`}>
                                  {rec.status}
                                </span>
                              </td>
                              {canDelete && (
                                <td style={{ textAlign: 'right' }}>
                                  {rec.in_punch_uuid && (
                                    <button
                                      type="button"
                                      onClick={() => handleDelete(rec.in_punch_uuid!, rec.user_name)}
                                      className="btn btn-secondary btn-sm"
                                      style={{ color: 'var(--error)' }}
                                    >
                                      <Trash2 size={13} /> Delete
                                    </button>
                                  )}
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ))}

              {site.rejected_punches.length > 0 && (
                <div style={{ border: '1px solid #fecaca', borderRadius: 10, overflow: 'hidden' }}>
                  <div style={{ padding: '10px 14px', background: '#fef2f2', borderBottom: '1px solid #fecaca', display: 'flex', alignItems: 'center', gap: 8, color: '#dc2626', fontWeight: 700 }}>
                    <ShieldAlert size={15} />
                    <span>Rejected Punches ({site.rejected_punches.length})</span>
                  </div>
                  <div className="table-container">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Employee</th>
                          <th>Shift</th>
                          <th>Type</th>
                          <th>Code</th>
                          <th>Reason</th>
                          <th>Time</th>
                        </tr>
                      </thead>
                      <tbody>
                        {site.rejected_punches.map((rp) => (
                          <tr key={rp.id}>
                            <td>{rp.user_name} ({rp.user_id})</td>
                            <td>{rp.shift_name || '—'}</td>
                            <td>{rp.type}</td>
                            <td style={{ fontFamily: 'monospace', color: '#dc2626', fontWeight: 600 }}>{rp.rejection_code}</td>
                            <td style={{ fontSize: '0.85rem' }}>{rp.rejection_reason}</td>
                            <td style={{ fontSize: '0.82rem' }}>{formatIstTime(rp.punch_time_utc)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        ))}
    </div>
  );
};
