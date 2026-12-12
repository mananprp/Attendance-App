import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../api';
import { AdminAuditPunch, AdminFlaggedPunch, AdminSite } from '../types';
import {
  ShieldAlert,
  AlertTriangle,
  RefreshCw,
  Search,
  Smartphone,
  Camera,
  CheckCircle2,
  User,
  Download,
  ArrowUpDown,
  X,
  Users,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

interface AuditViewProps {
  sites?: AdminSite[];
}

type AuditMode = 'flagged' | 'all';
type SortKey = 'time' | 'employee' | 'raw' | 'margin';
type SortDir = 'asc' | 'desc';

const PAGE_SIZE = 200;

export const AuditView: React.FC<AuditViewProps> = ({ sites = [] }) => {
  const [mode, setMode] = useState<AuditMode>('flagged');

  // Data
  const [flaggedPunches, setFlaggedPunches] = useState<AdminFlaggedPunch[]>([]);
  const [auditPunches, setAuditPunches] = useState<AdminAuditPunch[]>([]);
  const [totalAuditCount, setTotalAuditCount] = useState(0);
  const [offset, setOffset] = useState(0);

  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [dateFilter, setDateFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [siteCode, setSiteCode] = useState('');
  const [punchType, setPunchType] = useState<'IN' | 'OUT' | ''>('');
  const [minRaw, setMinRaw] = useState('');
  const [maxRaw, setMaxRaw] = useState('');
  const [flagFilter, setFlagFilter] = useState('ALL');
  const [methodFilter, setMethodFilter] = useState<'SELF' | 'SUPERVISOR' | ''>('');

  // Sorting
  const [sortKey, setSortKey] = useState<SortKey>('time');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  // Detail Drawer
  const [selectedPunch, setSelectedPunch] = useState<AdminAuditPunch | AdminFlaggedPunch | null>(null);
  const [userPhotoUrl, setUserPhotoUrl] = useState<string | null>(null);
  const [refUserPhotoUrl, setRefUserPhotoUrl] = useState<string | null>(null);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [evidenceData, setEvidenceData] = useState<import('../types').PunchEvidenceResponse | null>(null);
  const [loadingEvidence, setLoadingEvidence] = useState(false);
  const [lightboxFrameUrl, setLightboxFrameUrl] = useState<string | null>(null);

  // Compare Two Employees Helper
  const [showCompare, setShowCompare] = useState(false);
  const [compareIdA, setCompareIdA] = useState('');
  const [compareIdB, setCompareIdB] = useState('');
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [comparePhotoA, setComparePhotoA] = useState<string | null>(null);
  const [comparePhotoB, setComparePhotoB] = useState<string | null>(null);
  const [comparePunchesA, setComparePunchesA] = useState<AdminAuditPunch[]>([]);
  const [comparePunchesB, setComparePunchesB] = useState<AdminAuditPunch[]>([]);

  const loadFlaggedPunches = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await api.getFlaggedPunches(dateFilter || undefined);
      setFlaggedPunches(data);
    } catch (err: any) {
      setError(err.message || 'Failed to load flagged audit punches');
    } finally {
      setLoading(false);
    }
  };

  const loadAuditPunches = async (targetOffset = offset) => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.getAuditPunches({
        from_date: fromDate || undefined,
        to_date: toDate || undefined,
        search: searchTerm.trim() || undefined,
        site_code: siteCode || undefined,
        type: punchType || undefined,
        flagged_only: false,
        method: methodFilter || undefined,
        min_raw: minRaw || undefined,
        max_raw: maxRaw || undefined,
        limit: PAGE_SIZE,
        offset: targetOffset,
      });
      setAuditPunches(res.items);
      setTotalAuditCount(res.total);
    } catch (err: any) {
      setError(err.message || 'Failed to load audit punches');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (mode === 'flagged') {
      loadFlaggedPunches();
    } else {
      loadAuditPunches(offset);
    }
  }, [mode, dateFilter, fromDate, toDate, siteCode, punchType, minRaw, maxRaw, offset]);

  const fetchEvidence = async (punchUuid: string, cancelledRef?: { current: boolean }) => {
    setLoadingEvidence(true);
    try {
      const res = await api.getPunchEvidence(punchUuid);
      if (!cancelledRef?.current) {
        setEvidenceData(res);
      }
    } catch {
      if (!cancelledRef?.current) {
        setEvidenceData(null);
      }
    } finally {
      if (!cancelledRef?.current) {
        setLoadingEvidence(false);
      }
    }
  };

  // Load photos and evidence when detail drawer opens
  useEffect(() => {
    if (!selectedPunch) {
      setUserPhotoUrl((prev) => {
        if (prev) window.URL.revokeObjectURL(prev);
        return null;
      });
      setRefUserPhotoUrl((prev) => {
        if (prev) window.URL.revokeObjectURL(prev);
        return null;
      });
      setEvidenceData(null);
      setLightboxFrameUrl(null);
      return;
    }

    const cancelledRef = { current: false };
    setLoadingPhotos(true);
    const hasDifferentRef =
      Boolean(selectedPunch.ref_user_id) &&
      selectedPunch.ref_user_id!.trim().toLowerCase() !== selectedPunch.user_id.trim().toLowerCase();

    Promise.all([
      api.fetchUserPhotoObjectUrl(selectedPunch.user_id).catch(() => null),
      hasDifferentRef
        ? api.fetchUserPhotoObjectUrl(selectedPunch.ref_user_id!).catch(() => null)
        : Promise.resolve(null),
    ])
      .then(([uUrl, rUrl]) => {
        if (cancelledRef.current) {
          if (uUrl) window.URL.revokeObjectURL(uUrl);
          if (rUrl) window.URL.revokeObjectURL(rUrl);
          return;
        }
        setUserPhotoUrl(uUrl);
        setRefUserPhotoUrl(rUrl);
      })
      .finally(() => {
        if (!cancelledRef.current) setLoadingPhotos(false);
      });

    fetchEvidence(selectedPunch.punch_uuid, cancelledRef);
    const refreshTimer = window.setInterval(() => {
      if (!cancelledRef.current) {
        fetchEvidence(selectedPunch.punch_uuid, cancelledRef);
      }
    }, 240_000); // Refresh presigned URLs before 5-min expiry while modal stays open

    return () => {
      cancelledRef.current = true;
      window.clearInterval(refreshTimer);
    };
  }, [selectedPunch]);

  const handleToggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'employee' ? 'asc' : 'desc');
    }
  };

  const handleExportCsv = async () => {
    try {
      setExporting(true);
      await api.downloadAuditPunchesCsv({
        from_date: mode === 'all' ? fromDate || undefined : dateFilter || undefined,
        to_date: mode === 'all' ? toDate || undefined : dateFilter || undefined,
        search: searchTerm.trim() || undefined,
        site_code: siteCode || undefined,
        type: punchType || undefined,
        flagged_only: mode === 'flagged',
        min_raw: minRaw || undefined,
        max_raw: maxRaw || undefined,
      });
    } catch (err: any) {
      setError(err.message || 'Failed to export audit CSV');
    } finally {
      setExporting(false);
    }
  };

  const handleCompare = async (e: React.FormEvent) => {
    e.preventDefault();
    const idA = compareIdA.trim();
    const idB = compareIdB.trim();
    if (!idA || !idB) {
      setCompareError('Enter both Employee IDs to compare.');
      return;
    }

    setCompareLoading(true);
    setCompareError(null);

    if (comparePhotoA) window.URL.revokeObjectURL(comparePhotoA);
    if (comparePhotoB) window.URL.revokeObjectURL(comparePhotoB);
    setComparePhotoA(null);
    setComparePhotoB(null);

    try {
      const [photoA, photoB, resA, resB] = await Promise.all([
        api.fetchUserPhotoObjectUrl(idA).catch(() => null),
        api.fetchUserPhotoObjectUrl(idB).catch(() => null),
        api.getAuditPunches({ user_id: idA, limit: 10, offset: 0 }),
        api.getAuditPunches({ user_id: idB, limit: 10, offset: 0 }),
      ]);
      setComparePhotoA(photoA);
      setComparePhotoB(photoB);
      setComparePunchesA(resA.items);
      setComparePunchesB(resB.items);
    } catch (err: any) {
      setCompareError(err.message || 'Failed to load comparison data');
    } finally {
      setCompareLoading(false);
    }
  };

  // Filtered + Sorted rows
  const displayedRows: (AdminAuditPunch | AdminFlaggedPunch)[] = useMemo(() => {
    const base: (AdminAuditPunch | AdminFlaggedPunch)[] =
      mode === 'flagged' ? flaggedPunches : auditPunches;

    const filtered = base.filter((p) => {
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase().trim();
        const matchId = p.user_id.toLowerCase().includes(q);
        const matchName = p.user_name.toLowerCase().includes(q);
        if (!matchId && !matchName) return false;
      }

      if (mode === 'flagged') {
        if (flagFilter !== 'ALL' && !p.review_flags.includes(flagFilter)) return false;
        if (punchType && p.type !== punchType) return false;
        if (minRaw !== '' && !Number.isNaN(Number(minRaw))) {
          if (p.match_score_raw == null || p.match_score_raw < Number(minRaw)) return false;
        }
        if (maxRaw !== '' && !Number.isNaN(Number(maxRaw))) {
          if (p.match_score_raw == null || p.match_score_raw > Number(maxRaw)) return false;
        }
      }
      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'time') {
        cmp = new Date(a.punch_time_utc).getTime() - new Date(b.punch_time_utc).getTime();
      } else if (sortKey === 'employee') {
        cmp = a.user_name.localeCompare(b.user_name);
      } else if (sortKey === 'raw') {
        const ra = a.match_score_raw ?? -1;
        const rb = b.match_score_raw ?? -1;
        cmp = ra - rb;
      } else if (sortKey === 'margin') {
        const ma = 'margin_over_threshold' in a ? (a.margin_over_threshold ?? -999) : -999;
        const mb = 'margin_over_threshold' in b ? (b.margin_over_threshold ?? -999) : -999;
        cmp = ma - mb;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return sorted;
  }, [mode, flaggedPunches, auditPunches, searchTerm, flagFilter, punchType, minRaw, maxRaw, sortKey, sortDir]);

  // KPI Calculations (based on current view)
  const totalCount = mode === 'flagged' ? flaggedPunches.length : totalAuditCount;
  const marginalCount = displayedRows.filter((p) => p.review_flags.includes('FLAG_MARGINAL')).length;
  const mismatchCount = displayedRows.filter(
    (p) =>
      p.review_flags.includes('FLAG_REF_MISMATCH') ||
      ('ref_owner_mismatch' in p && p.ref_owner_mismatch),
  ).length;
  const oldAppCount = displayedRows.filter((p) => p.review_flags.includes('FLAG_OLD_APP')).length;

  const renderFlagBadges = (punch: AdminAuditPunch | AdminFlaggedPunch) => {
    const flags = punch.review_flags || [];
    const ownerMismatch = 'ref_owner_mismatch' in punch && punch.ref_owner_mismatch;
    const hashMismatch = 'ref_hash_matches_active_photo' in punch && punch.ref_hash_matches_active_photo === false;

    if (flags.length === 0 && !ownerMismatch && !hashMismatch) {
      return <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Clean</span>;
    }

    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        {ownerMismatch && (
          <span
            className="badge badge-flag-mismatch"
            title="ref_user_id differs from the punched user_id"
          >
            <ShieldAlert size={12} /> Owner Mismatch
          </span>
        )}
        {hashMismatch && (
          <span
            className="badge badge-flag-mismatch"
            title="ref_photo_hash does not match the user's current active photo hash"
          >
            <Camera size={12} /> Hash != Active
          </span>
        )}
        {flags.map((flag) => {
          switch (flag) {
            case 'FLAG_MARGINAL':
              return (
                <span
                  key={flag}
                  className="badge badge-flag-marginal"
                  title="Confidence score was close to minimum threshold (< threshold + 0.05)"
                >
                  <AlertTriangle size={12} /> Marginal Match
                </span>
              );
            case 'FLAG_REF_MISMATCH':
              return (
                <span
                  key={flag}
                  className="badge badge-flag-mismatch"
                  title="Face verified against a local photo hash differing from server active photo"
                >
                  <ShieldAlert size={12} /> Photo Mismatch
                </span>
              );
            case 'FLAG_OLD_APP':
              return (
                <span
                  key={flag}
                  className="badge badge-flag-oldapp"
                  title="Punch submitted from an older app client (< 1.0.1) or version header missing"
                >
                  <Smartphone size={12} /> Old App Version
                </span>
              );
            case 'FLAG_LOW_FRAME':
              return (
                <span
                  key={flag}
                  className="badge badge-flag-marginal"
                  title="At least one captured frame fell below the minimum frame score floor"
                >
                  <AlertTriangle size={12} /> Low Frame Score
                </span>
              );
            case 'FLAG_NO_SCORE':
              return (
                <span
                  key={flag}
                  className="badge badge-flag-mismatch"
                  title="Raw match score or per-frame scores were missing"
                >
                  <AlertTriangle size={12} /> Missing Score
                </span>
              );
            case 'FLAG_PROXY_NO_EVIDENCE':
              return (
                <span
                  key={flag}
                  className="badge badge-flag-mismatch"
                  title="Supervisor-marked punch exceeded grace hours without evidence frames"
                >
                  <ShieldAlert size={12} /> Missing Proxy Evidence
                </span>
              );
            default:
              return (
                <span key={flag} className="badge badge-employee">
                  {flag}
                </span>
              );
          }
        })}
      </div>
    );
  };

  const formatIST = (isoString: string) => {
    try {
      const date = new Date(isoString);
      return new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'medium',
        timeStyle: 'medium',
      }).format(date);
    } catch {
      return isoString;
    }
  };

  const renderFrameScores = (frameScoresStr: string | null) => {
    if (!frameScoresStr || !frameScoresStr.trim()) {
      return <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>—</span>;
    }

    const scores = frameScoresStr.split(',').map((s) => s.trim()).filter(Boolean);
    const numericScores = scores.map((s) => Number(s));
    const maxScore = Math.max(...numericScores.filter((n) => !Number.isNaN(n)));

    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        {scores.map((score, idx) => {
          const val = numericScores[idx];
          const isBest = !Number.isNaN(val) && val === maxScore;
          return (
            <span
              key={idx}
              className="frame-score-chip"
              title={`Frame ${idx + 1} Cosine Score: ${score}${isBest ? ' (Best)' : ''}`}
              style={
                isBest
                  ? {
                      background: '#dcfce7',
                      color: '#166534',
                      borderColor: '#86efac',
                      fontWeight: 700,
                    }
                  : undefined
              }
            >
              {score}
            </span>
          );
        })}
      </div>
    );
  };

  const isAuditPunch = (p: AdminAuditPunch | AdminFlaggedPunch): p is AdminAuditPunch => {
    return 'site_match_threshold' in p;
  };

  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;
  const totalPages = Math.max(1, Math.ceil(totalAuditCount / PAGE_SIZE));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      {/* KPI Stats Grid */}
      <div className="stats-grid" style={{ marginBottom: 0 }}>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: '#fef2f2', color: '#dc2626' }}>
            <ShieldAlert size={24} />
          </div>
          <div className="stat-info" style={{ display: 'flex', flexDirection: 'column' }}>
            <span className="stat-value">{totalCount}</span>
            <span className="stat-label">{mode === 'flagged' ? 'Total Flagged Punches' : 'Total Matching Punches'}</span>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon" style={{ background: '#fffbeb', color: '#d97706' }}>
            <AlertTriangle size={24} />
          </div>
          <div className="stat-info" style={{ display: 'flex', flexDirection: 'column' }}>
            <span className="stat-value">{marginalCount}</span>
            <span className="stat-label">Marginal Face Scores</span>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon" style={{ background: '#fef2f2', color: '#b91c1c' }}>
            <Camera size={24} />
          </div>
          <div className="stat-info" style={{ display: 'flex', flexDirection: 'column' }}>
            <span className="stat-value">{mismatchCount}</span>
            <span className="stat-label">Photo / Owner Mismatches</span>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon" style={{ background: '#f5f3ff', color: '#7c3aed' }}>
            <Smartphone size={24} />
          </div>
          <div className="stat-info" style={{ display: 'flex', flexDirection: 'column' }}>
            <span className="stat-value">{oldAppCount}</span>
            <span className="stat-label">Outdated App Clients</span>
          </div>
        </div>
      </div>

      {/* Compare Two Employees Helper */}
      {showCompare && (
        <div className="card" style={{ padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>Compare Two Employees</h3>
              <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                View two employees&apos; active profile photos side by side along with their recent raw cosine scores.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCompare(false)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
            >
              <X size={18} />
            </button>
          </div>

          <form onSubmit={handleCompare} style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div className="filter-group" style={{ width: 200 }}>
              <label className="filter-label">Employee A (User ID)</label>
              <input
                type="text"
                className="input"
                placeholder="e.g. EMP001"
                value={compareIdA}
                onChange={(e) => setCompareIdA(e.target.value)}
              />
            </div>
            <div className="filter-group" style={{ width: 200 }}>
              <label className="filter-label">Employee B (User ID)</label>
              <input
                type="text"
                className="input"
                placeholder="e.g. EMP002"
                value={compareIdB}
                onChange={(e) => setCompareIdB(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary btn-sm" disabled={compareLoading} style={{ height: 40 }}>
              {compareLoading ? 'Loading...' : 'Compare'}
            </button>
          </form>

          {compareError && (
            <div style={{ marginTop: 10, color: 'var(--error)', fontSize: '0.85rem' }}>{compareError}</div>
          )}

          {(comparePhotoA !== null || comparePhotoB !== null || comparePunchesA.length > 0 || comparePunchesB.length > 0) && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginTop: 16 }}>
              {[
                { label: compareIdA.trim(), photo: comparePhotoA, recent: comparePunchesA },
                { label: compareIdB.trim(), photo: comparePhotoB, recent: comparePunchesB },
              ].map((side, idx) => (
                <div
                  key={idx}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    padding: 14,
                    background: '#f8fafc',
                  }}
                >
                  <div style={{ fontWeight: 700, marginBottom: 8 }}>{side.label}</div>
                  {side.photo ? (
                    <img
                      src={side.photo}
                      alt={side.label}
                      style={{ width: 120, height: 120, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border)' }}
                    />
                  ) : (
                    <div
                      style={{
                        width: 120,
                        height: 120,
                        borderRadius: 8,
                        border: '1px dashed var(--border)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--text-secondary)',
                        fontSize: '0.78rem',
                      }}
                    >
                      No active photo
                    </div>
                  )}
                  <div style={{ marginTop: 12, fontSize: '0.8rem', fontWeight: 600 }}>Recent Punches (Raw Scores)</div>
                  {side.recent.length === 0 ? (
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 4 }}>No punches found.</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6 }}>
                      {side.recent.map((rp) => (
                        <div
                          key={rp.punch_uuid}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontSize: '0.78rem',
                            padding: '4px 8px',
                            background: '#fff',
                            borderRadius: 6,
                            border: '1px solid var(--border)',
                          }}
                        >
                          <span>
                            {rp.date_local} • {rp.type}
                          </span>
                          <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>
                            {rp.match_score_raw != null ? rp.match_score_raw.toFixed(4) : '—'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Audit Card (matching SitesView / PunchesView) */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Biometric Audit Trail</h2>
            <p className="card-subtitle">
              Inspect face-match scores, reference photo hashes, and cross-account evidence across punches
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div
              style={{
                display: 'inline-flex',
                background: '#f1f5f9',
                padding: 3,
                borderRadius: 8,
                border: '1px solid var(--border)',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setMode('flagged');
                  setOffset(0);
                }}
                className={`btn btn-sm ${mode === 'flagged' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ border: 'none' }}
              >
                Flagged only
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('all');
                  setOffset(0);
                }}
                className={`btn btn-sm ${mode === 'all' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ border: 'none' }}
              >
                All punches
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowCompare((v) => !v)}
              className="btn btn-secondary btn-sm"
            >
              <Users size={15} /> Compare Employees
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="btn btn-secondary btn-sm"
              disabled={exporting}
            >
              <Download size={15} /> {exporting ? 'Exporting...' : 'Export CSV'}
            </button>

            <button
              type="button"
              onClick={() => (mode === 'flagged' ? loadFlaggedPunches() : loadAuditPunches(offset))}
              className="btn btn-secondary btn-sm"
              disabled={loading}
            >
              <RefreshCw size={15} className={loading ? 'spin' : ''} /> {loading ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>
        </div>

        {/* Filter Toolbar */}
        <div className="filter-bar" style={{ padding: '16px 24px', borderBottom: '1px solid var(--border)' }}>
          <div className="filter-group" style={{ minWidth: 200, flex: 1 }}>
            <label className="filter-label">Search Employee (ID / Name)</label>
            <div style={{ position: 'relative' }}>
              <Search
                size={16}
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-secondary)',
                }}
              />
              <input
                type="text"
                className="input"
                style={{ paddingLeft: 36 }}
                placeholder="Search by ID or name..."
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setOffset(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && mode === 'all') {
                    loadAuditPunches(0);
                  }
                }}
              />
            </div>
          </div>

          {mode === 'flagged' ? (
            <div className="filter-group" style={{ width: 160 }}>
              <label className="filter-label">Date</label>
              <input
                type="date"
                className="input"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
              />
            </div>
          ) : (
            <>
              <div className="filter-group" style={{ width: 150 }}>
                <label className="filter-label">From Date</label>
                <input
                  type="date"
                  className="input"
                  value={fromDate}
                  onChange={(e) => {
                    setFromDate(e.target.value);
                    setOffset(0);
                  }}
                />
              </div>
              <div className="filter-group" style={{ width: 150 }}>
                <label className="filter-label">To Date</label>
                <input
                  type="date"
                  className="input"
                  value={toDate}
                  onChange={(e) => {
                    setToDate(e.target.value);
                    setOffset(0);
                  }}
                />
              </div>
              <div className="filter-group" style={{ width: 170 }}>
                <label className="filter-label">Site</label>
                <select
                  className="select"
                  value={siteCode}
                  onChange={(e) => {
                    setSiteCode(e.target.value);
                    setOffset(0);
                  }}
                >
                  <option value="">All Sites</option>
                  {sites.map((s) => (
                    <option key={s.office_id} value={s.office_id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          <div className="filter-group" style={{ width: 110 }}>
            <label className="filter-label">Type</label>
            <select
              className="select"
              value={punchType}
              onChange={(e) => {
                setPunchType(e.target.value as 'IN' | 'OUT' | '');
                setOffset(0);
              }}
            >
              <option value="">All</option>
              <option value="IN">IN</option>
              <option value="OUT">OUT</option>
            </select>
          </div>

          <div className="filter-group" style={{ width: 100 }}>
            <label className="filter-label">Min Raw</label>
            <input
              type="number"
              step="0.01"
              className="input"
              placeholder="0.30"
              value={minRaw}
              onChange={(e) => {
                setMinRaw(e.target.value);
                setOffset(0);
              }}
            />
          </div>

          <div className="filter-group" style={{ width: 100 }}>
            <label className="filter-label">Max Raw</label>
            <input
              type="number"
              step="0.01"
              className="input"
              placeholder="0.90"
              value={maxRaw}
              onChange={(e) => {
                setMaxRaw(e.target.value);
                setOffset(0);
              }}
            />
          </div>

          {mode === 'flagged' && (
            <div className="filter-group" style={{ width: 185 }}>
              <label className="filter-label">Flag Type</label>
              <select
                className="select"
                value={flagFilter}
                onChange={(e) => setFlagFilter(e.target.value)}
              >
                <option value="ALL">All Review Flags ({flaggedPunches.length})</option>
                <option value="FLAG_MARGINAL">Marginal Score</option>
                <option value="FLAG_REF_MISMATCH">Photo Mismatch</option>
                <option value="FLAG_OLD_APP">Old App Version</option>
                <option value="FLAG_LOW_FRAME">Low Frame Score (FLAG_LOW_FRAME)</option>
                <option value="FLAG_NO_SCORE">Missing Score (FLAG_NO_SCORE)</option>
                <option value="FLAG_PROXY_NO_EVIDENCE">Missing Proxy Evidence</option>
                <option value="PROXY_PUNCH">Supervisor-Marked (PROXY_PUNCH)</option>
              </select>
            </div>
          )}

          {mode === 'all' && (
            <div className="filter-group" style={{ width: 165 }}>
              <label className="filter-label">Method</label>
              <select
                className="select"
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value as any)}
              >
                <option value="">All Methods</option>
                <option value="SELF">Self</option>
                <option value="SUPERVISOR">Supervisor (Proxy)</option>
              </select>
            </div>
          )}

          {mode === 'all' && (
            <button
              type="button"
              onClick={() => loadAuditPunches(0)}
              className="btn btn-primary btn-sm"
              style={{ height: 40 }}
            >
              Apply
            </button>
          )}

          {(dateFilter || fromDate || toDate || searchTerm || siteCode || punchType || minRaw || maxRaw || flagFilter !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setDateFilter('');
                setFromDate('');
                setToDate('');
                setSearchTerm('');
                setSiteCode('');
                setPunchType('');
                setMinRaw('');
                setMaxRaw('');
                setFlagFilter('ALL');
                setOffset(0);
              }}
              className="btn btn-secondary btn-sm"
              style={{ height: 40 }}
            >
              Reset
            </button>
          )}
        </div>

      {/* Error state */}
      {error && (
        <div
          style={{
            margin: '16px 24px 0',
            padding: '14px 18px',
            borderRadius: 'var(--radius)',
            background: 'var(--error-bg)',
            color: 'var(--error)',
            border: '1px solid #fecaca',
            fontSize: '0.88rem',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <AlertTriangle size={18} />
          <span>{error}</span>
        </div>
      )}

      {/* Table */}
      <div className="table-responsive">
        <table className="data-table">
          <thead>
            <tr>
              <th onClick={() => handleToggleSort('time')} style={{ cursor: 'pointer' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  Timestamp (IST) <ArrowUpDown size={13} />
                </span>
              </th>
              <th onClick={() => handleToggleSort('employee')} style={{ cursor: 'pointer' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  Employee <ArrowUpDown size={13} />
                </span>
              </th>
              <th>Type</th>
              <th>Flags &amp; Evidence</th>
              <th onClick={() => handleToggleSort('raw')} style={{ cursor: 'pointer' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  Raw Cosine <ArrowUpDown size={13} />
                </span>
              </th>
              <th>Site Threshold</th>
              <th onClick={() => handleToggleSort('margin')} style={{ cursor: 'pointer' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  Margin <ArrowUpDown size={13} />
                </span>
              </th>
              <th>Captured Frames</th>
              <th>Method</th>
              <th>Marked By</th>
              <th>App</th>
              <th>Reference Photo</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={10} style={{ textAlign: 'center', padding: '48px 16px' }}>
                  <RefreshCw size={24} className="spin" style={{ margin: '0 auto 12px', color: 'var(--primary)' }} />
                  <p style={{ color: 'var(--text-secondary)', margin: 0 }}>Loading audit records...</p>
                </td>
              </tr>
            ) : displayedRows.length === 0 ? (
              <tr>
                <td colSpan={10} style={{ textAlign: 'center', padding: '48px 16px' }}>
                  <CheckCircle2 size={36} style={{ color: 'var(--success)', margin: '0 auto 12px' }} />
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: '0 0 6px' }}>No Audit Records Found</h3>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', margin: 0 }}>
                    No punches matched your current mode and filters.
                  </p>
                </td>
              </tr>
            ) : (
              displayedRows.map((punch) => {
                const isMarginal = punch.review_flags.includes('FLAG_MARGINAL');
                const isOldApp = punch.review_flags.includes('FLAG_OLD_APP');
                const audit = isAuditPunch(punch) ? punch : null;
                const margin = audit?.margin_over_threshold ?? null;
                const hashMismatch = audit?.ref_hash_matches_active_photo === false;
                const ownerMismatch = audit?.ref_owner_mismatch === true;

                return (
                  <tr
                    key={punch.punch_uuid}
                    onClick={() => setSelectedPunch(punch)}
                    style={{ cursor: 'pointer' }}
                    title="Click to inspect full punch evidence & profile photos"
                  >
                    <td>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                        {formatIST(punch.punch_time_utc)}
                      </div>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                        {punch.date_local}
                      </span>
                    </td>

                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <div
                          style={{
                            width: 28,
                            height: 28,
                            borderRadius: '50%',
                            background: 'var(--primary-light)',
                            color: 'var(--primary)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 700,
                            fontSize: '0.75rem',
                          }}
                        >
                          <User size={14} />
                        </div>
                        <div>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{punch.user_name}</div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                            {punch.user_id}
                            {audit?.user_site_code ? ` • ${audit.user_site_code}` : ''}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td>
                      <span className={`badge ${punch.type === 'IN' ? 'badge-in' : 'badge-out'}`}>
                        {punch.type}
                      </span>
                    </td>

                    <td>{renderFlagBadges(punch)}</td>

                    <td>
                      {punch.match_score_raw != null ? (
                        <div
                          style={{
                            fontFamily: 'ui-monospace, SFMono-Regular, monospace',
                            fontWeight: 700,
                            color: isMarginal ? '#b45309' : '#0f172a',
                          }}
                        >
                          {punch.match_score_raw.toFixed(4)}
                        </div>
                      ) : (
                        <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>—</span>
                      )}
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                        Cal: {(punch.match_score * 100).toFixed(1)}%
                      </span>
                    </td>

                    <td>
                      {audit ? (
                        <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, monospace', fontSize: '0.82rem' }}>
                          {audit.site_match_threshold.toFixed(4)}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>—</span>
                      )}
                    </td>

                    <td>
                      {margin != null ? (
                        <span
                          style={{
                            fontFamily: 'ui-monospace, SFMono-Regular, monospace',
                            fontWeight: 700,
                            color: margin >= 0 ? '#059669' : '#dc2626',
                          }}
                        >
                          {margin >= 0 ? `+${margin.toFixed(4)}` : margin.toFixed(4)}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>—</span>
                      )}
                    </td>

                    <td>{renderFrameScores(punch.frame_scores)}</td>

                    <td>
                      {punch.app_version ? (
                        <span className={`badge ${isOldApp ? 'badge-flag-oldapp' : 'badge-employee'}`}>
                          v{punch.app_version}
                        </span>
                      ) : (
                        <span className="badge badge-flag-oldapp">Missing</span>
                      )}
                    </td>

                    <td>
                      <span className={`badge ${audit?.method === 'SUPERVISOR' ? 'badge-in-progress' : 'badge-employee'}`}>
                        {audit?.method || (punch.review_flags.includes('PROXY_PUNCH') ? 'SUPERVISOR' : 'SELF')}
                      </span>
                    </td>

                    <td>
                      {audit?.marked_by_user_id ? (
                        <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                          {audit.marked_by_name || audit.marked_by_user_id}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>—</span>
                      )}
                    </td>

                    <td>
                      {punch.ref_photo_hash ? (
                        <div>
                          <div
                            style={{
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              color: ownerMismatch || hashMismatch ? '#b91c1c' : '#334155',
                            }}
                          >
                            v{punch.ref_photo_version ?? 1} • {punch.ref_photo_hash.substring(0, 10)}...
                          </div>
                          <span style={{ fontSize: '0.7rem', color: ownerMismatch ? '#b91c1c' : 'var(--text-secondary)' }}>
                            Owner: {punch.ref_user_id || punch.user_id}
                          </span>
                        </div>
                      ) : (
                        <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>—</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Bar (All Punches Mode) */}
      {mode === 'all' && totalAuditCount > 0 && (
        <div
          style={{
            padding: '14px 24px',
            borderTop: '1px solid var(--border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            Showing {offset + 1}–{Math.min(offset + auditPunches.length, totalAuditCount)} of {totalAuditCount} punches (Page {currentPage} of {totalPages})
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={offset === 0 || loading}
              onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
            >
              <ChevronLeft size={14} /> Prev
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={offset + PAGE_SIZE >= totalAuditCount || loading}
              onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}
      </div>

      {/* Detail Drawer / Modal */}
      {selectedPunch && (
        <div className="modal-overlay" onClick={() => setSelectedPunch(null)}>
          <div
            className="modal-content"
            style={{ maxWidth: 720, width: '95%' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700 }}>
                  Punch Evidence Detail
                </h3>
                <span style={{ fontSize: '0.78rem', fontFamily: 'monospace', color: 'var(--text-secondary)' }}>
                  {selectedPunch.punch_uuid}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPunch(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={20} />
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Profile Photos */}
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 200, padding: 12, border: '1px solid var(--border)', borderRadius: 10 }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, marginBottom: 6 }}>
                    Punched Employee ({selectedPunch.user_id})
                  </div>
                  {loadingPhotos ? (
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Loading photo...</span>
                  ) : userPhotoUrl ? (
                    <img
                      src={userPhotoUrl}
                      alt={selectedPunch.user_id}
                      style={{ width: 140, height: 140, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border)' }}
                    />
                  ) : (
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>No active profile photo</span>
                  )}
                </div>

                {selectedPunch.ref_user_id &&
                  selectedPunch.ref_user_id.trim().toLowerCase() !== selectedPunch.user_id.trim().toLowerCase() && (
                    <div
                      style={{
                        flex: 1,
                        minWidth: 200,
                        padding: 12,
                        border: '1px solid #fecaca',
                        background: '#fef2f2',
                        borderRadius: 10,
                      }}
                    >
                      <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#b91c1c', marginBottom: 6 }}>
                        Reference Owner ({selectedPunch.ref_user_id}) — Mismatch
                      </div>
                      {loadingPhotos ? (
                        <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Loading photo...</span>
                      ) : refUserPhotoUrl ? (
                        <img
                          src={refUserPhotoUrl}
                          alt={selectedPunch.ref_user_id}
                          style={{ width: 140, height: 140, objectFit: 'cover', borderRadius: 8, border: '1px solid #fecaca' }}
                        />
                      ) : (
                        <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>No active profile photo</span>
                      )}
                    </div>
                  )}
              </div>

              {/* Punch Evidence Frames */}
              <div style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>
                    Punch Evidence Frames (3 Scored Captures)
                  </div>
                  {evidenceData?.status === 'AVAILABLE' && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => fetchEvidence(selectedPunch.punch_uuid)}
                    >
                      Refresh URLs
                    </button>
                  )}
                </div>
                {loadingEvidence ? (
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Loading evidence frames...</span>
                ) : evidenceData?.status === 'AVAILABLE' && evidenceData.frames.length > 0 ? (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
                    {evidenceData.frames.map((frame) => (
                      <div
                        key={frame.frame_index}
                        style={{
                          border: '1px solid var(--border)',
                          borderRadius: 8,
                          padding: 8,
                          background: '#f8fafc',
                          cursor: 'pointer',
                        }}
                        onClick={() => setLightboxFrameUrl(frame.url)}
                        title="Click to enlarge"
                      >
                        <img
                          src={frame.url}
                          alt={`Frame ${frame.frame_index}`}
                          style={{ width: '100%', height: 150, objectFit: 'cover', borderRadius: 6 }}
                        />
                        <div style={{ marginTop: 6, fontSize: '0.78rem', display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ fontWeight: 700 }}>Frame #{frame.frame_index}</span>
                          <span>
                            Score: {frame.frame_score != null ? frame.frame_score.toFixed(4) : '—'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : evidenceData?.status === 'EXPIRED' ? (
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    Evidence expired and purged per retention policy.
                  </span>
                ) : (
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    Evidence not captured for this punch.
                  </span>
                )}
              </div>

              {/* Metadata Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: '0.84rem' }}>
                <div><strong>Employee:</strong> {selectedPunch.user_name} ({selectedPunch.user_id})</div>
                <div><strong>Type:</strong> {selectedPunch.type}</div>
                <div><strong>Time (IST):</strong> {formatIST(selectedPunch.punch_time_utc)}</div>
                <div><strong>Time (UTC):</strong> {selectedPunch.punch_time_utc}</div>
                <div><strong>Calibrated Score:</strong> {(selectedPunch.match_score * 100).toFixed(2)}%</div>
                <div>
                  <strong>Raw Cosine Score:</strong>{' '}
                  {selectedPunch.match_score_raw != null ? selectedPunch.match_score_raw.toFixed(4) : '—'}
                </div>
                {isAuditPunch(selectedPunch) && (
                  <>
                    <div><strong>Site Code:</strong> {selectedPunch.user_site_code ?? '—'}</div>
                    <div><strong>Site Threshold:</strong> {selectedPunch.site_match_threshold.toFixed(4)}</div>
                    <div>
                      <strong>Margin:</strong>{' '}
                      {selectedPunch.margin_over_threshold != null
                        ? selectedPunch.margin_over_threshold.toFixed(4)
                        : '—'}
                    </div>
                    <div><strong>Location Type:</strong> {selectedPunch.location_type}</div>
                    <div>
                      <strong>Distance (m):</strong>{' '}
                      {selectedPunch.distance_m != null ? selectedPunch.distance_m.toFixed(2) : '—'}
                    </div>
                    <div>
                      <strong>Time Source:</strong> {selectedPunch.time_source}{' '}
                      {selectedPunch.time_unverified ? '(Unverified)' : ''}
                    </div>
                    <div>
                      <strong>Ref Owner Mismatch:</strong> {selectedPunch.ref_owner_mismatch ? 'YES' : 'NO'}
                    </div>
                    <div>
                      <strong>Ref Hash == Active:</strong>{' '}
                      {selectedPunch.ref_hash_matches_active_photo === null
                        ? 'Unknown'
                        : selectedPunch.ref_hash_matches_active_photo
                          ? 'YES'
                          : 'NO'}
                    </div>
                  </>
                )}
                <div><strong>App Version:</strong> {selectedPunch.app_version ?? '—'}</div>
                {isAuditPunch(selectedPunch) && selectedPunch.method === 'SUPERVISOR' && (
                  <div>
                    <strong>Marked By Supervisor:</strong>{' '}
                    {selectedPunch.marked_by_name || selectedPunch.marked_by_user_id || 'Supervisor'}
                  </div>
                )}
                <div><strong>Ref User ID:</strong> {selectedPunch.ref_user_id ?? '—'}</div>
                <div><strong>Ref Photo Version:</strong> {selectedPunch.ref_photo_version ?? '—'}</div>
                <div style={{ gridColumn: '1 / -1', wordBreak: 'break-all' }}>
                  <strong>Ref Photo Hash:</strong> {selectedPunch.ref_photo_hash ?? '—'}
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <strong>Frame Scores:</strong> {selectedPunch.frame_scores ?? '—'}
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <strong>Review Flags:</strong>{' '}
                  {selectedPunch.review_flags.length > 0 ? selectedPunch.review_flags.join(', ') : 'None'}
                </div>
              </div>
            </div>

            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setSelectedPunch(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {lightboxFrameUrl && (
        <div
          className="modal-overlay"
          style={{ zIndex: 1100 }}
          onClick={() => setLightboxFrameUrl(null)}
        >
          <div
            className="modal-content"
            style={{ maxWidth: 640, padding: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightboxFrameUrl}
              alt="Enlarged evidence frame"
              style={{ width: '100%', maxHeight: '75vh', objectFit: 'contain', borderRadius: 8 }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setLightboxFrameUrl(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
