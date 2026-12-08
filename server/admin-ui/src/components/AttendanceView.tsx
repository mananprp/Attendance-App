import React, { useState } from 'react';
import { AdminSite, AuthSession, hasPermission } from '../types';
import { AttendanceLogsView } from './AttendanceLogsView';
import { ManpowerReportView } from './ManpowerReportView';

interface AttendanceViewProps {
  sites: AdminSite[];
  session: AuthSession;
}

export const AttendanceView: React.FC<AttendanceViewProps> = ({ sites, session }) => {
  const canLogs = hasPermission(session.user, 'attendance.view');
  const canReports = hasPermission(session.user, 'reports.view');
  const [subTab, setSubTab] = useState<'logs' | 'reports'>(canLogs ? 'logs' : 'reports');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        {canLogs && (
          <button
            type="button"
            className={`btn ${subTab === 'logs' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setSubTab('logs')}
          >
            Logs
          </button>
        )}
        {canReports && (
          <button
            type="button"
            className={`btn ${subTab === 'reports' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setSubTab('reports')}
          >
            Manpower Report
          </button>
        )}
      </div>

      {subTab === 'logs' && canLogs && <AttendanceLogsView sites={sites} session={session} />}
      {subTab === 'reports' && canReports && <ManpowerReportView sites={sites} />}
    </div>
  );
};
