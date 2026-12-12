import React from 'react';
import { AdminTab, AuthSession, hasPermission } from '../types';
import { clearSession } from '../api';
import { Building2, Users, Clock, LogOut, Shield, Navigation, ShieldAlert, Settings, UserCheck } from 'lucide-react';

interface NavbarProps {
  session: AuthSession;
  activeTab: AdminTab;
  onSelectTab: (tab: AdminTab) => void;
  onLogout: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ session, activeTab, onSelectTab, onLogout }) => {
  const handleSignOut = () => {
    clearSession();
    onLogout();
  };

  const canPunches =
    hasPermission(session.user, 'attendance.view') ||
    hasPermission(session.user, 'punches.view') ||
    hasPermission(session.user, 'reports.view');
  const canManpower = hasPermission(session.user, 'manpower.manage');
  const canUsers = hasPermission(session.user, 'users.manage');
  const canSites = hasPermission(session.user, 'sites.manage');
  const canTracking = hasPermission(session.user, 'tracking.view');
  const canAudit = hasPermission(session.user, 'audit.view');
  const canSettings =
    hasPermission(session.user, 'settings.manage') ||
    hasPermission(session.user, 'roles.manage') ||
    hasPermission(session.user, 'shifts.manage');

  return (
    <header className="navbar">
      <div className="nav-container">
        <div className="nav-brand">
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              background: 'var(--primary)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Shield size={20} />
          </div>
          <span>Attendance Admin</span>
        </div>

        <nav className="nav-tabs">
          {canPunches && (
            <button
              className={`nav-tab ${activeTab === 'punches' ? 'active' : ''}`}
              onClick={() => onSelectTab('punches')}
            >
              <Clock size={18} />
              <span>Attendance</span>
            </button>
          )}
          {canManpower && (
            <button
              className={`nav-tab ${activeTab === 'manpower' ? 'active' : ''}`}
              onClick={() => onSelectTab('manpower')}
            >
              <UserCheck size={18} />
              <span>Manpower</span>
            </button>
          )}
          {canUsers && (
            <button
              className={`nav-tab ${activeTab === 'users' ? 'active' : ''}`}
              onClick={() => onSelectTab('users')}
            >
              <Users size={18} />
              <span>Employees</span>
            </button>
          )}
          {canSites && (
            <button
              className={`nav-tab ${activeTab === 'sites' ? 'active' : ''}`}
              onClick={() => onSelectTab('sites')}
            >
              <Building2 size={18} />
              <span>Office Sites</span>
            </button>
          )}
          {canTracking && (
            <button
              className={`nav-tab ${activeTab === 'tracking' ? 'active' : ''}`}
              onClick={() => onSelectTab('tracking')}
            >
              <Navigation size={18} />
              <span>Field Tracking</span>
            </button>
          )}
          {canAudit && (
            <button
              className={`nav-tab ${activeTab === 'audit' ? 'active' : ''}`}
              onClick={() => onSelectTab('audit')}
            >
              <ShieldAlert size={18} />
              <span>Audit Trail</span>
            </button>
          )}
          {canSettings && (
            <button
              className={`nav-tab ${activeTab === 'settings' ? 'active' : ''}`}
              onClick={() => onSelectTab('settings')}
            >
              <Settings size={18} />
              <span>Settings</span>
            </button>
          )}
        </nav>

        <div className="nav-profile">
          <div className="user-badge">
            <span className="user-badge-name">{session.user.name || session.user.userId}</span>
            <span className="user-badge-role">{session.user.role} ({session.user.userId})</span>
          </div>
          <button
            onClick={handleSignOut}
            className="btn btn-secondary btn-sm"
            title="Sign Out"
            style={{ color: 'var(--error)' }}
          >
            <LogOut size={16} /> Sign Out
          </button>
        </div>
      </div>
    </header>
  );
};
