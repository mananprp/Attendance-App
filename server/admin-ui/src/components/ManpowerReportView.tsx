import React, { useEffect, useState } from 'react';
import { api } from '../api';
import {
  AdminSite,
  ManpowerDailyReport,
  ManpowerSiteEmployeeRow,
  ManpowerSummaryReport,
} from '../types';
import { ManpowerTrendChart } from './ManpowerTrendChart';
import { Download, RefreshCw, X } from 'lucide-react';

interface ManpowerReportViewProps {
  sites: AdminSite[];
}

function toIstToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

export const ManpowerReportView: React.FC<ManpowerReportViewProps> = ({ sites }) => {
  const today = toIstToday();
  const [periodMode, setPeriodMode] = useState<'day' | 'week' | 'month' | 'custom'>('day');
  const [selectedDate, setSelectedDate] = useState(today);
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [selectedSiteCodes, setSelectedSiteCodes] = useState<string[]>([]);

  const [dailyReport, setDailyReport] = useState<ManpowerDailyReport | null>(null);
  const [summaryReport, setSummaryReport] = useState<ManpowerSummaryReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Drilldown modal
  const [drillSite, setDrillSite] = useState<{ code: string; name: string } | null>(null);
  const [drillEmployees, setDrillEmployees] = useState<ManpowerSiteEmployeeRow[]>([]);
  const [loadingDrill, setLoadingDrill] = useState(false);

  const computeRange = () => {
    if (periodMode === 'day') return { from: selectedDate, to: selectedDate, groupBy: 'day' as const };
    if (periodMode === 'week') {
      const dt = new Date(`${today}T00:00:00Z`);
      const day = dt.getUTCDay();
      const monday = new Date(dt.getTime() + (day === 0 ? -6 : 1 - day) * 86_400_000)
        .toISOString()
        .slice(0, 10);
      return { from: monday, to: today, groupBy: 'day' as const };
    }
    if (periodMode === 'month') {
      return { from: `${today.slice(0, 7)}-01`, to: today, groupBy: 'week' as const };
    }
    return { from: fromDate, to: toDate, groupBy: 'day' as const };
  };

  const loadReports = async () => {
    try {
      setLoading(true);
      setError(null);
      const { from, to, groupBy } = computeRange();
      const [daily, summary] = await Promise.all([
        api.getManpowerDailyReport({
          date: periodMode === 'day' ? selectedDate : to,
          site_codes: selectedSiteCodes,
        }),
        api.getManpowerSummaryReport({
          from,
          to,
          group_by: groupBy,
          site_codes: selectedSiteCodes,
        }),
      ]);
      setDailyReport(daily);
      setSummaryReport(summary);
    } catch (err: any) {
      setError(err.message || 'Failed to load manpower report');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReports();
  }, [periodMode, selectedDate, fromDate, toDate, selectedSiteCodes]);

  const toggleSite = (code: string) => {
    setSelectedSiteCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
    );
  };

  const openDrilldown = async (siteCode: string, siteName: string) => {
    if (siteCode === 'ALL') return;
    setDrillSite({ code: siteCode, name: siteName });
    setLoadingDrill(true);
    try {
      const res = await api.getManpowerDailySiteEmployees(
        siteCode,
        dailyReport?.date || selectedDate,
      );
      setDrillEmployees(res.employees);
    } catch (err: any) {
      setError(err.message || 'Failed to load site employees');
    } finally {
      setLoadingDrill(false);
    }
  };

  const siteCodesQuery =
    selectedSiteCodes.length > 0 ? `&site_codes=${encodeURIComponent(selectedSiteCodes.join(','))}` : '';
  const { from, to, groupBy } = computeRange();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Controls */}
      <div className="card" style={{ padding: '18px 22px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {(['day', 'week', 'month', 'custom'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPeriodMode(m)}
                  className={`btn btn-sm ${periodMode === m ? 'btn-primary' : 'btn-secondary'}`}
                >
                  {m === 'day' ? 'Day' : m === 'week' ? 'Week' : m === 'month' ? 'Month' : 'Custom'}
                </button>
              ))}
              {periodMode === 'day' && (
                <input
                  type="date"
                  className="input"
                  style={{ width: 150 }}
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                />
              )}
              {periodMode === 'custom' && (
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
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  const scope =
                    selectedSiteCodes.length === 1
                      ? selectedSiteCodes[0]
                      : selectedSiteCodes.length > 1
                        ? 'multi'
                        : 'global';
                  if (periodMode === 'day') {
                    const dt = dailyReport?.date || selectedDate;
                    api.downloadReportCsv(
                      `/admin/reports/manpower/daily?date=${encodeURIComponent(dt)}${siteCodesQuery}&format=xlsx`,
                      `manpower_daily_${scope}_${dt}.xlsx`,
                    );
                  } else {
                    api.downloadReportCsv(
                      `/admin/reports/manpower/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&group_by=${groupBy}${siteCodesQuery}&format=xlsx`,
                      `manpower_range_${scope}_${from}_${to}.xlsx`,
                    );
                  }
                }}
              >
                <Download size={14} /> Download Excel (.xlsx)
              </button>
              <button type="button" onClick={loadReports} className="btn btn-secondary btn-sm">
                <RefreshCw size={14} /> Refresh
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              Sites:
            </span>
            <button
              type="button"
              onClick={() => setSelectedSiteCodes([])}
              className={`btn btn-sm ${selectedSiteCodes.length === 0 ? 'btn-primary' : 'btn-secondary'}`}
            >
              All Sites (Global)
            </button>
            {sites.map((s) => (
              <button
                key={s.office_id}
                type="button"
                onClick={() => toggleSite(s.office_id)}
                className={`btn btn-sm ${selectedSiteCodes.includes(s.office_id) ? 'btn-primary' : 'btn-secondary'}`}
              >
                {s.name}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="card" style={{ color: 'var(--error)' }}>
          {error}
        </div>
      )}

      {/* Global Summary Cards */}
      {dailyReport && (
        <div className="stats-grid" style={{ marginBottom: 0 }}>
          <div className="stat-card" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }} title="Supervisor-requested headcount allocation (independent of attendance)">
            <div className="stat-value">{dailyReport.global.required ?? '—'}</div>
            <div className="stat-label">Required Allocation ({dailyReport.date})</div>
          </div>
          <div className="stat-card" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }} title="Active employees with at least an IN punch">
            <div className="stat-value">{dailyReport.global.present}</div>
            <div className="stat-label">Present</div>
          </div>
          <div className="stat-card" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }} title="Present / Required">
            <div className="stat-value">
              {dailyReport.global.coverage_pct != null ? `${dailyReport.global.coverage_pct}%` : '—'}
            </div>
            <div className="stat-label">Coverage %</div>
          </div>
          <div className="stat-card" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }} title="max(0, Required - Present)">
            <div
              className="stat-value"
              style={{ color: dailyReport.global.shortfall > 0 ? 'var(--error)' : undefined }}
            >
              {dailyReport.global.shortfall}
            </div>
            <div className="stat-label">Shortfall</div>
          </div>
          <div className="stat-card" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }} title="Sum of (OUT - IN) on complete days">
            <div className="stat-value">{dailyReport.global.total_hours.toFixed(1)}h</div>
            <div className="stat-label">Total Hours</div>
          </div>
        </div>
      )}

      {/* Trend Chart */}
      {summaryReport && summaryReport.global.length > 0 && (
        <div className="card" style={{ padding: '20px 24px' }}>
          <h3 style={{ margin: '0 0 12px', fontSize: '0.95rem', fontWeight: 700 }}>
            Manpower Trend ({from} to {to})
          </h3>
          <ManpowerTrendChart buckets={summaryReport.global} />
        </div>
      )}

      {/* Shift-by-Shift Table */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        {loading ? (
          <div style={{ padding: 24, color: 'var(--text-secondary)' }}>Loading manpower report...</div>
        ) : !dailyReport || (dailyReport.shift_rows?.length ?? 0) === 0 ? (
          <div style={{ padding: 24, color: 'var(--text-secondary)' }}>No shift manpower data in scope.</div>
        ) : (
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>Site</th>
                  <th>Shift</th>
                  <th>Required</th>
                  <th>Present</th>
                  <th>Absent</th>
                  <th>Missed</th>
                  <th>Shortfall</th>
                  <th>Coverage</th>
                  <th>Hours</th>
                </tr>
              </thead>
              <tbody>
                {(dailyReport.shift_rows || []).map((row) => {
                  const isUnderstaffed = row.shortfall > 0;
                  const pct = row.coverage_pct ?? 0;
                  return (
                    <tr
                      key={`${row.site_code}_${row.shift_id ?? row.shift_name}`}
                      onClick={() => openDrilldown(row.site_code, row.site_name)}
                      style={{
                        cursor: 'pointer',
                        background: isUnderstaffed ? '#fef2f2' : undefined,
                      }}
                      title="Click to inspect site employees for this date"
                    >
                      <td>
                        <div style={{ fontWeight: 700 }}>{row.site_name}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                          {row.site_code}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{row.shift_name}</div>
                        {row.start_time && row.end_time && (
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                            {row.shift_name.toLowerCase() === 'additional' ? 'Anytime' : `${row.start_time} – ${row.end_time}`}
                          </div>
                        )}
                      </td>
                      <td>{row.required ?? '—'}</td>
                      <td style={{ fontWeight: 700 }}>{row.present}</td>
                      <td>{row.absent}</td>
                      <td>{row.missed_punch}</td>
                      <td style={{ color: isUnderstaffed ? 'var(--error)' : undefined, fontWeight: isUnderstaffed ? 700 : 400 }}>
                        {row.shortfall}
                      </td>
                      <td style={{ minWidth: 130 }}>
                        {row.coverage_pct != null ? (
                          <div>
                            <div style={{ fontSize: '0.78rem', fontWeight: 600 }}>{row.coverage_pct}%</div>
                            <div style={{ height: 6, background: '#e2e8f0', borderRadius: 4, overflow: 'hidden', marginTop: 3 }}>
                              <div
                                style={{
                                  width: `${Math.min(100, Math.max(0, pct))}%`,
                                  height: '100%',
                                  background: isUnderstaffed ? '#ef4444' : '#10b981',
                                }}
                              />
                            </div>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>{row.total_hours.toFixed(1)}h</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Site Employee Drilldown Modal */}
      {drillSite && (
        <div className="modal-overlay" onClick={() => setDrillSite(null)}>
          <div className="modal-content" style={{ maxWidth: 760 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
                  {drillSite.name} ({drillSite.code}) — {dailyReport?.date || selectedDate}
                </h3>
              </div>
              <button
                onClick={() => setDrillSite(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={20} />
              </button>
            </div>
            <div className="modal-body" style={{ maxHeight: '65vh', overflowY: 'auto' }}>
              {loadingDrill ? (
                <div>Loading employees...</div>
              ) : (
                <table className="table">
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Status</th>
                      <th>In</th>
                      <th>Out</th>
                      <th>Hours</th>
                      <th>Method</th>
                    </tr>
                  </thead>
                  <tbody>
                    {drillEmployees.map((emp) => (
                      <tr key={emp.user_id}>
                        <td>
                          <strong>{emp.name}</strong> ({emp.user_id})
                        </td>
                        <td>{emp.status}</td>
                        <td>{emp.in_time ? new Date(emp.in_time).toLocaleTimeString() : '—'}</td>
                        <td>{emp.out_time ? new Date(emp.out_time).toLocaleTimeString() : '—'}</td>
                        <td>{emp.hours.toFixed(1)}h</td>
                        <td>
                          {emp.method === 'SUPERVISOR'
                            ? `Marked by ${emp.marked_by_name || 'Supervisor'}`
                            : 'Self'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
