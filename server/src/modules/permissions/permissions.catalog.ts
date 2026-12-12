export interface PermissionDefinition {
  key: string;
  label: string;
  description: string;
  category: 'Attendance' | 'Management' | 'Tracking' | 'Mobile App' | 'System';
}

export const PERMISSIONS_CATALOG: PermissionDefinition[] = [
  {
    key: 'attendance.view',
    label: 'View Daily Attendance',
    description: 'View consolidated daily attendance records',
    category: 'Attendance',
  },
  {
    key: 'attendance.export',
    label: 'Export Daily Attendance',
    description: 'Export daily attendance reports to CSV',
    category: 'Attendance',
  },
  {
    key: 'punches.view',
    label: 'View Punches',
    description: 'View individual punch logs',
    category: 'Attendance',
  },
  {
    key: 'punches.export',
    label: 'Export Punches',
    description: 'Export individual punch logs to CSV',
    category: 'Attendance',
  },
  {
    key: 'punches.delete',
    label: 'Delete Punches',
    description: 'Soft-delete IN/OUT punches for the current shift date on accessible sites',
    category: 'Attendance',
  },
  {
    key: 'attendance.mark_others',
    label: 'Mark Attendance for Others',
    description: 'Mark attendance on behalf of employees in accessible sites (supervisor proxy flow)',
    category: 'Attendance',
  },
  {
    key: 'reports.view',
    label: 'View Manpower Reports',
    description: 'View daily, summary, and employee manpower reports',
    category: 'Attendance',
  },
  {
    key: 'scope.all_sites',
    label: 'All-Sites Scope',
    description: 'Access all office sites instead of only assigned/created sites',
    category: 'Management',
  },
  {
    key: 'users.manage',
    label: 'Manage Users',
    description: 'Create, edit, deactivate users, reset photos and passwords',
    category: 'Management',
  },
  {
    key: 'sites.manage',
    label: 'Manage Office Sites',
    description: 'Create, edit, activate, and deactivate office sites',
    category: 'Management',
  },
  {
    key: 'shifts.manage',
    label: 'Manage Site Shifts',
    description: 'Create, edit, and deactivate shifts per office site',
    category: 'Management',
  },
  {
    key: 'manpower.manage',
    label: 'Manage Shift Manpower',
    description: 'Edit approved and required manpower per shift for accessible sites',
    category: 'Management',
  },
  {
    key: 'tracking.view',
    label: 'View Admin Field Tracking',
    description: 'View employee field-tracking sessions and route maps in admin portal',
    category: 'Tracking',
  },
  {
    key: 'tracking.use',
    label: 'Use Field Tracker (App)',
    description: 'Start, record, and sync field-tracking trips in the mobile app',
    category: 'Tracking',
  },
  {
    key: 'roaming.punch',
    label: 'Roaming Punch (App)',
    description: 'Punch in/out away from assigned office geofences',
    category: 'Mobile App',
  },
  {
    key: 'app.admin_panel',
    label: 'Mobile Admin Panel (App)',
    description: 'Access the in-app admin management screen',
    category: 'Mobile App',
  },
  {
    key: 'audit.view',
    label: 'View Biometric Audit Trail',
    description: 'Access flagged punches, full punch audit trail, and evidence',
    category: 'System',
  },
  {
    key: 'settings.manage',
    label: 'Manage Settings',
    description: 'Configure app update releases, evidence capture, and retention',
    category: 'System',
  },
  {
    key: 'roles.manage',
    label: 'Manage Roles & Permissions',
    description: 'Create, edit, and delete custom roles and their permissions',
    category: 'System',
  },
];

export const ALL_PERMISSION_KEYS: string[] = PERMISSIONS_CATALOG.map((p) => p.key);

export const SYSTEM_ROLE_DEFAULTS: Record<
  string,
  { description: string; countsTowardsManpower: boolean; permissions: string[] }
> = {
  EMPLOYEE: {
    description: 'Standard employee (attendance punch, no field tracker)',
    countsTowardsManpower: true,
    permissions: [],
  },
  SUPERVISOR: {
    description: 'Site supervisor (site-scoped management, field tracker, roaming punch)',
    countsTowardsManpower: false,
    permissions: [
      'attendance.view',
      'attendance.export',
      'punches.view',
      'punches.export',
      'punches.delete',
      'users.manage',
      'sites.manage',
      'manpower.manage',
      'tracking.view',
      'tracking.use',
      'roaming.punch',
      'app.admin_panel',
      'attendance.mark_others',
      'reports.view',
    ],
  },
  ADMIN: {
    description: 'System administrator (full attendance, users, sites, tracking)',
    countsTowardsManpower: false,
    permissions: [
      'attendance.view',
      'attendance.export',
      'punches.view',
      'punches.export',
      'punches.delete',
      'users.manage',
      'sites.manage',
      'tracking.view',
      'tracking.use',
      'roaming.punch',
      'app.admin_panel',
      'reports.view',
      'scope.all_sites',
    ],
  },
  SUPER_ADMIN: {
    description: 'Super administrator (all permissions including audit trail, roles, and settings)',
    countsTowardsManpower: false,
    permissions: [...ALL_PERMISSION_KEYS],
  },
};
