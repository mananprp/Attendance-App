import React, { useState } from 'react';
import { AdminSite, AuthSession, hasPermission } from '../types';
import { AttendanceLogsView } from './AttendanceLogsView';
import { ManpowerReportView } from './ManpowerReportView';
import { TodayByShiftView } from './TodayByShiftView';
import { ShortageReportView } from './ShortageReportView';

interface AttendanceViewProps {
  sites: AdminSite[];
  session: AuthSession;
}

export const AttendanceView: React.FC<AttendanceViewProps> = ({ sites, session }) => {
  const canLogs = hasPermission(session.user, 'attendance.view');
  const canReports = hasPermission(session.user, 'reports.view');
  const [subTab, setSubTab] = useState<'logs' | 'today_shift' | 'shortage' | 'reports'>(
    canLogs ? 'logs' : 'today_shift',
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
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
          <>
            <button
              type="button"
              className={`btn ${subTab === 'today_shift' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setSubTab('today_shift')}
            >
              Today by Shift
            </button>
            <button
              type="button"
              className={`btn ${subTab === 'shortage' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setSubTab('shortage')}
            >
              Shortage Report
            </button>
            <button
              type="button"
              className={`btn ${subTab === 'reports' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setSubTab('reports')}
            >
              Manpower Report
            </button>
          </>
        )}
      </div>

      {subTab === 'logs' && canLogs && <AttendanceLogsView sites={sites} session={session} />}
      {subTab === 'today_shift' && canReports && <TodayByShiftView sites={sites} session={session} />}
      {subTab === 'shortage' && canReports && <ShortageReportView sites={sites} />}
      {subTab === 'reports' && canReports && <ManpowerReportView sites={sites} />}
    </div>
  );
};
