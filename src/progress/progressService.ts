import { loadDriveRecords, saveDriveRecords, type DriveRecords } from '../state/driveRecords.ts';
import type { SceneryId } from '../world/types.ts';
import type { CameraMode } from '../engine/CameraManager.ts';
import {
  buildVersionedSettingsFromLocal,
  updateVersionedSettingField,
} from '../storage/localSettings.ts';
import { ProgressRepository } from './progressRepository.ts';
import {
  convertLegacyRecordsToSessions,
  createUuid,
  derivePlayerStats,
  sanitizeDistanceKm,
  statsToDriveRecords,
} from './progressStats.ts';
import type {
  DriveSessionRecord,
  GuestIdentity,
  PlayerStats,
  VersionedPlayerSettings,
} from './progressTypes.ts';

/**
 * Local-first progress service sitting cleanly outside the 60 Hz driving simulation.
 * Always writes to IndexedDB first and mirrors derived totals to legacy localStorage keys
 * so existing HUD / StartMenu / PauseMenu components remain fast and backwards-compatible.
 */
export class ProgressService {
  readonly repo: ProgressRepository;
  private identity: GuestIdentity | null = null;
  private activeSession: DriveSessionRecord | null = null;
  private cachedSessions: DriveSessionRecord[] = [];
  private cachedSettings: VersionedPlayerSettings | null = null;
  private currentUserId: string | null = null;
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  constructor(repo?: ProgressRepository) {
    this.repo = repo ?? new ProgressRepository();
  }

  init(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.bootstrap();
    }
    return this.initPromise;
  }

  private async bootstrap(): Promise<void> {
    const nowIso = new Date().toISOString();
    const identity = await this.repo.getOrCreateGuestIdentity(nowIso);
    this.identity = identity;

    // Import legacy localStorage aggregate records once into deterministic session UUIDs.
    // Never delete legacy localStorage keys during transition!
    if (!identity.legacyMigrated) {
      const legacy = loadDriveRecords();
      const settings = await this.repo.getSettings();
      const mapId: SceneryId = settings?.preferredMap ?? 'forest';
      const legacySessions = convertLegacyRecordsToSessions(
        legacy,
        identity.guestId,
        mapId,
        nowIso,
      );
      if (legacySessions.length > 0) {
        await this.repo.saveSessions(legacySessions);
      }
      const nextIdentity: GuestIdentity = { ...identity, legacyMigrated: true };
      await this.repo.saveGuestIdentity(nextIdentity);
      this.identity = nextIdentity;
    }

    let storedSettings = await this.repo.getSettings();
    if (!storedSettings) {
      storedSettings = buildVersionedSettingsFromLocal(undefined, 'chase', nowIso);
      await this.repo.saveSettings(storedSettings);
    }
    this.cachedSettings = storedSettings;
    this.cachedSessions = await this.repo.getAllSessions();
    this.initialized = true;
  }

  getGuestIdentity(): GuestIdentity | null {
    return this.identity;
  }

  setAuthenticatedUserId(userId: string | null): void {
    this.currentUserId = userId;
  }

  getAuthenticatedUserId(): string | null {
    return this.currentUserId;
  }

  getStats(): PlayerStats {
    return derivePlayerStats(this.cachedSessions);
  }

  getDriveRecords(): DriveRecords {
    return statsToDriveRecords(this.getStats());
  }

  getSessions(): DriveSessionRecord[] {
    return [...this.cachedSessions];
  }

  getSettings(): VersionedPlayerSettings | null {
    return this.cachedSettings;
  }

  async refreshFromRepository(): Promise<PlayerStats> {
    await this.init();
    this.cachedSessions = await this.repo.getAllSessions();
    this.cachedSettings = await this.repo.getSettings();
    const stats = derivePlayerStats(this.cachedSessions);
    saveDriveRecords(statsToDriveRecords(stats));
    return stats;
  }

  async startDriveSession(mapId: SceneryId): Promise<DriveSessionRecord | null> {
    await this.init();
    if (!this.identity) return null;
    const nowIso = new Date().toISOString();
    const session: DriveSessionRecord = {
      id: createUuid(),
      userId: this.currentUserId,
      guestId: this.identity.guestId,
      distanceKm: 0,
      mapId,
      source: 'live',
      startedAt: nowIso,
      completedAt: nowIso,
      syncStatus: this.currentUserId ? 'pending' : 'local_only',
      retryCount: 0,
      lastSyncError: null,
    };
    this.activeSession = session;
    this.upsertCachedSession(session);
    await this.repo.saveSession(session);
    return session;
  }

  async updateActiveSessionDistance(runMeters: number): Promise<void> {
    if (!this.activeSession) {
      return;
    }
    const km = sanitizeDistanceKm(runMeters / 1000);
    if (km <= this.activeSession.distanceKm) {
      return;
    }
    const nowIso = new Date().toISOString();
    const updated: DriveSessionRecord = {
      ...this.activeSession,
      distanceKm: km,
      completedAt: nowIso,
      syncStatus: this.currentUserId ? 'pending' : 'local_only',
    };
    this.activeSession = updated;
    this.upsertCachedSession(updated);
    await this.repo.saveSession(updated);
  }

  async completeActiveSession(): Promise<DriveSessionRecord | null> {
    if (!this.activeSession) {
      return null;
    }
    const done: DriveSessionRecord = {
      ...this.activeSession,
      completedAt: new Date().toISOString(),
      syncStatus: this.currentUserId ? 'pending' : 'local_only',
    };
    this.activeSession = null;
    this.upsertCachedSession(done);
    await this.repo.saveSession(done);
    const stats = this.getStats();
    saveDriveRecords(statsToDriveRecords(stats));
    return done;
  }

  async recordSettingPatch(
    patch: Partial<{
      selectedVehicleColor: VersionedPlayerSettings['selectedVehicleColor'];
      preferredMap: SceneryId;
      cameraMode: CameraMode;
      settings: Partial<VersionedPlayerSettings['settings']>;
    }>,
  ): Promise<VersionedPlayerSettings | null> {
    await this.init();
    const base = this.cachedSettings ?? buildVersionedSettingsFromLocal();
    const next = updateVersionedSettingField(base, patch);
    this.cachedSettings = next;
    await this.repo.saveSettings(next);
    return next;
  }

  isInitialized(): boolean {
    return this.initialized;
  }

  private upsertCachedSession(session: DriveSessionRecord): void {
    const idx = this.cachedSessions.findIndex((s) => s.id === session.id);
    if (idx >= 0) {
      this.cachedSessions[idx] = session;
    } else {
      this.cachedSessions.unshift(session);
    }
  }
}

export const progressService = new ProgressService();
