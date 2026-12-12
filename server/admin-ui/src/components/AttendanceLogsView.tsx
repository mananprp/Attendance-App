import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import {
  AdminDailyAttendance,
  AdminSite,
  AttendanceSummaryMetrics,
  AuthSession,
  hasPermission,
} from '../types';
import { AttendanceDayDrawer } from './AttendanceDayDrawer';
import { Download, RefreshCw, Search, UserCheck } from 'lucide-react';

interface AttendanceLogsViewProps {
  sites: AdminSite[];
  session: AuthSession;
}

type PeriodPreset = 'today' | 'week' | 'month' | 'custom';

function toIstDateString(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
}

function getPresetDates(preset: PeriodPreset): { from: string; to: string } {
  const today = toIstDateString(new Date());
  if (preset === 'today') return { from: today, to: today };
  if (preset === 'week') {
    const dt = new Date(`${today}T00:00:00Z`);
    const day = dt.getUTCDay();
    const diff = day === 0 ? -6 : 1 - day; // Monday start
    const monday = new Date(dt.getTime() + diff * 86_400_000).toISOString().slice(0, 10);
    return { from: monday, to: today };
  }
  if (preset === 'month') {
    return { from: `${today.slice(0, 7)}-01`, to: today };
  }
  return { from: '', to: '' };
}

export const AttendanceLogsView: React.FC<AttendanceLogsViewProps> = ({ sites, session }) => {
  const canExport = hasPermission(session.user, 'attendance.export');
  const [preset, setPreset] = useState<PeriodPreset>('today');
  const initialRange = getPresetDates('today');
  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [selectedSite, setSelectedSite] = useState('');
  const [search, setSearch] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('');
  const [selectedMethod, setSelectedMethod] = useState('');

  const [rows, setRows] = useState<AdminDailyAttendance[]>([]);
  const [summary, setSummary] = useState<AttendanceSummaryMetrics | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [drawerRecord, setDrawerRecord] = useState<AdminDailyAttendance | null>(null);

  const pageSize = 50;

  const handlePresetChange = (next: PeriodPreset) => {
    setPreset(next);
    setPage(1);
    if (next !== 'custom') {
      const r = getPresetDates(next);
      setFromDate(r.from);
      setToDate(r.to);
    }
  };

  const loadData = async () => {
    try {
      setLoading(true);
      setError(null);
      const filter = {
        from_date: fromDate || undefined,
        to_date: toDate || undefined,
        site_code: selectedSite || undefined,
        status: selectedStatus || undefined,
        method: selectedMethod || undefined,
        search: search.trim() || undefined,
      };
      const [data, sum] = await Promise.all([
        api.getAttendance(filter),
        api.getAttendanceSummary(filter),
      ]);
      setRows(data);
      setSummary(sum);
      setPage(1);
    } catch (err: any) {
      setError(err.message || 'Failed to load attendance logs');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [fromDate, toDate, selectedSite, selectedStatus, selectedMethod, search]);

  const showShiftColumn = useMemo(() => {
    const distinct = new Set(rows.map((r) => r.shift_type).filter(Boolean));
    return distinct.size > 1;
  }, [rows]);

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const pagedRows = useMemo(
    () => rows.slice((page - 1) * pageSize, page * pageSize),
    [rows, page],
  );

  const handleExport = async () => {
    try {
      setExporting(true);
      await api.downloadAttendanceCsv({
        from_date: fromDate || undefined,
        to_date: toDate || undefined,
        site_code: selectedSite || undefined,
        status: selectedStatus || undefined,
        method: selectedMethod || undefined,
        search: search.trim() || undefined,
      });
    } catch (err: any) {
      setError(err.message || 'Failed to export CSV');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Summary Strip */}
      {summary && (
        <div className="stats-grid" style={{ marginBottom: 0 }}>
          <div className="stat-card" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
            <div className="stat-value">{summary.present}</div>
            <div className="stat-label">Present</div>
          </div>
          <div className="stat-card" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
            <div className="stat-value">{summary.absent}</div>
            <div className="stat-label">Absent</div>
          </div>
          <div className="stat-card" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
            <div className="stat-value" style={{ color: summary.missed > 0 ? 'var(--error)' : undefined }}>
              {summary.missed}
            </div>
            <div className="stat-label">Missed Punches</div>
          </div>
          <div className="stat-card" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
            <div className="stat-value">{summary.total_hours.toFixed(1)}h</div>
            <div className="stat-label">Total Hours</div>
          </div>
          <div className="stat-card" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
            <div className="stat-value">{summary.proxy_punches}</div>
            <div className="stat-label">Supervisor-Marked</div>
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="card" style={{ padding: '18px 22px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(['today', 'week', 'month', 'custom'] as PeriodPreset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handlePresetChange(p)}
                  className={`btn btn-sm ${preset === p ? 'btn-primary' : 'btn-secondary'}`}
                >
                  {p === 'today' ? 'Today' : p === 'week' ? 'This Week' : p === 'month' ? 'This Month' : 'Custom'}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              {canExport && (
                <button
                  type="button"
                  onClick={handleExport}
                  disabled={exporting}
                  className="btn btn-secondary btn-sm"
                >
                  <Download size={15} /> {exporting ? 'Exporting...' : 'Export CSV'}
                </button>
              )}
              <button type="button" onClick={loadData} className="btn btn-secondary btn-sm">
                <RefreshCw size={15} /> Refresh
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            {preset === 'custom' && (
              <>
                <input
                  type="date"
                  className="input"
                  style={{ width: 150 }}
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                />
                <input
                  type="date"
                  className="input"
                  style={{ width: 150 }}
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                />
              </>
            )}

            <select
              className="select"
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

            <div style={{ position: 'relative', minWidth: 210 }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-secondary)' }} />
              <input
                type="text"
                className="input"
                style={{ paddingLeft: 30 }}
                placeholder="Search ID or name..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <select
              className="select"
              value={selectedMethod}
              onChange={(e) => setSelectedMethod(e.target.value)}
            >
              <option value="">Method: All</option>
              <option value="SELF">Self</option>
              <option value="SUPERVISOR">Supervisor</option>
            </select>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {[
                { val: '', label: 'All Status' },
                { val: 'COMPLETE', label: 'Complete' },
                { val: 'IN_PROGRESS', label: 'In Progress' },
                { val: 'MISSED_PUNCH', label: 'Missed' },
              ].map((chip) => (
                <button
                  key={chip.val || 'ALL'}
                  type="button"
                  onClick={() => setSelectedStatus(chip.val)}
                  className={`btn btn-sm ${selectedStatus === chip.val ? 'btn-primary' : 'btn-secondary'}`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        {error ? (
          <div style={{ padding: 20, color: 'var(--error)' }}>{error}</div>
        ) : loading ? (
          <div style={{ padding: 24, color: 'var(--text-secondary)' }}>Loading attendance logs...</div>
        ) : pagedRows.length === 0 ? (
          <div style={{ padding: 24, color: 'var(--text-secondary)' }}>
            No attendance records match the current filters.
          </div>
        ) : (
          <div className="table-container" style={{ maxHeight: '62vh', overflowY: 'auto' }}>
            <table className="table">
              <thead style={{ position: 'sticky', top: 0, background: '#fff', zIndex: 2 }}>
                <tr>
                  <th>Employee</th>
                  <th>Date</th>
                  {showShiftColumn && <th>Shift</th>}
                  <th>In</th>
                  <th>Out</th>
                  <th>Hours</th>
                  <th>Status</th>
                  <th>Method</th>
                </tr>
              </thead>
              <tbody>
                {pagedRows.map((row) => (
                  <tr
                    key={`${row.user_id}-${row.date_local}`}
                    onClick={() => setDrawerRecord(row)}
                    style={{ cursor: 'pointer' }}
                    title="Click to inspect day's raw punches"
                  >
                    <td>
                      <div style={{ fontWeight: 600 }}>{row.user_name}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                        {row.user_id} • {row.site_code}
                      </div>
                    </td>
                    <td>{row.date_local}</td>
                    {showShiftColumn && <td>{row.shift_type}</td>}
                    <td>{row.in_time_local || '—'}</td>
                    <td>{row.out_time_local || '—'}</td>
                    <td>{row.work_duration_formatted}</td>
                    <td>
                      <span
                        className={`badge ${
                          row.status === 'COMPLETE'
                            ? 'badge-complete'
                            : row.status === 'IN_PROGRESS'
                              ? 'badge-in-progress'
                              : 'badge-missed'
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td>
                      {row.method === 'SUPERVISOR' ? (
                        <span className="badge badge-in-progress">
                          <UserCheck size={12} /> Marked by {row.marked_by?.name || row.marked_by?.user_id || 'Supervisor'}
                        </span>
                      ) : (
                        <span className="badge badge-employee">Self</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {rows.length > pageSize && (
          <div
            style={{
              padding: '12px 16px',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '0.85rem',
            }}
          >
            <span>
              Page {page} of {totalPages} ({rows.length} total rows)
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      <AttendanceDayDrawer
        record={drawerRecord}
        session={session}
        onClose={() => setDrawerRecord(null)}
        onPunchDeleted={loadData}
      />
    </div>
  );
};
