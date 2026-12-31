import type { SupabaseClient } from '@supabase/supabase-js';
import type { UnlockedAchievementRecord } from '../progress/achievementCatalog.ts';
import type { ProgressRepository } from '../progress/progressRepository.ts';
import {
  loadPlayerMetrics,
  mergePlayerMetrics,
  savePlayerMetrics,
  type PlayerMetrics,
} from '../progress/playerMetrics.ts';
import type {
  DriveSessionRecord,
  VersionedPlayerSettings,
} from '../progress/progressTypes.ts';
import { applyVersionedSettingsToLegacyStorage } from '../storage/localSettings.ts';
import { mergeSessionsById, mergeVersionedSettings } from './conflictResolver.ts';
import { computeBackoffMs, shouldRetrySync } from './syncQueue.ts';

export type SyncState = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface SyncStatusSnapshot {
  state: SyncState;
  pendingCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
}

interface RemoteSessionRow {
  id: string;
  user_id: string;
  distance_km: number | string;
  map_id: 'forest' | 'mountain_pass';
  source: 'live' | 'legacy';
  started_at: string;
  completed_at: string;
}

interface RemoteSettingsRow {
  user_id: string;
  selected_vehicle_color: VersionedPlayerSettings['selectedVehicleColor'];
  selected_vehicle_color_updated_at: string;
  preferred_map: VersionedPlayerSettings['preferredMap'];
  preferred_map_updated_at: string;
  camera_mode: VersionedPlayerSettings['cameraMode'];
  camera_mode_updated_at: string;
  settings: VersionedPlayerSettings['settings'];
  settings_updated_at: string;
  updated_at: string;
}

interface RemoteMetricsRow {
  user_id: string;
  car_crashes: number;
  rail_crashes: number;
  reverse_distance_m: number | string;
  ghost_encounters: number;
  forest_distance_m: number | string;
  mountain_pass_distance_m: number | string;
  top_speed_kmh: number | string;
  updated_at: string;
}

/**
 * Local-first cloud sync coordinator with bounded exponential retry and online/offline resume.
 * Never deletes local progress when a sync request fails.
 */
export class SyncCoordinator {
  private readonly repo: ProgressRepository;
  private client: SupabaseClient | null = null;
  private userId: string | null = null;
  private inFlight = false;
  private retryTimerId: number | null = null;
  private status: SyncStatusSnapshot = {
    state: 'idle',
    pendingCount: 0,
    lastSyncedAt: null,
    lastError: null,
  };
  private listeners = new Set<(snap: SyncStatusSnapshot) => void>();
  private onSettingsMerged: ((settings: VersionedPlayerSettings) => void) | null = null;
  private onSessionsUpdated: (() => void) | null = null;
  private onMetricsMerged: ((metrics: PlayerMetrics) => void) | null = null;
  private onAchievementsSynced: ((records: UnlockedAchievementRecord[]) => void) | null = null;

  constructor(repo: ProgressRepository) {
    this.repo = repo;
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline);
      window.addEventListener('offline', this.handleOffline);
    }
  }

  setCallbacks(opts: {
    onSettingsMerged?: (settings: VersionedPlayerSettings) => void;
    onSessionsUpdated?: () => void;
    onMetricsMerged?: (metrics: PlayerMetrics) => void;
    onAchievementsSynced?: (records: UnlockedAchievementRecord[]) => void;
  }): void {
    this.onSettingsMerged = opts.onSettingsMerged ?? null;
    this.onSessionsUpdated = opts.onSessionsUpdated ?? null;
    this.onMetricsMerged = opts.onMetricsMerged ?? null;
    this.onAchievementsSynced = opts.onAchievementsSynced ?? null;
  }

  subscribe(listener: (snap: SyncStatusSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener({ ...this.status });
    return () => this.listeners.delete(listener);
  }

  getSnapshot(): SyncStatusSnapshot {
    return { ...this.status };
  }

  attachAccount(client: SupabaseClient | null, userId: string | null): void {
    this.clearRetryTimer();
    this.client = client;
    this.userId = userId;
    if (!client || !userId) {
      this.setStatus({ state: 'idle', pendingCount: 0, lastError: null });
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.setStatus({ state: 'offline', lastError: null });
      return;
    }
    void this.syncNow();
  }

  async syncNow(): Promise<SyncStatusSnapshot> {
    if (!this.client || !this.userId || this.inFlight) {
      return this.getSnapshot();
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.setStatus({ state: 'offline', lastError: null });
      return this.getSnapshot();
    }

    this.inFlight = true;
    this.clearRetryTimer();
    const client = this.client;
    const userId = this.userId;

    try {
      const pending = await this.repo.getPendingSessions(userId);
      this.setStatus({ state: 'syncing', pendingCount: pending.length, lastError: null });

      // 1. Push pending sessions (idempotent by session UUID)
      if (pending.length > 0) {
        const rows = pending.map((s) => ({
          id: s.id,
          user_id: userId,
          distance_km: s.distanceKm,
          map_id: s.mapId,
          source: s.source,
          started_at: s.startedAt,
          completed_at: s.completedAt,
        }));
        const { error: upErr } = await client
          .from('drive_sessions')
          .upsert(rows, { onConflict: 'id', ignoreDuplicates: true });

        if (upErr) {
          const nextRetries = pending.map((s) => ({
            ...s,
            syncStatus: 'error' as const,
            retryCount: s.retryCount + 1,
            lastSyncError: upErr.message,
          }));
          await this.repo.saveSessions(nextRetries);
          const maxRetry = Math.max(...nextRetries.map((s) => s.retryCount));
          this.scheduleRetry(maxRetry);
          this.setStatus({
            state: 'error',
            pendingCount: nextRetries.length,
            lastError: upErr.message,
          });
          return this.getSnapshot();
        }

        await this.repo.saveSessions(
          pending.map((s) => ({
            ...s,
            userId,
            syncStatus: 'synced' as const,
            retryCount: 0,
            lastSyncError: null,
          })),
        );
      }

      // 2. Pull remote sessions and merge strictly by unique UUID
      const { data: remoteRows, error: pullErr } = await client
        .from('drive_sessions')
        .select('id, user_id, distance_km, map_id, source, started_at, completed_at')
        .eq('user_id', userId)
        .order('completed_at', { ascending: false });

      if (pullErr) {
        throw new Error(pullErr.message);
      }

      const localSessions = await this.repo.getAllSessions();
      const mappedRemote: DriveSessionRecord[] = ((remoteRows ?? []) as RemoteSessionRow[]).map(
        (r) => ({
          id: r.id,
          userId: r.user_id,
          guestId: localSessions[0]?.guestId ?? userId,
          distanceKm: Number(r.distance_km),
          mapId: r.map_id,
          source: r.source,
          startedAt: r.started_at,
          completedAt: r.completed_at,
          syncStatus: 'synced',
          retryCount: 0,
          lastSyncError: null,
        }),
      );
      const mergedSessions = mergeSessionsById(localSessions, mappedRemote);
      await this.repo.saveSessions(mergedSessions);
      this.onSessionsUpdated?.();

      // 3. Per-field timestamp merge for player_settings
      await this.syncSettings(client, userId);

      // 4. Monotonic max merge for extended player_metrics (achievement basis)
      await this.syncMetrics(client, userId);

      // 5. Recompute achievements on Postgres (RPC-only writes, explicit trust_source)
      await this.syncAchievements(client);

      const remaining = await this.repo.getPendingSessions(userId);
      const nowIso = new Date().toISOString();
      this.setStatus({
        state: 'synced',
        pendingCount: remaining.length,
        lastSyncedAt: nowIso,
        lastError: null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync failed';
      this.setStatus({ state: 'error', lastError: msg });
      this.scheduleRetry(1);
    } finally {
      this.inFlight = false;
    }

    return this.getSnapshot();
  }

  private async syncSettings(client: SupabaseClient, userId: string): Promise<void> {
    const local = await this.repo.getSettings();
    const { data, error } = await client
      .from('player_settings')
      .select(
        'user_id, selected_vehicle_color, selected_vehicle_color_updated_at, preferred_map, preferred_map_updated_at, camera_mode, camera_mode_updated_at, settings, settings_updated_at, updated_at',
      )
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    const remoteRow = data as RemoteSettingsRow | null;
    if (!remoteRow && local) {
      await this.pushSettings(client, userId, local);
      await this.repo.saveSettings({ ...local, syncStatus: 'synced' });
      return;
    }

    if (remoteRow && !local) {
      const converted: VersionedPlayerSettings = {
        id: 'primary',
        selectedVehicleColor: remoteRow.selected_vehicle_color,
        selectedVehicleColorUpdatedAt: remoteRow.selected_vehicle_color_updated_at,
        preferredMap: remoteRow.preferred_map,
        preferredMapUpdatedAt: remoteRow.preferred_map_updated_at,
        cameraMode: remoteRow.camera_mode,
        cameraModeUpdatedAt: remoteRow.camera_mode_updated_at,
        settings: remoteRow.settings,
        settingsUpdatedAt: remoteRow.settings_updated_at,
        updatedAt: remoteRow.updated_at,
        syncStatus: 'synced',
      };
      await this.repo.saveSettings(converted);
      applyVersionedSettingsToLegacyStorage(converted);
      this.onSettingsMerged?.(converted);
      return;
    }

    if (remoteRow && local) {
      const remoteVersioned: VersionedPlayerSettings = {
        id: 'primary',
        selectedVehicleColor: remoteRow.selected_vehicle_color,
        selectedVehicleColorUpdatedAt: remoteRow.selected_vehicle_color_updated_at,
        preferredMap: remoteRow.preferred_map,
        preferredMapUpdatedAt: remoteRow.preferred_map_updated_at,
        cameraMode: remoteRow.camera_mode,
        cameraModeUpdatedAt: remoteRow.camera_mode_updated_at,
        settings: remoteRow.settings,
        settingsUpdatedAt: remoteRow.settings_updated_at,
        updatedAt: remoteRow.updated_at,
        syncStatus: 'synced',
      };
      const { merged, localWonAnyField } = mergeVersionedSettings(local, remoteVersioned);
      if (localWonAnyField) {
        await this.pushSettings(client, userId, merged);
      }
      const finalSettings: VersionedPlayerSettings = { ...merged, syncStatus: 'synced' };
      await this.repo.saveSettings(finalSettings);
      applyVersionedSettingsToLegacyStorage(finalSettings);
      this.onSettingsMerged?.(finalSettings);
    }
  }

  private async pushSettings(
    client: SupabaseClient,
    userId: string,
    settings: VersionedPlayerSettings,
  ): Promise<void> {
    const { error } = await client.from('player_settings').upsert(
      {
        user_id: userId,
        selected_vehicle_color: settings.selectedVehicleColor,
        selected_vehicle_color_updated_at: settings.selectedVehicleColorUpdatedAt,
        preferred_map: settings.preferredMap,
        preferred_map_updated_at: settings.preferredMapUpdatedAt,
        camera_mode: settings.cameraMode,
        camera_mode_updated_at: settings.cameraModeUpdatedAt,
        settings: settings.settings,
        settings_updated_at: settings.settingsUpdatedAt,
        updated_at: settings.updatedAt,
      },
      { onConflict: 'user_id' },
    );
    if (error) {
      throw new Error(error.message);
    }
  }

  private async syncMetrics(client: SupabaseClient, userId: string): Promise<void> {
    const local = loadPlayerMetrics();
    const { data, error } = await client
      .from('player_metrics')
      .select(
        'user_id, car_crashes, rail_crashes, reverse_distance_m, ghost_encounters, forest_distance_m, mountain_pass_distance_m, top_speed_kmh, updated_at',
      )
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    const row = data as RemoteMetricsRow | null;
    const remote: PlayerMetrics | null = row
      ? {
          carCrashes: Number(row.car_crashes),
          railCrashes: Number(row.rail_crashes),
          reverseDistanceMeters: Number(row.reverse_distance_m),
          ghostEncounters: Number(row.ghost_encounters),
          forestDistanceMeters: Number(row.forest_distance_m),
          mountainPassDistanceMeters: Number(row.mountain_pass_distance_m),
          topSpeedKmh: Number(row.top_speed_kmh),
          updatedAt: row.updated_at,
        }
      : null;

    if (!remote) {
      await this.pushMetrics(client, userId, local);
      return;
    }

    const { merged, localWonAnyField } = mergePlayerMetrics(local, remote);
    if (localWonAnyField) {
      await this.pushMetrics(client, userId, merged);
    }
    savePlayerMetrics(merged);
    this.onMetricsMerged?.(merged);
  }

  private async pushMetrics(
    client: SupabaseClient,
    userId: string,
    metrics: PlayerMetrics,
  ): Promise<void> {
    const { error } = await client.from('player_metrics').upsert(
      {
        user_id: userId,
        car_crashes: metrics.carCrashes,
        rail_crashes: metrics.railCrashes,
        reverse_distance_m: metrics.reverseDistanceMeters,
        ghost_encounters: metrics.ghostEncounters,
        forest_distance_m: metrics.forestDistanceMeters,
        mountain_pass_distance_m: metrics.mountainPassDistanceMeters,
        top_speed_kmh: metrics.topSpeedKmh,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    );
    if (error) {
      throw new Error(error.message);
    }
  }

  private async syncAchievements(client: SupabaseClient): Promise<void> {
    const { data, error } = await client.rpc('recompute_my_achievements');
    if (error || !Array.isArray(data)) {
      return;
    }
    const mapped: UnlockedAchievementRecord[] = (
      data as Array<{
        achievement_id: string;
        tier: UnlockedAchievementRecord['tier'];
        is_hidden: boolean;
        trust_source: UnlockedAchievementRecord['trustSource'];
        unlocked_at: string;
      }>
    ).map((r) => ({
      id: r.achievement_id,
      achievementId: r.achievement_id,
      tier: r.tier,
      isHidden: Boolean(r.is_hidden),
      trustSource: r.trust_source,
      unlockedAt: r.unlocked_at,
    }));
    this.onAchievementsSynced?.(mapped);
  }

  private scheduleRetry(retryCount: number): void {
    if (typeof window === 'undefined' || !shouldRetrySync(retryCount)) {
      return;
    }
    this.clearRetryTimer();
    const delay = computeBackoffMs(retryCount);
    this.retryTimerId = window.setTimeout(() => {
      void this.syncNow();
    }, delay);
  }

  private clearRetryTimer(): void {
    if (this.retryTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.retryTimerId);
      this.retryTimerId = null;
    }
  }

  private setStatus(patch: Partial<SyncStatusSnapshot>): void {
    this.status = { ...this.status, ...patch };
    for (const listener of this.listeners) {
      listener({ ...this.status });
    }
  }

  private readonly handleOnline = (): void => {
    if (this.client && this.userId) {
      void this.syncNow();
    }
  };

  private readonly handleOffline = (): void => {
    if (this.client && this.userId) {
      this.setStatus({ state: 'offline', lastError: null });
    }
  };

  dispose(): void {
    this.clearRetryTimer();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnline);
      window.removeEventListener('offline', this.handleOffline);
    }
    this.listeners.clear();
  }
}
