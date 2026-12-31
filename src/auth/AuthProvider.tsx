import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { GameEngine } from '../engine/GameEngine.ts';
import { migrateGuestToAccount } from '../progress/progressMigration.ts';
import { EMPTY_PLAYER_METRICS } from '../progress/playerMetrics.ts';
import { validateNickname } from '../progress/nickname.ts';
import { progressService } from '../progress/progressService.ts';
import type { MigrationResult } from '../progress/progressTypes.ts';
import { getSupabaseClient, isSupabaseConfigured } from '../services/supabase.ts';
import { useGameStore } from '../state/gameStore.ts';
import { SyncCoordinator, type SyncStatusSnapshot } from '../sync/syncCoordinator.ts';
import {
  closeAuthCustomTab,
  registerBrowserFinishedListener,
  registerDeepLinkListener,
} from '../platform/nativeBridge.ts';
import {
  completeProfileOnboarding,
  deleteRemoteAccount,
  ensureUserProfile,
  equipRemoteCosmetic,
  fetchProfileMeta,
  handleOAuthCallbackUrl,
  mapSupabaseUser,
  sendEmailOtp,
  signInWithGoogleOAuth,
  updateLeaderboardVisibility,
  updateRemoteNickname,
  verifyEmailOtp,
} from './authService.ts';
import type { CosmeticSlot } from '../progress/cosmeticRewards.ts';
import { clearLeaderboardCache } from '../progress/leaderboardService.ts';
import type { AccountState, AuthUserSummary } from './authTypes.ts';

interface AuthContextValue {
  accountState: AccountState;
  configured: boolean;
  initializing: boolean;
  user: AuthUserSummary | null;
  syncStatus: SyncStatusSnapshot;
  migrationPrompt: { pendingGuestSessions: number; guestKm: number } | null;
  migrationBusy: boolean;
  migrationError: string | null;
  loginOpen: boolean;
  createAccountOpen: boolean;
  onboardingOpen: boolean;
  accountMenuOpen: boolean;
  openLogin: () => void;
  closeLogin: () => void;
  openCreateAccount: () => void;
  closeCreateAccount: () => void;
  openAccountMenu: () => void;
  closeAccountMenu: () => void;
  dismissMigration: () => void;
  sendOtp: (email: string, shouldCreateUser?: boolean) => Promise<void>;
  verifyOtp: (email: string, code: string) => Promise<void>;
  signInGoogle: () => Promise<void>;
  completeOnboarding: (nickname: string, isPublic: boolean) => Promise<void>;
  runGuestMigration: () => Promise<MigrationResult | null>;
  saveNickname: (nickname: string) => Promise<string>;
  setLeaderboardVisibility: (visible: boolean) => Promise<void>;
  equipCosmeticRemote: (slot: CosmeticSlot, rewardId: string) => Promise<void>;
  syncNow: () => Promise<void>;
  signOut: () => Promise<void>;
  deleteAccount: (retainLocalCopy: boolean) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface AuthProviderProps {
  children: React.ReactNode;
  engineRef: React.RefObject<GameEngine | null>;
}

export function AuthProvider({ children, engineRef }: AuthProviderProps) {
  const configured = isSupabaseConfigured();
  const [accountState, setAccountState] = useState<AccountState>('guest');
  const [initializing, setInitializing] = useState(configured);
  const [user, setUser] = useState<AuthUserSummary | null>(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const [createAccountOpen, setCreateAccountOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [migrationPrompt, setMigrationPrompt] = useState<{
    pendingGuestSessions: number;
    guestKm: number;
  } | null>(null);
  const [migrationBusy, setMigrationBusy] = useState(false);
  const [migrationError, setMigrationError] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatusSnapshot>({
    state: 'idle',
    pendingCount: 0,
    lastSyncedAt: null,
    lastError: null,
  });

  const coordinatorRef = useRef<SyncCoordinator | null>(null);

  // Always bootstrap local IndexedDB progress immediately without blocking driving!
  useEffect(() => {
    const coordinator = new SyncCoordinator(progressService.repo);
    coordinatorRef.current = coordinator;

    coordinator.setCallbacks({
      onSessionsUpdated: () => {
        void progressService.refreshFromRepository().then(() => {
          useGameStore.getState().replaceRecords(progressService.getDriveRecords());
        });
      },
      onMetricsMerged: (mergedMetrics) => {
        useGameStore.getState().replaceMetrics(mergedMetrics);
      },
      onAchievementsSynced: (remoteUnlocks) => {
        useGameStore.getState().mergeRemoteAchievements(remoteUnlocks);
      },
      onSettingsMerged: (merged) => {
        const store = useGameStore.getState();
        const engine = engineRef.current;
        if (merged.selectedVehicleColor !== store.playerCarColor) {
          engine?.setPlayerCarColor(merged.selectedVehicleColor, false);
          store.setPlayerCarColor(merged.selectedVehicleColor);
        }
        if (!store.started && merged.preferredMap !== store.scenery) {
          engine?.setScenery(merged.preferredMap);
          store.setScenery(merged.preferredMap);
        }
        if (merged.settings.graphicsPreset !== store.graphicsPreset) {
          engine?.applyGraphicsPreset(merged.settings.graphicsPreset, false);
        }
        if (merged.settings.trafficDensity !== store.trafficDensity) {
          engine?.setTrafficDensity(merged.settings.trafficDensity, false);
        }
      },
    });

    const unsubSync = coordinator.subscribe((snap) => setSyncStatus(snap));

    void progressService.init().then(async () => {
      const derived = progressService.getDriveRecords();
      if (derived.totalDistanceMeters > 0 || derived.totalDrives > 0) {
        useGameStore.getState().replaceRecords(derived);
      }
      const localAwards = await progressService.repo.getUnlockedAchievements().catch(() => []);
      useGameStore
        .getState()
        .hydrateLocalAchievements(localAwards, Boolean(progressService.getAuthenticatedUserId()));
    });

    const handleOnline = () => {
      setAccountState((prev) => (prev === 'offline_authenticated' ? 'authenticated' : prev));
    };
    const handleOffline = () => {
      setAccountState((prev) => (prev === 'authenticated' ? 'offline_authenticated' : prev));
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      unsubSync();
      coordinator.dispose();
      coordinatorRef.current = null;
    };
  }, [engineRef]);

  // Wire Supabase Auth listener outside the simulation loop.
  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    let cancelled = false;

    const handleUserSession = async (nextUser: AuthUserSummary | null) => {
      if (cancelled) return;
      if (!nextUser) {
        progressService.setAuthenticatedUserId(null);
        setUser(null);
        setAccountState('guest');
        setOnboardingOpen(false);
        setMigrationPrompt(null);
        coordinatorRef.current?.attachAccount(null, null);
        setInitializing(false);
        return;
      }

      progressService.setAuthenticatedUserId(nextUser.id);
      setUser(nextUser);
      setAccountState(navigator.onLine === false ? 'offline_authenticated' : 'authenticated');
      setLoginOpen(false);
      setCreateAccountOpen(false);
      setInitializing(false);

      await progressService.init();
      const identity = progressService.getGuestIdentity();
      if (identity && navigator.onLine !== false) {
        const localNick = useGameStore.getState().nickname;
        await ensureUserProfile(client, nextUser, localNick).catch(() => {});
        const meta = await fetchProfileMeta(client, nextUser.id).catch(() => null);
        if (meta) {
          useGameStore.getState().setProfileMeta({
            anonTag: meta.anonTag,
            showOnLeaderboard: meta.showOnLeaderboard,
          });
          if (meta.displayName) {
            useGameStore.getState().setNickname(meta.displayName);
            setUser((prev) => (prev ? { ...prev, displayName: meta.displayName } : prev));
          }
          useGameStore.getState().setEquippedTitle(meta.equippedTitleId);
          useGameStore.getState().setEquippedEmblem(meta.equippedEmblemId);
        }

        // Mandate nickname, Public/Private status, and consent for any new/incomplete account.
        if (!meta || !meta.onboardingCompletedAt || !meta.consentAcceptedAt || !meta.displayName) {
          setAccountMenuOpen(false);
          setOnboardingOpen(true);
          return;
        }
        setOnboardingOpen(false);
        const existingLedger = await progressService.repo.getMigrationEntry(
          nextUser.id,
          identity.guestId,
        );
        const guestSessions = (await progressService.repo.getAllSessions()).filter(
          (s) => s.userId === null && s.distanceKm > 0,
        );
        if (!existingLedger && guestSessions.length > 0) {
          const guestKm = guestSessions.reduce((acc, s) => acc + s.distanceKm, 0);
          setMigrationError(null);
          setMigrationPrompt({
            pendingGuestSessions: guestSessions.length,
            guestKm: Math.round(guestKm * 100) / 100,
          });
          return;
        }
      }

      coordinatorRef.current?.attachAccount(client, nextUser.id);
    };

    void client.auth.getSession().then(({ data }) => {
      void handleUserSession(mapSupabaseUser(data.session?.user ?? null));
    });

    const { data: sub } = client.auth.onAuthStateChange((_event, session) => {
      void handleUserSession(mapSupabaseUser(session?.user ?? null));
    });

    const handledUrls = new Set<string>();
    const unsubDeepLink = registerDeepLinkListener((rawUrl) => {
      if (handledUrls.has(rawUrl)) return;
      handledUrls.add(rawUrl);
      void closeAuthCustomTab();
      void handleOAuthCallbackUrl(client, rawUrl).then((outcome) => {
        if (outcome.handled && outcome.error) {
          console.warn('[Auth] OAuth callback error:', outcome.error);
        }
      });
    });

    const unsubBrowserFinished = registerBrowserFinishedListener(() => {
      // User dismissed Chrome Custom Tab — refresh session state cleanly without hanging UI.
      void client.auth.getSession().then(({ data }) => {
        void handleUserSession(mapSupabaseUser(data.session?.user ?? null));
      });
    });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
      unsubDeepLink();
      unsubBrowserFinished();
    };
  }, []);

  const runGuestMigration = useCallback(async (): Promise<MigrationResult | null> => {
    const client = getSupabaseClient();
    if (!client || !user) return null;
    setMigrationBusy(true);
    setMigrationError(null);
    try {
      const result = await migrateGuestToAccount(client, progressService.repo, user.id);
      await progressService.refreshFromRepository();
      useGameStore.getState().replaceRecords(progressService.getDriveRecords());
      setMigrationPrompt(null);
      coordinatorRef.current?.attachAccount(client, user.id);
      return result;
    } catch (err) {
      setMigrationError(err instanceof Error ? err.message : 'Migration failed.');
      return null;
    } finally {
      setMigrationBusy(false);
    }
  }, [user]);

  const sendOtp = useCallback(async (email: string, shouldCreateUser = true) => {
    const client = getSupabaseClient();
    if (!client) throw new Error('Cloud sync is not configured yet.');
    await sendEmailOtp(client, email, { shouldCreateUser });
  }, []);

  const verifyOtp = useCallback(async (email: string, code: string) => {
    const client = getSupabaseClient();
    if (!client) throw new Error('Cloud sync is not configured yet.');
    await verifyEmailOtp(client, email, code);
  }, []);

  const signInGoogle = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) throw new Error('Cloud sync is not configured yet.');
    await signInWithGoogleOAuth(client);
  }, []);

  const completeOnboarding = useCallback(
    async (nickname: string, isPublic: boolean) => {
      const client = getSupabaseClient();
      if (!client || !user) throw new Error('Please sign in first.');
      const done = await completeProfileOnboarding(client, {
        nickname,
        isPublic,
        consentVersion: 'v1',
      });
      useGameStore.getState().setNickname(done.displayName);
      useGameStore.getState().setProfileMeta({
        anonTag: done.anonTag,
        showOnLeaderboard: done.showOnLeaderboard,
      });
      setUser((prev) => (prev ? { ...prev, displayName: done.displayName } : prev));
      setOnboardingOpen(false);
      clearLeaderboardCache();

      const identity = progressService.getGuestIdentity();
      if (identity) {
        const existingLedger = await progressService.repo.getMigrationEntry(
          user.id,
          identity.guestId,
        );
        const guestSessions = (await progressService.repo.getAllSessions()).filter(
          (s) => s.userId === null && s.distanceKm > 0,
        );
        if (!existingLedger && guestSessions.length > 0) {
          const guestKm = guestSessions.reduce((acc, s) => acc + s.distanceKm, 0);
          setMigrationError(null);
          setMigrationPrompt({
            pendingGuestSessions: guestSessions.length,
            guestKm: Math.round(guestKm * 100) / 100,
          });
          return;
        }
      }
      coordinatorRef.current?.attachAccount(client, user.id);
    },
    [user],
  );

  const saveNickname = useCallback(async (raw: string): Promise<string> => {
    const check = validateNickname(raw);
    if (!check.valid) {
      throw new Error(check.error || 'Invalid nickname.');
    }
    const client = getSupabaseClient();
    if (client && user && navigator.onLine !== false) {
      await updateRemoteNickname(client, user.id, check.cleaned);
      clearLeaderboardCache();
    }
    useGameStore.getState().setNickname(check.cleaned);
    setUser((prev) => (prev ? { ...prev, displayName: check.cleaned } : prev));
    return check.cleaned;
  }, [user]);

  const setLeaderboardVisibility = useCallback(async (visible: boolean): Promise<void> => {
    const client = getSupabaseClient();
    if (client && user && navigator.onLine !== false) {
      await updateLeaderboardVisibility(client, user.id, visible);
      clearLeaderboardCache();
    }
    useGameStore.getState().setProfileMeta({ showOnLeaderboard: visible });
  }, [user]);

  const equipCosmeticRemote = useCallback(async (slot: CosmeticSlot, rewardId: string): Promise<void> => {
    const client = getSupabaseClient();
    if (!client || !user || navigator.onLine === false) {
      return;
    }
    await equipRemoteCosmetic(client, slot, rewardId);
    clearLeaderboardCache();
  }, [user]);

  const syncNow = useCallback(async () => {
    await coordinatorRef.current?.syncNow();
  }, []);

  const signOut = useCallback(async () => {
    const client = getSupabaseClient();
    setAccountState('signing_out');
    setAccountMenuOpen(false);
    coordinatorRef.current?.attachAccount(null, null);
    progressService.setAuthenticatedUserId(null);
    // Preserve local progress cleanly & switch back to guest mode.
    if (client) {
      await client.auth.signOut().catch(() => {});
    }
    setUser(null);
    setOnboardingOpen(false);
    setMigrationPrompt(null);
    setAccountState('guest');
  }, []);

  const deleteAccount = useCallback(async (retainLocalCopy: boolean) => {
    const client = getSupabaseClient();
    if (!client || !user) return;
    setAccountState('signing_out');
    coordinatorRef.current?.attachAccount(null, null);
    try {
      await deleteRemoteAccount(client);
      if (!retainLocalCopy) {
        await progressService.repo.clearAllLocalProgress();
        await progressService.refreshFromRepository();
        useGameStore.getState().replaceRecords({
          totalDistanceMeters: 0,
          bestRunMeters: 0,
          totalDrives: 0,
        });
        useGameStore.getState().replaceMetrics({ ...EMPTY_PLAYER_METRICS });
        useGameStore.getState().setNickname(null);
        useGameStore.getState().resetAchievementsAndCosmetics();
      } else {
        const all = await progressService.repo.getAllSessions();
        await progressService.repo.saveSessions(
          all.map((s) => ({ ...s, userId: null, syncStatus: 'local_only' as const })),
        );
        await progressService.refreshFromRepository();
      }
      await client.auth.signOut().catch(() => {});
      progressService.setAuthenticatedUserId(null);
      setAccountMenuOpen(false);
      setUser(null);
      setAccountState('guest');
    } catch (err) {
      setAccountState(navigator.onLine === false ? 'offline_authenticated' : 'authenticated');
      throw err;
    }
  }, [user]);

  const value = useMemo<AuthContextValue>(
    () => ({
      accountState,
      configured,
      initializing,
      user,
      syncStatus,
      migrationPrompt,
      migrationBusy,
      migrationError,
      loginOpen,
      createAccountOpen,
      onboardingOpen,
      accountMenuOpen,
      openLogin: () => {
        setAccountMenuOpen(false);
        setCreateAccountOpen(false);
        setLoginOpen(true);
      },
      closeLogin: () => setLoginOpen(false),
      openCreateAccount: () => {
        setAccountMenuOpen(false);
        setLoginOpen(false);
        setCreateAccountOpen(true);
      },
      closeCreateAccount: () => setCreateAccountOpen(false),
      openAccountMenu: () => {
        setLoginOpen(false);
        setCreateAccountOpen(false);
        if (onboardingOpen) return;
        setAccountMenuOpen(true);
      },
      closeAccountMenu: () => setAccountMenuOpen(false),
      dismissMigration: () => {
        setMigrationPrompt(null);
        const client = getSupabaseClient();
        if (client && user) {
          coordinatorRef.current?.attachAccount(client, user.id);
        }
      },
      sendOtp,
      verifyOtp,
      signInGoogle,
      completeOnboarding,
      runGuestMigration,
      saveNickname,
      setLeaderboardVisibility,
      equipCosmeticRemote,
      syncNow,
      signOut,
      deleteAccount,
    }),
    [
      accountState,
      configured,
      initializing,
      user,
      syncStatus,
      migrationPrompt,
      migrationBusy,
      migrationError,
      loginOpen,
      createAccountOpen,
      onboardingOpen,
      accountMenuOpen,
      sendOtp,
      verifyOtp,
      signInGoogle,
      completeOnboarding,
      runGuestMigration,
      saveNickname,
      setLeaderboardVisibility,
      equipCosmeticRemote,
      syncNow,
      signOut,
      deleteAccount,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
