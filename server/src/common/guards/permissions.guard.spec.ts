import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionsGuard } from './permissions.guard';
import { PermissionsService } from '../../modules/permissions/permissions.service';

describe('PermissionsGuard', () => {
  let guard: PermissionsGuard;
  let reflector: Reflector;
  let permissionsService: { hasPermissions: jest.Mock };

  beforeEach(() => {
    reflector = new Reflector();
    permissionsService = {
      hasPermissions: jest.fn(),
    };
    guard = new PermissionsGuard(
      reflector,
      permissionsService as unknown as PermissionsService,
    );
  });

  function createContext(user: unknown, required?: string[]): ExecutionContext {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(required);
    return {
      getHandler: () => jest.fn(),
      getClass: () => jest.fn(),
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    } as unknown as ExecutionContext;
  }

  it('allows request when no permissions metadata is set', async () => {
    const ctx = createContext({ userId: 'EMP1', role: 'EMPLOYEE' }, undefined);
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(permissionsService.hasPermissions).not.toHaveBeenCalled();
  });

  it('throws 403 FEATURE_NOT_PERMITTED when user is missing', async () => {
    const ctx = createContext(undefined, ['tracking.use']);
    await expect(guard.canActivate(ctx)).rejects.toThrow(ForbiddenException);
  });

  it('throws 403 FEATURE_NOT_PERMITTED when permission check returns false', async () => {
    permissionsService.hasPermissions.mockResolvedValue(false);
    const ctx = createContext({ userId: 'EMP1', role: 'EMPLOYEE' }, ['tracking.use']);

    try {
      await guard.canActivate(ctx);
      fail('Expected ForbiddenException');
    } catch (err) {
      expect(err).toBeInstanceOf(ForbiddenException);
      expect((err as ForbiddenException).getResponse()).toMatchObject({
        code: 'FEATURE_NOT_PERMITTED',
      });
    }
  });

  it('allows request when permission check returns true', async () => {
    permissionsService.hasPermissions.mockResolvedValue(true);
    const ctx = createContext({ userId: 'SUP1', role: 'SUPERVISOR' }, ['tracking.use']);
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(permissionsService.hasPermissions).toHaveBeenCalledWith('SUPERVISOR', ['tracking.use']);
  });
});
