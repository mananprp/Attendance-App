import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { AdminSite, ShortageReportRow } from '../types';
import { Download, AlertTriangle, RefreshCw } from 'lucide-react';

function getTodayKolkata(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

const FLAG_STYLES: Record<ShortageReportRow['flag'], { bg: string; color: string; label: string }> = {
  GREEN: { bg: '#ecfdf5', color: '#059669', label: 'GREEN' },
  YELLOW: { bg: '#fffbeb', color: '#b45309', label: 'YELLOW' },
  RED: { bg: '#fef2f2', color: '#dc2626', label: 'RED' },
  UPCOMING: { bg: '#eff6ff', color: '#1d4ed8', label: 'Upcoming' },
};

export const ShortageReportView: React.FC<{ sites: AdminSite[] }> = ({ sites }) => {
  const [date, setDate] = useState(getTodayKolkata);
  const [selectedSite, setSelectedSite] = useState('');
  const [rows, setRows] = useState<ShortageReportRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getShortageReport({
        date,
        site_codes: selectedSite ? [selectedSite] : undefined,
      });
      setRows(res.rows);
    } catch (err: any) {
      setError(err.message || 'Failed to load shortage report');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [date, selectedSite]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card">
        <div
          style={{
            padding: '16px 24px',
            display: 'flex',
            gap: 12,
            flexWrap: 'wrap',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div className="filter-group">
              <label className="filter-label">Shift Date</label>
              <input
                type="date"
                className="input"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="filter-group" style={{ minWidth: 220 }}>
              <label className="filter-label">Site</label>
              <select
                className="input"
                value={selectedSite}
                onChange={(e) => setSelectedSite(e.target.value)}
              >
                <option value="">All Accessible Sites</option>
                {sites.map((s) => (
                  <option key={s.office_id} value={s.office_id}>
                    {s.name} ({s.office_id})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={loadData} className="btn btn-secondary">
              <RefreshCw size={15} /> Refresh
            </button>
            <button
              type="button"
              onClick={() =>
                api.downloadShortageCsv({
                  date,
                  site_codes: selectedSite ? [selectedSite] : undefined,
                })
              }
              className="btn btn-primary"
            >
              <Download size={15} /> Export CSV
            </button>
          </div>
        </div>

        {error && (
          <div className="alert alert-error" style={{ margin: 16 }}>
            <AlertTriangle size={16} />
            <span>{error}</span>
          </div>
        )}

        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>Site Name</th>
                <th>Site Code</th>
                <th>Shift</th>
                <th>Required</th>
                <th>Marked</th>
                <th>Shortage</th>
                <th>Flag</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 24 }}>
                    Loading shortage report...
                  </td>
                </tr>
              )}
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 24, color: 'var(--text-secondary)' }}>
                    No shift-configured sites found for this selection.
                  </td>
                </tr>
              )}
              {!loading &&
                rows.map((r) => {
                  const style = FLAG_STYLES[r.flag];
                  return (
                    <tr key={`${r.site_code}-${r.shift_id}`}>
                      <td style={{ fontWeight: 600 }}>{r.site_name}</td>
                      <td style={{ fontFamily: 'monospace', fontSize: '0.85rem' }}>{r.site_code}</td>
                      <td>
                        <strong>{r.shift_name}</strong>{' '}
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                          ({r.start_time}–{r.end_time})
                        </span>
                      </td>
                      <td>{r.required ?? '—'}</td>
                      <td style={{ fontWeight: 700 }}>{r.marked}</td>
                      <td style={{ fontWeight: 700, color: r.shortage > 0 ? '#dc2626' : 'inherit' }}>
                        {r.shortage}
                      </td>
                      <td>
                        <span
                          className="badge"
                          style={{
                            background: style.bg,
                            color: style.color,
                            fontWeight: 700,
                            border: `1px solid ${style.color}33`,
                          }}
                        >
                          {style.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
