import { Test, TestingModule } from '@nestjs/testing';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { PermissionsService } from '../permissions/permissions.service';
import { PERMISSIONS_KEY } from '../../common/decorators/require-permissions.decorator';
import { UserRole } from '../../database/entities/user.entity';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

describe('AdminController', () => {
  let controller: AdminController;
  let adminService: Partial<Record<keyof AdminService, jest.Mock>>;
  let permissionsService: Partial<Record<keyof PermissionsService, jest.Mock>>;

  beforeEach(async () => {
    adminService = {
      getFlaggedPunches: jest.fn().mockResolvedValue([]),
      getAuditPunches: jest.fn().mockResolvedValue({ total: 0, items: [] }),
      exportAuditPunchesCsv: jest.fn().mockResolvedValue(''),
      getAllAttendance: jest.fn().mockResolvedValue([]),
      getAppVersionConfig: jest.fn().mockResolvedValue({ latest_version_code: 1 }),
      updateAppVersionConfig: jest.fn().mockResolvedValue({ latest_version_code: 2 }),
    };

    permissionsService = {
      getCatalog: jest.fn().mockReturnValue([]),
      listRoles: jest.fn().mockResolvedValue([]),
      createRole: jest.fn().mockResolvedValue({ id: 5, name: 'AUDITOR' }),
      updateRole: jest.fn().mockResolvedValue({ id: 5, name: 'AUDITOR' }),
      deleteRole: jest.fn().mockResolvedValue({ success: true, message: 'Deleted' }),
      hasPermissions: jest.fn().mockResolvedValue(true),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AdminController],
      providers: [
        { provide: AdminService, useValue: adminService },
        { provide: PermissionsService, useValue: permissionsService },
      ],
    }).compile();

    controller = module.get<AdminController>(AdminController);
  });

  describe('permission metadata', () => {
    it('requires audit.view on audit endpoints', () => {
      expect(Reflect.getMetadata(PERMISSIONS_KEY, AdminController.prototype.getFlaggedPunches)).toEqual(['audit.view']);
      expect(Reflect.getMetadata(PERMISSIONS_KEY, AdminController.prototype.getAuditPunches)).toEqual(['audit.view']);
      expect(Reflect.getMetadata(PERMISSIONS_KEY, AdminController.prototype.exportAuditPunchesCsv)).toEqual(['audit.view']);
    });

    it('requires settings.manage on app-version endpoints', () => {
      expect(Reflect.getMetadata(PERMISSIONS_KEY, AdminController.prototype.getAppVersionConfig)).toEqual(['settings.manage']);
      expect(Reflect.getMetadata(PERMISSIONS_KEY, AdminController.prototype.updateAppVersionConfig)).toEqual(['settings.manage']);
    });

    it('requires roles.manage on role mutation endpoints and users.manage on listRoles', () => {
      expect(Reflect.getMetadata(PERMISSIONS_KEY, AdminController.prototype.getPermissions)).toEqual(['roles.manage']);
      expect(Reflect.getMetadata(PERMISSIONS_KEY, AdminController.prototype.listRoles)).toEqual(['users.manage']);
      expect(Reflect.getMetadata(PERMISSIONS_KEY, AdminController.prototype.createRole)).toEqual(['roles.manage']);
      expect(Reflect.getMetadata(PERMISSIONS_KEY, AdminController.prototype.updateRole)).toEqual(['roles.manage']);
      expect(Reflect.getMetadata(PERMISSIONS_KEY, AdminController.prototype.deleteRole)).toEqual(['roles.manage']);
    });
  });

  describe('delegation', () => {
    it('delegates getFlaggedPunches to adminService', async () => {
      const superAdmin: AuthenticatedUser = { userId: 'EMP2001', role: UserRole.SUPER_ADMIN };
      const mockData = [{ punch_uuid: 'punch-1' }];
      (adminService.getFlaggedPunches as jest.Mock).mockResolvedValue(mockData);

      const result = await controller.getFlaggedPunches('2026-11-23', superAdmin);
      expect(result).toEqual(mockData);
      expect(adminService.getFlaggedPunches).toHaveBeenCalledWith('2026-11-23', superAdmin);
    });

    it('delegates getAuditPunches to adminService', async () => {
      const superAdmin: AuthenticatedUser = { userId: 'EMP2001', role: UserRole.SUPER_ADMIN };
      const expected = { total: 1, items: [] };
      (adminService.getAuditPunches as jest.Mock).mockResolvedValue(expected);

      const result = await controller.getAuditPunches({ user_id: 'EMP001' }, superAdmin);
      expect(result).toEqual(expected);
      expect(adminService.getAuditPunches).toHaveBeenCalledWith({ user_id: 'EMP001' }, superAdmin);
    });

    it('delegates role endpoints to permissionsService', async () => {
      await controller.getPermissions();
      await controller.listRoles();
      await controller.createRole({ name: 'AUDITOR', permissions: ['audit.view'] });
      await controller.updateRole(5, { description: 'Updated' });
      await controller.deleteRole(5);

      expect(permissionsService.getCatalog).toHaveBeenCalled();
      expect(permissionsService.listRoles).toHaveBeenCalled();
      expect(permissionsService.createRole).toHaveBeenCalledWith({
        name: 'AUDITOR',
        permissions: ['audit.view'],
      });
      expect(permissionsService.updateRole).toHaveBeenCalledWith(5, { description: 'Updated' }, undefined);
      expect(permissionsService.deleteRole).toHaveBeenCalledWith(5);
    });
  });
});
