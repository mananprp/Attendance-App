import {
  Injectable,
  OnModuleInit,
  ConflictException,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RoleEntity } from '../../database/entities/role.entity';
import { RolePermissionEntity } from '../../database/entities/role-permission.entity';
import { UserEntity, UserRole } from '../../database/entities/user.entity';
import {
  ALL_PERMISSION_KEYS,
  PERMISSIONS_CATALOG,
  SYSTEM_ROLE_DEFAULTS,
} from './permissions.catalog';

export interface RoleAccessInfo {
  permissions: string[];
  captureEvidence: boolean;
  countsTowardsManpower: boolean;
}

export interface RoleDto {
  id: number;
  name: string;
  description: string | null;
  is_system: boolean;
  capture_evidence: boolean;
  counts_towards_manpower: boolean;
  permissions: string[];
  user_count: number;
}

interface CacheEntry {
  value: RoleAccessInfo;
  expiresAt: number;
}

const ROLE_NAME_REGEX = /^[A-Z0-9_]{2,64}$/;
const CACHE_TTL_MS = 45_000; // 45s TTL

@Injectable()
export class PermissionsService implements OnModuleInit {
  private readonly logger = new Logger(PermissionsService.name);
  private readonly cache = new Map<string, CacheEntry>();

  constructor(
    @InjectRepository(RoleEntity)
    private readonly roleRepository: Repository<RoleEntity>,
    @InjectRepository(RolePermissionEntity)
    private readonly rolePermRepository: Repository<RolePermissionEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.ensureSystemRolesSeeded();
    } catch (err) {
      this.logger.warn(`Skipping system role auto-seed on init: ${(err as Error).message}`);
    }
  }

  async ensureSystemRolesSeeded(): Promise<void> {
    const existingCount = await this.roleRepository.count();
    if (existingCount > 0) return;

    for (const [name, def] of Object.entries(SYSTEM_ROLE_DEFAULTS)) {
      const role = await this.roleRepository.save(
        this.roleRepository.create({
          name,
          description: def.description,
          isSystem: true,
          captureEvidence: false,
          countsTowardsManpower: def.countsTowardsManpower,
        }),
      );
      if (def.permissions.length > 0) {
        await this.rolePermRepository.save(
          def.permissions.map((perm) =>
            this.rolePermRepository.create({ roleId: role.id, permission: perm }),
          ),
        );
      }
    }
  }

  getCatalog() {
    return PERMISSIONS_CATALOG;
  }

  invalidateCache(roleName?: string): void {
    if (roleName) {
      this.cache.delete(roleName.trim().toUpperCase());
    } else {
      this.cache.clear();
    }
  }

  async resolveRoleAccess(roleName?: string): Promise<RoleAccessInfo> {
    const normalized = (roleName || UserRole.EMPLOYEE).trim().toUpperCase();
    const now = Date.now();
    const cached = this.cache.get(normalized);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }

    const role = await this.roleRepository.findOne({
      where: { name: normalized },
      relations: ['permissions'],
    });

    let access: RoleAccessInfo;
    if (normalized === UserRole.SUPER_ADMIN) {
      access = {
        permissions: [...ALL_PERMISSION_KEYS],
        captureEvidence: Boolean(role?.captureEvidence),
        countsTowardsManpower: role ? Boolean(role.countsTowardsManpower) : false,
      };
    } else if (role) {
      access = {
        permissions: (role.permissions || []).map((p) => p.permission),
        captureEvidence: Boolean(role.captureEvidence),
        countsTowardsManpower: Boolean(role.countsTowardsManpower),
      };
    } else {
      access = {
        permissions: [],
        captureEvidence: false,
        countsTowardsManpower: normalized === UserRole.EMPLOYEE,
      };
    }

    this.cache.set(normalized, { value: access, expiresAt: now + CACHE_TTL_MS });
    return access;
  }

  async hasPermissions(roleName: string | undefined, required: string[]): Promise<boolean> {
    if (required.length === 0) return true;
    const { permissions } = await this.resolveRoleAccess(roleName);
    const set = new Set(permissions);
    return required.every((req) => set.has(req));
  }

  async roleExists(roleName: string): Promise<boolean> {
    const normalized = roleName.trim().toUpperCase();
    const role = await this.roleRepository.findOne({ where: { name: normalized } });
    return Boolean(role);
  }

  private validatePermissionsList(permissions: string[]): string[] {
    const validSet = new Set(ALL_PERMISSION_KEYS);
    const unique = Array.from(new Set(permissions.map((p) => p.trim()).filter(Boolean)));
    for (const p of unique) {
      if (!validSet.has(p)) {
        throw new BadRequestException({
          code: 'INVALID_PERMISSION',
          message: `Unknown permission '${p}'.`,
        });
      }
    }
    return unique;
  }

  async listRoles(): Promise<RoleDto[]> {
    const [roles, users] = await Promise.all([
      this.roleRepository.find({ relations: ['permissions'], order: { id: 'ASC' } }),
      this.userRepository.find({ select: ['userId', 'role'] }),
    ]);

    const userCountByRole = new Map<string, number>();
    for (const u of users) {
      const key = (u.role || '').trim().toUpperCase();
      userCountByRole.set(key, (userCountByRole.get(key) || 0) + 1);
    }

    return roles.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description ?? null,
      is_system: Boolean(r.isSystem),
      capture_evidence: Boolean(r.captureEvidence),
      counts_towards_manpower: Boolean(r.countsTowardsManpower),
      permissions:
        r.name === UserRole.SUPER_ADMIN
          ? [...ALL_PERMISSION_KEYS]
          : (r.permissions || []).map((p) => p.permission),
      user_count: userCountByRole.get(r.name.toUpperCase()) || 0,
    }));
  }

  async createRole(input: {
    name: string;
    description?: string | null;
    permissions?: string[];
    capture_evidence?: boolean;
    counts_towards_manpower?: boolean;
  }): Promise<RoleDto> {
    const normalizedName = (input.name || '').trim().toUpperCase();
    if (!ROLE_NAME_REGEX.test(normalizedName)) {
      throw new BadRequestException({
        code: 'INVALID_ROLE_NAME',
        message: 'Role name must be 2–64 uppercase letters, digits, or underscores.',
      });
    }

    const existing = await this.roleRepository.findOne({ where: { name: normalizedName } });
    if (existing) {
      throw new ConflictException({
        code: 'ROLE_ALREADY_EXISTS',
        message: `Role '${normalizedName}' already exists.`,
      });
    }

    const validatedPerms = this.validatePermissionsList(input.permissions || []);
    const saved = await this.roleRepository.save(
      this.roleRepository.create({
        name: normalizedName,
        description: input.description?.trim() || null,
        isSystem: false,
        captureEvidence: Boolean(input.capture_evidence),
        countsTowardsManpower:
          input.counts_towards_manpower !== undefined
            ? Boolean(input.counts_towards_manpower)
            : true,
      }),
    );

    if (validatedPerms.length > 0) {
      await this.rolePermRepository.save(
        validatedPerms.map((perm) =>
          this.rolePermRepository.create({ roleId: saved.id, permission: perm }),
        ),
      );
    }

    this.invalidateCache(normalizedName);
    return {
      id: saved.id,
      name: saved.name,
      description: saved.description ?? null,
      is_system: false,
      capture_evidence: Boolean(saved.captureEvidence),
      counts_towards_manpower: Boolean(saved.countsTowardsManpower),
      permissions: validatedPerms,
      user_count: 0,
    };
  }

  async updateRole(
    id: number,
    input: {
      name?: string;
      description?: string | null;
      permissions?: string[];
      capture_evidence?: boolean;
      counts_towards_manpower?: boolean;
    },
    callerRole?: string,
  ): Promise<RoleDto> {
    const role = await this.roleRepository.findOne({
      where: { id },
      relations: ['permissions'],
    });
    if (!role) {
      throw new NotFoundException({
        code: 'ROLE_NOT_FOUND',
        message: `Role with ID ${id} not found.`,
      });
    }

    if (role.name === UserRole.SUPER_ADMIN) {
      const isEvidenceOnlyToggle =
        input.capture_evidence !== undefined &&
        input.name === undefined &&
        input.description === undefined &&
        input.permissions === undefined &&
        input.counts_towards_manpower === undefined;
      const isCallerSuperAdmin =
        (callerRole || '').trim().toUpperCase() === UserRole.SUPER_ADMIN;
      if (isEvidenceOnlyToggle && isCallerSuperAdmin) {
        role.captureEvidence = Boolean(input.capture_evidence);
        await this.roleRepository.save(role);
        this.invalidateCache(role.name);
        const userCount = await this.userRepository.count({ where: { role: role.name } });
        return {
          id: role.id,
          name: role.name,
          description: role.description ?? null,
          is_system: role.isSystem,
          capture_evidence: role.captureEvidence,
          counts_towards_manpower: Boolean(role.countsTowardsManpower),
          permissions: ALL_PERMISSION_KEYS,
          user_count: userCount,
        };
      }
      throw new ForbiddenException({
        code: 'SYSTEM_ROLE_LOCKED',
        message: 'The SUPER_ADMIN role cannot be modified.',
      });
    }

    const oldName = role.name;
    if (input.name !== undefined) {
      const nextName = input.name.trim().toUpperCase();
      if (nextName !== role.name) {
        if (role.isSystem) {
          throw new BadRequestException({
            code: 'SYSTEM_ROLE_LOCKED',
            message: 'System roles cannot be renamed.',
          });
        }
        if (!ROLE_NAME_REGEX.test(nextName)) {
          throw new BadRequestException({
            code: 'INVALID_ROLE_NAME',
            message: 'Role name must be 2–64 uppercase letters, digits, or underscores.',
          });
        }
        const dup = await this.roleRepository.findOne({ where: { name: nextName } });
        if (dup) {
          throw new ConflictException({
            code: 'ROLE_ALREADY_EXISTS',
            message: `Role '${nextName}' already exists.`,
          });
        }
        await this.userRepository.update({ role: oldName }, { role: nextName });
        role.name = nextName;
      }
    }

    if (input.description !== undefined) {
      role.description = input.description?.trim() || null;
    }
    if (input.capture_evidence !== undefined) {
      role.captureEvidence = Boolean(input.capture_evidence);
    }
    if (input.counts_towards_manpower !== undefined) {
      role.countsTowardsManpower = Boolean(input.counts_towards_manpower);
    }

    const saved = await this.roleRepository.save(role);

    let finalPermissions = (role.permissions || []).map((p) => p.permission);
    if (input.permissions !== undefined) {
      finalPermissions = this.validatePermissionsList(input.permissions);
      await this.rolePermRepository.delete({ roleId: role.id });
      if (finalPermissions.length > 0) {
        await this.rolePermRepository.save(
          finalPermissions.map((perm) =>
            this.rolePermRepository.create({ roleId: role.id, permission: perm }),
          ),
        );
      }
    }

    this.invalidateCache(oldName);
    this.invalidateCache(saved.name);

    const userCount = await this.userRepository.count({ where: { role: saved.name } });
    return {
      id: saved.id,
      name: saved.name,
      description: saved.description ?? null,
      is_system: Boolean(saved.isSystem),
      capture_evidence: Boolean(saved.captureEvidence),
      counts_towards_manpower: Boolean(saved.countsTowardsManpower),
      permissions: finalPermissions,
      user_count: userCount,
    };
  }

  async deleteRole(id: number): Promise<{ success: boolean; message: string }> {
    const role = await this.roleRepository.findOne({ where: { id } });
    if (!role) {
      throw new NotFoundException({
        code: 'ROLE_NOT_FOUND',
        message: `Role with ID ${id} not found.`,
      });
    }

    if (role.isSystem) {
      throw new BadRequestException({
        code: 'SYSTEM_ROLE_LOCKED',
        message: `System role '${role.name}' cannot be deleted.`,
      });
    }

    const userCount = await this.userRepository.count({ where: { role: role.name } });
    if (userCount > 0) {
      throw new ConflictException({
        code: 'ROLE_IN_USE',
        message: `Cannot delete role '${role.name}': ${userCount} user(s) still have this role.`,
        user_count: userCount,
      });
    }

    await this.roleRepository.delete({ id: role.id });
    this.invalidateCache(role.name);

    return {
      success: true,
      message: `Role '${role.name}' deleted successfully.`,
    };
  }
}
