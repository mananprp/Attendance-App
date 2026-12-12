import { Injectable, NotFoundException, ConflictException, BadRequestException, ForbiddenException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, DataSource, IsNull } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { UserEntity, UserRole, UserStatus } from '../../database/entities/user.entity';
import { UserSiteEntity } from '../../database/entities/user-site.entity';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { AttendancePunchEntity, LocationType, PunchType } from '../../database/entities/attendance-punch.entity';
import { AttendanceDayEntity, AttendanceDayStatus } from '../../database/entities/attendance-day.entity';
import { SyncBatchEntity } from '../../database/entities/sync-batch.entity';
import { TrackingSessionEntity } from '../../database/entities/tracking-session.entity';
import { PunchEvidenceEntity } from '../../database/entities/punch-evidence.entity';
import { EvidenceAccessLogEntity, EvidenceAccessKind } from '../../database/entities/evidence-access-log.entity';
import { SiteDailySnapshotEntity } from '../../database/entities/site-daily-snapshot.entity';
import { UserPhotoEntity } from '../../database/entities/user-photo.entity';
import { SiteSupervisorEntity } from '../../database/entities/site-supervisor.entity';
import { SiteShiftEntity } from '../../database/entities/site-shift.entity';
import { formatDateKolkata, getShiftBoundsUtcMs } from '../attendance/shift-time.util';
import { AdminUserDto } from './dto/admin-user.dto';
import { AdminSiteDto } from './dto/admin-site.dto';
import { CreateUserDto } from './dto/create-user.dto';
import { CreateSiteDto } from './dto/create-site.dto';
import { UpdateSiteDto } from './dto/update-site.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { AdminPunchDto } from './dto/admin-punch.dto';
import { AdminPunchFilterDto } from './dto/admin-punch-filter.dto';
import { AdminDailyAttendanceDto } from './dto/admin-daily-attendance.dto';
import { AdminAuditFilterDto } from './dto/admin-audit-filter.dto';
import { AdminAuditPunchDto, AdminAuditPunchesResponseDto } from './dto/admin-audit-punch.dto';
import { UpdateAppVersionDto } from './dto/update-app-version.dto';
import { UpdatePunchPolicyDto } from './dto/update-punch-policy.dto';
import { AppSettingEntity } from '../../database/entities/app-setting.entity';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PermissionsService } from '../permissions/permissions.service';

@Injectable()
export class AdminService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(UserSiteEntity)
    private readonly userSiteRepository: Repository<UserSiteEntity>,
    @InjectRepository(OfficeConfigEntity)
    private readonly officeConfigRepository: Repository<OfficeConfigEntity>,
    @InjectRepository(AttendancePunchEntity)
    private readonly punchRepository: Repository<AttendancePunchEntity>,
    @InjectRepository(UserPhotoEntity)
    private readonly photoRepository: Repository<UserPhotoEntity>,
    private readonly permissionsService: PermissionsService,
    @Optional()
    @InjectRepository(AppSettingEntity)
    private readonly appSettingRepository?: Repository<AppSettingEntity>,
    @Optional()
    private readonly dataSource?: DataSource,
    @Optional()
    @InjectRepository(SiteSupervisorEntity)
    private readonly siteSupervisorRepository?: Repository<SiteSupervisorEntity>,
    @Optional()
    @InjectRepository(AttendanceDayEntity)
    private readonly dayRepository?: Repository<AttendanceDayEntity>,
    @Optional()
    @InjectRepository(SiteShiftEntity)
    private readonly siteShiftRepository?: Repository<SiteShiftEntity>,
  ) {}

  private assertAdminOrSuperAdminForRename(caller?: AuthenticatedUser): void {
    if (!caller) return;
    if (caller.role !== UserRole.ADMIN && caller.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Only Admins and Super Admins can change Employee IDs or Site Codes.',
      });
    }
  }

  private async validateRoleChange(
    nextRoleRaw: string,
    existingUser: UserEntity | null,
    caller?: AuthenticatedUser,
  ): Promise<string> {
    const nextRole = nextRoleRaw.trim().toUpperCase();
    const exists = await this.permissionsService.roleExists(nextRole);
    if (!exists) {
      throw new BadRequestException({
        code: 'ROLE_NOT_FOUND',
        message: `Role '${nextRole}' does not exist.`,
      });
    }

    if (nextRole === UserRole.SUPER_ADMIN && caller?.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Only a SUPER_ADMIN can assign the SUPER_ADMIN role.',
      });
    }

    const isRestrictedScope = caller ? !(await this.hasAllSitesScope(caller)) : false;
    if (isRestrictedScope) {
      if (nextRole === UserRole.ADMIN || nextRole === UserRole.SUPER_ADMIN) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'Roles without all-sites scope cannot assign ADMIN or SUPER_ADMIN roles.',
        });
      }
      if (
        existingUser &&
        (existingUser.role === UserRole.ADMIN || existingUser.role === UserRole.SUPER_ADMIN)
      ) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'Roles without all-sites scope cannot modify ADMIN or SUPER_ADMIN accounts.',
        });
      }
    }

    if (
      existingUser &&
      existingUser.role === UserRole.SUPER_ADMIN &&
      nextRole !== UserRole.SUPER_ADMIN
    ) {
      await this.ensureNotLastSuperAdmin(existingUser);
    }

    return nextRole;
  }

  private async ensureNotLastSuperAdmin(user: UserEntity): Promise<void> {
    if (user.role !== UserRole.SUPER_ADMIN) return;
    const count = await this.userRepository.count({
      where: { role: UserRole.SUPER_ADMIN, status: UserStatus.ACTIVE },
    });
    if (count <= 1) {
      throw new ConflictException({
        code: 'LAST_SUPER_ADMIN',
        message: 'Cannot demote, deactivate, or delete the last remaining SUPER_ADMIN.',
      });
    }
  }

  private async hasAllSitesScope(caller?: AuthenticatedUser): Promise<boolean> {
    if (!caller) return true;
    return this.permissionsService.hasPermissions(caller.role, ['scope.all_sites']);
  }

  private async getAccessibleSiteCodes(caller?: AuthenticatedUser): Promise<Set<string> | null> {
    if (!caller || (await this.hasAllSitesScope(caller))) {
      return null; // Full all-sites access
    }
    const userSites = await this.userSiteRepository.find({ where: { userId: caller.userId } });
    const assignedCodes = new Set(userSites.map((us) => us.siteCode));
    if (caller.siteCode) assignedCodes.add(caller.siteCode);

    const createdSites = await this.officeConfigRepository.find({ where: { createdBy: caller.userId } });
    createdSites.forEach((cs) => assignedCodes.add(cs.officeId));

    if (this.siteSupervisorRepository) {
      const supSites = await this.siteSupervisorRepository.find({ where: { userId: caller.userId } });
      supSites.forEach((ss) => assignedCodes.add(ss.siteCode));
    }

    return assignedCodes;
  }

  private async getSiteCurrentManpowerMap(): Promise<Map<string, number>> {
    const [activeUsers, userSites] = await Promise.all([
      this.userRepository.find({ where: { status: UserStatus.ACTIVE } }),
      this.userSiteRepository.find(),
    ]);
    const activeUserIds = new Set(activeUsers.map((u) => u.userId));
    const siteUsers = new Map<string, Set<string>>();

    for (const us of userSites) {
      if (!activeUserIds.has(us.userId)) continue;
      if (!siteUsers.has(us.siteCode)) {
        siteUsers.set(us.siteCode, new Set());
      }
      siteUsers.get(us.siteCode)!.add(us.userId);
    }

    const counts = new Map<string, number>();
    for (const [siteCode, users] of siteUsers.entries()) {
      counts.set(siteCode, users.size);
    }
    return counts;
  }

  private async getSiteSupervisorsMap(
    siteCodes?: string[],
  ): Promise<Map<string, { user_id: string; name: string }[]>> {
    const map = new Map<string, { user_id: string; name: string }[]>();
    if (!this.siteSupervisorRepository) return map;

    const rows =
      siteCodes && siteCodes.length > 0
        ? await this.siteSupervisorRepository.find({ where: { siteCode: In(siteCodes) } })
        : await this.siteSupervisorRepository.find();
    if (rows.length === 0) return map;

    const userIds = Array.from(new Set(rows.map((r) => r.userId)));
    const users = await this.userRepository.find({
      where: { userId: In(userIds) },
      select: ['userId', 'name'],
    });
    const nameById = new Map(users.map((u) => [u.userId, u.name]));

    for (const r of rows) {
      if (!map.has(r.siteCode)) map.set(r.siteCode, []);
      map.get(r.siteCode)!.push({
        user_id: r.userId,
        name: nameById.get(r.userId) || r.userId,
      });
    }
    return map;
  }

  private async syncSiteSupervisors(
    siteCode: string,
    supervisorIds: string[] | undefined,
    assignedBy?: string,
  ): Promise<void> {
    if (supervisorIds === undefined || !this.siteSupervisorRepository) return;

    const uniqueIds = Array.from(
      new Set(supervisorIds.map((id) => (id || '').trim()).filter(Boolean)),
    );
    if (uniqueIds.length > 2) {
      throw new BadRequestException({
        code: 'TOO_MANY_SUPERVISORS',
        message: 'A site can have at most 2 supervisors.',
      });
    }

    if (uniqueIds.length > 0) {
      const users = await this.userRepository.find({
        where: { userId: In(uniqueIds), status: UserStatus.ACTIVE },
        select: ['userId'],
      });
      const foundSet = new Set(users.map((u) => u.userId));
      const missing = uniqueIds.filter((id) => !foundSet.has(id));
      if (missing.length > 0) {
        throw new BadRequestException({
          code: 'INVALID_SUPERVISOR',
          message: `Active user(s) not found: ${missing.join(', ')}`,
        });
      }
    }

    await this.siteSupervisorRepository.delete({ siteCode });
    if (uniqueIds.length > 0) {
      await this.siteSupervisorRepository.save(
        uniqueIds.map((userId) =>
          this.siteSupervisorRepository!.create({
            siteCode,
            userId,
            assignedBy: assignedBy ?? null,
          }),
        ),
      );
    }
  }

  async getSupervisorCandidates(): Promise<{ user_id: string; name: string; role: string }[]> {
    const users = await this.userRepository.find({
      where: { status: UserStatus.ACTIVE },
      select: ['userId', 'name', 'role'],
      order: { name: 'ASC' },
    });
    const priority = (role: string) => {
      const r = (role || '').toUpperCase();
      if (r === 'SUPERVISOR') return 0;
      if (r === 'ADMIN') return 1;
      if (r === 'SUPER_ADMIN') return 2;
      return 3;
    };
    return users
      .sort((a, b) => priority(a.role) - priority(b.role) || a.name.localeCompare(b.name))
      .map((u) => ({ user_id: u.userId, name: u.name, role: u.role }));
  }

  private toAdminSiteDto(
    o: OfficeConfigEntity,
    currentManpower: number,
    supervisors: { user_id: string; name: string }[] = [],
  ): AdminSiteDto {
    return {
      office_id: o.officeId,
      name: o.name,
      latitude: Number(o.latitude),
      longitude: Number(o.longitude),
      radius_m: o.radiusM,
      timezone: o.timezone,
      match_threshold: Number(o.matchThreshold) || 0.38,
      is_active: o.isActive !== false,
      created_by: o.createdBy,
      required_manpower: o.requiredManpower ?? null,
      current_manpower: currentManpower,
      supervisors,
    };
  }

  async getSites(caller?: AuthenticatedUser): Promise<AdminSiteDto[]> {
    let offices: OfficeConfigEntity[];
    const accessible = await this.getAccessibleSiteCodes(caller);

    if (accessible) {
      const allOffices = await this.officeConfigRepository.find();
      offices = allOffices.filter(
        (o) => o.createdBy === caller!.userId || accessible.has(o.officeId),
      );
    } else {
      offices = await this.officeConfigRepository.find();
    }

    const [manpowerMap, supervisorsMap] = await Promise.all([
      this.getSiteCurrentManpowerMap(),
      this.getSiteSupervisorsMap(offices.map((o) => o.officeId)),
    ]);
    return offices.map((o) =>
      this.toAdminSiteDto(
        o,
        manpowerMap.get(o.officeId) ?? 0,
        supervisorsMap.get(o.officeId) ?? [],
      ),
    );
  }

  private async generateUniqueSiteCode(name: string): Promise<string> {
    const slug = name
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const base = 'SITE_' + (slug.length > 0 ? slug.slice(0, 45) : 'OFFICE');
    let candidate = base;
    let counter = 1;
    while (await this.officeConfigRepository.findOne({ where: { officeId: candidate } })) {
      counter++;
      candidate = `${base}_${counter}`;
    }
    return candidate;
  }

  async createSite(dto: CreateSiteDto, caller?: AuthenticatedUser): Promise<AdminSiteDto> {
    let officeId = dto.office_id ? dto.office_id.trim().toUpperCase() : '';
    if (!officeId) {
      officeId = await this.generateUniqueSiteCode(dto.name);
    } else {
      const existing = await this.officeConfigRepository.findOne({
        where: { officeId },
      });
      if (existing) {
        throw new ConflictException({
          code: 'SITE_ALREADY_EXISTS',
          message: `Office site with ID '${officeId}' already exists.`,
        });
      }
    }

    const site = this.officeConfigRepository.create({
      officeId,
      name: dto.name.trim(),
      latitude: dto.latitude,
      longitude: dto.longitude,
      radiusM: dto.radius_m || 100,
      timezone: dto.timezone || 'Asia/Kolkata',
      syncWindows: ['16:00', '00:00'],
      syncJitterMinutes: 30,
      matchThreshold: dto.match_threshold !== undefined ? dto.match_threshold : 0.38,
      requiredManpower: dto.required_manpower ?? null,
      createdBy: caller?.userId,
      isActive: true,
    });

    const saved = await this.officeConfigRepository.save(site);

    // If created by a site-scoped user, automatically assign them to their created site
    if (caller && !(await this.hasAllSitesScope(caller))) {
      await this.userSiteRepository.save({
        userId: caller.userId,
        siteCode: saved.officeId,
        assignedBy: caller.userId,
      });
    }

    await this.syncSiteSupervisors(saved.officeId, dto.supervisor_ids, caller?.userId);

    const [manpowerMap, supervisorsMap] = await Promise.all([
      this.getSiteCurrentManpowerMap(),
      this.getSiteSupervisorsMap([saved.officeId]),
    ]);
    return this.toAdminSiteDto(
      saved,
      manpowerMap.get(saved.officeId) ?? 0,
      supervisorsMap.get(saved.officeId) ?? [],
    );
  }

  async updateSite(
    officeId: string,
    dto: UpdateSiteDto,
    caller?: AuthenticatedUser,
  ): Promise<AdminSiteDto> {
    const site = await this.officeConfigRepository.findOne({
      where: { officeId },
    });
    if (!site) {
      throw new NotFoundException({
        code: 'SITE_NOT_FOUND',
        message: `Office site with ID '${officeId}' not found.`,
      });
    }

    const accessible = await this.getAccessibleSiteCodes(caller);
    if (accessible && !accessible.has(officeId) && site.createdBy !== caller?.userId) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'You can only update sites under your supervision.',
      });
    }

    const requestedNewOfficeId = dto.office_id?.trim().toUpperCase();
    const isRenaming = Boolean(requestedNewOfficeId && requestedNewOfficeId !== officeId);
    if (isRenaming) {
      this.assertAdminOrSuperAdminForRename(caller);
      if (!/^[A-Z0-9_-]{2,64}$/.test(requestedNewOfficeId!)) {
        throw new BadRequestException({
          code: 'INVALID_SITE_CODE',
          message: 'Site Code must be 2–64 characters (letters, digits, underscore, or hyphen).',
        });
      }
      const existingTarget = await this.officeConfigRepository.findOne({
        where: { officeId: requestedNewOfficeId },
      });
      if (existingTarget) {
        throw new ConflictException({
          code: 'SITE_ALREADY_EXISTS',
          message: `Site Code '${requestedNewOfficeId}' already exists.`,
        });
      }
    }

    if (dto.name !== undefined && dto.name.trim().length > 0) {
      site.name = dto.name.trim();
    }
    if (dto.latitude !== undefined) {
      site.latitude = dto.latitude;
    }
    if (dto.longitude !== undefined) {
      site.longitude = dto.longitude;
    }
    if (dto.radius_m !== undefined) {
      site.radiusM = dto.radius_m;
    }
    if (dto.timezone !== undefined && dto.timezone.trim().length > 0) {
      site.timezone = dto.timezone.trim();
    }
    if (dto.match_threshold !== undefined) {
      site.matchThreshold = dto.match_threshold;
    }
    if (dto.required_manpower !== undefined) {
      site.requiredManpower = dto.required_manpower;
    }

    let saved: OfficeConfigEntity;
    if (isRenaming && this.dataSource) {
      saved = await this.dataSource.transaction(async (manager) => {
        const officeRepo = manager.getRepository(OfficeConfigEntity);
        const cloned = officeRepo.create({ ...site, officeId: requestedNewOfficeId! });
        const inserted = await officeRepo.save(cloned);

        await manager.getRepository(UserEntity).update({ siteCode: officeId }, { siteCode: requestedNewOfficeId! });
        await manager.getRepository(UserSiteEntity).update({ siteCode: officeId }, { siteCode: requestedNewOfficeId! });
        await manager.getRepository(AttendancePunchEntity).update({ siteCode: officeId }, { siteCode: requestedNewOfficeId! });
        await manager.getRepository(AttendanceDayEntity).update({ siteCode: officeId }, { siteCode: requestedNewOfficeId! });
        await manager.getRepository(SiteDailySnapshotEntity).update({ siteCode: officeId }, { siteCode: requestedNewOfficeId! });
        await manager.getRepository(SiteSupervisorEntity).update({ siteCode: officeId }, { siteCode: requestedNewOfficeId! });
        await manager.getRepository(SiteShiftEntity).update({ siteCode: officeId }, { siteCode: requestedNewOfficeId! });

        await officeRepo.delete({ officeId });
        return inserted;
      });
    } else {
      if (isRenaming) {
        site.officeId = requestedNewOfficeId!;
      }
      saved = await this.officeConfigRepository.save(site);
    }

    await this.syncSiteSupervisors(saved.officeId, dto.supervisor_ids, caller?.userId);

    const [manpowerMap, supervisorsMap] = await Promise.all([
      this.getSiteCurrentManpowerMap(),
      this.getSiteSupervisorsMap([saved.officeId]),
    ]);
    return this.toAdminSiteDto(
      saved,
      manpowerMap.get(saved.officeId) ?? 0,
      supervisorsMap.get(saved.officeId) ?? [],
    );
  }

  async deactivateSite(
    officeId: string,
    caller?: AuthenticatedUser,
  ): Promise<{ success: boolean; message: string }> {
    const site = await this.officeConfigRepository.findOne({
      where: { officeId },
    });
    if (!site) {
      throw new NotFoundException({
        code: 'SITE_NOT_FOUND',
        message: `Office site with ID '${officeId}' not found.`,
      });
    }

    const accessible = await this.getAccessibleSiteCodes(caller);
    if (accessible && !accessible.has(officeId) && site.createdBy !== caller?.userId) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'You can only deactivate sites under your supervision.',
      });
    }

    // Check if any employees are assigned to this site
    const primaryUsers = await this.userRepository.find({
      where: { siteCode: officeId },
    });
    const secondaryUserSites = await this.userSiteRepository.find({
      where: { siteCode: officeId },
    });

    const userIds = new Set<string>();
    primaryUsers.forEach((u) => userIds.add(u.userId));
    secondaryUserSites.forEach((us) => userIds.add(us.userId));

    if (userIds.size > 0) {
      const assignedUsers = await this.userRepository.find({
        where: { userId: In(Array.from(userIds)) },
      });
      const names = assignedUsers
        .map((u) => `${u.name} (${u.userId})`)
        .slice(0, 5)
        .join(', ');
      const extra = userIds.size > 5 ? ` and ${userIds.size - 5} more` : '';
      throw new ConflictException({
        code: 'SITE_HAS_ASSIGNED_EMPLOYEES',
        message: `Cannot deactivate site: ${userIds.size} employee(s) (${names}${extra}) are assigned to this site. Please reassign their site before deactivating.`,
      });
    }

    site.isActive = false;
    await this.officeConfigRepository.save(site);

    return {
      success: true,
      message: `Site '${site.name}' (${officeId}) deactivated successfully.`,
    };
  }

  async activateSite(
    officeId: string,
    caller?: AuthenticatedUser,
  ): Promise<{ success: boolean; message: string }> {
    const site = await this.officeConfigRepository.findOne({
      where: { officeId },
    });
    if (!site) {
      throw new NotFoundException({
        code: 'SITE_NOT_FOUND',
        message: `Office site with ID '${officeId}' not found.`,
      });
    }

    const accessible = await this.getAccessibleSiteCodes(caller);
    if (accessible && !accessible.has(officeId) && site.createdBy !== caller?.userId) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'You can only activate sites under your supervision.',
      });
    }

    site.isActive = true;
    await this.officeConfigRepository.save(site);

    return {
      success: true,
      message: `Site '${site.name}' (${officeId}) activated successfully.`,
    };
  }

  async getUsers(caller?: AuthenticatedUser): Promise<AdminUserDto[]> {
    const accessibleSites = await this.getAccessibleSiteCodes(caller);

    const users = await this.userRepository.find({
      order: { createdAt: 'DESC' },
    });
    const offices = await this.officeConfigRepository.find();
    const officeMap = new Map(offices.map((o) => [o.officeId, o.name]));

    const allUserSites = await this.userSiteRepository.find();
    const userSitesMap = new Map<string, { site_code: string; site_name: string }[]>();
    for (const us of allUserSites) {
      if (!userSitesMap.has(us.userId)) {
        userSitesMap.set(us.userId, []);
      }
      userSitesMap.get(us.userId)!.push({
        site_code: us.siteCode,
        site_name: officeMap.get(us.siteCode) || us.siteCode,
      });
    }

    let filteredUsers = users;
    if (accessibleSites) {
      filteredUsers = users.filter((u) => {
        if (accessibleSites.has(u.siteCode)) return true;
        const sites = userSitesMap.get(u.userId) || [];
        return sites.some((s) => accessibleSites.has(s.site_code));
      });
    }

    return filteredUsers.map((u) => {
      const assigned = userSitesMap.get(u.userId) || (u.siteCode ? [{ site_code: u.siteCode, site_name: officeMap.get(u.siteCode) || u.siteCode }] : []);
      return {
        user_id: u.userId,
        name: u.name,
        role: u.role,
        site_code: u.siteCode || 'DEFAULT_OFFICE',
        site_name: officeMap.get(u.siteCode) || officeMap.get('DEFAULT_OFFICE') || 'Headquarters',
        assigned_sites: assigned,
        status: u.status,
        photo_change_used: u.photoChangeUsed,
      };
    });
  }

  async createUser(dto: CreateUserDto, caller?: AuthenticatedUser): Promise<AdminUserDto> {
    const existing = await this.userRepository.findOne({
      where: { userId: dto.user_id },
    });
    if (existing) {
      throw new ConflictException({
        code: 'USER_ALREADY_EXISTS',
        message: `User with ID '${dto.user_id}' already exists.`,
      });
    }

    const resolvedRole = await this.validateRoleChange(
      dto.role || UserRole.EMPLOYEE,
      null,
      caller,
    );

    if (caller && !(await this.hasAllSitesScope(caller))) {
      const accessible = await this.getAccessibleSiteCodes(caller);
      const targetSites = dto.site_codes && dto.site_codes.length > 0
        ? dto.site_codes
        : [dto.site_code || 'DEFAULT_OFFICE'];
      const hasInvalid = targetSites.some((s) => !accessible?.has(s));
      if (hasInvalid) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'Site-scoped managers can only assign employees to sites they manage.',
        });
      }
    }

    const siteCode = (dto.site_codes && dto.site_codes[0]) || dto.site_code || 'DEFAULT_OFFICE';
    const site = await this.officeConfigRepository.findOne({
      where: { officeId: siteCode },
    });
    if (!site && siteCode !== 'DEFAULT_OFFICE') {
      throw new BadRequestException({
        code: 'SITE_NOT_FOUND',
        message: `Office site '${siteCode}' does not exist.`,
      });
    }

    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(dto.password, saltRounds);

    const user = this.userRepository.create({
      userId: dto.user_id.trim(),
      name: dto.name.trim(),
      passwordHash,
      role: resolvedRole,
      siteCode: siteCode,
      status: UserStatus.ACTIVE,
      photoChangeUsed: false,
    });

    const saved = await this.userRepository.save(user);

    // Save site mapping in user_sites junction table
    const targetSiteCodes = dto.site_codes && dto.site_codes.length > 0
      ? dto.site_codes
      : [siteCode];
    for (const sc of targetSiteCodes) {
      await this.userSiteRepository.save({
        userId: saved.userId,
        siteCode: sc,
        assignedBy: caller?.userId,
      });
    }

    return {
      user_id: saved.userId,
      name: saved.name,
      role: saved.role,
      site_code: saved.siteCode,
      site_name: site?.name || 'Headquarters',
      assigned_sites: targetSiteCodes.map((sc) => ({
        site_code: sc,
        site_name: sc === siteCode && site ? site.name : sc,
      })),
      status: saved.status,
      photo_change_used: saved.photoChangeUsed,
    };
  }

  async updateUserSite(
    userId: string,
    siteCode?: string,
    siteCodes?: string[],
    caller?: AuthenticatedUser,
  ): Promise<AdminUserDto> {
    const user = await this.userRepository.findOne({ where: { userId } });
    if (!user) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: `User '${userId}' not found.`,
      });
    }

    const accessible = await this.getAccessibleSiteCodes(caller);
    if (accessible) {
      const currentSites = await this.userSiteRepository.find({ where: { userId } });
      const inScope = accessible.has(user.siteCode) || currentSites.some((s) => accessible.has(s.siteCode));
      if (!inScope) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'You can only manage employees under your assigned sites.',
        });
      }
      const newSites = siteCodes && siteCodes.length > 0 ? siteCodes : [siteCode || 'DEFAULT_OFFICE'];
      if (newSites.some((s) => !accessible.has(s))) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'You can only assign employees to sites you manage.',
        });
      }
    }

    const primarySite = siteCode || (siteCodes && siteCodes.length > 0 ? siteCodes[0] : user.siteCode);
    const site = await this.officeConfigRepository.findOne({
      where: { officeId: primarySite },
    });
    if (!site && primarySite !== 'DEFAULT_OFFICE') {
      throw new BadRequestException({
        code: 'SITE_NOT_FOUND',
        message: `Office site '${primarySite}' does not exist.`,
      });
    }

    user.siteCode = primarySite;
    const saved = await this.userRepository.save(user);

    // Update user_sites junction table
    if (siteCodes && siteCodes.length > 0) {
      await this.userSiteRepository.delete({ userId });
      for (const sc of siteCodes) {
        await this.userSiteRepository.save({
          userId,
          siteCode: sc,
          assignedBy: caller?.userId,
        });
      }
    } else if (siteCode) {
      const existing = await this.userSiteRepository.findOne({ where: { userId, siteCode } });
      if (!existing) {
        await this.userSiteRepository.save({
          userId,
          siteCode,
          assignedBy: caller?.userId,
        });
      }
    }

    const assignedSitesEntities = await this.userSiteRepository.find({ where: { userId } });
    const offices = await this.officeConfigRepository.find();
    const officeMap = new Map(offices.map((o) => [o.officeId, o.name]));

    return {
      user_id: saved.userId,
      name: saved.name,
      role: saved.role,
      site_code: saved.siteCode,
      site_name: site?.name || officeMap.get(saved.siteCode) || 'Headquarters',
      assigned_sites: assignedSitesEntities.map((as) => ({
        site_code: as.siteCode,
        site_name: officeMap.get(as.siteCode) || as.siteCode,
      })),
      status: saved.status,
      photo_change_used: saved.photoChangeUsed,
    };
  }

  async updateUser(
    userId: string,
    dto: UpdateUserDto,
    caller?: AuthenticatedUser,
  ): Promise<AdminUserDto> {
    const user = await this.userRepository.findOne({ where: { userId } });
    if (!user) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: `User '${userId}' not found.`,
      });
    }

    const accessible = await this.getAccessibleSiteCodes(caller);
    if (accessible) {
      const currentSites = await this.userSiteRepository.find({ where: { userId } });
      const inScope =
        accessible.has(user.siteCode) ||
        currentSites.some((s) => accessible.has(s.siteCode));
      if (!inScope) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'You can only manage employees under your assigned sites.',
        });
      }
    }

    const requestedNewUserId = dto.user_id?.trim().toUpperCase();
    const isRenamingUser = Boolean(requestedNewUserId && requestedNewUserId !== userId);
    if (isRenamingUser) {
      this.assertAdminOrSuperAdminForRename(caller);
      if (caller?.userId && caller.userId.toUpperCase() === userId.toUpperCase()) {
        throw new BadRequestException({
          code: 'CANNOT_RENAME_SELF',
          message: 'You cannot rename your own currently logged-in Employee ID.',
        });
      }
      if (!/^[A-Z0-9_-]{2,64}$/.test(requestedNewUserId!)) {
        throw new BadRequestException({
          code: 'INVALID_USER_ID',
          message: 'Employee ID must be 2–64 characters (letters, digits, underscore, or hyphen).',
        });
      }
      const existingTargetUser = await this.userRepository.findOne({
        where: { userId: requestedNewUserId },
      });
      if (existingTargetUser) {
        throw new ConflictException({
          code: 'USER_ALREADY_EXISTS',
          message: `Employee ID '${requestedNewUserId}' already exists.`,
        });
      }
    }

    if (dto.name !== undefined && dto.name.trim().length > 0) {
      user.name = dto.name.trim();
    }

    if (dto.role) {
      user.role = await this.validateRoleChange(dto.role, user, caller);
    }

    let effectiveUserId = userId;
    if (isRenamingUser && this.dataSource) {
      await this.dataSource.transaction(async (manager) => {
        const uRepo = manager.getRepository(UserEntity);
        const clonedUser = uRepo.create({
          userId: requestedNewUserId!,
          name: user.name,
          passwordHash: user.passwordHash,
          role: user.role,
          siteCode: user.siteCode,
          status: user.status,
          photoChangeUsed: user.photoChangeUsed,
          createdAt: user.createdAt,
        });
        await uRepo.save(clonedUser);

        await manager.getRepository(UserSiteEntity).update({ userId }, { userId: requestedNewUserId! });
        await manager.getRepository(UserSiteEntity).update({ assignedBy: userId }, { assignedBy: requestedNewUserId! });
        await manager.getRepository(UserPhotoEntity).update({ userId }, { userId: requestedNewUserId! });
        await manager.getRepository(AttendancePunchEntity).update({ userId }, { userId: requestedNewUserId! });
        await manager.getRepository(AttendancePunchEntity).update({ refUserId: userId }, { refUserId: requestedNewUserId! });
        await manager.getRepository(AttendancePunchEntity).update({ markedByUserId: userId }, { markedByUserId: requestedNewUserId! });
        await manager.getRepository(AttendanceDayEntity).update({ userId }, { userId: requestedNewUserId! });
        await manager.getRepository(SyncBatchEntity).update({ userId }, { userId: requestedNewUserId! });
        await manager.getRepository(TrackingSessionEntity).update({ userId }, { userId: requestedNewUserId! });
        await manager.getRepository(PunchEvidenceEntity).update({ userId }, { userId: requestedNewUserId! });
        await manager.getRepository(EvidenceAccessLogEntity).update({ adminUserId: userId }, { adminUserId: requestedNewUserId! });
        await manager.getRepository(EvidenceAccessLogEntity).update(
          { kind: EvidenceAccessKind.PROXY_PHOTO, targetId: userId },
          { targetId: requestedNewUserId! },
        );
        await manager.getRepository(OfficeConfigEntity).update({ createdBy: userId }, { createdBy: requestedNewUserId! });

        await uRepo.delete({ userId });
      });
      effectiveUserId = requestedNewUserId!;
      user.userId = effectiveUserId;
    } else if (isRenamingUser) {
      effectiveUserId = requestedNewUserId!;
      user.userId = effectiveUserId;
    }

    if (dto.site_code || (dto.site_codes && dto.site_codes.length > 0)) {
      const primarySite =
        dto.site_code ||
        (dto.site_codes && dto.site_codes.length > 0
          ? dto.site_codes[0]
          : user.siteCode);

      if (accessible) {
        const newSites =
          dto.site_codes && dto.site_codes.length > 0
            ? dto.site_codes
            : [primarySite];
        if (newSites.some((s) => !accessible.has(s))) {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: 'You can only assign employees to sites you manage.',
          });
        }
      }

      user.siteCode = primarySite;

      if (dto.site_codes && dto.site_codes.length > 0) {
        await this.userSiteRepository.delete({ userId: effectiveUserId });
        for (const sc of dto.site_codes) {
          await this.userSiteRepository.save({
            userId: effectiveUserId,
            siteCode: sc,
            assignedBy: caller?.userId,
          });
        }
      } else if (dto.site_code) {
        const existing = await this.userSiteRepository.findOne({
          where: { userId: effectiveUserId, siteCode: dto.site_code },
        });
        if (!existing) {
          await this.userSiteRepository.save({
            userId: effectiveUserId,
            siteCode: dto.site_code,
            assignedBy: caller?.userId,
          });
        }
      }
    }

    const saved = await this.userRepository.save(user);

    const site = await this.officeConfigRepository.findOne({
      where: { officeId: saved.siteCode },
    });
    const assignedSitesEntities = await this.userSiteRepository.find({
      where: { userId: effectiveUserId },
    });
    const offices = await this.officeConfigRepository.find();
    const officeMap = new Map(offices.map((o) => [o.officeId, o.name]));

    return {
      user_id: saved.userId,
      name: saved.name,
      role: saved.role,
      site_code: saved.siteCode,
      site_name: site?.name || officeMap.get(saved.siteCode) || 'Headquarters',
      assigned_sites: assignedSitesEntities.map((as) => ({
        site_code: as.siteCode,
        site_name: officeMap.get(as.siteCode) || as.siteCode,
      })),
      status: saved.status,
      photo_change_used: saved.photoChangeUsed,
    };
  }

  async updateUserRole(userId: string, role: string, caller?: AuthenticatedUser): Promise<AdminUserDto> {
    const user = await this.userRepository.findOne({ where: { userId } });
    if (!user) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: `User '${userId}' not found.`,
      });
    }

    user.role = await this.validateRoleChange(role, user, caller);
    const saved = await this.userRepository.save(user);

    const site = await this.officeConfigRepository.findOne({
      where: { officeId: saved.siteCode },
    });

    return {
      user_id: saved.userId,
      name: saved.name,
      role: saved.role,
      site_code: saved.siteCode,
      site_name: site?.name || 'Headquarters',
      status: saved.status,
      photo_change_used: saved.photoChangeUsed,
    };
  }

  async updateUserPassword(userId: string, newPassword: string, caller?: AuthenticatedUser): Promise<AdminUserDto> {
    const user = await this.userRepository.findOne({ where: { userId } });
    if (!user) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: `User '${userId}' not found.`,
      });
    }

    const accessible = await this.getAccessibleSiteCodes(caller);
    if (accessible) {
      const currentSites = await this.userSiteRepository.find({ where: { userId } });
      const inScope = accessible.has(user.siteCode) || currentSites.some((s) => accessible.has(s.siteCode));
      if (!inScope) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'You can only update passwords for employees under your assigned sites.',
        });
      }
    }

    const saltRounds = 10;
    user.passwordHash = await bcrypt.hash(newPassword, saltRounds);
    const saved = await this.userRepository.save(user);

    const site = await this.officeConfigRepository.findOne({
      where: { officeId: saved.siteCode },
    });

    return {
      user_id: saved.userId,
      name: saved.name,
      role: saved.role,
      site_code: saved.siteCode,
      site_name: site?.name || 'Headquarters',
      status: saved.status,
      photo_change_used: saved.photoChangeUsed,
    };
  }

  async deleteUser(userId: string, adminUserId?: string, caller?: AuthenticatedUser): Promise<{ success: boolean; message: string }> {
    if (adminUserId && userId.toLowerCase() === adminUserId.toLowerCase()) {
      throw new BadRequestException({
        code: 'CANNOT_DELETE_SELF',
        message: 'You cannot delete your own account.',
      });
    }

    const user = await this.userRepository.findOne({ where: { userId } });
    if (!user) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: `User '${userId}' not found.`,
      });
    }

    await this.ensureNotLastSuperAdmin(user);

    if (caller && !(await this.hasAllSitesScope(caller))) {
      if (user.role === UserRole.ADMIN || user.role === UserRole.SUPER_ADMIN) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'Site-scoped managers cannot delete ADMIN or SUPER_ADMIN accounts.',
        });
      }
      const accessible = await this.getAccessibleSiteCodes(caller);
      const currentSites = await this.userSiteRepository.find({ where: { userId } });
      const inScope = accessible?.has(user.siteCode) || currentSites.some((s) => accessible?.has(s.siteCode));
      if (!inScope) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'You can only delete employees under your assigned sites.',
        });
      }
    }

    // Clean up punches, user_sites, photos
    await this.punchRepository.delete({ userId });
    await this.userSiteRepository.delete({ userId });
    await this.userRepository.remove(user);

    return {
      success: true,
      message: `User '${userId}' deleted successfully.`,
    };
  }

  async getAllPunches(filter: AdminPunchFilterDto, caller?: AuthenticatedUser): Promise<AdminPunchDto[]> {
    const qb = this.punchRepository
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.user', 'u')
      .where('p.deletedAt IS NULL')
      .orderBy('p.punchTimeUtc', 'DESC');

    const accessible = await this.getAccessibleSiteCodes(caller);
    let allUserSitesForScoping: UserSiteEntity[] = [];
    if (accessible) {
      if (filter.site_code && filter.site_code.trim() !== 'OFFICE' && filter.site_code.trim() !== 'NEW_LOCATION' && !accessible.has(filter.site_code.trim())) {
        return [];
      }
      allUserSitesForScoping = await this.userSiteRepository.find();
      const inScopeUserIds = new Set(
        allUserSitesForScoping.filter((us) => accessible.has(us.siteCode)).map((us) => us.userId),
      );
      const allUsers = await this.userRepository.find();
      allUsers.forEach((u) => {
        if (accessible.has(u.siteCode)) inScopeUserIds.add(u.userId);
      });
      const allowedIds = Array.from(inScopeUserIds);
      if (allowedIds.length === 0) return [];
      qb.andWhere('p.userId IN (:...allowedIds)', { allowedIds });
    }

    if (filter.user_id && filter.user_id.trim()) {
      qb.andWhere('p.userId = :userId', { userId: filter.user_id.trim() });
    }
    if (filter.search && filter.search.trim()) {
      qb.andWhere('(LOWER(p.userId) LIKE :search OR LOWER(u.name) LIKE :search)', {
        search: `%${filter.search.trim().toLowerCase()}%`,
      });
    }
    if (filter.method && filter.method.trim()) {
      qb.andWhere('p.method = :method', { method: filter.method.trim().toUpperCase() });
    }
    if (filter.from_date && filter.from_date.trim()) {
      qb.andWhere('p.dateLocal >= :fromDate', { fromDate: filter.from_date.trim() });
    }
    if (filter.to_date && filter.to_date.trim()) {
      qb.andWhere('p.dateLocal <= :toDate', { toDate: filter.to_date.trim() });
    }
    if (filter.site_code && filter.site_code.trim()) {
      qb.andWhere('u.siteCode = :siteCode', { siteCode: filter.site_code.trim() });
    }

    const punches = await qb.getMany();

    return punches.map((p) => {
      const utcDate = p.punchTimeUtc instanceof Date ? p.punchTimeUtc : new Date(p.punchTimeUtc);
      const localTimeStr = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'medium',
        timeStyle: 'medium',
      }).format(utcDate);

      const lat = Number(p.latitude);
      const lng = Number(p.longitude);

      let resolvedSiteCode = p.user?.siteCode || 'DEFAULT_OFFICE';
      if (accessible && !accessible.has(resolvedSiteCode)) {
        const match = allUserSitesForScoping.find((us) => us.userId === p.userId && accessible.has(us.siteCode));
        if (match) resolvedSiteCode = match.siteCode;
      }

      return {
        punch_uuid: p.punchUuid,
        user_id: p.userId,
        user_name: p.user?.name || p.userId,
        site_code: resolvedSiteCode,
        date_local: p.dateLocal,
        type: p.type,
        location_type: p.locationType || LocationType.OFFICE,
        punch_time_utc: utcDate.toISOString(),
        punch_time_local: localTimeStr,
        time_source: p.timeSource,
        time_unverified: p.timeUnverified,
        latitude: lat,
        longitude: lng,
        maps_url: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
        distance_m: Number(p.distanceM),
        match_score: Number(p.matchScore),
      };
    });
  }

  async exportPunchesCsv(filter: AdminPunchFilterDto, caller?: AuthenticatedUser): Promise<string> {
    const punches = await this.getAllPunches(filter, caller);
    const headers = [
      'Punch UUID',
      'Employee ID',
      'Employee Name',
      'Site Code',
      'Date (Local)',
      'Punch Type',
      'Location Type',
      'Punch Time (IST)',
      'Time Source',
      'Time Unverified',
      'Latitude',
      'Longitude',
      'Distance (m)',
      'Match Score',
      'Google Maps URL',
    ];

    const escapeCsv = (val: any) => {
      if (val === null || val === undefined) return '""';
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };

    const rows = punches.map((p) =>
      [
        escapeCsv(p.punch_uuid),
        escapeCsv(p.user_id),
        escapeCsv(p.user_name),
        escapeCsv(p.site_code),
        escapeCsv(p.date_local),
        escapeCsv(p.type),
        escapeCsv(p.location_type),
        escapeCsv(p.punch_time_local),
        escapeCsv(p.time_source),
        escapeCsv(p.time_unverified ? 'YES' : 'NO'),
        escapeCsv(p.latitude),
        escapeCsv(p.longitude),
        escapeCsv(p.distance_m),
        escapeCsv(p.match_score),
        escapeCsv(p.maps_url),
      ].join(','),
    );

    return [headers.join(','), ...rows].join('\r\n');
  }

  async getFlaggedPunches(date?: string, caller?: AuthenticatedUser) {
    const qb = this.punchRepository
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.user', 'u')
      .where('p.reviewFlags IS NOT NULL')
      .orderBy('p.punchTimeUtc', 'DESC');

    if (date) {
      qb.andWhere('p.dateLocal = :date', { date });
    }

    const accessible = await this.getAccessibleSiteCodes(caller);
    if (accessible) {
      qb.andWhere('(u.siteCode IN (:...accessible) OR p.userId = :callerId)', {
        accessible: Array.from(accessible),
        callerId: caller!.userId,
      });
    }

    const punches = await qb.getMany();
    return punches.map((p) => ({
      punch_uuid: p.punchUuid,
      user_id: p.userId,
      user_name: p.user?.name || p.userId,
      date_local: p.dateLocal,
      type: p.type,
      punch_time_utc: p.punchTimeUtc.toISOString(),
      match_score: Number(p.matchScore),
      match_score_raw: p.matchScoreRaw != null ? Number(p.matchScoreRaw) : null,
      frame_scores: p.frameScores,
      app_version: p.appVersion,
      ref_user_id: p.refUserId,
      ref_photo_hash: p.refPhotoHash,
      ref_photo_version: p.refPhotoVersion,
      review_flags: p.reviewFlags ? p.reviewFlags.split(',') : [],
    }));
  }

  private buildAuditPunchesQuery(
    filter: AdminAuditFilterDto,
    accessible: Set<string> | null,
    caller?: AuthenticatedUser,
  ) {
    const qb = this.punchRepository
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.user', 'u')
      .orderBy('p.punchTimeUtc', 'DESC');

    if (accessible) {
      qb.andWhere('(u.siteCode IN (:...accessible) OR p.userId = :callerId)', {
        accessible: Array.from(accessible),
        callerId: caller!.userId,
      });
    }

    if (filter.from_date && filter.from_date.trim()) {
      qb.andWhere('p.dateLocal >= :fromDate', { fromDate: filter.from_date.trim() });
    }
    if (filter.to_date && filter.to_date.trim()) {
      qb.andWhere('p.dateLocal <= :toDate', { toDate: filter.to_date.trim() });
    }
    if (filter.user_id && filter.user_id.trim()) {
      qb.andWhere('p.userId = :userId', { userId: filter.user_id.trim() });
    }
    if (filter.search && filter.search.trim()) {
      qb.andWhere('(LOWER(p.userId) LIKE :search OR LOWER(u.name) LIKE :search)', {
        search: `%${filter.search.trim().toLowerCase()}%`,
      });
    }
    if (filter.method && filter.method.trim()) {
      qb.andWhere('p.method = :method', { method: filter.method.trim().toUpperCase() });
    }
    if (filter.search && filter.search.trim()) {
      qb.andWhere('(LOWER(p.userId) LIKE :search OR LOWER(u.name) LIKE :search)', {
        search: `%${filter.search.trim().toLowerCase()}%`,
      });
    }
    if (filter.site_code && filter.site_code.trim()) {
      qb.andWhere('u.siteCode = :siteCode', { siteCode: filter.site_code.trim() });
    }
    if (filter.type && filter.type.trim()) {
      const normalizedType = filter.type.trim().toUpperCase();
      if (normalizedType === PunchType.IN || normalizedType === PunchType.OUT) {
        qb.andWhere('p.type = :type', { type: normalizedType });
      }
    }
    if (filter.flagged_only === true || filter.flagged_only === 'true') {
      qb.andWhere('p.reviewFlags IS NOT NULL');
    }
    if (filter.method && filter.method.trim()) {
      qb.andWhere('p.method = :method', { method: filter.method.trim().toUpperCase() });
    }
    if (filter.flag && filter.flag.trim()) {
      qb.andWhere('p.reviewFlags LIKE :flagPattern', {
        flagPattern: `%${filter.flag.trim().toUpperCase()}%`,
      });
    }
    if (filter.min_raw !== undefined && filter.min_raw !== '' && !Number.isNaN(Number(filter.min_raw))) {
      qb.andWhere('p.matchScoreRaw >= :minRaw', { minRaw: Number(filter.min_raw) });
    }
    if (filter.max_raw !== undefined && filter.max_raw !== '' && !Number.isNaN(Number(filter.max_raw))) {
      qb.andWhere('p.matchScoreRaw <= :maxRaw', { maxRaw: Number(filter.max_raw) });
    }

    return qb;
  }

  private async enrichAuditPunches(punches: AttendancePunchEntity[]): Promise<AdminAuditPunchDto[]> {
    if (punches.length === 0) return [];

    const userIds = Array.from(new Set(punches.map((p) => p.userId)));
    const [offices, activePhotos] = await Promise.all([
      this.officeConfigRepository.find(),
      this.photoRepository.find({
        where: { userId: In(userIds), isActive: true },
      }),
    ]);

    const markerIds = Array.from(
      new Set(punches.map((p) => p.markedByUserId).filter((x): x is string => Boolean(x))),
    );
    const markerUsers =
      markerIds.length > 0
        ? await this.userRepository.find({ where: { userId: In(markerIds) } })
        : [];
    const markerNameById = new Map(markerUsers.map((u) => [u.userId, u.name]));

    const thresholdBySite = new Map<string, number>();
    for (const office of offices) {
      const parsed = Number(office.matchThreshold);
      if (Number.isFinite(parsed) && parsed > 0) {
        thresholdBySite.set(office.officeId, parsed);
      }
    }

    const activeHashByUser = new Map<string, string>();
    for (const photo of activePhotos) {
      if (photo.hash) {
        activeHashByUser.set(photo.userId, photo.hash);
      }
    }

    return punches.map((p) => {
      const utcDate = p.punchTimeUtc instanceof Date ? p.punchTimeUtc : new Date(p.punchTimeUtc);
      const localTimeStr = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'medium',
        timeStyle: 'medium',
      }).format(utcDate);

      const userSiteCode = p.user?.siteCode || null;
      const siteThreshold = (userSiteCode ? thresholdBySite.get(userSiteCode) : undefined) ?? 0.46;
      const rawScore = p.matchScoreRaw != null ? Number(p.matchScoreRaw) : null;
      const margin = rawScore != null ? Number((rawScore - siteThreshold).toFixed(4)) : null;

      const refOwnerMismatch = Boolean(
        p.refUserId &&
          p.refUserId.trim() !== '' &&
          p.refUserId.trim().toLowerCase() !== p.userId.trim().toLowerCase(),
      );

      const activeHash = activeHashByUser.get(p.userId) ?? null;
      const refHashMatchesActivePhoto =
        p.refPhotoHash && activeHash
          ? p.refPhotoHash.trim().toLowerCase() === activeHash.trim().toLowerCase()
          : null;

      return {
        punch_uuid: p.punchUuid,
        user_id: p.userId,
        user_name: p.user?.name || p.userId,
        user_site_code: userSiteCode,
        date_local: p.dateLocal,
        type: p.type,
        punch_time_utc: utcDate.toISOString(),
        punch_time_local: localTimeStr,
        location_type: p.locationType || LocationType.OFFICE,
        distance_m: p.distanceM != null ? Number(p.distanceM) : null,
        time_source: p.timeSource,
        time_unverified: Boolean(p.timeUnverified),
        match_score: Number(p.matchScore),
        match_score_raw: rawScore,
        frame_scores: p.frameScores ?? null,
        app_version: p.appVersion ?? null,
        ref_user_id: p.refUserId ?? null,
        ref_photo_hash: p.refPhotoHash ?? null,
        ref_photo_version: p.refPhotoVersion ?? null,
        review_flags: p.reviewFlags ? p.reviewFlags.split(',') : [],
        site_match_threshold: siteThreshold,
        margin_over_threshold: margin,
        ref_owner_mismatch: refOwnerMismatch,
        ref_hash_matches_active_photo: refHashMatchesActivePhoto,
        method: p.method || 'SELF',
        marked_by_user_id: p.markedByUserId ?? null,
        marked_by_name: p.markedByUserId
          ? markerNameById.get(p.markedByUserId) || p.markedByUserId
          : null,
      };
    });
  }

  async getAuditPunches(
    filter: AdminAuditFilterDto,
    caller?: AuthenticatedUser,
  ): Promise<AdminAuditPunchesResponseDto> {
    const accessible = await this.getAccessibleSiteCodes(caller);
    const qb = this.buildAuditPunchesQuery(filter, accessible, caller);

    const rawLimit = filter.limit !== undefined ? Number(filter.limit) : 200;
    const limit = Math.min(Math.max(Number.isFinite(rawLimit) ? rawLimit : 200, 1), 1000);
    const rawOffset = filter.offset !== undefined ? Number(filter.offset) : 0;
    const offset = Math.max(Number.isFinite(rawOffset) ? rawOffset : 0, 0);

    const [punches, total] = await qb.skip(offset).take(limit).getManyAndCount();
    const items = await this.enrichAuditPunches(punches);
    return { total, items };
  }

  async exportAuditPunchesCsv(
    filter: AdminAuditFilterDto,
    caller?: AuthenticatedUser,
  ): Promise<string> {
    const accessible = await this.getAccessibleSiteCodes(caller);
    const qb = this.buildAuditPunchesQuery(filter, accessible, caller);
    const punches = await qb.getMany();
    const items = await this.enrichAuditPunches(punches);

    const headers = [
      'Punch UUID',
      'Employee ID',
      'Employee Name',
      'User Site Code',
      'Date (Local)',
      'Punch Type',
      'Punch Time (UTC)',
      'Punch Time (Local IST)',
      'Location Type',
      'Distance (m)',
      'Time Source',
      'Time Unverified',
      'Match Score',
      'Raw Cosine Score',
      'Site Match Threshold',
      'Margin Over Threshold',
      'Frame Scores',
      'App Version',
      'Ref User ID',
      'Ref Owner Mismatch',
      'Ref Photo Hash',
      'Ref Photo Version',
      'Ref Hash Matches Active Photo',
      'Review Flags',
    ];

    const escapeCsv = (val: unknown) => {
      if (val === null || val === undefined) return '""';
      return `"${String(val).replace(/"/g, '""')}"`;
    };

    const rows = items.map((p) =>
      [
        escapeCsv(p.punch_uuid),
        escapeCsv(p.user_id),
        escapeCsv(p.user_name),
        escapeCsv(p.user_site_code),
        escapeCsv(p.date_local),
        escapeCsv(p.type),
        escapeCsv(p.punch_time_utc),
        escapeCsv(p.punch_time_local),
        escapeCsv(p.location_type),
        escapeCsv(p.distance_m),
        escapeCsv(p.time_source),
        escapeCsv(p.time_unverified ? 'YES' : 'NO'),
        escapeCsv(p.match_score),
        escapeCsv(p.match_score_raw),
        escapeCsv(p.site_match_threshold),
        escapeCsv(p.margin_over_threshold),
        escapeCsv(p.frame_scores),
        escapeCsv(p.app_version),
        escapeCsv(p.ref_user_id),
        escapeCsv(p.ref_owner_mismatch ? 'YES' : 'NO'),
        escapeCsv(p.ref_photo_hash),
        escapeCsv(p.ref_photo_version),
        escapeCsv(
          p.ref_hash_matches_active_photo === null
            ? ''
            : p.ref_hash_matches_active_photo
              ? 'YES'
              : 'NO',
        ),
        escapeCsv(p.review_flags.join(';')),
      ].join(','),
    );

    return [headers.join(','), ...rows].join('\r\n');
  }

  async getAllAttendance(filter: AdminPunchFilterDto, caller?: AuthenticatedUser): Promise<AdminDailyAttendanceDto[]> {
    const qb = this.punchRepository
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.user', 'u')
      .orderBy('p.dateLocal', 'DESC')
      .addOrderBy('p.punchTimeUtc', 'ASC');

    const accessible = await this.getAccessibleSiteCodes(caller);
    let allUserSitesForScoping: UserSiteEntity[] = [];
    if (accessible) {
      if (filter.site_code && filter.site_code.trim() !== 'OFFICE' && filter.site_code.trim() !== 'NEW_LOCATION' && !accessible.has(filter.site_code.trim())) {
        return [];
      }
      allUserSitesForScoping = await this.userSiteRepository.find();
      const inScopeUserIds = new Set(
        allUserSitesForScoping.filter((us) => accessible.has(us.siteCode)).map((us) => us.userId),
      );
      const allUsers = await this.userRepository.find();
      allUsers.forEach((u) => {
        if (accessible.has(u.siteCode)) inScopeUserIds.add(u.userId);
      });
      const allowedIds = Array.from(inScopeUserIds);
      if (allowedIds.length === 0) return [];
      qb.andWhere('p.userId IN (:...allowedIds)', { allowedIds });
    }

    if (filter.user_id && filter.user_id.trim()) {
      qb.andWhere('p.userId = :userId', { userId: filter.user_id.trim() });
    }
    if (filter.search && filter.search.trim()) {
      qb.andWhere('(LOWER(p.userId) LIKE :search OR LOWER(u.name) LIKE :search)', {
        search: `%${filter.search.trim().toLowerCase()}%`,
      });
    }
    if (filter.method && filter.method.trim()) {
      qb.andWhere('p.method = :method', { method: filter.method.trim().toUpperCase() });
    }
    if (filter.from_date && filter.from_date.trim()) {
      qb.andWhere('p.dateLocal >= :fromDate', { fromDate: filter.from_date.trim() });
    }
    if (filter.to_date && filter.to_date.trim()) {
      qb.andWhere('p.dateLocal <= :toDate', { toDate: filter.to_date.trim() });
    }
    if (filter.shift_type && filter.shift_type.trim()) {
      qb.andWhere('p.shiftType = :shiftType', { shiftType: filter.shift_type.trim().toUpperCase() });
    }
    if (filter.location_type && filter.location_type.trim()) {
      const loc = filter.location_type.trim().toUpperCase();
      if (loc === 'NEW_LOCATION') {
        qb.andWhere('p.locationType = :locType', { locType: LocationType.NEW_LOCATION });
      } else if (loc === 'OFFICE') {
        qb.andWhere('p.locationType = :locType', { locType: LocationType.OFFICE });
      }
    }
    if (filter.site_code && filter.site_code.trim()) {
      const site = filter.site_code.trim();
      if (site === 'NEW_LOCATION') {
        qb.andWhere('p.locationType = :locType', { locType: LocationType.NEW_LOCATION });
      } else if (site === 'OFFICE') {
        qb.andWhere('p.locationType = :locType', { locType: LocationType.OFFICE });
      } else {
        qb.andWhere('((p.siteCode = :siteCode OR (p.siteCode IS NULL AND u.siteCode = :siteCode)) AND p.locationType = :locType)', {
          siteCode: site,
          locType: LocationType.OFFICE,
        });
      }
    }

    const punches = await qb.getMany();

    const markerIds = Array.from(
      new Set(punches.map((p) => p.markedByUserId).filter((x): x is string => Boolean(x))),
    );
    const markerUsers =
      markerIds.length > 0
        ? await this.userRepository.find({ where: { userId: In(markerIds) } })
        : [];
    const markerNameMap = new Map(markerUsers.map((u) => [u.userId, u.name]));

    const groupMap = new Map<string, typeof punches>();
    for (const p of punches) {
      const key = `${p.userId}_${p.dateLocal}`;
      if (!groupMap.has(key)) {
        groupMap.set(key, []);
      }
      groupMap.get(key)!.push(p);
    }

    const results: AdminDailyAttendanceDto[] = [];
    const nowUtcMs = Date.now();

    for (const [, groupPunches] of groupMap.entries()) {
      const inPunches = groupPunches.filter((p) => p.type === PunchType.IN);
      const outPunches = groupPunches.filter((p) => p.type === PunchType.OUT);

      const firstIn = inPunches.length > 0 ? inPunches[0] : null;
      const lastOut = outPunches.length > 0 ? outPunches[outPunches.length - 1] : null;

      const refPunch = firstIn || lastOut || groupPunches[0];
      const userId = refPunch.userId;
      const userName = refPunch.user?.name || userId;
      let siteCode = refPunch.siteCode || refPunch.user?.siteCode || 'DEFAULT_OFFICE';
      if (accessible && !accessible.has(siteCode)) {
        const match = allUserSitesForScoping.find((us) => us.userId === userId && accessible.has(us.siteCode));
        if (match) siteCode = match.siteCode;
      }
      const dateLocal = refPunch.dateLocal;

      let shiftType = (refPunch as any).shiftType || 'GENERAL';
      if (!shiftType || shiftType === 'GENERAL') {
        const timeRef = firstIn?.punchTimeUtc || lastOut?.punchTimeUtc || refPunch.punchTimeUtc;
        if (timeRef) {
          const punchDate = timeRef instanceof Date ? timeRef : new Date(timeRef);
          const istHour = parseInt(
            new Intl.DateTimeFormat('en-IN', {
              timeZone: 'Asia/Kolkata',
              hour: 'numeric',
              hour12: false,
            }).format(punchDate),
            10
          );
          if (istHour >= 13 && istHour <= 18) {
            shiftType = 'EVENING';
          } else if (istHour >= 19 || istHour < 6) {
            shiftType = 'NIGHT';
          }
        }
      }
      const locationType = refPunch.locationType || LocationType.OFFICE;

      const lat = Number(firstIn?.latitude ?? lastOut?.latitude ?? refPunch.latitude);
      const lng = Number(firstIn?.longitude ?? lastOut?.longitude ?? refPunch.longitude);
      const dist = Number(firstIn?.distanceM ?? lastOut?.distanceM ?? refPunch.distanceM);

      let inTimeLocal: string | null = null;
      let inTimeUtc: string | null = null;
      if (firstIn) {
        const inDate = firstIn.punchTimeUtc instanceof Date ? firstIn.punchTimeUtc : new Date(firstIn.punchTimeUtc);
        inTimeUtc = inDate.toISOString();
        inTimeLocal = new Intl.DateTimeFormat('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        }).format(inDate);
      }

      let outTimeLocal: string | null = null;
      let outTimeUtc: string | null = null;
      if (lastOut) {
        const outDate = lastOut.punchTimeUtc instanceof Date ? lastOut.punchTimeUtc : new Date(lastOut.punchTimeUtc);
        outTimeUtc = outDate.toISOString();
        outTimeLocal = new Intl.DateTimeFormat('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        }).format(outDate);
      }

      const [y, m, d] = dateLocal.split('-').map(Number);
      const nextDayDate = new Date(Date.UTC(y, m - 1, d + 1));
      let cutoffHourIst = 3;
      if (shiftType === 'EVENING') cutoffHourIst = 6;
      if (shiftType === 'NIGHT') cutoffHourIst = 12;

      const cutoffUtcMs = Date.UTC(
        nextDayDate.getUTCFullYear(),
        nextDayDate.getUTCMonth(),
        nextDayDate.getUTCDate(),
        cutoffHourIst,
        0,
        0
      ) - (5.5 * 3600 * 1000);

      let status = 'IN_PROGRESS';
      let workDurationFormatted = '—';
      let workDurationMinutes: number | null = null;

      if (firstIn && lastOut) {
        status = 'COMPLETE';
        const inMs = new Date(firstIn.punchTimeUtc).getTime();
        const outMs = new Date(lastOut.punchTimeUtc).getTime();
        const diffMs = Math.max(0, outMs - inMs);
        workDurationMinutes = Math.round(diffMs / 60000);
        const hrs = Math.floor(workDurationMinutes / 60);
        const mins = workDurationMinutes % 60;
        workDurationFormatted = `${hrs}h ${mins}m`;
      } else if (firstIn && !lastOut) {
        if (nowUtcMs > cutoffUtcMs) {
          status = 'MISSED_PUNCH';
          workDurationFormatted = 'Missed Punch';
        } else {
          status = 'IN_PROGRESS';
          workDurationFormatted = 'In Progress';
        }
      } else if (!firstIn && lastOut) {
        status = 'MISSED_PUNCH';
        workDurationFormatted = 'Missed In';
      }

      const scores = groupPunches.map((p) => Number(p.matchScore)).filter((s) => !isNaN(s));
      const matchScoreAvg = scores.length > 0 ? Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(4)) : null;

      const proxyPunch = groupPunches.find((p) => (p.method || 'SELF') === 'SUPERVISOR');
      const markedBy =
        proxyPunch?.markedByUserId
          ? {
              user_id: proxyPunch.markedByUserId,
              name: markerNameMap.get(proxyPunch.markedByUserId) || proxyPunch.markedByUserId,
            }
          : null;

      results.push({
        user_id: userId,
        user_name: userName,
        site_code: siteCode,
        date_local: dateLocal,
        shift_type: shiftType,
        in_time_local: inTimeLocal,
        in_time_utc: inTimeUtc,
        out_time_local: outTimeLocal,
        out_time_utc: outTimeUtc,
        work_duration_formatted: workDurationFormatted,
        work_duration_minutes: workDurationMinutes,
        location_type: locationType,
        latitude: lat,
        longitude: lng,
        maps_url: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
        distance_m: dist,
        status,
        match_score_avg: matchScoreAvg,
        method: proxyPunch ? 'SUPERVISOR' : refPunch.method || 'SELF',
        marked_by: markedBy,
        punch_count: groupPunches.length,
      });
    }

    let filteredResults = results;
    if (filter.status && filter.status.trim()) {
      const targetStatus = filter.status.trim().toUpperCase();
      filteredResults = filteredResults.filter((r) => r.status === targetStatus);
    }

    filteredResults.sort((a, b) => {
      if (a.date_local !== b.date_local) {
        return b.date_local.localeCompare(a.date_local);
      }
      return a.user_id.localeCompare(b.user_id);
    });

    return filteredResults;
  }

  async getAttendanceSummary(
    filter: AdminPunchFilterDto,
    caller?: AuthenticatedUser,
  ): Promise<{
    present: number;
    absent: number;
    missed: number;
    total_hours: number;
    proxy_punches: number;
  }> {
    const records = await this.getAllAttendance(filter, caller);
    const present = records.filter((r) => Boolean(r.in_time_utc)).length;
    const missed = records.filter((r) => r.status === 'MISSED_PUNCH').length;
    const totalMinutes = records.reduce((acc, r) => acc + (r.work_duration_minutes ?? 0), 0);
    const proxyPunches = records.filter((r) => r.method === 'SUPERVISOR').length;

    // Estimate absent for active users in scope when a single date or date range is queried
    let absent = 0;
    const fromStr = filter.from_date?.trim();
    const toStr = filter.to_date?.trim() || fromStr;
    if (fromStr && toStr) {
      const start = new Date(`${fromStr}T00:00:00Z`);
      const end = new Date(`${toStr}T00:00:00Z`);
      if (!isNaN(start.getTime()) && !isNaN(end.getTime()) && end >= start) {
        const dayCount = Math.min(366, Math.floor((end.getTime() - start.getTime()) / 86_400_000) + 1);
        const accessible = await this.getAccessibleSiteCodes(caller);
        const [activeUsers, userSites] = await Promise.all([
          this.userRepository.find({ where: { status: UserStatus.ACTIVE } }),
          this.userSiteRepository.find(),
        ]);
        const targetSite = filter.site_code?.trim();
        const inScopeUsers = activeUsers.filter((u) => {
          const uSites = new Set<string>([
            ...(u.siteCode ? [u.siteCode] : []),
            ...userSites.filter((us) => us.userId === u.userId).map((us) => us.siteCode),
          ]);
          if (accessible && !Array.from(uSites).some((s) => accessible.has(s))) return false;
          if (targetSite && targetSite !== 'OFFICE' && targetSite !== 'NEW_LOCATION' && !uSites.has(targetSite)) {
            return false;
          }
          if (filter.user_id?.trim() && u.userId !== filter.user_id.trim()) return false;
          return true;
        });
        const expectedPersonDays = inScopeUsers.length * dayCount;
        absent = Math.max(0, expectedPersonDays - present);
      }
    }

    return {
      present,
      absent,
      missed,
      total_hours: Number((totalMinutes / 60).toFixed(2)),
      proxy_punches: proxyPunches,
    };
  }

  async getDayPunchesForUser(
    targetUserId: string,
    dateLocal: string,
    caller?: AuthenticatedUser,
  ) {
    const user = await this.userRepository.findOne({ where: { userId: targetUserId } });
    if (!user) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
    }

    const accessible = await this.getAccessibleSiteCodes(caller);
    if (accessible) {
      const userSites = await this.userSiteRepository.find({ where: { userId: targetUserId } });
      const inScope =
        accessible.has(user.siteCode) || userSites.some((us) => accessible.has(us.siteCode));
      if (!inScope) {
        throw new ForbiddenException({
          code: 'FORBIDDEN_SITE',
          message: 'You do not have access to this employee’s site.',
        });
      }
    }

    const canAudit = caller
      ? await this.permissionsService.hasPermissions(caller.role, ['audit.view'])
      : false;

    const punches = await this.punchRepository.find({
      where: [
        { userId: targetUserId, shiftDate: dateLocal, deletedAt: IsNull() },
        { userId: targetUserId, shiftDate: IsNull(), dateLocal, deletedAt: IsNull() },
      ],
      order: { punchTimeUtc: 'ASC' },
    });

    const markerIds = Array.from(
      new Set(punches.map((p) => p.markedByUserId).filter((x): x is string => Boolean(x))),
    );
    const markerUsers =
      markerIds.length > 0
        ? await this.userRepository.find({ where: { userId: In(markerIds) } })
        : [];
    const markerNameMap = new Map(markerUsers.map((u) => [u.userId, u.name]));

    return punches.map((p) => {
      const utcDate = p.punchTimeUtc instanceof Date ? p.punchTimeUtc : new Date(p.punchTimeUtc);
      const localTime = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      }).format(utcDate);

      const base: Record<string, unknown> = {
        punch_uuid: p.punchUuid,
        type: p.type,
        punch_time_utc: utcDate.toISOString(),
        punch_time_local: localTime,
        location_type: p.locationType,
        distance_m: p.distanceM != null ? Number(p.distanceM) : null,
        maps_url: `https://www.google.com/maps/search/?api=1&query=${Number(p.latitude)},${Number(p.longitude)}`,
        method: p.method || 'SELF',
        marked_by_user_id: p.markedByUserId ?? null,
        marked_by_name: p.markedByUserId
          ? markerNameMap.get(p.markedByUserId) || p.markedByUserId
          : null,
        site_code: p.siteCode || user.siteCode,
        shift_id: p.shiftId ?? null,
        shift_name: p.shiftName ?? p.shiftType ?? null,
        shift_date: p.shiftDate ?? p.dateLocal,
      };

      if (canAudit) {
        base.match_score = Number(p.matchScore);
        base.match_score_raw = p.matchScoreRaw != null ? Number(p.matchScoreRaw) : null;
        base.frame_scores = p.frameScores ?? null;
        base.ref_user_id = p.refUserId ?? null;
        base.ref_photo_hash = p.refPhotoHash ?? null;
        base.ref_photo_version = p.refPhotoVersion ?? null;
        base.review_flags = p.reviewFlags ? p.reviewFlags.split(',') : [];
      }

      return base;
    });
  }

  async exportAttendanceCsv(filter: AdminPunchFilterDto, caller?: AuthenticatedUser): Promise<string> {
    const records = await this.getAllAttendance(filter, caller);
    const headers = [
      'Employee ID',
      'Employee Name',
      'Site Code',
      'Date',
      'Shift',
      'Punch In Time',
      'Punch Out Time',
      'Work Duration',
      'Location Type',
      'Latitude',
      'Longitude',
      'Distance (m)',
      'Status',
      'Match Score',
      'Google Maps URL',
    ];

    const escapeCsv = (val: any) => {
      if (val === null || val === undefined) return '""';
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };

    const rows = records.map((r) =>
      [
        escapeCsv(r.user_id),
        escapeCsv(r.user_name),
        escapeCsv(r.site_code),
        escapeCsv(r.date_local),
        escapeCsv(r.shift_type),
        escapeCsv(r.in_time_local || '—'),
        escapeCsv(r.out_time_local || '—'),
        escapeCsv(r.work_duration_formatted),
        escapeCsv(r.location_type),
        escapeCsv(r.latitude),
        escapeCsv(r.longitude),
        escapeCsv(r.distance_m != null ? `${r.distance_m}m` : '—'),
        escapeCsv(r.status),
        escapeCsv(r.match_score_avg != null ? `${(r.match_score_avg * 100).toFixed(0)}%` : '—'),
        escapeCsv(r.maps_url),
      ].join(','),
    );

    return [headers.join(','), ...rows].join('\r\n');
  }
  async resetUserPhoto(userId: string, caller?: AuthenticatedUser): Promise<{ success: boolean; message: string }> {
    const user = await this.userRepository.findOne({ where: { userId } });
    if (!user) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: `User '${userId}' not found.`,
      });
    }

    const accessible = await this.getAccessibleSiteCodes(caller);
    if (accessible) {
      const currentSites = await this.userSiteRepository.find({ where: { userId } });
      const inScope = accessible.has(user.siteCode) || currentSites.some((s) => accessible.has(s.siteCode));
      if (!inScope) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'You can only reset photos for employees under your assigned sites.',
        });
      }
    }

    await this.photoRepository.delete({ userId });
    user.photoChangeUsed = false;
    await this.userRepository.save(user);

    return {
      success: true,
      message: `Profile photo for user '${userId}' reset successfully. User will be asked to re-enrol their photo at next login.`,
    };
  }

  async getUserPhotoFile(userId: string): Promise<{ data: Buffer; mimeType: string; hash: string }> {
    const user = await this.userRepository.findOne({ where: { userId } });
    if (!user) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: `User '${userId}' not found.`,
      });
    }

    const photo = await this.photoRepository
      .createQueryBuilder('photo')
      .addSelect('photo.imageData')
      .where('photo.userId = :userId', { userId })
      .andWhere('photo.isActive = :isActive', { isActive: true })
      .andWhere('photo.imageData IS NOT NULL')
      .orderBy('photo.version', 'DESC')
      .getOne();

    if (!photo || !photo.imageData) {
      throw new NotFoundException({
        code: 'PHOTO_NOT_FOUND',
        message: `No active profile photo found for user '${userId}'.`,
      });
    }

    return {
      data: photo.imageData,
      mimeType: photo.mimeType || 'image/jpeg',
      hash: photo.hash,
    };
  }

  async getAppVersionConfig() {
    let office = await this.officeConfigRepository.findOne({
      where: { officeId: 'DEFAULT_OFFICE' },
    });
    if (!office) {
      const all = await this.officeConfigRepository.find({ take: 1 });
      office = all[0] ?? null;
    }

    return {
      latest_version_code: office?.latestVersionCode ?? 0,
      latest_version_name: office?.latestVersionName ?? '',
      apk_download_url: office?.apkDownloadUrl ?? null,
      release_notes: office?.releaseNotes ?? null,
    };
  }

  async updateAppVersionConfig(dto: UpdateAppVersionDto) {
    let office = await this.officeConfigRepository.findOne({
      where: { officeId: 'DEFAULT_OFFICE' },
    });
    if (!office) {
      const all = await this.officeConfigRepository.find({ take: 1 });
      office = all[0] ?? null;
    }
    if (!office) {
      throw new NotFoundException({
        code: 'OFFICE_CONFIG_NOT_FOUND',
        message: 'No office configuration row found to store app release metadata.',
      });
    }

    if (dto.latest_version_code !== undefined) {
      office.latestVersionCode = dto.latest_version_code;
    }
    if (dto.latest_version_name !== undefined) {
      office.latestVersionName = dto.latest_version_name.trim() || null;
    }
    if (dto.apk_download_url !== undefined) {
      office.apkDownloadUrl = dto.apk_download_url?.trim() || null;
    }
    if (dto.release_notes !== undefined) {
      office.releaseNotes = dto.release_notes?.trim() || null;
    }

    const saved = await this.officeConfigRepository.save(office);
    return {
      latest_version_code: saved.latestVersionCode ?? 0,
      latest_version_name: saved.latestVersionName ?? '',
      apk_download_url: saved.apkDownloadUrl ?? null,
      release_notes: saved.releaseNotes ?? null,
    };
  }

  async getPunchPolicySettings(): Promise<{
    min_app_version_for_punch: string;
    min_app_version_effective_from: string;
    enforce_score_policy_self: boolean;
    proxy_evidence_grace_hours: number;
  }> {
    if (!this.appSettingRepository) {
      return {
        min_app_version_for_punch: '',
        min_app_version_effective_from: '',
        enforce_score_policy_self: false,
        proxy_evidence_grace_hours: 24,
      };
    }
    const rows = await this.appSettingRepository.find({
      where: {
        settingKey: In([
          'min_app_version_for_punch',
          'min_app_version_effective_from',
          'enforce_score_policy_self',
          'proxy_evidence_grace_hours',
        ]),
      },
    });
    const map = new Map(rows.map((r) => [r.settingKey, r.settingValue]));
    const graceRaw = parseInt(map.get('proxy_evidence_grace_hours') || '', 10);
    return {
      min_app_version_for_punch: (map.get('min_app_version_for_punch') || '').trim(),
      min_app_version_effective_from: (map.get('min_app_version_effective_from') || '').trim(),
      enforce_score_policy_self:
        (map.get('enforce_score_policy_self') || '').trim().toLowerCase() === 'true',
      proxy_evidence_grace_hours:
        Number.isFinite(graceRaw) && graceRaw >= 1 ? graceRaw : 24,
    };
  }

  async updatePunchPolicySettings(dto: UpdatePunchPolicyDto) {
    if (!this.appSettingRepository) {
      throw new BadRequestException('Settings repository is not available.');
    }

    const current = await this.getPunchPolicySettings();

    if (dto.min_app_version_for_punch !== undefined) {
      const trimmed = dto.min_app_version_for_punch.trim();
      if (trimmed !== '' && !/^\d+\.\d+\.\d+$/.test(trimmed)) {
        throw new BadRequestException({
          code: 'INVALID_VERSION_FORMAT',
          message: 'Minimum app version must match X.Y.Z (e.g. 1.2.1) or be empty to disable.',
        });
      }

      await this.appSettingRepository.save(
        this.appSettingRepository.create({
          settingKey: 'min_app_version_for_punch',
          settingValue: trimmed,
        }),
      );

      if (trimmed === '') {
        await this.appSettingRepository.save(
          this.appSettingRepository.create({
            settingKey: 'min_app_version_effective_from',
            settingValue: '',
          }),
        );
      } else if (trimmed !== current.min_app_version_for_punch || !current.min_app_version_effective_from) {
        await this.appSettingRepository.save(
          this.appSettingRepository.create({
            settingKey: 'min_app_version_effective_from',
            settingValue: new Date().toISOString(),
          }),
        );
      }
    }

    if (dto.enforce_score_policy_self !== undefined) {
      await this.appSettingRepository.save(
        this.appSettingRepository.create({
          settingKey: 'enforce_score_policy_self',
          settingValue: dto.enforce_score_policy_self ? 'true' : 'false',
        }),
      );
    }

    if (dto.proxy_evidence_grace_hours !== undefined) {
      await this.appSettingRepository.save(
        this.appSettingRepository.create({
          settingKey: 'proxy_evidence_grace_hours',
          settingValue: String(dto.proxy_evidence_grace_hours),
        }),
      );
    }

    return this.getPunchPolicySettings();
  }

  async deletePunch(
    punchUuid: string,
    reasonRaw: string,
    caller?: AuthenticatedUser,
  ): Promise<{ success: boolean; deleted_count: number; shift_date: string; user_id: string }> {
    const reason = (reasonRaw || '').trim();
    if (!reason) {
      throw new BadRequestException({
        code: 'DELETE_REASON_REQUIRED',
        message: 'A reason is required to delete a punch.',
      });
    }

    const punch = await this.punchRepository.findOne({
      where: { punchUuid, deletedAt: IsNull() },
    });
    if (!punch) {
      throw new NotFoundException({
        code: 'PUNCH_NOT_FOUND',
        message: 'Punch not found or already deleted.',
      });
    }

    const accessible = await this.getAccessibleSiteCodes(caller);
    if (accessible && (!punch.siteCode || !accessible.has(punch.siteCode))) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_SITE',
        message: 'You can only delete punches for sites under your supervision.',
      });
    }

    const shiftDate = punch.shiftDate || punch.dateLocal;
    const today = formatDateKolkata(new Date());
    const nowMs = Date.now();

    if (shiftDate < today) {
      let withinGrace = false;
      if (punch.shiftId != null && this.siteShiftRepository) {
        const shift = await this.siteShiftRepository.findOne({ where: { id: punch.shiftId } });
        if (shift) {
          const bounds = getShiftBoundsUtcMs(shift, shiftDate);
          if (nowMs <= bounds.checkoutEndUtcMs) {
            withinGrace = true;
          }
        }
      }
      if (!withinGrace) {
        throw new BadRequestException({
          code: 'DELETE_WINDOW_EXPIRED',
          message: 'Punches can only be deleted for the current shift date (or within checkout grace for night shifts).',
        });
      }
    }

    const relatedPunches = await this.punchRepository.find({
      where: [
        { userId: punch.userId, shiftDate, deletedAt: IsNull() },
        { userId: punch.userId, shiftDate: IsNull(), dateLocal: shiftDate, deletedAt: IsNull() },
      ],
    });

    const deletedAt = new Date();
    for (const p of relatedPunches) {
      p.deletedAt = deletedAt;
      p.deletedBy = caller?.userId ?? null;
      p.deleteReason = reason.slice(0, 256);
    }
    if (relatedPunches.length > 0) {
      await this.punchRepository.save(relatedPunches);
    }

    if (this.dayRepository) {
      const remaining = await this.punchRepository.find({
        where: [
          { userId: punch.userId, shiftDate, deletedAt: IsNull() },
          { userId: punch.userId, shiftDate: IsNull(), dateLocal: shiftDate, deletedAt: IsNull() },
        ],
        order: { punchTimeUtc: 'ASC' },
      });

      const inPunches = remaining.filter((p) => p.type === PunchType.IN);
      const outPunches = remaining.filter((p) => p.type === PunchType.OUT);
      const firstIn = inPunches.length > 0 ? inPunches[0].punchTimeUtc : null;
      const lastOut = outPunches.length > 0 ? outPunches[outPunches.length - 1].punchTimeUtc : null;

      let dayRecord = await this.dayRepository.findOne({
        where: { userId: punch.userId, date: shiftDate },
      });
      if (dayRecord) {
        dayRecord.inTime = firstIn;
        dayRecord.outTime = lastOut;
        dayRecord.status =
          firstIn && lastOut
            ? AttendanceDayStatus.COMPLETE
            : AttendanceDayStatus.NO_RECORD;
        await this.dayRepository.save(dayRecord);
      }
    }

    return {
      success: true,
      deleted_count: relatedPunches.length,
      shift_date: shiftDate,
      user_id: punch.userId,
    };
  }
}
