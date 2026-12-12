import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThanOrEqual, Repository } from 'typeorm';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { ShiftManpowerEntity } from '../../database/entities/shift-manpower.entity';
import { SiteShiftEntity } from '../../database/entities/site-shift.entity';
import { SiteSupervisorEntity } from '../../database/entities/site-supervisor.entity';
import { UserSiteEntity } from '../../database/entities/user-site.entity';
import { UserEntity } from '../../database/entities/user.entity';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PermissionsService } from '../permissions/permissions.service';
import { CreateShiftDto } from './dto/create-shift.dto';
import { UpdateShiftDto } from './dto/update-shift.dto';
import { UpsertManpowerDto } from './dto/upsert-manpower.dto';

export function getTodayKolkata(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export interface StandardShiftPreset {
  name: string;
  startTime: string;
  endTime: string;
  crossesMidnight: boolean;
  dutyMinutes: number;
  otEnabled: boolean;
  otAfterMinutes: number;
}

export const STANDARD_SHIFT_PRESETS: Record<string, StandardShiftPreset> = {
  a: { name: 'A', startTime: '07:00', endTime: '15:00', crossesMidnight: false, dutyMinutes: 480, otEnabled: true, otAfterMinutes: 480 },
  b: { name: 'B', startTime: '14:00', endTime: '22:00', crossesMidnight: false, dutyMinutes: 480, otEnabled: true, otAfterMinutes: 480 },
  c: { name: 'C', startTime: '22:00', endTime: '06:00', crossesMidnight: true, dutyMinutes: 480, otEnabled: true, otAfterMinutes: 480 },
  d: { name: 'D', startTime: '08:00', endTime: '20:00', crossesMidnight: false, dutyMinutes: 720, otEnabled: true, otAfterMinutes: 720 },
  n: { name: 'N', startTime: '21:00', endTime: '09:00', crossesMidnight: true, dutyMinutes: 720, otEnabled: true, otAfterMinutes: 720 },
  g: { name: 'G', startTime: '09:00', endTime: '18:00', crossesMidnight: false, dutyMinutes: 540, otEnabled: false, otAfterMinutes: 540 },
  single: { name: 'Single', startTime: '09:00', endTime: '18:00', crossesMidnight: false, dutyMinutes: 540, otEnabled: false, otAfterMinutes: 540 },
  additional: { name: 'Additional', startTime: '00:00', endTime: '23:59', crossesMidnight: false, dutyMinutes: 480, otEnabled: false, otAfterMinutes: 480 },
};

@Injectable()
export class ShiftsService {
  constructor(
    @InjectRepository(SiteShiftEntity)
    private readonly shiftRepo: Repository<SiteShiftEntity>,
    @InjectRepository(ShiftManpowerEntity)
    private readonly manpowerRepo: Repository<ShiftManpowerEntity>,
    @InjectRepository(OfficeConfigEntity)
    private readonly officeRepo: Repository<OfficeConfigEntity>,
    @InjectRepository(UserSiteEntity)
    private readonly userSiteRepo: Repository<UserSiteEntity>,
    @InjectRepository(SiteSupervisorEntity)
    private readonly siteSupervisorRepo: Repository<SiteSupervisorEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly permissionsService: PermissionsService,
  ) {}

  private async getAccessibleSiteCodes(caller?: AuthenticatedUser): Promise<Set<string> | null> {
    if (!caller) return null;
    const allSites = await this.permissionsService.hasPermissions(caller.role, ['scope.all_sites']);
    if (allSites) return null;

    const codes = new Set<string>();
    if (caller.siteCode) codes.add(caller.siteCode);

    const [userSites, createdSites, supSites] = await Promise.all([
      this.userSiteRepo.find({ where: { userId: caller.userId } }),
      this.officeRepo.find({ where: { createdBy: caller.userId } }),
      this.siteSupervisorRepo.find({ where: { userId: caller.userId } }),
    ]);

    userSites.forEach((us) => codes.add(us.siteCode));
    createdSites.forEach((cs) => codes.add(cs.officeId));
    supSites.forEach((ss) => codes.add(ss.siteCode));
    return codes;
  }

  private async assertSiteAccess(caller: AuthenticatedUser | undefined, siteCode: string): Promise<OfficeConfigEntity> {
    const site = await this.officeRepo.findOne({ where: { officeId: siteCode } });
    if (!site) {
      throw new NotFoundException({
        code: 'SITE_NOT_FOUND',
        message: `Office site '${siteCode}' not found.`,
      });
    }

    const accessible = await this.getAccessibleSiteCodes(caller);
    if (accessible && !accessible.has(siteCode)) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: `You do not have access to site '${siteCode}'.`,
      });
    }
    return site;
  }

  private toShiftDto(s: SiteShiftEntity) {
    return {
      id: s.id,
      site_code: s.siteCode,
      name: s.name,
      start_time: s.startTime,
      end_time: s.endTime,
      crosses_midnight: Boolean(s.crossesMidnight),
      duty_minutes: s.dutyMinutes,
      ot_enabled: Boolean(s.otEnabled),
      ot_after_minutes: s.otAfterMinutes,
      early_entry_minutes: s.earlyEntryMinutes,
      late_entry_minutes: s.lateEntryMinutes,
      checkout_grace_minutes: s.checkoutGraceMinutes,
      is_active: Boolean(s.isActive),
      created_at: s.createdAt,
      updated_at: s.updatedAt,
    };
  }

  async listAccessibleSites(caller: AuthenticatedUser | undefined) {
    const accessible = await this.getAccessibleSiteCodes(caller);
    const allSites = await this.officeRepo.find({
      where: { isActive: true },
      order: { name: 'ASC' },
    });
    const filtered = accessible
      ? allSites.filter((s) => accessible.has(s.officeId))
      : allSites;
    return filtered.map((s) => ({
      office_id: s.officeId,
      name: s.name,
    }));
  }

  private async ensureGlobalShiftsPreloaded(): Promise<SiteShiftEntity[]> {
    const existing = await this.shiftRepo.find({
      where: { siteCode: 'GLOBAL' },
      order: { startTime: 'ASC', name: 'ASC' },
    });
    const byName = new Map(existing.map((s) => [s.name.trim().toLowerCase(), s]));
    const missing = Object.values(STANDARD_SHIFT_PRESETS).filter(
      (p) => !byName.has(p.name.toLowerCase()),
    );
    if (missing.length > 0) {
      const created = missing.map((p) =>
        this.shiftRepo.create({
          siteCode: 'GLOBAL',
          name: p.name,
          startTime: p.startTime,
          endTime: p.endTime,
          crossesMidnight: p.crossesMidnight,
          dutyMinutes: p.dutyMinutes,
          otEnabled: p.otEnabled,
          otAfterMinutes: p.otAfterMinutes,
          earlyEntryMinutes: 60,
          lateEntryMinutes: 120,
          checkoutGraceMinutes: 360,
          isActive: true,
        }),
      );
      await this.shiftRepo.save(created);
      return this.shiftRepo.find({
        where: { siteCode: 'GLOBAL' },
        order: { startTime: 'ASC', name: 'ASC' },
      });
    }
    return existing;
  }

  async listShifts(
    caller: AuthenticatedUser | undefined,
    siteCode?: string,
    includeInactive = false,
  ) {
    const normalizedSite = siteCode?.trim().toUpperCase();
    if (!normalizedSite || normalizedSite === 'GLOBAL') {
      const globals = await this.ensureGlobalShiftsPreloaded();
      const filtered = includeInactive ? globals : globals.filter((g) => g.isActive);
      return filtered.map((r) => this.toShiftDto(r));
    }

    await this.assertSiteAccess(caller, normalizedSite);

    const where: Record<string, unknown> = { siteCode: normalizedSite };
    if (!includeInactive) {
      where.isActive = true;
    }

    const rows = await this.shiftRepo.find({
      where,
      order: { siteCode: 'ASC', startTime: 'ASC', name: 'ASC' },
    });
    return rows.map((r) => this.toShiftDto(r));
  }

  async createShift(caller: AuthenticatedUser | undefined, dto: CreateShiftDto) {
    const siteCode = (dto.site_code || 'GLOBAL').trim().toUpperCase();
    if (siteCode !== 'GLOBAL') {
      await this.assertSiteAccess(caller, siteCode);
    }

    const name = dto.name.trim();
    if (!name) {
      throw new BadRequestException({ code: 'INVALID_NAME', message: 'Shift name is required.' });
    }

    const existing = await this.shiftRepo.find({ where: { siteCode } });
    if (existing.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
      throw new ConflictException({
        code: 'SHIFT_ALREADY_EXISTS',
        message: `Shift '${name}' already exists for site '${siteCode}'.`,
      });
    }

    const preset = STANDARD_SHIFT_PRESETS[name.toLowerCase()];
    const startTime = dto.start_time || preset?.startTime || '09:00';
    const endTime = dto.end_time || preset?.endTime || '18:00';
    const dutyMinutes = dto.duty_minutes ?? preset?.dutyMinutes ?? 480;

    const crossesMidnight =
      dto.crosses_midnight !== undefined
        ? dto.crosses_midnight
        : preset
          ? preset.crossesMidnight
          : toMinutes(endTime) < toMinutes(startTime);

    const otEnabled =
      dto.ot_enabled !== undefined ? dto.ot_enabled : (preset?.otEnabled ?? true);
    const otAfterMinutes =
      dto.ot_after_minutes !== undefined
        ? dto.ot_after_minutes
        : (preset?.otAfterMinutes ?? dutyMinutes);

    const entity = this.shiftRepo.create({
      siteCode,
      name,
      startTime,
      endTime,
      crossesMidnight,
      dutyMinutes,
      otEnabled,
      otAfterMinutes,
      earlyEntryMinutes: dto.early_entry_minutes ?? 60,
      lateEntryMinutes: dto.late_entry_minutes ?? 120,
      checkoutGraceMinutes: dto.checkout_grace_minutes ?? 360,
      isActive: true,
    });

    const saved = await this.shiftRepo.save(entity);
    return this.toShiftDto(saved);
  }

  async updateShift(caller: AuthenticatedUser | undefined, id: number, dto: UpdateShiftDto) {
    const shift = await this.shiftRepo.findOne({ where: { id } });
    if (!shift) {
      throw new NotFoundException({ code: 'SHIFT_NOT_FOUND', message: `Shift ${id} not found.` });
    }
    if (shift.siteCode !== 'GLOBAL') {
      await this.assertSiteAccess(caller, shift.siteCode);
    }
    const previousName = shift.name;

    if (dto.name !== undefined) {
      const nextName = dto.name.trim();
      if (!nextName) {
        throw new BadRequestException({ code: 'INVALID_NAME', message: 'Shift name cannot be empty.' });
      }
      const siblings = await this.shiftRepo.find({ where: { siteCode: shift.siteCode } });
      if (siblings.some((s) => s.id !== shift.id && s.name.toLowerCase() === nextName.toLowerCase())) {
        throw new ConflictException({
          code: 'SHIFT_ALREADY_EXISTS',
          message: `Shift '${nextName}' already exists for site '${shift.siteCode}'.`,
        });
      }
      shift.name = nextName;
    }

    if (dto.start_time !== undefined) shift.startTime = dto.start_time;
    if (dto.end_time !== undefined) shift.endTime = dto.end_time;
    if (dto.crosses_midnight !== undefined) {
      shift.crossesMidnight = dto.crosses_midnight;
    } else if (dto.start_time !== undefined || dto.end_time !== undefined) {
      shift.crossesMidnight = toMinutes(shift.endTime) < toMinutes(shift.startTime);
    }
    if (dto.duty_minutes !== undefined) shift.dutyMinutes = dto.duty_minutes;
    if (dto.ot_enabled !== undefined) shift.otEnabled = dto.ot_enabled;
    if (dto.ot_after_minutes !== undefined) shift.otAfterMinutes = dto.ot_after_minutes;
    if (dto.early_entry_minutes !== undefined) shift.earlyEntryMinutes = dto.early_entry_minutes;
    if (dto.late_entry_minutes !== undefined) shift.lateEntryMinutes = dto.late_entry_minutes;
    if (dto.checkout_grace_minutes !== undefined) shift.checkoutGraceMinutes = dto.checkout_grace_minutes;

    const saved = await this.shiftRepo.save(shift);
    if (saved.siteCode === 'GLOBAL') {
      const siteCopies = await this.shiftRepo.find({ where: { name: previousName } });
      const toSync = siteCopies.filter((c) => c.siteCode !== 'GLOBAL');
      if (toSync.length > 0) {
        toSync.forEach((c) => {
          c.name = saved.name;
          c.startTime = saved.startTime;
          c.endTime = saved.endTime;
          c.crossesMidnight = saved.crossesMidnight;
          c.dutyMinutes = saved.dutyMinutes;
          c.otEnabled = saved.otEnabled;
          c.otAfterMinutes = saved.otAfterMinutes;
          c.earlyEntryMinutes = saved.earlyEntryMinutes;
          c.lateEntryMinutes = saved.lateEntryMinutes;
          c.checkoutGraceMinutes = saved.checkoutGraceMinutes;
        });
        await this.shiftRepo.save(toSync);
      }
    }
    return this.toShiftDto(saved);
  }

  async setShiftActive(caller: AuthenticatedUser | undefined, id: number, isActive: boolean) {
    const shift = await this.shiftRepo.findOne({ where: { id } });
    if (!shift) {
      throw new NotFoundException({ code: 'SHIFT_NOT_FOUND', message: `Shift ${id} not found.` });
    }
    if (shift.siteCode !== 'GLOBAL') {
      await this.assertSiteAccess(caller, shift.siteCode);
    }

    shift.isActive = isActive;
    const saved = await this.shiftRepo.save(shift);
    if (saved.siteCode === 'GLOBAL') {
      const siteCopies = await this.shiftRepo.find({ where: { name: saved.name } });
      const toSync = siteCopies.filter((c) => c.siteCode !== 'GLOBAL');
      if (toSync.length > 0) {
        toSync.forEach((c) => {
          c.isActive = isActive;
        });
        await this.shiftRepo.save(toSync);
      }
    }
    return this.toShiftDto(saved);
  }

  async getManpower(caller: AuthenticatedUser | undefined, siteCodeRaw: string, dateRaw?: string) {
    const siteCode = (siteCodeRaw || '').trim().toUpperCase();
    if (!siteCode) {
      throw new BadRequestException({ code: 'SITE_CODE_REQUIRED', message: 'site_code is required.' });
    }
    const site = await this.assertSiteAccess(caller, siteCode);

    const today = getTodayKolkata();
    const date = (dateRaw || today).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new BadRequestException({ code: 'INVALID_DATE', message: 'date must be YYYY-MM-DD.' });
    }

    const shifts = await this.shiftRepo.find({
      where: { siteCode, isActive: true },
      order: { startTime: 'ASC', name: 'ASC' },
    });

    const shiftIds = shifts.map((s) => s.id);
    const effectiveMap = new Map<number, ShiftManpowerEntity>();

    if (shiftIds.length > 0) {
      const records = await this.manpowerRepo.find({
        where: {
          shiftId: In(shiftIds),
          effectiveFrom: LessThanOrEqual(date),
        },
        order: { effectiveFrom: 'DESC', id: 'DESC' },
      });
      for (const rec of records) {
        if (!effectiveMap.has(rec.shiftId)) {
          effectiveMap.set(rec.shiftId, rec);
        }
      }
    }

    const updaterIds = Array.from(
      new Set(
        Array.from(effectiveMap.values())
          .map((r) => r.updatedBy)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    const updaterNameMap = new Map<string, string>();
    if (updaterIds.length > 0) {
      const users = await this.userRepo.find({
        where: { userId: In(updaterIds) },
        select: ['userId', 'name'],
      });
      users.forEach((u) => updaterNameMap.set(u.userId, u.name));
    }

    const globalShifts = (await this.ensureGlobalShiftsPreloaded()).filter((g) => g.isActive);
    const activeNames = new Set(shifts.map((s) => s.name.trim().toLowerCase()));
    return {
      site_code: site.officeId,
      site_name: site.name,
      date,
      today,
      is_past_date: date < today,
      available_presets: globalShifts.map((p) => ({
        name: p.name,
        start_time: p.startTime,
        end_time: p.endTime,
        crosses_midnight: Boolean(p.crossesMidnight),
        ot_enabled: Boolean(p.otEnabled),
        configured: activeNames.has(p.name.trim().toLowerCase()),
      })),
      shifts: shifts.map((s) => {
        const eff = effectiveMap.get(s.id);
        return {
          shift_id: s.id,
          name: s.name,
          start_time: s.startTime,
          end_time: s.endTime,
          crosses_midnight: Boolean(s.crossesMidnight),
          duty_minutes: s.dutyMinutes,
          ot_enabled: Boolean(s.otEnabled),
          approved_count: eff ? eff.approvedCount : null,
          required_count: eff ? eff.requiredCount : null,
          effective_from: eff ? eff.effectiveFrom : null,
          updated_by: eff?.updatedBy ?? null,
          updated_by_name: eff?.updatedBy ? updaterNameMap.get(eff.updatedBy) ?? eff.updatedBy : null,
          updated_at: eff?.updatedAt ?? null,
        };
      }),
    };
  }

  async upsertManpower(caller: AuthenticatedUser | undefined, dto: UpsertManpowerDto) {
    const siteCode = dto.site_code.trim().toUpperCase();
    await this.assertSiteAccess(caller, siteCode);

    const today = getTodayKolkata();
    if (dto.effective_from < today) {
      throw new BadRequestException({
        code: 'PAST_DATE_READ_ONLY',
        message: `Manpower for past date (${dto.effective_from}) is read-only. Today is ${today}.`,
      });
    }

    const allSiteShifts = await this.shiftRepo.find({
      where: { siteCode },
    });
    const activeById = new Map(
      allSiteShifts.filter((s) => s.isActive).map((s) => [s.id, s]),
    );
    const byNameLower = new Map(
      allSiteShifts.map((s) => [s.name.trim().toLowerCase(), s]),
    );

    const resolvedShiftIds: number[] = [];
    for (const entry of dto.entries) {
      if (entry.shift_id != null) {
        if (!activeById.has(entry.shift_id)) {
          throw new BadRequestException({
            code: 'INVALID_SHIFT',
            message: `Shift ${entry.shift_id} is not an active shift for site '${siteCode}'.`,
          });
        }
        resolvedShiftIds.push(entry.shift_id);
        continue;
      }

      const rawName = (entry.shift_name || '').trim();
      const key = rawName.toLowerCase();
      if (!key) {
        throw new BadRequestException({
          code: 'INVALID_SHIFT',
          message: 'Each manpower entry must specify shift_id or shift_name.',
        });
      }

      let existing = byNameLower.get(key);
      if (existing) {
        if (!existing.isActive) {
          existing.isActive = true;
          existing = await this.shiftRepo.save(existing);
        }
        activeById.set(existing.id, existing);
        resolvedShiftIds.push(existing.id);
        continue;
      }

      const globalCatalog = await this.ensureGlobalShiftsPreloaded();
      const globalMatch = globalCatalog.find(
        (g) => g.name.trim().toLowerCase() === key && g.isActive,
      );
      const preset = STANDARD_SHIFT_PRESETS[key];
      if (!globalMatch && !preset) {
        throw new BadRequestException({
          code: 'INVALID_SHIFT',
          message: `Unknown shift '${rawName}'.`,
        });
      }

      const createdShift = await this.shiftRepo.save(
        this.shiftRepo.create({
          siteCode,
          name: globalMatch?.name ?? preset!.name,
          startTime: globalMatch?.startTime ?? preset!.startTime,
          endTime: globalMatch?.endTime ?? preset!.endTime,
          crossesMidnight: globalMatch?.crossesMidnight ?? preset!.crossesMidnight,
          dutyMinutes: globalMatch?.dutyMinutes ?? preset!.dutyMinutes,
          otEnabled: globalMatch?.otEnabled ?? preset!.otEnabled,
          otAfterMinutes: globalMatch?.otAfterMinutes ?? preset!.otAfterMinutes,
          earlyEntryMinutes: globalMatch?.earlyEntryMinutes ?? 60,
          lateEntryMinutes: globalMatch?.lateEntryMinutes ?? 120,
          checkoutGraceMinutes: globalMatch?.checkoutGraceMinutes ?? 360,
          isActive: true,
        }),
      );
      byNameLower.set(key, createdShift);
      activeById.set(createdShift.id, createdShift);
      resolvedShiftIds.push(createdShift.id);
    }

    const created = dto.entries.map((entry, idx) =>
      this.manpowerRepo.create({
        shiftId: resolvedShiftIds[idx],
        effectiveFrom: dto.effective_from,
        approvedCount: entry.approved_count ?? entry.required_count,
        requiredCount: entry.required_count,
        updatedBy: caller?.userId ?? null,
      }),
    );
    await this.manpowerRepo.save(created);

    return this.getManpower(caller, siteCode, dto.effective_from);
  }

  async getManpowerHistory(
    caller: AuthenticatedUser | undefined,
    siteCodeRaw: string,
    shiftId?: number,
    limit = 100,
  ) {
    const siteCode = (siteCodeRaw || '').trim().toUpperCase();
    if (!siteCode) {
      throw new BadRequestException({ code: 'SITE_CODE_REQUIRED', message: 'site_code is required.' });
    }
    await this.assertSiteAccess(caller, siteCode);

    const shifts = await this.shiftRepo.find({ where: { siteCode } });
    const shiftNameById = new Map(shifts.map((s) => [s.id, s.name]));
    const targetShiftIds = shiftId ? (shiftNameById.has(shiftId) ? [shiftId] : []) : shifts.map((s) => s.id);

    if (targetShiftIds.length === 0) return [];

    const rows = await this.manpowerRepo.find({
      where: { shiftId: In(targetShiftIds) },
      order: { effectiveFrom: 'DESC', id: 'DESC' },
      take: Math.min(Math.max(limit || 100, 1), 500),
    });

    const updaterIds = Array.from(
      new Set(rows.map((r) => r.updatedBy).filter((id): id is string => Boolean(id))),
    );
    const updaterNameMap = new Map<string, string>();
    if (updaterIds.length > 0) {
      const users = await this.userRepo.find({
        where: { userId: In(updaterIds) },
        select: ['userId', 'name'],
      });
      users.forEach((u) => updaterNameMap.set(u.userId, u.name));
    }

    return rows.map((r) => ({
      id: r.id,
      shift_id: r.shiftId,
      shift_name: shiftNameById.get(r.shiftId) || `#${r.shiftId}`,
      effective_from: r.effectiveFrom,
      approved_count: r.approvedCount,
      required_count: r.requiredCount,
      updated_by: r.updatedBy ?? null,
      updated_by_name: r.updatedBy ? updaterNameMap.get(r.updatedBy) ?? r.updatedBy : null,
      updated_at: r.updatedAt,
    }));
  }
}
