import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PermissionsService } from './permissions.service';
import { RoleEntity } from '../../database/entities/role.entity';
import { RolePermissionEntity } from '../../database/entities/role-permission.entity';
import { UserEntity } from '../../database/entities/user.entity';
import { ALL_PERMISSION_KEYS } from './permissions.catalog';

describe('PermissionsService', () => {
  let service: PermissionsService;
  let roleRepo: any;
  let rolePermRepo: any;
  let userRepo: any;

  beforeEach(async () => {
    roleRepo = {
      count: jest.fn().mockResolvedValue(4),
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((v) => ({ id: 10, ...v })),
      save: jest.fn(async (v) => ({ id: 10, createdAt: new Date(), updatedAt: new Date(), ...v })),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    rolePermRepo = {
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => v),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    userRepo = {
      count: jest.fn().mockResolvedValue(0),
      createQueryBuilder: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue([]),
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PermissionsService,
        { provide: getRepositoryToken(RoleEntity), useValue: roleRepo },
        { provide: getRepositoryToken(RolePermissionEntity), useValue: rolePermRepo },
        { provide: getRepositoryToken(UserEntity), useValue: userRepo },
      ],
    }).compile();

    service = module.get<PermissionsService>(PermissionsService);
  });

  it('grants SUPER_ADMIN all catalog permissions', async () => {
    roleRepo.findOne.mockResolvedValue({ id: 4, name: 'SUPER_ADMIN', captureEvidence: false });
    const access = await service.resolveRoleAccess('SUPER_ADMIN');
    expect(access.permissions).toEqual(ALL_PERMISSION_KEYS);
  });

  it('caches role access for subsequent lookups', async () => {
    roleRepo.findOne.mockResolvedValue({
      id: 1,
      name: 'EMPLOYEE',
      captureEvidence: true,
      countsTowardsManpower: true,
      permissions: [{ roleId: 1, permission: 'roaming.punch' }],
    });

    const first = await service.resolveRoleAccess('EMPLOYEE');
    const second = await service.resolveRoleAccess('EMPLOYEE');

    expect(first).toEqual({
      permissions: ['roaming.punch'],
      captureEvidence: true,
      countsTowardsManpower: true,
    });
    expect(second).toEqual(first);
    expect(roleRepo.findOne).toHaveBeenCalledTimes(1);
  });

  it('rejects unknown permissions when creating a role', async () => {
    roleRepo.findOne.mockResolvedValue(null);
    await expect(
      service.createRole({ name: 'CUSTOM_ONE', permissions: ['not.a.real.permission'] }),
    ).rejects.toThrow(BadRequestException);
  });

  it('prevents editing SUPER_ADMIN role', async () => {
    roleRepo.findOne.mockResolvedValue({
      id: 4,
      name: 'SUPER_ADMIN',
      isSystem: true,
      captureEvidence: false,
    });
    await expect(service.updateRole(4, { description: 'Hacked' })).rejects.toThrow(ForbiddenException);
  });

  it('prevents deleting system roles', async () => {
    roleRepo.findOne.mockResolvedValue({
      id: 1,
      name: 'EMPLOYEE',
      isSystem: true,
    });
    await expect(service.deleteRole(1)).rejects.toThrow(BadRequestException);
  });

  it('returns 409 Conflict with user_count when deleting a role that is in use', async () => {
    roleRepo.findOne.mockResolvedValue({
      id: 9,
      name: 'SITE_AUDITOR',
      isSystem: false,
    });
    userRepo.count.mockResolvedValue(3);

    try {
      await service.deleteRole(9);
      fail('Expected ConflictException');
    } catch (err) {
      expect(err).toBeInstanceOf(ConflictException);
      expect((err as ConflictException).getResponse()).toMatchObject({
        code: 'ROLE_IN_USE',
        user_count: 3,
      });
    }
  });

  it('throws NotFoundException when deleting non-existent role', async () => {
    roleRepo.findOne.mockResolvedValue(null);
    await expect(service.deleteRole(999)).rejects.toThrow(NotFoundException);
  });
});
