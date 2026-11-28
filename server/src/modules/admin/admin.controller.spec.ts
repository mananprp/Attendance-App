import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { UserRole } from '../../database/entities/user.entity';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

describe('AdminController', () => {
  let controller: AdminController;
  let adminService: Partial<Record<keyof AdminService, jest.Mock>>;

  beforeEach(async () => {
    adminService = {
      getFlaggedPunches: jest.fn().mockResolvedValue([]),
      getAuditPunches: jest.fn().mockResolvedValue({ total: 0, items: [] }),
      exportAuditPunchesCsv: jest.fn().mockResolvedValue(''),
      getAllAttendance: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AdminController],
      providers: [
        {
          provide: AdminService,
          useValue: adminService,
        },
      ],
    }).compile();

    controller = module.get<AdminController>(AdminController);
  });

  describe('getFlaggedPunches', () => {
    it('throws ForbiddenException when caller is SUPERVISOR', async () => {
      const supervisorUser: AuthenticatedUser = {
        userId: 'SUP001',
        role: UserRole.SUPERVISOR,
        siteCode: 'OFFICE_A',
      };

      await expect(
        controller.getFlaggedPunches('2026-11-23', supervisorUser),
      ).rejects.toThrow(ForbiddenException);

      expect(adminService.getFlaggedPunches).not.toHaveBeenCalled();
    });

    it('throws ForbiddenException when caller is EMPLOYEE', async () => {
      const employeeUser: AuthenticatedUser = {
        userId: 'EMP001',
        role: UserRole.EMPLOYEE,
        siteCode: 'OFFICE_A',
      };

      await expect(
        controller.getFlaggedPunches('2026-11-23', employeeUser),
      ).rejects.toThrow(ForbiddenException);

      expect(adminService.getFlaggedPunches).not.toHaveBeenCalled();
    });

    it('allows ADMIN caller and calls adminService.getFlaggedPunches', async () => {
      const adminUser: AuthenticatedUser = {
        userId: 'ADMIN001',
        role: UserRole.ADMIN,
      };

      const mockData = [
        {
          punch_uuid: 'punch-1',
          user_id: 'EMP001',
          user_name: 'Employee One',
          date_local: '2026-11-23',
          type: 'IN',
          punch_time_utc: new Date().toISOString(),
          match_score: 0.88,
          match_score_raw: 0.48,
          frame_scores: '0.48,0.46',
          app_version: '1.0.1',
          ref_user_id: 'EMP001',
          ref_photo_hash: 'hash123',
          ref_photo_version: 1,
          review_flags: ['FLAG_MARGINAL'],
        },
      ];

      (adminService.getFlaggedPunches as jest.Mock).mockResolvedValue(mockData);

      const result = await controller.getFlaggedPunches('2026-11-23', adminUser);

      expect(result).toEqual(mockData);
      expect(adminService.getFlaggedPunches).toHaveBeenCalledWith('2026-11-23', adminUser);
    });
  });

  describe('getAuditPunches', () => {
    it('throws ForbiddenException when caller is SUPERVISOR', async () => {
      const supervisorUser: AuthenticatedUser = {
        userId: 'SUP001',
        role: UserRole.SUPERVISOR,
        siteCode: 'OFFICE_A',
      };

      await expect(
        controller.getAuditPunches({}, supervisorUser),
      ).rejects.toThrow(ForbiddenException);

      expect(adminService.getAuditPunches).not.toHaveBeenCalled();
    });

    it('allows ADMIN caller and delegates to adminService.getAuditPunches', async () => {
      const adminUser: AuthenticatedUser = {
        userId: 'ADMIN001',
        role: UserRole.ADMIN,
      };
      const expected = { total: 1, items: [] };
      (adminService.getAuditPunches as jest.Mock).mockResolvedValue(expected);

      const result = await controller.getAuditPunches({ user_id: 'EMP001' }, adminUser);

      expect(result).toEqual(expected);
      expect(adminService.getAuditPunches).toHaveBeenCalledWith({ user_id: 'EMP001' }, adminUser);
    });
  });
});
