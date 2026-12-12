import React, { useEffect, useState } from 'react';
import { api } from '../api';
import {
  AdminDailyAttendance,
  AuthSession,
  DayRawPunch,
  PunchEvidenceResponse,
  hasPermission,
} from '../types';
import { ExternalLink, MapPin, Shield, Trash2, UserCheck, X } from 'lucide-react';

interface AttendanceDayDrawerProps {
  record: AdminDailyAttendance | null;
  session: AuthSession;
  onClose: () => void;
  onPunchDeleted?: () => void;
}

export const AttendanceDayDrawer: React.FC<AttendanceDayDrawerProps> = ({
  record,
  session,
  onClose,
  onPunchDeleted,
}) => {
  const canAudit = hasPermission(session.user, 'audit.view');
  const canDelete = hasPermission(session.user, 'punches.delete');
  const [punches, setPunches] = useState<DayRawPunch[]>([]);
  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [evidenceByPunch, setEvidenceByPunch] = useState<Record<string, PunchEvidenceResponse>>({});

  useEffect(() => {
    if (!record) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setEvidenceByPunch({});

    api
      .getDayPunchesForUser(record.user_id, record.date_local)
      .then(async (rows) => {
        if (cancelled) return;
        setPunches(rows);
        if (canAudit) {
          const entries = await Promise.all(
            rows.map(async (p) => {
              try {
                const ev = await api.getPunchEvidence(p.punch_uuid);
                return [p.punch_uuid, ev] as const;
              } catch {
                return null;
              }
            }),
          );
          if (!cancelled) {
            const map: Record<string, PunchEvidenceResponse> = {};
            for (const entry of entries) {
              if (entry) map[entry[0]] = entry[1];
            }
            setEvidenceByPunch(map);
          }
        }
      })
      .catch((err: any) => {
        if (!cancelled) setError(err.message || 'Failed to load day punches');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [record, canAudit]);

  if (!record) return null;

  const handleDeletePunch = async (p: DayRawPunch) => {
    const reason = window.prompt(
      `Delete ${p.type} punch (and its paired IN/OUT) for ${record.user_name} on ${record.date_local}?\n\nEnter required reason:`,
    );
    if (reason === null) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setError('A reason is required to delete a punch.');
      return;
    }
    try {
      setDeletingId(p.punch_uuid);
      setError(null);
      await api.deletePunch(p.punch_uuid, trimmed);
      const updated = await api.getDayPunchesForUser(record.user_id, record.date_local);
      setPunches(updated);
      onPunchDeleted?.();
    } catch (err: any) {
      setError(err.message || 'Failed to delete punch');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      className="modal-overlay"
      style={{ justifyContent: 'flex-end', alignItems: 'stretch', padding: 0 }}
      onClick={onClose}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 480,
          background: '#fff',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '-8px 0 30px rgba(0,0,0,0.12)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            padding: '18px 20px',
            borderBottom: '1px solid var(--border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
              {record.user_name} ({record.user_id})
            </h3>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              {record.date_local} • Site: {record.site_code} • Status: {record.status}
            </div>
          </div>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {loading && <div style={{ color: 'var(--text-secondary)' }}>Loading day punches...</div>}
          {error && <div style={{ color: 'var(--error)' }}>{error}</div>}
          {!loading && !error && punches.length === 0 && (
            <div style={{ color: 'var(--text-secondary)' }}>No raw punches found for this day.</div>
          )}

          {punches.map((p) => {
            const ev = evidenceByPunch[p.punch_uuid];
            return (
              <div
                key={p.punch_uuid}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 10,
                  padding: 14,
                  background: '#f8fafc',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.92rem' }}>
                    {p.type} — {p.punch_time_local}
                  </span>
                  <span
                    className={`badge ${p.method === 'SUPERVISOR' ? 'badge-in-progress' : 'badge-employee'}`}
                  >
                    {p.method === 'SUPERVISOR' ? (
                      <>
                        <UserCheck size={12} /> Marked by {p.marked_by_name || p.marked_by_user_id || 'Supervisor'}
                      </>
                    ) : (
                      'Self'
                    )}
                  </span>
                </div>

                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <span>
                    <MapPin size={12} style={{ verticalAlign: 'middle' }} /> {p.location_type}
                    {p.distance_m != null ? ` (${Math.round(p.distance_m)}m)` : ''}
                  </span>
                  <a
                    href={p.maps_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: 'var(--primary)', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  >
                    Map <ExternalLink size={12} />
                  </a>
                  {canDelete && (
                    <button
                      type="button"
                      disabled={deletingId === p.punch_uuid}
                      onClick={() => handleDeletePunch(p)}
                      className="btn btn-secondary btn-sm"
                      style={{ marginLeft: 'auto', color: 'var(--error)', padding: '2px 8px', fontSize: '0.75rem' }}
                    >
                      <Trash2 size={12} /> {deletingId === p.punch_uuid ? 'Deleting...' : 'Delete'}
                    </button>
                  )}
                </div>

                {canAudit && (
                  <div
                    style={{
                      marginTop: 6,
                      paddingTop: 8,
                      borderTop: '1px dashed var(--border)',
                      fontSize: '0.78rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>
                      <Shield size={12} /> Audit Details
                    </div>
                    <div>
                      Score: {p.match_score != null ? `${(p.match_score * 100).toFixed(1)}%` : '—'} | Raw:{' '}
                      {p.match_score_raw != null ? p.match_score_raw.toFixed(4) : '—'}
                    </div>
                    <div style={{ wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                      Frames: {p.frame_scores ? p.frame_scores.split(',').join(', ') : '—'}
                    </div>
                    <div style={{ wordBreak: 'break-all', overflowWrap: 'anywhere' }}>
                      Ref Hash: <span style={{ fontFamily: 'monospace' }}>{p.ref_photo_hash || '—'}</span>
                    </div>
                    {ev?.status === 'AVAILABLE' && ev.frames.length > 0 && (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, marginTop: 6 }}>
                        {ev.frames.map((f) => (
                          <div key={f.frame_index}>
                            <img
                              src={f.url}
                              alt={`Frame ${f.frame_index}`}
                              style={{ width: '100%', height: 68, objectFit: 'cover', borderRadius: 6 }}
                            />
                            <div style={{ fontSize: '0.7rem', textAlign: 'center' }}>
                              #{f.frame_index}: {f.frame_score != null ? f.frame_score.toFixed(3) : '—'}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
