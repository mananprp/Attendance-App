import React, { useState, useEffect } from 'react';
import { api, getStoredUser, getAuthToken, saveSession, setOnUnauthorized } from './api';
import { AdminTab, AuthSession, AdminSite, hasPermission } from './types';
import { LoginPage } from './components/LoginPage';
import { Navbar } from './components/Navbar';
import { PunchesView } from './components/PunchesView';
import { AttendanceView } from './components/AttendanceView';
import { UsersView } from './components/UsersView';
import { SitesView } from './components/SitesView';
import { TrackingView } from './components/TrackingView';
import { AuditView } from './components/AuditView';
import { SettingsView } from './components/SettingsView';
import { ManpowerView } from './components/ManpowerView';

function isTabAllowed(user: AuthSession['user'], tab: AdminTab): boolean {
  switch (tab) {
    case 'punches':
      return (
        hasPermission(user, 'attendance.view') ||
        hasPermission(user, 'punches.view') ||
        hasPermission(user, 'reports.view')
      );
    case 'manpower':
      return hasPermission(user, 'manpower.manage');
    case 'users':
      return hasPermission(user, 'users.manage');
    case 'sites':
      return hasPermission(user, 'sites.manage');
    case 'tracking':
      return hasPermission(user, 'tracking.view');
    case 'audit':
      return hasPermission(user, 'audit.view');
    case 'settings':
      return (
        hasPermission(user, 'settings.manage') ||
        hasPermission(user, 'roles.manage') ||
        hasPermission(user, 'shifts.manage')
      );
    default:
      return false;
  }
}

export function App() {
  const [session, setSession] = useState<AuthSession | null>(() => {
    const token = getAuthToken();
    const user = getStoredUser();
    return token && user ? { token, user } : null;
  });

  const [activeTab, setActiveTab] = useState<AdminTab>('punches');
  const [sites, setSites] = useState<AdminSite[]>([]);

  useEffect(() => {
    setOnUnauthorized(() => {
      setSession(null);
    });
  }, []);

  useEffect(() => {
    if (!session?.token) return;
    api
      .getMe()
      .then((me) => {
        const updated: AuthSession = {
          token: session.token,
          user: {
            userId: me.user_id,
            name: me.name,
            role: me.role,
            siteCode: me.site_code,
            permissions: me.permissions,
            evidence_capture_enabled: me.evidence_capture_enabled,
          },
        };
        saveSession(updated);
        setSession(updated);
      })
      .catch(() => {
        // Handled by 401 interceptor if token expired
      });
  }, [session?.token]);

  const loadSites = async () => {
    try {
      const data = await api.getSites();
      setSites(data);
    } catch (err) {
      console.error('Failed to load sites', err);
    }
  };

  useEffect(() => {
    if (session) {
      if (hasPermission(session.user, 'sites.manage')) {
        loadSites();
      }
      if (!isTabAllowed(session.user, activeTab)) {
        const order: AdminTab[] = ['punches', 'manpower', 'users', 'sites', 'tracking', 'audit', 'settings'];
        const nextTab = order.find((t) => isTabAllowed(session.user, t)) || 'punches';
        if (nextTab !== activeTab) {
          setActiveTab(nextTab);
        }
      }
    }
  }, [session, activeTab]);

  if (!session) {
    return <LoginPage onLoginSuccess={(newSession) => setSession(newSession)} />;
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Navbar
        session={session}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onLogout={() => setSession(null)}
      />

      <main className="main-content" style={{ flex: 1 }}>
        {activeTab === 'punches' && isTabAllowed(session.user, 'punches') && (
          <AttendanceView sites={sites} session={session} />
        )}
        {activeTab === 'manpower' && isTabAllowed(session.user, 'manpower') && (
          <ManpowerView />
        )}
        {activeTab === 'users' && isTabAllowed(session.user, 'users') && (
          <UsersView sites={sites} currentUser={session.user} />
        )}
        {activeTab === 'sites' && isTabAllowed(session.user, 'sites') && (
          <SitesView sites={sites} onRefreshSites={loadSites} />
        )}
        {activeTab === 'tracking' && isTabAllowed(session.user, 'tracking') && <TrackingView />}
        {activeTab === 'audit' && isTabAllowed(session.user, 'audit') && (
          <AuditView sites={sites} />
        )}
        {activeTab === 'settings' && isTabAllowed(session.user, 'settings') && (
          <SettingsView session={session} />
        )}
      </main>
    </div>
  );
}

export default App;
