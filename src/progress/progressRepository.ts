import type { UnlockedAchievementRecord } from './achievementCatalog.ts';
import { createUuid } from './progressStats.ts';
import type {
  DriveSessionRecord,
  GuestIdentity,
  GuestMigrationLedgerEntry,
  MigrationBackupRecord,
  VersionedPlayerSettings,
} from './progressTypes.ts';
import { getLocalDatabase, type LocalDatabaseLike } from '../storage/localDatabase.ts';

export class ProgressRepository {
  private readonly dbPromise: Promise<LocalDatabaseLike>;

  constructor(db?: LocalDatabaseLike) {
    this.dbPromise = db ? Promise.resolve(db) : getLocalDatabase();
  }

  async getOrCreateGuestIdentity(nowIso: string = new Date().toISOString()): Promise<GuestIdentity> {
    const db = await this.dbPromise;
    const existing = await db.get<GuestIdentity>('identity', 'primary');
    if (existing) {
      const touched: GuestIdentity = { ...existing, lastActiveAt: nowIso };
      await db.put('identity', touched);
      return touched;
    }
    const created: GuestIdentity = {
      id: 'primary',
      guestId: createUuid(),
      createdAt: nowIso,
      lastActiveAt: nowIso,
      legacyMigrated: false,
    };
    await db.put('identity', created);
    return created;
  }

  async saveGuestIdentity(identity: GuestIdentity): Promise<void> {
    const db = await this.dbPromise;
    await db.put('identity', identity);
  }

  async getAllSessions(): Promise<DriveSessionRecord[]> {
    const db = await this.dbPromise;
    return db.getAll<DriveSessionRecord>('sessions');
  }

  async getSession(id: string): Promise<DriveSessionRecord | null> {
    const db = await this.dbPromise;
    return db.get<DriveSessionRecord>('sessions', id);
  }

  async saveSession(session: DriveSessionRecord): Promise<void> {
    const db = await this.dbPromise;
    await db.put('sessions', session);
  }

  async saveSessions(sessions: readonly DriveSessionRecord[]): Promise<void> {
    const db = await this.dbPromise;
    for (const s of sessions) {
      await db.put('sessions', s);
    }
  }

  async getPendingSessions(userId: string): Promise<DriveSessionRecord[]> {
    const all = await this.getAllSessions();
    return all.filter(
      (s) =>
        (s.userId === userId || s.userId === null) &&
        (s.syncStatus === 'pending' || s.syncStatus === 'error' || s.syncStatus === 'local_only'),
    );
  }

  async getSettings(): Promise<VersionedPlayerSettings | null> {
    const db = await this.dbPromise;
    return db.get<VersionedPlayerSettings>('settings', 'primary');
  }

  async saveSettings(settings: VersionedPlayerSettings): Promise<void> {
    const db = await this.dbPromise;
    await db.put('settings', settings);
  }

  async getMigrationEntry(userId: string, guestId: string): Promise<GuestMigrationLedgerEntry | null> {
    const db = await this.dbPromise;
    return db.get<GuestMigrationLedgerEntry>('migrations', `${userId}:${guestId}`);
  }

  async saveMigrationEntry(entry: GuestMigrationLedgerEntry): Promise<void> {
    const db = await this.dbPromise;
    await db.put('migrations', entry);
  }

  async saveBackup(backup: MigrationBackupRecord): Promise<void> {
    const db = await this.dbPromise;
    await db.put('backups', backup);
  }

  async getUnlockedAchievements(): Promise<UnlockedAchievementRecord[]> {
    const db = await this.dbPromise;
    return db.getAll<UnlockedAchievementRecord>('achievements');
  }

  async saveUnlockedAchievements(records: readonly UnlockedAchievementRecord[]): Promise<void> {
    const db = await this.dbPromise;
    for (const r of records) {
      await db.put('achievements', { ...r, id: r.achievementId });
    }
  }

  async clearUnlockedAchievements(): Promise<void> {
    const db = await this.dbPromise;
    await db.clear('achievements');
  }

  async clearAllLocalProgress(): Promise<void> {
    const db = await this.dbPromise;
    await db.clear('sessions');
    await db.clear('migrations');
    await db.clear('backups');
    await db.clear('achievements');
  }
}
